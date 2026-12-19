import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { parseArgs } from 'node:util'
import { httpServer, makeServer } from './server.ts'
const { values } = parseArgs({
  options: { http: { type: 'boolean' }, port: { type: 'string', default: '8787' } },
})
if (values.http) httpServer().listen(Number(values.port), '127.0.0.1')
else await makeServer().connect(new StdioServerTransport())
