import type compose = require('./index')

type Middleware = compose.Middleware<unknown>
type Dispatch = <C>(ctx: C, next?: compose.Middleware<C>) => Promise<unknown>

export const composeSlim =
  (middleware: Middleware[]): Dispatch =>
  (ctx, next) => {
    let index = -1
    const result = dispatch(0)
    return result

    function dispatch(i: number): Promise<unknown> {
      const repeated = i <= index
      if (repeated) {
        const duplicate = Promise.reject(new Error('next() called multiple times'))
        return duplicate
      }
      index = i
      try {
        const fn = i === middleware.length ? next : middleware[i]
        const value = fn ? fn(ctx, dispatch.bind(null, i + 1)) : undefined
        const pending = Promise.resolve(value)
        return pending
      } catch (err) {
        const rejected = Promise.reject(err)
        return rejected
      }
    }
  }

export const composeDev: typeof composeSlim = (middleware) => (ctx, next) => {
  const dispatch = async (i: number): Promise<unknown> => {
    const fn = i === middleware.length ? next : middleware[i]
    if (!fn) return

    let nextCalled = false
    let nextResolved = false
    const nextProxy = async () => {
      if (nextCalled) throw Error('next() called multiple times')
      nextCalled = true
      try {
        const downstream = await dispatch(i + 1)
        return downstream
      } finally {
        nextResolved = true
      }
    }
    const result = await fn(ctx, nextProxy)
    const disconnected = nextCalled && !nextResolved
    if (disconnected) {
      process.emitWarning(
        'Middleware resolved before downstream.\n\tYou are probably missing an await or return'
      )
    }
    return result
  }
  const result = dispatch(0)
  return result
}
