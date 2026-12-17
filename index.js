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
  const singleStack = Array.isArray(first) && (middleware.length === 1 || isMapCall(middleware))
  const stack = singleStack ? first : middleware
  /** @type {Middleware[]} */
  const flat = []
  const nested = collect(stack, flat)
  const funcs = nested ? flat : /** @type {Middleware[]} */ (stack)

  const development = process.env.NODE_ENV === 'development'
  const run = development ? composeDev(funcs) : composeSlim(funcs)
  return run
}

/**
 * Array.from passes (stack, index). Array.prototype.map also passes the source array.
 * @param {unknown[]} args
 */
function isMapCall (args) {
  const [stack, index, stacks] = args
  const validIndex = typeof index === 'number' && Number.isSafeInteger(index) && index >= 0
  if (!validIndex) return false
  if (args.length === 2) return true
  const matches = args.length === 3 && Array.isArray(stacks) && stacks[index] === stack
  return matches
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
      process.emitWarning(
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
