export default {
  async fetch(request, env) {
    const incoming = new URL(request.url)
    const target = new URL(env.RUN_ORIGIN)
    if (target.protocol !== 'https:' || !target.hostname.endsWith('.run.app')) {
      return new Response('Geçersiz servis adresi.', { status: 503 })
    }
    target.pathname = incoming.pathname
    target.search = incoming.search
    const upstream = new Request(target, request)
    upstream.headers.delete('cookie')
    upstream.headers.delete('authorization')
    upstream.headers.delete('x-forwarded-for')
    const origin = await fetch(upstream, { redirect: 'manual' })
    const response = new Response(origin.body, origin)
    response.headers.set('X-Content-Type-Options', 'nosniff')
    response.headers.set(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    )
    return response
  },
}
