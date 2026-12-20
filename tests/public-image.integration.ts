import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { test } from 'node:test'
import { samples } from '../apps/playground/src/samples.ts'

test('fresh public container verifies the vector example on its first attempt', (t) => {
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
      const response = await fetch(url+'/api/verify', {
        method: 'POST', headers: {'content-type':'application/json'}, body: process.argv[1]
      })
      const result = await response.json()
      const leftover = (await readdir('/tmp')).filter(n=>n.startsWith('proof-'))
      const writable = (await stat('/opt/kit-runtime/rattle')).mode & 0o222
      console.log(JSON.stringify({result,leftover,writable}))
    `
    const output = execFileSync(
      'docker',
      [
        'exec',
        id,
        'node',
        '--input-type=module',
        '-e',
        script,
        JSON.stringify({ code: samples[0]!.code }),
      ],
      { encoding: 'utf8', timeout: 90000 },
    )
    const { result, leftover, writable } = JSON.parse(output)
    assert.equal(result.ok, true, output)
    assert.equal(result.attempts, 1, output)
    assert.match(result.output, /contracts[\s\S]*theorem[\s\S]*typing/)
    assert.deepEqual(leftover, [])
    assert.equal(writable, 0)
  } catch (error) {
    execFileSync('docker', ['logs', id], { stdio: 'inherit' })
    throw error
  }
})
