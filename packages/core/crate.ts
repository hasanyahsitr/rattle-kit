import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'

export const sourceSchema = z
  .object({
    code: z.string().trim().min(1),
    specs: z.string().default(''),
    proofs: z.string().default(''),
  })
  .strict()
  .refine(
    (s) => Buffer.byteLength(s.code + s.specs + s.proofs) <= 32768,
    'Kaynak toplamı en fazla 32 KiB olabilir.',
  )
export type Source = z.output<typeof sourceSchema>
export const crateName = z.string().regex(/^[a-z][a-z0-9_]{0,47}$/)
export const template = {
  code: 'pub fn identity(x: u32) -> u32\n    ensures { result ≡ x }\n{\n    x\n}',
  specs: '',
  proofs: '',
}

export async function writeCrate(dir: string, name: string, source: Source) {
  crateName.parse(name)
  const { code, specs, proofs } = sourceSchema.parse(source)
  await mkdir(dir, { recursive: true })
  const files = {
    'BUILD.bazel': `load("@rattle//bazel:rules.bzl", "rattle_library")\n\nrattle_library(\n    name = "${name}",\n    deps = ["@rattle//library/std"],\n)`,
    'src/lib.rt': code,
    'specs/Lib.antt': specs || '-- Definitions used by contracts',
    'proofs/Lib.antt': proofs || 'pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic',
  }
  // Never follow an existing child directory or overwrite a user's crate.
  for (const sub of ['src', 'specs', 'proofs']) await mkdir(join(dir, sub))
  for (const [file, text] of Object.entries(files))
    await writeFile(join(dir, file), text + '\n', { flag: 'wx' })
  return Object.keys(files)
}
