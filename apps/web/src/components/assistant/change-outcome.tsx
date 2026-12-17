import { CircleCheckIcon, CircleSlashIcon, CircleXIcon, HourglassIcon, LoaderCircleIcon, MessageSquareReplyIcon, Undo2Icon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLayouts } from "@/hooks/use-layouts";
import { useTables } from "@/hooks/use-tables";
import { useT, type Translate } from "@/i18n";
import { useTimeDisplay } from "@/lib/time-format";
import { ChangeRecord } from "./change-record";
import { afterwardsOf, refusalOf, summaryOf, whoOf } from "./change-words";
import { canUndo, changePhase, changeTitle, isLayout, text, type ToolCall } from "./changes";
import { layoutOutcome, type LayoutOutcome } from "./layout-changes";
import { ShowFloor } from "./show-floor";
import { FindTables } from "./layout-details";
import { useAssistantSession } from "./session";
import { useSetupChange } from "./use-setup-change";
import { useUndo } from "./use-undo";

interface RecordProps {
  title: string;
  who: string | undefined;
}

/** What a queued change says while it waits: nothing while it is being sent. */
function queuedNote(working: boolean, undecided: number, t: Translate): string | undefined {
  if (working) return undefined;
  return undecided > 0 ? t("assistant.card.queued") : t("assistant.card.queuedWithHold");
}

/** Approved, and waiting: for the rest of the step to be decided, for a held cancellation, or for the server. */
function Queued({ title, who }: RecordProps) {
  const t = useT();
  const { working, undecided, held, retry } = useAssistantSession();
  const stalled = !working && undecided === 0 && held.length === 0;
  if (stalled) {
    return (
      <ChangeRecord
        tone="warning"
        icon={CircleSlashIcon}
        status={t("assistant.status.notFinished")}
        title={title}
        who={who}
        note={t("assistant.card.notFinished")}
        action={
          <Button variant="outline" size="sm" onClick={retry}>
            {t("common.tryAgain")}
          </Button>
        }
      />
    );
  }
  // The mark turns only while the change is being sent; until then it waits for the person.
  return (
    <ChangeRecord
      tone="muted"
      icon={working ? LoaderCircleIcon : HourglassIcon}
      spin={working}
      status={working ? t("assistant.status.applying") : t("assistant.status.queued")}
      title={title}
      who={who}
      note={queuedNote(working, undecided, t)}
    />
  );
}

function UndoButton({ undoing, onUndo }: { undoing: boolean; onUndo: () => void }) {
  const t = useT();
  return (
    <Button variant="outline" size="sm" pending={undoing} pendingLabel={t("assistant.undoing")} onClick={onUndo}>
      <Undo2Icon aria-hidden="true" />
      {t("assistant.undo")}
    </Button>
  );
}

/**
 * The way back of a change made through the general tool: the app holds no exact reverse of it, so the person asks the
 * assistant for one, and it comes back as a change to apply like any other. Worded apart from Undo, which acts at once.
 */
function AskToReverse({ call }: { call: ToolCall }) {
  const t = useT();
  const { ask, working, undecided } = useAssistantSession();
  return (
    <Button variant="outline" size="sm" disabled={working || undecided > 0} onClick={() => ask(t("assistant.reverse.request", { summary: text(call.input.summary) ?? "" }))}>
      <MessageSquareReplyIcon aria-hidden="true" />
      {t("assistant.reverse")}
    </Button>
  );
}

/** What can be done about a change that is in place. */
function wayBack(call: ToolCall, undoable: boolean, undoing: boolean, undo: () => void) {
  if (call.name === "changeApp") return <AskToReverse call={call} />;
  return undoable ? <UndoButton undoing={undoing} onUndo={undo} /> : undefined;
}

/** The layouts as the last change left them: only the last change can be taken back, and only it says who needs a table now. */
function useLatestLayout(layout: LayoutOutcome | null) {
  const { venueId } = useAssistantSession();
  const live = useLayouts(layout ? venueId : null).data;
  const latest = layout && (!live || live.version <= layout.view.version) ? layout.view : null;
  // What is on the server now: parties that were given a table since are no longer counted.
  const current = live?.version === latest?.version ? live : latest;
  return { undoable: latest?.undo, needTable: current?.needTable ?? [] };
}

/** A change that is in place, or that was and has been taken back. */
function Applied({ call, who, undone }: { call: ToolCall; who: string | undefined; undone: boolean }) {
  const t = useT();
  const time = useTimeDisplay();
  const { venueId, before } = useAssistantSession();
  const tables = useTables(venueId).data?.tables ?? [];
  const snapshot = before[call.id];
  const layout = isLayout(call) ? layoutOutcome(call.output) : null;
  const latest = useLatestLayout(layout);
  const { undo, undoing, undoError } = useUndo(call, snapshot, layout);
  const summary = summaryOf(call, { t, time, tables, snapshot, layout });
  if (undone) {
    return <ChangeRecord tone="muted" icon={Undo2Icon} status={t("assistant.status.undone")} title={summary} who={who} struck quiet />;
  }
  const undoable = layout ? latest.undoable : canUndo(call, snapshot);
  return (
    <div className="space-y-2">
      <ChangeRecord
        tone="success"
        icon={CircleCheckIcon}
        status={t("assistant.status.applied")}
        title={summary}
        who={who}
        note={undoError ?? afterwardsOf(call, t)}
        alert={Boolean(undoError)}
        action={
          <div className="flex flex-col items-stretch gap-1">
            {wayBack(call, Boolean(undoable), undoing, () => void undo())}
            {layout && <ShowFloor outcome={layout} />}
          </div>
        }
      />
      {latest.needTable.length > 0 && <FindTables days={latest.needTable} />}
    </div>
  );
}

/** The record of a settled change that is neither in place nor taken back. */
function Failed({ call, title, who }: RecordProps & { call: ToolCall }) {
  const t = useT();
  return <ChangeRecord tone="danger" icon={CircleXIcon} status={t("assistant.status.failed")} title={title} who={who} note={refusalOf(call, t)} alert />;
}

/** What became of a change the person has decided. It only reads; Undo is its one action, while there is a way back. */
export function Outcome({ call }: { call: ToolCall }) {
  const t = useT();
  const { before } = useAssistantSession();
  const setup = useSetupChange(call);
  const told = changePhase(call);
  // Sent through the staff API, and its answer is on the way.
  const phase = told === "pending" ? "queued" : told;
  const title = changeTitle(call);
  const who = whoOf(call, before[call.id], setup.subject);

  switch (phase) {
    case "queued":
      return <Queued title={title} who={who} />;
    case "unknown":
      return (
        <ChangeRecord
          tone="warning"
          icon={CircleSlashIcon}
          status={t("assistant.status.notFinished")}
          title={title}
          who={who}
          note={t("assistant.card.outcomeUnknown")}
        />
      );
    case "dismissed":
      return <ChangeRecord tone="muted" icon={CircleSlashIcon} status={t("assistant.status.dismissed")} title={title} who={who} quiet />;
    case "failed":
      return <Failed call={call} title={title} who={who} />;
    default:
      return <Applied call={call} who={who} undone={phase === "undone"} />;
  }
}
