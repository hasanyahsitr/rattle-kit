import { useState } from 'react'
import { explore } from './session'

export function Boundary({ example, tr }: { example: number; tr: boolean }) {
  const [choice, select] = useState(example === 0 ? 2 : 1)
  const { input, result, valid, options, values } = explore(example, choice)
  const outside = values ? (tr ? 'sınır dışında' : 'out of bounds') : tr ? 'taşma' : 'overflow'
  return (
    <div className="boundary" role="group" aria-label={tr ? 'Örnek girdiler' : 'Example inputs'}>
      <div className="choices">
        {options.map((option, i) => (
          <button
            key={option}
            onClick={() => select(i)}
            aria-pressed={choice === i}
            className={i === options.length - 1 ? 'outside' : ''}
          >
            {values ? (
              <>
                <small>{i}</small>
                {values[i] ?? '×'}
              </>
            ) : (
              <>
                {example === 1 ? 'b' : 'x'} = {option}
              </>
            )}
          </button>
        ))}
      </div>
      <output className={valid ? '' : 'outside'}>
        {input} <span>→</span> {valid ? result : outside}
      </output>
    </div>
  )
}
