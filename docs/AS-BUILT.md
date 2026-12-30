# As-Built Status (2026-01)

This document maps the original architecture plans (`docs/architecture/`) to
what is actually implemented in the codebase today. Where the plans and the
implementation differ, **this document is authoritative**.

## Implemented

| Plan area | As built | Where |
|---|---|---|
| Desktop app (Tauri + React) | ✅ Shipped | `apps/desktop` |
| Multi-provider LLM abstraction | ✅ OpenAI, Anthropic, Ollama + any OpenAI-compatible base URL | `src/core/providers.ts` |
| Agent engine (ReAct) | ✅ JSON protocol **plus** native function calling (OpenAI/Anthropic); JSON remains the local-model path | `src/core/agent.ts` |
| Tool system | ✅ Filesystem (workspace-scoped), shell (sandboxed), web search, web fetch with HTML→text cleaning, datetime, vision (screenshots to model) | `src/core/tools.ts`, `src/core/html.ts` |
| Computer control | ✅ Screenshot, mouse, keyboard, scroll — opt-in, **every action approval-gated** (once/always/deny) | `src-tauri/src/computer.rs` |
| Plugin system | ✅ **MCP stdio client implemented** (ADR-002 as planned): configure servers in settings, their tools register automatically as `mcp:server:tool` (JSON-RPC handshake, timeouts, offline-tolerant). Plus custom HTTP tools (user-defined and agent-created via `custom_tool_create`) | `src-tauri/src/mcp.rs`, `src/core/tools.ts` |
| Local-first storage | ✅ SQLite (conversations/messages) + workspace files; API key in the **OS keychain**, not the plan's later "credential module" | `src/core/storage.ts`, `src-tauri/src/lib.rs` |
| Memory | ✅ Beyond plan: knowledge base + goals/action plans + conversation distillation | `src/core/knowledge.ts`, `src/core/goals.ts`, `src/core/distill.ts` |
| Streaming | ✅ SSE for OpenAI/Anthropic/JSON mode | `src/core/providers.ts`, `src/core/sse.ts` |
| Security | ✅ Strict CSP, path/symlink escape protection, prompt-injection hardening, approval gates | `src-tauri/src/fs_scope.rs`, `src/core/agent.ts` |
| Local model training | ✅ Beyond plan: dataset generator + QLoRA pipeline for 8 GB GPUs → Ollama `aeos-executive` | `model-training/` |
| CI/release | ✅ PR CI (frontend/Rust/dataset) + 3-OS installer builds on tags | `.github/workflows/` |

## Not implemented (planned)

- Browser automation beyond `http_fetch` + `screen_capture` vision
- Voice mode, mobile apps, background/scheduled tasks

## Known limitations

- Release installers are unsigned until code-signing certificates are added
- Web search scrapes DuckDuckGo's HTML endpoint (fragile by nature)
- Computer-control behavior on a real desktop needs human verification
