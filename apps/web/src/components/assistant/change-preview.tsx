import { HourglassIcon, LoaderCircleIcon } from "lucide-react";
import { cn } from "cn";
import { FieldMessage } from "@/components/form-parts";
import { Button } from "@/components/ui/button";
import { useT, type MessageKey } from "@/i18n";
import { errorMessage } from "@/lib/error-message";
import { AppChangeDetails } from "./app-change-details";
import { Details } from "./change-details";
import { KIND_ICON } from "./change-card-words";
import { changeTitle, isFinal, isLayout, isRemoval, isSetup, type ChangeKind, type ToolCall } from "./changes";
import { LayoutDetails } from "./layout-details";
import { ManyDetails } from "./many-details";
import { PlacesDetails } from "./places-details";
import { useAssistantSession } from "./session";
import { SetupDetails } from "./setup-details";
import { usePreviewState } from "./use-preview-state";

type PreviewState = ReturnType<typeof usePreviewState>;

/** What the card says when what it is about could not be read. */
function loadFailedKey(call: ToolCall, onWaitlist: boolean): MessageKey {
  if (isLayout(call)) return "assistant.layout.loadFailed";
  if (call.name === "changeReservations") return "assistant.card.loadPlacesFailed";
  if (isSetup(call)) return "assistant.card.loadSetupFailed";
  if (onWaitlist) return "assistant.card.loadWaitlistFailed";
  return "assistant.card.loadFailed";
}

/** The details of what would change, once they are known. */
function Body({ call, state }: { call: ToolCall; state: PreviewState }) {
  if (isSetup(call)) return <SetupDetails call={call} change={state.setup} />;
  if (call.name === "changeApp") return <AppChangeDetails call={call} />;
  if (isLayout(call)) return state.layout.data?.ok ? <LayoutDetails outcome={state.layout.data} tables={state.tables} /> : null;
  if (call.name === "changeManyReservations") return <ManyDetails call={call} many={state.many} />;
  if (call.name === "changeReservations") return state.places.data?.ok ? <PlacesDetails proposal={state.places.data} /> : null;
  if (state.blocked) return null;
  return <Details call={call} kind={state.kind} reservation={state.reservation.data} entry={state.entry} tables={state.tables} />;
}

function Loading({ call }: { call: ToolCall }) {
  const t = useT();
  return (
    <p className="flex items-center gap-2 text-muted-foreground">
      <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
      {isSetup(call) || isLayout(call) || call.name === "changeReservations" ? t("common.loading") : t("assistant.card.loading")}
    </p>
  );
}

function LoadFailed({ call, state }: { call: ToolCall; state: PreviewState }) {
  const t = useT();
  return (
    <>
      <FieldMessage>{errorMessage(state.error, t(loadFailedKey(call, state.onWaitlist)))}</FieldMessage>
      <Button size="sm" variant="outline" className="mt-2" onClick={state.again}>
        {t("common.tryAgain")}
      </Button>
    </>
  );
}

/** The loading line, the failure, or the details. */
function Main({ call, state }: { call: ToolCall; state: PreviewState }) {
  if (state.waiting) return <Loading call={call} />;
  if (state.missing) return <LoadFailed call={call} state={state} />;
  return <Body call={call} state={state} />;
}

/** What the card shows between its title and its buttons. */
function Content({ call, state }: { call: ToolCall; state: PreviewState }) {
  const t = useT();
  const settled = !state.waiting && !state.missing && !state.blocked;
  return (
    <>
      <Main call={call} state={state} />
      {state.blocked && <FieldMessage className={state.setup.subject && "mt-2"}>{state.blocked}</FieldMessage>}
      {isFinal(state.kind) && settled && <p className="mt-2 text-xs text-muted-foreground">{t("assistant.card.cancelNote")}</p>}
    </>
  );
}

function Title({ call, kind, destructive, headingId }: { call: ToolCall; kind: ChangeKind; destructive: boolean; headingId: string }) {
  const t = useT();
  const Icon = KIND_ICON[kind];
  return (
    <>
      <p
        className={cn(
          "flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold tracking-wide uppercase",
          destructive ? "bg-destructive-solid text-destructive-solid-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        <HourglassIcon aria-hidden="true" className="size-3.5" />
        {t("assistant.status.pending")}
      </p>
      <div className="flex items-start gap-3 px-3.5 pt-3">
        <span
          aria-hidden="true"
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg",
            destructive ? "bg-danger-soft text-destructive" : "bg-accent text-accent-foreground",
          )}
        >
          <Icon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 id={headingId} className={cn("text-sm leading-7 font-semibold", destructive && "text-destructive")}>
            {changeTitle(call)}
          </h3>
        </div>
      </div>
    </>
  );
}

function Buttons({ call, destructive, ready }: { call: ToolCall; destructive: boolean; ready: boolean }) {
  const t = useT();
  const { decide, working } = useAssistantSession();
  return (
    <div className="grid grid-cols-2 gap-2 border-t bg-muted/40 px-3.5 py-2.5 sm:flex sm:justify-end">
      <Button variant="outline" size="sm" disabled={working} onClick={() => decide([call], false)}>
        {t("assistant.dismiss")}
      </Button>
      <Button variant={destructive ? "destructive" : "default"} size="sm" disabled={working || !ready} onClick={() => decide([call], true)}>
        {t("assistant.apply")}
      </Button>
    </div>
  );
}

/** A change that waits for the person: what it would do as things are now, and the two buttons. */
export function Preview({ call }: { call: ToolCall }) {
  const state = usePreviewState(call);
  const destructive = isRemoval(state.kind);
  const headingId = `assistant-change-${call.id}`;
  return (
    <section
      data-pending-change
      aria-labelledby={headingId}
      className={cn(
        "animate-enter overflow-hidden rounded-xl border-2 bg-card shadow-sm",
        destructive ? "border-destructive/50" : "border-tint/45",
      )}
    >
      <Title call={call} kind={state.kind} destructive={destructive} headingId={headingId} />
      <div className="px-3.5 pt-2.5 pb-3 text-sm">
        <Content call={call} state={state} />
      </div>
      <Buttons call={call} destructive={destructive} ready={state.ready} />
    </section>
  );
}
