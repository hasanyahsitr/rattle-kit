import { parser } from '@lezer/rust'
import type { SyntaxNode } from '@lezer/common'
import { deterministic } from '../core/convert.ts'
import type { Source } from '../core/crate.ts'

export interface Reason {
  code: string
  message: string
}
export interface Candidate {
  name: string
  line: number
  column: number
  reasons: Reason[]
  source?: Source
}

const comment = (node: SyntaxNode) => ['LineComment', 'BlockComment'].includes(node.name)
const unsigned = /^u(?:8|16|32|64|size)$/

function inspectFunction(fn: SyntaxNode, text: string) {
  const read = (n: SyntaxNode | null) => (n ? text.slice(n.from, n.to) : '')
  const name = read(fn.getChild('BoundIdentifier')) || '<isimsiz>'
  const reasons: Reason[] = []
  const flag = (code: string, message: string) => {
    if (!reasons.some((reason) => reason.code === code)) reasons.push({ code, message })
  }
  for (let parent = fn.parent; parent; parent = parent.parent) {
    if (parent.name === 'ImplItem')
      flag('impl', 'impl içindeki yöntemler ve ilişkili fonksiyonlar desteklenmiyor.')
    if (parent.name === 'TraitItem')
      flag('trait', 'Trait üyeleri bağımsız fonksiyona dönüştürülmüyor.')
    if (parent.name === 'ForeignModItem') flag('extern', 'Harici fonksiyonun davranışı bilinmiyor.')
    if (parent.name === 'Block')
      flag('local', 'Blok içinde tanımlanan yerel fonksiyon desteklenmiyor.')
  }
  if (fn.parent?.name === 'AttributeItem') {
    for (const attribute of fn.parent.getChildren('Attribute')) {
      const key = read(attribute.getChild('MetaItem')?.firstChild ?? null)
      if (
        ![
          'inline',
          'cfg',
          'test',
          'allow',
          'warn',
          'deny',
          'must_use',
          'doc',
          'deprecated',
        ].includes(key)
      )
        flag('attribute', 'Fonksiyonun özniteliği genişletilmeden davranışı belirlenemiyor.')
    }
  }
  if (fn.getChild('async')) flag('async', 'async fonksiyonlar için Future dönüşümü yok.')
  if (fn.getChild('const')) flag('const', 'const fn imzası desteklenmiyor.')
  if (fn.getChild('extern')) flag('extern', 'Harici çağrı sözleşmesi desteklenmiyor.')
  if (fn.getChild('unsafe'))
    flag('unsafe', 'unsafe işlemleri için güvenlik koşulları çıkarılamıyor.')
  if (fn.getChild('TypeParamList') || fn.getChild('WhereClause'))
    flag('generic', 'Tür veya yaşam süresi parametreleri çözümlenmiyor.')
  const block = fn.getChild('Block')
  const params = fn.getChild('ParamList')
  if (!block) flag('no_body', 'Bildirimin fonksiyon gövdesi yok.')
  let result = fn.getChild('->')?.nextSibling
  while (result && comment(result)) result = result.nextSibling
  const type = read(result ?? null)
  if (!unsigned.test(type))
    flag(
      'return_type',
      `Dönüş türü ${type || '()'} desteklenmiyor. u8, u16, u32, u64 veya usize gerekli.`,
    )
  if (params?.getChild('SelfParameter')) flag('receiver', 'self parametresi nesne durumuna bağlı.')
  const args = params?.getChildren('Parameter') ?? []
  if (!args.length && !params?.getChild('SelfParameter'))
    flag('no_parameters', 'Dönüştürücü en az bir tamsayı parametresi gerektiriyor.')
  for (const arg of args) {
    if (!arg.getChild('BoundIdentifier') || arg.getChild('mut'))
      flag('pattern', 'Parametreler basit, değişmez adlar olmalı.')
    const paramType = read(arg.getChild('TypeIdentifier'))
    if (!unsigned.test(paramType))
      flag(
        'parameter_type',
        `Desteklenmeyen parametre: ${read(arg)}. Yalnızca işaretsiz tamsayılar destekleniyor.`,
      )
    else if (paramType !== type) flag('mixed_types', 'Parametreler ve dönüş tipi aynı olmalı.')
  }

  // Remove comments by parser ranges, never by matching comment delimiters in strings.
  const parts: string[] = []
  let last = fn.from
  let operations = 0
  fn.cursor().iterate((ref) => {
    if (ref.type.isError) flag('syntax', 'Fonksiyonun Rust sözdizimi ayrıştırılamadı.')
    if (ref.name === 'FunctionItem' && ref.from !== fn.from) {
      flag('nested', 'Gövde iç içe fonksiyon tanımlıyor.')
      return false
    }
    if (ref.name === 'LineComment' || ref.name === 'BlockComment') {
      parts.push(text.slice(last, ref.from), ' ')
      last = ref.to
      return false
    }
    if (!block || ref.from < block.from) return
    switch (ref.name) {
      case 'UnsafeBlock':
        flag('unsafe', 'unsafe blokları desteklenmiyor.')
        break
      case 'MacroInvocation':
        flag('macro', 'Makro çağrıları genişletilmiyor.')
        break
      case 'CallExpression':
        flag('call', 'Fonksiyon veya yöntem çağrısı için kontrat bilinmiyor.')
        break
      case 'LetDeclaration':
        flag('binding', 'Yerel let tanımı tek ifade sınırını aşıyor.')
        break
      case 'IfExpression':
      case 'MatchExpression':
        flag('branch', 'if ve match dalları için kontrat üretilemiyor.')
        break
      case 'LoopExpression':
      case 'ForExpression':
      case 'WhileExpression':
        flag('loop', 'Döngü değişmezi ve sonlanma ispatı gerekiyor.')
        break
      case 'ArithOp':
      case 'CompareOp':
      case 'LogicOp':
      case 'BitOp': {
        const op = read(ref.node)
        if (!['+', '-', '*'].includes(op))
          flag('operator', `${op} işleci desteklenmiyor. Yalnızca +, - ve * kullanılabilir.`)
        else if (++operations > 1)
          flag(
            'multiple_operations',
            'İfade birden çok işlem içeriyor. Dönüştürücü tek işlem destekliyor.',
          )
        break
      }
    }
  })
  parts.push(text.slice(last, fn.to))
  const statements = block?.getChildren('ExpressionStatement') ?? []
  if (block && !reasons.length) {
    if (statements.length !== 1) flag('body', 'Gövde tek bir değer döndürmeli.')
    else if (statements[0]!.getChild(';') && !statements[0]!.getChild('ReturnExpression'))
      flag('discarded_value', 'Sondaki noktalı virgül işlemin değerini atıyor.')
  }
  let source: Source | undefined
  if (!reasons.length) {
    // Standalone verification does not need the Rust module visibility or trailing comma.
    const rust = parts
      .join('')
      .replace(/^pub\s*\([^)]*\)\s*/, 'pub ')
      .replace(/,\s*\)/, ')')
      .replace(/\s+/g, ' ')
    try {
      source = deterministic(rust)
    } catch {
      flag(
        'expression',
        'Dönüştürücü yalnızca basit imzaları ve tek bir ifadeyi destekler. Değerler parametre veya ondalık tamsayı olmalı, en fazla bir +, - veya * kullanılmalı.',
      )
    }
  }
  return { name, reasons, source }
}

export function inspectRust(text: string) {
  const functions: Candidate[] = []
  const lines = [0]
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') lines.push(i + 1)
  let row = 0
  let errors = 0
  let firstErrorLine = 0
  parser.parse(text).iterate({
    enter(ref) {
      if (ref.name !== 'FunctionItem' && !ref.type.isError) return
      while (row + 1 < lines.length && lines[row + 1]! <= ref.from) row++
      if (ref.type.isError) {
        errors++
        firstErrorLine ||= row + 1
      } else {
        functions.push({
          ...inspectFunction(ref.node, text),
          line: row + 1,
          column: ref.from - lines[row]! + 1,
        })
      }
    },
  })
  return { functions, errors, firstErrorLine }
}
