import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, beforeEach } from "vitest";
import { resetDeferred, setUndoWindow } from "@/lib/deferred";
import { useUiStore } from "@/stores/ui-store";

afterEach(cleanup);

// A change that waits for Undo (a cancel, a removal from the waitlist) is sent after a few seconds in the app.
// Tests do not wait that long: the window is a few milliseconds, so `waitFor` sees the request. A test of the
// window itself sets its own and sends with `flushDeferred`. Nothing that waits leaks into the next test.
setUndoWindow(20);
afterEach(resetDeferred);

// The tests read English, whatever the language of the machine they run on. A test of Spanish sets its own.
beforeEach(() => useUiStore.setState({ locale: "en" }));
