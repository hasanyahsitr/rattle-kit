import { spawn } from 'node:child_process'
import { totalmem } from 'node:os'
import { fileURLToPath } from 'node:url'
import { sourceSchema, type Source } from './crate.ts'

const image = () => process.env.RATTLE_IMAGE || 'ghcr.io/hasanyahsitr/rattle-box:latest'
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash'
export type Mode = 'verify' | 'compile' | 'antt'
export type Run = (mode: Mode, input: Source, onData?: (text: string) => void) => Promise<Report>

function command(
  cmd: string,
  args: string[],
  input = '',
  ms = 5000,
  onData?: (text: string) => void,
) {
  return new Promise<{ status: number; output: string }>((resolve) => {
    const child = spawn(cmd, args, {
      windowsHide: true,
      timeout: ms,
      env: { ...process.env, MSYS_NO_PATHCONV: '1' },
    })
    let output = ''
    function collect(b: Buffer) {
      if (output.length < 65536) {
        const part = b.toString().slice(0, 65536 - output.length)
        output += part
        onData?.(part)
      }
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.stdin.on('error', () => {})
    child.on('error', (e) => resolve({ status: 127, output: e.message }))
    child.on('close', (status) => resolve({ status: status ?? 124, output }))
    child.stdin.end(input)
  })
}
export async function doctor() {
  const server = await command('docker', [
    'info',
    '--format',
    '{{.OSType}} {{.Architecture}} {{.MemTotal}}',
  ])
  const [os, arch, bytes] = server.output.trim().split(/\s+/)
  const docker = server.status === 0
  const linux64 = docker && os === 'linux' && (arch === 'x86_64' || arch === 'amd64')
  const hasImage =
    docker &&
    (await command('docker', ['image', 'inspect', image(), '--format', '{{.Id}}'])).status === 0
  const probe = hasImage
    ? await command('docker', [
        'run',
        '--rm',
        '--pull=never',
        '--network=none',
        '--read-only',
        '--cap-drop=ALL',
        '--security-opt=no-new-privileges',
        '--entrypoint',
        '/bin/sh',
        image(),
        '-c',
        'grep -qw avx2 /proc/cpuinfo || exit 11; test -x /usr/local/bin/kit-run && command -v rattle && command -v antt && rattle --help >/dev/null',
      ])
    : null
  const avx2 = probe && [0, 11].includes(probe.status) ? probe.status === 0 : null
  const ramGiB = Math.round(((Number(bytes) || totalmem()) / 2 ** 30) * 10) / 10
  const guide: string[] = []
  if (!docker) guide.push('Docker Engine veya Docker Desktop kurup Linux konteynerlerini başlatın.')
  if (!linux64) guide.push('Linux x86-64 Docker sunucusu kullanın.')
  if (!hasImage)
    guide.push(
      'İmaj yayımlandıysa docker pull ' +
        image() +
        ' çalıştırın veya scripts/build-on-gcp.sh ile derleyin.',
    )
  if (avx2 === false) guide.push('AVX2 destekli x86-64 CPU gerekli.')
  if (hasImage && avx2 === null)
    guide.push('İmajda kit-run, rattle ve antt çalışır durumda olmalı.')
  if (ramGiB < 4) guide.push('Docker için en az 4 GiB ayırın.')
  if ((await command(bash, ['-c', 'command -v timeout && command -v base64'])).status)
    guide.push('Bash ve GNU coreutils kurun. Windows için Git Bash kullanın.')
  return {
    ready: !guide.length,
    docker,
    linux64,
    image: image(),
    hasImage,
    avx2,
    ramGiB,
    guide,
    note: 'Rattle genel kullanım için 16 GiB öneriyor. Sandbox sınırı 4 GiB ve 10 saniye.',
  }
}
export function report(mode: Mode, status: number, output: string) {
  const diagnostics = output.split(/\r?\n/).flatMap((message) => {
    const m = /([^\s:]+\.(?:rt|antt)):(\d+)(?::(\d+))?/.exec(message)
    return m
      ? [{ file: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : null, message }]
      : []
  })
  const kind =
    status === 0
      ? 'ok'
      : status === 124
        ? 'timeout'
        : status === 137
          ? 'resource'
          : status >= 125
            ? 'unavailable'
            : 'rejected'
  return { ok: status === 0, mode, kind, status, diagnostics, output }
}
export type Report = ReturnType<typeof report> & { doctor?: Awaited<ReturnType<typeof doctor>> }
export const run: Run = async (mode, input, onData) => {
  const s = sourceSchema.parse(input)
  const bundle =
    [s.code, s.specs, s.proofs].map((x) => Buffer.from(x).toString('base64')).join('\n') + '\n'
  const script = fileURLToPath(new URL('./run-sandbox.sh', import.meta.url))
  const r = await command(bash, [script, mode, '--bundle'], bundle, 19000, onData)
  const result = report(mode, r.status, r.output)
  if (result.kind !== 'unavailable') return result
  const state = await doctor()
  return {
    ...result,
    doctor: state,
    output: ['Sandbox çalıştırılamadı.', ...state.guide, r.output].join('\n'),
  }
}
