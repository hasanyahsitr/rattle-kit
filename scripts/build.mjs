import { build } from 'esbuild'
import { copyFile, chmod } from 'node:fs/promises'
for (const dir of ['packages/rust2rattle', 'packages/rattle-mcp', 'apps/playground']) {
  const app = dir.startsWith('apps/')
  const out = dir + '/dist/' + (app ? 'server' : 'index') + '.js'
  await build({
    entryPoints: [dir + (app ? '/server.ts' : '/index.ts')],
    platform: 'node',
    bundle: true,
    target: 'node20',
    packages: 'external',
    format: 'esm',
    outfile: out,
  })
  await copyFile('scripts/run-sandbox.sh', dir + '/dist/run-sandbox.sh')
  await chmod(dir + '/dist/run-sandbox.sh', 0o755)
}
