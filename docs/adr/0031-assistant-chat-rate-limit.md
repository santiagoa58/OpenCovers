# ADR-0031: The assistant chat has a budget per person and per venue

- Status: Proposed
- Date: 2026-12-16
- Deciders: project maintainers

## Context

Each request to `POST /v1/venues/{venueId}/assistant/chat` runs up to 8 model calls billed to the operator's gateway account ([ADR-0027](0027-in-app-assistant.md)). ADR-0027 bounds one request and accepts that the route has no rate limit, "like the other staff routes". The other staff routes cost a database query. This one costs money per call, and a signed-in member, a stuck client or a script with a stolen session cookie can send it as fast as the server answers.

The limiter of [ADR-0007](0007-rate-limiting.md) counts by client address, before authentication. That is the wrong key here. The caller is known, a whole team often shares one address, and a person can change address freely.

## Decision

1. The chat route gets two budgets, both a maximum over a fixed window, in the limiter of ADR-0007: `assistant_user`, per signed-in person over every venue they work in, default 30 per 5 minutes, and `assistant_venue`, per venue over all its people, default 120 per 5 minutes. `RATE_LIMIT_ASSISTANT_USER` and `RATE_LIMIT_ASSISTANT_VENUE` change them, in the `max/window` form of the other rules.
2. They are counted by user id and venue id, not by address. The limiter gains a guard that a route places after its authentication and that names the subject of each rule. The address rules and their middleware are unchanged.
3. Past either budget the answer is the limiter's own: `429`, `rate_limited`, a `Retry-After` header. The body is not read and no model is called. When either budget is spent neither is charged.
4. Only a request that reaches the model is charged. A request the route answers with 400, 404, 409 or 503 gets its charge back. Callers the route refuses before the guard (no session, the `read` role, a key, another account's venue) are never counted.
5. The budgets follow `RATE_LIMIT`: on in production, off in development and tests unless set.

A turn is one request: a message, and the approval or dismissal of a proposed change. Thirty in five minutes is about fifteen changes by one person, more than a host makes by hand in a busy service, and far below what a loop sends. The venue budget is four people at that pace, and caps what one venue can cost an operator who hosts several.

This replaces the sentence of ADR-0027 that leaves the route unlimited. A spending limit on the gateway account is still the operator's last line.

## Consequences

- A runaway client or a hostile member costs at most 120 requests per 5 minutes per venue, each bounded as ADR-0027 says.
- A fast user can meet the limit. The answer tells the app how long to wait, and the code is stable, so the chat can say it in a sentence. A turn refused while approving a change is safe to send again: the write's idempotency key comes from the proposal.
- The counters are in memory, like every other rule: a restart clears them, and several API processes each keep their own. The budgets are a brake, not a quota.
- The limiter now has subject-keyed rules. Another costly staff route can use the same guard.

## Alternatives considered

- **Count by address with the existing middleware.** Rejected: a restaurant's devices share one address, so the team would share one person's budget, and a script changes address for free.
- **Per person only.** Rejected: an operator who hosts several venues wants one venue's cost bounded whatever its head count, and invitations are free to create.
- **Count model calls or tokens, not requests.** Closer to the cost, but it needs the usage the stream reports after the answer and a store that outlives the request. A request is bounded by ADR-0027, so counting requests bounds the cost with what the limiter already has.
- **A daily cap.** It would stop a venue for the rest of the day in the middle of service. A short window recovers in minutes.
