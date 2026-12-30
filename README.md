# AI Executive OS

An AI-native Executive Operating System that acts as a CEO's personal assistant across desktop, web, cloud services, and AI providers.

## Status

Working MVP desktop app (Tauri 2 + React 19 + Rust):

- **Chat UI** with conversation sidebar, message history, and tool-activity traces
- **Agent engine** with ReAct-style reasoning (plan → act → observe → iterate), step limits, and stop support
- **Streaming responses** — replies render live as the model generates them (SSE streaming for OpenAI, Anthropic, and Ollama)
- **Multi-provider LLM support**: OpenAI, Anthropic, and Ollama (local), with base-URL overrides
- **Built-in tools**: workspace filesystem (list/read/write/search), shell (sandboxed, 30s timeout), web search (DuckDuckGo), web fetch, and current date/time
- **HTML→text cleaning**: fetched pages are stripped of scripts/styles/chrome and converted to compact markdown-style text — cheaper and clearer for the model
- **Distill suggestion**: after substantive conversations, the app offers to extract durable knowledge into the knowledge base
- **MCP plugins**: connect Model Context Protocol servers (stdio, JSON-RPC); their tools register automatically as mcp:server:tool — the agent gets the whole MCP ecosystem
- **Custom HTTP tools**: add any HTTP API as an agent tool with URL/body templates (`{{param}}` placeholders) — plugin-lite extensibility without code
- **Executive skills**: one-click prompt templates (meeting prep, weekly report, email draft, market research)
- **Company knowledge base**: persistent knowledge file the assistant reads before every response (role, company facts, preferences, standing instructions)
- **Conversation distillation**: extract durable knowledge from any chat into the knowledge base with review-before-save and duplicate skipping
- **Settings backup**: export/import settings as JSON for device migration
- **Drag-and-drop attachments**: drop files onto the chat; they are saved into the workspace `uploads/` folder (binary files via base64) and the agent is told where to find them
- **Release pipeline**: pushing a `v*` tag builds installers for macOS (ARM + Intel), Linux (deb/AppImage), and Windows (msi/exe) via GitHub Actions
- **Transient-error retry**: provider calls retry once on network errors, 429, and 5xx
- **Native function calling**: OpenAI and Anthropic use their native tool-calling APIs (more reliable); the JSON protocol remains the fallback for local models
- **Conversation export**: save any chat as Markdown into the workspace
- **Conversation search**: full-text search across all history with jump-to-conversation results
- **Workspace file browser**: view everything the assistant has created (documents, exports, screenshots, uploads, knowledge)
- **Local-first persistence**: conversations and messages stored in SQLite on the device
- **Sandboxed workspace**: all file tools are confined to an app-managed workspace directory with path-escape protection
- **Privacy**: no telemetry, no analytics; settings and keys stay on the device

## Development

Requires Node 22+, pnpm, and Rust 1.87+.

Linux builds of the Tauri app additionally need the standard Tauri system
dependencies (see the [Tauri prerequisites](https://tauri.app/start/prerequisites/)):
`libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libglib2.0-dev`, `libsoup-3.0-dev`,
`libjavascriptcoregtk-4.1-dev`, `librsvg2-dev`, and `pkg-config`.

```bash
pnpm install
pnpm test          # frontend unit tests (vitest)
pnpm build         # typecheck + production build
pnpm --filter ai-executive-os-desktop tauri dev   # run the desktop app
pnpm --filter ai-executive-os-desktop tauri build # build installers
```

Rust unit tests: `cargo test` from `apps/desktop/src-tauri`.

## Your own local model

Train your private executive-assistant model on an 8 GB GPU with the
pipeline in [`model-training/`](model-training/README.md): a tested dataset
generator (the app's exact tool-calling protocol), a QLoRA fine-tune of
Qwen2.5-3B-Instruct, GGUF export, and Ollama import — then select
`aeos-executive` as the model in settings for a fully offline, zero-cost
assistant.

## Structure

- `apps/desktop` — desktop application
  - `src/core` — provider, agent, tools, storage, and adapter modules (unit-tested)
  - `src-tauri` — Rust backend commands and plugins
- `model-training/` — local-model fine-tuning pipeline (dataset generator, QLoRA training, Ollama import)
- `docs/` — architecture, planning documents, and ADRs

## Quality

- 119 vitest tests (core, providers, tools, agent, knowledge, vision, approval gate, MCP, UI smoke) — all passing
- 17 Rust unit tests (path scoping, shell, computer control, MCP against a real mock server) — all passing
- CI on every PR: frontend test/typecheck/build + full Rust build and test
- Release pipeline: `v*` tags build installers for macOS (ARM + Intel), Linux, and Windows

## Security notes

- The app enforces a strict CSP (see `tauri.conf.json`).
- File tools cannot escape the workspace directory (enforced in Rust, unit-tested).
- LLM API keys are stored in the OS keychain (macOS Keychain, Windows Credential Manager, Linux Secret Service) — never in plain files.
