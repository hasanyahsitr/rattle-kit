# rattle-kit

Run Rattle and AnTT without a compiler bootstrap. Check a contract in your browser, connect your editor through MCP, or reproduce proofs for four functions translated from Rust.

**[Try the live proof](https://rattle.hasanyahsi.com/proof?lang=en)** · [Read the technical case study](docs/itoa-bevy.md) · [Inspect the results](proof/result.json) · [GitHub Actions](https://github.com/hasanyahsitr/rattle-kit/actions/workflows/check.yml)

## Change one digit and watch a proof fail

The `itoa` crate divides by 100 using a multiplication and a right shift. In the [interactive demo](https://rattle.hasanyahsi.com/proof?lang=en), enter **100** and run AnTT. Then select **Test a wrong multiplier in Rattle** and run it again.

| Multiplier | Quotient | Remainder | AnTT result |
| ---: | ---: | ---: | --- |
| 5,243 | 1 | 0 | Contract proved for every input from 0 through 9,999 |
| 5,242 | 0 | 100 | Contract rejected with a counterexample at 100 |

The input selector reads recorded outputs from both compiled programs. The proof button starts a fresh AnTT check on the selected Rattle function.

### What we measured in v0.3.0

- **itoa** · Compiled Rust and Rattle agreed on all **10,000** valid inputs to `divmod100`.
- **Bevy** · The `syn` frontend parsed all **1,392** Rust files. We selected three functions from 18,456 declarations, proved their Rattle contracts and compared sampled outputs.
- **Cross-check** · Rust, Rattle and an independent Python calculation agreed on **15,380 rows**, including 256 synthetic cases. Changing the multiplier made the proof fail as expected.

We wrote the contracts by hand. The experimental frontend extracts and translates the selected bodies automatically. The proofs cover the generated functions under their stated assumptions. The executable comparisons are tests. Neither entire Rust project has been formally verified.

### Reproduce the itoa and Bevy proofs

From a [v0.3.0 checkout](https://github.com/hasanyahsitr/rattle-kit/tree/v0.3.0) on Linux x86-64 with AVX2, Python 3.10+, Docker, Bash and GNU coreutils, run

```sh
python3 proof/run.py
```

[Reproduction guide](proof/README.md) · [Rust frontend](tools/rattle-syn) · [Generated Rattle](proof/lib.rt) · [Docker image](https://github.com/users/hasanyahsitr/packages/container/package/rattle-box) · [npm scanner](https://www.npmjs.com/package/rust2rattle) · [MCP server](https://www.npmjs.com/package/rattle-mcp)

> **Research use only.** This independent project packages [Anthropic's Rattle research preview](https://github.com/anthropics/rattle). Upstream has not audited the toolchain for security. Use trusted inputs on a disposable machine and read the [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md). The public playground accepts server-owned examples and bounded arithmetic requests.

## Try your own Rust function

Paste this into [Your Rust code](https://rattle.hasanyahsi.com/?lang=en) and click **Verify contract with AnTT**.

```rust
fn increase(count: u8) -> u8 { count + 1 }
```

At 254 the result is 255. At 255 the sum exceeds the range of a `u8`. The editor shows those examples immediately. AnTT checks that the generated Rattle function returns the exact sum for **every** input satisfying `count + 1 < 256`. A green result applies to that contract. It does not establish Rust compilation, translation equivalence or safety for callers that violate the precondition.

The public editor handles a single function with one or two parameters, all used, one shared type (`u8`, `u16`, `u32`) and one `+`, `-` or `*`. In-range decimal literals are allowed. Parsing occurs in the browser. Function and variable names stay local, but the operation, width and operands (including constants) go to the server when you verify. Keep private inputs local.

## What can the published npm scanner translate?

The v0.3.0 release is for the monorepo. The published `rust2rattle@0.2.0` package uses a different frontend from the `syn` experiment above. Its offline translator handles standalone functions over same-type unsigned integers with one expression and at most one `+`, `-` or `*` operation.

We ran the published `rust2rattle@0.2.0` scanner on two crates from crates.io and a small [example crate](examples/analysis).

| Input | Rust files | Function declarations | Eligible for translation | Proof checks |
| --- | ---: | ---: | ---: | --- |
| [itoa 1.0.19](https://crates.io/crates/itoa/1.0.19) | 4 | 15 | **0/15** | None attempted |
| [serde 1.0.229](https://crates.io/crates/serde/1.0.229) | 25 | 911 | **0/911** | None attempted |
| [Included example](examples/analysis/src) | 2 | 6 | **2/6** | [Both passed](https://github.com/hasanyahsitr/rattle-kit/actions/runs/50601165496/job/156136200219) |

The two zeros measure **translator coverage**. Neither crate reached AnTT. In `itoa`, even `divmod100` returns a tuple and uses bit shifts. In `serde`, 801 declarations have a `self` receiver and 573 have generic parameters or a `where` clause. Those groups overlap. [Reproduce the scans and inspect the counts](docs/coverage.md).

## Scan a Rust project

Run this in a Rust project with Node.js 20.19+ and npm. Once installed, the scanner runs locally without Docker, a Rust installation or an API key.

```sh
npx rust2rattle@0.2.0 analyze . --lang en
```

The report gives a file and line for each function, plus a proposed contract or specific exclusion reasons. For a large workspace, print totals and save the details to a new file.

```sh
npx rust2rattle@0.2.0 analyze . --lang en --summary --out report.json
```

### Try a proof on your machine

On a Linux x86-64 host with AVX2, Docker, Bash and GNU coreutils, pull the [prebuilt toolchain](https://github.com/hasanyahsitr/rattle-kit/releases/tag/rattle-box-3237c149). Run the following in a fresh directory.

```sh
docker pull ghcr.io/hasanyahsitr/rattle-box:latest
printf '%s\n' 'pub fn add(a: u32, b: u32) -> u32 { a + b }' > add.rs
npx rust2rattle@0.2.0 analyze add.rs --verify --lang en
```

The generated contract makes an assumption about overflow.

```text
[VERIFIED] add.rs:1:1  add
  requires { a + b < 2 ^ 32 }
  ensures  { result ≡ a + b }
```

For `a = 4,294,967,295` and `b = 1`, the precondition is false. The proof says nothing about that input. A successful check establishes the generated Rattle contract under its assumptions. It does **not** establish equivalence to the original Rust function.

<details>
<summary>Scanner options, report fields and exit codes</summary>

The scanner reads a single `.rs` file or walks a directory, including tests, examples, nested crates and inline modules. It skips symbolic links and directories named `target`, `.git`, `.hg`, `.svn` and `node_modules`. It never runs Cargo, build scripts, project code or an LLM. It does not expand macros, resolve dependencies, evaluate conditional compilation or type-check Rust. It normalizes comments, restricted visibility and trailing parameter commas.

| Option | Behavior |
| --- | --- |
| `--verify` | Compile each eligible translation and check its proof separately in the Docker sandbox. |
| `--summary` | Print totals and counts by exclusion reason. One function can have several reasons. |
| `--out report.json` | Save the full report to a new file. Existing files are never overwritten. |
| `--json` | Print the full JSON report to stdout for CI. Use separately from `--summary`. |
| `--lang en` | Select English messages. Turkish is the default. Reason codes are shared across languages. |

Locations are one-based. JSON includes `summary`, `issues` and `functions`. The eligible count includes all candidates across verification outcomes. Only `verified` means compilation and proof both succeeded. Rejections are marked `failed`, infrastructure failures `error`, and remaining candidates `skipped` if the sandbox is unavailable. A partial scan, missing sources, rejection or operational error yields a nonzero exit status. Unsupported functions alone do not fail a scan.

</details>

## Connect an editor

The [MCP server](https://www.npmjs.com/package/rattle-mcp) exposes five tools. Try `rattle_doctor` first to check the local toolchain. Use a dedicated workspace for generated crates.

```json
{
  "mcpServers": {
    "rattle": {
      "command": "npx",
      "args": ["-y", "rattle-mcp@0.1.0"],
      "env": { "RATTLE_WORKSPACE": "/absolute/path/to/projects" }
    }
  }
}
```

Alternatively, register the server with your editor's CLI. Choose one command.

```sh
claude mcp add rattle -- npx -y rattle-mcp@0.1.0
codex mcp add rattle -- npx -y rattle-mcp@0.1.0
```

For local Streamable HTTP, run `npx rattle-mcp@0.1.0 --http --port 8787` and connect to `http://127.0.0.1:8787/mcp`. The endpoint is stateless, loopback-only and rejects browser origins. Keep it private.

| Tool | Input and result |
| --- | --- |
| `rattle_check_proof` | `code` with optional `specs` and `proofs`. Set `language` to `antt` for a standalone module. Returns status, output and file/line diagnostics when available. |
| `rattle_compile` | `code`. Produces an x86-64 Linux library object in temporary storage and returns compiler output and byte count. |
| `rattle_scaffold_crate` | `name`. Creates a fresh crate under the configured workspace. |
| `rattle_rust_to_spec` | `signature`. Produces a contract template with explicitly marked placeholders. Replace both before relying on it. |
| `rattle_doctor` | Empty object. Reports Docker, image, AVX2, memory and installation guidance. |

## Convert a Rust file

To write a draft crate from the local example, use the offline converter in a fresh output directory.

```sh
npx rust2rattle@0.2.0 add.rs --dry-run --out add-kit
```

The optional model-assisted path accepts one Rust file up to 32 KiB. It sends that file to your chosen provider. For example, set `ANTHROPIC_API_KEY` before running the next command.

```sh
npx rust2rattle@0.2.0 add.rs --verify --out checked-crate --model anthropic
```

| Provider | Credential | Default model |
| --- | --- | --- |
| anthropic | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` |
| openai | `OPENAI_API_KEY` | `gpt-4.1-mini` |
| gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` |

Without `--model` the first available key in table order wins. `RATTLE_MODEL` overrides the model ID. Repair requests also include the previous draft and diagnostics. Review changes to specifications, preconditions and implementations. A successful check does not establish equivalence to the Rust original.

`--dry-run` keeps data local and handles a small deterministic subset of Rust functions with same-type unsigned integers, one expression and at most one arithmetic operator. The browser uses this subset too. For example, an addition of two `u32` values yields:

```rust
#[total]
pub fn add(a: u32, b: u32) -> u32
    requires { a + b < 2 ^ 32 }
    ensures { result ≡ a + b }
{
    a + b
}
```

The CLI writes `src/lib.rt`, `specs/Lib.antt`, `proofs/Lib.antt` and `BUILD.bazel`. Use a fresh output directory. The rule assumes an enclosing Bazel module with `@rattle` configured, as described in the [upstream guide](https://github.com/anthropics/rattle/blob/main/rattle/docs/GUIDE.md). The packaged sandbox uses the crate name `kit`. One file per module is supported. The CLI never executes a generated binary.

`--verify` runs object compilation followed by the library proof steps. After a rejection, online mode allows up to three repairs after the initial attempt. Infrastructure failures and timeouts stop the loop. Offline mode checks once. A failed check writes the last draft and exits nonzero.

## Start from a checkout

Use Node.js 20.19+ and npm. From the repository root, run one command to install locked dependencies, build both CLIs and serve the playground at http://127.0.0.1:3000.

```sh
npm ci && npm run dev
```

For just the tools, use `npm run setup`. Run these examples **inside the built checkout**. The npm workspaces provide the local binaries. Before using npx outside the checkout, check the publisher and repository on npm.

```sh
npx --offline rust2rattle examples/add.rs --dry-run --out example-crate
npx --offline rattle-mcp
```

The public Linux x86-64 image is available from GHCR. Try the compiler and both local workspaces.

```sh
docker run --rm --platform linux/amd64 --network=none --read-only ghcr.io/hasanyahsitr/rattle-box:latest rattle --help
npx --offline rust2rattle analyze examples/analysis --lang en --verify
npx --offline rattle-mcp
```

See [KURULUM_TR.md](KURULUM_TR.md) for the Spot build, a private registry, GHCR publication and Cloud Run deployment. To build and push directly to GHCR from a configured Google Cloud project, set `GHCR_TOKEN` securely and run `bash scripts/build-on-gcp.sh`. This creates a **billable**, interruptible 8-vCPU VM for up to ten hours.

## How the sandbox works

`docker/Dockerfile` packages a prebuilt toolchain for Ubuntu 24.04 amd64. The build pins [Rattle 3237c149](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56), runs `rattle/bootstrap.sh` and builds a probe library with Bazel. `scripts/export-runtime.py` records the actual `object --baseline`, `contracts`, `theorem` and `typing` actions and their read-only dependencies. This avoids running Bazel on submitted projects. Standalone AnTT uses `antt check`. Library checking does not certify a linked executable.

The runner requires Linux amd64 with AVX2, Docker, Bash and GNU coreutils. Windows clients can use Git Bash and a Linux Docker engine. Pull the image first or set `RATTLE_IMAGE` to a trusted local build, preferably pinned by digest. Missing tools return an explicit setup report. There is no simulated verification in production.

```sh
bash scripts/run-sandbox.sh verify < example-crate/src/lib.rt
bash scripts/run-sandbox.sh compile < example-crate/src/lib.rt
bash scripts/run-sandbox.sh antt < examples/Lib.antt
```

Each invocation gets a non-root container with no network, no host mounts, a read-only root filesystem, a 512 MiB temporary filesystem, no Linux capabilities, two CPUs, 4 GiB memory, 64 PIDs and a ten-second timeout. The strict limits can reject valid programs. Upstream recommends 16 GiB for general use. Sandbox limits cannot remove known holes in the compiler or checker.

`apps/playground` combines Vite, React, Tailwind and Express. `POST /api/verify` accepts JSON with `code` and optional `specs` and `proofs`. Request bodies are limited to 32 KiB, ten requests per minute per observed client address per process and two active checks per worker. Use `Accept: application/x-ndjson` for progress. `POST /api/convert` handles offline Rust. The private Cloud Run configuration forwards verification to a trusted HTTPS Docker worker using a server-side secret. The public deployment accepts raw source only when it matches a server-owned example, including the four case study functions and the faulty multiplier control. Its Rust editor sends a structured arithmetic request to the same endpoint. The server validates the width, operation and operands, then constructs a fresh Rattle module with fixed identifiers. Extra fields and user-written proofs are rejected. Never expose the Docker socket or run a public service accepting arbitrary code.

Before serving requests, each public Cloud Run instance copies the pinned compiler and library files into its memory-backed filesystem and makes them read-only. This consumes about 1.2 GiB of the 4 GiB instance budget. Startup time is separate from proof time. The public runner checks the crate's contracts inside the theorem process using [Rattle's standalone `--spec` mode](https://github.com/anthropics/rattle/blob/3237c1496bb7566637d2bacf51c67d8c984d4e56/rattle/bazel/proofs.bzl#L250-L255). It then runs the separate typing check on that theorem. Both must succeed and produce nonempty artifacts. Integer examples need only the core library. The vector example keeps its standard library dependencies. Every invocation starts with fresh sources, outputs and an empty proof cache. No proof results are reused.

Each public proof attempt has a ten-second deadline. If an attempt times out while the client is connected, the server retries once in a fresh directory. Streaming clients receive a `retry` step that resets progress. Only the final report determines the verdict. The public report includes the number of `attempts`. A timeout is inconclusive. Rejected proofs and local sandbox runs are never automatically retried by the playground.

## Feedback

[Open an issue](https://github.com/hasanyahsitr/rattle-kit/issues) with the command or MCP tool you tried, the expected result and the first point where you got stuck. For a scanner exclusion, a small public Rust function and its reason codes are enough. Please remove credentials and private code.

## Quality gate

```sh
npm ci && npm run check
```

The gate includes TypeScript, ESLint, production builds, SDK protocol tests, CLI and API tests, shell syntax and Dockerfile validation. GitHub Actions also runs ShellCheck, BuildKit checks and a playground image build. Provider and protocol tests use isolated doubles. The Spot packaging step separately requires real compiler and proof smoke tests before pushing the image.

With the built workspaces and a local image, run the full integration suite. It checks both successful and rejected proofs, object generation, the CLI, both MCP transports and the three playground examples. These tests fail if the image is unavailable.

```sh
RATTLE_IMAGE=rattle-box:local npm run test:real
```

When no proof module is provided, the sandbox and generated crates enable Rattle's standard automatic tactic. A supplied proof module replaces this default. Include `pub from Rattle.core.specs.Lemmas.Auto use auto as default_tactic` if you want to combine automation with your own proofs.

## License

[Apache License 2.0](LICENSE). Upstream software and bundled dependencies retain their own notices and licenses. The image stores upstream notices under `/usr/share/doc/rattle`.

[hasanyahsi.com](https://hasanyahsi.com) · [hasan@hasanyahsi.com](mailto:hasan@hasanyahsi.com)
