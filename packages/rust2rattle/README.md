# rust2rattle

Scan Rust projects for verification candidates and translate functions into Rattle crates with explicit preconditions and postconditions. Part of [rattle-kit](https://github.com/hasanyahsitr/rattle-kit).

## Find verification candidates

```sh
npx rust2rattle@0.2.0 analyze . --lang en
npx rust2rattle@0.2.0 analyze . --lang en --summary --out report.json
```

The scan works locally without API keys or Docker. Each function gets a file location and either a proposed contract or specific reasons for exclusion. Use `--json` for machine-readable output or omit `--lang en` for Turkish. You can also pass one Rust file.

The scanner reads explicit Rust syntax, including tests and conditional declarations. It skips symlinks, build output under `target`, version control directories and `node_modules`. It does not expand macros, execute Cargo or resolve dependencies. Eligible functions use simple unsigned arithmetic. Only `--verify` checks the generated contract with the real toolchain.

```sh
docker pull ghcr.io/hasanyahsitr/rattle-box:latest
npx rust2rattle@0.2.0 analyze src --lang en --verify
```

Use only trusted inputs. Check the inferred preconditions before relying on any result. [Report fields, limitations and exit codes](https://github.com/hasanyahsitr/rattle-kit#scan-a-rust-project).

## Translate a function

Try a small unsigned integer function locally with Node.js 20.19 or newer.

```sh
echo 'pub fn double(x: u16) -> u16 { x + x }' > double.rs
npx rust2rattle double.rs --dry-run --out double-kit
```

To check the translation, pull `ghcr.io/hasanyahsitr/rattle-box:latest` with Docker and add `--verify` with a fresh output directory. Online mode sends source and repair diagnostics to your selected provider. Review the generated contracts and code. A proof does not establish equivalence to Rust.

Use only trusted input on a disposable Linux x86-64 machine. [Security and configuration](https://github.com/hasanyahsitr/rattle-kit#readme) · [Live examples](https://rattle.hasanyahsi.com) · Apache-2.0
