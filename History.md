
Releases after 4.3.1 are listed on
[GitHub Releases](https://github.com/koajs/compose/releases).

4.3.1
=====

Changes since 4.1.0. Version [4.2.0](https://www.npmjs.com/package/koa-compose/v/4.2.0)
was deprecated after it broke updates to flat middleware arrays (#106).
That change was reverted. The [4.3.0 release](https://github.com/koajs/compose/actions/runs/50449760851)
stopped before publishing to npm.

 * accept middleware as separate arguments as well as an array, for example
   `compose(a, b, c)` and `compose(a, [b, [c]])`. Calling `compose` with
   something other than an array no longer throws
   `Middleware stack must be an array!` (#149)
 * flatten nested middleware arrays to any depth when `compose` is called
   (#199). Flat arrays are still read on every request, as in 4.1.0
 * ignore the callback index and source array when composing each stack
   with `stacks.map(compose)` or `Array.from(stacks, compose)` (#200)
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
