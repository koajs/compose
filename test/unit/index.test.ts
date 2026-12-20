import assert = require('node:assert/strict')
import { after, before, describe, it, type TestContext } from 'node:test'
import { setTimeout as wait } from 'node:timers/promises'
import compose = require('../..')

type Middleware = compose.Middleware<unknown>

function testBaseFunctionality() {
  testMappers()
  testStackUpdates()
  testOrder()
  testStackLengths()
  testMiddlewareLookup()
  testErrors()
  testComposition()
  testTerminalMiddleware()
  testOverlappingCalls()
  testDuplicateNext()
}

function testMappers() {
  it('should keep each stack live when passed to map', async () => {
    const stacks = [[() => 'first'], [() => 'second']]
    const [first, second] = stacks.map(compose)

    stacks[0][0] = () => 'updated'
    assert.strictEqual(await first({}), 'updated')
    assert.strictEqual(await second({}), 'second')
  })

  it('should keep each stack live when passed to Array.from', async () => {
    const stacks = [[() => 'first'], []]
    const [first, second] = Array.from(stacks, compose)

    stacks[1][0] = () => 'added'
    assert.strictEqual(await first({}), 'first')
    assert.strictEqual(await second({}), 'added')
  })
}

function testStackUpdates() {
  it('should run middleware added between calls to the same composition', async () => {
    const stack: Middleware[] = []
    const run = compose(stack)
    let calls = 0

    await run({})
    stack[0] = () => {
      calls++
    }
    await run({})

    assert.strictEqual(calls, 1)
  })

  it('should flatten nested middleware once at composition', async () => {
    const stack = [() => 'original']
    const run = compose([stack])

    stack[0] = () => 'replacement'
    assert.strictEqual(await run({}), 'original')
  })

  it('should read replacements and removals from the same stack', async () => {
    const stack = [() => 'original']
    const run = compose(stack)

    stack[0] = () => 'replacement'
    assert.strictEqual(await run({}), 'replacement')
    stack.length = 0
    assert.strictEqual(await run({}), undefined)
  })
}

function testOrder() {
  it('should compose functions and nested arrays in argument order', async () => {
    type Step = compose.Middleware<{ value: string }>
    const first: Step = async (ctx, next) => {
      ctx.value = 'first'
      await next()
    }
    const second: Step = (ctx) => {
      ctx.value += ' second'
    }
    const ctx = { value: '' }

    await compose(first, [[second]])(ctx)
    assert.strictEqual(ctx.value, 'first second')

    const mixed = { value: '' }
    await compose([first], second, [])(mixed)
    assert.strictEqual(mixed.value, 'first second')

    const nested = { value: '' }
    await compose([[first, [second]]])(nested)
    assert.strictEqual(nested.value, 'first second')
  })

  it('should unwind asynchronous middleware in reverse order', async () => {
    const order: number[] = []
    const stack = [record(1, 6), record(2, 5), record(3, 4)]
    await compose(stack)({ order })
    assert.deepStrictEqual(order, [1, 2, 3, 4, 5, 6])
  })

  it('should be able to be called twice', async () => {
    const run = compose([record(1, 6), record(2, 5), record(3, 4)])
    const first: number[] = []
    const second: number[] = []
    await run({ order: first })
    await run({ order: second })
    assert.deepStrictEqual(first, [1, 2, 3, 4, 5, 6])
    assert.deepStrictEqual(second, [1, 2, 3, 4, 5, 6])
  })
}

function record(start: number, end: number): compose.Middleware<{ order: number[] }> {
  return async ({ order }, next) => {
    order[order.length] = start
    await wait(1)
    await next()
    await wait(1)
    order[order.length] = end
  }
}

function testStackLengths() {
  it('should create next functions that return a Promise', async () => {
    const results: Promise<unknown>[] = []
    const middleware: Middleware = (ctx, next) => {
      const result = next()
      results[results.length] = result
      return result
    }
    const stack = Array<Middleware>(5).fill(middleware)
    await compose(stack)({})
    assert.strictEqual(results.length, stack.length)
    results.forEach((result) => assert(result instanceof Promise))
  })

  it('should work with 0 middleware', async () => {
    await compose()({})
    await compose([])({})
    await compose([[]])({})
    await compose([], [])({})
  })
}

function testMiddlewareLookup() {
  it('should work when yielding at the end of the stack', async () => {
    let called = false
    const run = compose([
      async (ctx, next) => {
        await next()
        called = true
      }
    ])
    await run({})
    assert(called)
  })

  it('should read middleware once at composition and reject a later lookup error', async () => {
    const stack: Middleware[] = []
    const error = new Error('middleware lookup failed')
    let read = false
    Object.defineProperty(stack, 0, {
      get() {
        if (read) throw error
        read = true
        return () => {}
      }
    })

    const run = compose(stack)
    await assert.rejects(run({}), (err) => err === error)
  })

  it('should keep the context', async () => {
    const ctx = {}
    const check: Middleware = async (ctx2, next) => {
      await next()
      assert.strictEqual(ctx2, ctx)
    }
    await compose([check, check, check])(ctx)
  })
}

function testErrors() {
  it('should reject on errors in middleware', async () => {
    const run = compose([
      () => {
        throw new Error()
      }
    ])
    await assert.rejects(run({}), /Error/)
  })

  it('should catch downstream errors', async () => {
    const error = new Error('downstream')
    const run = compose([
      async (ctx, next) => {
        try {
          await next()
        } catch (err) {
          assert.strictEqual(err, error)
          return 'recovered'
        }
      },
      () => Promise.reject(error)
    ])
    assert.strictEqual(await run({}), 'recovered')
  })

  it('should handle errors in wrapped non-async functions', async () => {
    const run = compose([
      (ctx, next) => next(),
      () => {
        throw new Error()
      }
    ])
    await assert.rejects(run({}), /Error/)
  })
}

function testComposition() {
  // https://github.com/koajs/compose/pull/27#issuecomment-143109739
  it('should compose w/ other compositions', async () => {
    const called: number[] = []
    const step =
      (n: number): Middleware =>
      (ctx, next) => {
        called[called.length] = n
        const pending = next()
        return pending
      }
    const inner = compose([step(1), step(2)])
    await compose([inner, step(3)])({})
    assert.deepStrictEqual(called, [1, 2, 3])
  })

  it('should return a valid middleware', async () => {
    let val = 0
    const count: Middleware = (ctx, next) => {
      val++
      const pending = next()
      return pending
    }
    await compose([compose([count, count]), count])({})
    assert.strictEqual(val, 3)
  })

  it('should not affect the original middleware array', () => {
    const pass: Middleware = (ctx, next) => next()
    const middleware = [pass]
    compose(middleware)
    assert.deepStrictEqual(middleware, [pass])
  })
}

function testTerminalMiddleware() {
  it('should compose w/ next', async () => {
    let called = false
    await compose([])({}, () => {
      called = true
    })
    assert(called)
  })

  it('should return last return value', async () => {
    const first: Middleware = async (context, next) => {
      const val = await next()
      assert.strictEqual(val, 2)
      return 1
    }

    const second: Middleware = async (context, next) => {
      const val = await next()
      assert.strictEqual(val, 0)
      return 2
    }

    const next = () => 0
    const value = await compose([first, second])({}, next)
    assert.strictEqual(value, 1)
  })

  it('should not get stuck on the passed in next', async () => {
    const ctx = { middleware: 0, next: 0 }
    const middleware: compose.Middleware<typeof ctx> = (ctx, next) => {
      ctx.middleware++
      const pending = next()
      return pending
    }
    await compose([middleware])(ctx, (ctx, next) => {
      ctx.next++
      const pending = next()
      return pending
    })
    assert.strictEqual(ctx.middleware, 1)
    assert.strictEqual(ctx.next, 1)
  })
}

function testOverlappingCalls() {
  it('should track next() independently for overlapping calls', async () => {
    const pending = Promise.withResolvers<void>()
    const run = compose([
      async (ctx, next) => {
        await pending.promise
        const result = next()
        return result
      }
    ])
    const first = run({}, () => 'first')
    const second = run({}, () => 'second')
    pending.resolve()

    assert.strictEqual(await second, 'second')
    assert.strictEqual(await first, 'first')
  })
}

function testDuplicateNext() {
  it('should reject a second next() without running downstream twice', async () => {
    let calls = 0
    const run = compose([
      async (ctx, next) => {
        await next()
        await next()
      },
      () => {
        calls++
      }
    ])

    await assert.rejects(run({}), /next\(\) called multiple times/)
    assert.strictEqual(calls, 1)
  })

  it('should reject a second next() while the first is pending', async () => {
    const pending = Promise.withResolvers<void>()
    const run = compose([
      async (ctx, next) => {
        const first = next()
        const duplicate = assert.rejects(next(), /next\(\) called multiple times/)
        pending.resolve()
        await first
        await duplicate
      },
      () => pending.promise
    ])

    await run({})
  })
}

function testDevErrors() {
  it('should warn when middleware returns before downstream finishes', async (t) => {
    const warn = t.mock.method(process, 'emitWarning', () => {})
    await checkEarlyReturn()
    assert.strictEqual(warn.mock.callCount(), 1)
    const [message] = warn.mock.calls[0].arguments
    assert(typeof message === 'string')
    assert.match(message, /resolved before downstream/)
  })
}

async function checkSilentReturn(t: TestContext) {
  const warn = t.mock.method(process, 'emitWarning', () => {})
  await checkEarlyReturn()
  assert.strictEqual(warn.mock.callCount(), 0)
}

async function checkEarlyReturn() {
  const pending = Promise.withResolvers<string>()
  let downstream: Promise<unknown> | undefined
  const run = compose([
    (ctx, next) => next(),
    (ctx, next) => {
      downstream = next()
      return 'upstream'
    },
    () => pending.promise
  ])
  try {
    assert.strictEqual(await run({}), 'upstream')
  } finally {
    pending.resolve('downstream')
  }
  assert.strictEqual(await downstream, 'downstream')
}

function useEnvironment(mode?: string) {
  const original = process.env

  before(() => {
    process.env = { ...original, NODE_ENV: mode } // Make a copy
  })

  after(() => {
    process.env = original // Restore old environment
  })
}

describe('Koa Compose', function () {
  useEnvironment('production')
  testBaseFunctionality()
  it('should return while downstream is pending without warning', checkSilentReturn)
})

describe('Koa Compose - Default', function () {
  useEnvironment()
  it('should return without warning when NODE_ENV is unset', checkSilentReturn)
})

describe('Koa Compose - Dev', function () {
  useEnvironment('development')
  testBaseFunctionality()
  testDevErrors()
})
