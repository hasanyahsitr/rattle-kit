# What the Rust scanner found

[Back to rattle-kit](../README.md) · [Counts and archive checksums](coverage.json) · [Scanner source at the tested revision](https://github.com/hasanyahsitr/rattle-kit/tree/931ac4839b91b6cd5aa617f7007be230c2014780/packages/rust2rattle)

**Question.** How many explicit function declarations in two published Rust crates fit the offline translator in `rust2rattle@0.2.0`?

| Published crate | Files scanned | Declarations | Eligible | Unsupported | Scan issues |
| --- | ---: | ---: | ---: | ---: | ---: |
| [itoa 1.0.19](https://crates.io/crates/itoa/1.0.19) | 4 | 15 | 0 | 15 | 0 |
| [serde 1.0.229](https://crates.io/crates/serde/1.0.229) | 25 | 911 | 0 | 911 | 0 |

Neither scan produced a candidate. There were **zero proof attempts**. These numbers describe two specific archives and one translator version. They say nothing about the correctness of either crate or the percentage of Rust code that Rattle could verify by hand.

## What the counts include

We scanned the root of each unpacked crates.io archive with Node.js 24.19.0. The denominator counts explicit function items, including methods, trait declarations without bodies, local functions, tests, benchmarks and build scripts present in the package. For `itoa`, 12 items came from `src/`, two from `benches/` and one from `tests/`.

The parser does not run Cargo, resolve types, evaluate `cfg` flags or expand macros. Unexpanded macro definitions can contain code that produces more functions in a build. Conditional branches can also include declarations that never appear together in a build. No external dependencies were scanned.

## Where translation stopped

| Reason code | itoa | serde | What triggered it |
| --- | ---: | ---: | --- |
| `return_type` | 13 | 909 | Missing explicit return type or a type outside the supported unsigned integers |
| `receiver` | 5 | 801 | A method with a `self` receiver |
| `generic` | 2 | 573 | Generic parameters, lifetimes or a `where` clause on the function |
| `call` | 11 | 738 | A function or method call |
| `binding` | 9 | 158 | A local `let` binding |
| `branch` | 3 | 187 | An `if` or `match` expression |
| `loop` | 2 | 21 | A `for`, `while` or `loop` expression |

Each reason is counted at most once per declaration. **Do not add the rows.** In `serde`, 504 declarations have both `receiver` and `generic`. Adding branch support alone would still leave other exclusions in many functions.

Two examples illustrate the limits.

- [`itoa::divmod100`](https://github.com/dtolnay/itoa/blob/9339ca99a43c550b5ee36e2afe524d1c90413461/src/lib.rs#L231-L237) accepts a `u32` but returns a pair. Its body uses a debug assertion, constants, a local binding and bit shifts. An integer input alone is insufficient.
- [The size hint helper in `serde`](https://docs.rs/crate/serde/1.0.229/source/src/core/private/size_hint.rs#25) matches a tuple, checks a guard and returns an `Option<usize>`. Even a translator that handles simple branches would need to model these types.

## Repeat the measurement

Run this in Bash with Node.js 20.19+, npm, curl, tar and GNU sha256sum. The script creates a fresh directory, checks the two archive hashes before unpacking and writes full reports there. The scanner never builds the crates. The downloads require network access.

```bash
set -eu
work=$(mktemp -d)
cd "$work"
printf 'Reports in %s\n' "$work"
curl -fsSLO https://static.crates.io/crates/itoa/itoa-1.0.19.crate
curl -fsSLO https://static.crates.io/crates/serde/serde-1.0.229.crate
sha256sum -c <<'SHA256'
3bd1574e617a9a6c1f8f8181bd7e841e1f20e4277607ef28945765188d6284d4  itoa-1.0.19.crate
4148590afebada386688f18773da617792bf2ef03ffc1e4cbd2b1d45b023e0ba  serde-1.0.229.crate
SHA256
for crate in itoa-1.0.19 serde-1.0.229; do
  tar -xzf "$crate.crate"
  npx --yes rust2rattle@0.2.0 analyze "$crate" --lang en --json > "$crate.json"
done
node <<'JS'
for (const file of ['itoa-1.0.19', 'serde-1.0.229']) {
  const { summary, functions } = require('./' + file + '.json')
  const both = functions.filter(f => {
    const codes = f.reasons.map(r => r.code)
    return codes.includes('receiver') && codes.includes('generic')
  })
  console.log(file, summary, { receiverAndGeneric: both.length })
}
JS
```

To see a positive case, try the [six-function example](../examples/analysis) from the repository root on a trusted Linux Docker host.

```sh
docker pull ghcr.io/hasanyahsitr/rattle-box:latest
npx --yes rust2rattle@0.2.0 analyze examples/analysis --verify --lang en
```

The [integration run](https://github.com/hasanyahsitr/rattle-kit/actions/runs/50601165496/job/156136200219) used the image pinned in [CI](../.github/workflows/check.yml). Both `add` and `double` passed compilation and proof checking. The other four declarations were excluded before compilation. The example is a deliberately small test fixture and is reported separately from the two published crates.
