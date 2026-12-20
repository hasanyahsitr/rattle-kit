export const publicDemo = import.meta.env?.VITE_PUBLIC_DEMO === '1'
export const repo = 'https://github.com/hasanyahsitr/rattle-kit'
export const files = ['src/lib.rt', 'specs/Lib.antt', 'proofs/Lib.antt', 'input.rs']
export const defaultProof = 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic'
export type Lang = 'en' | 'tr'
export type Status = 'idle' | 'running' | 'success' | 'failure' | 'converted' | 'timeout'
export function getLang(): Lang {
  const query = new URLSearchParams(location.search).get('lang')
  if (query === 'tr' || query === 'en') return query
  try {
    const preference = localStorage.getItem('rk-language')
    if (preference === 'tr' || preference === 'en') return preference
  } catch {
    /* Browser storage can be disabled. */
  }
  return navigator.language.toLowerCase().startsWith('tr') ? 'tr' : 'en'
}
export function labels(tr: boolean) {
  const t = (en: string, tu: string) => (tr ? tu : en)
  return {
    title: t('Proof Playground', 'İspat Laboratuvarı'),
    samples: [
      {
        name: t('Vector bounds', 'Vektör sınırları'),
        question: t('Can this read go out of bounds?', 'İndeks sınırları aşabilir mi?'),
        hint: t(
          'Try an index, then prove the read is safe for every valid input.',
          'Bir indeks seçin. Sonra tüm geçerli girdiler için erişimin güvenli olduğunu kanıtlayın.',
        ),
        pre: t(
          'The index is within the vector bounds.',
          'İndeks, vektörün sınırları içinde olmalı.',
        ),
        post: t(
          'The function returns the element at that index.',
          'Fonksiyon o indeksteki elemanı döndürür.',
        ),
      },
      {
        name: t('Safe addition', 'Güvenli toplama'),
        question: t('When does addition overflow?', 'Toplama ne zaman taşar?'),
        hint: t(
          'Change the second operand to find the limit of a u32.',
          'İkinci sayıyı değiştirerek u32 sınırını bulun.',
        ),
        pre: t(
          'The sum must fit in a 32-bit unsigned integer.',
          'Toplam, 32 bitlik işaretsiz tamsayı aralığında olmalı.',
        ),
        post: t(
          'The result equals the mathematical sum.',
          'Sonuç iki sayının matematiksel toplamına eşittir.',
        ),
      },
      {
        name: 'Rust → Rattle',
        question: t('How far can you double a u16?', 'Hangi u16 değerleri ikiyle çarpılabilir?'),
        hint: t(
          'Try a value, then convert the Rust example to see its contract.',
          'Bir değer seçin. Kontratı görmek için Rust örneğini dönüştürün.',
        ),
        pre: t(
          'Twice the input must fit in an unsigned 16-bit integer.',
          'Girdinin iki katı 16 bitlik işaretsiz tamsayı aralığında olmalı.',
        ),
        post: t('The result is exactly twice the input.', 'Sonuç girdinin tam iki katıdır.'),
      },
    ],
    status: {
      idle: t('Ready', 'Hazır'),
      running: t('Running', 'Çalışıyor'),
      timeout: t('Timed out', 'Süre doldu'),
      success: t('Verified', 'Doğrulandı'),
      failure: t('Failed', 'Hata'),
      converted: t('Converted', 'Dönüştürüldü'),
    },
    stages: tr
      ? ['Kaynak', 'Kontrat', 'İspat', 'Türler']
      : ['Source', 'Contracts', 'Proof', 'Types'],
    action: t('Verify Proof (AnTT)', 'İspatı doğrula (AnTT)'),
    convert: t('Convert from Rust', 'Rust’tan dönüştür'),
    note: t(
      'Research preview. Rattle has not been security audited. Only use trusted code.',
      'Araştırma önizlemesi. Rattle güvenlik denetiminden geçmedi. Yalnızca güvendiğiniz kodu kullanın.',
    ),
  }
}

export function errorText(status: number, convert: boolean, tr: boolean) {
  const t = (en: string, tu: string) => (tr ? tu : en)
  if (status === 413)
    return t('The request exceeds 32 KiB.', 'İstek boyutu 32 KiB sınırını aşıyor.')
  if (status === 429)
    return t(
      'Request limit reached. Please try again shortly.',
      'İstek sınırına ulaşıldı. Biraz sonra tekrar deneyin.',
    )
  if (status === 400)
    return convert
      ? t(
          'Use a simple unsigned integer function with at most one operation (+, −, *).',
          'En fazla bir işlem (+, −, *) içeren basit bir işaretsiz tamsayı fonksiyonu girin.',
        )
      : t('Check the Rattle source and try again.', 'Rattle kaynağını kontrol edip tekrar deneyin.')
  if (status === 403)
    return t(
      'Use the Rust input or a bundled example for public verification.',
      'Canlı demoda Rust girişini veya hazır örnekleri kullanın.',
    )
  return (
    t('The service could not process this request.', 'Servis bu isteği işleyemedi.') +
    ' (HTTP ' +
    status +
    ')'
  )
}

type StreamEvent = {
  step?: string
  output?: string
  result?: { ok: boolean; kind: string; output: string; attempts?: number }
}
export async function readProof(
  body: ReadableStream<Uint8Array>,
  progress: (stage: number, text: string, attempt: number) => void,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = '',
    output = '',
    stage = 0,
    attempt = 1
  try {
    while (true) {
      const { value, done } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = done ? '' : lines.pop()!
      for (const line of lines) {
        if (!line.trim()) continue
        const event: StreamEvent = JSON.parse(line)
        if (event.step === 'retry') {
          attempt = 2
          stage = 1
          output = ''
        }
        if (event.step === 'validated') stage = 1
        output += event.output ?? ''
        if (output.includes('[kit] theorem')) stage = 2
        if (output.includes('[kit] typing')) stage = 3
        progress(stage, output, attempt)
        if (event.result) return event.result
      }
      if (done) throw Error('Incomplete stream')
    }
  } finally {
    reader.releaseLock()
  }
}
export function explore(example: number, choice: number) {
  const values = [3, 5, 8, 13, 21]
  if (example === 0)
    return {
      input: 'values[' + choice + ']',
      valid: choice < values.length,
      result: values[choice],
      options: [0, 1, 2, 3, 4, 5],
      values,
    }
  const double = example === 2
  const options = double ? [12, 32767, 32768] : [2, 5, 6]
  const x = options[choice]!
  const result = double ? x + x : 4294967290 + x
  return {
    input: double ? x + ' + ' + x : '4294967290 + ' + x,
    valid: result < 2 ** (double ? 16 : 32),
    result,
    options,
    values: undefined,
  }
}
