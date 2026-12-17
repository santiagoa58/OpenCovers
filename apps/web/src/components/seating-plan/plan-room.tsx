import { TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import type { CanvasTable } from "@/components/floor/canvas-model";
import { FloorCanvas } from "@/components/floor/floor-canvas";
import { Button } from "@/components/ui/button";
import { useFloorItems } from "@/hooks/use-floor-items";
import { useT } from "@/i18n";
import type { Table } from "@/lib/api";
import { clockOf, minutesOf, type PlanRow } from "@/lib/seating-draft";
import { useTimeDisplay } from "@/lib/time-format";
import { nextAfter, partiesAtTable, sharingAt, waitingAt, waitingElsewhere } from "./plan-at";
import type { PlanMark } from "./plan-problems";
import { hasPlaces, roomPlaces } from "@/lib/room-places";
import { blockTone } from "./timeline-layout";
import type { PlanMoment } from "./use-plan-moment";
import type { PlanWords } from "./words";

/** A table of the room as the floor plan draws it: free, or taken by the first party there at that time. */
function tableAt(table: Table, present: PlanRow[], at: number, words: PlanWords): CanvasTable {
  const [party] = partiesAtTable(present, table.id, at);
  const place = { id: table.id, name: table.name, seats: table.seats, zone: table.zone, shape: table.shape, posX: table.posX, posY: table.posY, rotation: table.rotation };
  if (!party) return { ...place, occupied: false, state: "free" };
  return {
    ...place,
    occupied: true,
    // Every party in the plan is drawn as seated: the room shows who sits where at that time, and until when.
    state: "seated",
    reservationId: party.ref,
    partySize: party.partySize,
    guestName: words.name(party.ref),
    time: party.time,
    until: clockOf(minutesOf(party.time) + party.stay),
  };
}

/** Parties at that time that the plan cannot show on a table of their own: one button each, which picks it out. */
function PartyList({ title, rows, moment, marks, words, places }: {
  title: string;
  rows: PlanRow[];
  moment: PlanMoment;
  marks: ReadonlyMap<string, PlanMark>;
  words: PlanWords;
  places: boolean;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-1.5">
      <h3 className="text-sm font-medium">{title}</h3>
      <ul className="flex flex-wrap gap-2">
        {rows.map((row) => {
          const mark = marks.get(row.ref);
          return (
            <li key={row.ref}>
              <button
                type="button"
                aria-pressed={moment.selected === row.ref}
                onClick={() => moment.pickParty(row.ref)}
                className={cn(
                  "flex min-h-11 items-center gap-1.5 rounded-lg border px-3 text-sm outline-none hover:brightness-95 focus-visible:ring-[3px] focus-visible:ring-ring/50",
                  blockTone(mark, !row.stored || row.changed.length > 0),
                  moment.selected === row.ref && "ring-[3px] ring-tint ring-offset-1 ring-offset-card",
                )}
              >
                {mark === "conflict" && <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />}
                <span className="font-medium">{words.name(row.ref)}</span>
                <span className="tabular-nums">{row.partySize}</span>
                {places && <span className="text-xs opacity-80">{words.at(row.tables)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/**
 * The parties that need a table at other times of the day. The room shows one time, so they are not in its list: this
 * says how many they are, and leads to the time of the next one.
 */
function WaitingElsewhere({ moment, here }: { moment: PlanMoment; here: number }) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const others = waitingElsewhere(moment.present, moment.roomAt, moment.at);
  const next = nextAfter(others, moment.at);
  if (!next) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
      {t(here > 0 ? "seating.room.waitingMore" : "seating.room.waitingOther", { count: others.length })}
      <Button type="button" variant="outline" size="sm" onClick={() => moment.showParty(next.ref)}>
        {t("seating.room.goTo", { time: displayTime(next.time) })}
      </Button>
    </p>
  );
}

/** What the colours of the room say. */
function RoomKey() {
  const t = useT();
  return (
    <ul aria-label={t("seating.room.key")} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="size-3.5 rounded-[5px] border border-state-free-edge bg-state-free" />
        {t("seating.room.free")}
      </li>
      <li className="inline-flex items-center gap-1.5">
        <span aria-hidden="true" className="size-3.5 rounded-[5px] bg-state-seated" />
        {t("seating.room.taken")}
      </li>
    </ul>
  );
}

/**
 * The room at the time the strip shows: every table where it stands, with the party sitting there and until when, or
 * free. Parties there at that time without a table of their own are listed under it. A tap on a table points it out in
 * the schedule and picks out its party; a tap on the party picked out opens it.
 */
export function PlanRoom({
  venueId,
  moment,
  words,
  marks,
  disabled,
  onMove,
}: {
  venueId: string;
  moment: PlanMoment;
  words: PlanWords;
  marks: ReadonlyMap<string, PlanMark>;
  disabled: boolean;
  onMove: (row: PlanRow, from: string, to: string) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const { present, at, room } = moment;
  const waiting = waitingAt(present, room, at);
  const placed = hasPlaces(room);
  const items = useFloorItems(placed ? venueId : null).data?.items ?? [];
  const drawn = roomPlaces(room).map((table) => tableAt(table, present, at, words));

  // A party dragged onto a free table moves there from the table it is drawn at.
  const moveTo = (ref: string, to: string) => {
    const row = present.find((one) => one.ref === ref);
    const from = row?.tables.find((id) => partiesAtTable(present, id, at)[0]?.ref === ref);
    if (row && from) onMove(row, from, to);
  };

  return (
    <section aria-label={t("seating.room")} className="min-w-0 space-y-3">
      <FloorCanvas
        tables={drawn}
        items={placed ? items : []}
        mode="view"
        highlight={moment.pointed}
        onTap={moment.pickTable}
        onMove={disabled ? undefined : moveTo}
      />
      <RoomKey />
      <PartyList title={t("seating.room.waitingAt", { time: displayTime(clockOf(at)) })} rows={waiting} {...{ moment, marks, words }} places={false} />
      <WaitingElsewhere moment={moment} here={waiting.length} />
      <PartyList title={t("seating.room.sharing")} rows={sharingAt(present, room, at)} {...{ moment, marks, words }} places />
    </section>
  );
}
