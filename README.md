# SpaceForge Next

SpaceForge Next is a local-first, AI-native architectural design studio for creating and editing 3D building models in the browser, from the CLI, or through MCP agents. Model sites, buildings, levels, walls, slabs, roofs, openings, rooms, and furniture; bring 3D scans in as reference layers for scan-to-BIM workflows; and let **Spaceforge AI** or an MCP client read, edit, validate, and save the same scenes.

Built with React Three Fiber, Three.js r187 / WebGPU, Next.js 16, Bun, and Turborepo.

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![npm @pascal-app/core](https://img.shields.io/npm/v/@pascal-app/core?label=%40pascal-app%2Fcore)](https://www.npmjs.com/package/@pascal-app/core)
[![npm @pascal-app/viewer](https://img.shields.io/npm/v/@pascal-app/viewer?label=%40pascal-app%2Fviewer)](https://www.npmjs.com/package/@pascal-app/viewer)
[![npm @pascal-app/cli](https://img.shields.io/npm/v/@pascal-app/cli?label=%40pascal-app%2Fcli)](https://www.npmjs.com/package/@pascal-app/cli)

## Upstream and license

This repository is a complete rewrite of the original SpaceForge application (which itself built on [OpenPlan3D](https://github.com/laanlabs/openPlan3D), MIT). The rewritten codebase builds on the MIT-licensed [Pascal Editor](https://github.com/pascalorg/editor) (`pascalorg/editor`) monorepo and retains its package scopes (`@pascal-app/*`), architecture documentation in `wiki/` and `AGENTS.md`, and upstream MIT attribution in `LICENSE` and package-level licenses. The full original SpaceForge Git history remains available on `main` and `backup/pre-rewrite`.

## Start here

- **Run locally:** `bun install --frozen-lockfile` then `bun run dev` (http://localhost:3002). The dev server binds to `127.0.0.1` with `PASCAL_AUTH=loopback` and requires no sign-in.
- **Self-host:** one container with SQLite storage; see [SETUP.md](SETUP.md) and `Dockerfile` / `docker-compose.yml`.
- **Use Spaceforge AI:** configure a provider in `/settings` or via `/api/ai/settings`, then open the AI sidebar. Conversations are stored per project on the server.
- **Connect an MCP agent:** see [Connect an AI agent (MCP)](#connect-an-ai-agent-mcp).
- **Migrate from legacy SpaceForge:** see [Migration from legacy SpaceForge](#migration-from-legacy-spaceforge).

## Spaceforge AI

The built-in AI sidebar (`apps/editor/components/ai-chat-panel.tsx`, `apps/editor/lib/ai-chat-server.ts`) supports OpenAI-compatible and Anthropic providers. It exposes curated scene tools (including `design_brief`, `place_design`, and `validate_design`) through the same core operations used by the MCP server, normalizes JSON-encoded tool arguments, serializes concurrent tool calls with a per-session `runExclusive` mutex, and automatically reloads the scene on `live_sync_version_conflict`.

- `/api/ai/chat` — streaming chat and tool execution
- `/api/ai/history` — per-project chat history (with automatic `localStorage` migration)
- `/api/ai/settings`, `/api/ai/status`, `/api/ai/test` — provider configuration and diagnostics

## Connect an AI agent (MCP)

MCP is an open protocol that lets AI assistants call tools in other applications; the `@pascal-app/mcp` server gives an agent tools to inspect, edit, validate, and save building scenes.

- **Local (no account):** `@pascal-app/cli` runs an MCP service on your machine. Agents connect with `pascal mcp connect`; projects stay in `~/.pascal/data/pascal.db` and nothing is uploaded.
- **Hosted workspace:** `https://editor.pascal.app/api/mcp` works with a Pascal account or API key.
- **Agent skills:** `skills/pascal-3d` and `skills/architect`, with Claude, Cursor, Codex, Gemini, and ChatGPT plugin manifests in `.claude-plugin/`, `.cursor-plugin/`, `.codex-plugin/`, and `packaging/`.

## Features

- **2D floorplan and 3D editing:** walls, openings, rooms, stairs, slabs, roofs, columns, fences, landscaping, furniture, and procedural items, with snapping, guides, selection managers, layers, measurements, and undo/redo.
- **Plugin node definitions:** `@pascal-app/nodes` provides one folder per node kind and reusable renderers, recipes, and tests.
- **Viewer systems:** isolated renderers and systems in `@pascal-app/viewer` (WebGPU/WebGL, walkthrough mode, scan reference layers, construction reveal, shadows, sky/lighting, WebXR, perf probe panel).
- **Import/export:** scene snapshots, share links and embeds, GLB/USDZ export, IFC conversion (`apps/ifc-converter`), and PNG/PDF/SVG/DXF-style floorplan export tooling.
- **Localization:** Lingui i18n pipeline (`i18n/`, `lingui.config.ts`) with English source catalogs and community translations.
- **Desktop:** `desktop/` packages an Electron 35 Windows portable wrapper (`npm run build:win`).

## Authentication and hosting

Local loopback hosting is open by default: `PASCAL_AUTH=loopback` combined with a loopback `Host` header opens the editor without a login gate. For network-facing deployments, configure one of:

- `PASCAL_ADMIN_PASSWORD` — single-admin password with HMAC sessions, throttled login, and `/login` / `/setup` routes.
- `PASCAL_AUTH=proxy` — an upstream proxy performs authentication (`PASCAL_TRUSTED_PROXY_HOPS` sets how many proxies are trusted).
- `PASCAL_SCENE_API_TOKEN` — optional bearer token for agents and scripts calling `/api/scenes`.
- `PASCAL_SCENE_API_ORIGINS` — comma-separated allowed CORS origins.
- `PASCAL_PUBLIC_URL` — public origin used for mint and agent links.

A network host with no auth configuration is refused (`503` / `/setup`) rather than silently exposed. See `.env.example` and `SETUP.md`.

## Installation

Requirements: Bun 1.4+, Node.js `^22.23.4 || ^24.22.1 || >=26.12.1`.

```bash
bun install --frozen-lockfile
bun run dev            # http://127.0.0.1:3002
bun run check          # Biome lint/format
bun run check-types
bun test
bun run build
bun run ci             # full CI pipeline
```

Standalone production server:

```bash
cd apps/editor
PASCAL_PORTABLE_BUILD=1 bun run build
cd .next/standalone/apps/editor
NODE_ENV=production HOSTNAME=127.0.0.1 PORT=3002 PASCAL_DATA_DIR=~/.pascal/data node server.js
```

Desktop wrapper:

```bash
cd desktop
npm install
npm run build:win
```

## Migration from legacy SpaceForge

This is a **major architectural rewrite**: the legacy SvelteKit + Vite + Firebase app (`src/`, `vite.config.ts`, `firebase.json`, `apphosting.yaml`, `storage.rules`, `package-lock.json`, `start.bat`, `start-spaceforge.ps1`) is replaced by the Bun/Turborepo workspace on this branch.

1. Export your legacy designs as JSON from the old editor before switching branches. The original history and application remain available on `main` and `backup/pre-rewrite`.
2. Switch to this branch, run `bun install --frozen-lockfile`, and start with `bun run dev`.
3. Import the exported JSON via `/import` or restore it into the SQLite scene store (`PASCAL_DATA_DIR`, default `~/.pascal/data/pascal.db`).
4. Configure Spaceforge AI in `/settings` and (for network hosting) set `PASCAL_ADMIN_PASSWORD` or `PASCAL_AUTH=proxy`.

Internal package scopes (`@pascal-app/*`) and environment variable names (`PASCAL_*`) are preserved for saved-scene and workspace compatibility.

## Documentation

- `AGENTS.md`, `DECISIONS.md`, `CONTRIBUTING.md`, `SETUP.md`, `SECURITY.md`, `ASSETS.md` — repository governance, architecture decisions, setup, and security.
- `wiki/architecture/README.md` — on-demand architecture detail for packages, nodes, schemas, tools, rendering, and agent surfaces.
- `docs/architecture.md`, `docs/releasing.md` — build and release notes.
