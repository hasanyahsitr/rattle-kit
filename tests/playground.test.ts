import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { api } from '../apps/playground/api.ts'
import { trustedExample } from '../apps/playground/public-demo.ts'
import { samples } from '../apps/playground/src/samples.ts'
import { deterministic } from '../packages/core/convert.ts'
import { report } from '../packages/core/runner.ts'
import { readFile } from 'node:fs/promises'

async function service(t: TestContext, limit = 10) {
  const server = api(async (mode, s, emit) => {
    emit?.('[kit] theorem')
    return report(
      mode,
      s.code === 'missing' ? 125 : s.code === 'bad' ? 1 : 0,
      'src/lib.rt:4:1: test',
    )
  }, limit).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })
  const addr = server.address()
  assert.ok(addr && typeof addr !== 'string')
  return (body: unknown, path = 'verify', accept = 'application/json') =>
    fetch(`http://127.0.0.1:${addr.port}/api/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept },
      body: JSON.stringify(body),
    })
}
test('public deployment only accepts the three bundled examples', async (t) => {
  const old = process.env.RATTLE_PUBLIC_DEMO
  process.env.RATTLE_PUBLIC_DEMO = '1'
  t.after(() => {
    if (old === undefined) delete process.env.RATTLE_PUBLIC_DEMO
    else process.env.RATTLE_PUBLIC_DEMO = old
  })
  const post = await service(t)
  for (const code of [samples[0]!.code, samples[1]!.code, deterministic(samples[2]!.code).code]) {
    assert.equal(trustedExample({ code, specs: '', proofs: '' }), code)
    for (const input of [{ code: code + '!' }, { code, specs: 'x' }, { code, proofs: 'x' }])
      assert.equal((await post(input)).status, 403)
  }
})
test('verify returns line diagnostics and service failures', async (t) => {
  const post = await service(t)
  assert.equal((await (await post({ code: 'bad' })).json()).diagnostics[0].line, 4)
  assert.equal((await post({ code: 'missing' })).status, 503)
  assert.equal((await post({ code: 'ok', proofs: '-- proof', specs: '-- specs' })).status, 200)
})
test('verify streams ordered progress and a final report', async (t) => {
  const post = await service(t)
  const r = await post({ code: 'ok' }, 'verify', 'application/x-ndjson')
  const events = (await r.text())
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(events[0].step, 'validated')
  assert.equal(events[1].output, '[kit] theorem')
  assert.equal(events[2].result.ok, true)
})
test('rejects unknown fields and enforces UTF-8 byte limit', async (t) => {
  const post = await service(t)
  assert.equal((await post({ code: 'ok', cmd: 'x' })).status, 400)
  assert.equal((await post({ code: ' ' })).status, 400)
  assert.equal((await post({ code: 'ş'.repeat(16384) })).status, 413)
  assert.equal((await post({ code: 'x'.repeat(32757) })).status, 200)
})
test('rate limiter blocks repeated submissions', async (t) => {
  const post = await service(t, 1)
  assert.equal((await post({ code: 'ok' })).status, 200)
  assert.equal((await post({ code: 'ok' })).status, 429)
})
test('web conversion derives safe contracts with no provider', async (t) => {
  const post = await service(t)
  const json = await (await post({ code: 'fn double(x:u16)->u16 { x + x }' }, 'convert')).json()
  assert.match(json.code, /x \+ x < 2 \^ 16/)
  assert.equal((await post({ code: 'nonsense' }, 'convert')).status, 400)
})
test('production UI is packaged with runnable assets', async () => {
  const root = 'apps/playground/dist/public'
  const html = await readFile(root + '/index.html', 'utf8')
  const asset = html.match(/src="(\/assets\/[^"]+.js)"/)?.[1]
  assert.ok(asset)
  assert.match(await readFile(root + asset, 'utf8'), /Verify Proof \(AnTT\)/)
})
