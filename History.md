
Releases after 4.3.0 are listed on
[GitHub Releases](https://github.com/koajs/compose/releases).

4.3.0
=====

Compared with 4.1.0, the last version on npm. The `v4.2.0` git tag (2020)
was never published to npm, and its one change was reverted.

 * accept middleware as separate arguments as well as an array:
   `compose(a, b, c)` and `compose(a, [b, [c]])`. Calling `compose` with
   something other than an array no longer throws
   `Middleware stack must be an array!` (#149)
 * flatten nested middleware arrays to any depth (#199). A nested array is
   read once, when `compose` is called; a flat array is still read on every
   request, as in 4.1.0
 * keep `stacks.map(compose)` and `Array.from(stacks, compose)` composing each
   stack, not the map callback's index and source array (#200)
 * with `NODE_ENV=development`, emit a process warning when a middleware
   finishes before the `next()` it called has settled, usually a missing
   `await` or `return` (#148, #196, #200)
 * add JSDoc types based on `@types/koa` (#150, #197)
 * test with `node:test` on Node.js 18, 20, 22 and 24 in GitHub Actions (#181)
 * add the LICENSE file (#110)

4.1.0 / 2018-05-22
==================

  * improve: reduce stack trace by removing useless function call (#95)

4.0.0 / 2017-04-12
==================

 * remove `any-promise` as a dependency

3.2.1 / 2016-10-26
==================

 * revert add variadric support #65 - introduced an unintended breaking change

3.2.0 / 2016-10-25
==================

 * fix #60 infinite loop when calling next https://github.com/koajs/compose/pull/61
 * add variadric support https://github.com/koajs/compose/pull/65

3.1.0 / 2016-03-17
==================

 * add linting w/ standard
 * use `any-promise` so that the promise engine is configurable

3.0.0 / 2015-10-19
==================

 * change middleware signature to `async (ctx, next) => await next()` for `koa@2`.
   See https://github.com/koajs/compose/pull/27 for more information.

2.3.0 / 2014-05-01
==================

 * remove instrumentation

2.2.0 / 2014-01-22
==================

 * add `fn._name` for debugging

2.1.0 / 2013-12-22
==================

 * add debugging support
 * improve performance ~15%

2.0.1 / 2013-12-21
==================

  * update co to v3
  * use generator delegation

2.0.0 / 2013-11-07
==================

  * change middleware signature expected
