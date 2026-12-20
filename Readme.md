
# koa-compose

[![NPM version][npm-image]][npm-url]
[![Node.js CI](https://github.com/koajs/compose/actions/workflows/node.js.yml/badge.svg?branch=master&event=push)](https://github.com/koajs/compose/actions/workflows/node.js.yml)
[![Test coverage][codecov-image]][codecov-url]
[![License][license-image]][license-url]
[![Downloads][downloads-image]][downloads-url]

 Compose middleware specifically for Koa.

## Installation

`koa-compose` v5 requires Node.js 22 or later.

```sh
npm install koa-compose
```

For Node.js 18 or 20, install `koa-compose@4`.

## Maintainers

- [@jonathanong](https://github.com/jonathanong) (lead) · [@jongleberry](https://twitter.com/jongleberry) on X

[Release instructions](.github/RELEASING.md)

## API

### `compose(...middleware)`

`compose` combines an array of functions into a single Koa middleware function.
Arrays can be nested. Starting in 4.3.1, you can also pass functions and arrays
as separate arguments.

```js
const compose = require('koa-compose')

compose([a, b, c])
compose(a, b, c)
compose(a, [b, [c]])
```

In all three examples, `next()` passes control from `a` to `b` and from `b` to `c`.

If you pass a single flat array, later changes to it affect subsequent calls.
`compose` flattens nested arrays once, so later changes to them have no effect.

TypeScript declarations are included. Use `import compose = require('koa-compose')`
to infer the combined middleware context in all three examples.

For a stack marked `as const`, a typed result gives inline callbacks their context.

```ts
import type Koa = require('koa')
import compose = require('koa-compose')

type State = { user: string }
declare const auth: Koa.Middleware<State>

const handler: Koa.Middleware<State> = compose([
  auth,
  [(ctx, next) => {
    ctx.state.user = ctx.state.user.trim()
    return next()
  }]
] as const)
```

With `NODE_ENV=development`, `koa-compose` warns if middleware finishes before
`next()` settles, usually because an `await` or `return` is missing.

## Testing

Run `npm test` for unit and type checks. Run `npm run bench` to compare dispatch
through 1, 10, and 50 middleware functions in production and development.

## License

  MIT

[npm-image]: https://img.shields.io/npm/v/koa-compose.svg?style=flat-square
[npm-url]: https://npmjs.org/package/koa-compose
[codecov-image]: https://img.shields.io/codecov/c/github/koajs/compose/master.svg?style=flat-square
[codecov-url]: https://codecov.io/github/koajs/compose
[license-image]: https://img.shields.io/npm/l/koa-compose.svg?style=flat-square
[license-url]: LICENSE
[downloads-image]: https://img.shields.io/npm/dm/koa-compose.svg?style=flat-square
[downloads-url]: https://npmjs.org/package/koa-compose
