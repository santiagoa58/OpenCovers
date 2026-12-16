# Seating plan implementation plan

> **For agentic workers:** execute task by task (superpowers:executing-plans). Steps use checkbox (`- [ ]`) syntax.

**Goal:** A worksheet for one day where staff add parties, move tables and settle every problem, and nothing is real until Apply.

**Architecture:** The engine calculates (a read-only check route with fixes and a suggestion) and applies (the existing route, grown). The browser holds the draft. The assistant edits the same draft through client tools.

**Tech stack:** Hono, Drizzle, PostgreSQL, zod; React, TanStack Query, Vercel AI SDK.

**Spec:** `docs/superpowers/specs/2026-12-15-seating-plan-design.md`

## Global constraints

- No database change. No new dependency. No parser of lists written by us.
- The exclusion constraint has the last word; one transaction and one idempotency key per applied plan.
- Contract, conformance and conformance-status change together. The decision is ADR-0031 (0030 was taken after the design was written).
- Every visible string in English and Spanish. Usable at 390 px, light and dark.
- A guest is emailed only when their date, time or party size changed, or they are new or cancelled.
- The check never uses a clock or a random value to choose an answer.

## Decisions the spec left open

- **Picking tables** moves to `lib/table-pick.ts` (fewest tables, fewest spare seats, then names) and replaces `pickCombination`, whose search is exponential when the free seats cannot cover the party.
- **Suggestion:** a repair pass finds a good answer, then branch and bound proves or improves it inside a fixed step budget (a count of steps, never of time). `complete` is true only when the search finished.
- **Seat first** (the owner, 2026-12-16): `biggest_groups` by default, `most_guests` or `most_parties`, chosen in the worksheet, sent with each suggestion and kept in the draft.
- **Overbooking:** check and apply use one rule: a party without a table fits when its guests plus those of every overlapping party without a table are within the ceiling.
- **Created ids** derive from venue, key and `clientId`, so a repeat of the same request can name what the first one created.
- **`venue_not_enabled`** (ADR-0030) holds for parties a plan creates with an API key.
- **Lead time** and the other time rules bind a party whose time changes and a new party, never a table or stay change.

## Review focus

1. A colleague cancels or changes a party while it is in a draft: marked, never silently overwritten.
2. A party that crosses midnight, or yesterday's late party still at a table: the table counts as taken.
3. A repeated Apply after a lost answer: the same created ids, no second email.
4. A swap (A to B's table, B to A's) inside one plan, with a stay change that only fits after both.
5. Local storage unavailable, full or holding a corrupt draft: the worksheet works, without keeping the draft.

## Tasks

### 1. Contract
Files: `docs/adr/0031-seating-plan.md`, `docs/contract/{openapi.yaml,conformance.md,conformance-status.md}`.
- [ ] ADR-0031; both routes in OpenAPI; C83 (check and suggestion), C84 (apply), C85 (who is emailed).

### 2. Table picking and the check
Files: `apps/api/src/lib/{table-pick,seating-check,seating-fixes,seating-suggest}.ts`, route in `app.ts`, tests beside `apps/api/test/`.
Produces: `pickTables(free, size): string[] | null`; `checkSeatingPlan(db, venueId, input): Promise<CheckResult>`; `suggestTables(parties, tables, taken, seatFirst): { tables: Map<string, string[]>; complete: boolean }`.
- [ ] `pickTables` agrees with the old search on random rooms; a room of 60 tables that cannot seat the party answers at once.
- [ ] Every problem kind, every fix kind and their order; every fix, once applied, removes its problem.
- [ ] The suggestion equals brute force on small random days; request order never changes it; pinned and seated parties never move; a party with a valid table keeps one; 60 tables and 300 parties answer in under one second.

### 3. Apply and the email rule
Files: `apps/api/src/lib/{seating-plan,reservations}.ts`, `app.ts`.
Produces: `applySeatingPlan(...)` returning `changed`, `created`, `cancelled` with versions.
- [ ] Time, stay, create, cancel, empty tables; all or nothing; repeat returns the same answer; email only by the rule, on the modify route too.

### 4. Worksheet
Files: `apps/web/src/lib/{seating-draft,seating-draft-store}.ts`, `apps/web/src/components/seating-plan/*`, catalog `seating.ts`.
- [ ] Draft store (per venue and date; 7 days; past date; sign-out), undo and redo, problems and fixes, party sheet, add party, suggestion preview, review, apply, undo after apply.

### 5. Timeline and entry points
- [ ] Table rows against time, drag to another table, phone tab; Plan seating button on floor and agenda; unfinished-plan banner. The old dialog is removed.

### 6. Assistant client tools
- [ ] `openSeatingPlan`, `readSeatingPlan`, `editSeatingPlan`, `suggestSeatingPlan`, `reportGuestList`, declared on the server and answered by the app.

### 7. Add a list
- [ ] File, photo or text to the model, `reportGuestList` only, zero data retention, review table, failure states.

### 8. Verify
- [ ] Full test suite, typecheck, lint; the app driven in a browser at 390 px and desktop, both palettes, both languages; whole-branch review.
