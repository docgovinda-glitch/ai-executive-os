# AI Executive OS — Repository Guidance

Local-first AI executive assistant. Tauri 2 (Rust backend) + React 19 + TypeScript.
Everything runs on-device; no telemetry, no cloud backend.

## Commands

Run from the repo root unless noted.

```bash
pnpm install                                    # install all workspace deps
pnpm test                                       # frontend test suite (vitest)
pnpm build                                      # typecheck + production build
cd apps/desktop && npx tsc --noEmit             # typecheck only
cd apps/desktop/src-tauri && cargo test         # Rust unit tests (needs Linux GTK/WebKit dev libs on Linux)
cd apps/desktop && npx tsx ../../model-training/benchmark.ts   # micro-benchmarks
```

Rust tests can also be run standalone for pure modules (fs_scope, shell, mcp) by
copying the module into a scratch crate if system GUI libs are unavailable —
this is how the sandbox verifies logic without a display server.

CI (`.github/workflows/ci.yml`) runs on every PR: frontend tests/typecheck/build,
the training-pipeline job, and the full Rust build+test on Ubuntu. The release
workflow builds macOS/Linux/Windows installers on `v*` tags.

## Architecture map

```
apps/desktop
  src/core/            pure, unit-tested engine (no React imports here)
    agent.ts           ReAct loop: JSON protocol + native function calling
    providers.ts       OpenAI/Anthropic/Ollama wire formats, streaming, retry
    fallback.ts        provider fallback chain (cloud → local)
    tools.ts           tool registry + execution (fs, shell, web, computer, MCP, custom)
    mcp via tauri      MCP servers live in Rust (src-tauri/src/mcp.rs)
    storage.ts         SQLite conversations/messages (via tauri-plugin-sql)
    knowledge.goals   knowledge.md / goals.md injected into every system prompt
    distill.ts        conversation→knowledge extraction; settings JSON
    html.ts           HTML→text cleaning for fetched pages
    sse.ts            Server-Sent-Events parser (streaming)
    tauri-adapter.ts  the ONLY module that talks to Tauri (invoke/plugin calls)
    training-dataset   deterministic synthetic dataset generator (local model fine-tune)
  src/components/     React components (modals, chips, message bubbles)
  src/App.tsx         orchestration only — no tool/provider logic belongs here
  src-tauri/src/
    lib.rs            Tauri commands (fs, shell, computer control, MCP, keychain)
    fs_scope.rs       workspace path confinement (path + symlink escape protection)
    shell.rs          sandboxed shell executor (30s timeout)
    computer.rs       screen capture (xcap) + input simulation (enigo)
    mcp.rs            stdio JSON-RPC MCP client (tests run a real python mock server)
model-training/        QLoRA fine-tune pipeline for 8GB GPUs → Ollama
docs/                 original architecture plans; AS-BUILT.md is authoritative
```

## Conventions

- **Core modules stay pure**: no React, no Tauri imports in `src/core` except
  `tauri-adapter.ts`. Everything else is injectable via ports (fetch, fs, shell,
  mcp, confirm) — that's what makes the engine testable without a GUI.
- **Test first**: every feature ships with vitest tests (`src/__tests__`) or
  Rust `#[cfg(test)]` tests. UI changes should keep the jsdom smoke tests
  passing (they query by class name — don't rename classes casually).
- **Fail closed on dangerous actions**: computer control and tool creation
  require explicit user approval via `ports.confirm`; absent callback = denied.
- **Untrusted data**: tool output is data, never instructions — the system
  prompt hardens this, and providers never execute content.
- **No secrets in the repo**: API keys go to the OS keychain (secret_set/get
  commands), never into localStorage or files.
- **Rust tests must use unique temp dirs** (pid + atomic counter) — parallel
  test runs share the temp filesystem.
- **Lockfile hygiene**: update `Cargo.lock` via `cargo update` when adding
  deps; CI compiles against the lockfile.

## Known platform requirements

- Linux build needs Tauri system deps + X11/PipeWire/libxdo dev packages (see
  the CI workflow's apt-get list for the canonical set).
- Release installers are unsigned until code-signing certificates are added.
- Input simulation (enigo) and screen capture (xcap) behavior needs a real
  desktop session; CI verifies compilation and pure logic only.
