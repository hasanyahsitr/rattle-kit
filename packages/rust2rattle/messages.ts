import type { Reason } from './inspect.ts'
export type Language = 'tr' | 'en'

const english: Record<string, string> = {
  impl: 'Methods and associated functions require an impl context.',
  trait: 'Trait members cannot be translated as standalone functions.',
  extern: 'Foreign calls require an external contract.',
  local: 'Block-local functions are not supported.',
  attribute: 'The attribute may change the function during macro expansion.',
  async: 'Async functions require a translation of Future.',
  const: 'The converter does not support const fn.',
  unsafe: 'Unsafe code needs additional safety invariants.',
  generic: 'Generic types and lifetimes are not resolved.',
  no_body: 'The declaration has no body.',
  return_type: 'Expected an explicit u8, u16, u32, u64 or usize return type.',
  receiver: 'A self parameter requires receiver state.',
  no_parameters: 'The converter expects at least one integer parameter.',
  pattern: 'Parameters must be simple immutable bindings.',
  parameter_type: 'Parameters must be u8, u16, u32, u64 or usize.',
  mixed_types: 'All parameters and the return value must have the same type.',
  syntax: 'Unable to parse the Rust function.',
  nested: 'The function contains another function definition.',
  macro: 'Macro calls are not expanded.',
  call: 'No contract is available for the called function or method.',
  binding: 'Local let bindings are outside the single-expression subset.',
  branch: 'The converter cannot infer contracts across if or match branches.',
  loop: 'Loops need invariants and termination proofs.',
  operator: 'Only the +, - and * operators are supported.',
  multiple_operations: 'The converter supports at most one arithmetic operation.',
  body: 'Expected a single expression returning a value.',
  discarded_value: 'The trailing semicolon discards the value.',
  expression:
    'Expected a simple signature and a parameter or decimal integer, optionally combined with one +, - or * operation.',
  syntax_file: 'Rust parsing was incomplete. Some functions may be missing.',
  skipped: 'Skipped because the sandbox was unavailable.',
  compile_failed: 'Rattle rejected the generated code during compilation.',
  proof_failed: 'The proof check failed.',
  timeout: 'The check timed out.',
  resource: 'The sandbox exceeded its resource budget.',
  unavailable: 'Sandbox unavailable. Check Docker and rattle-box.',
  no_sources: 'No Rust source files found.',
}
export function localize(reason: Reason, lang: Language) {
  return lang === 'tr'
    ? reason
    : { code: reason.code, message: english[reason.code] ?? reason.message }
}
