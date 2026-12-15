<p align="center">
  <img src="assets/logo.svg" alt="Pixel Office Logo" width="96" height="96" />
</p>

<h1 align="center">Pixel Office — Antigravity Plugin</h1>

<p align="center">
  A cozy <strong>Retro 16-bit Virtual Office</strong> plugin for <strong>Google Antigravity</strong> featuring 6 specialized IT AI roles, live passive telemetry hooks, an interactive MCP App side pane, and strict per-project isolation.
</p>

---

## Overview

Instead of tracking opaque background agent steps across plain text logs, **Pixel Office** turns your Antigravity workflow into a live 16-bit pixel-art studio right inside Antigravity's **Side Pane** or **Sidebar**.

You act as the **Office Owner**, assigning tasks while your 6 specialists coordinate, animate, walk across desks for handoffs, update tickets on the project whiteboard, and report back when QA passes.

## The 6 IT Specialist Roles

| Role ID | Character | Title | Focus |
| :--- | :--- | :--- | :--- |
| `pm` | **Mika** | Product Manager | Triages Owner commands, creates tickets, routes only the roles needed (*smart routing*), and reports results |
| `architect` | **Raka** | Research & Architect | Explores codebases, researches APIs/libraries, designs architecture & database schemas |
| `design` | **Sora** | UI / UX Design | Plans component hierarchy, layouts, visual flows, and styling tokens |
| `frontend` | **Kiko** | Frontend Dev | Implements UI components, client state, and API integration |
| `backend` | **Bima** | Backend & DB Dev | Builds API endpoints, business logic, auth, migrations, and queries |
| `qa` | **Tessa** | QA Engineer | Runs tests, linters, typechecks, and bounces bugs back to Dev (with loop guardrails) |

## Key Features

- **Retro 16-bit Pixel Art Studio (MCP App):** Warm wooden-floor office rendered on HTML5 Canvas with animated sprites (`idle`, `thinking`, `working`, `handoff` walking animation, `review`, `done`, `needs_owner`, `error`), sunlit drifting clouds, steaming coffee corner, blinking server rack, and live multi-line speech bubbles.
- **Unified All-in-One Dashboard:** View your **6-role team cards**, **project Kanban task board**, and **live activity log** together in a single scrollable view without switching tabs.
- **Strict Per-Project Isolation (Anti-Bias):** Office floors, tickets, agent states, and activity logs are automatically partitioned by `workspacePath`. Switching projects in Antigravity switches office floors so context never bleeds across projects.
- **Passive Live Telemetry Hooks:** Uses `SessionStart`, `PreInvocation`, `PostToolUse`, and `Stop` lifecycle hooks (`hooks.json`) to automatically animate the right specialist as Antigravity reads files, edits code, or runs tests—with zero interference in Antigravity's permission policies.
- **Owner Command Bar:** When opened in the Side Pane, send orders directly to `PM (Auto)` or any specific role right from inside the Pixel Office UI.
- **Instant Demo Mode:** Click **Demo** in the top bar to step through a 5-stage multi-agent handoff simulation right away.

---

## Requirements

- [Google Antigravity](https://antigravity.google)
- **Node.js 18+** and `npm`

---

## Installation

1. **Clone this repository into your Antigravity global plugins directory:**

   ```bash
   git clone https://github.com/LuckDay21/antigravity-pixel-office.git ~/.gemini/config/plugins/pixel-office
   ```

2. **Install the MCP server runtime dependencies:**

   ```bash
   cd ~/.gemini/config/plugins/pixel-office/server
   npm install --omit=dev
   ```

That's it! `ui/dist/app.html` is pre-built and bundled inside the repository, and Antigravity automatically discovers plugins placed in `~/.gemini/config/plugins/`.

---

## Usage

### Opening Pixel Office
- **Side Pane (Recommended):** Click the **`+`** button in Antigravity's right Side Pane and select **Pixel Office**. This enables the **Owner Command Bar** linked to your active project conversation.
- **Full-Page Sidebar:** Click **Pixel Office** in the left sidebar for a wide monitoring & whiteboard view across all your projects.
- **Via Chat:** Ask Antigravity directly, e.g.:
  - *"Open Pixel Office for this project"*
  - *"Build a login feature using the Pixel Office team from PM to QA"*

### Testing Animations
Click the **Demo** button in the top-right corner of Pixel Office repeatedly to watch a 5-stage simulation covering PM triage, Architect & Design work, Frontend/Backend handoffs, QA verification, and Owner review.

### Switching Projects
Leave the top-right workspace selector on **`Auto`** to automatically follow whichever Antigravity project you are working in, or manually pick any previously visited project floor. Click **Reset** to clear tickets and reset all characters on the current project floor.

---

## Development & Customization

If you want to customize the pixel art, character names, colors, or dashboard layout:

```bash
cd ~/.gemini/config/plugins/pixel-office/server
npm install
node ../ui/build.mjs
```

`ui/build.mjs` bundles `ui/src/main.js` + `@modelcontextprotocol/ext-apps` into a single CSP-safe HTML document at `ui/dist/app.html` and validates the output JavaScript syntax automatically. Simply close and reopen the Pixel Office panel in Antigravity to see your UI changes immediately.

### Repository Structure

```text
pixel-office/
├── plugin.json                 # Antigravity plugin manifest
├── mcp_config.json             # MCP server registration
├── hooks.json                  # Passive lifecycle telemetry hooks
├── assets/
│   └── logo.svg                # 16-bit plugin icon
├── skills/
│   └── pixel-office/
│       └── SKILL.md            # 6-role PM -> Specialist -> QA orchestration skill
├── server/
│   ├── package.json            # MCP SDK + Zod (+ esbuild for UI dev)
│   ├── index.mjs               # MCP server & MCP App resource provider
│   ├── store.mjs               # Atomic per-workspace JSON state store
│   └── hook-handler.mjs        # Passive hook -> role activity mapper
└── ui/
    ├── template.html           # Unified Pixel Office HTML/CSS shell
    ├── src/main.js             # 16-bit HTML5 Canvas renderer & MCP App client
    ├── build.mjs               # Single-file bundler + syntax verifier
    └── dist/app.html           # Pre-built self-contained MCP App UI
```

---

## License

MIT © [LuckDay21](https://github.com/LuckDay21)
