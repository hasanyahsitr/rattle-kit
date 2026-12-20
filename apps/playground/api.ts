import express from 'express'
import { rateLimit } from 'express-rate-limit'
import { timingSafeEqual } from 'node:crypto'
import { deterministic } from '../../packages/core/convert.ts'
import { sourceSchema } from '../../packages/core/crate.ts'
import { run, type Run } from '../../packages/core/runner.ts'
import {
  checkPublicProof,
  runExample,
  trustedExample,
  publicArithmetic,
  runArithmetic,
} from './public-demo.ts'

function authorized(value: string | undefined, token: string) {
  const candidate = Buffer.from(value || '')
  const expected = Buffer.from('Bearer ' + token)
  return candidate.length === expected.length && timingSafeEqual(candidate, expected)
}
export function api(execute: Run = run, limit = 10) {
  const app = express()
  app.disable('x-powered-by')
  const demo = process.env.RATTLE_PUBLIC_DEMO === '1'
  if (demo && process.env.K_SERVICE) app.set('trust proxy', 1)
  const remote = !demo && process.env.RATTLE_WORKER_URL
  const token = process.env.RATTLE_WORKER_TOKEN
  if (remote && (!token || new URL(remote).protocol !== 'https:'))
    throw Error('HTTPS ve çalışan erişim anahtarı gerekli.')
  app.use(
    '/api',
    (req, res, next) => {
      res.set('Cache-Control', 'no-store')
      if (!remote && token && !authorized(req.headers.authorization, token)) {
        res.sendStatus(401)
        return
      }
      if (req.headers['sec-fetch-site'] === 'cross-site') {
        res.sendStatus(403)
        return
      }
      next()
    },
    rateLimit({
      windowMs: 60000,
      limit,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Dakikalık istek sınırına ulaşıldı.' },
    }),
    express.json({ limit: 32768, inflate: false }),
  )
  app.post('/api/convert', (req, res) => {
    try {
      const s = sourceSchema.parse(req.body)
      res.json(deterministic(s.code))
    } catch {
      res
        .status(400)
        .json({ error: 'Aynı tipte işaretsiz tamsayılarla basit bir Rust fonksiyonu girin.' })
    }
  })
  let active = 0
  app.post('/api/verify', async (req, res) => {
    const arithmetic = demo ? publicArithmetic(req.body) : undefined
    const parsed = sourceSchema.safeParse(req.body)
    if (!parsed.success && !arithmetic) {
      res.status(400).json({ error: 'Geçersiz kod veya alan.' })
      return
    }
    if (demo && parsed.success && !trustedExample(parsed.data)) {
      res.status(403).json({
        error: 'Yalnızca hazır örneklere ve desteklenen tamsayı işlemlerine izin verilir.',
      })
      return
    }
    if (active >= 2) {
      res.status(429).json({ error: 'İki doğrulama sürüyor.' })
      return
    }
    active++
    const stream = req.headers.accept === 'application/x-ndjson'
    function event(data: unknown) {
      if (stream && !res.destroyed) res.write(JSON.stringify(data) + '\n')
    }
    try {
      if (remote) {
        const worker = await fetch(new URL('/api/verify', remote), {
          method: 'POST',
          redirect: 'error',
          headers: {
            authorization: 'Bearer ' + token,
            'content-type': 'application/json',
            accept: stream ? 'application/x-ndjson' : 'application/json',
          },
          body: JSON.stringify(req.body),
          signal: AbortSignal.timeout(40000),
        })
        res.status(worker.status).type(worker.headers.get('content-type') || 'application/json')
        if (worker.body) for await (const part of worker.body) res.write(part)
        res.end()
        return
      }
      if (process.env.K_SERVICE && !demo) {
        res.status(503).json({ error: 'Cloud Run için RATTLE_WORKER_URL tanımlayın.' })
        return
      }
      if (stream) res.type('application/x-ndjson')
      event({ step: 'validated' })
      const onData = (output: string) => event({ output })
      const check = () =>
        parsed.success
          ? (demo ? runExample : execute)('verify', parsed.data, onData)
          : runArithmetic(arithmetic, onData)
      const result = demo
        ? await checkPublicProof(
            check,
            () => !res.destroyed,
            () => event({ step: 'retry' }),
          )
        : await check()
      if (stream) {
        event({ result })
        res.end()
      } else
        res
          .status(result.kind === 'unavailable' ? 503 : result.kind === 'timeout' ? 504 : 200)
          .json(result)
    } catch {
      if (res.headersSent) res.end()
      else res.status(502).json({ error: 'Doğrulama servisi yanıt vermedi.' })
    } finally {
      active--
    }
  })
  const errors: express.ErrorRequestHandler = (err, _req, res, _next) => {
    void _next
    const status = err.status === 413 ? 413 : 400
    res.status(status).json({ error: status === 413 ? 'Gövde sınırı 32 KiB.' : 'Geçersiz JSON.' })
  }
  app.use(errors)
  return app
}
