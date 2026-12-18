# CLAUDE.md

Guidance for Claude Code (and any contributor) working in this repository.

## What this is
OpenCovers is an open-source reservation engine for restaurants: availability, bookings, tables and a signed event feed, exposed through an HTTP API and an MCP server. PostgreSQL enforces the no-double-booking rule. Status: pre-alpha. License: Apache-2.0. The project name is provisional (brand review pending, see `docs/cmo-brief.md` §12).

## Setup and commands
Needs Node.js 22.9+ (`.nvmrc` pins 22; the API's optional `.env` loading needs 22.9), pnpm (pinned by `packageManager`, enable with `corepack enable`) and Docker.

```sh
docker compose up -d     # PostgreSQL 16 with `opencovers` (dev) and `opencovers_test` (tests)
pnpm install
pnpm db:migrate          # apply the schema to the dev database
pnpm dev                 # API :3000 · staff app :5173
pnpm test                # integration tests against opencovers_test
pnpm typecheck
pnpm build               # builds apps/web and apps/widget (the API and MCP run from source)
```

Single package: `pnpm --filter @opencovers/api test`, `pnpm --filter @opencovers/web dev`.
Other root scripts: `db:up`, `db:down`, `db:generate` (new Drizzle migration), `check:publication`.
Environment variables are documented in `.env.example`; local development needs none.

## Architecture
pnpm workspace (`apps/*`, `packages/*`):

| Path | What | Stack |
| --- | --- | --- |
| `apps/api` | The engine and HTTP API (`/v1`, auth under `/api`) | Node, Hono, Drizzle, PostgreSQL, Better Auth |
| `apps/web` | Staff app (live floor plan, agenda, availability, waitlist, setup, assistant) | React, Tailwind, shadcn/ui, TanStack Query, Vercel AI SDK |
| `apps/widget` | Guest booking widget; the API writes its page at `/w/{bookingKey}` and serves the build | React, Tailwind, Vite |
| `apps/mcp` | MCP server, 19 tools over stdio, wraps the HTTP API | `@modelcontextprotocol/sdk` |
| `docs/` | Contract (`docs/contract`), ADRs, requirements, brand kit (`docs/brand`) | Markdown, OpenAPI |

The staff app dev server proxies `/api`, `/v1` and `/w` to the API on :3000, so the widget opens at `http://localhost:5173/w/{bookingKey}` (development only; production serves it from `WIDGET_ADDRESS`). Production runs through `compose.prod.yaml` (db + api + Caddy serving the web build); see `docs/deploy.md`.

## Design rules (do not weaken)
- One transaction decides availability and booking.
- The database enforces no-overlap (a GiST exclusion constraint). Application code does not.
- Every write carries an idempotency key and produces a monotonic version.
- A venue's data is isolated: a request for another venue returns not found.
- Store the minimum guest data a booking needs. Erasure returns counts and keeps hashes, not personal values.
- The contract and the conformance cases come before the implementation.

## Conventions
- Conventional Commits: `feat:`, `fix:`, `docs:`, `test:`, `chore:`. One flag (scoped task) per pull request, small diffs, tests with behavior changes.
- A change to the contract needs `docs/contract/openapi.yaml`, `docs/contract/conformance.md` and `conformance-status.md` updated together.
- Decisions that change architecture, contract or security go in `docs/adr/` (start from `TEMPLATE.md`).
- TypeScript strict, ESM (`"type": "module"`). LF line endings (`.gitattributes`), 2-space indent (`.editorconfig`).
- Public docs (README, CONTRIBUTING, contract) are in English. The staff app speaks English and Spanish: every visible string lives in `apps/web/src/i18n/catalog/` in both. Read `apps/web/src/i18n/README.md` before writing one: it holds the style and the words to use.
- The staff app is phone-first: check a new screen at 390 px wide, in the light and the dark palette, before it ships.

## External services
<!-- TODO(claude-md): CI is described as typecheck and tests, but ci.yml also lints and, on push to main with OPENCOVERS_CLOUD_RUN_ENABLED set, deploys to Cloud Run (migrate job, Neon database, Secret Manager). That deploy path and its secrets are not listed under External services. Add them. -->
- GitHub: source of truth and CI (`.github/workflows/ci.yml`: typecheck + tests against a Postgres service).
- The public website (opencovers.dev) and the hosted demo are no longer in this repository: the refactor of November 2026 removed `apps/site`, its deploy workflow and `apps/api/src/demo`. The legal values of the site's privacy page (tax id, address) are still never written in this repository.
- Resend sends confirmation emails (optional; off until `RESEND_API_KEY` is set).
- The Vercel AI Gateway runs the model of the staff app's assistant (optional; off until the API has `AI_GATEWAY_API_KEY` or, when Vercel runs it, its OIDC token; `ASSISTANT_MODEL` can prefer an eligible default). The model picker offers a fixed list (`ASSISTANT_MODELS` in `apps/api/src/lib/assistant/catalog.ts`, GPT-6.1 Terra first and the default); it is plain code, not read from the Gateway, so a retired model is replaced there by hand; see ADR-0027. Tools omit guest contact details. Staff attachments are sent as supplied.

## Do not touch / be careful
- Never commit `.env*` (only `*.example`), keys, tokens or guest data.
- `apps/api/migrations/` is generated by Drizzle (`pnpm db:generate`). Do not hand-edit applied migrations.
- `docs/contract/` is the source of truth; change it deliberately, not as a side effect.
- `pnpm test` wipes `opencovers_test`. Never point `TEST_DATABASE_URL` at data you care about.
- Local-only, git-ignored tooling lives in `.opencode/`, `opencode.json`, `.audit/` and `.taste-skill/`. Do not commit them.

## Brand assets
`node docs/brand/build.mjs` regenerates the logo, favicons and social images in `docs/brand/` (needs Chrome or Chromium; set `CHROME=` if it is not found), and the copies it writes to `docs/logo.*` and `apps/web/public/` (`favicon.svg`, `apple-touch-icon.png`, `email-logo.png`). Edit the script, not the generated files. The staff app draws the mark in `apps/web/src/components/brand/brand-mark.tsx`; a test keeps its paths equal to `docs/brand/svg/mark.svg`.
