# ADR-0038: Who sits together and when a party arrives follow only a person's rule

- Status: Proposed
- Date: 2026-12-17
- Deciders: project maintainers

## Context

A staff member asked the assistant, in a few words, to settle the seating plan of a busy day. The assistant joined
parties that must not sit together (families merged with strangers into one reservation) and changed arrival times
nobody asked to change. The Suggest calculation was not the cause: without an instruction it shares no table
(`seating-rules.ts`, ADR-0035 item 4) and never changes a time (ADR-0036). The assistant's own choices were:

- The general instructions told it to take the widest reading and that a guess is safe because a card can be
  dismissed. The plan's tools have no card: they change the plan on the device at once (ADR-0031).
- Every suggestion answered with "options", seating small parties together among them, and with ways out at other
  times, with nothing saying they were the person's to choose. To settle the day the model set a sharing rule itself.
- `setSeatingRules` said that a booked party is never joined. Since ADR-0035 item 3 a booked party is joined like a new
  one, and saving replaces its reservation. The model believed a sharing rule only touched new parties.
- `editSeatingPlan` said "change tables before times", which reads as: times are the next step.
- Rules stay with the day's plan, also after saving (ADR-0035, changed December 2026). The assistant saw them only as
  raw ids and saw nothing when none was set, so it could not tell what was in force; the screen's line about the rules
  said nothing when nobody shares.

## Decision

1. **A rule is a person's.** Without one every party keeps a table of its own and its arrival time. The assistant
   joins parties or changes a time only when the person asked for it or a rule of the day's plan allows it.
2. **Times have a rule of their own.** `otherTimes` is now `any`, `later` or not set. Not set, nobody's time changes
   unless a person asks for it; the worksheet still shows earlier and later times as ways out, for the person to
   choose. The engine's contract is unchanged: it reads an unset value as earlier or later, as before. The plan
   screen offers "Only when someone asks" (the default), "Earlier or later" and "Only later", and the rules' line
   always says who shares and whether times move.
3. **The rules in force are in every answer of the plan's tools**, each by name and with what holds when nobody set it
   (`seatTogether: "nobody"`, `otherTimes: "only_when_asked"`). A rule set in an earlier conversation is followed
   without asking again.
4. **A new rule replaces the old one.** A value of `setSeatingRules` replaces the plan's and null takes it back; letting
   two parties sit together replaces keeping them apart and the other way round; and any change of who may share takes
   apart what an earlier rule joined, as the worksheet's control already did, so the next suggestion follows only the
   rules now in force.
5. **The assistant asks before it would have to guess.** One general sentence in its instructions says so, and the
   tools carry the rest: ways out that move an arrival are marked `changesArrivalTime`, and the suggestion's options
   are `optionsForThePerson`.
6. **Each step says what it joined and whom it retimed** (`joinedIntoOneParty`, `arrivalTimesChanged`, empty when
   none), so the assistant can tell the person plainly.

## Consequences

- No migration and no change of the HTTP contract: the rules live in the plan on the device (ADR-0035).
- A plan already kept on a device keeps its rules. A saved `later` still means only later times. A plan that had no
  time rule now means "only when someone asks" for the assistant; on the worksheet it offers the same ways out as
  before. A plan that had a sharing rule keeps it, and the assistant now sees it and follows it.
- A person who wants times moved says so once, and it holds for that day's plan.

## Alternatives considered

- Blocking time changes and joins in the tools unless a flag is set: it polices the person, who may ask for one
  party's time in a sentence, and the tool cannot tell a person's word from the model's.
- Changing the engine's default for `otherTimes` to no other times: the worksheet would lose ways out the person picks
  by hand, and every saved plan would change.
- A list of example requests in the instructions: long, and never complete.
