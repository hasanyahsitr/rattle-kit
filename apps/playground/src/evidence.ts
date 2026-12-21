import evidence from './evidence.json'

export const { cases, comparison } = evidence
export const names = ['divmod100', 'knots_len', 'get_low', 'get_high'] as const
export type CaseName = (typeof names)[number]
export const broken = cases.divmod100.rattle.replace('value * 5243', 'value * 5242')

export function selectedCase(hash: string, path = '/') {
  if (hash === '#proofs') return names[0]
  return (
    names.find((name) => hash === '#proofs/' + name) ??
    (path === '/proof' || path === '/proof/' ? names[0] : undefined)
  )
}

export type Row = { input: string; rust: string[]; rattle: string[] }
export type Data = Record<'D' | 'K' | 'B', Row[]>
export function traceKey(name: CaseName) {
  return name === 'divmod100' ? 'D' : name === 'knots_len' ? 'K' : 'B'
}
export async function records(rust: ArrayBuffer, rattle: ArrayBuffer): Promise<Data> {
  const data: Data = { D: [], K: [], B: [] }
  async function read(bytes: ArrayBuffer, expected: string) {
    const hash = await crypto.subtle.digest('SHA-256', bytes)
    const hex = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
    if (hex !== expected) throw Error('Invalid trace')
    return new TextDecoder().decode(bytes).trimEnd().split('\n')
  }
  const [a, b] = await Promise.all([
    read(rust, comparison.rustSha256),
    read(rattle, comparison.rattleSha256),
  ])
  if (a.length !== comparison.rows || b.length !== a.length) throw Error('Incomplete traces')
  for (let i = 0; i < a.length; i++) {
    const [key, input, ...left] = a[i]!.split(' ')
    const [tag, other, ...right] = b[i]!.split(' ')
    if (!input || key !== tag || input !== other) throw Error('Input mismatch')
    if (key === 'D' || key === 'K' || key === 'B')
      data[key].push({ input, rust: left, rattle: right })
  }
  return data
}
