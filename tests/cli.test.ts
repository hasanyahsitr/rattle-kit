import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { deterministic, draft, translate } from '../packages/core/convert.ts'
import { report } from '../packages/core/runner.ts'
import { verifyAndFix } from '../packages/rust2rattle/loop.ts'

const rust = 'pub fn add(a: u32, b: u32) -> u32 { a + b }'
const source = deterministic(rust)

test('CLI creates a complete crate without keys and refuses overwrite', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'rattle-kit-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const execute = () =>
    spawnSync(
      process.execPath,
      ['packages/rust2rattle/bin.js', 'examples/add.rs', '--out', dir, '--dry-run'],
      { encoding: 'utf8' },
    )
  const result = execute()
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Doğrulanmamış/)
  for (const name of ['BUILD.bazel', 'specs/Lib.antt', 'proofs/Lib.antt'])
    assert.ok(await readFile(join(dir, name), 'utf8'))
  assert.match(await readFile(join(dir, 'proofs/Lib.antt'), 'utf8'), /auto as default_tactic/)
  assert.equal(execute().status, 1)
  assert.equal((await readFile(join(dir, 'src/lib.rt'), 'utf8')).trim(), source.code)
})
test('deterministic mode derives arithmetic bounds, including multiple functions', () => {
  const { code } = deterministic(rust + '\nfn sub(x:u8,y:u8)->u8 { x - y }')
  assert.match(code, /requires \{ a \+ b < 2 \^ 32 \}/)
  assert.match(code, /ensures \{ result ≡ a \+ b \}/)
  assert.match(code, /y ≤ x/)
  assert.throws(() => deterministic('fn unsound(a:u32)->u32 { dangerous() }'))
  assert.throws(() => draft('fn x() { malicious() }'))
})
test('repair stops after exactly three attempts', async () => {
  let n = 0
  const r = await verifyAndFix(
    source,
    async (mode) => report(mode, mode === 'verify' ? 1 : 0, 'src/lib.rt:7:3: fail'),
    async (s, e) => {
      assert.match(e, /verify/)
      n++
      return s
    },
  )
  assert.equal(n, 3)
  assert.equal(r.last.ok, false)
  assert.equal(r.last.diagnostics[0]?.line, 7)
  assert.equal(r.last.diagnostics[0]?.column, 3)
})
test('compile error is repaired before proof runs', async () => {
  const calls: string[] = []
  const r = await verifyAndFix(
    source,
    async (mode) => {
      calls.push(mode)
      return report(mode, calls.length === 1 ? 1 : 0, '')
    },
    async (s) => s,
  )
  assert.deepEqual(calls, ['compile', 'compile', 'verify'])
  assert.equal(r.last.ok, true)
})
test('timeouts, memory errors and missing tools never get sent to an LLM', async () => {
  for (const status of [124, 125, 127, 137]) {
    const r = await verifyAndFix(
      source,
      async (mode) => report(mode, status, ''),
      async () => assert.fail(),
    )
    assert.equal(r.repairs, 0)
  }
})
for (const name of ['anthropic', 'openai', 'gemini'] as const)
  test('provider request and response: ' + name, async (t) => {
    const key = name.toUpperCase() + '_API_KEY'
    const old = process.env[key]
    process.env[key] = 'test-token'
    t.after(() => {
      if (old === undefined) delete process.env[key]
      else process.env[key] = old
    })
    t.mock.method(globalThis, 'fetch', async (url: string, options: RequestInit) => {
      assert.ok(!url.includes('test-token'))
      assert.match(JSON.stringify(options.headers), /test-token/)
      assert.match(String(options.body), /src\/lib.rt:3/)
      const text = JSON.stringify(source)
      return Response.json(
        name === 'openai'
          ? { choices: [{ message: { content: text } }] }
          : name === 'gemini'
            ? { candidates: [{ content: { parts: [{ text }] } }] }
            : { content: [{ text }] },
      )
    })
    assert.deepEqual(await translate(rust, name, source, 'src/lib.rt:3'), source)
  })
