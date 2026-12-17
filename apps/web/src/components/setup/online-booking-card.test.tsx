import { readFileSync } from "node:fs";
import path from "node:path";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { contrast, fitAccent, lookFor } from "@/lib/booking-look";
import { DEFAULT_THEME, FONT_STACKS, isLogoUrl, isPrivacyNoticeUrl, DEFAULT_DARK_COLORS } from "@/lib/online-booking";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { OnlineBookingCard } from "./online-booking-card";
import { SetupView } from "./setup-view";

const PATH = "/v1/venues/v1/online-booking";
const ROTATE = `${PATH}/rotate-key`;

/** The dark palette of a look. The looks these tests pick are never the default one, so it is always there. */
function darkOf(look: ReturnType<typeof lookFor>) {
  if (!look.darkColors) throw new Error("the look has no dark colors");
  return look.darkColors;
}

const SETTINGS = {
  enabled: false,
  bookingKey: null as string | null,
  allowedOrigins: [] as string[],
  services: null,
  weekdays: null,
  minPartySize: 1,
  maxPartySize: 8,
  leadTimeMinutes: 0,
  maxAdvanceDays: null,
  selfServiceCutoffMinutes: 120,
  maxOpenBookingsPerContact: 2,
  confirmationMode: "auto",
  askConsent: false,
  locale: "es",
  privacyNoticeUrl: null as string | null,
  publicZones: [] as string[],
  showServiceNames: false,
  theme: {},
};

const SERVICES = {
  services: [
    { name: "lunch", openStart: "13:00", openEnd: "16:00", days: [1, 2, 3, 4, 5] },
    { name: "dinner", openStart: "20:00", openEnd: "23:00", days: [1, 2, 3, 4, 5, 6, 7] },
  ],
};

function setup(settings: Partial<typeof SETTINGS> = {}, extra: Parameters<typeof mockApi>[0] = {}) {
  const current = { ...SETTINGS, ...settings };
  return mockApi({
    [`GET ${PATH}`]: { body: current },
    [`PUT ${PATH}`]: (r) => ({ body: { ...current, ...(r.body as object), warnings: [] } }),
    "GET /v1/venues/v1/services": { body: SERVICES },
    ...extra,
  });
}

async function loaded() {
  await screen.findByLabelText("Largest party");
  await screen.findByRole("checkbox", { name: "lunch" });
}

describe("OnlineBookingCard", () => {
  afterEach(resetApiMocks);

  it("loads the settings", async () => {
    setup({ maxPartySize: 6, allowedOrigins: ["https://example.com"] });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await waitFor(() => expect(screen.getByLabelText("Largest party")).toHaveValue("6"));
    expect(screen.getByLabelText("Website addresses")).toHaveValue("https://example.com");
    expect(screen.getByLabelText("Take reservations online")).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "lunch" })).toBeChecked();
    expect(screen.getByText(/the first time you turn on online booking/)).toBeInTheDocument();
  });

  it("sends only the changed fields when saving", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const max = screen.getByLabelText("Largest party");
    await user.clear(max);
    await user.type(max, "10");
    await user.click(screen.getByRole("checkbox", { name: "Sun" }));
    await user.click(screen.getByRole("checkbox", { name: "lunch" }));
    await user.type(screen.getByLabelText("Website addresses"), "https://Example.com");
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH)[0].body).toEqual({
      maxPartySize: 10,
      weekdays: [1, 2, 3, 4, 5, 6],
      services: ["dinner"],
      allowedOrigins: ["https://example.com"],
    });
    expect(api.calls("PUT", PATH)[0].headers["Idempotency-Key"]).toBeTruthy();
    expect(await screen.findByText("Online booking saved")).toBeInTheDocument();
  });

  it("sends nothing when nothing changed", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    expect(await screen.findByText("Nothing to save")).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });

  it("rejects invalid input in the form and sends nothing", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.clear(screen.getByLabelText("Largest party"));
    await user.type(screen.getByLabelText("Largest party"), "500");
    await user.type(screen.getByLabelText("Website addresses"), "http://example.com/path");
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    expect(await screen.findByText("Enter a whole number from 1 to 100.")).toBeInTheDocument();
    expect(screen.getByText(/Write each address like https:\/\/example\.com/)).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });

  it("puts the switch back and lists only what is missing on online_booking_incomplete", async () => {
    const user = userEvent.setup();
    setup(
      {},
      {
        [`PUT ${PATH}`]: { status: 409, body: { code: "online_booking_incomplete" } },
        "GET /v1/venues": { body: { venues: [{ id: "v1", name: "Casa", timezone: "UTC", enabled: true, role: "admin" }] } },
        "GET /v1/venues/v1/services": { body: { services: [] } },
      },
    );
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await screen.findByLabelText("Largest party");

    await user.click(screen.getByLabelText("Take reservations online"));

    expect(await screen.findByText(/Nothing was saved/)).toBeInTheDocument();
    expect(screen.getByLabelText("Take reservations online")).not.toBeChecked();
    expect(screen.getByText(/Add your opening hours/)).toBeInTheDocument();
    expect(screen.queryByText(/Give your restaurant a name/)).not.toBeInTheDocument();
  });

  it("lists the missing venue name", async () => {
    const user = userEvent.setup();
    setup(
      {},
      {
        [`PUT ${PATH}`]: { status: 409, body: { code: "online_booking_incomplete" } },
        "GET /v1/venues": { body: { venues: [{ id: "v1", name: " ", timezone: "UTC", enabled: true, role: "admin" }] } },
      },
    );
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    await user.click(screen.getByLabelText("Take reservations online"));
    expect(await screen.findByText(/Give your restaurant a name/)).toBeInTheDocument();
    expect(screen.queryByText(/Add your opening hours/)).not.toBeInTheDocument();
  });

  it("keeps unsaved edits when the settings refetch with the same values", async () => {
    const user = userEvent.setup();
    setup();
    const { queryClient } = renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.clear(screen.getByLabelText("Largest party"));
    await user.type(screen.getByLabelText("Largest party"), "5");
    // A new object with the same saved values, as a refetch or a cache write can produce.
    act(() => {
      queryClient.setQueryData(["online-booking", "v1"], { ...SETTINGS, theme: {} });
    });
    await queryClient.invalidateQueries({ queryKey: ["online-booking", "v1"] });
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));

    expect(screen.getByLabelText("Largest party")).toHaveValue("5");
  });

  it("saves the switch at once, alone, shows it saved and keeps the edits not saved yet", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.clear(screen.getByLabelText("Largest party"));
    await user.type(screen.getByLabelText("Largest party"), "5");
    await user.click(screen.getByLabelText("Take reservations online"));

    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH)[0].body).toEqual({ enabled: true });
    expect(await screen.findByText("Online booking saved")).toBeInTheDocument();
    expect(screen.getByLabelText("Take reservations online")).toBeChecked();
    expect(screen.getByText("Live")).toBeInTheDocument();
    expect(screen.getByLabelText("Largest party")).toHaveValue("5");

    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(2));
    expect(api.calls("PUT", PATH)[1].body).toEqual({ maxPartySize: 5 });
  });


  it("shows the key and copies it", async () => {
    const user = userEvent.setup();
    setup({ enabled: true, bookingKey: "pk_abc123" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(await screen.findByLabelText("Booking link code")).toHaveValue("pk_abc123");
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("pk_abc123");
  });

  it("gives the whole booking link once booking is live: one button opens it, one copies it", async () => {
    const user = userEvent.setup();
    setup({ enabled: true, bookingKey: "pk_abc123" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const host = (await screen.findByLabelText("Public web address")) as HTMLInputElement;
    const link = `${host.value.replace(/\/+$/, "")}/w/pk_abc123`;
    const open = screen.getByRole("link", { name: "Open booking page" });
    expect(open).toHaveAttribute("href", link);
    expect(open).toHaveAttribute("target", "_blank");
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy booking link" }));
    expect(writeText).toHaveBeenCalledWith(link);
  });

  it("shows both embed snippets with the shared address, and copies each", async () => {
    const user = userEvent.setup();
    setup({ enabled: true, bookingKey: "pk_abc123", locale: "en" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const o = window.location.origin;
    const script = screen.getByLabelText(/Embed code with automatic height/);
    const frame = screen.getByLabelText("Embed code with a fixed height");
    expect(script).toHaveValue(`<script src="${o}/w/embed.js" data-key="pk_abc123" async></script>`);
    expect(frame).toHaveValue(
      `<iframe src="${o}/w/pk_abc123" title="Book a table" width="100%" height="640" style="border:0" loading="lazy"></iframe>`,
    );

    const host = screen.getByLabelText("Public web address");
    await user.clear(host);
    await user.type(host, "https://reservas.example.com/");
    expect(script).toHaveValue(
      '<script src="https://reservas.example.com/w/embed.js" data-key="pk_abc123" async></script>',
    );
    expect(frame).toHaveValue(
      '<iframe src="https://reservas.example.com/w/pk_abc123" title="Book a table" width="100%" height="640" style="border:0" loading="lazy"></iframe>',
    );

    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy embed code with automatic height" }));
    expect(writeText).toHaveBeenLastCalledWith(
      '<script src="https://reservas.example.com/w/embed.js" data-key="pk_abc123" async></script>',
    );
    await user.click(screen.getByRole("button", { name: "Copy embed code with a fixed height" }));
    expect(writeText).toHaveBeenLastCalledWith((frame as HTMLTextAreaElement).value);
  });

  it("names the frame in the language of the booking page, whatever language the staff app is in", async () => {
    setup({ enabled: true, bookingKey: "pk_abc123", locale: "es" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const o = window.location.origin;
    expect(screen.getByLabelText(/Embed code with automatic height/)).toHaveValue(
      `<script src="${o}/w/embed.js" data-key="pk_abc123" data-title="Reserva una mesa" async></script>`,
    );
    expect(screen.getByLabelText("Embed code with a fixed height")).toHaveValue(
      `<iframe src="${o}/w/pk_abc123" title="Reserva una mesa" width="100%" height="640" style="border:0" loading="lazy"></iframe>`,
    );
  });

  it("adds the dark-mode option to both snippets when asked", async () => {
    const user = userEvent.setup();
    setup({ enabled: true, bookingKey: "pk_abc123", locale: "en" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const o = window.location.origin;
    const script = screen.getByLabelText(/Embed code with automatic height/);
    const frame = screen.getByLabelText("Embed code with a fixed height");
    await user.click(screen.getByRole("switch", { name: /Follow my visitors/ }));
    expect(script).toHaveValue(`<script src="${o}/w/embed.js" data-key="pk_abc123" data-scheme="auto" async></script>`);
    expect(frame).toHaveValue(
      `<iframe src="${o}/w/pk_abc123?scheme=auto" title="Book a table" width="100%" height="640" style="border:0" loading="lazy"></iframe>`,
    );

    await user.click(screen.getByRole("switch", { name: /Follow my visitors/ }));
    expect(script).toHaveValue(`<script src="${o}/w/embed.js" data-key="pk_abc123" async></script>`);
  });

  it("flags an address that is not an origin and disables both copy buttons", async () => {
    const user = userEvent.setup();
    setup({ enabled: true, bookingKey: "pk_abc123" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(screen.queryByText(/Enter only the first part of the address/)).not.toBeInTheDocument();
    const host = screen.getByLabelText("Public web address");
    await user.clear(host);
    await user.type(host, "https://reservas.example.com/path");
    expect(screen.getByText(/Enter only the first part of the address/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy embed code with automatic height" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Copy embed code with a fixed height" })).toBeDisabled();
  });

  it("tells which Content-Security-Policy directives each snippet needs", async () => {
    setup({ enabled: true, bookingKey: "pk_abc123" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(screen.getByText(/accepts a script/).textContent).toMatch(/script-src and frame-src/);
    const fallback = screen.getByText(/removes scripts/).textContent ?? "";
    expect(fallback).toMatch(/frame-src/);
    expect(fallback).not.toMatch(/script-src/);
  });

  it("hides the embed code while online booking is off, even with a key", async () => {
    setup({ enabled: false, bookingKey: "pk_abc123" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(await screen.findByLabelText("Booking link code")).toHaveValue("pk_abc123");
    expect(screen.queryByLabelText("Embed code with a fixed height")).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Embed code with automatic height/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Public web address")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open booking page" })).not.toBeInTheDocument();
  });

  it("rotates the key only after confirmation, and says the old key stops at once", async () => {
    const user = userEvent.setup();
    const api = setup(
      { enabled: true, bookingKey: "pk_old" },
      { [`POST ${ROTATE}`]: { body: { ...SETTINGS, enabled: true, bookingKey: "pk_new" } } },
    );
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    await screen.findByLabelText("Booking link code");

    await user.click(screen.getByRole("button", { name: "Replace link" }));
    expect(await screen.findByText(/stop working right away/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(api.calls("POST", ROTATE)).toHaveLength(0);
    expect(screen.getByLabelText("Booking link code")).toHaveValue("pk_old");

    await user.click(screen.getByRole("button", { name: "Replace link" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Replace link") as HTMLElement,
    );

    await waitFor(() => expect(api.calls("POST", ROTATE)).toHaveLength(1));
    await waitFor(() => expect(screen.getByLabelText("Booking link code")).toHaveValue("pk_new"));
    expect((screen.getByLabelText("Embed code with a fixed height") as HTMLTextAreaElement).value).toContain("/w/pk_new");
    expect((screen.getByLabelText(/Embed code with automatic height/) as HTMLTextAreaElement).value).toContain(
      'data-key="pk_new"',
    );
  });

  it("shows a friendly message when the rotate is refused", async () => {
    const user = userEvent.setup();
    setup(
      { enabled: true, bookingKey: "pk_old" },
      { [`POST ${ROTATE}`]: { status: 403, body: { code: "forbidden" } } },
    );
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    await screen.findByLabelText("Booking link code");

    await user.click(screen.getByRole("button", { name: "Replace link" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(
      Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Replace link") as HTMLElement,
    );

    expect(await screen.findByText("Only an admin can change this.")).toBeInTheDocument();
    expect(screen.getByLabelText("Booking link code")).toHaveValue("pk_old");
  });

  const preview = () => screen.getByTestId("theme-preview");
  const part = (name: string) => preview().querySelector(`[data-part="${name}"]`) as HTMLElement;
  const choice = (name: string) => screen.getByRole("radio", { name });

  it("shows the built-in look when the venue has no theme", async () => {
    setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(choice("Aubergine")).toBeChecked();
    expect(choice("Soft")).toBeChecked();
    expect(choice("Modern")).toBeChecked();
    expect(screen.getByTestId("look-color-name")).toHaveTextContent("Aubergine");
    expect(screen.getByRole("img", { name: "Preview of the booking page" })).toHaveStyle({
      background: DEFAULT_THEME.colors.background,
    });
    expect(part("book")).toHaveStyle({ background: DEFAULT_THEME.colors.primary });
    // One color to choose: no box per color, no pixels, no logo address, nothing set by hand.
    expect(screen.queryByLabelText("Buttons")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Logo address")).not.toBeInTheDocument();
    expect(screen.queryByTestId("look-by-hand")).not.toBeInTheDocument();
  });

  it("matches every color to the one picked, in light and in dark, and the preview follows", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    const look = lookFor("#1f5c45");
    const darkLook = darkOf(look);

    await user.click(choice("Forest"));
    await user.click(choice("Round"));
    await user.click(choice("Classic"));
    expect(choice("Forest")).toBeChecked();
    expect(choice("Aubergine")).not.toBeChecked();
    expect(preview()).toHaveStyle({ background: "#ffffff", borderRadius: "16px" });
    expect(preview().getAttribute("style")).toContain("serif");
    expect(part("book")).toHaveStyle({ background: "#1f5c45", color: "#ffffff" });
    expect(part("time-chosen")).toHaveStyle({ background: "#1f5c45" });
    expect(part("time")).toHaveStyle({ background: look.colors.surface });

    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(screen.getByRole("img", { name: "Preview of the booking page in dark mode" })).toHaveStyle({
      background: darkLook.background,
    });
    expect(part("book")).toHaveStyle({ background: darkLook.primary, color: darkLook.onPrimary });

    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    const { theme } = api.calls("PUT", PATH)[0].body as { theme: Record<string, Record<string, string>> };
    // Colors equal to the built-in ones (white) are left out, as before.
    expect(theme.colors).toEqual({
      primary: "#1f5c45",
      surface: look.colors.surface,
      text: look.colors.text,
      muted: look.colors.muted,
      border: look.colors.border,
    });
    expect(theme.darkColors).toEqual(look.darkColors);
    expect(theme).toMatchObject({ radius: 16, font: "serif" });
    expect(theme).not.toHaveProperty("logoUrl");
    expect(theme).not.toHaveProperty("darkRadius");
  });

  it("makes a pale color of the venue's own darker until it reads, and says so", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    const fitted = fitAccent("#ffe066");

    fireEvent.change(screen.getByLabelText("Another color"), { target: { value: "#ffe066" } });
    expect(screen.getByTestId("look-color-name")).toHaveTextContent(`Your own color · ${fitted}`);
    expect(screen.getByTestId("look-color-name")).toHaveTextContent("Made a little darker");
    expect(part("book")).toHaveStyle({ background: fitted, color: "#ffffff" });
    for (const { name } of [{ name: "Aubergine" }, { name: "Forest" }]) expect(choice(name)).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect((api.calls("PUT", PATH)[0].body as { theme: { colors: { primary: string } } }).theme.colors.primary).toBe(fitted);
  });

  it("says why black is not black on a dark page, and the dark preview shows the lighter shade it names", async () => {
    const user = userEvent.setup();
    setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    const look = lookFor("#000000");
    const darkLook = darkOf(look);

    fireEvent.change(screen.getByLabelText("Another color"), { target: { value: "#000000" } });
    // Black reads on white as it is, so nothing is "made darker"; what changes is the dark page.
    expect(screen.getByTestId("look-color-name")).toHaveTextContent("Your own color · #000000");
    expect(screen.getByTestId("look-color-name")).not.toHaveTextContent("Made a little darker");
    const note = screen.getByTestId("look-dark-note");
    expect(note).toHaveTextContent("Guests in dark mode see the lighter shade");
    expect(note).toHaveTextContent("Black turns light grey.");
    // The two shades are shown side by side: the one picked and the one a dark page uses.
    const [light, dark] = [...note.querySelectorAll<HTMLElement>("[style]")];
    expect(light).toHaveStyle({ background: "#000000" });
    expect(dark).toHaveStyle({ background: darkLook.primary });

    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(part("book")).toHaveStyle({ background: darkLook.primary, color: darkLook.onPrimary });
    // Readable in both: the pair the note describes keeps the contrast the page promises.
    expect(contrast(darkLook.primary, darkLook.background)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkLook.onPrimary, darkLook.primary)).toBeGreaterThanOrEqual(4.5);
  });

  it("does not describe a dark shade for a look whose colors were set one by one", async () => {
    setup({
      theme: { colors: { primary: "#112233", background: "#fafafa", surface: "#eeeeee", text: "#111111", muted: "#555555", border: "#cccccc", onPrimary: "#ffffff" }, radius: 12 },
    } as Partial<typeof SETTINGS>);
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    await screen.findByTestId("look-by-hand");
    expect(screen.queryByTestId("look-dark-note")).not.toBeInTheDocument();
  });

  it("is named for the guest booking page, never as a theme or a look on its own", async () => {
    setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();
    const editor = screen.getByRole("group", { name: "Color of the guest booking page" });
    expect(within(editor).getByText(/Pick one color and the rest of the page/)).toBeInTheDocument();
    expect(within(editor).getByText("This doesn't change how OpenCovers looks for your team.")).toBeInTheDocument();
    expect(within(editor).getByRole("button", { name: "Your team's colors are in Appearance" })).toBeInTheDocument();
  });

  it("accepts only an https image address as a saved logo", () => {
    for (const bad of [
      "http://example.com/l.png",
      "javascript:alert(1)",
      "data:image/png;base64,AAAA",
      "https://user:pw@example.com/l.png",
      "https://example.com/a b.png",
      `https://example.com/${"a".repeat(2048)}`,
    ]) {
      expect(isLogoUrl(bad), bad).toBe(false);
    }
    expect(isLogoUrl("https://cdn.example.com/logo.png")).toBe(true);
  });

  it("labels the privacy notice field and says the venue supplies its own notice", async () => {
    setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const field = screen.getByLabelText("Link to your privacy notice");
    expect(field).toHaveValue("");
    expect(field).toHaveAccessibleDescription(/the privacy notice on your own website/);
  });

  it("saves a privacy notice address, trimmed, and sends only that field", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.type(screen.getByLabelText("Link to your privacy notice"), "  https://example.com/privacy  ");
    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ privacyNoticeUrl: "https://example.com/privacy" });
  });

  it("shows the stored address and clears it with null when emptied", async () => {
    const user = userEvent.setup();
    const api = setup({ privacyNoticeUrl: "https://example.com/privacy" });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const field = screen.getByLabelText("Link to your privacy notice");
    await waitFor(() => expect(field).toHaveValue("https://example.com/privacy"));
    await user.clear(field);
    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ privacyNoticeUrl: null });
  });

  it("refuses a privacy notice address the API would refuse and sends nothing", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.type(screen.getByLabelText("Link to your privacy notice"), "http://example.com/privacy");
    await user.click(screen.getByRole("button", { name: "Save online booking" }));
    const message = await screen.findByText("Enter a link that starts with https:// and has no spaces.");
    expect(message).toHaveAttribute("role", "alert");
    expect(screen.getByLabelText("Link to your privacy notice")).toHaveAttribute("aria-invalid", "true");
    expect(api.calls("PUT", PATH)).toHaveLength(0);

    for (const bad of [
      "http://example.com/p",
      "javascript:alert(1)",
      "data:text/html,hi",
      "example.com/p",
      "https://",
      "https:///p",
      "https:example.com/p",
      "https://user:pw@example.com/",
      "https://user@example.com/",
      "https://example.com/a b",
      "https://example.com/\n",
      `https://example.com/${"a".repeat(2049 - 20)}`,
    ]) {
      expect(isPrivacyNoticeUrl(bad), bad).toBe(false);
    }
    for (const good of ["https://example.com/privacy", "HTTPS://Example.com/P?x=1#y", "https://example.com:8443/"]) {
      expect(isPrivacyNoticeUrl(good), good).toBe(true);
    }
    expect(isPrivacyNoticeUrl(`https://example.com/${"a".repeat(2048 - 20)}`)).toBe(true);
  });

  it("goes back to the built-in look with theme null when Aubergine is picked", async () => {
    const user = userEvent.setup();
    const api = setup({ theme: { ...lookFor("#1f5c45"), font: "rounded" } } as Partial<typeof SETTINGS>, {
      [`PUT ${PATH}`]: { body: { ...SETTINGS, warnings: [] } },
    });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await waitFor(() => expect(choice("Forest")).toBeChecked());
    expect(choice("Friendly")).toBeChecked();
    expect(screen.queryByTestId("look-by-hand")).not.toBeInTheDocument();
    await user.click(choice("Aubergine"));
    await user.click(choice("Modern"));
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH)[0].body).toEqual({ theme: null });
  });

  it("keeps a look that was set by hand as it is, until a color is picked", async () => {
    const user = userEvent.setup();
    const byHand = { colors: { primary: "#aa0000", background: "#fafafa" }, radius: 12, darkFont: "serif", logoUrl: "https://cdn.example.com/logo.png" };
    const api = setup({ theme: byHand } as Partial<typeof SETTINGS>, {
      [`PUT ${PATH}`]: (r) => ({ body: { ...SETTINGS, ...(r.body as object), warnings: [] } }),
    });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await waitFor(() => expect(preview()).toHaveStyle({ background: "#fafafa", borderRadius: "12px" }));
    expect(screen.getByTestId("look-by-hand")).toBeInTheDocument();
    expect(screen.getByTestId("look-color-name")).toHaveTextContent("Custom colors");
    for (const name of ["Aubergine", "Wine", "Square", "Soft", "Round"]) expect(choice(name)).not.toBeChecked();
    expect(screen.getByText("The page shows a logo from cdn.example.com.")).toBeInTheDocument();

    await user.click(choice("Wine"));
    expect(screen.queryByTestId("look-by-hand")).not.toBeInTheDocument();
    expect(preview()).toHaveStyle({ background: "#ffffff", borderRadius: "8px" });
    await user.click(screen.getByRole("button", { name: "Remove logo" }));
    expect(screen.queryByText(/The page shows a logo/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    const { theme } = api.calls("PUT", PATH)[0].body as { theme: Record<string, unknown> };
    expect(theme).toMatchObject({ colors: { primary: "#8a1c3a" }, darkColors: lookFor("#8a1c3a").darkColors });
    for (const gone of ["radius", "darkRadius", "darkFont", "logoUrl"]) expect(theme).not.toHaveProperty(gone);
  });

  it("shows the contrast warning after a save that the engine accepted with low_contrast", async () => {
    const user = userEvent.setup();
    setup({}, {
      [`PUT ${PATH}`]: (r) => ({
        body: {
          ...SETTINGS,
          ...(r.body as object),
          warnings: [{ code: "low_contrast", message: "low", ratio: 1.24 }],
        },
      }),
    });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.click(choice("Forest"));
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    const alert = await screen.findByText(/find the booking page hard to read\./);
    expect(alert).toHaveTextContent("Some guests may");
    expect(alert).toHaveTextContent("Pick a color above to fix it.");
  });

  it("shows the dark contrast warning apart from the light one", async () => {
    const user = userEvent.setup();
    setup({}, {
      [`PUT ${PATH}`]: (r) => ({
        body: {
          ...SETTINGS,
          ...(r.body as object),
          warnings: [{ code: "low_contrast", message: "low", ratio: 2.1, palette: "dark" }],
        },
      }),
    });
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.click(choice("Forest"));
    await user.click(screen.getByRole("button", { name: "Save online booking" }));

    const alert = await screen.findByText(/hard to read in dark mode/);
    expect(alert).toHaveTextContent("Pick a color above to fix it.");
    expect(screen.queryByText(/hard to read\. Pick a color/)).not.toBeInTheDocument();
  });

  it("keeps the built-in dark look equal to the widget's stylesheet", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../../../widget/src/styles.css"), "utf8");
    const dark = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"), css.indexOf("@theme inline"));
    const vars = {
      primary: "--oc-primary",
      onPrimary: "--oc-on-primary",
      background: "--oc-background",
      surface: "--oc-surface",
      text: "--oc-text",
      muted: "--oc-muted",
      border: "--oc-border",
    } as const;
    for (const [key, name] of Object.entries(vars)) {
      expect(dark).toContain(`${name}: ${DEFAULT_DARK_COLORS[key as keyof typeof vars]};`);
    }
  });

  it("keeps the built-in look equal to the widget's stylesheet", () => {
    const css = readFileSync(path.resolve(import.meta.dirname, "../../../../widget/src/styles.css"), "utf8");
    const vars = {
      primary: "--oc-primary",
      onPrimary: "--oc-on-primary",
      background: "--oc-background",
      surface: "--oc-surface",
      text: "--oc-text",
      muted: "--oc-muted",
      border: "--oc-border",
    } as const;
    for (const [key, name] of Object.entries(vars)) {
      expect(css).toContain(`${name}: ${DEFAULT_THEME.colors[key as keyof typeof vars]};`);
    }
    expect(css).toContain(`--oc-radius: ${DEFAULT_THEME.radius}px;`);
    expect(css).toContain(`--oc-font: ${FONT_STACKS.system};`);
    const widgetTheme = readFileSync(path.resolve(import.meta.dirname, "../../../../widget/src/theme.ts"), "utf8");
    for (const stack of Object.values(FONT_STACKS)) expect(widgetTheme).toContain(`'${stack}'`);
  });

  it("is only shown to an admin in the Setup view, as a row of Extras that the old link still opens", async () => {
    setup();
    window.history.replaceState(null, "", "/?section=online");
    const { unmount } = renderWithApp(<SetupView venueId="v1" role="write" />);
    await screen.findByRole("tablist");
    expect(screen.queryByRole("tab", { name: "Extras" })).not.toBeInTheDocument();
    expect(screen.queryByText("Online booking page")).not.toBeInTheDocument();
    unmount();

    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Online booking page/ })).toHaveAttribute("aria-expanded", "true");
    expect(await screen.findByLabelText("Take reservations online")).toBeVisible();
    window.history.replaceState(null, "", "/");
  });
});

function tablesWith(...zones: string[]) {
  return {
    "GET /v1/venues/v1/tables": {
      body: {
        tables: zones.map((zone, i) => ({
          id: `t${i}`, name: `T${i}`, seats: 4, zone, shape: "round", posX: 0, posY: 0, rotation: 0,
        })),
      },
    },
  };
}

describe("OnlineBookingCard public zones and service names", () => {
  afterEach(resetApiMocks);
  const save = () => screen.getByRole("button", { name: "Save online booking" });

  it("offers the distinct non-empty zones of the tables and saves two", async () => {
    const user = userEvent.setup();
    const api = setup({}, tablesWith("terrace", "indoor", "terrace", ""));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await screen.findByRole("checkbox", { name: "terrace" });
    expect(screen.getByRole("checkbox", { name: "indoor" })).not.toBeChecked();
    expect(screen.getAllByRole("checkbox", { name: "terrace" })).toHaveLength(1);
    await user.click(screen.getByRole("checkbox", { name: "terrace" }));
    await user.click(screen.getByRole("checkbox", { name: "indoor" }));
    await user.click(save());
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ publicZones: ["terrace", "indoor"] });
  });

  it("blocks saving exactly one zone with a message", async () => {
    const user = userEvent.setup();
    const api = setup({}, tablesWith("terrace", "indoor"));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await user.click(await screen.findByRole("checkbox", { name: "terrace" }));
    await user.click(save());
    expect(await screen.findByText("Pick at least two areas, or none.")).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });

  it("clears the zones with an empty list", async () => {
    const user = userEvent.setup();
    const api = setup({ publicZones: ["terrace", "indoor"] }, tablesWith("terrace", "indoor"));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const terrace = await screen.findByRole("checkbox", { name: "terrace" });
    await waitFor(() => expect(terrace).toBeChecked());
    await user.click(terrace);
    await user.click(screen.getByRole("checkbox", { name: "indoor" }));
    await user.click(save());
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ publicZones: [] });
  });

  it("blocks more than 10 zones", async () => {
    const user = userEvent.setup();
    const names = Array.from({ length: 11 }, (_, i) => `zone${i}`);
    const api = setup({}, tablesWith(...names));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await screen.findByRole("checkbox", { name: "zone0" });
    for (const n of names) await user.click(screen.getByRole("checkbox", { name: n }));
    await user.click(save());
    expect(await screen.findByText("Pick up to 10 areas.")).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });

  it("disables the field and points to Tables when fewer than two zones exist", async () => {
    setup({}, tablesWith("terrace", ""));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    expect(await screen.findByText(/give your tables at least two different areas/)).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "terrace" })).not.toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Areas guests can choose" })).toBeDisabled();
  });

  it("shows a saved zone that no table has, marked, and lets it be removed", async () => {
    const user = userEvent.setup();
    const api = setup({ publicZones: ["terrace", "indoor", "garden"] }, tablesWith("terrace", "indoor"));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const garden = await screen.findByRole("checkbox", { name: /garden/ });
    expect(garden).toBeChecked();
    expect(screen.getByText(/no tables/)).toBeInTheDocument();
    await user.click(garden);
    await user.click(save());
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ publicZones: ["terrace", "indoor"] });
  });

  it("toggles show service names and sends it", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    const sw = screen.getByLabelText("Show the names of your opening hours");
    expect(sw).not.toBeChecked();
    await user.click(sw);
    await user.click(save());
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH).at(0)?.body).toEqual({ showServiceNames: true });
  });

  it("sends neither field when they are untouched", async () => {
    const user = userEvent.setup();
    const api = setup({ publicZones: ["terrace", "indoor"], showServiceNames: true }, tablesWith("terrace", "indoor"));
    renderWithApp(<OnlineBookingCard venueId="v1" />);
    await loaded();

    await waitFor(() => expect(screen.getByLabelText("Show the names of your opening hours")).toBeChecked());
    await user.click(save());
    expect(await screen.findByText("Nothing to save")).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });
});
