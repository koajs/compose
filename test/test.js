'use strict'

/* eslint-env jest */
const { describe, it, before, after } = require('node:test')
const compose = require('..')
const assert = require('assert')

function wait (ms) {
  return new Promise((resolve) => setTimeout(resolve, ms || 1))
}

function isPromise (x) {
  return x && typeof x.then === 'function'
}

function testBaseFunctionality () {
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

  it('should reject invalid mapper arguments', () => {
    const stack = [() => {}]
    assert.throws(() => compose(stack, -1), TypeError)
    assert.throws(() => compose(stack, 0.5), TypeError)
    assert.throws(() => compose(stack, '0'), TypeError)
    assert.throws(() => compose(stack, 0, {}), TypeError)
    assert.throws(() => compose(stack, 0, [() => {}]), TypeError)
    assert.throws(() => compose(stack, 0, [stack], null), TypeError)
  })

  it('should run middleware added between calls to the same composition', async () => {
    const stack = []
    const run = compose(stack)
    let calls = 0

    await run({})
    stack[0] = () => { calls++ }
    await run({})

    assert.strictEqual(calls, 1)
  })

  it('should compose functions and nested arrays in argument order', async () => {
    const first = async (ctx, next) => {
      ctx.value = 'first'
      await next()
    }
    const second = ctx => { ctx.value += ' second' }
    const ctx = {}

    await compose(first, [[second]])(ctx)
    assert.strictEqual(ctx.value, 'first second')

    const mixed = {}
    await compose([first], second, [])(mixed)
    assert.strictEqual(mixed.value, 'first second')

    const nested = {}
    await compose([[first, [second]]])(nested)
    assert.strictEqual(nested.value, 'first second')
  })

  it('should read replacements and removals from the same stack', async () => {
    const stack = [() => 'original']
    const run = compose(stack)

    stack[0] = () => 'replacement'
    assert.strictEqual(await run({}), 'replacement')
    stack.length = 0
    assert.strictEqual(await run({}), undefined)
  })

  it('should work', async () => {
    const arr = []
    const stack = []

    stack.push(async (context, next) => {
      arr.push(1)
      await wait(1)
      await next()
      await wait(1)
      arr.push(6)
    })

    stack.push(async (context, next) => {
      arr.push(2)
      await wait(1)
      await next()
      await wait(1)
      arr.push(5)
    })

    stack.push(async (context, next) => {
      arr.push(3)
      await wait(1)
      await next()
      await wait(1)
      arr.push(4)
    })

    await compose(stack)({})
    assert.deepStrictEqual(arr, [1, 2, 3, 4, 5, 6])
  })

  it('should be able to be called twice', () => {
    const stack = []

    stack.push(async (context, next) => {
      context.arr.push(1)
      await wait(1)
      await next()
      await wait(1)
      context.arr.push(6)
    })

    stack.push(async (context, next) => {
      context.arr.push(2)
      await wait(1)
      await next()
      await wait(1)
      context.arr.push(5)
    })

    stack.push(async (context, next) => {
      context.arr.push(3)
      await wait(1)
      await next()
      await wait(1)
      context.arr.push(4)
    })

    const fn = compose(stack)
    const ctx1 = { arr: [] }
    const ctx2 = { arr: [] }
    const out = [1, 2, 3, 4, 5, 6]

    return fn(ctx1).then(() => {
      assert.deepEqual(out, ctx1.arr)
      return fn(ctx2)
    }).then(() => {
      assert.deepEqual(out, ctx2.arr)
    })
  })

  it('should create next functions that return a Promise', async function () {
    const stack = []
    const arr = []
    for (let i = 0; i < 5; i++) {
      stack.push((context, next) => {
        const result = next()
        arr.push(result)
        return result
      })
    }

    await compose(stack)({})

    assert.strictEqual(arr.length, stack.length)
    for (const next of arr) {
      assert(isPromise(next), 'one of the functions next is not a Promise')
    }
  })

  it('should work with 0 middleware', function () {
    return Promise.all([
      compose()({}),
      compose([])({}),
      compose([[]])({}),
      compose([], [])({})
    ])
  })

  it('should only accept middleware as functions', () => {
    const sparse = []
    sparse.length = 1
    assert.throws(() => compose(sparse), TypeError)
    assert.throws(() => compose([[sparse]]), TypeError)
    assert.throws(() => compose(sparse, () => {}), TypeError)
    sparse[1] = [() => {}]
    assert.throws(() => compose(sparse), TypeError)
    const badTypes = [1, true, 'string', {}, undefined, Symbol('test')]
    badTypes.forEach((badType) => {
      assert.throws(() => compose(badType), TypeError)
      assert.throws(() => compose([badType]), TypeError)
      assert.throws(() => compose([[badType]]), TypeError)
    })
  })

  it('should work when yielding at the end of the stack', async () => {
    const stack = []
    let called = false

    stack.push(async (ctx, next) => {
      await next()
      called = true
    })

    await compose(stack)({})
    assert(called)
  })

  it('should read middleware once at composition and reject a later lookup error', async () => {
    const stack = []
    const error = new Error('middleware lookup failed')
    let read = false
    Object.defineProperty(stack, 0, {
      get () {
        if (read) throw error
        read = true
        return () => {}
      }
    })

    const run = compose(stack)
    await assert.rejects(run({}), err => err === error)
  })

  it('should reject on errors in middleware', () => {
    const stack = []

    stack.push(() => { throw new Error() })

    return assert.rejects(
      compose(stack)({}),
      /Error/
    )
  })

  it('should keep the context', () => {
    const ctx = {}

    const stack = []

    stack.push(async (ctx2, next) => {
      await next()
      assert.deepStrictEqual(ctx2, ctx)
    })

    stack.push(async (ctx2, next) => {
      await next()
      assert.deepStrictEqual(ctx2, ctx)
    })

    stack.push(async (ctx2, next) => {
      await next()
      assert.deepStrictEqual(ctx2, ctx)
    })

    return compose(stack)(ctx)
  })

  it('should catch downstream errors', async () => {
    const arr = []
    const stack = []

    stack.push(async (ctx, next) => {
      arr.push(1)
      try {
        arr.push(6)
        await next()
        arr.push(7)
      } catch (err) {
        arr.push(2)
      }
      arr.push(3)
    })

    stack.push(async (ctx, next) => {
      arr.push(4)
      throw new Error()
    })

    await compose(stack)({})
    assert.deepStrictEqual(arr, [1, 6, 4, 2, 3])
  })

  it('should compose w/ next', () => {
    let called = false

    return compose([])({}, async () => {
      called = true
    }).then(function () {
      assert(called)
    })
  })

  it('should handle errors in wrapped non-async functions', () => {
    const stack = []

    stack.push(function () {
      throw new Error()
    })

    return assert.rejects(
      compose(stack)({}),
      /Error/
    )
  })

  // https://github.com/koajs/compose/pull/27#issuecomment-143109739
  it('should compose w/ other compositions', () => {
    const called = []

    return compose([
      compose([
        (ctx, next) => {
          called.push(1)
          return next()
        },
        (ctx, next) => {
          called.push(2)
          return next()
        }
      ]),
      (ctx, next) => {
        called.push(3)
        return next()
      }
    ])({}).then(() => assert.deepEqual(called, [1, 2, 3]))
  })

  it('should return a valid middleware', () => {
    let val = 0
    return compose([
      compose([
        (ctx, next) => {
          val++
          return next()
        },
        (ctx, next) => {
          val++
          return next()
        }
      ]),
      (ctx, next) => {
        val++
        return next()
      }
    ])({}).then(function () {
      assert.strictEqual(val, 3)
    })
  })

  it('should return last return value', () => {
    const stack = []

    stack.push(async (context, next) => {
      const val = await next()
      assert.strictEqual(val, 2)
      return 1
    })

    stack.push(async (context, next) => {
      const val = await next()
      assert.strictEqual(val, 0)
      return 2
    })

    const next = () => 0
    return compose(stack)({}, next).then(function (val) {
      assert.strictEqual(val, 1)
    })
  })

  it('should not affect the original middleware array', () => {
    const middleware = []
    const fn1 = (ctx, next) => {
      return next()
    }
    middleware.push(fn1)

    for (const fn of middleware) {
      assert.equal(fn, fn1)
    }

    compose(middleware)

    for (const fn of middleware) {
      assert.equal(fn, fn1)
    }
  })

  it('should track next() independently for overlapping calls', async () => {
    const run = compose([(ctx, next) => next()])
    const first = run({}, async () => 'first')
    const second = run({}, async () => 'second')

    assert.strictEqual(await second, 'second')
    assert.strictEqual(await first, 'first')
  })

  it('should reject a second next() without running downstream twice', async () => {
    let calls = 0
    const run = compose([
      async (ctx, next) => {
        await next()
        await next()
      },
      () => { calls++ }
    ])

    await assert.rejects(run({}), /next\(\) called multiple times/)
    assert.strictEqual(calls, 1)
  })

  it('should reject a second next() while the first is pending', async () => {
    let release
    const pending = new Promise(resolve => { release = resolve })
    const run = compose([
      async (ctx, next) => {
        const first = next()
        const duplicate = assert.rejects(next(), /next\(\) called multiple times/)
        release()
        await first
        await duplicate
      },
      () => pending
    ])

    await run({})
  })

  it('should not get stuck on the passed in next', () => {
    const middleware = [(ctx, next) => {
      ctx.middleware++
      return next()
    }]
    const ctx = {
      middleware: 0,
      next: 0
    }

    return compose(middleware)(ctx, (ctx, next) => {
      ctx.next++
      return next()
    }).then(() => {
      assert.strictEqual(ctx.middleware, 1)
      assert.strictEqual(ctx.next, 1)
    })
  })
}

function testDevErrors () {
  it('should only accept middleware as functions', () => {
    assert.throws(() => compose([{}]), TypeError)
  })

  it('should warn when middleware returns before downstream finishes', async t => {
    const warn = t.mock.method(process, 'emitWarning', () => {})
    await checkEarlyReturn()
    assert.strictEqual(warn.mock.callCount(), 1)
    assert.match(warn.mock.calls[0].arguments[0], /resolved before downstream/)
  })
}

async function checkEarlyReturn () {
  let release
  const pending = new Promise(resolve => { release = resolve })
  let downstream
  const run = compose([
    (ctx, next) => next(),
    (ctx, next) => {
      downstream = next()
      return 'upstream'
    },
    () => pending
  ])
  try {
    assert.strictEqual(await run({}), 'upstream')
  } finally {
    release('downstream')
  }
  assert.strictEqual(await downstream, 'downstream')
}

async function checkSilentReturn (t) {
  const warn = t.mock.method(process, 'emitWarning', () => {})
  await checkEarlyReturn()
  assert.strictEqual(warn.mock.callCount(), 0)
}

function useEnvironment (mode) {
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
