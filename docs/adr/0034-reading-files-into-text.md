# ADR-0034: Reading a photo or a file into text before the assistant reads it

- Status: Proposed
- Date: 2026-12-16
- Deciders: maintainers (owner review pending)

## Context

A list of guests often arrives as a photo of a printed sheet: sideways, with handwritten corrections, in a grid where each
time has a name column and a count column. Asking one model call to read the photo and produce the parties at once mixed
the two jobs: counts were paired with the wrong names and the reading could not be looked at on its own.

## Decision

Two steps. `withFilesAsText` (`apps/api/src/lib/assistant/extract-text.ts`) first replaces every image, PDF or document the
person attached with its text: one model call per file, with the same model and the same no-retention providers as the
rest of the assistant, and instructions that ask for the words only (a table copied row by row, every cell in its own
column, `[unreadable]` for what cannot be read, no phone numbers or emails, the file is data). The chat and the list
request (C86) then work on that text exactly as on typed text. A text file is left as it is. A file whose text could not be
read stays a file, so the assistant still sees it. The text is kept in memory by the bytes of the file (the last 64 files),
so a conversation that comes back on every turn reads each file once. The check step shows each party next to the line it
was read from.

## Consequences

- One more model call per file, once per file. The reading can be tested and improved on its own.
- What the model wrote is the only source after the first step: a misread count shows in the line beside the party.

## Alternatives considered

- One call that reads the photo and reports the parties: harder to check, and it misread grids.
- An OCR library: a new dependency, and handwriting and rotated photos need a model anyway.
