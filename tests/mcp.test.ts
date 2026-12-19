import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { once } from 'node:events'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { makeServer, httpServer } from '../packages/rattle-mcp/server.ts'
import { report, type Run } from '../packages/core/runner.ts'
const client = () => new Client({ name: 'kit-test', version: '1.0.0' })
const mock: Run = async (mode, s) => report(mode, s.code === 'bad' ? 1 : 0, 'src/lib.rt:9:2: test')
const inspect = async () => ({
  ready: true,
  docker: true,
  linux64: true,
  image: 'test',
  hasImage: true,
  avx2: true,
  ramGiB: 16,
  guide: [],
  note: 'test',
})
test('SDK negotiates all five tools and validates structured responses', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'mcp-'))
  const server = makeServer(mock, inspect, root),
    c = client()
  const [a, b] = InMemoryTransport.createLinkedPair()
  t.after(async () => {
    await c.close()
    await server.close()
    await rm(root, { recursive: true, force: true })
  })
  await server.connect(a)
  await c.connect(b)
  const tools = await c.listTools()
  assert.equal(tools.tools.length, 5)
  const call = (name: string, args: Record<string, string>) =>
    c
      .callTool({ name: 'rattle_' + name, arguments: args })
      .then((r) => CallToolResultSchema.parse(r))
  assert.equal((await call('doctor', {})).structuredContent?.ready, true)
  assert.equal((await call('compile', { code: 'input' })).structuredContent?.mode, 'compile')
  assert.equal(
    (await call('check_proof', { code: 'input', language: 'antt' })).structuredContent?.mode,
    'antt',
  )
  const err = await call('check_proof', { code: 'bad', proofs: '-- bad' })
  assert.equal(err.isError, true)
  assert.deepEqual(err.structuredContent?.diagnostics, [
    { line: 9, column: 2, message: 'src/lib.rt:9:2: test', file: 'src/lib.rt' },
  ])
  const spec = await call('rust_to_spec', { signature: 'fn f(n: u64) -> u64' })
  assert.match(String(spec.structuredContent?.code), /requires[\s\S]*ensures/)
  assert.equal((await call('scaffold_crate', { name: 'demo' })).isError, false)
  assert.match(await readFile(join(root, 'demo', 'BUILD.bazel'), 'utf8'), /rattle_library/)
  assert.equal((await call('scaffold_crate', { name: '../unsafe' })).isError, true)
  assert.equal((await call('scaffold_crate', { name: 'demo' })).isError, true)
})
test('real stdio process gives actionable doctor when image is absent', async (t) => {
  const c = client()
  t.after(() => c.close())
  await c.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: [resolve('packages/rattle-mcp/bin.js')],
      env: { PATH: process.env.PATH || '', RATTLE_IMAGE: 'rattle-kit-test:missing-9034' },
    }),
  )
  assert.equal((await c.listTools()).tools.length, 5)
  const r = CallToolResultSchema.parse(
    await c.callTool({ name: 'rattle_check_proof', arguments: { code: 'fn f() {}' } }),
  )
  assert.equal(r.isError, true)
  assert.equal(r.structuredContent?.kind, 'unavailable')
  assert.match(JSON.stringify(r.structuredContent?.doctor), /docker pull/)
})
test('Streamable HTTP negotiates a stateless tool call and rejects browser origins', async (t) => {
  const server = httpServer(() => makeServer(mock, inspect)).listen(0, '127.0.0.1')
  await once(server, 'listening')
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  const url = new URL(`http://127.0.0.1:${addr.port}/mcp`)
  const c = client()
  t.after(async () => {
    await c.close()
    server.close()
  })
  await c.connect(new StreamableHTTPClientTransport(url))
  assert.equal((await c.listTools()).tools.length, 5)
  assert.equal(
    CallToolResultSchema.parse(await c.callTool({ name: 'rattle_doctor', arguments: {} }))
      .structuredContent?.ready,
    true,
  )
  assert.equal(
    (await fetch(url, { method: 'POST', headers: { origin: 'https://example.org' } })).status,
    403,
  )
})
