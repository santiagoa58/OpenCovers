# Floor Layouts Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Staff keep several layouts of the room, switch or schedule them by date and hours, and every part of OpenCovers follows the one that is on.

**Architecture:** A layout is stored as differences from the normal plan. One pure module answers "which units, with how many seats, for this stretch of time"; a unit is a table or a join. Reservations keep holding real table ids, so the exclusion constraint is untouched. Every reader of tables goes through that module.

**Tech Stack:** Hono, Drizzle, PostgreSQL, zod; React, TanStack Query, zustand, shadcn/ui; Vercel AI SDK. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-floor-layouts-design.md`

## Global Constraints

- Contract, conformance cases and ADR-0032 land before the code they describe.
- Admin and Can edit write layouts, through a staff session; a key gets `forbidden`. View only reads.
- The normal floor plan stays admin only.
- A venue with no layouts gets the same answers as before, byte for byte.
- One transaction decides availability and booking. Layout writes take `lockPlanner`, then the layout book row `FOR UPDATE`. A write that names tables reads the book row `FOR SHARE`.
- Every staff-app string in English and Spanish, per `apps/web/src/i18n/README.md`. "Save changes", never "apply" outside assistant cards. Phone first, 390 px, light and dark.
- Every change is followed by one message with what is true now, until when, and Undo. What is left to do comes with its button. Red only for problems, amber for to do.
- No lint exemptions, no formatting of existing files.

## Review Focus

- Rain for tonight while Winter is on "until I change it": Winter is on again tomorrow. (Task 1)
- A booking at 18:00 for two hours with the terrace closing at 19:00: no terrace table. (Task 1, 3)
- A lunch party on T1 while dinner joins T1+T2 from an overlapping time: the join is not free. (Task 3)
- A venue open until 01:00: "rest of today" at 00:30 ends at 01:00, not 24 hours later. (Task 1)
- Two people change the layouts at once: the second is told, loses nothing, and overwrites nothing. (Task 2, 6)

## Interfaces shared by all tasks

`apps/api/src/lib/layout-room.ts` (pure, no database):

```ts
interface LayoutChanges {
  closed: string[];                                   // table ids
  extra: string[];                                    // ids of extra tables this layout puts out
  joins: { tables: string[]; seats: number }[];       // 2 or more tables each, no table twice
  moved: { id: string; x: number; y: number; rotation: number }[];
}
interface Layout { id: string; name: string; changes: LayoutChanges }
interface LayoutSchedule { id: string; layoutId: string; from: string | null; until: string | null; days: number[]; start: string | null; end: string | null } // dates inclusive; start and end both set or both null
interface LayoutChoice { id: string; layoutId: string | null; changes: LayoutChanges | null; startsAt: Date; endsAt: Date | null; by: string; madeAt: Date }
interface LayoutBook { tables: RoomTable[]; layouts: Layout[]; schedules: LayoutSchedule[]; choices: LayoutChoice[]; services: ServiceHours[]; timezone: string }
interface Unit { id: string; members: string[]; name: string; seats: number; zone: string }
interface LayoutOn { layoutId: string | null; changes: LayoutChanges; reason: "choice" | "schedule" | "normal"; choiceId?: string; scheduleId?: string; startsAt: Date | null; endsAt: Date | null }

dayBounds(services, date, timezone): { start: Date; end: Date }   // a day lasts until its last hours close, also after midnight
layoutAt(book, at: Date): LayoutOn
unitsDuring(book, startsAt: Date, endsAt: Date): Unit[]           // usable for the whole stretch; seats are the smallest of it
whyUnavailable(book, tableIds, startsAt, endsAt): { id: string; reason: "closed" | "joined"; with?: string[]; until: Date | null }[]
seatsOf(units, tableIds): number | null                           // null when the ids are not a union of units
```

A choice with `layoutId` null and `changes` null is Normal. `changes` set means changes for now, with `layoutId` the layout they started from.

Storage: `floor_layout_books` (venueId PK, version, layouts jsonb, schedules jsonb in priority order, undo jsonb), `floor_layout_choices` (venueId, id, layoutId, changes, startsAt, endsAt, by, madeAt), and `tables.layout_only boolean default false` for extra tables.

Routes, all under `/v1/venues/{venueId}`; every write carries `expectedVersion` and answers the whole `LayoutsView`:

| Route | Does |
| --- | --- |
| `GET /layouts` | `LayoutsView`: version, layouts, schedules, extraTables, choices not ended, `now` (with the name, reason, until, by), `needTable` (booked parties without a usable table, by date), `undo` (whether the last change can be undone, and whose it is) |
| `PUT /layouts` | Replaces layouts, schedules and extra tables |
| `POST /layouts/choices` | `{ layoutId, changes?, when }`, `when` is `{ now: true, until: "today" \| "HH:MM" \| null }` or `{ date, start?, end? }` |
| `DELETE /layouts/choices/{id}` | Ends it now, or drops it when it has not begun |
| `POST /layouts/undo` | Restores what the last change replaced |

`dryRun: true` on the two main writes answers the view the write would leave, and writes nothing.

New error codes: `table_unavailable` (409, `details.tables` from `whyUnavailable` with names), `layouts_changed` (409, `details.by`).

---

### Task 1: Contract, ADR and the pure layout module

**Files:** Create `docs/adr/0032-floor-layouts.md`, `apps/api/src/lib/layout-room.ts`, `apps/api/test/layout-room.test.ts`. Modify `docs/contract/{openapi.yaml,conformance.md,conformance-status.md}` (cases C87 layouts, C88 the layout that is on, C89 tables outside it), `apps/api/src/lib/errors.ts`.

- [ ] Write the failing tests: normal when nothing is set; closed table missing; join is one unit with its seats; extra table present only in its layout; a window crossing a change keeps only what both sides have, with the smaller seats; bounded choice over open choice over schedule over normal; newest bounded choice wins; first schedule in the list wins; a choice that ends gives way to the open one; hours past midnight belong to the date they start; `dayBounds` with a service until 01:00; a join whose member is gone is ignored; daylight-saving days.
- [ ] Run `pnpm --filter @opencovers/api test layout-room`: fails. Implement. Run: passes.
- [ ] Commit `feat(api): work out which layout is on and which tables it offers`.

### Task 2: Storage and routes

**Files:** Modify `apps/api/src/db/schema.ts`; generate the migration; create `apps/api/src/lib/layouts.ts`, `apps/api/src/http/layout-routes.ts`, `apps/api/test/layouts.test.ts`; modify `app.ts`, `catalog.ts` (`listTables` marks extra tables `layoutOnly`; the normal-plan routes refuse them; removing a table drops it from every layout).

**Produces:** `loadBook(exec, venueId, { lock?: "share" | "update" }): Promise<LayoutBook & { version: number }>`, `layoutsView(exec, venueId, now)`.

- [ ] Tests: roles and keys; version conflict names who; unknown table, double join member and one-table join refused; dry run writes nothing and counts the parties that need a table by date; a choice from now ends the bounded one that is on and leaves planned and open ones; undo restores exactly and only once; an extra table that is held cannot be removed (`table_in_use`); another venue gets `venue_not_found`; removing a normal table tidies layouts.
- [ ] Implement, pass, commit `feat(api): keep, schedule and switch floor layouts`.

### Task 3: The engine follows the layout

**Files:** Modify `reservations.ts` (`tableReasons`, `fitTables`, `loadRoom`, `reasonsIn`, create with named tables, `guestTables`, `modifyReservation`, `getTableAvailability`, `getFloorPlan`, `getPacing`), `online-booking.ts` zones, `table-pick.ts` callers; create `apps/api/test/layouts-engine.test.ts`.

**Produces:** availability rows gain `unavailable?: { reason, with?, until }` and `joined?: { tables, seats }`; floor tables gain `closed?: true`, `joined?`, `layoutOnly?`, `needsTable?` on the party.

- [ ] Tests, through HTTP: auto-assign, explicit table, walk-in, online times, zones, days and explain never offer a closed table; a join is booked whole and holds both tables; a part of a join is refused with `table_unavailable` and the reason; time, date or bigger party on a closed table is refused, and cancel, note, smaller party, seat and finish are not; guest growth picks an open table; pacing seats follow the layout; a switch racing a booking never leaves a new booking on a closed table; no layouts gives the old answers.
- [ ] Implement, run the whole API suite, commit `feat(api): bookings, free times and the floor use the layout that is on`.

### Task 4: The seating plan follows the layout

**Files:** Modify `seating-check.ts`, `seating-fixes.ts`, `seating-suggest.ts`, `seating-plan.ts` and their tests.

Search works on units. Two units that share a table conflict. Parties at the same moment always see the same layout, so units offered to them are either the same or share nothing.

- [ ] Tests: new problem `table_unavailable` (`tables`, `reason`) for a booked party on a closed table, also untouched; its fixes; suggest resettles everyone after the terrace closes; a party that asked for a zone with no usable table gets another and its answer carries `zoneMissed: "Terrace"`; a join is suggested whole; apply refuses a closed table by name; the existing suites still pass unchanged.
- [ ] Implement, commit `feat(api): the seating plan resettles parties a layout leaves without a table`.

### Task 5: Floor screen: which layout, switch, undo

**Files:** Modify `apps/web/src/lib/api.ts`, `components/floor/{floor-view,floor-room,floor-canvas,floor-table-card}.tsx`; create `hooks/use-layouts.ts`, `components/layouts/{layout-bar,layout-sheet,layout-words}.tsx` with tests, `i18n/catalog/layouts.ts`.

- [ ] Bar: name, why and until when, who. Amber line with "Find tables" when parties need one. Sheet: choose, how long (rest of today preselected), who would need a table, one button "Use Rain". After: message with Undo. Closed tables faded and labelled; a join drawn as one with its seats.
- [ ] Tests for each message, view only, failure, the conflict of two people; commit.

### Task 6: Layout editor, also for changes just for now

**Files:** Create `components/layouts/{layout-editor,layout-editor-store,extra-table-dialog}.tsx` with tests.

- [ ] Tap a table, then Close or Open, Join, Move; Edit on an extra table or a join; Add a table. Undo of each step, leaving asks first, a failed save keeps the work, a conflict offers the latest and keeps the work. Commit.

### Task 7: Schedules and Settings

**Files:** Create `components/layouts/{layout-list,schedule-form}.tsx`; modify `components/setup/setup-view.tsx`, `settings-index.ts`.

- [ ] List with when each applies; add, change, reorder, delete with Undo; saving says what it replaces and when. Commit.

### Task 8: Everywhere tables are picked or named

**Files:** The reservation and walk-in forms, `move-dialog.tsx`, agenda rows, `components/seating-plan/*`, `lib/error-message.ts`.

- [ ] Closed tables are shown as closed with the reason and cannot be picked; a join is picked as one; agenda marks "Needs a new table" with its fix; the plan words `table_unavailable` and "asked for Terrace"; `table_unavailable` and `layouts_changed` read as sentences. Commit.

### Task 9: The assistant

**Files:** Create `apps/api/src/lib/assistant/layout-tools.ts`; modify `tools.ts`, `prompt.ts`, `views.ts`; web cards in `components/assistant/`.

- [ ] Tools: read layouts; propose a switch, a layout, a schedule, changes for now, going back. Cards show tables, dates and the parties that need a table; Undo after. Tests, then conversations with a real model, the rain request first. Commit.

### Task 10: Review and proof

- [ ] Independent review of the whole branch; fix every finding.
- [ ] API, web, widget and MCP suites, typecheck, build, lint, publication check.
- [ ] Walk the rain request in the browser: phone and desktop, light and dark, English and Spanish; judge the screenshots. Push.
