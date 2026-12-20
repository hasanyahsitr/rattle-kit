# rust2rattle

Translate Rust functions to Rattle crates with explicit preconditions and postconditions. Part of [rattle-kit](https://github.com/hasanyahsitr/rattle-kit).

Try a small unsigned integer function locally with Node.js 20.19 or newer.

```sh
echo 'pub fn double(x: u16) -> u16 { x + x }' > double.rs
npx rust2rattle double.rs --dry-run --out double-kit
```

To check the translation, pull `ghcr.io/hasanyahsitr/rattle-box:latest` with Docker and add `--verify` with a fresh output directory. Online mode sends source and repair diagnostics to your selected provider. Review the generated contracts and code. A proof does not establish equivalence to Rust.

Use only trusted input on a disposable Linux x86-64 machine. [Security and configuration](https://github.com/hasanyahsitr/rattle-kit#readme) · [Live examples](https://rattle.hasanyahsi.com) · Apache-2.0
