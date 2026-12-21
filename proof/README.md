# Rust to Rattle on itoa and Bevy

[Technical case study](../docs/itoa-bevy.md) · [Generated Rattle](lib.rt) · [Machine-readable result](result.json) · [Reviewed contracts](contracts.json) · [Rust frontend](../tools/rattle-syn/src)

[Try the interactive comparison](https://rattle.hasanyahsi.com/proof?lang=en). The browser checks both recorded output files against their SHA-256 digests. The proof button runs AnTT again on a fixed, server-approved function. The faulty multiplier option checks a separate negative control and leaves the comparison data unchanged.

**Result.** AnTT checked four real functions and one synthetic branch fixture. Both compiled programs produced the same 200,329 bytes as the independent reference calculation across 15,380 rows. There were zero differences. The deliberately incorrect multiplier failed its proof.

## Reproduce

From a clean checkout on an AVX2-capable x86-64 Linux machine with Python 3.10+, Bash, GNU coreutils and Docker, run

```sh
python3 proof/run.py
```

Allow outbound downloads and a few GB of free disk space. Use a disposable machine and review the pinned inputs. No API keys, local Rust installation, cloud account or Bazel bootstrap are needed. The command creates a fresh directory under `build/proof-*`. It exits unsuccessfully on a bad archive checksum, parse failure, domain change, rejected proof, accepted negative control, compilation failure or any output difference. The [CI job](../.github/workflows/check.yml) also compares the generated library and result with the committed copies. Its `rust-rattle-evidence` artifact includes the source extracts, both raw outputs, scan data and proof logs.

## Scope

| Pinned source | Rust files | Explicit declarations | Incomplete parses | Selected for proof |
| --- | ---: | ---: | ---: | ---: |
| [itoa 1.0.19](https://crates.io/crates/itoa/1.0.19) | 4 | 15 | 0 | 1 |
| [Bevy 0.16.1](https://github.com/bevyengine/bevy/tree/383b3510455c431f34cf3f2c6e3c2d40eddce744) | 1,392 | 18,456 | 0 | 3 |

Bevy contains 443,663 physical Rust lines including comments and blanks. The scan checks the parsed file list against every extracted Rust file, including [all 18 paths](previous-issues.json) that the earlier parser could not fully read. It counts explicit declarations including methods, nested functions, foreign items and bodyless trait declarations. It does not expand macros, resolve types across crates or evaluate conditional compilation. We selected four definitions and specified their intended behavior by hand. The tool extracts and translates their bodies from the pinned archives on every run. These counts describe a case study, not overall translator coverage. The [published npm 0.2.0 measurements](../docs/coverage.md) remain unchanged.

## What gets checked

| Source | Contract checked by Rattle and AnTT | Compiled comparison |
| --- | --- | ---: |
| [itoa divmod100](https://github.com/dtolnay/itoa/blob/9339ca99a43c550b5ee36e2afe524d1c90413461/src/lib.rs#L231-L237) | For every unsigned x below 10,000, return the quotient and remainder of division by 100 | All 10,000 inputs |
| [Bevy CubicNurbs::knots_len](https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/bevy_math/src/cubic_splines/mod.rs#L747-L749) | Return n + 4 whenever that sum fits a 64-bit usize | 0 through 4,096 and the largest allowed n |
| [Bevy IdentifierMask::get_low and get_high](https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/bevy_ecs/src/identifier/masks.rs#L16-L26) | For every u64, return the lower or upper 32 bits respectively | 1,026 words per function including u64::MAX |
| [Synthetic half](../tools/rattle-syn/branch.rs) | Exercise let, if, match and a shift. Return floor(x / 2) for every u32 | 256 inputs, excluded from project totals |

The itoa source uses a multiplication and shift. Its leading debug assertion becomes a visible input condition. The translator evaluates the original constant expressions to derive the multiplier and shift. The independent specification uses ordinary division and remainder. Changing the multiplier from 5,243 to 5,242 must produce a failed return obligation for divmod100. A transport error or timeout cannot pass this test.

For identifiers, a Rust narrowing cast discards upper bits. The frontend explicitly reduces the operand modulo the target width's power of two before the Rattle cast. The Bevy contracts cover values across the whole specified domain. Runtime comparisons for Bevy are sampled.

## Evidence and limits

1. The pinned rattle-box runs contracts, theorem and typing on the generated library with the standard AnTT automation. See `proof.log` and `negative.log` in the artifacts.
2. A separate execution test appends the same [driver](main.txt) to the checked library and to the extracted Rust definitions. The driver compares 15,380 ordered output rows including input identifiers. A pair of mask results shares one row. Rust, Rattle and an independent Python calculation must match byte for byte. Missing, duplicate, reordered and extra rows fail.
3. The execution test uses Rattle's [unproved build mode](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/README.md) to link the I/O harness. The function proofs and empirical executable checks are separate. There is no executable-level verdict, proof of the translator itself, or verification of the entire Rust crates. The trusted Rust extracts keep the original signatures and bodies, outside their original impl blocks, with visibility and outer attributes removed.

## Inspect other local sources

With Rust and Cargo installed, use the standalone CLI from the repository root.

```sh
cargo run --locked --release --manifest-path tools/rattle-syn/Cargo.toml -- scan path/to/repo
cargo run --locked --release --manifest-path tools/rattle-syn/Cargo.toml -- emit tools/rattle-syn/branch.rs half
```

`scan` writes JSON with declarations, feature counts and parse issues. `emit` takes a top-level function or an inherent associated function such as `IdentifierMask::get_high`. It emits the Rust extract, Rattle signature, inferred input bounds and translated body. A human still has to supply an independent postcondition. Translation assumes ordinary unsigned primitive types and reviewed source. It handles immutable locals, integer constants, tuple results, shifts, unsigned casts, if/else and integer literal matches ending in a wildcard. Unsupported constructs such as arbitrary calls, receivers and guarded matches are rejected. Use only reviewed inputs. Upstream [warns against running untrusted code](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md).
