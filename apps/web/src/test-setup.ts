import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { MotionGlobalConfig } from "motion/react";
import { afterAll, afterEach, beforeEach } from "vitest";
import { resetDeferred, setUndoWindow } from "@/lib/deferred";
import { useUiStore } from "@/stores/ui-store";

afterEach(cleanup);

// jsdom paints nothing, so Motion has nothing to animate: every animation ends at once, an exit included, and a test
// sees the end state without waiting for frames that never come.
MotionGlobalConfig.skipAnimations = true;

// jsdom has no ResizeObserver, and Radix measures some of its parts with one. Nothing has a size here, so it never fires.
class NoResizeObserver implements ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= NoResizeObserver;

// A change that waits for Undo (a cancel, a removal from the waitlist) is sent after a few seconds in the app.
// Tests do not wait that long: the window is a few milliseconds, so `waitFor` sees the request. A test of the
// window itself sets its own and sends with `flushDeferred`. Nothing that waits leaks into the next test.
setUndoWindow(20);
afterEach(resetDeferred);

// The tests read English, whatever the language of the machine they run on. A test of Spanish sets its own.
beforeEach(() => useUiStore.setState({ locale: "en" }));

// A short timer that is still waiting when a test file ends is cancelled. The toasts remove themselves 200 ms
// after they are dismissed; when that fired after the file's page was torn down, React found no `window` and the
// whole run failed with an error that belonged to no test.
const waiting = new Set<ReturnType<typeof setTimeout>>();
const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;
globalThis.setTimeout = Object.assign(
  (handler: (...args: unknown[]) => void, delay?: number, ...args: unknown[]) => {
    const id = realSetTimeout(() => {
      waiting.delete(id);
      handler(...args);
    }, delay);
    if ((delay ?? 0) <= 1000) waiting.add(id);
    return id;
  },
  realSetTimeout,
) as typeof setTimeout;
afterAll(() => {
  for (const id of waiting) realClearTimeout(id);
  waiting.clear();
});
