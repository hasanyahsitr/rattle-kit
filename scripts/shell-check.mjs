import { spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
for (const dir of ['scripts', 'docker', 'apps/playground']) {
  for (const file of readdirSync(dir).filter((x) => x.endsWith('.sh'))) {
    const path = dir + '/' + file
    const r = spawnSync(
      process.platform === 'win32' ? 'C:/Program Files/Git/bin/bash.exe' : 'bash',
      ['-n', path],
      { stdio: 'inherit' },
    )
    if (r.status !== 0) throw r.error ?? Error(path)
    console.log(path + ' OK')
  }
}
