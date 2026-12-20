import type Koa = require('koa')
import compose = require('..')

type IsAny<T> = 0 extends 1 & T ? true : false
type Accepts<F, Args extends unknown[]> = F extends (...args: Args) => unknown ? true : false
type HasKey<T, Key extends PropertyKey> = Key extends keyof T ? true : false

declare function expectFalse<T extends false>(): T

declare const auth: Koa.Middleware<{ user: string }, { login(): void }, unknown>
declare const trace: Koa.Middleware<{ id: number }, { log(): void }, unknown>
const flat = compose([auth, trace])
const variadic = compose(auth, trace)
const nested = compose(auth, [[trace]])
const readonlyKoa: typeof flat = compose([
  auth,
  [
    trace,
    (ctx, next) => {
      ctx.state.user.toUpperCase()
      ctx.state.id.toFixed()
      ctx.login()
      ctx.log()
      expectFalse<IsAny<typeof ctx.state.user | typeof ctx.state.id>>()
      const pending = next()
      return pending
    }
  ]
] as const)
declare const ctx: Parameters<typeof flat | typeof variadic | typeof nested>[0]

ctx.state.user.toUpperCase()
ctx.state.id.toFixed()
ctx.login()
ctx.log()
expectFalse<HasKey<typeof ctx.state, 'missing'>>()
expectFalse<IsAny<typeof ctx.state.user | typeof ctx.state.id | typeof ctx.body>>()

flat(ctx)
variadic(ctx, () => Promise.resolve())
nested(ctx)
readonlyKoa(ctx)

declare const first: compose.Middleware<{ first: string }>
declare const second: compose.Middleware<{ second: number }>
const run = compose([first, [second]] as const)
const result = run({ first: 'a', second: 2 })
expectFalse<IsAny<Awaited<typeof result>>>()
run({ first: 'a', second: 2 }, () => 0)
run({ first: 'a', second: 2, count: 0 }, (ctx) => {
  ctx.count++
  expectFalse<IsAny<typeof ctx.count>>()
})
run({ first: 'a', second: 2 }, (ctx, next) => {
  ctx.first.toUpperCase()
  ctx.second.toFixed()
  expectFalse<IsAny<typeof ctx.first | typeof ctx.second>>()
  const downstream = next()
  expectFalse<IsAny<Awaited<typeof downstream>>>()
  return downstream
})

compose(first, (ctx, next) => {
  ctx.first.toUpperCase()
  expectFalse<HasKey<typeof ctx.first, 'toFixed'>>()
  const pending = next()
  return pending
})

const nestedInline = compose([
  first,
  [
    (ctx, next) => {
      ctx.first.toUpperCase()
      expectFalse<HasKey<typeof ctx.first, 'toFixed'>>()
      const pending = next()
      return pending
    }
  ]
])
nestedInline({ first: 'a' })

const readonlyInline = compose([
  first,
  [
    second,
    (ctx, next) => {
      ctx.first.toUpperCase()
      ctx.second.toFixed()
      expectFalse<IsAny<typeof ctx.first | typeof ctx.second>>()
      const pending = next()
      return pending
    }
  ]
] as const) satisfies typeof run
readonlyInline({ first: 'a', second: 2 })
expectFalse<Accepts<typeof readonlyInline, [{ first: string }]>>()
expectFalse<Accepts<typeof readonlyInline, [{ second: number }]>>()

const combined = compose(
  first,
  (ctx, next) => {
    ctx.first.toUpperCase()
    ctx.second.toFixed()
    expectFalse<IsAny<typeof ctx.first | typeof ctx.second>>()
    const pending = next()
    return pending
  },
  [[second]]
)
combined({ first: 'a', second: 2 })
expectFalse<Accepts<typeof run | typeof combined, [{ first: string }]>>()
expectFalse<Accepts<typeof run | typeof combined, [{ second: number }]>>()

compose([first, (ctx: { second: number }) => ctx.second])({ first: 'a', second: 2 })
expectFalse<Accepts<typeof compose, [typeof first, [[false]]]>>()

const stacks = [[first], [first]]
expectFalse<Accepts<typeof compose, [(typeof stacks)[number], number, undefined]>>()
const [mapped] = stacks.map(compose)
const [from] = Array.from(stacks, compose)
mapped({ first: 'a' })
from({ first: 'a' })
expectFalse<Accepts<typeof nestedInline | typeof mapped | typeof from, [{}]>>()
compose<{ first: string }>([first])
