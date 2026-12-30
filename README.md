<p align="center">
  <img src="new-icons/icon.png" width="120" height="120" alt="Genesis Chronicle" />
</p>

<h1 align="center">Genesis Chronicle</h1>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-green.svg" alt="License: MIT"></a>
  <img src="https://img.shields.io/badge/Tauri-2.7-24C8DB.svg" alt="Tauri 2.7">
  <img src="https://img.shields.io/badge/React-18-61DAFB.svg" alt="React 18">
  <img src="https://img.shields.io/badge/Rust-1.88+-DEA584.svg" alt="Rust 1.88+">
</p>

<p align="center">
  <a href="https://genesis-chronicle.zeabur.app/">Website</a> · <strong>English</strong> · <a href="README_zh_TW.md">繁體中文</a> · <a href="CHANGELOG.md">Changelog</a> · <a href="docs/">Docs</a>
</p>

A desktop app for writing Chinese light novels. It handles the parts around the writing — continuing a draft with AI, keeping characters consistent, generating illustrations, and exporting a finished EPUB or PDF — so the writing itself stays in one place.

> **"Your story deserves to be told well."**

## What it does

Most AI writing tools stop at generating text. That leaves you assembling a novel across a text editor, an image tool, and whatever converts your manuscript into something readable on an e-reader. Genesis Chronicle keeps all four in one desktop app.

The AI side is provider-agnostic. Ollama runs locally if you'd rather nothing leaves your machine; OpenAI, Gemini, Claude, and OpenRouter are there when you want the bigger models. Switching providers doesn't change how the app behaves — they all sit behind one trait in the Rust backend.

It's built on Tauri rather than Electron, which is why it ships at 55MB and idles under 150MB of RAM. That decision is covered further down.

## Features

| Feature | What it does |
|---------|--------------|
| **AI continuation** | Picks up at your cursor, knowing your characters, their relationships, your notes on the chapter, and how the previous one ended. It can read further back, up to a length you set |
| **Character lines and plot clues** | Puts everything one character says side by side, or flags likely conflicts and foreshadowing by common wording. You get the actual sentences and where they are. Runs on your machine; nothing goes to an AI |
| **Illustration generation** | New images start as drafts, and only the ones you approve go into the book. Styles: anime, realistic, fantasy, watercolor, and digital art, in color or as manga line art or a pencil sketch |
| **EPUB 3.0 export** | Slate.js content converted to XHTML with embedded Chinese fonts and generated covers |
| **PDF export** | Rendered through Chrome Headless, which sidesteps the Chinese font problems that broke three earlier implementations. Needs Google Chrome or Microsoft Edge installed |
| **Focus mode** | Full-screen writing with everything else faded out. No AI panels, no sidebars |
| **Genre templates** | Fantasy, campus romance, isekai, and sci-fi starters — each with world-building notes, character frames, and a plot outline. Or start blank |

## Architecture

```mermaid
flowchart LR
    subgraph Frontend["React + TypeScript"]
        UI[Components / Pages]
        Store[Redux Toolkit]
        API[api/tauri.ts]
        UI <--> Store
        UI --> API
    end

    subgraph Backend["Rust"]
        CMD[Commands]
        SVC[Services]
        DB[(SQLite v22)]
        CMD --> SVC
        CMD --> DB
    end

    subgraph Providers["AI Providers"]
        Ollama
        OpenAI
        Gemini
        Claude
        OpenRouter
    end

    API -->|Tauri IPC| CMD
    SVC --> Providers
```

Components reach the backend through `api/tauri.ts` — never `invoke()` directly. That layer logs every failed command and turns whatever the backend threw into a real `Error`, so bypassing it means bypassing error handling.

Full detail in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Tech Stack

| Technology | Purpose | Notes |
|------------|---------|-------|
| Tauri v2.7 | App shell | Version pinned exactly — see the note in [docs/TOOLING.md](docs/TOOLING.md) |
| Rust | Backend | Commands, AI providers, database access, export |
| React 18 + TypeScript | Frontend | Talks to the backend over Tauri IPC only |
| Redux Toolkit | State | All shared state goes through it |
| Slate.js | Editor | 2-second autosave, remounted per chapter |
| SQLite | Storage | Schema v22, separate dev and production databases |
| Tailwind CSS v4 | Styling | Design tokens rebuilt for v4 in 2.0.0 |
| Chrome Headless | PDF rendering | Uses the Chrome or Edge already on your machine. With neither, PDF export stops with an error; there is no fallback |

## Quick Start

### Install

**macOS**

Download the `.dmg` from the [latest release](https://github.com/tznthou/Otherworldly-Creation/releases/latest), open it, and drag the app to Applications.

**Windows** — download and run [the MSI installer](https://github.com/tznthou/Otherworldly-Creation/releases/latest).

### First five minutes

1. **New project** — on the dashboard, click 創世神模式 (Creator Mode). Pick a genre template or start blank
2. **Add an API key** — Settings → General → AI 服務與金鑰 (AI services and keys). Ollama needs no key; the rest do
3. **Write** — AI continuation is in the editor toolbar. The 劇情 (plot) and 角色 (character) buttons above the text help you check what you've written; illustration is in the left menu
4. **Export** — back on the dashboard, 次元物語・零式記錄 makes an EPUB and 絕對文書・完全具現化 makes a PDF

## Development

### Prerequisites

- Node.js 22 (other major versions are outside the supported range)
- Rust 1.88+
- Google Chrome or Microsoft Edge, if you want to export PDFs
- API keys for whichever providers you plan to use

### Setup

```bash
git clone https://github.com/tznthou/Otherworldly-Creation.git
cd Otherworldly-Creation
npm install

npm run dev              # full Tauri app
npm run dev:renderer     # frontend only, for UI work
```

This is a desktop app. `npm run dev:renderer` serves the UI in a browser, but anything touching the backend will fail there — Tauri IPC doesn't exist outside the app shell.

### Checks

```bash
npx tsc --noEmit                                    # types
npm run lint                                        # ESLint
cargo check --manifest-path src-tauri/Cargo.toml    # Rust
npm test                                            # Jest
```

### Build

```bash
npm run build                                       # production
cargo tauri build --target universal-apple-darwin   # macOS
cargo tauri build --target x86_64-pc-windows-msvc   # Windows
```

Release tooling — version syncing, code stats, pre-release checks — is documented in [docs/TOOLING.md](docs/TOOLING.md).

## Project Structure

```
Otherworldly-Creation/
├── src/renderer/src/       # React frontend
│   ├── api/                # Tauri IPC wrapper — the only way in
│   ├── components/         # UI, grouped by feature area
│   ├── pages/              # top-level pages
│   ├── hooks/              # shared React hooks
│   ├── services/           # frontend business logic
│   └── store/              # Redux Toolkit
├── src-tauri/src/          # Rust backend
│   ├── commands/           # Tauri commands
│   ├── services/           # AI providers, image generation, story prompts, keys, outbound HTTP
│   ├── database/           # models, migrations, connection
│   └── utils/              # data locations, safe file paths
├── docs/                   # architecture, tooling, testing
├── scripts/                # release automation
├── CHANGELOG.md            # English changelog
├── CHANGELOG_zh_TW.md      # Chinese changelog
├── README.md               # this file
└── README_zh_TW.md         # Chinese README
```

## Reflections

### Why this exists

The original scope fit in one sentence: write a novel, add a title page, end up with a real e-book. That was the whole idea.

I started before I knew enough to be intimidated by any of it. What followed looked nothing like the plan — Electron traded for Tauri inside five days, PDF rebuilt four times over, a month lost to a single Windows image path.

The detours turned out to be the interesting part.

### Design decisions

**Electron out, Tauri in — five days.** The project started on 2025-07-26 as an Electron app and got as far as v0.4.12. Three days after that tag, the Tauri migration began; two days later, v1.0.0 shipped with Electron entirely removed. The forcing function was memory: an editor that idles at 400MB is hard to justify for an app whose job is showing text. Tauri put it at 80–150MB. The cost was rewriting every IPC handler and losing the Electron ecosystem's convenience.

**PDF took four attempts.** printpdf, then lopdf, then a second pass at lopdf — each one worked until Chinese characters appeared. Embedding a CJK font meant shipping 7.1MB and still fighting the layout engine. The fourth attempt gave up on generating PDFs directly and rendered HTML through Chrome Headless instead. The browser already solved Chinese typography; there was no reason to solve it again. Roughly 2,000 lines of the earlier attempts were deleted.

**One trait for every AI provider.** Ollama, OpenAI, Gemini, Claude, and OpenRouter all implement the same Rust trait. Adding a provider means implementing that trait and registering it — no caller changes. It also means the local-only option isn't a second-class path; Ollama goes through the same code as everything else.

**API keys live in the system keychain and nowhere else.** That means Keychain on macOS and Credential Manager on Windows. The database holds a marker instead of the key and backups carry no keys, so you'll enter them again on a new computer. If the keychain isn't available, the app says it couldn't save the key; it never falls back to plaintext.

This starts with the release after 2.0.1. Up to and including 2.0.1, keys sat in the SQLite database as base64, which is an encoding, not protection. The first launch after updating moves them into the keychain and wipes the copy in the database. Backups you made earlier stay as they were: treat them like a file full of passwords, or replace those keys.

### What I learned

**Log the actual value.** Windows images were broken for nearly a month. SafeImage got rewritten, path handling got rewritten, `convertFileSrc` got audited — all of it guesswork. The fix took an hour once a detailed Windows log printed the real path: `uuid.jpg.jpg`. The database stored the filename with its extension, and the path builder appended `.jpg` unconditionally. Nothing about that was findable by reasoning; it needed one line of output.

**Version mismatches fail far from their cause.** v1.2.8 failed CI nine times in a row. The error messages pointed at the keyring dependency, the build command, the Tauri CLI install step — none of which were wrong. The Rust `tauri` crate was pinned while the NPM `@tauri-apps/*` packages had carets. Every Tauri package is now pinned exactly, with a comment in `Cargo.toml` explaining why.

**Automated cleanup breaks things quietly.** Removing ~1,000 `console.*` calls with scripts took 54 batches, and several of those batches were fixing what the previous batch broke — mangled `import` statements, duplicated `from` keywords. Mechanical refactors need the same review as hand-written changes.

## Contributing

Fork, branch, and open a PR. Before submitting:

```bash
npm run lint && npx tsc --noEmit && npm test
cargo check --manifest-path src-tauri/Cargo.toml
```

Rust code goes through `cargo fmt`. Commit messages follow conventional commits. Bugs and questions belong in [Issues](https://github.com/tznthou/Otherworldly-Creation/issues).

## License

[MIT](LICENSE). A Chinese translation of the license terms is available in [LICENSE_zh_TW.md](LICENSE_zh_TW.md) for reference; the English LICENSE file governs.

## Acknowledgments

Built on Tauri, React, Slate.js, and the Rust and TypeScript ecosystems around them. The AI side depends on Ollama, OpenAI, Google, Anthropic, and OpenRouter.
