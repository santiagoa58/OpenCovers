import { useCallback, useEffect, useMemo, useState } from "react";
import { isChangeable, type PublicReservation, type SelfServiceApi } from "./api";
import { formatDate } from "./dates";
import { explainSelfService, type Explanation } from "./errors";
import { OpenBooking } from "./ManageBooking";
import { localeOf, translator, type Locale, type Translate } from "./messages";
import { watchTheme } from "./theme";
import { Section, VenueHeader } from "./ui";
import { secondaryButton } from "./ui-classes";

// The self-service page at /r (ADR-0017 section 2, stage 6). The token was read from the fragment before this
// renders and reaches this file only inside `api`.

type Page =
  | { kind: "loading" }
  | { kind: "invalid" }
  | { kind: "unreachable"; notice: Explanation }
  | { kind: "open"; view: PublicReservation; closed: boolean }
  | { kind: "cancelled"; view: PublicReservation };

/** Reads the booking once when it appears. Leaving the loading page stops it, and coming back reads again. */
function LoadBooking(props: {
  api: SelfServiceApi;
  t: Translate;
  onRead(view: PublicReservation): void;
  onFailed(page: Page): void;
}) {
  const { api, t, onRead, onFailed } = props;
  useEffect(() => {
    let live = true;
    void api.read().then((result) => {
      if (!live) return;
      if (result.ok) return onRead(result.value);
      const outcome = explainSelfService(result.failure);
      onFailed(outcome.kind === "notice" ? { kind: "unreachable", notice: outcome.notice } : { kind: "invalid" });
    });
    return () => {
      live = false;
    };
  }, [api, onRead, onFailed]);
  return <p role="status">{t("loading")}</p>;
}

function Unreachable({ t, notice, onRetry }: { t: Translate; notice: Explanation; onRetry(): void }) {
  return (
    <Section title={t("manage.title")}>
      <p role="alert">{t(notice.message)}</p>
      <button type="button" className={secondaryButton} onClick={onRetry}>
        {t("manage.retry")}
      </button>
    </Section>
  );
}

export function ManagePage(props: {
  api: SelfServiceApi | null;
  /** A supported `?lang=`, which wins over the venue's locale. */
  fixedLocale: Locale | null;
  initialLocale: Locale;
  newKey(): string;
}) {
  const { api, fixedLocale, newKey } = props;
  const [page, setPage] = useState<Page>(api ? { kind: "loading" } : { kind: "invalid" });
  const [locale, setLocale] = useState<Locale>(fixedLocale ?? props.initialLocale);
  const t = useMemo(() => translator(locale), [locale]);

  const show = useCallback(
    (view: PublicReservation, closedByEngine = false) => {
      if (!fixedLocale) setLocale(localeOf(view.venue.locale));
      watchTheme(view.venue.theme, window);
      setPage({ kind: "open", view, closed: closedByEngine || !isChangeable(view) });
    },
    [fixedLocale],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
    document.title =
      page.kind === "open" || page.kind === "cancelled"
        ? t("manage.pageTitle", { venue: page.view.venue.name })
        : t("manage.title");
  }, [locale, page, t]);

  return (
    <main className="mx-auto w-full max-w-md p-4 text-text">
      {"view" in page && <VenueHeader venue={page.view.venue} />}
      {page.kind === "loading" && api && <LoadBooking api={api} t={t} onRead={show} onFailed={setPage} />}
      {page.kind === "invalid" && (
        <Section title={t("manage.invalidTitle")} focus>
          <p>{t("manage.invalidBody")}</p>
        </Section>
      )}
      {page.kind === "unreachable" && (
        <Unreachable t={t} notice={page.notice} onRetry={() => setPage({ kind: "loading" })} />
      )}
      {page.kind === "open" && api && (
        <OpenBooking
          api={api}
          t={t}
          locale={locale}
          view={page.view}
          closed={page.closed}
          newKey={newKey}
          onView={show}
          onInvalid={() => setPage({ kind: "invalid" })}
          onCancelled={(view) => setPage({ kind: "cancelled", view })}
        />
      )}
      {page.kind === "cancelled" && (
        <Section title={t("manage.cancelledTitle")} focus>
          <p role="status">
            {t("manage.cancelledBody", { date: formatDate(page.view.date, locale), time: page.view.time })}
          </p>
        </Section>
      )}
    </main>
  );
}
