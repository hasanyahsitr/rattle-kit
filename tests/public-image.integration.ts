import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { samples } from '../apps/playground/src/samples.ts'
import { cases, broken } from '../apps/playground/src/evidence.ts'
import { deterministic } from '../packages/core/convert.ts'

test('a fresh public container returns the expected verdict on the first attempt for every example', (t) => {
  const requests = [
    { code: samples[0]!.code },
    ...Object.values(cases).map(({ rattle }) => ({ code: rattle })),
    { code: samples[1]!.code },
    { code: deterministic(samples[2]!.code).code },
    { arithmetic: { width: 8, op: '+', left: 'a', right: 1 } },
    { code: broken },
  ]
  const id = execFileSync(
    'docker',
    [
      'run',
      '-d',
      '--network=none',
      '--cpus=2',
      '--memory=4g',
      '--pids-limit=64',
      '--cap-drop=ALL',
      '--security-opt=no-new-privileges',
      'playground:public-test',
    ],
    { encoding: 'utf8' },
  ).trim()
  t.after(() => {
    execFileSync('docker', ['rm', '-f', id])
  })
  try {
    // Only loopback is reachable. Wait for readiness without warming up a proof.
    const script = `
      import {setTimeout as delay} from 'node:timers/promises'
      import {readdir,stat} from 'node:fs/promises'
      const url = 'http://127.0.0.1:8080'
      for (let i=0; i<200; i++) {
        if (await fetch(url).then(r=>r.ok,()=>false)) break
        await delay(250)
      }
      const results = []
      for (const body of JSON.parse(process.argv[1])) {
        const response = await fetch(url+'/api/verify', {
          method: 'POST', headers: {'content-type':'application/json'}, body: JSON.stringify(body)
        })
        results.push(await response.json())
      }
      const leftover = (await readdir('/tmp')).filter(n=>n.startsWith('proof-'))
      const writable = (await stat('/opt/kit-runtime/rattle')).mode & 0o222
      console.log(JSON.stringify({results,leftover,writable}))
    `
    const output = execFileSync(
      'docker',
      ['exec', id, 'node', '--input-type=module', '-e', script, JSON.stringify(requests)],
      { encoding: 'utf8', timeout: 180000 },
    )
    const { results, leftover, writable } = JSON.parse(output)
    assert.equal(results.length, requests.length)
    for (const [i, result] of results.entries()) {
      const message = JSON.stringify({ input: requests[i], result })
      assert.equal(result.attempts, 1, message)
      if (requests[i]?.code === broken) {
        assert.equal(result.kind, 'rejected', message)
        assert.match(result.output, /divmod100[\s\S]*goal returns/)
      } else {
        assert.equal(result.ok, true, message)
        assert.match(result.output, /contracts[\s\S]*theorem[\s\S]*typing/)
      }
    }
    assert.deepEqual(leftover, [])
    assert.equal(writable, 0)
  } catch (error) {
    execFileSync('docker', ['logs', id], { stdio: 'inherit' })
    throw error
  }
})
