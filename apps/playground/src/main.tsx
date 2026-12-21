import { InputRange } from './InputRange'
import { parseRust } from './arithmetic'
import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowUpRight,
  Moon,
  Sun,
  Check,
  CircleAlert,
  CodeXml,
  LoaderCircle,
  Play,
  SquareTerminal,
  X,
} from 'lucide-react'
import '@fontsource-variable/inter'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { samples } from './samples'
import { CopyButton, Editor } from './Editor'
import { Boundary } from './Boundary'
import { ProofExplorer, ProofLink } from './ProofExplorer'
import { selectedCase } from './evidence'
import { getLang, labels, readProof, publicDemo, repo, errorText, type Status } from './session'

const guide = 'https://github.com/anthropics/rattle/blob/main/rattle/docs/GUIDE.md'
const setup = 'docker pull ghcr.io/hasanyahsitr/rattle-box:latest'
const mac = /Mac|iPad|iPhone/.test(navigator.platform)
function initial(i: number) {
  return [i === 2 ? '' : samples[i]!.code, '', '', samples[2]!.code]
}
function App() {
  const [lang, setLang] = useState(getLang)
  const [study, setStudy] = useState(() => selectedCase(location.hash, location.pathname))
  useEffect(() => {
    const navigate = () => {
      setStudy(selectedCase(location.hash, location.pathname))
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', navigate)
    window.addEventListener('popstate', navigate)
    return () => {
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('popstate', navigate)
    }
  }, [])
  function visit(event: React.MouseEvent<HTMLAnchorElement>) {
    if (event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return
    event.preventDefault()
    history.pushState(null, '', event.currentTarget.href)
    setStudy(selectedCase(location.hash, location.pathname))
    window.scrollTo(0, 0)
  }
  const tr = lang === 'tr'
  const t = (en: string, tu: string) => (tr ? tu : en)
  const l = labels(tr)
  const [dark, toggleTheme] = useState(() => {
    try {
      return localStorage.getItem('hy-tema') === 'koyu'
    } catch {
      return false
    }
  })
  useEffect(() => {
    const theme = dark ? 'koyu' : 'acik'
    document.documentElement.dataset.tema = theme
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', dark ? '#0d0d0d' : '#fafafa')
    try {
      localStorage.setItem('hy-tema', theme)
    } catch {
      /* Optional preference. */
    }
  }, [dark])
  const [sample, choose] = useState(publicDemo ? 2 : 0)
  const [draft, setDraft] = useState(samples[2]!.code)
  const [tab, open] = useState(publicDemo ? 3 : 0)
  const [localDocs, setDocs] = useState(initial(publicDemo ? 2 : 0))
  const [line, focusLine] = useState<number>()
  const [log, print] = useState('')
  const [state, setState] = useState<Status>('idle')
  const [stage, step] = useState(0)
  const [retrying, setRetrying] = useState(false)
  const [duration, time] = useState<number>()
  const [converted, fromRust] = useState(false)
  const [custom, customize] = useState(false)
  const help = useRef<HTMLDialogElement>(null)
  const output = useRef<HTMLPreElement>(null)
  const submit = useRef<HTMLButtonElement>(null)
  const busy = state === 'running'
  const interactive = publicDemo && sample === 2
  const parsed = interactive ? parseRust(draft, tr) : undefined
  const docs = interactive ? [parsed?.code ?? '', '', '', draft] : localDocs
  const rust = tab === 3 && !publicDemo
  const cannotRun = busy || !(rust ? docs[3] : docs[0])?.trim()
  const example = rust || converted ? 2 : sample
  const current = l.samples[example]!
  const edited = interactive
    ? draft !== samples[2]!.code
    : rust
      ? docs[3] !== samples[2]!.code
      : custom
  const message = rust
    ? t('Ready to convert input.rs', 'input.rs dönüşüme hazır')
    : parsed?.error
      ? t('Waiting for a supported function', 'Uygun bir fonksiyon bekleniyor')
      : t('Ready to verify src/lib.rt', 'src/lib.rt doğrulamaya hazır')
  useEffect(() => {
    document.documentElement.lang = lang
    document.title = (study ? study + ' · itoa & Bevy' : l.title) + ' · rattle-kit'
  }, [lang, l.title, study])
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !help.current?.open) {
        e.preventDefault()
        submit.current?.click()
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  useEffect(() => {
    if (output.current) output.current.scrollTop = output.current.scrollHeight
  }, [log])
  function clear() {
    setRetrying(false)
    focusLine(undefined)
    print('')
    step(0)
    time(undefined)
    setState('idle')
  }
  function reset(i: number) {
    choose(i)
    open(i === 2 ? 3 : 0)
    setDocs(initial(i))
    customize(false)
    fromRust(false)
    clear()
  }
  function change(code: string) {
    const next = docs.map((s, i) => (tab === i ? code : s))
    if (interactive) {
      setDraft(code)
      clear()
      return
    }
    setDocs(next)
    if (tab !== 3) customize(true)
    clear()
  }
  async function action() {
    if (cannotRun) return
    setRetrying(false)
    setState('running')
    step(0)
    time(undefined)
    print('')
    const start = performance.now()
    try {
      const res = await fetch(rust ? '/api/convert' : '/api/verify', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: rust ? 'application/json' : 'application/x-ndjson',
        },
        body: JSON.stringify(
          parsed?.arithmetic
            ? { arithmetic: parsed.arithmetic }
            : rust
              ? { code: docs[3] }
              : { code: docs[0], specs: docs[1], proofs: docs[2] },
        ),
        signal: AbortSignal.timeout(45000),
      })
      if (!res.ok) {
        setState('failure')
        print(errorText(res.status, rust, tr))
        return
      }
      if (rust) {
        const src = await res.json()
        setDocs([src.code, src.specs, src.proofs, docs[3]!])
        fromRust(true)
        customize(docs[3] !== samples[2]!.code)
        open(0)
        setState('converted')
        print(
          t(
            'Created src/lib.rt. Review the contract before verification.',
            'src/lib.rt oluşturuldu. Doğrulamadan önce kontratı inceleyin.',
          ),
        )
        return
      }
      const result = await readProof(res.body!, (progress, output, attempt) => {
        step(progress)
        setRetrying(attempt === 2)
        print(
          attempt === 2
            ? t(
                'First attempt timed out. Retrying once…',
                'İlk denemenin süresi doldu. Son kez deneniyor…',
              ) +
                '\n' +
                output
            : output,
        )
      })
      if (result.ok) step(4)
      setState(result.ok ? 'success' : result.kind === 'timeout' ? 'timeout' : 'failure')
      const outcome = result.ok
        ? t(
            'AnTT proved the Rattle contract for all inputs satisfying requires.',
            'AnTT, önkoşulu sağlayan tüm girdiler için Rattle kontratını doğruladı.',
          )
        : result.kind === 'timeout'
          ? result.attempts === 2
            ? t(
                'Both 10-second attempts timed out. No verdict. Please try again later.',
                'Her iki denemede de 10 saniyelik süre doldu. İspat sonuçlanmadı. Biraz sonra tekrar deneyin.',
              )
            : t(
                'The 10-second limit expired without a verdict.',
                '10 saniyelik süre doldu. İspat sonuçlanmadı.',
              )
          : result.kind === 'resource'
            ? t('Resource limit exceeded.', 'Kaynak sınırı aşıldı.')
            : t('Verification failed.', 'Doğrulama tamamlanamadı.')
      const note =
        result.attempts === 2 && result.kind !== 'timeout'
          ? t('Second attempt after timeout.', 'Zaman aşımından sonra ikinci deneme.')
          : ''
      print([note, result.output.trim(), outcome].filter(Boolean).join('\n'))
    } catch {
      setState('failure')
      print(t('Connection interrupted. Please retry.', 'Bağlantı kesildi. Tekrar deneyin.'))
    } finally {
      time((performance.now() - start) / 1000)
    }
  }
  const names = rust ? [t('Source', 'Kaynak'), t('Convert', 'Dönüşüm')] : l.stages
  const launchLabel = busy
    ? rust
      ? t('Converting…', 'Dönüştürülüyor…')
      : t('Verifying…', 'Doğrulanıyor…')
    : rust
      ? l.convert
      : interactive
        ? t('Verify contract with AnTT', 'Kontratı AnTT ile doğrula')
        : l.action
  const subject = rust
    ? t('Rust conversion', 'Rust dönüşümü')
    : state === 'success'
      ? t('Verified contract', 'Doğrulanan kontrat')
      : t('What AnTT checks', 'AnTT neyi doğrular?')
  const themeLabel = dark
    ? t('Use light theme', 'Açık temaya geç')
    : t('Use dark theme', 'Koyu temaya geç')
  const next = tr ? 'en' : 'tr'
  const home = 'https://hasanyahsi.com/' + (tr ? 'tr/' : '')
  return (
    <>
      <header>
        <div className="wrap bar">
          <div className="brand">
            <a href={home}>Hasan Yahşi</a>
            <span>/</span>
            <strong>rattle-kit</strong>
          </div>
          <div className="links">
            <a href={guide} target="_blank" rel="noreferrer">
              {t('Guide', 'Rehber')} <ArrowUpRight size={13} />
            </a>
            <a href={repo} target="_blank" rel="noreferrer">
              GitHub <ArrowUpRight size={13} />
            </a>
            <button
              type="button"
              className="lang"
              disabled={busy}
              title={tr ? 'English' : 'Türkçe'}
              aria-label={tr ? 'English' : 'Türkçe'}
              onClick={() => {
                setLang(next)
                if (state !== 'idle') clear()
                try {
                  localStorage.setItem('rk-language', next)
                } catch {
                  /* Optional preference. */
                }
                const url = new URL(location.href)
                url.searchParams.set('lang', next)
                history.replaceState(null, '', url)
              }}
            >
              {next.toUpperCase()}
            </button>
            <button
              type="button"
              aria-label={themeLabel}
              title={themeLabel}
              onClick={() => toggleTheme(!dark)}
            >
              {dark ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {study ? <ProofExplorer tr={tr} name={study} visit={visit} /> : <>
        <section className="intro">
          <h1>
            {interactive
              ? t(
                  'Find the overflow limit in your Rust code',
                  'Rust kodunuzdaki taşma sınırını bulun',
                )
              : edited
                ? t('Check a Rattle contract', 'Rattle kontratını doğrulayın')
                : current.question}
          </h1>
          {interactive ? (
            <p>
              {t('Paste a Rust function using', 'Tek işlemli')} <code>u8</code>, <code>u16</code>{' '}
              {t('or', 'veya')} <code>u32</code>
              {t(
                ' with one +, − or *. Explore the safe input range, then verify the Rattle contract with AnTT.',
                ' fonksiyonunuzu yapıştırın (+, −, *). Güvenli aralığı inceleyin ve Rattle kontratını AnTT ile doğrulayın.',
              )}
            </p>
          ) : (
            <p>
              {edited
                ? t(
                    'Review the generated code and its assumptions before verification.',
                    'Doğrulamadan önce kodu ve önkoşulları gözden geçirin.',
                  )
                : current.hint}
            </p>
          )}
        </section>
        {publicDemo && <ProofLink tr={tr} visit={visit} />}
        <div className="examples" role="group" aria-label={t('Examples', 'Örnekler')}>
          {(publicDemo ? [2, 0, 1] : [0, 1, 2]).map((i) => (
            <button
              key={i}
              disabled={busy}
              aria-pressed={sample === i}
              onClick={() => {
                if (i !== sample) reset(i)
              }}
            >
              {publicDemo && i === 2 ? t('Your Rust code', 'Rust kodunuz') : l.samples[i]!.name}
            </button>
          ))}
          <button className="inline" onClick={() => help.current?.showModal()}>
            {t('Run locally', 'Yerelde çalıştır')} <ArrowUpRight size={14} />
          </button>
        </div>
        <div className={'desk' + (interactive ? ' interactive' : '')}>
          <Editor
            tr={tr}
            docs={docs}
            line={tab === 0 ? line : undefined}
            tab={tab}
            open={(i) => {
              if (i !== tab) {
                focusLine(undefined)
                if (!interactive && (i === 3 || tab === 3)) clear()
                open(i)
              }
            }}
            sample={sample}
            busy={busy}
            reset={() => {
              if (interactive) setDraft(samples[2]!.code)
              reset(sample)
            }}
            change={change}
          />
          {interactive && (
            <div className="inspector">
              {parsed?.scale ? (
                <InputRange key={draft} scale={parsed.scale} tr={tr} />
              ) : (
                <div className="advice" role="status">
                  <strong>{t('Check your input', 'Girdiyi kontrol edin')}</strong>
                  <p>{parsed?.error}</p>
                  <button
                    className="inline"
                    onClick={() => {
                      open(3)
                      setDraft(samples[2]!.code)
                      clear()
                    }}
                  >
                    {t('Restore example', 'Örneği geri yükle')} ↗
                  </button>
                </div>
              )}
            </div>
          )}
          <aside>
            <section className="panel verify">
              <div className="sectionTitle">
                <h2>{subject}</h2>
                <span className={`badge ${state}`} role="status">
                  <i />
                  {parsed?.error
                    ? t('Waiting for input', 'Girdi bekleniyor')
                    : busy && retrying
                      ? t('Attempt 2/2', 'Deneme 2/2')
                      : l.status[state]}
                </span>
              </div>
              {!interactive && !edited && <Boundary key={example} example={example} tr={tr} />}
              {parsed?.error ? (
                <p className="advice">
                  {t(
                    'Use one or two parameters of the same type (u8, u16 or u32).',
                    'Aynı tipte bir veya iki parametre kullanın (u8, u16 veya u32).',
                  )}
                </p>
              ) : rust ? (
                <div className="advice">
                  <strong>{t('Generate a Rattle contract', 'Rattle kontratı üretin')}</strong>
                  <p>
                    {t(
                      'Use unsigned integers and one operation (+, −, *). Conversion replaces the Rattle and AnTT tabs.',
                      'İşaretsiz tamsayılar ve tek işlem (+, −, *) kullanın. Dönüşüm Rattle ve AnTT sekmelerinin üzerine yazar.',
                    )}
                  </p>
                </div>
              ) : sample === 2 && !docs[0] ? (
                <div className="advice">
                  <button className="inline" onClick={() => open(3)}>
                    {t(
                      'Open input.rs to convert the Rust example',
                      'Rust örneğini dönüştürmek için input.rs dosyasını açın',
                    )}{' '}
                    →
                  </button>
                </div>
              ) : custom ? (
                <div className="advice">
                  {t(
                    'Review the assumptions and guarantees in your edited contract before running the proof.',
                    'İspatı çalıştırmadan önce düzenlediğiniz kontratın koşullarını ve garantilerini kontrol edin.',
                  )}
                </div>
              ) : (
                <div className="contract">
                  {['requires', 'ensures'].map((keyword, i) => {
                    const row =
                      docs[0]!.split('\n').findIndex((s) => s.trim().startsWith(keyword)) + 1
                    return (
                      <button
                        key={keyword}
                        disabled={busy || !row}
                        aria-pressed={line === row}
                        title={t('Show source line', 'Kaynak satırını göster')}
                        onClick={() => {
                          open(0)
                          focusLine(line === row ? undefined : row)
                        }}
                      >
                        <code className={i === 0 ? 'require' : 'ensure'}>
                          {interactive
                            ? i === 0
                              ? t('Safe inputs', 'Güvenli girdiler')
                              : t('Guaranteed result', 'Garanti edilen sonuç')
                            : keyword}
                        </code>
                        <span>L{row} ↗</span>
                        <p>
                          {i === 0 ? (parsed?.pre ?? current.pre) : (parsed?.post ?? current.post)}
                        </p>
                      </button>
                    )
                  })}
                </div>
              )}
              {tab === 0 && parsed?.mapping && (
                <p className="mapping">
                  {t('Rattle parameters', 'Rattle parametreleri')} · {parsed.mapping}
                </p>
              )}
              <div className="run">
                <button className="primary" disabled={cannotRun} ref={submit} onClick={action}>
                  {busy ? (
                    <LoaderCircle className="animate-spin" size={18} />
                  ) : rust ? (
                    <CodeXml size={20} />
                  ) : (
                    <Play size={16} fill="currentColor" />
                  )}
                  {launchLabel}
                  <kbd>{mac ? '⌘' : 'Ctrl'} ↵</kbd>
                </button>
                <ol className="pipeline" aria-label={t('Progress', 'İlerleme')}>
                  {names.map((label, i) => {
                    const done = !rust && i < stage,
                      active = busy && i === stage,
                      failed = state === 'failure' && i === stage
                    return (
                      <li
                        key={label}
                        className={done ? 'ok' : failed ? 'bad' : active ? 'active' : ''}
                        aria-current={active ? 'step' : undefined}
                      >
                        <span>
                          {done ? (
                            <Check size={13} strokeWidth={3} />
                          ) : failed ? (
                            <X size={13} />
                          ) : active ? (
                            <LoaderCircle size={13} className="animate-spin" />
                          ) : (
                            i + 1
                          )}
                        </span>
                        {label}
                      </li>
                    )
                  })}
                </ol>
              </div>
            </section>
            {(busy || log) && (
              <section className="panel terminal">
                <div className="sectionTitle">
                  <h2>
                    <SquareTerminal size={17} />
                    {t('Output', 'Çıktı')}
                  </h2>
                  {duration !== undefined && (
                    <small>
                      {duration.toFixed(2)} {t('s', 'sn')}
                    </small>
                  )}
                  {log && (
                    <CopyButton text={log} label={t('Copy output', 'Çıktıyı kopyala')} tr={tr} />
                  )}
                </div>
                <pre role="log" aria-live="polite" ref={output} className={`log ${state}`}>
                  {log || (
                    <>
                      <span className="prompt">❯ </span>
                      {busy ? t('Waiting for a response…', 'Yanıt bekleniyor…') : message}
                      <span className="cursor" />
                    </>
                  )}
                </pre>
              </section>
            )}
          </aside>
        </div>
        {interactive && (
          <div className="notes">
            <details>
              <summary>{t('What can I paste?', 'Hangi kodları yapıştırabilirim?')}</summary>
              <p>
                {t(
                  'Use one function with one or two parameters. All parameters and the return value must have the same type (u8, u16 or u32). Use every parameter and one operation. Decimal constants are supported.',
                  'Bir veya iki parametreli tek fonksiyon girin. Tüm parametreler ve sonuç aynı tipte olmalı (u8, u16 veya u32). Her parametreyi ve tek bir işlemi kullanın. Ondalık sabitler desteklenir.',
                )}
              </p>
            </details>
            <details>
              <summary>{t('What does the proof cover?', 'İspat neyi kapsıyor?')}</summary>
              <p>
                {t(
                  'The slider tries individual inputs. AnTT checks the generated Rattle function for all inputs that satisfy the precondition. This does not establish equivalence with Rust or check every caller.',
                  'Kaydırıcı tek tek girdileri dener. AnTT, üretilen Rattle fonksiyonunu önkoşulu sağlayan bütün girdiler için denetler. Rust ile eşdeğerlik ve fonksiyonu çağıran kod kapsam dışıdır.',
                )}
              </p>
            </details>
            <details>
              <summary>{t('What goes to the server?', 'Sunucuya hangi veriler gidiyor?')}</summary>
              <p>
                {t(
                  'The Rust editor parses your code in this browser. Verification sends the type, operation and operands, including constants. Function and variable names stay in your browser.',
                  'Rust kodu tarayıcıda çözümlenir. Doğrulama sırasında sunucuya işlem, tip ve sabitler dahil işlenenler gönderilir. Fonksiyon ve değişken adları tarayıcıda kalır.',
                )}
              </p>
            </details>
          </div>
        )}
        <div className="environment">
          <span>
            x86-64 Linux · 4 GiB ·{' '}
            {publicDemo ? t('10 s per attempt', 'Deneme başına 10 sn') : t('10 s', '10 sn')}
          </span>
          <button className="inline" onClick={() => help.current?.showModal()}>
            {t('Run locally', 'Yerelde çalıştır')} <ArrowUpRight size={14} />
          </button>
        </div>
        </>}
      </main>
      <footer>
        <div className="wrap">
          <p>
            <CircleAlert size={15} />
            {l.note}
          </p>
          <div className="footerLinks">
            <a href={home}>Hasan Yahşi ↗</a>
            <a href={guide} target="_blank" rel="noreferrer">
              {t('Language guide', 'Dil rehberi')} ↗
            </a>
            <a href={repo + '/issues'} target="_blank" rel="noreferrer">
              {t('Report an issue', 'Sorun bildir')} ↗
            </a>
            <a href={repo + '/blob/main/LICENSE'}>Apache 2.0</a>
          </div>
        </div>
      </footer>
      <dialog ref={help} aria-labelledby="instructions">
        <div className="sectionTitle">
          <h2 id="instructions">{t('Run locally', 'Yerelde çalıştır')}</h2>
          <button
            className="icon"
            aria-label={t('Close', 'Kapat')}
            onClick={() => help.current?.close()}
          >
            <X size={19} />
          </button>
        </div>
        <p>
          {t(
            'Use trusted code only. For proof checks you need Docker on Linux x86-64 with AVX2, Bash and GNU coreutils.',
            'Yalnızca güvendiğiniz kodları kullanın. İspat için AVX2 destekli x86-64 Linux, Docker, Bash ve GNU coreutils gerekir.',
          )}
        </p>
        {[setup, 'npx rust2rattle@0.2.0 analyze . --verify --lang ' + lang].map((s) => (
          <div className="command" key={s}>
            <code>{s}</code>
            <CopyButton text={s} tr={tr} />
          </div>
        ))}
        <p>
          {t(
            'Run the second command in a Rust project with Node.js 20.19+. Only eligible functions will be translated and checked.',
            'İkinci komutu Node.js 20.19+ ile bir Rust projesinde çalıştırın. Yalnızca uygun fonksiyonlar çevrilip doğrulanır.',
          )}
        </p>
        <a
          className="inline"
          href={repo + (tr ? '/blob/main/KURULUM_TR.md' : '#start-from-a-checkout')}
          target="_blank"
          rel="noreferrer"
        >
          {t('Set up the local playground', 'Yerel kurulum rehberi')} <ArrowUpRight size={15} />
        </a>
      </dialog>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
