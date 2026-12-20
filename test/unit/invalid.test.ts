import assert = require('node:assert/strict')
import { it } from 'node:test'
import compose = require('../..')

const invalid = [1, true, 'string', {}, undefined, Symbol('test')]

it('rejects invalid mapper indices', () => {
  const stack = [() => {}]
  assertInvalid(stack, -1)
  assertInvalid(stack, 0.5)
  assertInvalid(stack, '0')
})

it('rejects mismatched mapper arguments', () => {
  const stack = [() => {}]
  assertInvalid(stack, 0, undefined)
  assertInvalid(stack, 0, {})
  assertInvalid(stack, 0, [() => {}])
  assertInvalid(stack, 0, [stack], null)
})

it('rejects sparse middleware arrays', () => {
  const sparse = Array<unknown>(1)
  assertInvalid(sparse)
  assertInvalid([[sparse]])
  assertInvalid(sparse, () => {})
  sparse[1] = [() => {}]
  assertInvalid(sparse)
})

it('rejects non-function middleware', () => {
  invalid.forEach((value) => {
    assertInvalid(value)
    assertInvalid([value])
  })
})

it('rejects non-function middleware in nested arrays', () => {
  invalid.forEach((value) => assertInvalid([[value]]))
})

// Exercise JavaScript calls that the TypeScript declarations reject.
function assertInvalid(...args: unknown[]) {
  assert.throws(() => Reflect.apply(compose, undefined, args), TypeError)
}
