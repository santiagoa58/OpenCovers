import { type Translate, t } from "@/i18n";
import type { Table } from "@/lib/api";
import { isApiError, unavailableText, type UnavailableTable } from "@/lib/error-message";
import { seatsOf, type TableChoice } from "@/lib/table-choices";
import { joinOffer } from "./join-offer";
import { refusalOf, type Refusal, type RefusalFix } from "./refusal";

export interface FormValues {
  name: string;
  contact: string;
  commentary: string;
}

export const EMPTY_FORM: FormValues = { name: "", contact: "", commentary: "" };

/** "2 hours", "1 hour 30 minutes" or "45 minutes": how long the table is held, as people say it. */
export function holdTime(minutes: number, translate: Translate = t): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return translate("reservation.hold.minutes", { count: rest });
  if (rest === 0) return translate("reservation.hold.hours", { count: hours });
  return translate("reservation.hold.hoursMinutes", {
    hours: translate("reservation.hold.hours", { count: hours }),
    minutes: translate("reservation.hold.minutes", { count: rest }),
  });
}

/** The label of each button that offers a way out of a refusal. */
export function bookingFixLabels(refusal?: Refusal | null): Partial<Record<RefusalFix, string>> {
  return {
    join: refusal?.join?.label,
    table: t("reservation.refused.fix.table"),
    auto: t("reservation.auto.auto"),
    pickTables: t("reservation.auto.manual"),
    time: t("reservation.refused.fix.time"),
    date: t("reservation.refused.fix.date"),
    party: t("reservation.refused.fix.party"),
  };
}

/** The table the host asked for is held by another party. */
function takenRefusal(duration: number): Refusal {
  return {
    title: t("reservation.refused.taken"),
    reason: t("reservation.refused.takenReason", { time: holdTime(duration) }),
    fixes: ["table", "auto"],
  };
}

/** What the booking is checked against before anything is sent. */
export interface BookingCheck {
  validParty: boolean;
  partyError: string | null;
  partySize: number;
  choosing: boolean;
  selected: string[];
  choices: TableChoice[];
  blocked: UnavailableTable[];
  tooSmall: boolean;
  takenSelected: boolean;
  /** Who holds each table could not be asked, or is not answered yet. */
  unchecked: boolean;
  duration: number;
  nameOf: (ids: string[]) => string;
  displayTime: (time: string) => string;
}

/** What still stops the booking before anything is sent, so "Book table" never does nothing without a word. */
export function missingRefusal(check: BookingCheck): Refusal | null {
  const { partySize, selected, choices, blocked } = check;
  const guests = t("common.guests", { count: partySize });
  if (!check.validParty) return { title: t("reservation.refused.party"), reason: check.partyError ?? "", fixes: ["party"] };
  if (!check.choosing) return null;
  if (selected.length === 0) {
    return { title: t("reservation.refused.noTable"), reason: t("reservation.refused.noTableReason", { guests }), fixes: ["table", "auto"] };
  }
  if (blocked.length > 0) {
    return {
      title: t("reservation.refused.tableUnavailable"),
      reason: unavailableText(blocked.map((table) => ({ ...table, until: table.until && check.displayTime(table.until) }))),
      fixes: ["table", "auto"],
    };
  }
  if (check.tooSmall) {
    return {
      title: t("reservation.refused.tooSmall"),
      reason: t("reservation.picker.short", { tables: check.nameOf(selected), seats: t("common.seats", { count: seatsOf(choices, selected) }), guests }),
      fixes: ["table", "auto"],
    };
  }
  if (check.unchecked) {
    return { title: t("reservation.refused.unchecked"), reason: t("reservation.refused.uncheckedReason"), fixes: ["auto"] };
  }
  return check.takenSelected ? takenRefusal(check.duration) : null;
}

/** A booking the engine turned down: the refusal to show, and whether the tables should be asked about again. */
export function submitFailure(
  err: unknown,
  context: { choosing: boolean; duration: number; time: string; partySize: number; tables: Table[]; noTableFits: boolean },
): { refusal: Refusal; refetch: boolean } {
  const isConflict = isApiError(err, "slot_taken") || isApiError(err, "no_suitable_table");
  if (!isConflict) {
    return { refusal: refusalOf(err, t("reservation.refused.notBooked")), refetch: isApiError(err, "table_unavailable") };
  }
  if (context.choosing) return { refusal: takenRefusal(context.duration), refetch: true };
  const guests = t("common.guests", { count: context.partySize });
  const join = joinOffer(err, context.tables);
  if (join) {
    return {
      refusal: {
        title: t("reservation.refused.noSingle", { guests }),
        reason: join.area ? t("reservation.refused.joinInArea", { area: join.area }) : t("reservation.refused.join"),
        fixes: ["join", "pickTables", "time"],
        tone: "warning",
        join: { tableIds: join.tableIds, label: t("reservation.refused.fix.join", { tables: join.names }) },
      },
      refetch: true,
    };
  }
  return {
    refusal: {
      title: t("reservation.refused.noneFree", { time: context.time }),
      // When the form said so before booking, the title and the ways out are enough.
      reason: context.noTableFits ? "" : t("reservation.auto.noneLeft", { guests, time: context.time }),
      fixes: ["time", "pickTables"],
    },
    refetch: true,
  };
}
