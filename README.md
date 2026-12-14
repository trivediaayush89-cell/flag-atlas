# FlagAtlas

Clean, ad-free web app for learning and quizzing all **197 sovereign country flags** of the world.

## Features

- **Instant Auto-Detection**: Type any country name (including standard aliases and accent-insensitive spelling) without pressing `Enter`—matches automatically and advances to the next flag.
- **Navigation & Upcoming Queue**:
  - Switch flags anytime with `ArrowLeft` / `ArrowRight` or the on-screen `Previous` / `Next` buttons beside the main flag.
  - Shows up to 7 upcoming flags directly beneath the active flag during the first pass, then automatically expands to show all remaining unanswered flags once every flag has been cycled through.
- **Alt-Key Hints**: Press `Alt` (or click the `Hint` button) to insert hints directly into the answer box based on mode:
  - **Quiz Easy (`25m`)**: up to 3 letter hints per flag.
  - **Quiz Medium (`18m`, default)**: 1 first-letter hint per flag.
  - **Quiz Hard (`12m`) & Speedrun (`8m`)**: no hints allowed.
  - **Practice Mode**: progressive letter reveals without auto-solving, plus a `Reveal` button.
- **Quiz Mode**: All 197 flags against a countdown timer across four difficulties:
  - `Easy` (`25m`), `Medium` (`18m`, default), `Hard` (`12m`), `Speedrun` (`8m`).
- **Practice Mode**: Untimed sessions for the whole **Globe (197)** or by continent (**Africa 54**, **Asia 49**, **Europe 45**, **North America 23**, **South America 12**, **Oceania 14**), plus **Practice Missed** after any run.
- **Multiplayer Battles (No Sign-In)**:
  - Host a lobby (`2`, `3–5`, `6–8`, `9–10` players) with a unique 4-letter alphabetical code and one-click shareable invite link (`/?join=CODE`).
  - Host chooses any single, multiple, or all continents plus match timer; all hints are disabled and scores auto-submit when time expires (or finish early via **Finish** → **Confirm Finish?**).
  - Guests join via shared link or 4-letter code with a moderated display name (no slurs or profanity).
  - Immediate disconnect cleanup, automatic host ownership transfer mid-match, automatic empty-lobby termination, and live visibility-aware toast announcements across lobby, match, and results screens.
- **Guessed Flags Log**: Left-edge 6-dot notch aligned with the main flag smoothly slides open a rounded floating panel showing tiny flag thumbnails and country names as you guess them, sortable by Most Recent or A–Z.
- **Themes & UI**: 5 curated Light palettes and 5 Dark palettes paired with a subtle architectural dot-grid backdrop, **Time's Up!** summary overlays, and slide-over Live Standings drawer in multiplayer.

## Setup & Commands

`npm install` automatically syncs the 199 flag SVGs from `flag-icons` into `public/flags/` via `postinstall`.

```bash
npm install
npm run dev:full   # Starts Vite UI (5173) + WebSocket multiplayer server (8787)
```

You can also run `npm run dev` (solo client), `npm run server` (Node WebSocket server), `npm run worker:dev` (local Cloudflare Worker + Durable Objects on `8788`), and `npm run sync-flags` anytime.

### Verification Commands

```bash
npm run typecheck
npm test
npm run build
```

### Cloudflare Production Deployment (Workers + Durable Objects)

Multiplayer rooms run globally on Cloudflare Workers + SQLite-backed Durable Objects with WebSocket Hibernation (`worker/index.ts` & `worker/flagRoom.ts`):

```bash
npx wrangler login
npm run worker:deploy
```

Copy the deployed Worker URL (for example `https://flag-atlas-mp.<your-subdomain>.workers.dev`) into Cloudflare Pages (**Settings → Environment variables**) as `VITE_WS_URL` (supporting `wss://` or `https://`), then redeploy your Cloudflare Pages site.
