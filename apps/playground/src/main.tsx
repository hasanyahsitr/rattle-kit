import { Fragment, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsLeftRight,
  Circle,
  CircleAlert,
  Copy,
  FileCode2,
  Layers3,
  LoaderCircle,
  Play,
  RotateCcw,
  ShieldCheck,
  SquareTerminal,
  XCircle,
} from 'lucide-react'
import './style.css'

const samples = [
  {
    title: 'Bounds-checked Vec',
    code: `ghost { from native.List use get_or };

// İndeksin sınırlar içinde olduğunu kanıtla.
#[total]
pub fn read_at(
    values: &Vec<u32>,
    index: usize,
) -> u32
    requires { index < length values.now }
    ensures { result ≡ get_or values.now index 0 }
{
    values[index]
}`,
  },
  {
    title: 'Safe Overflow-free Math',
    code: `// Toplamın u32 aralığında kalması gerekir.
#[total]
pub fn add(a: u32, b: u32) -> u32
    requires { a + b < 2 ^ 32 }
    ensures { result ≡ a + b }
{
    a + b
}`,
  },
  {
    title: 'Rust → Rattle karşılaştırması',
    code: `pub fn double(x: u16) -> u16 {
    x + x
}`,
  },
]
const files = ['src/lib.rt', 'specs/Lib.antt', 'proofs/Lib.antt', 'input.rs']
function initial(i: number) {
  return [i === 2 ? '' : samples[i]!.code, '', '', samples[2]!.code]
}
function highlight(code: string) {
  return code
    .split(
      /(\/\/[^\n]*|-- [^\n]*|#\[.+?\]|\b(?:fn|pub|requires|ensures|let|if|else|use|from|return|usize|u\d+|Vec|result|length|get_or|\d+)\b|[a-zA-Z_]\w*(?=\())/g,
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
              : /^(#|requires|ensures)/.test(v)
                ? 'accent'
                : /^(\d|u\d|usize|Vec)/.test(v)
                  ? 'type'
                  : /^(fn|pub|let|return|if|else|from|use)$/.test(v)
                    ? 'keyword'
                    : 'fn'
          }
        >
          {v}
        </span>
      ),
    )
}
function App() {
  const [sample, choose] = useState(0)
  const [docs, setDocs] = useState(initial(0))
  const [tab, open] = useState(0)
  const [log, print] = useState('')
  const [state, setState] = useState<'idle' | 'running' | 'success' | 'failure' | 'converted'>(
    'idle',
  )
  const [stage, step] = useState(0)
  const [copied, copy] = useState(false)
  const editor = useRef<HTMLTextAreaElement>(null)
  const layer = useRef<HTMLPreElement>(null)
  const lines = useRef<HTMLDivElement>(null)
  const output = useRef<HTMLPreElement>(null)
  const busy = state === 'running'
  const code = docs[tab]!
  function clear() {
    print('')
    setState('idle')
    step(0)
  }
  function reset(i: number) {
    choose(i)
    open(i === 2 ? 3 : 0)
    setDocs(initial(i))
    clear()
  }
  function show(text: string) {
    print(text)
    requestAnimationFrame(() => {
      if (output.current) output.current.scrollTop = output.current.scrollHeight
    })
  }
  async function action(convert = false) {
    if (busy) return
    if (convert && tab !== 3) {
      open(3)
      clear()
      return
    }
    if (!convert && tab === 3) {
      open(0)
      clear()
      return
    }
    setState('running')
    step(0)
    print('')
    try {
      const res = await fetch(convert ? '/api/convert' : '/api/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: convert ? 'application/json' : 'application/x-ndjson',
        },
        body: JSON.stringify(
          convert ? { code } : { code: docs[0], specs: docs[1], proofs: docs[2] },
        ),
      })
      if (!res.ok) throw Error((await res.json().catch(() => ({}))).error || 'HTTP ' + res.status)
      if (convert) {
        const src = await res.json()
        setDocs([src.code, src.specs, src.proofs, docs[3]!])
        open(0)
        show('Rust → src/lib.rt\nKontrat taslağı hazır. İspat henüz çalıştırılmadı.')
        setState('converted')
        return
      }
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
      let pending = '',
        text = ''
      while (true) {
        const chunk = await reader.read()
        if (chunk.done) break
        pending += chunk.value
        const units = pending.split('\n')
        pending = units.pop()!
        for (const line of units) {
          const event = JSON.parse(line)
          if (event.step) step(1)
          if (event.output) {
            text += event.output
            show(text)
            if (text.includes('[kit] theorem')) step(2)
            if (text.includes('[kit] typing')) step(3)
          }
          if (event.result) {
            const { ok, output, kind } = event.result
            if (ok) step(4)
            setState(ok ? 'success' : 'failure')
            show(
              [
                output,
                ok
                  ? 'İspat kontrolü geçti.'
                  : kind === 'timeout'
                    ? '10 saniyelik süre doldu.'
                    : kind === 'resource'
                      ? 'Kaynak sınırı aşıldı.'
                      : 'Doğrulama tamamlanamadı.',
              ].join('\n'),
            )
            return
          }
        }
      }
      throw Error('Çalıştırıcı bağlantısı kesildi.')
    } catch (e) {
      setState('failure')
      show((e as Error).message)
    }
  }
  return (
    <>
      <header>
        <div className="wrap flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Layers3 size={26} className="accent" />
            <strong className="text-lg tracking-tight">rattle-kit</strong>
            <span className="divider">/</span>
            <span className="muted">Playground</span>
          </div>
          <a
            href="https://github.com/anthropics/rattle/blob/main/rattle/docs/GUIDE.md"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2"
          >
            <BookOpen size={16} />
            Dil rehberi ↗
          </a>
        </div>
      </header>
      <main className="wrap">
        <div className="intro flex items-end justify-between gap-4 flex-wrap">
          <div>
            <h1>İspat laboratuvarı</h1>
            <p className="muted">Kontratları düzenleyin ve AnTT ile doğrulayın.</p>
          </div>
          <div className="target">
            <span>HEDEF</span> x86-64 linux <span>·</span> 4 GiB <span>·</span> 10 sn
          </div>
        </div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)]">
          <section className="panel flex flex-col min-w-0">
            <div className="tools flex items-center gap-2">
              <FileCode2 size={18} className="muted" />
              <label className="relative flex-1 min-w-0">
                <select
                  aria-label="Örnek seç"
                  value={sample}
                  disabled={busy}
                  onChange={(e) => reset(Number(e.target.value))}
                >
                  {samples.map((s, i) => (
                    <option key={i} value={i}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <ChevronDown className="arrow" size={16} />
              </label>
              <button
                aria-label="Örneği sıfırla"
                title="Sıfırla"
                disabled={busy}
                onClick={() => reset(sample)}
              >
                <RotateCcw size={16} />
              </button>
              <button
                aria-label="Kodu kopyala"
                title="Kopyala"
                onClick={async () => {
                  await navigator.clipboard.writeText(code)
                  copy(true)
                  setTimeout(() => copy(false), 1400)
                }}
              >
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>
            <nav className="flex overflow-auto">
              {files.map((f, i) => (
                <button
                  key={f}
                  disabled={busy}
                  className={tab === i ? 'selected' : ''}
                  onClick={() => open(i)}
                >
                  {f}
                </button>
              ))}
            </nav>
            <div className="editor">
              <div className="numbers" ref={lines}>
                {code.split('\n').map((_, i) => (
                  <div key={i}>{i + 1}</div>
                ))}
              </div>
              <pre aria-hidden ref={layer}>
                {highlight(code)}
                {'\n'}
              </pre>
              <textarea
                aria-label={files[tab]}
                key={tab}
                ref={editor}
                wrap="off"
                spellCheck={false}
                readOnly={busy}
                value={code}
                placeholder={
                  tab === 0
                    ? 'Rattle kodunu buraya yazın'
                    : tab === 3
                      ? 'Rust fonksiyonu'
                      : 'İsteğe bağlı AnTT modülü'
                }
                onScroll={(e) => {
                  const t = e.currentTarget
                  layer.current!.scrollTop = lines.current!.scrollTop = t.scrollTop
                  layer.current!.scrollLeft = t.scrollLeft
                }}
                onChange={(e) => {
                  setDocs(docs.map((d, i) => (i === tab ? e.target.value : d)))
                  clear()
                }}
              />
            </div>
            <footer className="flex justify-between">
              <span>{tab === 3 ? 'Rust' : tab === 0 ? 'Rattle' : 'AnTT'}</span>
              <span>{code.split('\n').length} satır · UTF-8</span>
            </footer>
          </section>
          <section className="panel right min-w-0">
            <div className="buttons grid gap-2">
              <button
                className="primary"
                disabled={busy || !docs[0] || tab === 3}
                onClick={() => action()}
              >
                <Play fill="currentColor" size={15} /> Verify Proof (AnTT)
              </button>
              <button
                className="secondary"
                title="Rust sekmesini açın ve dönüştürün"
                disabled={busy}
                onClick={() => action(true)}
              >
                <ChevronsLeftRight size={19} /> Convert from Rust
              </button>
              {tab === 3 && (
                <p className="hint">Dönüşüm, Rattle ve AnTT sekmelerinin içeriğini değiştirir.</p>
              )}
            </div>
            <div className="pipeline">
              <h2>
                <ShieldCheck size={17} /> Doğrulama adımları
              </h2>
              {['Kaynak kontrolü', 'Kontratlar', 'AnTT ispatı', 'Tip denetimi'].map((name, i) => {
                const done = i < stage,
                  error = state === 'failure' && i === stage,
                  active = busy && i === stage
                const Icon = done ? Check : error ? XCircle : active ? LoaderCircle : Circle
                return (
                  <Fragment key={i}>
                    <div
                      className={
                        'row ' + (done ? 'ok' : error ? 'bad' : active ? 'accent' : 'muted')
                      }
                    >
                      <Icon size={15} className={active ? 'animate-spin' : ''} />
                      {name}
                      <small>
                        {done ? 'Geçti' : error ? 'Durdu' : active ? 'Sürüyor' : 'Bekliyor'}
                      </small>
                    </div>
                  </Fragment>
                )
              })}
            </div>
            <h2 className="terminal">
              <SquareTerminal size={17} /> Çıktı{' '}
              <span
                className={
                  'badge ' + (state === 'success' ? 'ok' : state === 'failure' ? 'bad' : '')
                }
              >
                {
                  {
                    idle: 'Hazır',
                    running: 'Çalışıyor',
                    success: 'Geçti',
                    failure: 'Hata',
                    converted: 'Taslak',
                  }[state]
                }
              </span>
            </h2>
            <pre className="log" ref={output} aria-live="polite">
              {log || (
                <span className="muted">
                  <ChevronRight size={15} className="inline accent" />{' '}
                  {busy ? 'Yanıt bekleniyor…' : 'Derleyici çıktısı burada görünecek.'}
                </span>
              )}
            </pre>
          </section>
        </div>
        <p className="note">
          <CircleAlert size={15} />
          Araştırma önizlemesi. Yalnızca güvendiğiniz kodu kullanın. Rattle güvenlik denetiminden
          geçmedi.
        </p>
      </main>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
