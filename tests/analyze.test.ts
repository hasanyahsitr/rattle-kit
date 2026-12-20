import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { inspectRust } from '../packages/rust2rattle/inspect.ts'
import { analyze, render } from '../packages/rust2rattle/analyze.ts'
import { report } from '../packages/core/runner.ts'

async function project(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'rust2rattle-scan-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}
const add = 'pub fn add(x: u32, y: u32) -> u32 { x + y }'
const cli = (cwd: string, ...args: string[]) =>
  spawnSync(process.execPath, [resolve('packages/rust2rattle/bin.js'), 'analyze', ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 10000,
  })

test('parser handles comments, raw strings, macro tokens, nested functions, modules and methods', () => {
  const result = inspectRust(`// fn fake() {}
 const TEXT:&str=r#"fn invisible() { }"#;
 macro_rules! make { () => { fn generated() {} } }
 mod m {
   #[inline]
   pub(crate) fn id(
      x: u16, /* { fn bogus() {} } */
   ) -> u16 { return /* hi */ x; }
   trait T { fn f(&self); }
   impl T for A { fn f(&self) { fn inner() {} } }
   extern "C" { fn foreign(); }
 }`)
  assert.equal(result.errors, 0)
  assert.deepEqual(
    result.functions.map((f) => f.name),
    ['id', 'f', 'f', 'inner', 'foreign'],
  )
  assert.equal(result.functions[0]!.line, 6)
  assert.match(result.functions[0]!.source!.code, /ensures \{ result ≡ x \}/)
  for (const [i, code] of ['trait', 'impl', 'local', 'extern'].entries())
    assert.ok(result.functions[i + 1]!.reasons.some((r) => r.code === code))
})
test('unsupported constructs carry specific reason codes', () => {
  const cases: Record<string, string> = {
    generic: 'fn id<T>(x:T)->T{x}',
    async: 'async fn f(x:u16)->u16{x}',
    unsafe: 'unsafe fn f(x:u32)->u32{x}',
    mixed_types: 'fn f(x:u16)->u32{x as u32}',
    parameter_type: 'fn f(x:&u32)->u32{*x}',
    return_type: 'fn f(x:i32)->i32{x}',
    branch: 'fn f(x:u32)->u32{match x {0=>1,_=>0}}',
    call: 'fn f(x:u32)->u32{x.wrapping_add(1)}',
    macro: 'fn f(x:u8)->u8{do_it!(x)}',
    operator: 'fn f(x:u32)->u32{x/2}',
    multiple_operations: 'fn f(x:u32)->u32{x+1+2}',
    binding: 'fn f(x:u32)->u32{let y=x; y}',
    loop: 'fn f(x:u32)->u32{loop { break x; }}',
    discarded_value: 'fn f(x:u32)->u32{x;}',
    expression: 'fn f(x:u8)->u8{UNKNOWN}',
  }
  for (const [code, rust] of Object.entries(cases)) {
    const f = inspectRust(rust).functions[0]!
    assert.equal(f.source, undefined, code)
    assert.ok(
      f.reasons.some((r) => r.code === code),
      code,
    )
  }
})
test('project scan is deterministic, skips build output and links, and never calls a runner by default', async (t) => {
  const dir = await project(t)
  for (const sub of ['a/src', 'b/tests', 'target', '.git', 'node_modules']) {
    await mkdir(join(dir, sub), { recursive: true })
    await writeFile(
      join(dir, sub, 'math.rs'),
      '// long comment ' + 'x'.repeat(40000) + '\r\n' + add,
    )
  }
  if (process.platform !== 'win32') await symlink(dir, join(dir, 'loop'), 'dir')
  await writeFile(join(dir, 'build.rs'), 'fn main(){ panic!("never execute me"); }')
  const data = await analyze(dir, false, async () => assert.fail('unexpected execution'))
  assert.deepEqual(
    data.functions.map((f) => f.file),
    ['a/src/math.rs', 'b/tests/math.rs', 'build.rs'],
  )
  assert.equal(data.summary.eligible, 2)
  assert.equal(data.summary.unchecked, 2)
  assert.equal(data.summary.verified, 0)
  assert.equal(data.functions[0]!.line, 2)
  assert.equal(data.functions[0]!.precondition, 'x + y < 2 ^ 32')
  assert.equal(data.functions[0]!.postcondition, 'result ≡ x + y')
  assert.match(render(data, 'tr'), /İspat çalışmadı/)
})
test('CLI prints valid JSON, saves a report without overwriting it and handles single files', async (t) => {
  const dir = await project(t)
  await writeFile(join(dir, 'add.rs'), add)
  const result = cli(dir, '--json', '--out', 'report.json')
  assert.equal(result.status, 0, result.stderr)
  const data = JSON.parse(result.stdout)
  assert.deepEqual(data, JSON.parse(await readFile(join(dir, 'report.json'), 'utf8')))
  assert.equal(data.functions[0].status, 'eligible')
  assert.equal(data.functions[0].source, undefined)
  assert.equal(cli(dir, '--out', 'report.json').status, 1)
  const en = cli(dir, 'add.rs', '--lang', 'en')
  assert.equal(en.status, 0)
  assert.match(en.stdout, /ELIGIBLE.*add.rs:1:1/)
  assert.equal(cli(dir, 'missing').status, 1)
})
test('partial scans expose file diagnostics and retain good functions', async (t) => {
  const dir = await project(t)
  assert.equal(cli(dir, '--json').status, 1)
  await writeFile(join(dir, 'bad.rs'), 'fn bad( { } \n' + add)
  await writeFile(join(dir, 'binary.rs'), Buffer.from([255, 254, 255]))
  const result = cli(dir, '--json')
  assert.equal(result.status, 1)
  const data = JSON.parse(result.stdout)
  assert.deepEqual(
    data.issues.map((i: { code: string }) => i.code),
    ['syntax_file', 'read_error'],
  )
  assert.equal(data.functions.find((f: { name: string }) => f.name === 'add').status, 'eligible')
})
test('verification keeps compile failures, proof rejections, timeouts and unavailable tools distinct', async (t) => {
  const dir = await project(t)
  const names = ['a', 'b', 'c', 'd', 'e', 'f']
  await writeFile(
    join(dir, 'lib.rs'),
    names.map((n) => add.replace('add', n)).join('\n') + '\nfn never() {}',
  )
  const data = await analyze(dir, true, async (mode, source) => {
    const n = source.code.match(/fn (\w+)/)![1]
    assert.notEqual(n, 'never')
    assert.notEqual(n, 'f')
    if (n === 'b') assert.equal(mode, 'compile')
    const status =
      n === 'b' || (n === 'c' && mode === 'verify') ? 1 : n === 'd' ? 124 : n === 'e' ? 125 : 0
    return report(mode, status, 'src/lib.rt:7:3: demo')
  })
  assert.deepEqual(
    data.functions.map((f) => f.status),
    ['verified', 'failed', 'failed', 'error', 'error', 'skipped', 'unsupported'],
  )
  assert.deepEqual(
    data.functions.slice(1, 6).map((f) => f.reasons[0]?.code),
    ['compile_failed', 'proof_failed', 'timeout', 'unavailable', 'skipped'],
  )
  assert.equal(data.summary.eligible, 6)
  assert.equal(data.summary.failed, 2)
  assert.equal(data.summary.errors, 2)
  assert.equal(data.summary.verified, 1)
})
test('example crate reports two candidates and four specific exclusions in English', async () => {
  const data = await analyze('examples/analysis', false, undefined, 'en')
  assert.equal(data.summary.total, 6)
  assert.equal(data.summary.eligible, 2)
  assert.equal(data.summary.unsupported, 4)
  assert.equal(data.summary.reasonCounts.operator, 2)
  assert.match(render(data, 'en', true), /operator × 2/)
  assert.doesNotMatch(render(data, 'en', true), /src\/lib.rs/)
  assert.match(render(data, 'en'), /across if or match/)
})
