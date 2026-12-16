'use strict'

/**
 * @typedef {import("koa").Middleware} Middleware
 * @typedef {(Middleware | MiddlewareStack)[]} MiddlewareStack
 */

/**
 * Compose `middleware` returning
 * a fully valid middleware comprised
 * of all those which are passed.
 *
 * @param {...(Middleware | MiddlewareStack)} middleware
 * @return {Middleware}
 * @api public
 */

const compose = (...middleware) => {
  const [first] = middleware
  const singleStack = middleware.length === 1 && Array.isArray(first)
  const stack = singleStack ? first : middleware
  /** @type {Middleware[]} */
  const flat = []
  const nested = collect(stack, flat)
  const funcs = nested ? flat : /** @type {Middleware[]} */ (stack)

  const production = process.env.NODE_ENV === 'production'
  const run = production ? composeSlim(funcs) : composeDev(funcs)
  return run
}

/**
 * @param {MiddlewareStack} stack
 * @param {Middleware[]} funcs
 * @return {boolean} Whether the stack contained nested arrays.
 */
function collect (stack, funcs) {
  let nested = false
  for (const fn of stack) {
    if (Array.isArray(fn)) {
      nested = true
      collect(fn, funcs)
      continue
    }
    if (typeof fn !== 'function') throw new TypeError('Middleware must be composed of functions!')
    funcs[funcs.length] = fn
  }
  return nested
}

/**
 * @param {Middleware[]} middleware
 * @return {Middleware}
 */
const composeSlim = (middleware) => (ctx, next) => {
  let index = -1
  const result = dispatch(0)
  return result

  /**
   * @param {number} i
   * @return {Promise<unknown>}
   */
  function dispatch (i) {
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

/** @type {typeof composeSlim} */
const composeDev = (middleware) => async (ctx, next) => {
  /** @param {number} i */
  const dispatch = async (i) => {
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
      throw Error(
        'Middleware resolved before downstream.\n\tYou are probably missing an await or return'
      )
    }
    return result
  }
  const result = dispatch(0)
  return result
}

/**
 * Expose compositor.
 */

module.exports = compose
