import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { samples } from '../apps/playground/src/samples.ts'
import { parseRust } from '../apps/playground/src/arithmetic.ts'

const image = process.env.RATTLE_IMAGE || 'ghcr.io/hasanyahsitr/rattle-box:latest'
const math = samples[1]!.code
const invalid = math.replace('result ≡ a + b', 'result ≡ a')
const proof = await readFile('examples/Lib.antt', 'utf8')
const wrongProof = 'self : {A : Type 0} → (x y : A) → Id A x y\nself x y = refl\n'
const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash'

function sandbox(mode: string, input: string) {
  const r = spawnSync(bash, ['scripts/run-sandbox.sh', mode], {
    input,
    encoding: 'utf8',
    timeout: 20000,
  })
  if (r.error) throw r.error
  return { status: r.status, output: r.stdout + r.stderr }
}
async function workspace(t: TestContext) {
  const dir = await mkdtemp(join(tmpdir(), 'rattle-e2e-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

async function launch(t: TestContext, entry: string, root?: string) {
  const mcp = Boolean(root)
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  assert.ok(address && typeof address !== 'string')
  const port = String(address.port)
  await new Promise<void>((resolve) => listener.close(() => resolve()))
  const url = 'http://127.0.0.1:' + port
  const child = spawn(process.execPath, [entry, ...(mcp ? ['--http', '--port', port] : [])], {
    env: {
      ...process.env,
      RATTLE_WORKSPACE: root,
      RATTLE_IMAGE: image,
      PORT: port,
      HOST: '127.0.0.1',
      RATTLE_WORKER_URL: '',
      RATTLE_WORKER_TOKEN: '',
      K_SERVICE: '',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  })
  t.after(() => {
    child.kill()
  })
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    const res = await fetch(url + (mcp ? '/mcp' : '/')).catch(() => null)
    if (res) {
      await res.body?.cancel()
      assert.equal(res.status, mcp ? 405 : 200)
      return url
    }
    await delay(100)
  }
  throw Error(entry + ' did not start')
}

test('AnTT accepts reflexivity and rejects a different index at line 2', () => {
  const ok = sandbox('antt', proof)
  assert.equal(ok.status, 0, ok.output)
  assert.match(ok.output, /1 declaration.*0 rejected.*0 with holes/)
  const bad = sandbox('antt', wrongProof)
  assert.equal(bad.status, 1, bad.output)
  assert.match(bad.output, /Lib\.antt:2:\d+: TypeMismatch/)
})
test('Rattle emits a nonempty object, rejects invalid syntax and detects false postconditions', () => {
  const obj = sandbox('compile', math)
  assert.equal(obj.status, 0, obj.output)
  assert.match(obj.output, /[1-9]\d* \/tmp\/kit\.rto/)
  const syntax = sandbox('compile', 'pub fn broken( {')
  assert.equal(syntax.status, 1, syntax.output)
  const valid = sandbox('verify', math)
  assert.equal(valid.status, 0, valid.output)
  assert.match(valid.output, /contracts[\s\S]*theorem[\s\S]*typing/)
  const bad = sandbox('verify', invalid)
  assert.equal(bad.status, 1, bad.output)
  assert.match(bad.output, /theorem/)
})
test('public arithmetic templates verify against the real Rattle and AnTT binaries', () => {
  for (const rust of [
    'fn increase(count: u8) -> u8 { count + 1 }',
    'fn deduct(balance: u32, fee: u32) -> u32 { balance - fee }',
    'fn square(x: u16) -> u16 { x * x }',
  ]) {
    const parsed = parseRust(rust, false)
    assert.ok(parsed.code)
    const result = sandbox('verify', parsed.code)
    assert.equal(result.status, 0, result.output)
    assert.match(result.output, /contracts[\s\S]*theorem[\s\S]*typing/)
  }
})
test('CLI verifies the offline Rust translation using both real compiler passes', async (t) => {
  const dir = await workspace(t)
  const result = spawnSync(
    process.execPath,
    ['packages/rust2rattle/bin.js', 'examples/add.rs', '--dry-run', '--verify', '--out', dir],
    { encoding: 'utf8', timeout: 45000 },
  )
  assert.equal(result.status, 0, result.stderr)
  const r = JSON.parse(result.stderr)
  assert.equal(r.ok, true)
  assert.equal(r.mode, 'verify')
  assert.equal(r.repairs, 0)
  assert.match(r.output, /\[kit\] typing/)
  assert.match(await readFile(join(dir, 'src/lib.rt'), 'utf8'), /ensures/)
})
for (const http of [false, true]) {
  test(
    'MCP ' + (http ? 'HTTP' : 'stdio') + ' checks all five tools against the installed image',
    async (t) => {
      const client = new Client({ name: 'integration', version: '1.0.0' })
      const dir = await workspace(t)
      const entry = resolve('packages/rattle-mcp/bin.js')
      const transport = http
        ? new StreamableHTTPClientTransport(new URL((await launch(t, entry, dir)) + '/mcp'))
        : new StdioClientTransport({
            command: process.execPath,
            args: [entry],
            env: { RATTLE_IMAGE: image, RATTLE_WORKSPACE: dir, PATH: process.env.PATH || '' },
          })
      await client.connect(transport)
      t.after(() => client.close())
      const call = async (name: string, args: Record<string, string> = {}, error = false) => {
        const r = CallToolResultSchema.parse(
          await client.callTool({ name: 'rattle_' + name, arguments: args }),
        )
        assert.equal(r.isError, error, JSON.stringify(r.content))
        assert.ok(r.structuredContent)
        return r.structuredContent
      }
      assert.equal((await client.listTools()).tools.length, 5)
      const doctor = await call('doctor')
      assert.equal(doctor.ready, true, JSON.stringify(doctor))
      assert.equal(doctor.avx2, true)
      assert.equal(doctor.image, image)
      const spec = await call('rust_to_spec', { signature: 'fn identity(x: u32) -> u32' })
      assert.match(String(spec.code), /requires[\s\S]*ensures/)
      const scaffold = await call('scaffold_crate', { name: 'identity_demo' })
      const source = await readFile(join(String(scaffold.dir), 'src/lib.rt'), 'utf8')
      const obj = await call('compile', { code: source })
      assert.equal(obj.ok, true)
      const checked = await call('check_proof', {
        code: source,
        specs: await readFile(join(String(scaffold.dir), 'specs/Lib.antt'), 'utf8'),
        proofs: await readFile(join(String(scaffold.dir), 'proofs/Lib.antt'), 'utf8'),
      })
      assert.equal(checked.ok, true)
      const antt = await call('check_proof', { code: proof, language: 'antt' })
      assert.equal(antt.ok, true)
      const bad = await call('check_proof', { code: wrongProof, language: 'antt' }, true)
      assert.equal(bad.kind, 'rejected')
      assert.ok(Array.isArray(bad.diagnostics) && bad.diagnostics.some((d) => d.line === 2))
    },
  )
}
test('analyze verifies both supported functions in a multi-file Rust crate', () => {
  const result = spawnSync(
    process.execPath,
    ['packages/rust2rattle/bin.js', 'analyze', 'examples/analysis', '--verify', '--json'],
    { encoding: 'utf8', timeout: 90000 },
  )
  assert.equal(result.status, 0, result.stderr + result.stdout)
  const data = JSON.parse(result.stdout)
  assert.equal(data.summary.total, 6)
  assert.equal(data.summary.verified, 2)
  assert.equal(data.summary.unsupported, 4)
  assert.deepEqual(
    data.functions
      .filter((f: { status: string }) => f.status === 'verified')
      .map((f: { name: string }) => f.name),
    ['add', 'double'],
  )
})
test('production Playground checks all three samples, streams progress and rejects false contracts', async (t) => {
  const url = await launch(t, 'apps/playground/dist/server.js')
  const post = async (code: string, path = 'verify', stream = false) => {
    const res = await fetch(url + '/api/' + path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: stream ? 'application/x-ndjson' : 'application/json',
      },
      body: JSON.stringify({ code }),
    })
    const raw = await res.text()
    assert.equal(res.status, 200, raw)
    if (!stream) return JSON.parse(raw)
    const events = raw
      .trim()
      .split('\n')
      .map((x) => JSON.parse(x))
    assert.equal(events[0].step, 'validated')
    assert.match(events.map((x) => x.output || '').join(''), /contracts[\s\S]*theorem[\s\S]*typing/)
    return events.at(-1).result
  }
  for (const [index, sample] of samples.entries()) {
    const code = index === 2 ? (await post(sample.code, 'convert')).code : sample.code
    const result = await post(code, 'verify', index === 1)
    assert.equal(result.ok, true, sample.title + ' ' + result.output)
  }
  const bad = await post(invalid)
  assert.equal(bad.kind, 'rejected', bad.output)
})
