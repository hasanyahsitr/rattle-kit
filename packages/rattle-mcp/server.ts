import { join, resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js'
import { z } from 'zod'
import { doctor, run, type Run } from '../core/runner.ts'
import { draft } from '../core/convert.ts'
import { crateName, template, writeCrate, sourceSchema } from '../core/crate.ts'

function reply(data: Record<string, unknown>, isError = false) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    structuredContent: data,
    isError,
  }
}
export function makeServer(
  execute: Run = run,
  inspect = doctor,
  root = resolve(process.env.RATTLE_WORKSPACE || '.'),
) {
  const server = new McpServer({ name: 'rattle-mcp', version: '0.1.0' })
  server.registerTool(
    'rattle_doctor',
    { description: 'Docker, rattle-box, RAM ve AVX2 durumunu denetler.', inputSchema: {} },
    async () => reply(await inspect()),
  )
  server.registerTool(
    'rattle_rust_to_spec',
    {
      description: 'Rust imzası için doldurulması gereken kontrat taslağı.',
      inputSchema: { signature: z.string().max(2048) },
    },
    async ({ signature }) => reply({ code: draft(signature), draft: true }),
  )
  server.registerTool(
    'rattle_scaffold_crate',
    {
      description: 'Çalışma dizininde yeni bir Rattle kütüphanesi oluşturur.',
      inputSchema: { name: crateName },
    },
    async ({ name }) => {
      const dir = join(root, name)
      await mkdir(dir)
      return reply({ dir, files: await writeCrate(dir, name, template) })
    },
  )
  server.registerTool(
    'rattle_check_proof',
    {
      description:
        'Rattle kontratlarını ve AnTT ispatlarını denetler. Tek başına AnTT için language=antt kullanın.',
      inputSchema: {
        code: z.string().min(1).max(32768),
        specs: z.string().optional(),
        proofs: z.string().optional(),
        language: z.enum(['rattle', 'antt']).default('rattle'),
      },
    },
    async ({ language, ...input }) => {
      if (language === 'antt' && (input.specs || input.proofs))
        throw Error('AnTT için tek dosya kullanın.')
      const result = await execute(
        language === 'antt' ? 'antt' : 'verify',
        sourceSchema.parse(input),
      )
      return reply(result, !result.ok)
    },
  )
  server.registerTool(
    'rattle_compile',
    {
      description: 'x86-64 Linux için kütüphane nesnesi derler. İspat çalıştırmaz.',
      inputSchema: { code: z.string().min(1).max(32768) },
    },
    async (input) => {
      const result = await execute('compile', sourceSchema.parse(input))
      return reply(result, !result.ok)
    },
  )
  return server
}

export function httpServer(factory = () => makeServer()) {
  const app = createMcpExpressApp({ host: '127.0.0.1' })
  app.post('/mcp', async (req, res) => {
    if (req.headers.origin) {
      res.sendStatus(403)
      return
    }
    const server = factory()
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, req.body)
  })
  app.all('/mcp', (_req, res) => {
    res.sendStatus(405)
  })
  return app
}
