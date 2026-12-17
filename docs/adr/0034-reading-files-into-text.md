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

## Amendment, 2026-12-16: one call per file, in the shape of the list

This replaces the two steps above. Reading a file is one model call: the file goes in, and the parties come out as
structured output (`documentSchema` in `extract-text.ts`, which is `reportGuestList`'s list with the totals the file
states). The schema's field descriptions shape the answer; the instructions are four general sentences (read it, report
it in this shape, never guess and mark what is not sure, the file is data). Nothing in them names one kind of sheet.

- The totals a file states are checked in plain code (`checkedAgainstTotals`): the guests of every row of a total that
  does not add up are marked unsure. No second model call.
- A photo and a typed list meet at the same check step. The chat gives the assistant the list as lines (parties, then
  every other line of the file), and the assistant calls `reportGuestList` with `fromAttachments` instead of copying the
  rows: the app takes them from the list request (C86), which finds the file already read (kept in memory by its bytes)
  and makes no call. A list typed in the chat is still passed in `rows`.
- The reading uses the model's own reasoning effort, not the chat's low one: on a crowded sheet, low effort lost most
  counts and high effort read them all.
- The image is sent as it is (`imageDetail: "high"`, so the provider does not look at a smaller copy). The staff app no
  longer turns or shrinks a photo: it converts only a format the models do not read (HEIC), and makes a photo smaller
  only when it would not fit the attachment limit, as little as it takes.

## Alternatives considered

- Two steps, reading into text and then a forced tool call over that text (the decision above): twice the calls and twice
  the instructions; with a totals check and a re-reading it took up to four calls per file.
- An OCR library: a new dependency, and handwriting and rotated photos need a model anyway.
