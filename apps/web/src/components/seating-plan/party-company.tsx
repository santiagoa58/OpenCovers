import { useId } from "react";
import { XIcon } from "lucide-react";
import { FormSection } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT } from "@/i18n";
import { pairedWith, type PairKind, type PlanRow, type SeatingRules } from "@/lib/seating-draft";
import { joinableWith } from "@/lib/seating-join";
import { useTimeDisplay } from "@/lib/time-format";
import type { PlanWords } from "./words";

/** The parties this one is kept apart from, each with a button that takes it back, and the field that adds one more. */
function Apart({ row, rows, rules, words, onPair, onUnpair }: CompanyProps) {
  const t = useT();
  const id = useId();
  const displayTime = useTimeDisplay();
  const paired = pairedWith(rules, row.ref, "apart");
  const free = rows.filter((other) => other.ref !== row.ref && other.elsewhere !== "gone" && !paired.includes(other.ref));
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("seating.party.apart")}</Label>
      {paired.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {paired.map((other) => (
            <li key={other} className="inline-flex items-center gap-1 rounded-lg border bg-muted/40 py-0.5 pl-2.5 text-sm">
              {words.name(other)}
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-11 sm:size-8"
                aria-label={t("seating.party.unpair", { name: words.name(other) })}
                onClick={() => onUnpair(other)}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <NativeSelect id={id} value="" disabled={free.length === 0} onChange={(event) => event.target.value && onPair(event.target.value, "apart")}>
        <option value="">{t("seating.party.choose")}</option>
        {free.map((other) => (
          <option key={other.ref} value={other.ref}>
            {`${displayTime(other.time)} · ${words.name(other.ref)} · ${t("common.guests", { count: other.partySize })}`}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

/** The people a joined party is made of, and the button that gives each one back as it was added. */
function Members({ row, onSeparate }: { row: PlanRow; onSeparate: () => void }) {
  const t = useT();
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border text-sm">
        {row.members.map((member) => (
          <li key={member.clientId} className="px-3 py-2">
            {/* TODO(seating-plan): members show name, guests and note only. Their own arrival time and stay are
                not shown, so after a join the person cannot see who comes when. Show them once members keep their
                own times. */}
            <span className="font-medium">{member.name || t("seating.noName")}</span>
            {` · ${t("common.guests", { count: member.partySize })}`}
            {member.note && <span className="block text-muted-foreground">{member.note}</span>}
          </li>
        ))}
      </ul>
      <Button type="button" variant="outline" className="min-h-11" onClick={onSeparate}>
        {t("seating.party.separate")}
      </Button>
    </div>
  );
}

/** A choice of the parties this one can be joined with now: same time, new, and not kept apart from it. */
function SeatWith({ row, rows, rules, words, onJoin }: CompanyProps) {
  const t = useT();
  const id = useId();
  const displayTime = useTimeDisplay();
  const apart = (a: string, b: string) => pairedWith(rules, a, "apart").includes(b);
  const others = joinableWith(row, rows, apart);
  if (others.length === 0) return null;
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{t("seating.party.seatWith")}</Label>
      <NativeSelect id={id} value="" onChange={(event) => event.target.value && onJoin(event.target.value)}>
        <option value="">{t("seating.party.choose")}</option>
        {others.map((other) => (
          <option key={other.ref} value={other.ref}>
            {`${displayTime(other.time)} · ${words.name(other.ref)} · ${t("common.guests", { count: other.partySize })}`}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

interface CompanyProps {
  row: PlanRow;
  rows: PlanRow[];
  rules: SeatingRules | undefined;
  words: PlanWords;
  onJoin: (other: string) => void;
  onSeparate: () => void;
  onPair: (other: string, kind: PairKind) => void;
  onUnpair: (other: string) => void;
}

/**
 * Who sits with the party. Seating it with another party makes them one party, at one table (ADR-0035); a joined
 * party lists its people and can be separated again. Keeping it apart from a party is an instruction for this day's
 * plan: the next suggestion never joins them.
 */
export function PartyCompany(props: CompanyProps) {
  const t = useT();
  return (
    <FormSection title={t("seating.party.company")}>
      {/* TODO(seating-plan): a joined party shows Members and no SeatWith, so a third party cannot be added to a
          joined pair without Separate first, although every other party's list offers the joined one and
          joinParties accepts it. Show SeatWith under Members too. */}
      {props.row.members.length > 0 ? <Members row={props.row} onSeparate={props.onSeparate} /> : <SeatWith {...props} />}
      <Apart {...props} />
    </FormSection>
  );
}
