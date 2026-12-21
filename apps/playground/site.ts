import express from 'express'

export function site(root: string) {
  const router = express.Router()
  router.get('/proof', (_req, res) => {
    res.set('Cache-Control', 'no-store').sendFile('index.html', { root })
  })
  router.use(
    express.static(root, {
      setHeaders(res, path) {
        if (path.endsWith('.html')) res.setHeader('Cache-Control', 'no-store')
      },
    }),
  )
  return router
}
