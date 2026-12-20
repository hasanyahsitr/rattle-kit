import { parseArgs } from 'node:util'
import { readFile } from 'node:fs/promises'
import { writeCrate } from '../core/crate.ts'
import { provider, translate, deterministic } from '../core/convert.ts'
import { run } from '../core/runner.ts'
import { verifyAndFix } from './loop.ts'
import { analyzeCommand, analyzeUsage } from './analyze.ts'

async function main() {
  if (process.argv[2] === 'analyze') return analyzeCommand(process.argv.slice(3))
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      verify: { type: 'boolean' },
      out: { type: 'string', default: 'rattle-out' },
      model: { type: 'string' },
      'dry-run': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  const usage =
    'npx rust2rattle <dosya.rs> [--verify] [--out klasör] [--model anthropic|openai|gemini] [--dry-run]'
  if (values.help) return console.log(usage + '\n' + analyzeUsage)
  if (positionals.length !== 1 || !positionals[0]?.endsWith('.rs')) throw Error(usage)
  const rust = await readFile(positionals[0], 'utf8')
  if (Buffer.byteLength(rust) > 32768) throw Error('En fazla 32 KiB Rust kodu kabul edilir.')
  const model = values['dry-run'] ? null : provider(values.model)
  let source = model ? await translate(rust, model) : deterministic(rust)
  if (values.verify) {
    const checked = await verifyAndFix(
      source,
      run,
      model ? (s, e) => translate(rust, model, s, e) : undefined,
    )
    source = checked.source
    console.error(JSON.stringify({ repairs: checked.repairs, ...checked.last }, null, 2))
    if (!checked.last.ok) process.exitCode = 1
  }
  const files = await writeCrate(values.out, 'kit', source)
  console.log(
    values.out,
    files.join(', '),
    values.verify && !process.exitCode ? 'Doğrulandı' : 'Doğrulanmamış taslak',
  )
}
main().catch((e) => {
  console.error(e.message)
  process.exitCode = 1
})
