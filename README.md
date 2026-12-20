# rattle-kit

Find Rust functions that can be translated into Rattle, see why others are excluded, and check generated contracts with AnTT. The CLI, MCP server and local playground share one bounded Docker runner.

**Research only.** This is an independent toolkit for [Anthropic's Rattle research preview](https://github.com/anthropics/rattle). Upstream explicitly warns against deploying or verifying untrusted code. Use trusted inputs on a disposable machine. Read the [threat model](https://github.com/anthropics/rattle/blob/main/rattle/docs/THREAT_MODEL.md) before running proofs.

[Try the live playground](https://rattle.hasanyahsi.com) · [Download the OCI archive](https://github.com/hasanyahsitr/rattle-kit/releases/tag/rattle-box-3237c149)

The public demo runs real proofs for three bundled examples. It only passes server-owned copies of those examples to the toolchain. Use the local Docker sandbox for your own trusted code.

## Scan a Rust project

From a Rust workspace, run a local scan with Node.js 20.19+ and npm. No API key, Docker daemon or Rust installation is required for the scan.

```sh
npx rust2rattle@0.2.0 analyze . --lang en
```

The scanner parses Rust syntax across the directory, including tests, examples, nested crates and inline modules. It skips symbolic links and directories named `target`, `.git`, `.hg`, `.svn` and `node_modules`. It never runs Cargo, build scripts, project code or an LLM. It does not expand macros, resolve dependencies, evaluate conditional compilation or type-check Rust. Counts include explicit declarations and methods, even if disabled by a feature flag.

For a reproducible example, try the [sample crate](examples/analysis) in this checkout after setup.

```sh
npx --offline rust2rattle analyze examples/analysis --lang en --summary --out report.json
docker pull ghcr.io/hasanyahsitr/rattle-box:latest
npx --offline rust2rattle analyze examples/analysis --lang en --verify
```

The sample has six functions. The analyzer selects `add` and `double` and explains why `choose`, `quotient`, `length` and `identity` are excluded. Eligibility uses the offline translator's single-expression subset. It normalizes comments, restricted visibility and trailing parameter commas. Each candidate includes the generated precondition and postcondition. Review the precondition carefully, as it can exclude inputs the Rust program accepts.

| Option | Behavior |
| --- | --- |
| `--verify` | Compile and prove each eligible translation separately in the local Docker sandbox. Only use trusted input. |
| `--summary` | Print totals and counts by exclusion reason. A function can have several reasons. |
| `--out report.json` | Save the full report to a new file. Existing files are never overwritten. |
| `--json` | Print the full JSON report to stdout for CI. Use separately from `--summary`. |
| `--lang en` | Select English messages. Turkish is the default. Reason codes are stable across languages. |

Paths can also point to a single Rust file. Locations are one-based. The JSON report includes `summary`, `issues` and `functions`. The eligible count includes all candidates across verification outcomes. Only `verified` means both compilation and proof succeeded. It covers the generated Rattle contract and does not prove equivalence to Rust. Rejections are marked `failed`, infrastructure failures `error`, and remaining candidates `skipped` if the sandbox is unavailable. A partial scan, missing sources, rejection or operational error yields a nonzero exit status. Unsupported functions alone do not fail a scan.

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

The public Linux x86-64 image is available from GHCR. The following npx commands use the installed workspaces.

```sh
docker run --rm --platform linux/amd64 --network=none --read-only ghcr.io/hasanyahsitr/rattle-box:latest rattle --help
npx rust2rattle examples/add.rs --dry-run
npx rattle-mcp
```

See [KURULUM_TR.md](KURULUM_TR.md) for the Spot build, a private registry, GHCR publication and Cloud Run deployment. To build and push directly to GHCR from a configured Google Cloud project, set `GHCR_TOKEN` securely and run `bash scripts/build-on-gcp.sh`. This creates a **billable**, interruptible 8-vCPU VM for up to ten hours.

## Rust to Rattle

```sh
npx rust2rattle examples/add.rs --verify --out checked-crate --model anthropic
```

| Provider | Credential | Default model |
| --- | --- | --- |
| anthropic | `ANTHROPIC_API_KEY` | `claude-sonnet-4-6` |
| openai | `OPENAI_API_KEY` | `gpt-4.1-mini` |
| gemini | `GEMINI_API_KEY` | `gemini-2.5-flash` |

Without `--model` the first available key in table order wins. `RATTLE_MODEL` overrides the model ID. Online conversion sends the source to that provider. Repair requests also include the previous draft and diagnostics. Review changes to specifications, preconditions and implementations. A successful check does not establish equivalence to the Rust original.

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

## Connect an editor

Use the absolute path to the built checkout. Claude Code and Cursor accept the following `mcpServers` entry. Set `RATTLE_WORKSPACE` to an existing directory where you want scaffolds written.

```json
{
  "mcpServers": {
    "rattle": {
      "command": "node",
      "args": ["/absolute/path/rattle-kit/packages/rattle-mcp/bin.js"],
      "env": { "RATTLE_WORKSPACE": "/absolute/path/to/projects" }
    }
  }
}
```

From the checkout, use either CLI registration command in Bash:

```sh
claude mcp add rattle -- node "$PWD/packages/rattle-mcp/bin.js"
codex mcp add rattle -- node "$PWD/packages/rattle-mcp/bin.js"
```

For local Streamable HTTP, run `npx --offline rattle-mcp --http --port 8787` and point an MCP client at `http://127.0.0.1:8787/mcp`. The endpoint is stateless, loopback-only and rejects browser origins. Keep it private.

| Tool | Input and result |
| --- | --- |
| `rattle_check_proof` | `code` with optional `specs` and `proofs`. Set `language` to `antt` for a standalone module. Returns status, output and file/line diagnostics when available. |
| `rattle_compile` | `code`. Produces an x86-64 Linux library object in temporary storage and returns compiler output and byte count. |
| `rattle_scaffold_crate` | `name`. Creates a fresh crate under the configured workspace. |
| `rattle_rust_to_spec` | `signature`. Produces a contract template with explicitly marked placeholders. Replace both before relying on it. |
| `rattle_doctor` | Empty object. Reports Docker, image, AVX2, memory and installation guidance. |

## How the sandbox works

`docker/Dockerfile` packages a prebuilt toolchain for Ubuntu 24.04 amd64. The build pins [Rattle 3237c149](https://github.com/anthropics/rattle/tree/3237c1496bb7566637d2bacf51c67d8c984d4e56), runs `rattle/bootstrap.sh` and builds a probe library with Bazel. `scripts/export-runtime.py` records the actual `object --baseline`, `contracts`, `theorem` and `typing` actions and their read-only dependencies. This avoids running Bazel on submitted projects. Standalone AnTT uses `antt check`. Library checking does not certify a linked executable.

The runner requires Linux amd64 with AVX2, Docker, Bash and GNU coreutils. Windows clients can use Git Bash and a Linux Docker engine. Pull the image first or set `RATTLE_IMAGE` to a trusted local build, preferably pinned by digest. Missing tools return an explicit setup report. There is no simulated verification in production.

```sh
bash scripts/run-sandbox.sh verify < example-crate/src/lib.rt
bash scripts/run-sandbox.sh compile < example-crate/src/lib.rt
bash scripts/run-sandbox.sh antt < examples/Lib.antt
```

Each invocation gets a non-root container with no network, no host mounts, a read-only root filesystem, a 512 MiB temporary filesystem, no Linux capabilities, two CPUs, 4 GiB memory, 64 PIDs and a ten-second timeout. The strict limits can reject valid programs. Upstream recommends 16 GiB for general use. Sandbox limits cannot remove known holes in the compiler or checker.

`apps/playground` combines Vite, React, Tailwind and Express. `POST /api/verify` accepts JSON with `code` and optional `specs` and `proofs`. Request bodies are limited to 32 KiB, ten requests per minute per observed client address per process and two active checks per worker. Use `Accept: application/x-ndjson` for progress. `POST /api/convert` handles offline Rust. A Cloud Run frontend forwards verification to a trusted HTTPS Docker worker using a server-side secret. Never expose the Docker socket or run a public service accepting arbitrary code.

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
