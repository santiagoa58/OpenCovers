import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api";
import { CATALOG } from "@/i18n/catalog";
import { t } from "@/i18n";
import { authErrorMessage, errorMessage } from "./error-message";
import { useUiStore } from "@/stores/ui-store";

// The documented vocabulary lives in docs/contract/errors.md as "- `code`: ..." bullets.
const errorsDoc = readFileSync(resolve(__dirname, "../../../../docs/contract/errors.md"), "utf8");
const documented = [...errorsDoc.matchAll(/^- `([a-z_]+)`:/gm)].map((m) => m[1] as string);

describe("errorMessage", () => {
  it("reads the documented codes from the contract", () => {
    expect(documented.length).toBeGreaterThan(30);
  });

  it("has a friendly message for every documented code", () => {
    const problems: string[] = [];
    for (const code of documented) {
      const text = errorMessage(new ApiError(code, 400), "fallback");
      if (text === "fallback") problems.push(`${code}: falls back`);
      if (text.trim().length === 0) problems.push(`${code}: is empty`);
      if (text === code) problems.push(`${code}: is the code itself`);
      if (text.includes("_")) problems.push(`${code}: shows an underscore: ${text}`);
    }
    expect(problems).toEqual([]);
  });

  it("only maps codes the contract documents", () => {
    const mapped = Object.keys(CATALOG.en)
      .filter((key) => key.startsWith("errors.api."))
      .map((key) => key.slice("errors.api.".length));
    for (const code of mapped) expect(documented).toContain(code);
  });

  it("shows a retry-later message for any 429", () => {
    expect(errorMessage(new ApiError("whatever", 429), "x")).toMatch(/try again/i);
  });

  it("falls back for unknown codes and plain errors without leaking them, and says what to try", () => {
    expect(errorMessage(new ApiError("db_exploded", 500), "Could not save.")).toBe("Could not save. Try again in a moment.");
    expect(errorMessage(new ApiError("__proto__", 500), "Could not save.")).toBe("Could not save. Try again in a moment.");
    expect(errorMessage("boom", "Could not save.")).toBe("Could not save. Try again in a moment.");
  });

  it("points at the connection when the server did not answer at all", () => {
    expect(errorMessage(new TypeError("Failed to fetch"), "Could not save.")).toBe("Could not save. Check your connection and try again.");
    expect(errorMessage(new ApiError("error", 503), "Could not save.")).toBe("Could not save. Check your connection and try again.");
  });

  it("leaves alone a fallback that already says what to do", () => {
    expect(errorMessage("boom", "Could not undo. Remove the party from the list instead.", { complete: true })).toBe(
      "Could not undo. Remove the party from the list instead.",
    );
  });
});

describe("table_unavailable", () => {
  const refusal = (tables: unknown[]) => errorMessage(new ApiError("table_unavailable", 409, { tables }), "fallback");

  it("names the tables, and says why in one sentence for the ones with the same reason", () => {
    expect(refusal([
      { id: "t4", name: "T4", reason: "closed", until: null },
      { id: "t5", name: "T5", reason: "closed", until: null },
      { id: "t1", name: "T1", reason: "joined", with: ["T2", "T3"], until: null },
    ])).toBe("T4 and T5 are closed at that time. T1 is joined with T2 and T3 at that time. Pick another table or time.");
  });

  it("says the day with the time when it does not end today", () => {
    expect(refusal([{ id: "t4", name: "T4", reason: "closed", until: "2031-03-05T12:30:00.000Z" }])).toMatch(/^T4 is closed until \d\d:\d\d on .*5/);
  });

  it("still says what to do when the tables are not named", () => {
    expect(errorMessage(new ApiError("table_unavailable", 409), "fallback")).toBe("That table can't be used at that time. Pick another table or time.");
  });
});

describe("authErrorMessage", () => {
  it("maps rate limiting and invitation errors, else falls back", () => {
    expect(authErrorMessage({ status: 429 }, "f")).toMatch(/try again/i);
    expect(authErrorMessage({ code: "INVALID_INVITATION" }, "f")).toBe(t("errors.api.invalid_invitation"));
    expect(authErrorMessage({ status: 401, message: "Invalid email or password" }, "f")).toBe(
      "Invalid email or password",
    );
    expect(authErrorMessage({ status: 400 }, "f")).toBe("f");
    expect(authErrorMessage({ status: 500 }, "f")).toMatch(/isn't responding/i);
  });

  it("falls back to the API catalog for an API code with no auth entry", () => {
    expect(authErrorMessage({ status: 400, code: "invalid_request", message: "invalid_request" }, "f")).toBe(
      t("errors.api.invalid_request"),
    );
  });

  it("has no words left for what only the removed hosted demo answered", () => {
    const gone = Object.keys(CATALOG.en).filter((key) => /demo|DEMO_|CHALLENGE_|DISPOSABLE/.test(key));
    expect(gone).toEqual([]);
    expect(errorMessage(new ApiError("demo_limit_reached", 409), "Couldn't save.")).toBe("Couldn't save. Try again in a moment.");
  });

  it("says in the app's own words, in both languages, that new accounts are closed", () => {
    const closed = { status: 403, code: "SIGNUP_CLOSED", message: "Sign-up is closed on this instance." };
    expect(authErrorMessage(closed, "f")).toBe("New accounts aren't open here. Ask an admin for an invitation.");
    useUiStore.setState({ locale: "es" });
    try {
      expect(authErrorMessage(closed, "f")).toBe("Aquí no se pueden crear cuentas nuevas. Pide una invitación a un admin.");
    } finally {
      useUiStore.setState({ locale: "en" });
    }
  });

  it("keeps the caller's own words in Spanish when the sign-in service only has an English message", () => {
    useUiStore.setState({ locale: "es" });
    try {
      expect(authErrorMessage({ status: 401, message: "Invalid email or password" }, "No se pudo iniciar sesión.")).toBe(
        "No se pudo iniciar sesión.",
      );
    } finally {
      useUiStore.setState({ locale: "en" });
    }
  });
});
