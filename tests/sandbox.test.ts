import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const bash = process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash'
test('sandbox passes only stdin and applies all isolation limits', () => {
  const body = readFileSync('scripts/run-sandbox.sh', 'utf8')
  for (const flag of [
    '--network=none',
    '--read-only',
    '--memory=4g',
    '--cpus=2',
    '--pids-limit=64',
    '--cap-drop=ALL',
    'no-new-privileges',
    '10s docker run',
    '--pull=never',
  ]) {
    assert.ok(body.includes(flag), flag)
  }
  assert.doesNotMatch(body, /--privileged|--volume|--mount/)
  const r = spawnSync(bash, ['scripts/run-sandbox.sh', 'bad-mode'], { encoding: 'utf8' })
  assert.equal(r.status, 64, r.stderr)
})
for (const result of ['RK_PUBLISHED', 'RK_FAILED'])
  test('Spot VM cleanup on ' + result, () => {
    // All gcloud commands are test doubles in this child shell, including instance deletion.
    const script = `
    gcloud(){
      case "$*" in
        "compute instances create "*) echo "created $*" ;;
        "compute instances delete "*) echo "deleted $*" ;;
        "compute instances get-serial-port-output "*) echo "${result}" ;;
        *) echo "unexpected gcloud call" >&2; return 2 ;;
      esac
    }
    export PROJECT_ID=test-project REGISTRY=ghcr GHCR_TOKEN=test-only
    source scripts/build-on-gcp.sh
  `
    const p = spawnSync(bash, ['-c', script, 'scripts/build-on-gcp.sh'], { encoding: 'utf8', timeout: 15000 })
    assert.equal(p.status, result === 'RK_FAILED' ? 1 : 0, p.stderr)
    const vm = p.stdout.match(/created compute instances create (rattle-kit-spot-[a-f0-9]+)/)?.[1]
    assert.ok(vm)
    assert.ok(p.stdout.includes('deleted compute instances delete ' + vm))
    assert.match(p.stdout, /--max-run-duration=10h/)
    assert.match(p.stdout, /--instance-termination-action=DELETE/)
    assert.ok(!p.stdout.includes('test-only'))
  })
