// The public proof endpoint accepts data, never identifiers or source text from this parser.
export type Arithmetic = {
  width: 8 | 16 | 32
  op: '+' | '-' | '*'
  left: 'a' | number
  right: 'a' | 'b' | number
}

export function renderArithmetic({ width, op, left, right }: Arithmetic) {
  const type = 'u' + width
  const args = 'a: ' + type + (right === 'b' ? ', b: ' + type : '')
  const expr = left + ' ' + op + ' ' + right
  const condition = op === '-' ? right + ' ≤ ' + left : expr + ' < 2 ^ ' + width
  return `#[total]
pub fn calculate(${args}) -> ${type}
    requires { ${condition} }
    ensures { result ≡ ${expr} }
{
    ${expr}
}`
}

const reserved = new Set(
  'as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn abstract become box do final macro override priv typeof unsized virtual yield try gen _'.split(
    ' ',
  ),
)

export function parseRust(input: string, tr: boolean) {
  const t = (en: string, tu: string) => (tr ? tu : en)
  function fail(error: string) {
    return {
      error,
      cases: undefined,
      scale: undefined,
      arithmetic: undefined,
      pre: undefined,
      post: undefined,
      mapping: undefined,
      code: undefined,
    } as const
  }
  if (!input.trim())
    return fail(
      t('Paste one Rust function into input.rs.', 'input.rs içine bir Rust fonksiyonu yapıştırın.'),
    )
  if (input.length > 2048)
    return fail(
      t(
        'Use a single function under 2,048 characters.',
        'Tek fonksiyon ve en fazla 2048 karakter kullanın.',
      ),
    )
  const match = /^(?:pub\s+)?fn\s+(\w+)\s*\(([^()]*)\)\s*->\s*(\w+)\s*\{([^{}]*)\}$/.exec(
    input.trim(),
  )
  if (!match)
    return fail(
      t(
        'Expected one function with an explicit return type. Loops, branches and nested blocks are unsupported.',
        'Dönüş tipi belirtilmiş tek bir fonksiyon girin. Döngü, dallanma ve iç içe bloklar desteklenmiyor.',
      ),
    )
  const type = match[3]!
  const params = match[2]!
    .replace(/,\s*$/, '')
    .split(',')
    .map((p) => p.trim().split(/\s*:\s*/))
  if (
    params.length > 2 ||
    !/^u(8|16|32)$/.test(type) ||
    params.some((p) => p.length !== 2 || p[1] !== type)
  )
    return fail(
      t(
        'Use 1 or 2 parameters and the same return type. Supported types are u8, u16 and u32.',
        'Bir veya iki parametre kullanın. Parametreler ve sonuç aynı tipte olmalı. u8, u16 ve u32 destekleniyor.',
      ),
    )
  const names = params.map((p) => p[0]!)
  if (
    new Set(names).size !== names.length ||
    [...names, match[1]!].some((n) => !/^[A-Za-z_]\w*$/.test(n) || reserved.has(n))
  )
    return fail(
      t('Check the function and parameter names.', 'Fonksiyon ve parametre adlarını kontrol edin.'),
    )
  let expr = match[4]!.trim()
  if (/^return\s+/.test(expr))
    expr = expr
      .replace(/^return\s+/, '')
      .replace(/;$/, '')
      .trim()
  const terms = /^(\w+)\s*([+*-])\s*(\w+)$/.exec(expr)
  if (!terms)
    return fail(
      t(
        'Use just one operation (+, − or *). Calls, let, casts and multiple statements are unsupported.',
        'Tek bir işlem kullanın (+, − veya *). Fonksiyon çağrısı, let, tip dönüşümü ve çoklu ifadeler desteklenmiyor.',
      ),
    )
  const width = Number(type.slice(1)) as Arithmetic['width']
  const operands = [terms[1]!, terms[3]!]
  const used = [...new Set(operands.filter((n) => names.includes(n)))]
  if (
    used.length !== names.length ||
    operands.some((n) => !names.includes(n) && (!/^\d+$/.test(n) || Number(n) >= 2 ** width))
  )
    return fail(
      t(
        'Use each parameter and only decimal constants within the type range.',
        'Her parametreyi kullanın. Sabitler ondalık sistemde ve tipin sınırları içinde olmalı.',
      ),
    )
  const [lhs, rhs] = operands as [string, string]
  const arithmetic: Arithmetic = {
    width,
    op: terms[2] as Arithmetic['op'],
    left: lhs === used[0] ? 'a' : Number(lhs),
    right: rhs === used[0] ? 'a' : rhs === used[1] ? 'b' : Number(rhs),
  }
  const max = 2 ** width - 1
  const op = arithmetic.op
  const expression = lhs + ' ' + op + ' ' + rhs
  const limit = op === '-' ? rhs + ' ≤ ' + lhs : expression + ' ≤ ' + max
  const guard = lhs === rhs && op === '+' ? lhs + ' ≤ ' + Math.floor(max / 2) : limit
  const pre = tr ? guard + ' koşulu sağlanmalı.' : 'The input must satisfy ' + guard + '.'
  const post =
    t('The result equals ', 'Sonuç ') +
    expression +
    t(' without overflow.', ' değerine taşma olmadan eşittir.')
  const mapping = used.map((n, i) => n + ' → ' + (i === 0 ? 'a' : 'b')).join(', ')
  const scale = inputScale(arithmetic, match[1]!, names[0] !== used[0], used)
  return {
    error: undefined,
    scale,
    cases: scale.cases,
    arithmetic,
    pre,
    post,
    mapping,
    code: renderArithmetic(arithmetic),
  } as const
}
// Concrete boundary examples use mathematical integers. They never set proof status.
function inputScale(
  { left, right, width, op }: Arithmetic,
  name: string,
  reversed: boolean,
  used: string[],
) {
  const max = 2 ** width - 1
  const b = op === '*' ? 2 : 1
  function at(a: number) {
    const x = BigInt(left === 'a' ? a : left)
    const y = BigInt(right === 'a' ? a : right === 'b' ? b : right)
    const result = op === '+' ? x + y : op === '-' ? x - y : x * y
    const args = right !== 'b' ? [a] : reversed ? [b, a] : [a, b]
    return {
      input: a,
      call: name + '(' + args.join(', ') + ')',
      value: result.toString(),
      valid: result >= 0n && result <= BigInt(max),
    }
  }
  // With b fixed and only one operator, validity changes at most once.
  let lo = 0,
    hi = max
  const startsValid = at(lo).valid
  const info = {
    max,
    at,
    width,
    variable: used[0]!,
    fixed: used[1] ? used[1] + ' = ' + b : undefined,
  }
  if (startsValid === at(hi).valid)
    return { ...info, cases: [at(lo), at(hi)], minSafe: 0, maxSafe: max }
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2)
    if (at(mid).valid === startsValid) lo = mid
    else hi = mid
  }
  return {
    ...info,
    cases: startsValid ? [at(lo), at(hi)] : [at(hi), at(lo)],
    minSafe: startsValid ? 0 : hi,
    maxSafe: startsValid ? lo : max,
  }
}
