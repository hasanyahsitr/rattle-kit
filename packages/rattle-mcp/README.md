# rattle-mcp

Use Rattle and AnTT from an MCP client. The five tools check proofs, compile code, scaffold crates, draft contracts from Rust signatures and diagnose installation issues.

With Node.js 20.19 or newer, add the following stdio server to your editor.

```json
{
  "mcpServers": {
    "rattle": { "command": "npx", "args": ["-y", "rattle-mcp"] }
  }
}
```

Run `rattle_doctor` first. Compilation and verification require Docker and `docker pull ghcr.io/hasanyahsitr/rattle-box:latest`. Only process trusted input on a disposable Linux x86-64 machine. Set `RATTLE_WORKSPACE` to a dedicated directory for scaffolding.

[Configuration and security](https://github.com/hasanyahsitr/rattle-kit#readme) · [Live examples](https://rattle.hasanyahsi.com) · Apache-2.0
