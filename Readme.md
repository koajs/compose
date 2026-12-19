
# koa-compose

[![NPM version][npm-image]][npm-url]
[![Node.js CI](https://github.com/koajs/compose/actions/workflows/node.js.yml/badge.svg?branch=master&event=push)](https://github.com/koajs/compose/actions/workflows/node.js.yml)
[![Test coverage][codecov-image]][codecov-url]
[![License][license-image]][license-url]
[![Downloads][downloads-image]][downloads-url]

 Compose middleware specifically for Koa.

## Installation

```sh
npm install koa-compose
```

## Maintainers

- [@jonathanong](https://github.com/jonathanong) (lead) · [@jongleberry](https://twitter.com/jongleberry) on X

[Release instructions](.github/RELEASING.md)

## API

### `compose(...middleware)`

`compose` combines an array of functions into a single Koa middleware function.
Arrays can be nested. Starting in 4.3.0, you can also pass functions and arrays
as separate arguments.

```js
const compose = require('koa-compose')

compose([a, b, c])
compose(a, b, c)
compose(a, [b, [c]])
```

In all three examples, `next()` passes control from `a` to `b` and from `b` to `c`.

With `NODE_ENV=development`, `koa-compose` warns if middleware finishes before
`next()` settles, usually because an `await` or `return` is missing.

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
