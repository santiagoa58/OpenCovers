import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type DragEnv, attachPull } from "./drag-pull";

/**
 * The pull from the finger coming down to letting go, on a plain sheet with no layout engine: the clock, the screen
 * width and the sheet's height are handed in, and every touch and pointer event is made by hand.
 */

const HEIGHT = 600;

function makeSheet() {
  const overlay = document.createElement("div");
  const sheet = document.createElement("div");
  sheet.setAttribute("data-state", "open");
  // In a browser the sheet's classes give the way back its duration; jsdom has no stylesheet.
  sheet.style.transitionDuration = "0.3s";
  sheet.innerHTML = `
    <div data-drag-zone="" data-testid="handle"></div>
    <div data-drag-zone="" data-testid="header"><h2>Table 4</h2><button type="button">Rename</button><span data-no-drag-dismiss="">Own</span></div>
    <div data-testid="body" style="overflow-y: auto">
      <p>Two guests</p>
      <input aria-label="Name" value="Ana Ruiz" />
      <div data-testid="chips" style="overflow-x: auto"><span>Window</span></div>
    </div>`;
  document.body.append(overlay, sheet);
  return { overlay, sheet, part: (id: string) => sheet.querySelector(`[data-testid=${id}]`) as HTMLElement };
}

function setup({ phone = true, refuses = false } = {}) {
  const { overlay, sheet, part } = makeSheet();
  let now = 1000;
  let isPhone = phone;
  let screenChanged: (() => void) | null = null;
  const env: DragEnv = {
    now: () => now,
    isPhone: () => isPhone,
    height: () => HEIGHT,
    watchScreen(change) {
      screenChanged = change;
      return () => {
        screenChanged = null;
      };
    },
  };
  const dismiss = vi.fn(() => {
    if (!refuses) sheet.setAttribute("data-state", "closed");
  });
  const detach = attachPull({ content: sheet, overlay: () => overlay, dismiss }, env);
  return {
    overlay,
    sheet,
    part,
    dismiss,
    detach,
    wait: (ms: number) => {
      now += ms;
    },
    turnTo: (phoneNow: boolean) => {
      isPhone = phoneNow;
      screenChanged?.();
    },
    watching: () => screenChanged !== null,
  };
}

type Setup = ReturnType<typeof setup>;

const offset = (el: HTMLElement) => el.style.getPropertyValue("--sheet-swipe-y");
const veil = (el: HTMLElement) => el.style.getPropertyValue("--sheet-swipe-progress");
const touches = (identifier: number, clientY: number, clientX = 100) => [{ identifier, clientX, clientY }];

/** A finger on `el` at `fromY`, moved through `ys` one step every `msPerStep`. Returns whether each move was kept from the browser. */
function touchPull(s: Setup, el: HTMLElement, fromY: number, ys: number[], { msPerStep = 16, letGo = true, x = 100 } = {}) {
  fireEvent.touchStart(el, { touches: touches(1, fromY, x) });
  const kept = ys.map((y) => {
    s.wait(msPerStep);
    return !fireEvent.touchMove(el, { touches: touches(1, y, x) });
  });
  if (letGo) fireEvent.touchEnd(el, { touches: [], changedTouches: touches(1, ys.at(-1) ?? fromY, x) });
  return kept;
}

const pointer = { pointerId: 7, isPrimary: true, button: 0, clientX: 100 };

/** A mouse or a finger (as pointer events) on `el` at `fromY`, moved through `ys`. */
function pointerPull(s: Setup, el: HTMLElement, fromY: number, ys: number[], { msPerStep = 16, letGo = true } = {}) {
  fireEvent.pointerDown(el, { ...pointer, clientY: fromY, buttons: 1 });
  for (const y of ys) {
    s.wait(msPerStep);
    fireEvent.pointerMove(el, { ...pointer, clientY: y, buttons: 1 });
  }
  if (letGo) fireEvent.pointerUp(el, { ...pointer, clientY: ys.at(-1) ?? fromY, buttons: 0 });
}

/** `count` steps of `step` pixels from `from`. */
const steps = (from: number, count: number, step: number) => Array.from({ length: count }, (_, i) => from + step * (i + 1));

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

afterEach(() => {
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe("a pull from the handle or the header", () => {
  it("does nothing on a tap: no movement, nothing written", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, []);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("ignores a finger that moves less than the slop", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, [103, 105], { letGo: false });
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });

  it("follows the finger from where the slop ended, so the sheet does not jump", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, [110, 150], { letGo: false });
    expect(offset(s.sheet)).toBe("40px");
    expect(s.sheet).toHaveAttribute("data-swipe", "drag");
    expect(s.overlay).toHaveAttribute("data-swipe", "drag");
    expect(Number(veil(s.overlay))).toBeCloseTo(40 / HEIGHT, 5);
  });

  it("never moves the sheet above its place", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 300, [310, 200], { letGo: false });
    expect(offset(s.sheet)).toBe("0px");
  });

  it("closes the sheet once let go past a quarter of its height, at the usual pace when slow", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 20, 10), { msPerStep: 100 });
    expect(s.dismiss).toHaveBeenCalledTimes(1);
    expect(s.sheet).toHaveAttribute("data-swipe", "dismiss");
    expect(Number(s.sheet.style.getPropertyValue("--sheet-swipe-strength"))).toBe(1);
  });

  it("closes on a flick of the header however short, and the closing animation keeps the flick's speed", () => {
    const s = setup();
    pointerPull(s, s.part("header"), 100, steps(100, 5, 30), { msPerStep: 10 });
    expect(s.dismiss).toHaveBeenCalledTimes(1);
    expect(Number(s.overlay.style.getPropertyValue("--sheet-swipe-strength"))).toBeLessThan(1);
  });

  it("goes back up when let go short, then leaves nothing behind once it is back", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 8, 10), { msPerStep: 100 });
    expect(s.dismiss).not.toHaveBeenCalled();
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
    expect(offset(s.sheet)).toBe("0px");
    fireEvent.transitionEnd(s.sheet, { propertyName: "translate" });
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(s.overlay).not.toHaveAttribute("data-swipe");
    expect(offset(s.sheet)).toBe("");
  });

  it("tidies up after going back even when no end of the transition is heard", () => {
    vi.useFakeTimers();
    const s = setup();
    pointerPull(s, s.part("handle"), 100, [110, 150], { msPerStep: 200 });
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
    vi.advanceTimersByTime(1000);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });

  it("with less motion, is back in place at once: its classes give the way back no time", () => {
    const s = setup();
    // What `motion-reduce:data-[swipe=settle]:[--tw-duration:0s]` comes to in a browser.
    s.sheet.style.transitionDuration = "0s";
    pointerPull(s, s.part("handle"), 100, [110, 150], { msPerStep: 200 });
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(offset(s.sheet)).toBe("");
  });

  it("stays when the finger was going back up as it let go, however far it had been", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, [...steps(100, 14, 30), 490, 460, 430, 400], { msPerStep: 16 });
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("leaves a press on a button, or on what a screen marked as its own, alone", () => {
    const s = setup();
    pointerPull(s, s.sheet.querySelector("button") as HTMLElement, 100, steps(100, 20, 15));
    pointerPull(s, s.sheet.querySelector("[data-no-drag-dismiss]") as HTMLElement, 100, steps(100, 20, 15));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("does not start in the body with a mouse", () => {
    const s = setup();
    pointerPull(s, s.part("body"), 100, steps(100, 20, 15));
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("goes back up when the pointer is cancelled (the browser took it)", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { letGo: false });
    fireEvent.pointerCancel(s.part("handle"), { ...pointer, clientY: 400 });
    expect(s.dismiss).not.toHaveBeenCalled();
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
  });

  it("takes a move with no button held as the release whose pointerup never came", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { letGo: false, msPerStep: 50 });
    fireEvent.pointerMove(s.part("handle"), { ...pointer, clientY: 400, buttons: 0 });
    expect(s.dismiss).toHaveBeenCalledTimes(1);
  });

  it("ends without closing when another button takes over", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { letGo: false, msPerStep: 50 });
    fireEvent.pointerMove(s.part("handle"), { ...pointer, clientY: 400, buttons: 2 });
    expect(s.dismiss).not.toHaveBeenCalled();
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
  });

  it("drops a text selection in the sheet when a mouse pull starts", () => {
    const s = setup();
    const range = document.createRange();
    range.selectNodeContents(s.sheet.querySelector("h2") as HTMLElement);
    document.getSelection()?.addRange(range);
    pointerPull(s, s.part("handle"), 100, [110, 150], { letGo: false });
    expect(document.getSelection()?.isCollapsed).toBe(true);
  });

  it("goes back up when the screen refuses to close", async () => {
    const s = setup({ refuses: true });
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { msPerStep: 50 });
    expect(s.dismiss).toHaveBeenCalledTimes(1);
    expect(s.sheet).toHaveAttribute("data-swipe", "dismiss");
    await nextFrame();
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
    expect(offset(s.sheet)).toBe("0px");
  });

  it("stays where the finger left it while it closes", async () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { msPerStep: 50 });
    await nextFrame();
    expect(s.sheet).toHaveAttribute("data-swipe", "dismiss");
    expect(offset(s.sheet)).toBe("290px");
  });
});

describe("a pull from the body, by touch", () => {
  it("starts on content already at its top, and keeps the moves from the browser", () => {
    const s = setup();
    const kept = touchPull(s, s.part("body"), 100, steps(100, 30, 10), { msPerStep: 50 });
    expect(kept.every(Boolean)).toBe(true);
    expect(s.dismiss).toHaveBeenCalledTimes(1);
  });

  it("leaves scrolled content to scroll", () => {
    const s = setup();
    Object.defineProperty(s.part("body"), "scrollTop", { value: 80, configurable: true });
    const kept = touchPull(s, s.sheet.querySelector("p") as HTMLElement, 100, steps(100, 30, 10));
    expect(kept.some(Boolean)).toBe(false);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });

  it("does not take the end of a scroll for a pull, but a fresh touch a moment later is one", () => {
    const s = setup();
    fireEvent.scroll(s.part("body"));
    touchPull(s, s.part("body"), 100, steps(100, 5, 10));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    s.wait(400);
    touchPull(s, s.part("body"), 100, steps(100, 5, 10), { letGo: false });
    expect(s.sheet).toHaveAttribute("data-swipe", "drag");
  });

  it("gives a touch that goes up first to the content, and does not take it back when it turns down", () => {
    const s = setup();
    const kept = touchPull(s, s.part("body"), 300, [290, 280, 320, 400, 500]);
    expect(kept.some(Boolean)).toBe(false);
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("does not start on a field", () => {
    const s = setup();
    touchPull(s, s.sheet.querySelector("input") as HTMLElement, 100, steps(100, 30, 10));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });

  it("does not start while text in the sheet is selected: the finger is moving a selection handle", () => {
    const s = setup();
    const range = document.createRange();
    range.selectNodeContents(s.sheet.querySelector("p") as HTMLElement);
    document.getSelection()?.addRange(range);
    touchPull(s, s.part("body"), 100, steps(100, 30, 10));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    document.getSelection()?.removeAllRanges();
  });

  it("does not take a move the browser already committed to its own scroll", () => {
    const s = setup();
    fireEvent.touchStart(s.part("body"), { touches: touches(1, 100) });
    const move = new TouchEvent("touchmove", { bubbles: true, cancelable: false });
    Object.defineProperty(move, "touches", { value: touches(1, 120) });
    s.part("body").dispatchEvent(move);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });

  describe("over something that scrolls sideways", () => {
    const chips = (s: Setup) => {
      const row = s.part("chips");
      Object.defineProperty(row, "scrollWidth", { value: 800, configurable: true });
      Object.defineProperty(row, "clientWidth", { value: 300, configurable: true });
      return row.firstElementChild as HTMLElement;
    };

    it("waits, without keeping the moves, until a direction has clearly won", () => {
      const s = setup();
      fireEvent.touchStart(chips(s), { touches: touches(1, 100) });
      expect(fireEvent.touchMove(chips(s), { touches: touches(1, 103, 103) })).toBe(true);
      expect(s.sheet).not.toHaveAttribute("data-swipe");
    });

    it("leaves a sideways move to the row", () => {
      const s = setup();
      fireEvent.touchStart(chips(s), { touches: touches(1, 100, 100) });
      fireEvent.touchMove(chips(s), { touches: touches(1, 104, 120) });
      fireEvent.touchMove(chips(s), { touches: touches(1, 160, 130) });
      expect(s.sheet).not.toHaveAttribute("data-swipe");
    });

    it("takes a move that is clearly down as a pull", () => {
      const s = setup();
      fireEvent.touchStart(chips(s), { touches: touches(1, 100, 100) });
      fireEvent.touchMove(chips(s), { touches: touches(1, 110, 102) });
      fireEvent.touchMove(chips(s), { touches: touches(1, 150, 102) });
      expect(offset(s.sheet)).toBe("40px");
    });
  });

  it("goes back up when a second finger comes down (a pinch), and never closes", () => {
    const s = setup();
    touchPull(s, s.part("body"), 100, steps(100, 20, 10), { letGo: false });
    fireEvent.touchMove(s.part("body"), { touches: [...touches(1, 320), ...touches(2, 400)] });
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
    fireEvent.touchEnd(s.part("body"), { touches: [], changedTouches: touches(1, 320) });
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("goes back up when the touch is cancelled", () => {
    const s = setup();
    touchPull(s, s.part("body"), 100, steps(100, 30, 10), { letGo: false });
    fireEvent.touchCancel(s.part("body"), { touches: [], changedTouches: touches(1, 400) });
    expect(s.dismiss).not.toHaveBeenCalled();
    expect(s.sheet).toHaveAttribute("data-swipe", "settle");
  });

  it("does not start with a second finger already down", () => {
    const s = setup();
    fireEvent.touchStart(s.part("body"), { touches: [...touches(1, 100), ...touches(2, 200)] });
    fireEvent.touchMove(s.part("body"), { touches: [...touches(1, 200), ...touches(2, 300)] });
    expect(s.sheet).not.toHaveAttribute("data-swipe");
  });
});

describe("the screen", () => {
  it("from `sm` up, nothing is pulled by pointer or touch", () => {
    const s = setup({ phone: false });
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10));
    touchPull(s, s.part("body"), 100, steps(100, 30, 10));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("turned or widened mid-pull: the pull ends and nothing of it is left", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10), { letGo: false });
    s.turnTo(false);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(offset(s.sheet)).toBe("");
    fireEvent.pointerUp(s.part("handle"), { ...pointer, clientY: 400 });
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("when the sheet goes away mid-pull, stops listening and leaves nothing behind", () => {
    const s = setup();
    pointerPull(s, s.part("handle"), 100, steps(100, 10, 10), { letGo: false });
    s.detach();
    expect(s.watching()).toBe(false);
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    pointerPull(s, s.part("handle"), 100, steps(100, 30, 10));
    expect(s.sheet).not.toHaveAttribute("data-swipe");
    expect(s.dismiss).not.toHaveBeenCalled();
  });

  it("a sheet on top of another: pulling the top one leaves the one below alone", () => {
    const below = setup();
    const top = setup();
    pointerPull(top, top.part("handle"), 100, steps(100, 30, 10), { msPerStep: 50 });
    expect(top.dismiss).toHaveBeenCalledTimes(1);
    expect(below.sheet).not.toHaveAttribute("data-swipe");
    expect(below.dismiss).not.toHaveBeenCalled();
  });
});
