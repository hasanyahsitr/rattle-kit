import { useState } from 'react'
import { Check, X, Minus, Plus } from 'lucide-react'
import type { parseRust } from './arithmetic'

type Scale = NonNullable<ReturnType<typeof parseRust>['scale']>
export function InputRange({ scale, tr }: { scale: Scale; tr: boolean }) {
  const { minSafe, maxSafe, max, variable, fixed, cases, width, at } = scale
  const [value, choose] = useState(cases[0]!.input)
  const result = at(value)
  const valid = tr ? 'Güvenli' : 'In range'
  const invalid = tr ? 'Taşma' : 'Overflow'
  const start = (minSafe / (max + 1)) * 100
  const end = ((maxSafe + 1) / (max + 1)) * 100
  return (
    <section className="rangePanel">
      <div className="sectionTitle">
        <h2>{tr ? 'Girdi aralığı' : 'Input range'}</h2>
        <code>
          {fixed && fixed + ' · '}u{width}
        </code>
      </div>
      <div className="numberControl">
        <label htmlFor="operand" title={variable}>
          {variable}
        </label>
        <span>=</span>
        <input
          id="operand"
          type="number"
          min={0}
          max={max}
          value={value}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => choose(Math.min(max, Math.max(0, Math.floor(Number(e.target.value)))))}
        />
        <button
          type="button"
          aria-label={tr ? 'Bir azalt' : 'Decrease by one'}
          disabled={value === 0}
          onClick={() => choose(value - 1)}
        >
          <Minus size={15} />
        </button>
        <button
          type="button"
          aria-label={tr ? 'Bir artır' : 'Increase by one'}
          disabled={value === max}
          onClick={() => choose(value + 1)}
        >
          <Plus size={15} />
        </button>
      </div>
      <div className="ruler">
        <div
          aria-hidden="true"
          className="stripes"
          style={{
            backgroundImage:
              'linear-gradient(to right, var(--unsafe) ' +
              start +
              '%,var(--safe) ' +
              start +
              '% ' +
              end +
              '%,var(--unsafe) ' +
              end +
              '%)',
          }}
        />
        <input
          type="range"
          min="0"
          max={max}
          value={value}
          aria-label={(tr ? 'Girdiyi değiştir · ' : 'Change input · ') + variable}
          onChange={(e) => choose(Number(e.target.value))}
        />
      </div>
      <div className="axis">
        <span>0</span>
        <span>{max}</span>
      </div>
      <output className={result.valid ? 'ok' : 'bad'} aria-live="polite">
        {result.valid ? <Check size={15} /> : <X size={15} />}
        <strong>{result.valid ? valid : invalid}</strong>
        <span>
          {result.valid
            ? result.value
            : result.value + (BigInt(result.value) < 0n ? ' < 0' : ' > ' + max)}
        </span>
      </output>
      <div className="caseList">
        {cases.map((item) => (
          <button
            key={item.input}
            aria-pressed={value === item.input}
            onClick={() => choose(item.input)}
          >
            <code title={item.call}>{item.call}</code>
            <span>→</span>
            <strong className={item.valid ? 'ok' : 'bad'}>
              {item.valid ? item.value : invalid}
            </strong>
          </button>
        ))}
      </div>
    </section>
  )
}
