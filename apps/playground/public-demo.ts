import { z } from 'zod'
import { renderArithmetic } from './src/arithmetic.ts'
import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deterministic } from '../../packages/core/convert.ts'
import type { Source } from '../../packages/core/crate.ts'
import { report, type Report, type Run } from '../../packages/core/runner.ts'
import { samples } from './src/samples.ts'
import { cases, broken } from './src/evidence.ts'

// No caller-supplied source, names, contracts or proofs are passed to the public runner.
const scalar = z.number().int().nonnegative().max(4294967295)
const request = z
  .object({
    arithmetic: z
      .object({
        width: z.union([z.literal(8), z.literal(16), z.literal(32)]),
        op: z.enum(['+', '-', '*']),
        left: z.union([z.literal('a'), scalar]),
        right: z.union([z.enum(['a', 'b']), scalar]),
      })
      .strict(),
  })
  .strict()
export function publicArithmetic(input: unknown) {
  const parsed = request.safeParse(input)
  if (!parsed.success) return
  const { left, right, width } = parsed.data.arithmetic
  if (left !== 'a' && right !== 'a') return
  if ([left, right].some((x) => typeof x === 'number' && x >= 2 ** width)) return
  return parsed.data
}
export function runArithmetic(input: unknown, onData?: Parameters<Run>[2]) {
  const checked = publicArithmetic(input)
  if (!checked) throw Error('Invalid arithmetic')
  return prove(renderArithmetic(checked.arithmetic), onData)
}

const examples = [
  samples[0]!.code,
  samples[1]!.code,
  deterministic(samples[2]!.code).code,
  ...Object.values(cases).map((x) => x.rattle),
  broken,
]
export function trustedExample(input: Source) {
  if (input.proofs || input.specs) return undefined
  return examples.find((code) => code === input.code)
}

export const runExample: Run = async (mode, source, onData) => {
  const code = trustedExample(source)
  if (mode !== 'verify' || !code) throw Error('Örnek bulunamadı.')
  return prove(code, onData)
}

// Each call to prove uses a separate directory, cache and 10s process deadline.
// A timeout means no verdict. Never retry a rejected proof or an unavailable runner.
export async function checkPublicProof(
  check: () => Promise<Report>,
  connected: () => boolean,
  onRetry: () => void,
) {
  async function run(attempt: 1 | 2) {
    const start = performance.now()
    const result = await check()
    if (process.env.K_SERVICE) {
      console.info(
        JSON.stringify({
          event: 'public-proof',
          attempt,
          kind: result.kind,
          elapsedMs: Math.round(performance.now() - start),
          stage: result.output.match(/\[kit\] (contracts|theorem|typing)/g)?.at(-1) ?? 'start',
        }),
      )
    }
    return { ...result, attempts: attempt }
  }
  const first = await run(1)
  if (first.kind !== 'timeout' || !connected()) return first
  onRetry()
  return run(2)
}

async function prove(code: string, onData?: Parameters<Run>[2]) {
  const dir = await mkdtemp(join(tmpdir(), 'proof-'))
  try {
    // Only the Vec example uses std. No dependency flags come from the request.
    const library = code === samples[0]!.code ? 'std' : 'core'
    const child = spawn('timeout', ['-k', '1s', '10s', '/usr/local/bin/kit-verify', library], {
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
    child.stdin.end(code)
    return report('verify', await result, output)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
