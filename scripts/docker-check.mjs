import { validate } from 'dockerfile-utils'
import { readFileSync } from 'node:fs'
for (const path of [
  'docker/Dockerfile',
  'apps/playground/Dockerfile',
  'apps/playground/Dockerfile.public',
]) {
  const issues = validate(readFileSync(path, 'utf8')).filter((d) => d.severity <= 2)
  if (issues.length) throw Error(path + ' ' + JSON.stringify(issues))
  console.log(path + ' OK')
}
