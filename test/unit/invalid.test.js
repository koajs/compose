'use strict'

const assert = require('node:assert/strict')
const { it } = require('node:test')
const compose = require('../..')

const invalid = [1, true, 'string', {}, undefined, Symbol('test')]

// Exercise JavaScript calls that the TypeScript declarations reject.
it('rejects invalid mapper indices', () => {
  const stack = [() => {}]
  assert.throws(() => compose(stack, -1), TypeError)
  assert.throws(() => compose(stack, 0.5), TypeError)
  assert.throws(() => compose(stack, '0'), TypeError)
})

it('rejects mismatched mapper arguments', () => {
  const stack = [() => {}]
  assert.throws(() => compose(stack, 0, undefined), TypeError)
  assert.throws(() => compose(stack, 0, {}), TypeError)
  assert.throws(() => compose(stack, 0, [() => {}]), TypeError)
  assert.throws(() => compose(stack, 0, [stack], null), TypeError)
})

it('rejects sparse middleware arrays', () => {
  const sparse = []
  sparse.length = 1
  assert.throws(() => compose(sparse), TypeError)
  assert.throws(() => compose([[sparse]]), TypeError)
  assert.throws(() => compose(sparse, () => {}), TypeError)
  sparse[1] = [() => {}]
  assert.throws(() => compose(sparse), TypeError)
})

it('rejects non-function middleware', () => {
  for (const value of invalid) {
    assert.throws(() => compose(value), TypeError)
    assert.throws(() => compose([value]), TypeError)
  }
})

it('rejects non-function middleware in nested arrays', () => {
  for (const value of invalid) {
    assert.throws(() => compose([[value]]), TypeError)
  }
})
