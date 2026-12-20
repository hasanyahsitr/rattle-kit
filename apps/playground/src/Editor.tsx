import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Clipboard,
  Copy,
  FileCode2,
  LockKeyhole,
  Maximize2,
  Minimize2,
  RotateCcw,
  X,
} from 'lucide-react'
import { defaultProof, files, publicDemo } from './session'

function highlight(code: string) {
  return code
    .split(
      /(\/\/[^\n]*|-- [^\n]*|#\[.+?\]|\b(?:fn|pub|requires|ensures|let|if|else|use|from|return|usize|u\d+|Vec|result|length|\d+)\b|get_elem\?|[a-zA-Z_]\w*(?=\())/g,
    )
    .map((v, i) =>
      i % 2 === 0 ? (
        v
      ) : (
        <span
          key={i}
          className={
            /^(\/\/|--)/.test(v)
              ? 'comment'
              : v === 'requires'
                ? 'require'
                : v === 'ensures'
                  ? 'ensure'
                  : /^(\d|u\d|usize|Vec)/.test(v)
                    ? 'type'
                    : /^(fn|pub|let|return|if|else|from|use|#)/.test(v)
                      ? 'keyword'
                      : 'fn'
          }
        >
          {v}
        </span>
      ),
    )
}

export function CopyButton({ text, tr, label }: { text: string; tr: boolean; label?: string }) {
  const [state, set] = useState<'idle' | 'ok' | 'error'>('idle')
  useEffect(() => {
    if (state === 'idle') return
    const id = setTimeout(() => set('idle'), 1800)
    return () => clearTimeout(id)
  }, [state])
  const title =
    state === 'ok'
      ? tr
        ? 'Kopyalandı'
        : 'Copied'
      : state === 'error'
        ? tr
          ? 'Kopyalanamadı'
          : 'Copy failed'
        : (label ?? (tr ? 'Kopyala' : 'Copy'))
  const Icon = state === 'ok' ? Check : state === 'error' ? X : label ? Copy : Clipboard
  return (
    <button
      type="button"
      className={`icon copy ${state}`}
      title={title}
      aria-label={title}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          set('ok')
        } catch {
          set('error')
        }
      }}
    >
      <Icon size={16} />
      {state !== 'idle' && <span role="status">{title}</span>}
    </button>
  )
}

type EditorProps = {
  line?: number | undefined
  tr: boolean
  docs: string[]
  tab: number
  sample: number
  busy: boolean
  reset: () => void
  open: (i: number) => void
  change: (text: string) => void
}
export function Editor({ line, tr, docs, tab, sample, busy, reset, open, change }: EditorProps) {
  const t = (en: string, tu: string) => (tr ? tu : en)
  const [expanded, expand] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const layer = useRef<HTMLPreElement>(null)
  const numbers = useRef<HTMLDivElement>(null)
  const tabs = useRef<HTMLElement>(null)
  const interactive = publicDemo && sample === 2
  const split = interactive && tab === 3 && !expanded
  const locked = publicDemo && tab !== 3
  const raw = docs[tab]!
  const code = locked
    ? tab === 1
      ? t(
          '-- Contracts are defined inline in src/lib.rt.',
          '-- Kontratlar src/lib.rt içinde tanımlı.',
        )
      : tab === 2
        ? defaultProof
        : !raw
          ? t(
              '// Convert input.rs to generate Rattle code.',
              '// Rattle kodu üretmek için input.rs dosyasını dönüştürün.',
            )
          : tr
            ? raw
            : raw
                .replace(
                  '// İndeksin sınırlar içinde olduğunu kanıtla.',
                  '// Check the index before reading the vector.',
                )
                .replace(
                  '// Toplamın u32 aralığında kalması gerekir.',
                  '// The sum must fit in a u32.',
                )
    : raw
  const rows = code.split('\n')
  useEffect(() => {
    const nav = tabs.current
    const selected = nav?.querySelector('button[aria-pressed="true"]')
    if (nav && selected) {
      const parent = nav.getBoundingClientRect()
      const button = selected.getBoundingClientRect()
      if (button.right > parent.right) nav.scrollLeft += button.right - parent.right
      if (button.left < parent.left) nav.scrollLeft -= parent.left - button.left
    }
    if (editor.current) editor.current.scrollTop = editor.current.scrollLeft = 0
    if (numbers.current) numbers.current.scrollTop = 0
    if (layer.current) layer.current.scrollTop = layer.current.scrollLeft = 0
  }, [sample, tab])
  useEffect(() => {
    if (!line || !editor.current) return
    const el = editor.current
    const rect = el.getBoundingClientRect()
    if (rect.top < 0 || rect.bottom > window.innerHeight) el.scrollIntoView({ block: 'center' })
    el.scrollLeft = 0
    el.scrollTop = (line - 0.5) * parseFloat(getComputedStyle(el).lineHeight) - el.clientHeight / 2
  }, [line])
  useEffect(() => {
    if (!expanded) return
    function escape(e: KeyboardEvent) {
      if (e.key === 'Escape') expand(false)
    }
    window.addEventListener('keydown', escape)
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', escape)
      document.body.style.overflow = ''
    }
  }, [expanded])
  const sizeTitle = expanded
    ? t('Exit focus mode', 'Tam ekrandan çık')
    : t('Focus editor', 'Düzenleyiciyi büyüt')
  const resetTitle = t('Reset example', 'Örneği sıfırla')
  return (
    <section
      className={`panel codePanel ${expanded ? 'expanded' : ''}`}
      aria-label={t('Code editor', 'Kod düzenleyici')}
    >
      <div className={split ? 'tools inputTools' : 'tools'}>
        <nav ref={tabs} aria-label={t('Files', 'Dosyalar')}>
          {split ? (
            <div className="sourceTitle">
              <FileCode2 size={16} />
              input.rs <span>{t('Edit or paste Rust', 'Rust kodu yapıştırın')}</span>
            </div>
          ) : (
            (interactive ? [3, 0, 1, 2] : [0, 1, 2, 3]).map((i) =>
              i === 3 && publicDemo && sample !== 2 ? null : (
                <button
                  key={i}
                  disabled={busy}
                  aria-pressed={i === tab}
                  aria-label={files[i]}
                  title={files[i]}
                  onClick={() => open(i)}
                >
                  <FileCode2 size={15} className={`file file-${i}`} />
                  <span>{files[i]}</span>
                </button>
              ),
            )
          )}
        </nav>
        <div className="actions">
          {split && (
            <button
              className="clear"
              disabled={busy}
              onClick={() => {
                change('')
                editor.current?.focus()
              }}
            >
              {t('Clear', 'Temizle')}
            </button>
          )}
          <button
            className="icon"
            title={resetTitle}
            aria-label={resetTitle}
            disabled={busy}
            onClick={reset}
          >
            <RotateCcw size={16} />
          </button>
          <CopyButton key={tab} text={code} tr={tr} label={t('Copy code', 'Kodu kopyala')} />
          <button
            className="icon"
            aria-label={sizeTitle}
            title={sizeTitle}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          </button>
        </div>
      </div>
      <div className={split ? 'editor split' : 'editor'}>
        <div ref={numbers} className="numbers" aria-hidden>
          {rows.map((_, i) => (
            <div key={i} className={i + 1 === line ? 'target' : ''}>
              {i + 1}
            </div>
          ))}
        </div>
        <pre aria-hidden ref={layer}>
          {rows.map((row, i) => (
            <span key={i} className={i + 1 === line ? 'target' : ''}>
              {highlight(row)}
              {'\n'}
            </span>
          ))}
        </pre>
        <textarea
          aria-label={files[tab]}
          key={tab}
          ref={editor}
          maxLength={interactive ? 2049 : 32768}
          wrap="off"
          spellCheck={false}
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          readOnly={locked || busy}
          value={code}
          placeholder={
            tab === 0
              ? t('Enter Rattle code', 'Rattle kodunu yazın')
              : tab === 3
                ? t('Enter a Rust function', 'Rust fonksiyonu yazın')
                : t('Optional AnTT module', 'İsteğe bağlı AnTT modülü')
          }
          onScroll={(e) => {
            const el = e.currentTarget
            layer.current!.scrollTop = numbers.current!.scrollTop = el.scrollTop
            layer.current!.scrollLeft = el.scrollLeft
          }}
          onChange={(e) => change(e.target.value)}
        />
      </div>
      {split && (
        <>
          <div className="generated">
            <button onClick={() => open(0)} disabled={busy || !docs[0]}>
              src/lib.rt ↗
            </button>
            <span>{t('Generated Rattle', 'Üretilen Rattle')}</span>
            {docs[0] && (
              <CopyButton
                tr={tr}
                text={docs[0]}
                label={t('Copy Rattle', 'Rattle kodunu kopyala')}
              />
            )}
          </div>
          <pre className="preview">
            {docs[0]
              ? highlight(docs[0])
              : t(
                  '// The Rattle contract will appear here.',
                  '// Rattle kontratı burada görünecek.',
                )}
          </pre>
        </>
      )}
      {!split && (
        <div className="statusline">
          <span className="language">
            <i />
            {tab === 3 ? 'Rust' : tab === 0 ? 'Rattle' : 'AnTT'}
          </span>
          {locked && (
            <span>
              <LockKeyhole size={12} />
              {t('Read only', 'Salt okunur')}
            </span>
          )}
          <span className="end">
            {rows.length} {t(rows.length === 1 ? 'line' : 'lines', 'satır')}
          </span>
          <span>UTF-8</span>
        </div>
      )}
    </section>
  )
}
