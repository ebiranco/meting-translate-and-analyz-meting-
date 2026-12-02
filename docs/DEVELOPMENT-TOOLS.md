# Development tooling (skills, plugins, MCP, OpenVorld)

Everything on this page is **development-only**. None of it is imported by `apps/` or
`packages/`, and none of it is included in the Tauri bundle. The application must still run with
no network, no MCP servers, and no OpenVorld installed.

## 1. Skills

Project skills live in `.opencode/skills/<id>/SKILL.md` and are discovered automatically by
OpenCode.

| Skill | Path | Purpose |
|---|---|---|
| `dev-references` | `.opencode/skills/dev-references/SKILL.md` | Coding standards, layout, commands, review checklist. |
| `audio-routing` | `.opencode/skills/audio-routing/SKILL.md` | WASAPI, VoiceMeeter and VB-Cable capture/routing, feedback and latency. |
| `adapter-pattern` | `.opencode/skills/adapter-pattern/SKILL.md` | STT/translation/TTS/audio-router adapter design, lifecycle, tests. |

## 2. Plugins

Configured in `opencode.json` under `plugins` (OpenCode V2 field).

| Plugin | Version | Status | Notes |
|---|---|---|---|
| `@hueyexe/opencode-ensemble` | 0.21.5 | **Enabled** | Parallel agent teams, shared task board, worktrees. Requires Node.js >= 24 (this machine has 24.20.0). |
| `opencode-subagent-router` | 1.0.6 | **Not enabled** | V1-only plugin. OpenCode 2.x does not run V1 plugin implementations, so enabling it would only log a load failure. See "Model routing" below for the working replacement. |

### Model routing (working, native)

Per-agent model selection is declared in `opencode.json` under `agents`, which needs no plugin:

```jsonc
"agents": {
  "explore":  { "model": "opencode/nemotron-3.5-lightning-free" },
  "general":  { "model": "deepseek/deepseek-v4.1-flash" }
}
```

This sends cheap exploration to Nemotron and complex work to DeepSeek V4.1. To add more agents,
extend the same block. If `opencode-subagent-router` ships a V2 port, add its package to
`plugins` and remove the equivalent `agents` overrides.

## 3. MCP servers

Configured in `opencode.json` under `mcp.servers`.

| Name | Type | Command | Credentials | Status |
|---|---|---|---|---|
| `codebase-memory` | local | `npx -y codebase-memory-mcp` | none | Connected. Indexes the repo into a local knowledge graph. |
| `live-translate` | local | `npx -y live-translate-mcp` | `ANTHROPIC_API_KEY` | Connected. Whisper + Piper reference pipeline; translation text goes to Anthropic. |
| `vocalingo` | local | `npx -y vocalingo-mcp-server` | `DASHSCOPE_API_KEY` | Configured but `disabled`. Enable after setting the key. |

### Credentials

Put development keys in your shell or a local `.env` that is never committed:

```powershell
$env:ANTHROPIC_API_KEY = "..."
$env:DASHSCOPE_API_KEY = "..."
```

`vocalingo` is marked `"disabled": true` because it exits at startup without
`DASHSCOPE_API_KEY`. Remove that line after setting the key, then run `opencode mcp list` to
confirm it connects.

### Egress warning

`live-translate` sends **translated text** (not audio) to Anthropic. `vocalingo` sends text to
Alibaba DashScope. These are development references only. Do **not** wire either server into the
application's TTS path; production TTS stays local Piper by default, and cloud cloning remains
opt-in per `AGENTS.md`.

### Prerequisites

- `live-translate` needs `espeak-ng` for phonemisation and downloads Whisper/Piper models on
  first use into `~/.live-translate/`. Run its `health_check` tool to verify.
- `codebase-memory` downloads a native binary on first use (the 180 s startup timeout covers
  this).

## 4. OpenVorld (development monitoring only)

OpenVorld is an agent-harness dashboard. It is cloned into `tools/OpenVorld`, which is listed in
`.gitignore`, so it is never committed and never bundled.

### Launch

From the repository root:

```powershell
cd tools\OpenVorld
npm install          # first time only
npm run dev
```

Open the local URL that Vite prints (default `http://localhost:5185`). The engine listens on
`127.0.0.1:4329`.

If `npm install` was run with `ELECTRON_SKIP_BINARY_DOWNLOAD=1` (as on this machine), the browser
dashboard works but `npm run desktop` does not. Re-run a normal `npm install` to enable the
desktop shell.

### Workspace

OpenVorld stores its data outside the repository in `~/.openvorld` (never committed, never
inside the project folder it monitors). The git-ignored `tools/OpenVorld/.openvorld-dev.json`
only pins the ports:

```json
{ "port": 4329, "client_port": 5185 }
```

A vorld named **VoxLink** is pre-created with its project folder set to this repository root.
Open it from the startup screen; its crew works on the real files. If the vorld is missing,
create one in the UI and choose the repository root as the project folder.

> OpenVorld's Windows path guard rejects a folder directly under a drive root ("too broad").
> The pre-created vorld sets `project` to the repo root directly, which OpenVorld resolves
> without re-running that guard. Changing the project folder through the UI may refuse the
> drive-root path; edit `~/.openvorld/vorlds/voxlink/vorld.yaml` instead if needed.

### Isolation rules

- `tools/` is gitignored. Verify with `git check-ignore -v tools/OpenVorld`.
- No file under `apps/` or `packages/` may import from `tools/`.
- The Tauri build only bundles `apps/web/dist`; `tools/` is never referenced by
  `apps/desktop`.
- Delete `tools/` at any time without affecting the application.

## 5. Verification

```powershell
opencode mcp list          # MCP connection status
opencode plugin list       # installed plugins
git check-ignore -v tools/ # must report .gitignore
npm run check              # app still builds and tests without any of the above
```
