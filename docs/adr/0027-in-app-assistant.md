# ADR-0027: An assistant in the staff app that changes reservations after approval

- Status: Accepted
- Date: 2026-12-15
- Deciders: project maintainers

## Context

Staff ask for reservation changes in sentences: "move the Patel party to T5", "seat Jordan", "cancel the 9:15". The engine already takes those changes from a language model through the MCP server (`apps/mcp`), and an owner uses it from an external chat product. That path leaves the staff app, needs an API key, shows no preview in the app's own terms, and the floor plan does not show the result until someone goes back to it.

The constraints come from the design rules of the engine:

- One transaction decides a booking, the database enforces no overlap, every write carries an idempotency key and produces an event with its actor.
- A venue's data is isolated. A request for another venue answers not found.
- Store and share the minimum guest data. A model provider is a third party.
- A model makes mistakes and can be steered by text it reads (a guest name, a note). A mistake in the middle of a service costs a table.

## Decision

The staff app gets a chat panel, and the API gets the two routes behind it.

- `GET /v1/venues/{venueId}/assistant` answers `{ "enabled": boolean }`.
- `POST /v1/venues/{venueId}/assistant/chat` takes the conversation (`messages`, and optionally `locale`, `timeFormat` and the conversation's `id`) and answers with a stream of the assistant's reply in the AI SDK's UI message format.

Both sit under the venue middleware and take a staff session only. An API key is refused: a key already has the MCP server.

**Off by default.** The assistant exists when the server has a credential for the Vercel AI Gateway: `AI_GATEWAY_API_KEY` on any host, or the OIDC token Vercel gives an app it runs (and `vercel env pull` writes for local development), with no key to store. The key wins when both are present. Without it the first route answers `enabled: false`, the chat fails with `assistant_unavailable` (503), and the panel tells the person that an administrator has to set the variable. The assistant shows a live Vercel AI Gateway model picker. Eligible OpenAI streaming chat models take images, have tool calling and structured outputs, and charge less than $1 per million input tokens and less than $1 per million output tokens at every standard context tier. The server refreshes the catalog at most once per minute and checks each selected ID against it before streaming. `ASSISTANT_MODEL` can prefer an eligible default. Otherwise the model with the lowest combined input and output rates is the default. Where supported, the assistant uses low reasoning effort. (Amended 2026-12-16: the picker no longer admits every OpenAI model under a price cap with the cheapest as the default. It offers a fixed list kept in `apps/api/src/lib/assistant/catalog.ts`, GPT-6.1 Terra, GPT-6 Luna and GPT-6.2 Sol, in that order, and the first one the gateway serves is the default. The list is still checked against the live catalog for the same capabilities, so a retired model drops out instead of failing a chat. The reason: the prompt and the tools are tried against named models, and under the old rule the default changed by itself whenever the gateway listed a cheaper model. Nothing caps the price now; a spending limit on the gateway key does. Amended again the same day, on the owner's decision to keep it simple: the list is no longer checked against the gateway's catalog at all. The server answers the picker from the list alone, with each model's name and whether it takes a PDF written next to its id, and no longer returns prices. The cost of that: a model the gateway retires stays in the picker until the list is edited, and a chat with it fails with the gateway's error. The gain: no request to the gateway before a chat starts, and a picker that cannot fail to load.) Nothing is sent to a provider on an instance that did not opt in.

**Who may use it.** A member with the `write` or `admin` role. The chat is a POST, which the venue middleware already refuses to the `read` role, and the staff app shows the button to `write` and `admin` only.

**Tools call the API's own HTTP routes, in process.** A tool does not import the reservation functions. It calls `app.request()` on the same staff route the app uses, and forwards the caller's `cookie` and `origin` headers and nothing else. The venue id in every path is the one of the chat's own path: no tool takes a venue id, and an id it does take (a reservation, a waitlist entry) must be a single path segment. So a change made through the assistant is authenticated, checked for role, validated, made idempotent, versioned and recorded as an event exactly as one made by hand, with the same actor, and the assistant can never do what its caller cannot. There is no second copy of a business rule to keep in step.

**Reads run at once; every write waits for the person.** Nine tools read (reservations of a date, a search by guest name, one reservation, the floor at a time, free tables, available times, tables, services, the waitlist). Seven write (create, modify, set status, cancel, walk-in, add to the waitlist, seat from the waitlist), and one call is one change. The approval policy (`toolApproval` of `streamText`) is a function that answers `not-applicable` for the nine reads by name and `user-approval` for anything else, so a tool added later and forgotten in both lists waits for approval. The stream then ends with an approval request, and the server runs the call only when the conversation comes back with the person's answer to that request. Dismissing it, or writing something else instead of answering, writes nothing.

**The preview is the client's.** The card the person approves is built by the staff app from the reservation as the API has it now (`GET .../reservations/{id}`) and the table names, as before and after values for each field that would change. It is not the model's description of its own call. After a change is applied the app offers Undo where the engine has a way back: a status change through the reverse transition, a modification by restoring the date, time, party size and tables read before it, a new booking by cancelling it. A cancellation has no way back and the card says so before and after. (Amended with ADR-0029: the app now holds an approved cancellation for a few seconds before it sends the approval, with Undo on the card; a party added to the waitlist can be removed again, and a party seated from it can be put back with `waitlist.unseat`.)

**A repeated approval applies once.** The `Idempotency-Key` of a write is a SHA-256 of the caller, the conversation id and the tool call id. Sending the same approved conversation again replays the first outcome through the engine's idempotency store.

**What is sent to the model provider.** The instructions (the venue's name, time zone and local date and time), what the person typed or attached, and the results of the tools. Tool results are built from an allow-list (`apps/api/src/lib/assistant/views.ts`): a reservation is its id, date, time, party size, status, guest name, tables, service, zone, note and duration. A guest's email or phone, consent, guest id and booking attribution are never in it, and the model has no tool that reads or sets them. Guest names and notes are sent, because "move the Patel party" cannot work without names, and a note is free text that says whatever staff wrote in it. The instructions tell the model that tool results are data, not instructions.

**Bounds.** A staff message contains at most 4000 text characters. A conversation contains at most 60 messages, and the app keeps recent turns within separate text and attachment budgets. A reply uses at most 8 model calls and 4000 output tokens per call.

**Nothing is kept.** The server does not store a conversation and logs a failed model call by its error name and status only, never its content. The staff app keeps the conversation in memory: it is gone on reload, and a different venue starts an empty one. Nothing about it goes to `localStorage`.

**Staff attachments.** Staff may attach images or PDFs supported by the selected model, including a photographed booking schedule. Files travel as inline data URLs, with a combined 8 MB of attachments in the transmitted conversation and a 12 MB request limit. The server accepts only inline files and leaves image subtype support to the gateway. Files are part of the in-memory conversation and go to the selected model as supplied, so staff should crop out guest contact details or unrelated sensitive information before attaching anything. The assistant treats image and document contents as data and turns legible schedule rows into individual proposals. Existing approval remains necessary for every write.

## Consequences

- Staff change reservations in a sentence without leaving the screen they work on, and the agenda and floor plan next to the panel show the result.
- An instance that sets the key sends guest names, party sizes, times, tables and notes to the AI Gateway and the provider behind the chosen model. The operator is the one who decides that, and has to cover it in what the venue tells its guests. An instance that does not set the key sends nothing.
- The approval is a safeguard for the person, not a security boundary. The caller could send the same write to the staff route directly, so a forged approval gains nothing they did not have, and the server does not sign approval requests (`experimental_toolApprovalSecret` of the SDK). What the approval protects against is the model acting on a misunderstanding or on text it read.
- A guest name or note written to steer the model can make it propose a change. It cannot make one: the proposal is shown as a card with the real before and after, and a person applies it.
- The chat route has no rate limit, like the other staff routes. Each message costs model calls billed to the operator's gateway account, bounded per message as above. A spending limit belongs in the gateway's settings.
- An Undo is a new write through the staff API (a second event), not a rollback. Undoing a new booking leaves a cancelled reservation in the agenda.
- The AI SDK is a new dependency of the API (`ai`) and of the staff app (`ai`, `@ai-sdk/react`). Its approval API moved between major versions, so an upgrade needs the assistant's tests run.
- The assistant cannot change the venue's setup. A request to add a table or change the hours gets an answer that points to Settings.

Out of scope, on purpose: changes to tables, floor items, services, hours, booking policy, online booking, team, invitations, keys and webhooks; a guest's contact details, consent, merge, erasure and the blocklist; use with an API key; a stored history of conversations; voice.

## Alternatives considered

- Tools that call the reservation functions in `lib/` directly. Faster by a few milliseconds, and it would need its own role checks, validation, idempotency and event attribution next to the routes' own. Two copies drift, and the drift would be a permission bug.
- The existing MCP server behind the chat. It authenticates with an API key, so a change would be recorded as the key's and not as the person's, and the server would have to hold a key per venue.
- Tools that run in the browser against the staff API. The server could not strip contact details from what goes back to the model, nor guarantee that a write waited for approval.
- Letting the model apply changes and offering Undo afterwards. A cancellation has no undo, and a wrong move during service is seen by guests before anyone reads the chat.
- Calling one provider's SDK directly. The gateway keeps the model a configuration value and the key a single variable.
