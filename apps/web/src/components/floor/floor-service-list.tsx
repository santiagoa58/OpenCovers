import { TableTags } from "@/components/table-tags";
import { cn } from "cn";
import { ArmchairIcon, CheckCheckIcon, UsersIcon } from "lucide-react";
import { Pill } from "@/components/pill";
import { Button } from "@/components/ui/button";
import { useT } from "@/i18n";
import type { Reservation } from "@/lib/api";
import { useTimeDisplay } from "@/lib/time-format";

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clock = (total: number) => {
  const m = ((total % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

/** A booked party is late once it is this long past its time. */
export const LATE_AFTER_MINUTES = 10;
const WINDOW_BEFORE = 120;
const WINDOW_AFTER = 180;

/** The parties the list shows at `time`: the seated ones, and the booked ones that are due, late or never arrived. */
export function shownInService(reservations: Reservation[], time: string): number {
  const now = minutes(time);
  return reservations.filter((r) => r.status === "seated" || (r.status === "booked" && minutes(r.time) <= now + WINDOW_AFTER)).length;
}

/** When the table is due back: the arrival time plus the minutes the engine holds it. */
export function dueBack(reservation: Reservation): string | null {
  return reservation.durationMinutes ? clock(minutes(reservation.time) + reservation.durationMinutes) : null;
}

/**
 * The people of this moment beside the plan: who is due and who is seated, each one tap away from being seated or
 * having the visit ended. Pointing at a row points out its tables on the plan.
 */
export function FloorServiceList({
  reservations,
  time,
  live,
  tableNames,
  readOnly,
  pending,
  onOpen,
  onStatus,
  onPoint,
  onOpenAgenda,
}: {
  reservations: Reservation[];
  time: string;
  live: boolean;
  tableNames: Map<string, string>;
  readOnly: boolean;
  pending: boolean;
  onOpen: (reservation: Reservation) => void;
  onStatus: (reservation: Reservation, status: "seated" | "attended") => void;
  onPoint: (tableIds: string[] | null) => void;
  onOpenAgenda?: () => void;
}) {
  const t = useT();
  const now = minutes(time);
  const booked = reservations.filter((r) => r.status === "booked");
  const arriving = booked.filter((r) => minutes(r.time) >= now - WINDOW_BEFORE && minutes(r.time) <= now + WINDOW_AFTER);
  // A party two hours past its time has not been seated or marked: it stays in sight until someone decides.
  const missed = booked.filter((r) => minutes(r.time) < now - WINDOW_BEFORE);
  const later = booked.filter((r) => minutes(r.time) > now + WINDOW_AFTER).length;
  const seated = reservations.filter((r) => r.status === "seated");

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
      <div className="min-h-0 flex-1 overflow-y-auto">
        {arriving.length === 0 && seated.length === 0 && missed.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">{t("floor.service.none")}</p>
        ) : (
          <>
            <Group title={t("floor.service.arriving")} count={arriving.length}>
              {arriving.map((r) => (
                <Row
                  key={r.id}
                  reservation={r}
                  tableNames={tableNames}
                  late={live && now - minutes(r.time) >= LATE_AFTER_MINUTES}
                  action={readOnly ? null : "seated"}
                  pending={pending}
                  onOpen={onOpen}
                  onStatus={onStatus}
                  onPoint={onPoint}
                />
              ))}
            </Group>
            <Group title={t("floor.service.seated")} count={seated.length}>
              {seated.map((r) => (
                <Row
                  key={r.id}
                  reservation={r}
                  tableNames={tableNames}
                  overdue={live && dueBack(r) !== null && minutes(r.time) + (r.durationMinutes ?? 0) <= now}
                  action={readOnly ? null : "attended"}
                  pending={pending}
                  onOpen={onOpen}
                  onStatus={onStatus}
                  onPoint={onPoint}
                />
              ))}
            </Group>
            <Group title={t("floor.service.missed")} count={missed.length}>
              {missed.map((r) => (
                <Row
                  key={r.id}
                  reservation={r}
                  tableNames={tableNames}
                  late
                  action={readOnly ? null : "seated"}
                  pending={pending}
                  onOpen={onOpen}
                  onStatus={onStatus}
                  onPoint={onPoint}
                />
              ))}
            </Group>
          </>
        )}
        {later > 0 && (
          <p className="border-t px-4 py-3 text-xs text-muted-foreground">{t("floor.service.more", { count: later })}</p>
        )}
      </div>
    </aside>
  );
}

function Group({ title, count, children }: { title: string; count: number; children: React.ReactNode }) {
  if (count === 0) return null;
  return (
    <section>
      <h3 className="sticky top-0 z-[2] flex items-center justify-between bg-muted/80 px-4 py-1.5 text-xs font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
        {title}
        <span className="tabular-nums">{count}</span>
      </h3>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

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
}: {
  reservation: Reservation;
  tableNames: Map<string, string>;
  late?: boolean;
  overdue?: boolean;
  action: "seated" | "attended" | null;
  pending: boolean;
  onOpen: (reservation: Reservation) => void;
  onStatus: (reservation: Reservation, status: "seated" | "attended") => void;
  onPoint: (tableIds: string[] | null) => void;
}) {
  const t = useT();
  const displayTime = useTimeDisplay();
  const tables = r.tables ?? [];
  const name = r.guest.name || t("agenda.rowGuestless");
  const back = dueBack(r);
  const point = () => onPoint(tables.length > 0 ? tables : null);
  return (
    <li
      className="animate-in fade-in-0 slide-in-from-left-1 duration-300 relative flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/50 max-2xs:flex-col max-2xs:items-stretch max-2xs:gap-2 has-[[data-row-open]:focus-visible]:bg-accent/60"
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
          <span className="inline-flex items-center gap-1 tabular-nums">
            <UsersIcon className="size-3.5" aria-hidden="true" />
            <span className="sr-only">{t("common.partyOf", { count: r.partySize })}</span>
            <span aria-hidden="true">{r.partySize}</span>
          </span>
          {tables.length > 0 ? (
            <TableTags names={tables.map((id) => tableNames.get(id) ?? id)} />
          ) : (
            <Pill tone="danger" className="px-2 py-0.5">{t("floor.service.noTable")}</Pill>
          )}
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
    </li>
  );
}
