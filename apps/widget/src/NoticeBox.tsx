import type { ReactNode } from "react";
import type { Translate } from "./messages";
import type { Notice } from "./use-booking-actions";

/** The result of the last request, as a status for good news and an alert for bad. The live region is always there. */
export function NoticeBox({ notice, t, callVenue }: { notice: Notice | null; t: Translate; callVenue: ReactNode }) {
  return (
    <div
      role={notice?.ok ? "status" : "alert"}
      className={
        notice ? `rounded-oc border p-3 ${notice.ok ? "border-border bg-surface" : "border-danger text-danger"}` : undefined
      }
    >
      {notice && (
        <>
          {t(notice.message)}
          {notice.phone && <> {callVenue}</>}
        </>
      )}
    </div>
  );
}
