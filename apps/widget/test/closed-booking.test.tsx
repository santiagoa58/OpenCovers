// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import type { PublicReservation } from "../src/api";
import { formatSpan } from "../src/dates";
import { CATALOGS, translator, type Locale } from "../src/messages";
import { OpenBooking } from "../src/ManageBooking";

afterEach(cleanup);

const view = (over: Partial<PublicReservation> = {}, venue: Partial<PublicReservation["venue"]> = {}): PublicReservation => ({
  venue: { name: "Casa", locale: "en", phone: "+34 910 000 000", address: null, ...venue },
  date: "2030-06-01",
  time: "21:00",
  partySize: 2,
  maxPartySize: 8,
  status: "booked",
  version: 1,
  guest: { name: "Ana", contact: "a***@example.com" },
  commentary: "",
  consent: "unknown",
  changeableUntil: "2030-06-01T17:00:00.000Z",
  cutoffMinutes: 120,
  linkExpiresAt: "2030-06-03T23:00:00.000Z",
  ...over,
});

function open(locale: Locale, v: PublicReservation) {
  render(
    <OpenBooking
      api={{} as never}
      t={translator(locale)}
      locale={locale}
      view={v}
      closed
      newKey={() => "k"}
      onView={() => {}}
      onInvalid={() => {}}
      onCancelled={() => {}}
    />,
  );
}

describe("a booking that can no longer be changed online", () => {
  it("says the venue's rule and offers the phone as a link to dial", () => {
    open("en", view());
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("It can no longer be changed or cancelled online.");
    expect(status.textContent).toContain("Changes online close 2 hours before the reservation time.");
    const call = screen.getByRole("link", { name: "+34 910 000 000" });
    expect(call.getAttribute("href")).toBe("tel:+34910000000");
    expect(status.textContent).toContain("For any change, call the restaurant: +34 910 000 000.");
    expect(screen.queryByRole("button", { name: /change|cancel/i })).toBeNull();
  });

  it("says it in Spanish, with the number where Spanish puts it", () => {
    open("es", view({ cutoffMinutes: 90 }));
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Los cambios en línea se cierran 90 minutos antes de la hora de la reserva.");
    expect(status.textContent).toContain("llama al restaurante: +34 910 000 000.");
  });

  it("falls back to the address, as text, when the venue has no phone", () => {
    open("en", view({}, { phone: null, address: "Calle Larga 1, 28001 Madrid" }));
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Address: Calle Larga 1, 28001 Madrid");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("asks the guest to get in touch when the venue shows neither", () => {
    open("en", view({}, { phone: null, address: null }));
    expect(screen.getByRole("status").textContent).toContain("For any change, contact the restaurant.");
  });

  it("leaves the rule out for a booking that is not booked any more", () => {
    open("en", view({ status: "cancelled" }));
    expect(screen.getByRole("status").textContent).not.toContain("Changes online close");
  });

  it("writes the rule and the contact line in every language", () => {
    for (const locale of Object.keys(CATALOGS) as Locale[]) {
      cleanup();
      open(locale, view());
      const text = screen.getByRole("status").textContent ?? "";
      expect(text, locale).toContain(formatSpan(120, locale));
      expect(screen.getByRole("link", { name: "+34 910 000 000" }), locale).toBeTruthy();
    }
  });
});

describe("formatSpan", () => {
  it("counts whole hours as hours and anything else as minutes", () => {
    expect(formatSpan(120, "en")).toBe("2 hours");
    expect(formatSpan(60, "en")).toBe("1 hour");
    expect(formatSpan(90, "en")).toBe("90 minutes");
    expect(formatSpan(30, "es")).toBe("30 minutos");
    expect(formatSpan(0, "en")).toBe("0 minutes");
  });
});
