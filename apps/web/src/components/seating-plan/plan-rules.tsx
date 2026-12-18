import { SeatFirstField } from "./seat-first-field";
import { useId, useState } from "react";
import { ChevronDownIcon, XIcon } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { useT, type Translate } from "@/i18n";
import { listText } from "@/lib/list-text";
import { FIRST_FROM, setRules, unpairParties, type SeatingRules } from "@/lib/seating-draft";
import { separateShared } from "@/lib/seating-join";
import type { PlanScreen } from "./use-plan-screen";

/** Who may share a table: nobody, people coming alone, parties of two, anyone, and a size the assistant was told. */
const SHARE_CHOICES = ["", "1", "2", "any"];
const FIRST_CHOICES = [2, 3, 4, 5, 6, 8, 10];

const shareText = (value: string, t: Translate) => {
  if (value === "") return t("seating.rules.share.none");
  if (value === "any") return t("seating.rules.share.any");
  return value === "1" ? t("seating.rules.share.alone") : t("seating.rules.share.upTo", { count: Number(value) });
};

/** The instructions in one line, for when the section is shut: who shares and whether times move always show. */
function summary(rules: SeatingRules | undefined, t: Translate): string {
  const pairs = (rules?.shareSets?.length ?? 0) + (rules?.keepApart?.length ?? 0);
  return [
    rules?.shareUpTo !== undefined ? shareText(String(rules.shareUpTo), t) : t("seating.rules.shareShort.none"),
    t(`seating.rules.timesShort.${rules?.otherTimes ?? "asked"}`),
    t("seating.rules.firstShort", { count: rules?.firstFrom ?? FIRST_FROM }),
    pairs ? t("seating.rules.pairs", { count: pairs }) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

/** One instruction about named parties, with a button that takes it back. */
function PairLine({ text, disabled, onRemove }: { text: string; disabled: boolean; onRemove: () => void }) {
  const t = useT();
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="min-w-0 break-words">{text}</span>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 sm:size-8"
        disabled={disabled}
        aria-label={t("seating.rules.remove", { what: text })}
        onClick={onRemove}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </li>
  );
}

/** The parties the person named: who may share a table, and who sits apart. */
function PairList({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const { state, words, edits, locked } = screen;
  const rules = state.entry.plan.rules;
  const sets = rules?.shareSets ?? [];
  const apart = rules?.keepApart ?? [];
  if (sets.length + apart.length === 0) return <p className="text-sm text-muted-foreground">{t("seating.rules.pairsHint")}</p>;
  // TODO(seating-plan): a pair that names a party no longer on the plan (a member of a joined party, a removed new
  // party) reads "No name" here, so the person cannot tell which pair to remove. Show the name the party had, or
  // drop pairs that name nobody still on the plan.
  const names = (refs: string[]) => listText(refs.map(words.name));
  return (
    <ul className="space-y-1">
      {sets.map((set, index) => (
        <PairLine
          key={`share:${set.join()}`}
          text={t("seating.rules.shared", { names: names(set) })}
          disabled={locked}
          onRemove={() => edits.changeAndSeat((plan) => setRules(separateShared(plan, state.rows), (now) => ({ ...now, shareSets: (now.shareSets ?? []).filter((_, i) => i !== index) })))}
        />
      ))}
      {apart.map(([a, b]) => (
        <PairLine
          key={`apart:${a},${b}`}
          text={t("seating.rules.apart", { names: names([a, b]) })}
          disabled={locked}
          onRemove={() => edits.changeAndSeat((plan) => unpairParties(plan, a, b))}
        />
      ))}
    </ul>
  );
}

/** The choices that apply to the whole day. */
function DayChoices({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const id = useId();
  const { state, edits, locked } = screen;
  const rules = state.entry.plan.rules;
  const share = rules?.shareUpTo === undefined ? "" : String(rules.shareUpTo);
  const shares = SHARE_CHOICES.includes(share) ? SHARE_CHOICES : [...SHARE_CHOICES.slice(0, 3), share, "any"];
  const first = rules?.firstFrom ?? FIRST_FROM;
  const firsts = FIRST_CHOICES.includes(first) ? FIRST_CHOICES : [...FIRST_CHOICES, first].sort((a, b) => a - b);
  const setShare = (value: string) =>
    // TODO(seating-plan): changing who may share takes apart every party not joined by hand (separateShared) and
    // searches the whole day again, so groups the person had settled are split. The same happens when a pair is
    // removed above and in the assistant's setSeatingRules. Only take apart what the new setting contradicts.
    // Who shares is worked out again from the parties as they were added.
    edits.changeAndSeat((plan) =>
      setRules(separateShared(plan, state.rows), ({ shareUpTo: _old, ...others }) => (value === "" ? others : { ...others, shareUpTo: value === "any" ? "any" : Number(value) })),
    );
  const setFirst = (value: number) =>
    edits.changeAndSeat((plan) => setRules(plan, ({ firstFrom: _old, ...others }) => (value === FIRST_FROM ? others : { ...others, firstFrom: value })));
  // Whether times may move, and which: nobody is seated differently, so the plan only needs checking again.
  const setTimes = (value: string) =>
    edits.change((plan) => setRules(plan, ({ otherTimes: _old, ...others }) => (value === "any" || value === "later" ? { ...others, otherTimes: value } : others)));
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-share`}>{t("seating.rules.share")}</Label>
        <NativeSelect id={`${id}-share`} disabled={locked} value={share} onChange={(event) => setShare(event.target.value)}>
          {shares.map((value) => (
            <option key={value} value={value}>
              {shareText(value, t)}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-first`}>{t("seating.rules.first")}</Label>
        <NativeSelect id={`${id}-first`} disabled={locked} value={String(first)} onChange={(event) => setFirst(Number(event.target.value))}>
          {firsts.map((value) => (
            <option key={value} value={value}>
              {t("seating.rules.firstFrom", { count: value })}
            </option>
          ))}
        </NativeSelect>
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${id}-times`}>{t("seating.rules.times")}</Label>
        <NativeSelect id={`${id}-times`} disabled={locked} value={rules?.otherTimes ?? ""} onChange={(event) => setTimes(event.target.value)}>
          <option value="">{t("seating.rules.times.asked")}</option>
          <option value="any">{t("seating.rules.times.any")}</option>
          <option value="later">{t("seating.rules.times.later")}</option>
        </NativeSelect>
      </div>
    </div>
  );
}

/**
 * The person's instructions for seating this day: who may share a table, who goes first, and who may or may not sit
 * together. Shut, it is one line that says what holds; the plan finds tables again after each change.
 */
export function PlanRules({ screen }: { screen: PlanScreen }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const { entry } = screen.state;
  const { rules } = entry.plan;
  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <section className="rounded-xl border bg-card">
        {/* Short while closed: every rule in force reads beside the name, wrapping on a phone rather than cut off. */}
        <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-4 py-2 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="shrink-0 font-semibold">{t("seating.rules.title")}</span>
            <span className="min-w-0 text-pretty text-muted-foreground">{[t(`seating.seatFirst.${entry.seatFirst}`), summary(rules, t)].join(" · ")}</span>
          </span>
          <ChevronDownIcon aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform duration-base", open && "rotate-180")} />
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-4 border-t px-4 py-3 animate-reveal">
          <SeatFirstField planKey={screen.state.key} value={entry.seatFirst} disabled={screen.locked} />
          <DayChoices screen={screen} />
          <PairList screen={screen} />
        </CollapsibleContent>
      </section>
    </Collapsible>
  );
}
