import { TableTags } from "@/components/table-tags";
import { cn } from "cn";
import { ArmchairIcon, CheckCheckIcon } from "lucide-react";
import { PartySize } from "@/components/form-parts";
import { Pill } from "@/components/pill";
import { NeedsTablePill } from "@/components/seating-plan/needs-table-pill";
import { Button } from "@/components/ui/button";
import { AnimatedRow, AnimatedRows } from "@/components/ui/motion-list";
import { Ticker } from "@/components/ui/ticker";
import * as m from "motion/react-m";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";
import { dueBack, LATE_AFTER_MINUTES, minutes, serviceGroups } from "./service-times";
import { seatableNow } from "@/lib/reservation-due";

/** What every row of the list does, whoever it shows. */
interface RowShared {
  tableNames: Map<string, string>;
  pending: boolean;
  onOpen: (reservation: Reservation) => void;
  onStatus: (reservation: Reservation, status: "seated" | "attended") => void;
  onPoint: (tableIds: string[] | null) => void;
}

/**
 * The people of this moment beside the plan: who is due and who is seated, each one tap away from being seated or
 * having the visit ended. Pointing at a row points out its tables on the plan.
 */
export function FloorServiceList({
  reservations,
  time,
  live,
  readOnly,
  onOpenAgenda,
  ...shared
}: RowShared & {
  reservations: Reservation[];
  time: string;
  live: boolean;
  readOnly: boolean;
  onOpenAgenda?: () => void;
}) {
  const t = useT();
  const groups = serviceGroups(reservations, time);
  const none = groups.arriving.length === 0 && groups.seated.length === 0 && groups.missed.length === 0;

  return (
    <aside aria-labelledby="floor-service-title" data-testid="floor-service" className="flex min-h-0 min-w-0 flex-col rounded-xl border bg-card print:hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1 border-b px-4 py-3">
        <h2 id="floor-service-title" className="font-display text-lg">{t("floor.service.title")}</h2>
        {onOpenAgenda && (
          <Button variant="link" size="sm" className="h-auto p-0" onClick={onOpenAgenda}>
            {t("floor.service.openAgenda")}
          </Button>
        )}
      </div>
      {/* `layoutScroll`: rows close gaps inside this scrolling box, so it is measured with its scroll. */}
      <m.div layoutScroll className="min-h-0 flex-1 overflow-y-auto">
        {none ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">{t("floor.service.none")}</p>
        ) : (
          <ServiceGroups groups={groups} now={minutes(time)} live={live} readOnly={readOnly} shared={shared} />
        )}
        {groups.later > 0 && (
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("floor.service.more", { count: groups.later })}</p>
        )}
      </m.div>
    </aside>
  );
}

function ServiceGroups({
  groups,
  now,
  live,
  readOnly,
  shared,
}: {
  groups: ReturnType<typeof serviceGroups>;
  now: number;
  live: boolean;
  readOnly: boolean;
  shared: RowShared;
}) {
  const t = useT();
  const seat = readOnly ? null : "seated";
  // Seat waits for the party's own day.
  const seatOf = (r: Reservation) => (seatableNow(r) ? seat : null);
  return (
    <>
      <Group title={t("floor.service.arriving")} count={groups.arriving.length}>
        {groups.arriving.map((r) => (
          <Row key={r.id} reservation={r} late={live && now - minutes(r.time) >= LATE_AFTER_MINUTES} action={seatOf(r)} {...shared} />
        ))}
      </Group>
      <Group title={t("floor.service.seated")} count={groups.seated.length}>
        {groups.seated.map((r) => (
          <Row
            key={r.id}
            reservation={r}
            overdue={live && dueBack(r) !== null && minutes(r.time) + (r.durationMinutes ?? 0) <= now}
            action={readOnly ? null : "attended"}
            {...shared}
          />
        ))}
      </Group>
      <Group title={t("floor.service.missed")} count={groups.missed.length}>
        {groups.missed.map((r) => (
          <Row key={r.id} reservation={r} late={live} action={seatOf(r)} {...shared} />
        ))}
      </Group>
    </>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <section>
      <h3 className="sticky top-0 z-[2] flex items-center justify-between bg-muted/80 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
        {title}
        <Ticker value={count} className="tabular-nums" />
      </h3>
      <ul className="relative divide-y">
        <AnimatedRows>{children}</AnimatedRows>
      </ul>
    </section>
  );
}

/** Where the party sits, or that it still needs a table. */
function RowTables({ reservation: r, name, tableNames }: { reservation: Reservation; name: string; tableNames: Map<string, string> }) {
  const tables = r.tables ?? [];
  if (tables.length === 0) return <NeedsTablePill date={r.date} name={name} />;
  return <TableTags names={tables.map((id) => tableNames.get(id) ?? id)} />;
}

// TODO(phone): Party size, tables and "until" time of each row are text-xs (12px), and the guest name is truncate with no
// title, so a long name loses its end at 390px beside the Seat button. Use 14px for the details and let the name wrap.
function Row({
  reservation: r,
  tableNames,
  late = false,
  overdue = false,
  action,
  pending,
  onOpen,
  onStatus,
  onPoint,
}: RowShared & {
  reservation: Reservation;
  late?: boolean;
  overdue?: boolean;
  action: "seated" | "attended" | null;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const tables = r.tables ?? [];
  const name = r.guest.name || t("agenda.rowGuestless");
  const back = dueBack(r);
  const point = () => onPoint(tables.length > 0 ? tables : null);
  return (
    <AnimatedRow
      className="relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 has-[[data-row-open]:active]:bg-muted max-2xs:flex-col max-2xs:items-stretch max-2xs:gap-2 has-[[data-row-open]:focus-visible]:bg-accent/60"
      onPointerEnter={point}
      onPointerLeave={() => onPoint(null)}
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-x-2 max-xs:flex-wrap">
          <span className={cn("shrink-0 text-sm font-semibold tabular-nums", late && "text-warning", overdue && "text-destructive")}>
            {displayTime(r.time)}
          </span>
          <button
            type="button"
            data-row-open=""
            onClick={() => onOpen(r)}
            onFocus={point}
            onBlur={() => onPoint(null)}
            aria-label={t("agenda.openReservation", { time: displayTime(r.time), name })}
            className="min-w-0 truncate text-left text-sm font-medium outline-none after:absolute after:inset-0 after:content-['']"
          >
            {r.guest.name || "—"}
          </button>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <PartySize count={r.partySize} />
          <RowTables reservation={r} name={name} tableNames={tableNames} />
          {late && <Pill tone="warning" className="px-2 py-0.5">{t("floor.legend.late")}</Pill>}
          {action === "attended" && back && (
            <span className={cn("tabular-nums", overdue && "font-medium text-destructive")}>
              {overdue ? t("floor.service.overdue", { time: displayTime(back) }) : t("floor.service.until", { time: displayTime(back) })}
            </span>
          )}
        </div>
      </div>
      {action && (
        <Button
          size="sm"
          variant={action === "seated" ? "default" : "outline"}
          className="relative z-[1] shrink-0"
          disabled={pending}
          aria-label={t(action === "seated" ? "agenda.seatNamed" : "agenda.endNamed", { name })}
          onClick={() => onStatus(r, action)}
        >
          {action === "seated" ? <ArmchairIcon /> : <CheckCheckIcon />}
          {t(action === "seated" ? "agenda.action.seat" : "reservation.action.endShort")}
        </Button>
      )}
    </AnimatedRow>
  );
}
