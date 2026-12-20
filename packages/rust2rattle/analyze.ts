import { lstat, readdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { run, type Run } from '../core/runner.ts'
import { verifyAndFix } from './loop.ts'
import { inspectRust, type Candidate, type Reason } from './inspect.ts'
import { localize, type Language } from './messages.ts'

type Status = 'eligible' | 'unsupported' | 'verified' | 'failed' | 'error' | 'skipped'
interface Finding extends Omit<Candidate, 'source'> {
  file: string
  status: Status
  phase?: 'compile' | 'verify'
  diagnostic?: string
  precondition?: string
  postcondition?: string
}
interface Issue extends Reason {
  file: string
  line?: number
}
const ignored = new Set(['target', '.git', '.hg', '.svn', 'node_modules'])
const clean = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, ' ')

export async function analyze(
  path: string,
  verify = false,
  execute: Run = run,
  lang: Language = 'tr',
) {
  const root = resolve(path)
  const info = await lstat(root)
  if (!info.isDirectory() && !(info.isFile() && root.endsWith('.rs')))
    throw Error(
      lang === 'tr'
        ? 'Bir proje klasörü veya .rs dosyası belirtin.'
        : 'Expected a directory or a .rs file.',
    )
  const functions: Finding[] = []
  const issues: Issue[] = []
  let files = 0,
    skippedLinks = 0
  let unavailable = false
  const reason = (code: string, message: string) => localize({ code, message }, lang)
  function io(file: string, err: unknown) {
    const message = err instanceof Error ? err.message : String(err)
    issues.push({ file, code: 'read_error', message })
  }
  async function scan(file: string, absolute: string) {
    let result: ReturnType<typeof inspectRust>
    try {
      const text = new TextDecoder('utf-8', { fatal: true }).decode(await readFile(absolute))
      result = inspectRust(text)
    } catch (err) {
      io(file, err)
      return
    }
    files++
    if (result.errors)
      issues.push({
        file,
        line: result.firstErrorLine,
        ...reason(
          'syntax_file',
          'Rust sözdizimi tam ayrıştırılamadı. Bazı fonksiyonlar eksik olabilir.',
        ),
      })
    for (const { source, ...entry } of result.functions) {
      const item: Finding = {
        ...entry,
        file,
        status: source ? 'eligible' : 'unsupported',
        reasons: entry.reasons.map((r) => localize(r, lang)),
      }
      functions.push(item)
      if (!source) continue
      item.precondition = source.code.match(/requires \{ (.*) \}/)?.[1]
      item.postcondition = source.code.match(/ensures \{ (.*) \}/)?.[1]
      if (!verify) continue
      if (unavailable) {
        item.status = 'skipped'
        item.reasons.push(reason('skipped', 'Sandbox kullanılamadığı için kontrol atlandı.'))
        continue
      }
      const { last } = await verifyAndFix(source, execute)
      if (last.ok) {
        item.status = 'verified'
        continue
      }
      item.phase = last.mode === 'compile' ? 'compile' : 'verify'
      const failure = last.kind === 'rejected'
      item.status = failure ? 'failed' : 'error'
      const code = failure
        ? item.phase === 'compile'
          ? 'compile_failed'
          : 'proof_failed'
        : last.kind
      const message =
        (
          {
            compile_failed: 'Rattle derlemesi reddedildi.',
            proof_failed: 'AnTT ispatı kabul etmedi.',
            resource: 'Sandbox kaynak sınırını aştı.',
            timeout: 'Doğrulama süresi doldu.',
            unavailable: 'Sandbox kullanılamıyor. Docker ve rattle-box kurulumunu kontrol edin.',
          } as Record<string, string>
        )[code] ?? 'Doğrulama çalıştırılamadı.'
      item.reasons.push(reason(code, message))
      item.diagnostic = last.output.trim().slice(0, 2048)
      if (code === 'unavailable') unavailable = true
    }
  }
  async function walk(dir: string, prefix: string) {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (err) {
      io(prefix || '.', err)
      return
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    for (const entry of entries) {
      const file = prefix + entry.name
      const absolute = join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        skippedLinks++
        continue
      }
      if (entry.isDirectory() && !ignored.has(entry.name)) await walk(absolute, file + '/')
      if (entry.isFile() && entry.name.endsWith('.rs')) await scan(file, absolute)
    }
  }
  if (info.isFile()) await scan(basename(root), root)
  else await walk(root, '')
  if (!files && !issues.length)
    issues.push({ file: '.', ...reason('no_sources', 'Rust kaynak dosyası bulunamadı.') })
  const count = (status: Status) => functions.filter((f) => f.status === status).length
  const unsupported = count('unsupported')
  const reasonCounts: Record<string, number> = {}
  for (const finding of functions) {
    if (finding.status !== 'unsupported') continue
    for (const { code } of finding.reasons) reasonCounts[code] = (reasonCounts[code] ?? 0) + 1
  }
  const summary = {
    files,
    skippedLinks,
    total: functions.length,
    eligible: functions.length - unsupported,
    unsupported,
    verified: count('verified'),
    failed: count('failed'),
    errors: count('error'),
    skipped: count('skipped'),
    unchecked: count('eligible'),
    scanIssues: issues.length,
    reasonCounts,
  }
  return { schemaVersion: 1, verify, summary, issues, functions }
}

type Analysis = Awaited<ReturnType<typeof analyze>>

export function render(data: Analysis, lang: Language, summaryOnly = false) {
  const tr = lang === 'tr'
  const s = data.summary
  const labels: Record<Status, string> = tr
    ? {
        eligible: 'ADAY',
        unsupported: 'DESTEK DIŞI',
        verified: 'DOĞRULANDI',
        failed: 'REDDEDİLDİ',
        error: 'HATA',
        skipped: 'ATLANDI',
      }
    : {
        eligible: 'ELIGIBLE',
        unsupported: 'UNSUPPORTED',
        verified: 'VERIFIED',
        failed: 'FAILED',
        error: 'ERROR',
        skipped: 'SKIPPED',
      }
  const lines = [
    tr
      ? `${s.files} Rust dosyası · ${s.total} fonksiyon · ${s.eligible} aday · ${s.unsupported} destek dışı`
      : `${s.files} Rust files · ${s.total} functions · ${s.eligible} eligible · ${s.unsupported} unsupported`,
    data.verify
      ? tr
        ? `${s.verified} doğrulandı · ${s.failed} reddedildi · ${s.errors} çalıştırma hatası · ${s.skipped} atlandı`
        : `${s.verified} verified · ${s.failed} failed · ${s.errors} execution errors · ${s.skipped} skipped`
      : tr
        ? 'Statik analiz. İspat çalışmadı. Adayları sınamak için --verify kullanın.'
        : 'Static analysis only. Use --verify to check candidates.',
    tr
      ? 'Kapsam yalnızca üretilen Rattle kontratıdır. Rust ile eşdeğerlik kanıtlanmaz.'
      : 'Proofs cover the generated Rattle contract only. Rust equivalence is not checked.',
    '',
  ]
  if (s.unsupported) {
    lines.push(
      tr
        ? 'Desteklenmeme nedenleri (bir fonksiyon birden çok neden taşıyabilir)'
        : 'Reasons for exclusion (a function can have several)',
    )
    const counts = Object.entries(s.reasonCounts).sort((a, b) => b[1] - a[1])
    lines.push(counts.map(([code, n]) => `${code} × ${n}`).join(' · '), '')
  }
  for (const f of summaryOnly ? [] : data.functions) {
    lines.push(`[${labels[f.status]}] ${clean(f.file)}:${f.line}:${f.column}  ${clean(f.name)}`)
    if (f.precondition) lines.push('  requires { ' + clean(f.precondition) + ' }')
    if (f.postcondition) lines.push('  ensures  { ' + clean(f.postcondition) + ' }')
    for (const r of f.reasons) lines.push(`  ${r.code}  ${clean(r.message)}`)
    if (f.diagnostic) lines.push('  ' + clean(f.diagnostic))
  }
  for (const issue of data.issues)
    lines.push(
      `[!] ${clean(issue.file)}${issue.line ? ':' + issue.line : ''}  ${clean(issue.message)}`,
    )
  if (s.skippedLinks)
    lines.push(
      tr
        ? `Atlanan sembolik bağlantı sayısı ${s.skippedLinks}`
        : `Skipped symbolic links: ${s.skippedLinks}`,
    )
  return lines.join('\n')
}

export const analyzeUsage =
  'rust2rattle analyze [path] [--verify] [--json | --summary] [--out report.json] [--lang tr|en]'

export async function analyzeCommand(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      verify: { type: 'boolean' },
      json: { type: 'boolean' },
      summary: { type: 'boolean' },
      out: { type: 'string' },
      lang: { type: 'string', default: 'tr' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (values.help) return console.log(analyzeUsage)
  const lang = values.lang
  if (positionals.length > 1 || (lang !== 'tr' && lang !== 'en') || (values.summary && values.json))
    throw Error(analyzeUsage)
  const data = await analyze(positionals[0] ?? '.', values.verify, run, lang)
  const json = () => JSON.stringify(data, null, 2)
  if (values.out !== undefined) await writeFile(values.out, json() + '\n', { flag: 'wx' })
  console.log(values.json ? json() : render(data, lang, values.summary))
  const { failed, errors, scanIssues } = data.summary
  if (failed || errors || scanIssues) process.exitCode = 1
}
