import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./dialog";
import { DISMISS_FRACTION, FLICK_MIN_DISTANCE, FLICK_VELOCITY, dragOutcome, releaseStrength, releaseVelocity, touchIntent } from "./drag-gesture";
import { Sheet, SheetBody, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "./sheet";

describe("dragOutcome", () => {
  const height = 600;

  it("keeps the sheet when it is let go short of a quarter of its height", () => {
    expect(dragOutcome({ distance: height * DISMISS_FRACTION - 1, height, velocity: 0 })).toBe("stay");
  });

  it("closes the sheet when it is let go a quarter of its height down, however slowly", () => {
    expect(dragOutcome({ distance: height * DISMISS_FRACTION, height, velocity: 0 })).toBe("dismiss");
    expect(dragOutcome({ distance: height * 0.8, height, velocity: 0.01 })).toBe("dismiss");
  });

  it("closes on a short pull when it is a flick", () => {
    expect(dragOutcome({ distance: 40, height, velocity: FLICK_VELOCITY })).toBe("dismiss");
    expect(dragOutcome({ distance: 40, height, velocity: FLICK_VELOCITY - 0.01 })).toBe("stay");
  });

  it("does not take a twitch for a flick", () => {
    expect(dragOutcome({ distance: FLICK_MIN_DISTANCE - 1, height, velocity: 3 })).toBe("stay");
  });

  it("keeps the sheet when the finger was on its way back up, however far it had been pulled", () => {
    expect(dragOutcome({ distance: height * 0.6, height, velocity: -0.4 })).toBe("stay");
  });

  it("keeps a sheet that was not pulled down, or has no height to compare with", () => {
    expect(dragOutcome({ distance: 0, height, velocity: 2 })).toBe("stay");
    expect(dragOutcome({ distance: -30, height, velocity: 2 })).toBe("stay");
    expect(dragOutcome({ distance: 50, height: 0, velocity: 0 })).toBe("stay");
  });
});

describe("releaseVelocity", () => {
  it("is the speed over the last moments of the pull, not over all of it", () => {
    // A slow start, then 60 px in the last 60 ms.
    const samples = [
      { t: 0, y: 100 },
      { t: 400, y: 110 },
      { t: 440, y: 130 },
      { t: 500, y: 190 },
    ];
    expect(releaseVelocity(samples, 505)).toBeCloseTo(80 / 100, 5);
  });

  it("is negative when the finger was going back up", () => {
    expect(releaseVelocity([{ t: 0, y: 300 }, { t: 50, y: 260 }], 55)).toBeLessThan(0);
  });

  it("is nothing for a finger that had stopped before it let go", () => {
    expect(releaseVelocity([{ t: 0, y: 100 }, { t: 30, y: 200 }], 400)).toBe(0);
  });

  it("is nothing without two places to compare", () => {
    expect(releaseVelocity([], 10)).toBe(0);
    expect(releaseVelocity([{ t: 0, y: 100 }], 10)).toBe(0);
  });
});

describe("releaseStrength", () => {
  const height = 600;

  it("keeps the usual pace after a slow release", () => {
    expect(releaseStrength({ distance: 200, height, velocity: 0.1 })).toBe(1);
  });

  it("is shorter the harder the flick, and never below a fifth of the usual time", () => {
    const firm = releaseStrength({ distance: 100, height, velocity: 2 });
    const hard = releaseStrength({ distance: 100, height, velocity: 4 });
    expect(firm).toBeLessThan(1);
    expect(hard).toBeLessThan(firm);
    expect(releaseStrength({ distance: 590, height, velocity: 50 })).toBeGreaterThanOrEqual(80 / 360);
  });

  it("keeps the usual pace when nothing is left to travel", () => {
    expect(releaseStrength({ distance: height, height, velocity: 3 })).toBe(1);
  });
});

describe("touchIntent", () => {
  it("decides on the first real move when nothing scrolls sideways", () => {
    expect(touchIntent(1, 1, false)).toBe("undecided");
    expect(touchIntent(1, 3, false)).toBe("pull");
    expect(touchIntent(0, -3, false)).toBe("scroll");
    expect(touchIntent(4, 3, false)).toBe("scroll");
  });

  it("over a sideways scroller, waits until one direction has clearly won", () => {
    expect(touchIntent(4, 5, true)).toBe("undecided");
    expect(touchIntent(9, 6, true)).toBe("scroll");
    expect(touchIntent(7, 6, true)).toBe("pull");
    expect(touchIntent(2, -8, true)).toBe("scroll");
  });
});

/** A phone, or not: the gesture asks the same media query as Tailwind's `max-sm`. */
function screenIs(phone: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("width") ? phone : false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** Pull `from` down by `by` pixels, taking `ms` over it, and let go. jsdom has no layout, so the sheet is given a height. */
function pull(from: Element, by: number, ms: number, { letGo = true }: { letGo?: boolean } = {}) {
  const sheet = from.closest('[role="dialog"]') as HTMLElement;
  sheet.getBoundingClientRect = () => ({ height: 600, top: 200, bottom: 800, left: 0, right: 390, width: 390, x: 0, y: 200, toJSON: () => ({}) });
  let now = 1000;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const pointer = { pointerId: 1, isPrimary: true, button: 0, buttons: 1, clientX: 195 };
  fireEvent.pointerDown(from, { ...pointer, clientY: 210 });
  const steps = 10;
  for (let step = 1; step <= steps; step++) {
    now = 1000 + (ms * step) / steps;
    fireEvent.pointerMove(from, { ...pointer, clientY: 210 + (by * step) / steps });
  }
  if (letGo) fireEvent.pointerUp(from, { ...pointer, buttons: 0, clientY: 210 + by });
  clock.mockRestore();
  return sheet;
}

const handleOf = (sheet: HTMLElement) => sheet.querySelector("[data-drag-zone][aria-hidden]") as HTMLElement;

function TheSheet({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  return (
    <Sheet open onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Table 4</SheetTitle>
          <SheetDescription>Two guests</SheetDescription>
          <button type="button">Rename</button>
        </SheetHeader>
        <SheetBody>Body</SheetBody>
      </SheetContent>
    </Sheet>
  );
}

function TheDialog() {
  const [open, setOpen] = useState(true);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add table</DialogTitle>
          <DialogDescription>To the floor plan</DialogDescription>
        </DialogHeader>
      </DialogContent>
    </Dialog>
  );
}

describe("pulling a sheet down on a phone", () => {
  beforeEach(() => screenIs(true));
  afterEach(() => vi.unstubAllGlobals());

  it("closes it, the way its X does, when the handle is let go past a quarter of the sheet", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    pull(handleOf(screen.getByRole("dialog")), 200, 2000);
    expect(onOpenChange).toHaveBeenCalledTimes(1);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("follows the finger, then goes back when it is let go too soon", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    const sheet = pull(handleOf(screen.getByRole("dialog")), 80, 2000, { letGo: false });
    // The first 8 pixels are the slop: the sheet follows from there, so it does not jump.
    expect(sheet.style.getPropertyValue("--sheet-swipe-y")).toBe("72px");
    expect(sheet).toHaveAttribute("data-swipe", "drag");
    fireEvent.pointerUp(handleOf(sheet), { pointerId: 1, isPrimary: true, button: 0, clientY: 290 });
    // jsdom has no stylesheet, so the way back takes no time: the sheet is at rest at once.
    expect(sheet).not.toHaveAttribute("data-swipe");
    expect(sheet.style.getPropertyValue("--sheet-swipe-y")).toBe("");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("closes on a quick flick of the header, however short", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    pull(screen.getByText("Table 4"), 50, 60);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("leaves a press on a button in the header alone", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    const sheet = pull(screen.getByRole("button", { name: "Rename" }), 300, 2000);
    expect(sheet).not.toHaveAttribute("data-swipe");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("does not start in the body with a mouse", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    pull(screen.getByText("Body"), 300, 2000);
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("goes back up when the screen refuses to close", async () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent aria-describedby={undefined}>
          <SheetHeader>
            <SheetTitle>Unsaved</SheetTitle>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );
    const sheet = pull(handleOf(screen.getByRole("dialog")), 300, 2000);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(sheet).toHaveAttribute("data-state", "open");
    expect(sheet).not.toHaveAttribute("data-swipe");
  });

  it("hides the handle from a screen reader and keeps the X as the named way out", () => {
    render(<TheSheet onOpenChange={() => {}} />);
    expect(handleOf(screen.getByRole("dialog"))).toHaveAttribute("aria-hidden", "true");
    expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);
  });

  it("works the same on a dialog, which is a bottom sheet on a phone", () => {
    render(<TheDialog />);
    pull(handleOf(screen.getByRole("dialog")), 200, 2000);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("from a tablet up", () => {
  beforeEach(() => screenIs(false));
  afterEach(() => vi.unstubAllGlobals());

  it("nothing is pulled: a sheet is a side panel there", () => {
    const onOpenChange = vi.fn();
    render(<TheSheet onOpenChange={onOpenChange} />);
    const sheet = pull(handleOf(screen.getByRole("dialog")), 300, 2000);
    expect(sheet).not.toHaveAttribute("data-swipe");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe("a dialog that has no X", () => {
  beforeEach(() => screenIs(true));
  afterEach(() => vi.unstubAllGlobals());

  it("has no handle and is not pulled: it closes only the way it says", () => {
    const onOpenChange = vi.fn();
    render(
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Edit seating plan</DialogTitle>
            <DialogDescription>Discard or apply</DialogDescription>
          </DialogHeader>
        </DialogContent>
      </Dialog>,
    );
    const dialog = screen.getByRole("dialog");
    expect(handleOf(dialog)).toBeNull();
    pull(screen.getByText("Edit seating plan"), 300, 2000);
    expect(dialog).not.toHaveAttribute("data-swipe");
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
