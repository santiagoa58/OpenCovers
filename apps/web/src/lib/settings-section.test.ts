import { describe, expect, it } from "vitest";
import { SETTINGS_EXTRAS, SETTINGS_TABS, placeForSection, sectionForTarget } from "./settings-section";

describe("where a Settings link leads", () => {
  it("knows every tab by its own name", () => {
    for (const tab of SETTINGS_TABS) expect(placeForSection(tab)).toEqual({ tab });
  });

  it("opens the row of Extras for each thing that lives there", () => {
    for (const extra of SETTINGS_EXTRAS) expect(placeForSection(extra)).toEqual({ tab: "extras", extra });
  });

  it("keeps the names of the tabs the screen used to have", () => {
    expect(placeForSection("venue")).toEqual({ tab: "venue" });
    expect(placeForSection("room")).toEqual({ tab: "room" });
    expect(placeForSection("online")).toEqual({ tab: "extras", extra: "online" });
    expect(placeForSection("developers")).toEqual({ tab: "extras", extra: "developers" });
  });

  it("does not know a name nobody gave", () => {
    expect(placeForSection("nonsense")).toBeUndefined();
    expect(placeForSection(null)).toBeUndefined();
    expect(sectionForTarget("nonsense")).toBeUndefined();
  });

  it("writes the tab in the address for a card, and the row for something inside Extras", () => {
    expect(sectionForTarget("services")).toBe("room");
    expect(sectionForTarget("tables")).toBe("room");
    expect(sectionForTarget("floor")).toBe("room");
    expect(sectionForTarget("appearance")).toBe("appearance");
    expect(sectionForTarget("online")).toBe("online");
    expect(sectionForTarget("developers")).toBe("developers");
  });
});
