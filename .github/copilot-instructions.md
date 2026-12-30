# PocketTogether — Copilot Instructions

## Project Overview

**PocketTogether** is a Local-First, Offline-First Personal Finance PWA.
- **Framework**: Next.js 16 (App Router), React 19, TypeScript
- **Local DB**: PouchDB (IndexedDB via `pouchdb-adapter-idb`) — the single source of truth
- **Auth**: Clerk (`@clerk/nextjs`)
- **Styling**: Tailwind CSS v4, Framer Motion
- **PWA**: `@serwist/next`

> For full development procedures, design rules, and data model references, load the `pockettogether-dev` skill.

---

## Architecture Rules (Always Apply)

- **No REST calls for local data.** All CRUD goes through service singletons in `frontend/lib/localdb-services.ts`. The backend is optional backup only.
- **All documents are scoped by `householdId`.** Every query must filter by it.
- **Transactions have side effects.** `transactionService.create/update/delete` automatically maintains `Account.balance` and `CreditCard.outstanding`. Never update balances directly in the UI.
- **Build must use `--webpack`**: `next dev -p 3010 --webpack` / `next build --webpack` (required for PouchDB compatibility).
- **All features must work offline.** Never gate core UI on network availability.

---

## Design System Rules (Always Apply)

| Rule | Correct | Wrong |
|------|---------|-------|
| Page background | `bg-black` / `#000000` | `bg-gray-900` |
| Card / surface | `bg-[#1c1c1e]/80 backdrop-blur-xl border border-white/5 rounded-3xl` | Solid `bg-[#18181b]` without blur |
| Primary gradient | `from-blue-500 to-purple-600` | `from-purple-600 to-pink-600` |
| Inputs | `bg-white/5 border-white/10` | `bg-gray-900 border-gray-700` |
| Modals | `bg-[#1c1c1e]` | `bg-gray-800` |
| Currency/numbers | `font-mono` | `font-sans` |
| Icons | `lucide-react` only, `w-5 h-5`, stroke-width 2 | Any other icon library |
| Container radius | `rounded-3xl` (outer), `rounded-2xl` (inner) | `rounded-xl` on large containers |

---

## Key File Map

| What | Where |
|------|-------|
| TypeScript interfaces | `frontend/lib/db-types.ts` |
| Service layer (CRUD) | `frontend/lib/localdb-services.ts` |
| PouchDB setup & schemas | `frontend/lib/pouchdb.ts` |
| Analytics calculations | `frontend/lib/analytics.ts` |
| EMI / financial math | `frontend/lib/financial-math.ts` |
| Encryption (AES-256-GCM) | `frontend/lib/encryption.ts` |
| Framer Motion presets | `frontend/lib/motion.ts` |
| Report generators | `frontend/lib/reports/` |
| Service worker source | `frontend/app/sw.ts` |

## graphify

For any question about this repo's architecture, structure, components, or how to add/modify/find
code, your first action should be `graphify query "<question>"` when `graphify-out/graph.json`
exists. Use `graphify path "<A>" "<B>"` for relationship questions and `graphify explain "<concept>"`
for focused-concept questions. These return a scoped subgraph, usually much smaller than the full
report or raw grep output.

Triggers: "how do I…", "where is…", "what does … do", "add/modify a <component>",
"explain the architecture", or anything that depends on how files or classes relate.

If `graphify-out/wiki/index.md` exists, use it for broad navigation. Read `graphify-out/GRAPH_REPORT.md`
only for broad architecture review or when query/path/explain do not surface enough context. Only read
source files when (a) modifying/debugging specific code, (b) the graph lacks the needed detail, or
(c) the graph is missing or stale.

Type `/graphify` in Copilot Chat to build or update the graph.
