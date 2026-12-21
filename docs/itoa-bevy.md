# Why 5,243 works and 5,242 fails

*A Rust-to-Rattle case study with itoa 1.0.19 and Bevy 0.16.1*

[Run the proof](https://rattle.hasanyahsi.com/proof?lang=en) · [Inspect the generated Rattle](../proof/lib.rt) · [Read the measurements](../proof/result.json)

What happens if you divide 100 by 100 and get a quotient of zero?

That is the counterexample AnTT found when we changed one constant in a translation of `itoa::divmod100`. The original implementation passed. To see both outcomes, [open the playground](https://rattle.hasanyahsi.com/proof?lang=en), enter `100`, and run AnTT. Then select **Test a wrong multiplier in Rattle** and check the faulty version. The comparison panel keeps showing the outputs recorded from the original programs. The proof button starts a fresh check of the selected Rattle source.

## The contract came first

The [Rust helper](https://github.com/dtolnay/itoa/blob/9339ca99a43c550b5ee36e2afe524d1c90413461/src/lib.rs#L230-L237) splits an unsigned integer with at most four decimal digits into two parts. It computes a quotient using multiplication and a right shift, then subtracts 100 times that quotient to get the remainder.

We wrote the [expected behavior](../proof/contracts.json) independently, using ordinary integer division and remainder. The frontend turned the leading Rust debug assertion into a visible input restriction. The runner checks that the restriction matches the reviewed domain. A new, stricter assertion would stop the run.

```text
#[total]
pub fn divmod100(value: u32) -> (u32, u32)
    requires { (value < 10000) }
    ensures { result.0 ≡ value / 100 }
    ensures { result.1 ≡ value % 100 }
{
    let div = ((value * 5243) >> 19);
    (div, (value - (div * 100)))
}
```

The [syn frontend](../tools/rattle-syn/src/lower.rs) derives the constants from the Rust syntax tree on every run. The postconditions contain neither the multiplier nor the shift. This separation lets us perturb the implementation while holding the question fixed.

## A short argument you can check by hand

Let `x = 100q + r`, with `0 ≤ r ≤ 99`. Shifting an unsigned product right by 19 takes the floor after division by 524,288. Since `100 × 5,243 = 524,288 + 12`, the exact rational value before rounding is

```text
x × 5,243 / 524,288 = q + (r + 12x / 524,288) / 100
```

Over the entire input domain, `12x ≤ 119,988 < 524,288`. The extra term added to `r` is less than one. Even for `r = 99`, the numerator of the fractional part stays below 100. Taking the floor therefore returns exactly `q`. The product also fits in a `u32`, and subtracting `100q` leaves `r`.

Now reduce the multiplier by one. For the first positive multiple of 100, the product falls just below the shift threshold.

| Input | Multiplier | Product | Quotient after shift | Remainder |
| ---: | ---: | ---: | ---: | ---: |
| 100 | 5,243 | 524,300 | 1 | 0 |
| 100 | 5,242 | 524,200 | 0 | 100 |

The failed version still satisfies `100q + r = x`. That identity alone would miss the bug. Specifying both results rules it out. Our [negative control](../proof/run.py) requires a failed return obligation for this function. A timeout or an unavailable compiler cannot count as a successful rejection.

## Three functions from a game engine

We scanned all 1,392 Rust files in [Bevy 0.16.1](https://github.com/bevyengine/bevy/tree/383b3510455c431f34cf3f2c6e3c2d40eddce744). The 443,663 physical lines include comments and blank lines. The scanner found 18,456 explicit function declarations. All [18 files missed in part by the previous parser](../proof/previous-issues.json) parsed successfully with `syn`.

We selected three small functions with precise, independently reviewable specifications. Parsing a file says nothing about how many functions in it can be translated. The scanner does not expand macros, resolve cross-crate types or evaluate conditional compilation.

| Function | Property checked for all inputs in its domain | Compiled inputs tested |
| --- | --- | ---: |
| [CubicNurbs::knots_len](https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/bevy_math/src/cubic_splines/mod.rs#L747-L749) | Return the control point count plus four when the sum fits in a 64-bit `usize` | 4,098 |
| [IdentifierMask::get_low](https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/bevy_ecs/src/identifier/masks.rs#L16-L19) | Return the low 32 bits of any `u64` | 1,026 |
| [IdentifierMask::get_high](https://github.com/bevyengine/bevy/blob/383b3510455c431f34cf3f2c6e3c2d40eddce744/crates/bevy_ecs/src/identifier/masks.rs#L23-L26) | Return the high 32 bits of any `u64` | 1,026 |

The low half exposed a subtle translation problem. In Rust, casting `4_294_967_296u64` to `u32` discards the high bit and yields zero. A direct Rattle cast required proof that the value already fit. Restricting the argument to values below 2³² would have excluded the very inputs we needed to check. The frontend instead emits `(value % 4294967296) as u32`, preserving the full input domain.

## What passed, and what remains open

We used two independent checks.

1. **Function contracts.** Rattle and AnTT checked the generated library through the contracts, theorem and typing stages. The library includes four real functions and one [synthetic branch example](../tools/rattle-syn/branch.rs). Humans chose the functions and supplied the mathematical requirements. The tool extracted and translated their bodies.
2. **Compiled behavior.** We compiled the extracted Rust definitions and the same checked Rattle functions with a shared [test driver](../proof/main.txt). We compared their ordered output bytes with a separate Python calculation. This covers all 10,000 permitted inputs to `divmod100`. The Bevy comparisons use samples.

The runner compared **15,380 rows with zero differences**. That is 10,000 division rows, 4,098 knot counts, 1,026 rows containing both halves of a word, and 256 synthetic cases. All three outputs had the same 200,329 bytes. See the [Rust output](https://rattle.hasanyahsi.com/results/rust.txt), [Rattle output](https://rattle.hasanyahsi.com/results/rattle.txt) and [SHA-256 digests](../proof/result.json).

The [executable build](../proof/compile.sh) uses `--unproved` for the linked test harness. Its outputs provide experimental evidence. The formal claims apply to the generated Rattle functions under their stated assumptions. We have no end-to-end proof of the executable, no general proof that this translator preserves Rust semantics, and no whole-crate proof of itoa or Bevy.

## Reproduce the experiment

Use a disposable x86-64 Linux host with AVX2, Docker, Bash, GNU coreutils and Python 3.10 or newer. Review the [upstream security warning](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/README.md) before running the pinned inputs.

```sh
git clone --branch v0.3.0 --depth 1 https://github.com/hasanyahsitr/rattle-kit.git
cd rattle-kit
python3 proof/run.py
```

Look in the new `build/proof-*` directory. Compare `proof.log` with `negative.log`, inspect the two generated programs, and check `result.json` against the [committed report](../proof/result.json). The [CI workflow](../.github/workflows/check.yml) also checks the web data against the regenerated evidence.

This experiment ships in the **rattle-kit v0.3.0 repository**. The published `rust2rattle@0.2.0` npm scanner remains a separate tool. Its [earlier coverage numbers](coverage.md) describe a different frontend and a different question.
