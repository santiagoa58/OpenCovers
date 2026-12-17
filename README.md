<div align="center">

<img src="docs/logo.png" alt="OpenCovers logo" width="120">

# OpenCovers

**The open-source reservations engine for restaurants — availability, bookings, tables, and the event feed, with an API and an MCP server.**

<sub>Pre-alpha: restaurant reservations, staff management, the booking widget, and an MCP server.</sub>

![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-22-339933?logo=node.js&logoColor=white)
![Hono](https://img.shields.io/badge/Hono-API-ff5b35)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-16-336791?logo=postgresql&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![Tailwind](https://img.shields.io/badge/Tailwind-v4-38BDF8?logo=tailwindcss&logoColor=white)
[![npm](https://img.shields.io/npm/v/@opencovers/mcp?label=npm%20%40opencovers%2Fmcp&color=cb3837)](https://www.npmjs.com/package/@opencovers/mcp)
![MCP](https://img.shields.io/badge/MCP-server-7c3aed)
![Status](https://img.shields.io/badge/status-pre--alpha-ffb020)
[![License](https://img.shields.io/badge/License-Apache_2.0-d97757)](LICENSE)
![PRs](https://img.shields.io/badge/PRs-welcome-38d591)

</div>

---

## Why

Most booking systems are tied to a CRM, a point-of-sale system, or a single vendor. A venue that changes its front end or its messaging provider risks losing its reservation book.

OpenCovers keeps the book independent. Any platform or AI agent reads availability, creates a booking, modifies it, or cancels it through the same contract — and the no-double-booking rule is enforced by the database, not by application code.

## Features

### 📅 Availability and booking

Read free time slots per service, create a booking against specific tables, and move, cancel, or seat it. Every write carries an idempotency key and a monotonic version.

### 🚫 No double bookings, guaranteed

A GiST exclusion constraint in PostgreSQL rejects overlapping table allocations. It holds for any number of concurrent writers — no application-level locking.

### 🔑 Humans and machines, both first-class

Staff sign in with Better Auth and get a per-venue role. Platforms and AI agents use scoped API keys (`read`/`write`) that a venue admin mints and revokes from the staff app. A key can add reservations only while the venue's **Let outside apps book** switch is on (Settings → Extras); it is off for a new venue.

### 🎛️ Control of the room and the book

An explicit overbooking ceiling per venue (default 0, enforced under a per-venue lock), a booking note of up to 500 characters, a reconfirmation status on each reservation, and a rule that a reservation cannot be seated without a table. An optional booking policy per venue limits how far ahead a guest can book, caps one guest's active bookings per day, and blocks dates. Each service runs on the weekdays you choose. The staff app has a pre-shift view for a service and date, and an endpoint explains why a slot is closed.

### 👥 Staff access you control

A venue admin invites staff, changes their roles, and removes members from the staff app, with the roles `read`, `write`, and `admin` applied to keys and sessions. Removing a member revokes the keys they made for the venue, and their sessions when they belong to no other venue. The Team screen shows an audit log of these changes. Sign-up is controlled with the `SIGNUP` setting, only the owner creates venues on closed instances, and sign-in, sign-up and invitation redemption are rate limited.

### 🤖 An MCP server

The 18-tool catalog (`reservation.*`, `waitlist.*`, `venue.*`) is exposed over stdio, so Claude, Cursor, and other MCP hosts can operate a venue directly. It is published on npm as [`@opencovers/mcp`](https://www.npmjs.com/package/@opencovers/mcp) and listed in the official MCP registry as `io.github.David-Cabeza/opencovers`. Run it with `npx -y @opencovers/mcp`. Every reservation and waitlist write tool except `reservation.erasure` takes an idempotency key, so an agent that retries after a timeout does not book twice. A repeated erasure erases nothing more. Each error tells the agent whether a retry can succeed.

### 🧭 The room, covered

Walk-ins, a waitlist, zones, and automatic table assignment. The engine seats guests now, holds them in a queue, and assigns tables so platforms and agents never think about floor plans. A waitlist entry is seated once, even when two requests try to seat it at the same time.

### 🙋 Guests

The engine keeps one guest record per venue, matched by normalized email or phone. The API lists and reads guests, and an admin merges and unmerges them with an audit trail. Through the API, an admin can also block a contact. The blocklist stores a keyed hash of the contact, and a new booking from that contact is refused with `booking_declined`. There is no guest screen in the staff app yet.

The staff app speaks Spanish and English, with light and dark palettes and five named colour themes (Ink is the default; the choice is kept on the device, under **Appearance**). A selector in the top bar (and on the sign-in screen) changes the language and the choice is kept in the browser; the first time it uses the browser's language when it is one of the two, and Spanish otherwise. The texts live in one catalog per area under `apps/web/src/i18n/`, see its README for how to add one.

### 🌐 Online booking (in progress)

A venue can take bookings on its own website ([ADR-0017](docs/adr/0017-booking-widget-and-self-service-link.md)). In **Settings → Online**, an admin turns it on, sets the online limits and the allowed sites, and copies an `<iframe>` snippet. The widget at `/w/{bookingKey}` books through public routes under `/v1/public` that need no account, with a proof-of-work challenge and rate limits. After booking, the guest gets a private link to a page at `/r` that shows the booking and lets them change the party size or the note, or cancel. The same card sets the page's look from one color: the venue picks a color, a corner style and a lettering, and the text, panels, borders and the dark mode are matched to it so every pair stays readable; a preview shows the page in light and in dark. Parts not built yet include the link in the confirmation email, the consent question, and an optional CAPTCHA. The widget shows a strip of days with a status for each (available, full or closed), lets the guest choose a zone, and shows a summary before it asks for the guest's details. It speaks seven languages (Spanish, English, Catalan, French, German, Italian and Portuguese), taken from a `?lang=` on the address, the host page's language that `embed.js` passes, or the venue's language. It stays light unless the embed asks for more: `data-scheme="auto"` on the `embed.js` tag lets it follow the visitor's light or dark setting, and a look made in Settings carries a dark palette matched to its color (the theme keeps its `darkColors`, `darkRadius` and `darkFont` keys for a client of the API). A venue can also publish an opt-in public profile as schema.org Restaurant JSON-LD for its own pages.

### 🍽️ Service from the floor

The floor plan is the live room. It follows the venue's clock, and each table is filled with the colour of what it is doing, and a line under it counts each state: free, reserved, late, seated or over time. A tag under the table names the guest and says when in words ("due 20:15", "until 21:30", "over since 21:00"), and a free table that is booked soon says when the next party arrives. Chips above the plan show one area at a time. Tap a table or a reservation and one panel has everything for that party: **Seat**, **End visit** (which frees the table), **Cancel**, and the tables to assign or move to. To move a party, tap **Move** and then the table to go to. Every change says what happened and offers **Undo**. Cancelling is the one change the engine cannot take back, so it asks first and then waits a few seconds, with **Undo** on screen, before it is sent. Pick another time to plan ahead, and **Back to live** returns to now ([ADR-0028](docs/adr/0028-live-floor-and-ending-visits.md)).

The agenda has the same actions on each row, tappable counts that filter the day (to arrive, seated, finished, needs a table) and a search by guest, contact or table.

The staff app is built for a phone first: a bar at the bottom reaches the floor, the agenda and the waitlist with one thumb, a **+** button books or seats a walk-in from any screen, and panels open as sheets from the bottom.

### ✨ An assistant in the staff app

Staff can ask in their own words: "who is arriving in the next hour?", "move the Patel party to T5", "book a table for 4 tonight at 8". The assistant looks things up, also when you don't know the details, and can change many reservations at once. For an admin it also sets up opening hours, tables, booking rules and the team. For every change it shows a preview card with what will change, and **Apply** or **Dismiss**. Nothing is written until a person approves it. Each decided change stays in the conversation as a record that says in words whether it was applied, and an applied change has **Undo** (an approved cancellation waits a few seconds first, because it is final once sent). It works through the venue's own API as the signed-in member, so the same roles, validation and no-double-booking rule apply, and reservation tools omit guest contact details. Staff can choose among three OpenAI models, GPT-6.1 Terra by default. Attach a schedule as a photo, a PDF, a spreadsheet or a document to get proposals from it, then review and approve each change. Attachments are sent as supplied. The assistant is built on the [Vercel AI SDK](https://ai-sdk.dev) and every model call goes through the [Vercel AI Gateway](https://vercel.com/docs/ai-gateway). It is off until the server has `AI_GATEWAY_API_KEY`, or a Vercel OIDC token when Vercel runs the API ([ADR-0027](docs/adr/0027-in-app-assistant.md), [deploy.md](docs/deploy.md)).

### 🪑 A visual floor plan

Drag tables and room elements onto a floor, snap them to a grid, rotate them, and resize them. Tables come in round, oval, square, rectangle, and long (banquet) shapes with chairs; room elements (bar, kitchen, wall, window, door, plant, large plant, counter, entrance, sofa, column, stairs, rug, umbrella, host stand, banquette, planter, fireplace, wine rack, restroom) are drawn as architectural symbols on a gridded floor — so the plan reads like a plan, not a list.

### 🔎 Where a booking came from

Every reservation event records which channel made the change (`widget`, `staff`, `api` or `mcp`) and a stable, non-personal actor reference, so the MCP server is told apart from any other API key and a later cancellation shows its own actor ([ADR-0023](docs/adr/0023-event-channel-and-actor.md)). The staff app shows it as a trace in the reservation dialog, and `GET /v1/venues/{venueId}/reservations/{reservationId}/trace` returns the same entries.

### 📧 Guest emails

Through Resend, a guest gets an email when a booking is confirmed, changed or cancelled (by the guest or by the venue), and when they ask for a new self-service link. The venue gets a notice of each new booking. Booking emails go out once per reservation version, never duplicated. The confirmation, change and cancellation emails carry a calendar file. Each email shows the venue's logo and its primary colors, and falls back to the OpenCovers colors when the venue's pair is hard to read. The text follows the guest's booking language, then the venue's, in the seven languages of the booking page (Spanish, English, Catalan, French, German, Italian and Portuguese). Only the Spanish text has been reviewed by a native speaker ([ADR-0024](docs/adr/0024-guest-email-language.md)). A venue uses its own Resend account or the instance's, and email is off until the venue turns it on. The email text is a placeholder pending legal review.

### 🔔 Signed webhooks

Register an HTTPS endpoint and the engine pushes every reservation event to it: created, modified, cancelled, seated, attended, no_show, and erased. Each POST is signed with HMAC-SHA256, arrives in order, and is retried with backoff until acknowledged. Private and metadata addresses are refused. See [docs/contract/webhooks.md](docs/contract/webhooks.md).

### 🧹 Erasure built in

An admin erases a guest's data by guest record or by principal, and gets back counts. Tombstones keep the hashes, never the personal values. An hourly job erases guest data past the venue's retention period.

## How it works

```mermaid
flowchart LR
    subgraph web["Staff app · React + Tailwind (5173)"]
        UI[Agenda · Availability · Setup]
    end
    subgraph api["API · Node.js + Hono (3000)"]
        AUTH[Better Auth · sessions]
        KEYS[API keys · roles · grants]
        DOMAIN[Reservations · availability · erasure]
    end
    subgraph mcp["MCP server · stdio"]
        TOOLS[19 tools]
    end
    subgraph widget["Booking widget · /w and /r"]
        GUEST[Book · view · change · cancel]
    end
    DB[(PostgreSQL<br/>GiST exclusion)]

    UI -- "session cookie" --> AUTH
    UI -- "HTTP /v1" --> DOMAIN
    TOOLS -- "apikey" --> KEYS
    GUEST -- "HTTP /v1/public" --> DOMAIN
    DOMAIN --> DB
    KEYS --> DB
```

## Quick start

You need Node.js 22.9 or newer, pnpm, and Docker.

```sh
git clone https://github.com/David-Cabeza/OpenCovers.git
cd OpenCovers
docker compose up -d   # PostgreSQL
pnpm install
pnpm db:migrate
pnpm dev               # API :3000 · staff app :5173
```

Open <http://localhost:5173>, sign up, and create a venue. The full guide is in [CONTRIBUTING.md](CONTRIBUTING.md).

To run the MCP server, use `npx -y @opencovers/mcp` or see [apps/mcp](apps/mcp/README.md). Create an agent key from the staff app under **Settings → Developers**.

## Setting up on a new machine

Exact steps from a clean machine to a running stack. Intended layout: Ubuntu on WSL2, macOS, or any Linux. It has been exercised on macOS and, in a smoke test, on Ubuntu under WSL2 (Node 26.13.1, newer than the pinned 22 line; install, migrate, typecheck, tests and `pnpm dev` all passed). Work inside the Linux file system (for WSL2, `~/projects`, not `/mnt/c`).

1. **Prerequisites**: git, Docker (Docker Desktop with WSL integration, or Docker Engine), and Node.js 22.9 or newer through [nvm](https://github.com/nvm-sh/nvm).
2. **Clone** (SSH):
   ```sh
   mkdir -p ~/projects && cd ~/projects
   git clone git@github.com:David-Cabeza/OpenCovers.git
   cd OpenCovers
   ```
3. **Node and pnpm**: `.nvmrc` pins the Node 22 line (22.9 or newer is required) and `packageManager` pins pnpm.
   ```sh
   nvm install        # reads .nvmrc
   nvm use
   corepack enable    # activates the pinned pnpm
   # If corepack cannot fetch it: npm install -g pnpm@11.0.9
   ```
4. **Install and start the database**:
   ```sh
   pnpm install --frozen-lockfile
   docker compose up -d     # PostgreSQL 16 on :5432 (opencovers + opencovers_test)
   pnpm db:migrate
   ```
5. **Check it works**:
   ```sh
   pnpm typecheck
   pnpm test
   pnpm build
   pnpm dev                 # API :3000 · staff app :5173
   ```
6. **Environment**: none is needed locally. To override a default, `cp .env.example .env` and uncomment only what you change. Never commit `.env`.

Notes: use `git config core.autocrlf input` only if you also edit on Windows outside WSL (the repo already normalizes to LF). A fresh machine starts with an empty database, so create a new venue after signing up,. The brand kit in `docs/brand` needs Chrome or Chromium only if you regenerate it.

## Screenshots

The staff app includes the live floor plan, agenda, floor editor, waitlist, online booking settings, team screen and assistant, on a desktop and on a phone.

<p align="center">
  <img src="docs/assets/floor-plan.webp" alt="Live floor plan: tables filled with the colour of their state (free, reserved, late, seated, over time), a tag under each with the guest and the time or the next party, a count of each state, area chips and the guest list beside the plan" width="760">
</p>
<p align="center">
  <img src="docs/assets/agenda.webp" alt="Agenda for the day: filters by state with counts, a search box, and reservations with guest, party size, table, status and a Seat or End button" width="760">
</p>
<p align="center">
  <img src="docs/assets/phone-floor.webp" alt="The floor plan on a phone: a Tables and Guests switch, the tables below it, and a bottom bar with Floor, Agenda, a plus button, Waitlist and More" width="260">
  <img src="docs/assets/phone-reservation.webp" alt="A reservation on a phone, opened as a sheet from the bottom: End visit, Undo seating, Cancel reservation and the tables to move to" width="260">
</p>
<p align="center">
  <img src="docs/assets/floor-editor.webp" alt="Arranging the floor in Settings: tables dragged into place on a grid, a list to add room elements, and Cancel and Save floor plan buttons, because nothing is saved until you save" width="700">
</p>
<p align="center">
  <img src="docs/assets/waitlist.webp" alt="Waitlist: two parties waiting for a table, each with a Seat button" width="700">
</p>
<p align="center">
  <img src="docs/assets/online-booking.webp" alt="Settings, Extras, Online booking page: the switch that takes reservations online, and the opening hours and days guests can book" width="560">
</p>
<p align="center">
  <img src="docs/assets/team.webp" alt="Team screen: members with their roles, invitations and the audit log" width="700">
</p>

The guest-facing booking widget and self-service screens.

<p align="center">
  <img src="docs/assets/widget.webp" alt="Booking widget at /w/ with the guest details step: name, email or phone, optional comment and a Book button" width="280">
  <img src="docs/assets/self-service.webp" alt="Self-service page for one booking, with the booking details and buttons to change the party size or cancel" width="280">
</p>

## Repository layout

```
apps/api     the reservation engine and the HTTP API
apps/web     the staff app
apps/widget  the guest booking widget and self-service page, served by the API at /w/{bookingKey} and /r
apps/mcp     the MCP server
docs/        the contract, ADRs, and requirements
```

## Design rules

- One transaction decides availability and booking.
- The database enforces the no-overlap rule. Application code does not.
- Every write carries an idempotency key and produces a monotonic version.
- A venue's data is isolated. A request for another venue returns not found.
- The engine takes a booking and honors a STOP without a memory platform.
- The engine stores the minimum guest data a booking needs.
- Erasure returns counts and keeps hashes, not personal values.
- The contract and the conformance cases come before the implementation.

## Deploy

OpenCovers has no hosting vendor dependency. It needs PostgreSQL and a Node.js process. The API ships as a Docker image, and the staff app is a static build that any web server can serve. Whoever forks it for a venue decides where the database lives. See [docs/deploy.md](docs/deploy.md). Self-hosters should also read the [hardening guide](docs/hardening.md).

## Status

Pre-alpha. The engine, the staff screens, and the MCP server are implemented and tested locally. Of the 80 conformance cases, 71 pass, signed webhooks included, and nine are partial (C43 to C45, C50, C51, C55, C67, C70 and C74); [`conformance-status.md`](docs/contract/conformance-status.md) has each one. 17 cases (C39 to C55) specify the booking widget and self-service link, whose contract is written. Stages 2 to 7, 9, 10, 12 and 15 of ADR-0017 are built. They are the online booking settings, the public booking API for config, availability and create, the guest self-service link to read, change and cancel a booking, the booking widget with its framed page, the guest's self-service page, the Online booking card in Setup, the venue's theme (colors, corner radius, font and logo) in the widget, set from one color in Setup, the `embed.js` script that sizes the iframe and passes the host page's language, a "lost your link?" form that emails a new link when the venue has email on (placeholder email text), and the widget in seven languages, five of them waiting for native review. ADR-0021 adds the day strip, the zone choice and the summary step (stages 3, 6 and 9). Of those 17 cases, 11 pass and six are partial (C43, C44, C45, C50, C51 and C55). The production stack is ready (Dockerfile, a Compose stack behind Caddy with security headers and health checks, and a runbook), Email delivery is wired via Resend; the templates' legal text and consent basis are still pending review. See [ROADMAP.md](ROADMAP.md).

## Contributing

OpenCovers uses flags — scoped tasks with acceptance criteria, dependencies, and a size. Anyone can propose or claim one. Read [CONTRIBUTING.md](CONTRIBUTING.md) and the [flag issue form](.github/ISSUE_TEMPLATE/flag.yml).

## Governance and security

- [GOVERNANCE.md](GOVERNANCE.md) explains how decisions are made.
- [SECURITY.md](SECURITY.md) explains how to report a vulnerability.
- [docs/collaboration-security.md](docs/collaboration-security.md) sets the rules for contributions, dependencies, and AI agents.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md) applies to every project space.

## License

Apache-2.0. See [LICENSE](LICENSE).
