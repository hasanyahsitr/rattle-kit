import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deterministic } from '../../packages/core/convert.ts'
import type { Source } from '../../packages/core/crate.ts'
import { report, type Run } from '../../packages/core/runner.ts'
import { samples } from './src/samples.ts'

// Only server-owned strings can reach the unauthenticated demonstration.
const examples = [samples[0]!.code, samples[1]!.code, deterministic(samples[2]!.code).code]
export function trustedExample(input: Source) {
  if (input.proofs || input.specs) return undefined
  return examples.find((code) => code === input.code)
}

export const runExample: Run = async (mode, source, onData) => {
  const code = trustedExample(source)
  if (mode !== 'verify' || !code) throw Error('Örnek bulunamadı.')
  const dir = await mkdtemp(join(tmpdir(), 'proof-'))
  try {
    const child = spawn('timeout', ['-k', '1s', '10s', '/usr/local/bin/kit-run', 'verify'], {
      cwd: dir,
      env: { PATH: '/usr/local/bin:/usr/bin:/bin', HOME: dir, ANTT_CACHE_DIR: join(dir, 'cache') },
    })
    let output = ''
    function collect(part: string) {
      output += part
      onData?.(part)
    }
    child.stdout.setEncoding('utf8').on('data', collect)
    child.stderr.setEncoding('utf8').on('data', collect)
    child.stdin.on('error', () => {})
    const result = new Promise<number>((resolve, reject) => {
      child.on('error', reject)
      child.on('close', (status) => resolve(status ?? 124))
    })
    child.stdin.end(Buffer.from(code).toString('base64') + '\n\n\n')
    return report(mode, await result, output)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
