import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { APP_THEMES } from "@/lib/app-themes";
import { ThemeProvider } from "@/lib/theme-provider";
import { useUiStore } from "@/stores/ui-store";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { translateIn } from "@/i18n";
import { placeForSection } from "@/lib/settings-section";
import { COMMON_SETTINGS, SETTINGS_INDEX, searchSettings } from "./settings-index";
import { SetupView } from "./setup-view";

const TABLES = {
  tables: [
    { id: "t1", name: "Mesa 1", seats: 4, zone: "Terraza", shape: "round", posX: 0, posY: 0, rotation: 0 },
    { id: "t2", name: "Mesa 2", seats: 1, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 },
  ],
};
const SERVICES = {
  services: [{ name: "dinner", openStart: "20:00", openEnd: "23:00", days: [1, 2, 3, 4, 5, 6, 7] }],
};

// Names also appear in the floor editor, so find the row of the list.
const row = (text: string) =>
  screen
    .getAllByText(text)
    .map((el) => el.closest("li"))
    .find(Boolean) as HTMLElement;

const CONFIG = {
  enabled: true, noticeAddress: "", notificationsEnabled: false, resendConfigured: false,
  fromEmail: "", slotIntervalMinutes: 15, leadTimeMinutes: 0, lastSeatingOffsetMinutes: 0, overbookingCeiling: 0,
};
const ONLINE = {
  enabled: true, bookingKey: "bk_test", allowedOrigins: [], services: null, weekdays: null, minPartySize: 1,
  maxPartySize: 8, leadTimeMinutes: 0, maxAdvanceDays: null, selfServiceCutoffMinutes: 120,
  maxOpenBookingsPerContact: 2, confirmationMode: "auto", askConsent: false, locale: "es", privacyNoticeUrl: null,
  publicZones: [], showServiceNames: false, theme: {},
};

function setup(routes: Parameters<typeof mockApi>[0] = {}) {
  return mockApi({
    "GET /v1/venues/v1/tables": { body: TABLES },
    "GET /v1/venues/v1/services": { body: SERVICES },
    "DELETE /v1/venues/v1/tables/t1": { body: { tables: [TABLES.tables[1]] } },
    "DELETE /v1/venues/v1/services/dinner": { body: { services: [] } },
    ...routes,
  });
}

const open = (section: string) => window.history.replaceState(null, "", `/?section=${section}`);

describe("SetupView", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("offers every section to an admin as tabs, in the order they are used, Tables & hours first and selected", async () => {
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const bar = await screen.findByRole("tablist", { name: "Settings sections" });
    const tabs = within(bar).getAllByRole("tab");
    expect(tabs.map((t) => t.textContent)).toEqual(["Tables & hours", "Restaurant", "Appearance", "Extras"]);
    expect(screen.getByRole("tab", { name: "Tables & hours" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "Restaurant" })).toHaveAttribute("tabindex", "-1");
    const panel = screen.getByRole("tabpanel", { name: "Tables & hours" });
    expect(panel).toBeVisible();
    expect(screen.getByRole("tab", { name: "Tables & hours" })).toHaveAttribute("aria-controls", panel.id);
    expect(await screen.findByText("Add table")).toBeInTheDocument();
    expect(screen.queryByText("Closed dates")).not.toBeInTheDocument();
  });

  it("hides the admin-only section from other roles, even by the address", async () => {
    open("developers");
    setup();
    renderWithApp(<SetupView venueId="v1" role="write" />);
    const bar = await screen.findByRole("tablist", { name: "Settings sections" });
    expect(within(bar).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Tables & hours", "Restaurant", "Appearance"]);
    expect(screen.getByRole("tab", { name: "Tables & hours" })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("API keys")).not.toBeInTheDocument();
  });

  it.each(["write", "read"] as const)("shows tables, hours and the plan to read, with nothing to change them, to the %s role", async (role) => {
    setup();
    renderWithApp(<SetupView venueId="v1" role={role} />);
    const panel = await screen.findByRole("tabpanel", { name: "Tables & hours" });
    // The lists are all there.
    expect(await within(panel).findByText("dinner")).toBeInTheDocument();
    expect(row("Mesa 1")).toHaveTextContent("4");
    // One line says why nothing can be changed, and no control leads to a form the engine would refuse.
    expect(within(panel).getAllByText("Only an admin can change tables and opening hours.")).toHaveLength(1);
    for (const name of ["Add table", "Add opening hours", "Arrange the floor", /^Edit /, /^Remove /]) {
      expect(within(panel).queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("tells a non-admin that an admin adds the opening hours when there are none", async () => {
    setup({ "GET /v1/venues/v1/services": { body: { services: [] } } });
    renderWithApp(<SetupView venueId="v1" role="write" />);
    expect(await screen.findByText("Nothing can be booked until an admin adds the opening hours.")).toBeInTheDocument();
  });

  it("keeps every control for an admin, without the line about admins", async () => {
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect(await screen.findByRole("button", { name: "More for Mesa 1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove dinner" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add opening hours" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Arrange the floor" })).toBeInTheDocument();
    expect(screen.queryByText("Only an admin can change tables and opening hours.")).not.toBeInTheDocument();
  });

  it("shows a section on click and records it in the address", async () => {
    const user = userEvent.setup();
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("tab", { name: "Restaurant" }));
    expect(window.location.search).toBe("?section=venue");
    expect(screen.getByRole("tabpanel", { name: "Restaurant" })).toBeVisible();
    expect(screen.getByText("Closed dates and booking limits")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add table" })).not.toBeInTheDocument();
  });

  it("opens the section named in the address", async () => {
    open("venue");
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect(await screen.findByRole("tab", { name: "Restaurant", selected: true })).toBeInTheDocument();
    expect(screen.getByRole("tabpanel", { name: "Restaurant" })).toBeVisible();
  });

  it("opens at the Tables of the first tab when the address names the tables, as the Floor page's link does", async () => {
    open("tables");
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect(await screen.findByRole("tab", { name: "Tables & hours", selected: true })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Add table" })).toBeInTheDocument();
  });

  it("falls back to Tables & hours for an unknown section", async () => {
    open("nonsense");
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect(await screen.findByRole("tab", { name: "Tables & hours", selected: true })).toBeInTheDocument();
  });

  it("moves between tabs with the arrow, Home and End keys", async () => {
    const user = userEvent.setup();
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const first = await screen.findByRole("tab", { name: "Tables & hours" });
    first.focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Restaurant" })).toHaveFocus();
    expect(screen.getByRole("tab", { name: "Restaurant" })).toHaveAttribute("aria-selected", "true");
    await user.keyboard("{End}");
    expect(screen.getByRole("tab", { name: "Extras" })).toHaveFocus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Tables & hours" })).toHaveFocus();
    await user.keyboard("{ArrowLeft}");
    expect(screen.getByRole("tab", { name: "Extras" })).toHaveFocus();
    await user.keyboard("{Home}");
    expect(screen.getByRole("tab", { name: "Tables & hours" })).toHaveFocus();
  });

  it("keeps an unsaved edit in Restaurant when switching tabs and back", async () => {
    const user = userEvent.setup();
    open("venue");
    setup({ "GET /v1/venues/v1/config": { body: CONFIG } });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const field = await screen.findByLabelText(/offer a time every/i);
    await user.clear(field);
    await user.type(field, "30");
    await user.click(screen.getByRole("tab", { name: "Tables & hours" }));
    expect(document.getElementById("settings-venue")).not.toBeVisible();
    await user.click(screen.getByRole("tab", { name: "Restaurant" }));
    expect(screen.getByLabelText(/offer a time every/i)).toHaveValue(30);
  });

  it("does not fetch the data of a section that was never opened", async () => {
    const api = setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await screen.findByRole("tablist");
    await screen.findByRole("button", { name: "More for Mesa 1" });
    for (const part of ["/config", "/online-booking", "/public-profile", "/keys"]) {
      expect(api.requests.some((r) => r.path.includes(part)), part).toBe(false);
    }
  });

  describe("Restaurant", () => {
    it("shows closed dates first, then the booking rules, and the name and time zone to read", async () => {
      open("venue");
      setup({
        "GET /v1/venues/v1/config": { body: CONFIG },
        "GET /v1/venues": { body: { venues: [{ id: "v1", name: "La Taberna", timezone: "Europe/Madrid", role: "admin" }] } },
      });
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      const panel = within(screen.getByRole("tabpanel", { name: "Restaurant" }));
      await panel.findByText("Europe/Madrid");
      await panel.findByRole("heading", { name: "Booking rules" });
      const headings = panel.getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      expect(headings.indexOf("Closed dates")).toBeLessThan(headings.indexOf("Booking rules"));
      expect(panel.getByText("La Taberna")).toBeInTheDocument();
      // What this restaurant does not use is not here: it lives in Extras.
      expect(panel.queryByText("Email confirmations")).not.toBeInTheDocument();
      expect(panel.queryByText("Let outside apps book")).not.toBeInTheDocument();
      expect(panel.queryByText("Time format")).not.toBeInTheDocument();
    });
  });

  describe("Appearance", () => {
    const appearance = (role: "admin" | "write" = "admin") => {
      open("appearance");
      setup();
      renderWithApp(
        <ThemeProvider>
          <SetupView venueId="v1" role={role} />
        </ThemeProvider>,
      );
    };
    afterEach(() => {
      localStorage.clear();
      useUiStore.setState({ locale: "en", timeFormat: "24h" });
    });

    it("says it changes only this device, and offers every theme of the top-bar menu with its name and hint", async () => {
      appearance();
      expect(await screen.findByText("This device only")).toBeInTheDocument();
      const themes = within(screen.getByRole("radiogroup", { name: "Color theme" }));
      expect(themes.getAllByRole("radio")).toHaveLength(APP_THEMES.length);
      expect(themes.getByRole("radio", { name: "Ink Neutral charcoal" })).toBeChecked();
      expect(themes.getByRole("radio", { name: "Playlist Black and bright green" })).not.toBeChecked();
    });

    it("applies a theme and light or dark at once, and keeps them on the device", async () => {
      const user = userEvent.setup();
      appearance();
      await user.click(await screen.findByRole("radio", { name: /Playlist/ }));
      expect(document.documentElement.dataset.theme).toBe("playlist");
      expect(localStorage.getItem("theme-colors")).toBe("playlist");
      expect(screen.getByRole("radio", { name: /Playlist/ })).toBeChecked();

      const mode = within(screen.getByRole("radiogroup", { name: "Light or dark" }));
      expect(mode.getByRole("radio", { name: "Automatic" })).toBeChecked();
      await user.click(mode.getByRole("radio", { name: "Dark" }));
      expect(document.documentElement).toHaveClass("dark");
      expect(localStorage.getItem("theme")).toBe("dark");
    });

    it("changes the language and the time format from the same place", async () => {
      const user = userEvent.setup();
      appearance();
      await user.click(within(await screen.findByRole("radiogroup", { name: "Time format" })).getByRole("radio", { name: /12-hour/ }));
      expect(useUiStore.getState().timeFormat).toBe("12h");
      await user.click(within(screen.getByRole("radiogroup", { name: "Language" })).getByRole("radio", { name: "Español" }));
      expect(useUiStore.getState().locale).toBe("es");
      expect(await screen.findByRole("tab", { name: "Apariencia", selected: true })).toBeInTheDocument();
    });

    it("points an admin to the color of the guest booking page, which is another thing, and opens it", async () => {
      const user = userEvent.setup();
      appearance();
      await user.click(await screen.findByRole("link", { name: "Set the booking page color" }));
      expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Online booking page/ })).toHaveAttribute("aria-expanded", "true");
    });

    it("is open to every role, without the pointer to what only an admin can change", async () => {
      appearance("write");
      expect(await screen.findByRole("radiogroup", { name: "Color theme" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Set the booking page color" })).not.toBeInTheDocument();
    });
  });

  describe("Extras", () => {
    const extras = (section = "extras", routes: Parameters<typeof mockApi>[0] = {}) => {
      open(section);
      return setup({
        "GET /v1/venues/v1/config": { body: CONFIG },
        "GET /v1/venues/v1/online-booking": { body: ONLINE },
        "GET /v1/venues/v1/public-profile": { body: { publicProfileEnabled: false } },
        "GET /v1/venues/v1/keys": { body: { keys: [{ hash: "h1", principal: "reporting", role: "read" }, { hash: "h2", principal: "agent", role: "write" }] } },
        ...routes,
      });
    };
    const row = (name: RegExp) => screen.getByRole("button", { name });

    it("lists what is optional as closed rows, each with what it is for and its state from the saved data", async () => {
      extras();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      const list = within(await screen.findByRole("list", { name: "Optional extras" }));
      await waitFor(() => expect(row(/API keys/)).toHaveTextContent("2 keys"));
      expect(list.getAllByRole("listitem").map((li) => within(li).getAllByRole("button")[0].textContent)).toEqual([
        expect.stringMatching(/^Online booking pageLiveGuests book a table themselves/),
        expect.stringMatching(/^Emails to guestsOffEmail guests when a reservation is made/),
        expect.stringMatching(/^Public profileOff/),
        expect.stringMatching(/^Booking sites and AI agentsOn/),
        expect.stringMatching(/^API keys2 keys/),
      ]);
      for (const button of list.getAllByRole("button")) expect(button).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByLabelText("Take reservations online")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("API key from Resend")).not.toBeInTheDocument();
    });

    it("opens a row in place, and keeps what was typed in it when the row is closed and opened again", async () => {
      const user = userEvent.setup();
      extras();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.click(await screen.findByRole("button", { name: /Emails to guests/ }));
      expect(window.location.search).toBe("?section=email");
      const from = await screen.findByLabelText("From address");
      await user.type(from, "hola@example.com");
      await user.click(row(/Emails to guests/));
      expect(row(/Emails to guests/)).toHaveAttribute("aria-expanded", "false");
      expect(from).not.toBeVisible();
      expect(window.location.search).toBe("?section=extras");
      await user.click(row(/Emails to guests/));
      expect(screen.getByLabelText("From address")).toBeVisible();
      expect(screen.getByLabelText("From address")).toHaveValue("hola@example.com");
    });

    it("keeps an unsaved edit in an open row when switching tabs and back", async () => {
      const user = userEvent.setup();
      extras("email");
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.type(await screen.findByLabelText("From address"), "hola@example.com");
      await user.click(screen.getByRole("tab", { name: "Tables & hours" }));
      await user.click(screen.getByRole("tab", { name: "Extras" }));
      expect(screen.getByLabelText("From address")).toHaveValue("hola@example.com");
      expect(row(/Emails to guests/)).toHaveAttribute("aria-expanded", "true");
    });

    it("saves the emails to guests with their own fields only, and the row shows the new state", async () => {
      const user = userEvent.setup();
      const api = extras("email", {
        "PUT /v1/venues/v1/config": (req) => ({ body: { ...CONFIG, ...(req.body as object), resendConfigured: true } }),
      });
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.type(await screen.findByLabelText("From address"), "hola@example.com");
      await user.click(screen.getByLabelText("Email confirmations"));
      // The switch saves at once and alone, and the row says so; what is typed stays.
      await waitFor(() => expect(api.calls("PUT", "/v1/venues/v1/config")).toHaveLength(1));
      expect(api.calls("PUT", "/v1/venues/v1/config")[0].body).toEqual({ notificationsEnabled: true });
      await waitFor(() => expect(row(/Emails to guests/)).toHaveTextContent("Emails to guestsOn"));
      expect(screen.getByLabelText("From address")).toHaveValue("hola@example.com");
      await user.type(screen.getByLabelText("API key from Resend"), "re_123");
      await user.click(screen.getByRole("button", { name: "Save email settings" }));
      await waitFor(() => expect(api.calls("PUT", "/v1/venues/v1/config")).toHaveLength(2));
      expect(api.calls("PUT", "/v1/venues/v1/config")[1].body).toEqual({
        fromEmail: "hola@example.com",
        resendApiKey: "re_123",
      });
      expect((await screen.findAllByText("Email settings saved")).length).toBeGreaterThan(0);
      // The key is never shown back.
      expect(screen.getByLabelText("API key from Resend")).toHaveValue("");
    });

    it("saves outside bookings with their own fields only", async () => {
      const user = userEvent.setup();
      const api = extras("outside", {
        "PUT /v1/venues/v1/config": (req) => ({ body: { ...CONFIG, ...(req.body as object) } }),
      });
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.click(await screen.findByLabelText("Let outside apps book"));
      await waitFor(() => expect(api.calls("PUT", "/v1/venues/v1/config")).toHaveLength(1));
      expect(api.calls("PUT", "/v1/venues/v1/config")[0].body).toEqual({ enabled: false });
      await waitFor(() => expect(row(/Booking sites and AI agents/)).toHaveTextContent("Booking sites and AI agentsOff"));
      await user.type(screen.getByLabelText("Email for notices"), "sala@example.com");
      await user.click(screen.getByRole("button", { name: "Save changes" }));
      await waitFor(() => expect(api.calls("PUT", "/v1/venues/v1/config")).toHaveLength(2));
      expect(api.calls("PUT", "/v1/venues/v1/config")[1].body).toEqual({ noticeAddress: "sala@example.com" });
    });

    it.each([
      ["online", /Online booking page/],
      ["developers", /API keys/],
    ])("opens the row of a link written for the screen as it used to be (%s)", async (section, name) => {
      extras(section);
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
      expect(row(name)).toHaveAttribute("aria-expanded", "true");
      expect(document.getElementById(`settings-${section}`)).toContainElement(row(name));
    });

    it("names the color editor for the guest booking page and points to Appearance for the app's own colors", async () => {
      const user = userEvent.setup();
      extras("online");
      renderWithApp(
        <ThemeProvider>
          <SetupView venueId="v1" role="admin" />
        </ThemeProvider>,
      );
      expect(await screen.findByRole("group", { name: "Color of the guest booking page" })).toBeInTheDocument();
      expect(screen.queryByText(/Look of the booking page/)).not.toBeInTheDocument();
      await user.click(screen.getByRole("link", { name: "Your team's colors are in Appearance" }));
      expect(await screen.findByRole("tab", { name: "Appearance", selected: true })).toBeInTheDocument();
    });
  });

  describe("Find a setting", () => {
    const find = () => screen.findByRole("combobox", { name: "Find a setting" });
    const options = () => screen.getAllByRole("option").map((o) => o.textContent);

    it("lists the settings that match what is typed, with the tab each one is in", async () => {
      const user = userEvent.setup();
      setup();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      const field = await find();
      expect(field).toHaveAttribute("aria-expanded", "false");
      await user.type(field, "hours");
      expect(field).toHaveAttribute("aria-expanded", "true");
      expect(options()).toEqual(["Opening hoursin Tables & hours"]);
      // The floor layout on the same tab has a status line of its own.
      expect(screen.getAllByRole("status").some((el) => el.textContent?.includes("1 setting found"))).toBe(true);
      await user.clear(field);
      await user.type(field, "color");
      expect(options()).toEqual(["Color themein Appearance", "Booking page colorin Extras"]);
    });

    it.each([
      ["lunch", "Opening hours"],
      ["holiday", "Closed dates"],
      ["dark", "Light or dark"],
      ["colour", "Color theme"],
      ["12-hour", "Time format"],
      ["idioma", "Language"],
      ["horario", "Opening hours"],
      ["api key", "API keys"],
      ["embed", "Booking link and embed code"],
      ["party size", "Party size for online booking"],
      ["e-mail", "Emails to guests"],
      ["floor", "Floor plan"],
      ["spotify", "Color theme"],
    ])("finds %s", async (typed, title) => {
      const user = userEvent.setup();
      setup();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.type(await find(), typed);
      expect(options()[0]).toContain(title);
    });

    it("chooses with the arrow keys and Enter: the tab opens, the card is scrolled to and takes the focus", async () => {
      const user = userEvent.setup();
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      setup({ "GET /v1/venues/v1/config": { body: CONFIG } });
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      const field = await find();
      await user.type(field, "book");
      const first = screen.getAllByRole("option")[0];
      expect(field).toHaveAttribute("aria-activedescendant", first.id);
      await user.keyboard("{ArrowDown}");
      const second = screen.getAllByRole("option")[1];
      expect(second).toHaveAttribute("aria-selected", "true");
      expect(field).toHaveAttribute("aria-activedescendant", second.id);
      await user.keyboard("{ArrowUp}{ArrowUp}");
      expect(screen.getAllByRole("option").at(-1)).toHaveAttribute("aria-selected", "true");
      await user.clear(field);
      await user.type(field, "closed{Enter}");
      expect(await screen.findByRole("tab", { name: "Restaurant", selected: true })).toBeInTheDocument();
      expect(field).toHaveValue("");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      const target = await screen.findByRole("group", { name: "Closed dates" });
      await waitFor(() => expect(scroll.mock.contexts).toContain(target));
      expect(target).toHaveFocus();
    });

    it("opens the closed row of Extras that holds what was chosen", async () => {
      const user = userEvent.setup();
      setup({ "GET /v1/venues/v1/config": { body: CONFIG } });
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.type(await find(), "resend");
      await user.click(screen.getByRole("option", { name: /Emails to guests/ }));
      expect(await screen.findByRole("tab", { name: "Extras", selected: true })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Emails to guests/ })).toHaveAttribute("aria-expanded", "true");
      expect(await screen.findByLabelText("API key from Resend")).toBeVisible();
      await waitFor(() => expect(document.getElementById("settings-email")).toHaveFocus());
    });

    it("says plainly when nothing matches and offers the settings people look for most", async () => {
      const user = userEvent.setup();
      setup();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      await user.type(await find(), "zzz");
      expect(screen.getAllByText("Nothing matches “zzz”. Try one of these:")[0]).toBeInTheDocument();
      expect(options()).toEqual(["Opening hoursin Tables & hours", "Closed datesin Restaurant", "Color themein Appearance"]);
    });

    it("clears with Escape, and with the button", async () => {
      const user = userEvent.setup();
      setup();
      renderWithApp(<SetupView venueId="v1" role="admin" />);
      const field = await find();
      await user.type(field, "tab");
      await user.keyboard("{Escape}");
      expect(field).toHaveValue("");
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      await user.type(field, "tab");
      await user.click(screen.getByRole("button", { name: "Clear the search" }));
      expect(field).toHaveValue("");
      expect(field).toHaveFocus();
    });

    // The index is written by hand, so a card that is renamed or moved would leave a result that leads nowhere.
    it.each(SETTINGS_INDEX.map((entry) => [entry.id, entry] as const))("has a place on the page for %s", async (_id, entry) => {
      open(entry.extra ?? entry.tab);
      setup({
        "GET /v1/venues/v1/config": { body: CONFIG },
        "GET /v1/venues/v1/online-booking": { body: ONLINE },
        "GET /v1/venues/v1/public-profile": { body: { publicProfileEnabled: false } },
        "GET /v1/venues/v1/keys": { body: { keys: [] } },
        "GET /v1/venues": { body: { venues: [{ id: "v1", name: "Casa Lola", timezone: "Europe/Madrid", role: "admin" }] } },
      });
      renderWithApp(
        <ThemeProvider>
          <SetupView venueId="v1" role="admin" />
        </ThemeProvider>,
      );
      await waitFor(() => expect(document.getElementById(entry.anchor)).not.toBeNull());
      const place = document.getElementById(entry.anchor) as HTMLElement;
      expect(place.closest("[hidden]")).toBeNull();
      expect(placeForSection(entry.extra ?? entry.tab)).toEqual(entry.extra ? { tab: entry.tab, extra: entry.extra } : { tab: entry.tab });
      localStorage.clear();
    });

    it("gives every setting its own place and its own name, in both languages", () => {
      expect(new Set(SETTINGS_INDEX.map((entry) => entry.anchor)).size).toBe(SETTINGS_INDEX.length);
      expect(new Set(SETTINGS_INDEX.map((entry) => entry.id)).size).toBe(SETTINGS_INDEX.length);
      for (const locale of ["en", "es"] as const) {
        const titles = SETTINGS_INDEX.map((entry) => translateIn(locale, entry.title));
        expect(new Set(titles).size).toBe(titles.length);
      }
      for (const id of COMMON_SETTINGS) expect(SETTINGS_INDEX.some((entry) => entry.id === id)).toBe(true);
    });

    it("matches whole typed words against the start of a word, whatever the accents or the language", () => {
      const titles = (query: string, locale: "en" | "es" = "en") => searchSettings(query, SETTINGS_INDEX, locale).map((entry) => entry.id);
      expect(titles("")).toEqual([]);
      expect(titles("   ")).toEqual([]);
      expect(titles("Fríday")).toEqual([]);
      expect(titles("ours")).toEqual([]);
      expect(titles("HORARIO")).toContain("hours");
      expect(titles("dias cerrados", "es")[0]).toBe("closed");
      expect(titles("tema", "es")[0]).toBe("theme");
      // The name shown comes before a match in the search words only.
      expect(titles("table")[0]).toBe("tables");
      expect(searchSettings("a", SETTINGS_INDEX, "en").length).toBeLessThanOrEqual(6);
    });

    it("does not offer someone who is not an admin what only an admin can open", async () => {
      const user = userEvent.setup();
      setup();
      renderWithApp(<SetupView venueId="v1" role="write" />);
      await user.type(await find(), "api");
      expect(screen.queryByRole("option", { name: /API keys/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Nothing matches/, { selector: "p:not([role])" })).toBeInTheDocument();
    });
  });

  it("lists tables and services as rows with their details", async () => {
    open("room");
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await screen.findByRole("button", { name: "More for Mesa 1" });
    const table = row("Mesa 1");
    expect(table.closest("section")).toHaveAccessibleName("Terraza");
    expect(table.closest("section")).toHaveTextContent("1 table · 4 seats");
    expect(within(table).getByText("4 seats")).toBeInTheDocument();
    const single = row("Mesa 2");
    expect(single.closest("section")).toHaveAccessibleName("No area");
    expect(within(single).getByText("1 seat")).toBeInTheDocument();
    const service = row("dinner");
    expect(within(service).getByText("20:00–23:00")).toBeInTheDocument();
  });

  it("removes a table or a service from its row", async () => {
    const user = userEvent.setup();
    open("room");
    const api = setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(api.calls("DELETE", "/v1/venues/v1/tables/t1")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    await waitFor(() => expect(api.calls("DELETE", "/v1/venues/v1/tables/t1")).toHaveLength(1));
    await user.click(screen.getByRole("button", { name: "Remove dinner" }));
    expect(api.calls("DELETE", "/v1/venues/v1/services/dinner")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Remove hours" }));
    await waitFor(() => expect(api.calls("DELETE", "/v1/venues/v1/services/dinner")).toHaveLength(1));
  });

  it("offers Undo after a table is removed: the same table goes back, with its place on the plan", async () => {
    const user = userEvent.setup();
    open("room");
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
      "DELETE /v1/venues/v1/tables/t1": { body: { tables: [TABLES.tables[1]] } },
      "POST /v1/venues/v1/tables": { body: TABLES },
      "PATCH /v1/venues/v1/tables/t1": { body: TABLES },
    });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(screen.getByText(/You can undo this right after/)).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Remove table" }));
    expect(await screen.findByText("Mesa 1 removed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Mesa 1 added back")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/tables")[0].body).toEqual({ id: "t1", name: "Mesa 1", seats: 4, zone: "Terraza", shape: "round" });
    expect(api.calls("PATCH", "/v1/venues/v1/tables/t1")[0].body).toEqual({ x: 0, y: 0, rotation: 0 });
  });

  it("offers Undo after a service is removed: the service goes back as it was", async () => {
    const user = userEvent.setup();
    open("room");
    const api = mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
      "DELETE /v1/venues/v1/services/dinner": { body: { services: [] } },
      "POST /v1/venues/v1/services": { body: SERVICES },
    });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "Remove dinner" }));
    await user.click(await screen.findByRole("button", { name: "Remove hours" }));
    expect(await screen.findByText("dinner hours removed")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    expect(await screen.findByText("dinner hours added back")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/services")[0].body).toEqual(SERVICES.services[0]);
  });

  it("keeps the table when the confirmation is declined", async () => {
    const user = userEvent.setup();
    open("room");
    const api = setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Remove" }));
    expect(await screen.findByRole("heading", { name: "Remove Mesa 1?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep table" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.calls("DELETE", "/v1/venues/v1/tables/t1")).toHaveLength(0);
  });

  it("keeps the service when the confirmation is declined", async () => {
    const user = userEvent.setup();
    open("room");
    const api = setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "Remove dinner" }));
    expect(await screen.findByRole("heading", { name: "Remove the dinner hours?" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep hours" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.calls("DELETE", "/v1/venues/v1/services/dinner")).toHaveLength(0);
  });

  it("opens the edit dialog from a table row", async () => {
    const user = userEvent.setup();
    open("room");
    setup();
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    await user.click(await screen.findByRole("button", { name: "More for Mesa 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Edit" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("leaves the extra tables of a floor layout out of the normal plan", async () => {
    setup({ "GET /v1/venues/v1/tables": { body: { tables: [...TABLES.tables, { id: "x1", name: "Extra 1", seats: 4, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0, layoutOnly: true }] } } });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    expect((await screen.findAllByText("Mesa 1")).length).toBeGreaterThan(0);
    expect(screen.queryByText("Extra 1")).not.toBeInTheDocument();
  });
});
