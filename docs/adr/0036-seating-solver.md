# ADR-0036: The seating suggestion is an integer program solved by HiGHS

- Status: Proposed
- Date: 2026-12-16
- Deciders: maintainers (owner decision of 2026-12-16 applied)

## Context

ADR-0031 made the suggestion a hand-built branch and bound that stopped after a fixed number of steps and said, with
`complete`, whether it had shown that no better answer exists. The owner then asked for the proven best every time,
with no step limit. A hand-built exact search proved most days but not all: on a day of 120 parties with tight areas
and big groups it did not finish. Seating parties at tables over a day is a standard assignment problem with time
windows. The owner's words: "why are we rebuilding that logic from scratch?" Pinned, seated and held tables, areas,
joins a layout declares and seating instructions are only constraints of that one model.

## Decision

The suggestion is one integer program, solved by HiGHS, an open-source linear and mixed-integer solver.

- The package is `highs` (npm, version 1.16.0, MIT licence), HiGHS compiled to WebAssembly. It is about 4.3 MB
  unpacked, has no dependencies, and runs inside the API process: no service, no network, no native build.
- `apps/api/src/lib/seating-model.ts` builds the model and `seating-suggest.ts` keeps the rules of what a party may
  take. A 0/1 variable says that a party takes one of its choices: its tables as sent, or one table or layout join in
  its area that seats it and that nothing outside holds. Each party takes at most one choice, exactly one when it had a
  valid table of its own. At every table and every arrival, one thing holds the table: a party with a table of its
  own, or a table shared by parties of one circle (ADR-0035), a 0/1 variable per arrival and leaving time whose rows
  make all its guests fit the seats. Parties kept apart never take one shared table, and a variable counts them at
  neighbouring tables. Seated and pinned parties and holds take their tables out of the choices. A party whose area
  the layout closed tables of (ADR-0032) may take a table elsewhere in the same solve, at a cost.
- The goals keep their order (`seatFirst`; the fewest parties outside the area they asked for; the fewest parties
  seated at a table another party has; the fewest pairs kept apart at neighbouring tables; the fewest parties moved;
  the fewest tables joined; the fewest spare seats). They are solved one after another, each fixed at its optimum before the next; goals with few values share a
  run under weights that keep their order exactly, proven in a comment in the code. Parties that never want the same
  table at the same time are solved apart.
- Only the answer "Optimal" counts. There is no step or time limit; anything else is an error. `complete` leaves the
  contract, as every suggestion is now the proven best.
- The WebAssembly module loads once, when the module is first imported (about 30 ms), and is reused. The build is
  single-threaded and the seed is fixed, so the same day gets the same answer, whatever the order of its parties.
- Of parties alike in everything that counts, the first in arrival order get the places and the later ones wait.

## Consequences

- The suggestion is the best there is on every day, not the best found. Tests compare it with every possible
  placement on 550 small generated days, with joins, holds, odd hours and every `seatFirst`.
- Measured on one development Mac (times depend on the machine): the 46-party event 70 ms, a 300-party, 60-table day
  in four waves 300 ms, 300 parties on 20 tables 80 ms, 120 identical parties on 40 tables 120 to 660 ms, 300 parties
  at random times 2.7 s.
- A request makes one solve for the suggestion, then, only when someone is left, a few for the offers: shorter visits
  (the shortest, then halving) and one per size of party that sharing tries. On the 300-party test day that is 6
  solves (14 before sharing was part of the model), about 3 s on a development Mac under load; on a 46-party event
  list 3 or 4 (8 or 9 before).
- Independent parts are found per table by sorting visits by arrival, not by going through every pair.
- The API carries a WebAssembly solver it does not maintain. Its licence is MIT; HiGHS itself is MIT as well.
- Speed now depends on the solver: a day that is hard for HiGHS is slow, never wrong.

## Alternatives considered

- **Keep the hand-built search with a step limit.** Rejected: the answer was sometimes only the best found.
- **A hand-built exact search.** Built and tested; it did not finish on some days, and it was a large body of code to
  maintain for a problem a solver already handles.
- **A solver as a separate service or a native binding** (OR-Tools, CBC, Gurobi). Rejected: a service to run, or a
  native build on every platform, or a paid licence, for a model this size.
- **One run with all goals weighted into one sum.** Rejected: the weights grow past what the solver's tolerances can
  tell apart on large days.
