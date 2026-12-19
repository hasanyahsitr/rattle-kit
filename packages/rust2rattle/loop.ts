import type { Source } from '../core/crate.ts'
import type { Report, Run } from '../core/runner.ts'
export async function verifyAndFix(
  source: Source,
  run: Run,
  fix?: (s: Source, errors: string) => Promise<Source>,
) {
  let last: Report
  for (let repairs = 0; ; repairs++) {
    last = await run('compile', source)
    if (last.ok) last = await run('verify', source)
    if (last.ok || last.kind !== 'rejected' || !fix || repairs === 3)
      return { source, last, repairs }
    source = await fix(source, last.mode + '\n' + last.output)
  }
}
