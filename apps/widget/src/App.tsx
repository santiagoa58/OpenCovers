import { useEffect, useState } from "react";
import type { Created, PublicApi, PublicConfig } from "./api";
import { BookingForm } from "./BookingForm";
import { Confirmation } from "./Confirmation";
import { LostLink } from "./LostLink";
import type { Translate } from "./messages";
import { watchTheme } from "./theme";
import { Section, VenueHeader } from "./ui";
import { secondaryButton } from "./ui-classes";

type Phase =
  | { kind: "loading" }
  | { kind: "unavailable" }
  | { kind: "load-failed" }
  | { kind: "booking"; config: PublicConfig }
  | { kind: "done"; config: PublicConfig; created: Created };

/** Reads the venue's config once when it appears. Leaving the loading phase stops it, and coming back reads again. */
function LoadConfig({ api, t, onPhase }: { api: PublicApi; t: Translate; onPhase(phase: Phase): void }) {
  useEffect(() => {
    let live = true;
    void api.config().then((result) => {
      if (!live) return;
      if (result.ok) {
        document.title = t("page.title", { venue: result.value.venue.name });
        watchTheme(result.value.venue.theme, window);
        return onPhase({ kind: "booking", config: result.value });
      }
      // Only a venue the engine does not know, or one with online booking off, is "unavailable". A dropped
      // connection or a server error is transient, so the guest can retry instead of leaving.
      const gone = result.failure.kind === "error" && result.failure.code === "venue_not_found";
      onPhase({ kind: gone ? "unavailable" : "load-failed" });
    });
    return () => {
      live = false;
    };
  }, [api, t, onPhase]);
  return <p role="status">{t("loading")}</p>;
}

function LoadFailed({ t, onRetry }: { t: Translate; onRetry(): void }) {
  return (
    <Section title={t("loadFailed.title")} focus>
      <p role="alert">{t("loadFailed.body")}</p>
      <button type="button" className={secondaryButton} onClick={onRetry}>
        {t("action.retry")}
      </button>
    </Section>
  );
}

export function App({ api, t, locale }: { api: PublicApi; t: Translate; locale: string }) {
  const [phase, setPhase] = useState<Phase>({ kind: "loading" });

  return (
    <main className="mx-auto w-full max-w-md p-4 text-text">
      {"config" in phase && <VenueHeader venue={phase.config.venue} />}
      {phase.kind === "loading" && <LoadConfig api={api} t={t} onPhase={setPhase} />}
      {phase.kind === "unavailable" && (
        <Section title={t("unavailable.title")}>
          <p>{t("unavailable.body")}</p>
        </Section>
      )}
      {phase.kind === "load-failed" && <LoadFailed t={t} onRetry={() => setPhase({ kind: "loading" })} />}
      {phase.kind === "booking" && (
        <BookingForm
          api={api}
          t={t}
          locale={locale}
          config={phase.config}
          onDone={(created) => setPhase({ kind: "done", config: phase.config, created })}
        />
      )}
      {phase.kind === "booking" && phase.config.linkResend && <LostLink api={api} t={t} />}
      {phase.kind === "done" && <Confirmation t={t} locale={locale} created={phase.created} />}
    </main>
  );
}

export { TimeList } from "./TimeList";
