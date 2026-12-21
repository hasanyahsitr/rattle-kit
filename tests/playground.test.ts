import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { api } from '../apps/playground/api.ts'
import {
  checkPublicProof,
  publicArithmetic,
  trustedExample,
} from '../apps/playground/public-demo.ts'
import { parseRust, renderArithmetic } from '../apps/playground/src/arithmetic.ts'
import { samples } from '../apps/playground/src/samples.ts'
import { labels, errorText, readProof, explore } from '../apps/playground/src/session.ts'

test('interactive examples include the last legal input and first excluded input', () => {
  for (const [example, last, value] of [
    [0, 4, 21],
    [1, 1, 4294967295],
    [2, 1, 65534],
  ] as const) {
    assert.equal(explore(example, last).valid, true)
    assert.equal(explore(example, last).result, value)
    assert.equal(explore(example, last + 1).valid, false)
  }
})
import { deterministic } from '../packages/core/convert.ts'
import { report } from '../packages/core/runner.ts'
import { readFile } from 'node:fs/promises'
import { broken, cases, names, records, selectedCase } from '../apps/playground/src/evidence.ts'

test('the study accepts only the exact reviewed programs, including the negative control', () => {
  for (const code of [...names.map((n) => cases[n].rattle), broken]) {
    const source = { code, specs: '', proofs: '' }
    assert.equal(trustedExample(source), code)
    assert.equal(trustedExample({ ...source, code: code + '!' }), undefined)
    assert.equal(trustedExample({ ...source, proofs: '-- untrusted' }), undefined)
  }
  assert.equal(selectedCase('#proofs'), 'divmod100')
  assert.equal(selectedCase('#proofs/get_low'), 'get_low')
  assert.equal(selectedCase('#proofs/constructor'), undefined)
  assert.match(broken, /value \* 5242/)
})

test('web traces match both pinned digests and contain every itoa input in order', async () => {
  const read = async (lang: string) =>
    new Uint8Array(await readFile('apps/playground/public/results/' + lang + '.txt')).buffer
  const rust = await read('rust')
  const rattle = await read('rattle')
  const data = await records(rust, rattle)
  assert.equal(data.D.length, 10000)
  for (const [i, row] of data.D.entries()) {
    assert.equal(row.input, String(i))
    assert.deepEqual(row.rust, [String(Math.floor(i / 100)), String(i % 100)])
    assert.deepEqual(row.rattle, row.rust)
  }
  assert.equal(data.K.length, 4098)
  assert.equal(data.K.at(-1)?.rattle[0], '18446744073709551615')
  assert.equal(data.B.length, 1026)
  assert.equal(data.B.at(-1)?.input, '18446744073709551615')
  await assert.rejects(records(rust, rattle.slice(1)), /Invalid trace/)
})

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
test('public verification accepts raw source only for the three bundled examples', async (t) => {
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
test('Rust input becomes a bounded arithmetic request with no user identifiers', () => {
  for (const [rust, condition] of [
    ['fn increase(private_name:u8) -> u8 { private_name + 1 }', 'a + 1 < 2 ^ 8'],
    ['pub fn cost(n:u32, price:u32) -> u32 { return price * n; }', 'a * b < 2 ^ 32'],
    ['fn change(paid:u16, cost:u16)->u16{paid-cost}', 'b ≤ a'],
    ['fn remaining(n:u8)->u8{255 - n}', 'a ≤ 255'],
    ['fn scale(n:u8)->u8{2*n}', '2 * a < 2 ^ 8'],
    [samples[2]!.code, 'a + a < 2 ^ 16'],
  ] as const) {
    const { arithmetic, code } = parseRust(rust, false)
    const safe = publicArithmetic({ arithmetic })
    assert.ok(safe)
    assert.equal(renderArithmetic(safe.arithmetic), code)
    assert.ok(code)
    assert.ok(code.includes(condition))
    assert.ok(!JSON.stringify(safe).includes('private_name'))
    assert.equal(trustedExample({ code, specs: '', proofs: '' }), undefined)
  }
  assert.match(parseRust(samples[2]!.code, true).pre!, /32767/)
})
test('boundary inputs match the selected operation, width and parameter order', () => {
  for (const [rust, valid, invalid] of [
    [samples[2]!.code, 'double(32767)', 'double(32768)'],
    ['fn inc(x:u8)->u8{x+1}', 'inc(254)', 'inc(255)'],
    ['fn sub(x:u16,y:u16)->u16{y-x}', 'sub(1, 1)', 'sub(1, 0)'],
    ['fn square(x:u32)->u32{x*x}', 'square(65535)', 'square(65536)'],
  ] as const) {
    assert.deepEqual(
      parseRust(rust, true).cases?.map((c) => [c.call, c.valid]),
      [
        [valid, true],
        [invalid, false],
      ],
    )
  }
  assert.ok(parseRust('fn zero(x:u32)->u32{x-x}', true).cases?.every((c) => c.valid))
})
test('input scale agrees with every u8 value for increasing, decreasing and constant expressions', () => {
  for (const expr of ['x+x', 'x*x', 'x-13', '150-x', 'x*0', 'x-x', 'x+255', 'x*255']) {
    const { scale } = parseRust('fn demo(x:u8)->u8{' + expr + '}', false)
    assert.ok(scale)
    for (let x = 0; x <= 255; x++) {
      assert.equal(scale.at(x).valid, x >= scale.minSafe && x <= scale.maxSafe, expr + ' at ' + x)
    }
  }
})
test('input scale keeps the selected parameter and full precision for u32', () => {
  const { scale } = parseRust('fn price(qty:u32,rate:u32)->u32{rate*qty}', true)
  assert.ok(scale)
  assert.equal(scale.variable, 'rate')
  assert.equal(scale.fixed, 'qty = 2')
  assert.equal(scale.at(5).call, 'price(2, 5)')
  assert.equal(scale.maxSafe, 2147483647)
  const square = parseRust('fn square(x:u32)->u32{x*x}', true).scale!
  assert.equal(square.at(square.max).value, '18446744065119617025')
})
test('unsupported Rust never produces a proof request', () => {
  for (const rust of [
    'fn f(x:u8)->u8{x+x;}',
    'fn f(x:u8)->u8{ x + 256 }',
    'fn f(x:i32)->i32{x+1}',
    'fn f(x:u8)->u16{x+1}',
    'fn f(x:u8)->u8{x + y}',
    'fn f(x:u8)->u8{x+1+2}',
    'fn f(x:u8)->u8{if x>2{x}else{0}}',
    'fn f(x:u8)->u8{1+2}',
    'fn f(x:u8,x:u8)->u8{x+x}',
    'fn f(x:u8)->u8{x+1} fn g(y:u8)->u8{y+1}',
    'fn f(x:u8)->u8{x*1}' + ' '.repeat(2049),
  ]) {
    const input = parseRust(rust, true)
    assert.ok(input.error)
    assert.equal(input.arithmetic, undefined)
  }
})
test('public arithmetic endpoint rejects malformed operations, arbitrary modules and mixed requests', async (t) => {
  const old = process.env.RATTLE_PUBLIC_DEMO
  process.env.RATTLE_PUBLIC_DEMO = '1'
  t.after(() => {
    if (old === undefined) delete process.env.RATTLE_PUBLIC_DEMO
    else process.env.RATTLE_PUBLIC_DEMO = old
  })
  const post = await service(t, 20)
  const base = { width: 8, left: 'a', op: '+', right: 1 }
  for (const fields of [
    { left: 'name' },
    { width: 64 },
    { op: '/' },
    { right: 'x + x' },
    { right: 256 },
    { right: -1 },
    { right: 0.1 },
    { left: 8 },
    { proofs: 'x' },
  ]) {
    const body = { arithmetic: { ...base, ...fields } }
    assert.equal(publicArithmetic(body), undefined)
    assert.equal((await post(body)).status, 400)
  }
  for (const extra of [{ code: 'x' }, { proofs: 'x' }, { specs: 'x' }])
    assert.equal((await post({ arithmetic: base, ...extra })).status, 400)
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
test('playground reads split UTF-8 and stage markers without a trailing newline', async () => {
  const result = { ok: true, kind: 'success', output: 'İspat' }
  const bytes = new TextEncoder().encode(
    [
      { step: 'validated' },
      { output: 'İspat [kit] the' },
      { output: 'orem' },
      { output: '[kit] typing' },
      { result },
    ]
      .map((event) => JSON.stringify(event))
      .join('\n'),
  )
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    },
  })
  const stages: number[] = []
  let log = ''
  assert.deepEqual(
    await readProof(stream, (stage, text) => {
      stages.push(stage)
      log = text
    }),
    result,
  )
  assert.deepEqual(stages, [1, 1, 2, 3, 3])
  assert.equal(log, 'İspat [kit] theorem[kit] typing')
})
test('public checks only retry a timeout, once, while the client is connected', async () => {
  for (const [first, second, connected, attempts] of [
    [124, 0, true, 2],
    [124, 124, true, 2],
    [124, 1, true, 2],
    [0, 1, true, 1],
    [1, 0, true, 1],
    [125, 0, true, 1],
    [137, 0, true, 1],
    [124, 0, false, 1],
  ] as const) {
    let calls = 0,
      retries = 0
    const result = await checkPublicProof(
      async () => report('verify', ++calls === 1 ? first : second, 'attempt ' + calls),
      () => connected,
      () => {
        retries++
      },
    )
    assert.equal(result.attempts, attempts)
    assert.equal(calls, attempts)
    assert.equal(retries, attempts - 1)
    assert.equal(result.status, attempts === 1 ? first : second)
    assert.equal(result.output, 'attempt ' + attempts)
  }
})
test('a retry clears stale progress and requires a new final verdict', async () => {
  const events = [
    { step: 'validated' },
    { output: '[kit] typing' },
    { step: 'retry' },
    { output: '[kit] contracts' },
  ]
  const body = () => new Response(events.map((x) => JSON.stringify(x)).join('\n')).body!
  const progress: [number, string, number][] = []
  await assert.rejects(
    readProof(body(), (stage, text, attempt) => progress.push([stage, text, attempt])),
    /Incomplete stream/,
  )
  assert.deepEqual(progress, [
    [1, '', 1],
    [3, '[kit] typing', 1],
    [1, '', 2],
    [1, '[kit] contracts', 2],
  ])
})
test('playground never treats a truncated response as a proof', async () => {
  const body = new Response('{"step":"validated"}\n').body!
  await assert.rejects(
    readProof(body, () => {}),
    /Incomplete stream/,
  )
})
test('both languages describe all examples, proof steps and public demo limits', () => {
  for (const tr of [true, false]) {
    assert.equal(labels(tr).samples.length, samples.length)
    assert.equal(labels(tr).stages.length, 4)
    assert.match(errorText(403, false, tr), tr ? /hazır örnek/ : /bundled example/)
    assert.match(errorText(413, false, tr), /32 KiB/)
    assert.match(errorText(429, false, tr), tr ? /tekrar/ : /try again/)
  }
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
