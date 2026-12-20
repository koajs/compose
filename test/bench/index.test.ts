import { table } from 'node:console'
import compose = require('../..')

const pass: compose.Middleware<unknown> = (ctx, next) => next()

async function benchmark () {
  const { Bench } = await import('tinybench')
  const bench = new Bench({ time: 500, throws: true })

  const ctx = {}
  for (const size of [1, 10, 50]) {
    const stack = Array<compose.Middleware<unknown>>(size).fill(pass)
    const production = createRunner('production', stack)
    const development = createRunner('development', stack)
    bench.add(`production × ${size}`, () => production(ctx), { async: true })
    bench.add(`development × ${size}`, () => development(ctx), { async: true })
  }

  await bench.run()
  table(bench.table())
}

function createRunner (mode: 'production' | 'development', stack: compose.Middleware<unknown>[]) {
  const original = process.env
  try {
    process.env = { ...original, NODE_ENV: mode }
    const run = compose(stack)
    return run
  } finally {
    process.env = original
  }
}

benchmark()
