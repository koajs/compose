import { composeDev, composeSlim } from './dispatch'

type Next = () => Promise<unknown>

declare namespace compose {
  type Middleware<T> = (context: T, next: Next) => unknown
  type ComposedMiddleware<T> = {
    <C extends T>(context: unknown extends C ? T : C, next?: Middleware<C>): Promise<unknown>
    (context: T, next?: Middleware<T>): Promise<unknown>
  }
}

type Middleware = compose.Middleware<unknown>
type StackEntry<T> = ((context: T, next: Next) => unknown) | Stack<T>
type Stack<T> = readonly StackEntry<T>[]
type MapperArgs<T> =
  | [stack: Stack<T>, index: number]
  | [stack: Stack<T>, index: number, stacks: readonly Stack<T>[]]

type CombinedContext<Contexts extends readonly unknown[]> =
  {
    [K in keyof Contexts]: compose.Middleware<Contexts[K]>
  }[number] extends compose.Middleware<infer C>
    ? C
    : never

type MiddlewareArgs<Contexts extends readonly unknown[]> =
  | {
      [K in keyof Contexts]: StackEntry<Contexts[K] & CombinedContext<Contexts>>
    }
  | readonly [MiddlewareArgs<Contexts>]

const isArray: (value: unknown) => value is readonly unknown[] = Array.isArray

/** Compose middleware into a single Koa middleware function. */
const compose = <C = unknown, Contexts extends readonly unknown[] = C[]>(
  ...middleware: MiddlewareArgs<Contexts> | MapperArgs<CombinedContext<Contexts>>
): compose.ComposedMiddleware<C & CombinedContext<Contexts>> => {
  const [first] = middleware
  const singleStack = isArray(first) && (middleware.length === 1 || isMapCall(middleware))
  const stack = singleStack ? first : (middleware as Stack<never>)
  const flat: compose.Middleware<never>[] = []
  const nested = collect(stack, flat)
  const funcs = (nested ? flat : stack) as Middleware[]

  const development = process.env.NODE_ENV === 'development'
  const run = development ? composeDev(funcs) : composeSlim(funcs)
  return run
}

/**
 * Array.from passes (stack, index). Array.prototype.map also passes the source array.
 */
function isMapCall(args: readonly unknown[]) {
  const [stack, index, stacks] = args
  const validIndex = typeof index === 'number' && Number.isSafeInteger(index) && index >= 0
  if (!validIndex) return false
  if (args.length === 2) return true
  const matches = args.length === 3 && isArray(stacks) && stacks[index] === stack
  return matches
}

/** Returns whether the stack contained nested arrays. */
function collect(stack: Stack<never>, funcs: compose.Middleware<never>[]): boolean {
  let nested = false
  for (const fn of stack) {
    if (isArray(fn)) {
      nested = true
      collect(fn, funcs)
      continue
    }
    if (typeof fn !== 'function') throw new TypeError('Middleware must be composed of functions!')
    funcs[funcs.length] = fn
  }
  return nested
}

export = compose
