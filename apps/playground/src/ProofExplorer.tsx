import { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  ChevronRight,
  FlaskConical,
  LoaderCircle,
  Play,
} from 'lucide-react'
import { CopyButton, highlight } from './Editor'
import { repo, errorText, readProof } from './session'
import {
  cases,
  names,
  broken,
  records,
  traceKey,
  type CaseName,
  type Data,
  type Row,
} from './evidence'
import './proofs.css'

const report = repo + '/tree/main/proof'
const command = 'python3 proof/run.py'
const sourceRoot =
  'https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/'
const masks = sourceRoot + 'bevy_ecs/src/identifier/masks.rs'
const origins = {
  divmod100:
    'https://github.com/dtolnay/itoa/blob/9339ca99a43c550b5ee36e2afe524d1c90413461/src/lib.rs#L231-L237',
  knots_len: sourceRoot + 'bevy_math/src/cubic_splines/mod.rs#L747-L749',
  get_low: masks + '#L16-L19',
  get_high: masks + '#L23-L26',
}
const text = (tr: boolean) => (en: string, tu: string) => (tr ? tu : en)

type Navigation = { tr: boolean; visit: React.MouseEventHandler<HTMLAnchorElement> }

export function ProofLink({ tr, visit }: Navigation) {
  return (
    <a className="proofLink" href={'/proof' + location.search} onClick={visit}>
      <FlaskConical size={16} />
      {tr ? 'itoa ve Bevy’yi deneyin' : 'Try itoa and Bevy'}
      <span>
        {tr
          ? '10.000 itoa girdisinde Rust ve Rattle sonuçlarını karşılaştırın'
          : 'Compare Rust and Rattle across 10,000 itoa inputs'}
      </span>
      <ArrowRight size={16} />
    </a>
  )
}

function Compare({ tr, name, rows }: { tr: boolean; name: CaseName; rows: Row[] }) {
  const t = text(tr)
  const div = name === 'divmod100',
    knots = name === 'knots_len'
  const [raw, setRaw] = useState(div ? '4267' : knots ? '8' : '42')
  const i = Number(raw)
  const row = /^\d+$/.test(raw) ? rows[i] : undefined
  const last = rows.length - 1
  const count = rows.length.toLocaleString(tr ? 'tr-TR' : 'en-US')
  const label = div ? t('Input', 'Girdi') : t('Sample', 'Örnek')
  const result = (parts: string[]) =>
    div ? parts.join(t(' remainder ', ' kalan ')) : parts[name === 'get_high' ? 1 : 0]
  const hex = row && !div && !knots ? BigInt(row.input).toString(16).padStart(16, '0') : null
  const presets = div ? [0, 99, 100, 9999] : knots ? [0, 4, 4096, last] : [0, 1, 1024, last]
  return (
    <div className="inspector compare">
      <div className="sectionTitle">
        <h2>{t('Compare outputs', 'Çıktıları karşılaştır')}</h2>
        <span className="match">
          <Check size={14} />
          {count} / {count}
        </span>
      </div>
      <div className="pick">
        <label htmlFor="caseValue">{label}</label>
        <input
          id="caseValue"
          type="number"
          inputMode="numeric"
          min="0"
          max={last}
          value={raw}
          aria-invalid={!row}
          onChange={(e) => setRaw(e.target.value)}
        />
        <button
          className="icon"
          aria-label={t('Previous', 'Önceki')}
          disabled={!row || i <= 0}
          onClick={() => setRaw(String(i - 1))}
        >
          <ChevronLeft size={17} />
        </button>
        <button
          className="icon"
          aria-label={t('Next', 'Sonraki')}
          disabled={!row || i >= last}
          onClick={() => setRaw(String(i + 1))}
        >
          <ChevronRight size={17} />
        </button>
      </div>
      <input
        type="range"
        aria-label={label}
        min="0"
        max={last}
        value={row ? i : 0}
        onChange={(e) => setRaw(e.target.value)}
      />
      <div className="presets">
        {presets.map((n) => (
          <button key={n} aria-pressed={String(n) === raw} onClick={() => setRaw(String(n))}>
            {!div && n === last ? t('Largest', 'En büyük') : n}
          </button>
        ))}
      </div>
      {row ? (
        <div aria-live="polite">
          <div className="equation">
            {div ? (
              row.input + ' ÷ 100'
            ) : knots ? (
              row.input + ' + 4'
            ) : (
              <>
                <span>{row.input}</span>
                <code>
                  0x<em className={name === 'get_high' ? 'chosen' : ''}>{hex?.slice(0, 8)}</em>
                  <em className={name === 'get_low' ? 'chosen' : ''}>{hex?.slice(8)}</em>
                </code>
              </>
            )}
          </div>
          <div className="answer">
            <span>Rust</span>
            <strong>{result(row.rust)}</strong>
          </div>
          <div className="answer">
            <span>Rattle</span>
            <strong>{result(row.rattle)}</strong>
          </div>
        </div>
      ) : (
        <p role="alert">
          {t('Enter an integer from 0 to ', '0 ile ')}
          {last}
          {tr ? ' arasında bir tam sayı girin.' : ''}
        </p>
      )}
      <p>
        {div
          ? t(
              'Recorded outputs from both compiled programs for every valid input.',
              'İki derlenmiş programın geçerli tüm girdiler için kaydedilmiş çıktıları.',
            )
          : t(
              'Move through recorded test cases. AnTT checks the entire contract domain.',
              'Kaydırıcı kayıtlı örnekleri gösterir. AnTT kontratın tüm geçerli girdilerini denetler.',
            )}
      </p>
    </div>
  )
}

function LiveCheck({ name, tr }: { name: CaseName; tr: boolean }) {
  const t = text(tr)
  const [rust, showRust] = useState(false)
  const [mutant, breakIt] = useState(false)
  const [state, setState] = useState<'ready' | 'running' | 'pass' | 'rejected' | 'error'>('ready')
  const [log, setLog] = useState('')
  const [stage, setStage] = useState(0)
  const active = useRef<AbortController | undefined>(undefined)
  useEffect(() => () => active.current?.abort(), [])
  const code = mutant ? broken : cases[name].rattle
  const shown = rust ? cases[name].rust : code
  const busy = state === 'running'
  async function run() {
    const controller = new AbortController()
    active.current = controller
    const timeout = setTimeout(() => controller.abort(), 45000)
    setState('running')
    setStage(0)
    setLog('')
    showRust(false)
    try {
      const res = await fetch('/api/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', accept: 'application/x-ndjson' },
        body: JSON.stringify({ code }),
        signal: controller.signal,
      })
      if (!res.ok || !res.body) {
        setLog(errorText(res.status, false, tr))
        setState('error')
        return
      }
      const result = await readProof(res.body, (s, msg) => {
        setStage(s)
        setLog(msg)
      })
      setLog(result.output)
      if (result.ok && !mutant) setState('pass')
      else if (
        mutant &&
        result.kind === 'rejected' &&
        result.output.includes('goal returns') &&
        result.output.includes('divmod100')
      )
        setState('rejected')
      else setState('error')
    } catch {
      setState('error')
    } finally {
      clearTimeout(timeout)
    }
  }
  return (
    <section className="liveCheck">
      <div className="codePanel">
        <div className="sourceBar">
          {[false, true].map((r) => (
            <button key={String(r)} aria-pressed={rust === r} onClick={() => showRust(r)}>
              {r ? 'Rust' : 'Rattle'}
            </button>
          ))}
          <div className="actions">
            <CopyButton text={shown} tr={tr} />
          </div>
        </div>
        <pre tabIndex={0}>{highlight(shown)}</pre>
        <div className="statusline">
          <span>{mutant && !rust ? t('Changed multiplier', 'Değiştirilen çarpan') : name}</span>
          <a href={origins[name]} target="_blank" rel="noreferrer">
            {t('Original Rust', 'Rust kaynağı')} ↗
          </a>
        </div>
      </div>
      {name === 'divmod100' && (
        <label className="fault">
          <input
            type="checkbox"
            checked={mutant}
            disabled={busy}
            onChange={(e) => {
              breakIt(e.target.checked)
              showRust(false)
              setLog('')
              setState('ready')
            }}
          />
          {t('Test a wrong multiplier in Rattle', 'Rattle’da hatalı çarpanı dene')}{' '}
          <code>5243 → 5242</code>
        </label>
      )}
      <button className="primary" onClick={run} disabled={busy}>
        {busy ? (
          <LoaderCircle size={15} className="animate-spin" />
        ) : (
          <Play size={14} fill="currentColor" />
        )}
        {busy
          ? [
              t('Connecting…', 'Bağlanıyor…'),
              t('Checking contract…', 'Kontrat denetleniyor…'),
              t('Proving…', 'İspatlanıyor…'),
              t('Checking types…', 'Tipler denetleniyor…'),
            ][stage]
          : mutant
            ? t('Check the faulty version', 'Hatalı sürümü kontrol et')
            : t('Run AnTT proof', 'AnTT ile doğrula')}
      </button>
      <div role="status" className={'verdict ' + state}>
        {state === 'pass'
          ? t(
              'AnTT proved the contract for every permitted input.',
              'AnTT, kontratı tüm geçerli girdiler için doğruladı.',
            )
          : state === 'rejected'
            ? t(
                'AnTT rejected the change. At 100 the altered code gives 0 remainder 100 instead of 1 remainder 0.',
                'AnTT değişikliği reddetti. 100 girdisinde doğru sonuç 1 kalan 0. Hatalı kod 0 kalan 100 veriyor.',
              )
            : state === 'error'
              ? t(
                  'No confirmed result. Inspect the output or try again.',
                  'Sonuç doğrulanamadı. Çıktıyı inceleyin veya yeniden deneyin.',
                )
              : state === 'ready' && mutant
                ? t(
                    'Only the proof uses this change. The recorded outputs stay original.',
                    'Değişiklik yalnızca ispatta denenir. Kayıtlı çıktılar özgün sürüme aittir.',
                  )
                : null}
      </div>
      {log && (
        <details>
          <summary>{t('Live AnTT output', 'Canlı AnTT çıktısı')}</summary>
          <pre>{log}</pre>
        </details>
      )}
    </section>
  )
}

export function ProofExplorer({ tr, name, visit }: Navigation & { name: CaseName }) {
  const t = text(tr)
  const [data, setData] = useState<Data>()
  const [error, setError] = useState(false)
  useEffect(() => {
    const controller = new AbortController()
    const load = async (lang: string) => {
      const r = await fetch('/results/' + lang + '.txt', { signal: controller.signal })
      if (!r.ok) throw Error()
      return r.arrayBuffer()
    }
    Promise.all([load('rust'), load('rattle')])
      .then(([a, b]) => records(a, b))
      .then(setData)
      .catch(() => {
        if (!controller.signal.aborted) setError(true)
      })
    return () => controller.abort()
  }, [])
  const div = name === 'divmod100'
  const desc = div
    ? t(
        'itoa divides by 100 using multiplication and a bit shift. Try any number from 0 to 9,999, then prove the shortcut works for all of them.',
        'itoa, 100’e bölmek için çarpma ve bit kaydırma kullanır. 0 ile 9.999 arasında bir sayı deneyin, sonra yöntemin tüm aralıkta çalıştığını ispatlayın.',
      )
    : name === 'knots_len'
      ? t(
          'Bevy adds four to the number of control points to find the knot count. Prove the result for every input where the sum fits in 64 bits.',
          'Bevy, düğüm sayısını bulmak için kontrol noktası sayısına dört ekler. Toplamın 64 bite sığdığı tüm girdiler için sonucu doğrulayın.',
        )
      : name === 'get_low'
        ? t(
            'Bevy extracts the lower 32 bits of a 64-bit identifier. The highlighted digits show the part it keeps.',
            'Bevy, 64 bitlik kimliğin alt 32 bitini alır. Vurgulanan basamaklar korunan kısmı gösterir.',
          )
        : t(
            'Bevy shifts a 64-bit identifier to extract its upper 32 bits. The highlighted digits show the part it keeps.',
            'Bevy, 64 bitlik kimliği kaydırarak üst 32 bitini alır. Vurgulanan basamaklar korunan kısmı gösterir.',
          )
  return (
    <section className="proofs">
      <nav className="caseNav">
        <a href={'/' + location.search} onClick={visit}>
          <ArrowLeft size={15} />
          Playground
        </a>
        <a href={report} target="_blank" rel="noreferrer">
          {t('Full report', 'Tam rapor')} <ArrowUpRight size={14} />
        </a>
      </nav>
      <section className="intro">
        <h1>{t('Do Rust and Rattle agree?', 'Rust ve Rattle aynı sonucu veriyor mu?')}</h1>
        <p>{desc}</p>
      </section>
      <nav className="caseTabs" aria-label={t('Functions', 'Fonksiyonlar')}>
        {names.map((n) => (
          <a key={n} href={'#proofs/' + n} aria-current={name === n ? 'page' : undefined}>
            <span>{n === 'divmod100' ? 'itoa' : 'Bevy'}</span>
            {n}
          </a>
        ))}
      </nav>
      <div className="desk study">
        {data ? (
          <Compare key={name} name={name} tr={tr} rows={data[traceKey(name)]} />
        ) : (
          <div role="status">
            {error
              ? t(
                  'Could not validate the stored outputs. Reload to retry.',
                  'Çıktılar doğrulanamadı. Sayfayı yenileyin.',
                )
              : t('Checking recorded outputs…', 'Kayıtlı çıktılar kontrol ediliyor…')}
          </div>
        )}
        <LiveCheck name={name} tr={tr} key={'proof-' + name} />
      </div>
      <section className="scope">
        <h2>{t('What the results cover', 'Sonuçların kapsamı')}</h2>
        <p>
          {t(
            'AnTT checked four Rattle functions translated from itoa and Bevy. Both compiled programs also matched an independent Python calculation on all 15,380 rows, including 256 extra test cases.',
            'AnTT, itoa ve Bevy’den çevrilen dört Rattle fonksiyonunu doğruladı. Derlenmiş iki program da 256 ek test dahil 15.380 satırın tamamında bağımsız Python hesabıyla eşleşti.',
          )}
        </p>
        <details>
          <summary>
            {t('See the evidence and run it locally', 'Kayıtları incele ve yerelde çalıştır')}
          </summary>
          <p>
            {t(
              'All 1,392 Bevy files parsed. We selected three functions from 18,456 declarations. The proofs apply to the specified Rattle contracts. The original crates and the linked executables have no whole-program proof.',
              'Bevy’nin 1.392 dosyası da ayrıştırıldı. 18.456 bildirimden üç fonksiyon seçtik. İspatlar belirtilen Rattle kontratlarını kapsıyor. Rust projelerinin ve çalıştırılabilir dosyaların tamamı ispatlanmadı.',
            )}
          </p>
          <div className="caseNav">
            <a href="/results/rust.txt" download>
              Rust ↓
            </a>
            <a href="/results/rattle.txt" download>
              Rattle ↓
            </a>
            <a href={repo + '/blob/main/docs/itoa-bevy.md'}>
              {t('Case study', 'Vaka çalışması (EN)')} ↗
            </a>
            <a href={repo + '/actions/workflows/check.yml'}>GitHub CI ↗</a>
          </div>
          <p>
            {t(
              'From the repository root on Linux x86-64 with AVX2, Python 3.10+ and Docker',
              'Linux x86-64, AVX2, Python 3.10+ ve Docker ile depo kökünde çalıştırın',
            )}
          </p>
          <div className="command">
            <code>{command}</code>
            <CopyButton text={command} tr={tr} />
          </div>
        </details>
      </section>
    </section>
  )
}
