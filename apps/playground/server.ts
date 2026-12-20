import express from 'express'
import { fileURLToPath } from 'node:url'
import { api } from './api.ts'
const app = api()
app.use(
  express.static(fileURLToPath(new URL('./public', import.meta.url)), {
    setHeaders(res, path) {
      if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-store')
    },
  }),
)
const host = process.env.K_SERVICE ? '0.0.0.0' : process.env.HOST || '127.0.0.1'
const port = Number(process.env.PORT || 3000)
app.listen(port, host, () => console.log(`http://${host}:${port}`))
