import { act, render, screen, waitFor, within } from "@testing-library/react";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { toast as library } from "sonner";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { ThemeProvider } from "@/lib/theme-provider";
import { ERROR_NOTICE_MS, NOTICE_MS, toast } from "@/lib/toast";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./dialog";
import { Toaster } from "./sonner";

function App({ dialog = false }: { dialog?: boolean }) {
  return (
    <ThemeProvider>
      <Dialog open={dialog}>
        <DialogContent>
          <DialogTitle>Add table</DialogTitle>
          <DialogDescription>To the floor plan</DialogDescription>
        </DialogContent>
      </Dialog>
      <Toaster />
    </ThemeProvider>
  );
}

const toaster = () => document.querySelector("[data-sonner-toaster]") as HTMLElement;
const noticeOf = (text: string) => screen.getByText(text).closest("[data-sonner-toast]") as HTMLElement;

describe("the notices", () => {
  afterEach(() => {
    act(() => {
      library.dismiss();
    });
    vi.restoreAllMocks();
  });

  it("show in one place, top centre, whether or not a dialog is open", async () => {
    const { rerender } = render(<App />);
    act(() => void toast.success("Seated Riley at table 23"));
    await screen.findByText("Seated Riley at table 23");
    expect(toaster()).toHaveAttribute("data-y-position", "top");
    expect(toaster()).toHaveAttribute("data-x-position", "center");

    rerender(<App dialog />);
    await screen.findByRole("dialog");
    act(() => void toast.error("Could not seat."));
    await screen.findByText("Could not seat.");
    for (const list of document.querySelectorAll("[data-sonner-toaster]")) {
      expect(list).toHaveAttribute("data-y-position", "top");
      expect(list).toHaveAttribute("data-x-position", "center");
    }
    expect(document.querySelectorAll("[data-sonner-toaster]")).toHaveLength(1);
  });

  it("tell an error from a success by more than colour: its own kind, a close button, and it interrupts a screen reader", async () => {
    render(<App />);
    act(() => {
      toast.success("Seated Riley at table 23", { action: { label: "Undo", onClick: () => {} } });
      toast.error("That table was just taken. Pick another table.");
    });
    const done = await waitFor(() => noticeOf("Seated Riley at table 23"));
    const failed = noticeOf("That table was just taken. Pick another table.");

    expect(failed).toHaveAttribute("data-type", "error");
    expect(within(failed).getByRole("alert")).toHaveTextContent("That table was just taken. Pick another table.");
    expect(within(failed).getByRole("button", { name: "Dismiss this notice" })).toBeInTheDocument();

    expect(done).toHaveAttribute("data-type", "success");
    expect(within(done).queryByRole("alert")).not.toBeInTheDocument();
    expect(within(done).getByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(within(done).queryByRole("button", { name: "Dismiss this notice" })).not.toBeInTheDocument();
  });

  it("keep an error up longer than a success, and both long enough to read", () => {
    const error = vi.spyOn(library, "error");
    toast.error("Could not seat.");
    expect(error.mock.calls[0][1]).toMatchObject({ duration: ERROR_NOTICE_MS, closeButton: true });
    expect(ERROR_NOTICE_MS).toBeGreaterThanOrEqual(8000);
    expect(NOTICE_MS).toBeGreaterThanOrEqual(6000);
    expect(ERROR_NOTICE_MS).toBeGreaterThan(NOTICE_MS);
    // A caller can still ask for its own time: a change that waits for Undo leaves with its window.
    toast.error("Could not seat.", { duration: 1234 });
    expect(error.mock.calls[1][1]).toMatchObject({ duration: 1234 });
  });

  it("name their region and their close button in the language in use", async () => {
    useUiStore.setState({ locale: "es" });
    render(<App />);
    act(() => void toast.error("No se pudo sentar."));
    await screen.findByText("No se pudo sentar.");
    expect(screen.getByRole("button", { name: "Cerrar este aviso" })).toBeInTheDocument();
    expect(document.querySelector("section[aria-live]")?.getAttribute("aria-label")).toMatch(/^Avisos/);
  });
});

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}

describe("every screen", () => {
  it("takes its notices from lib/toast, so each kind behaves one way everywhere", () => {
    const src = resolve(__dirname, "../..");
    const allowed = ["lib/toast.ts", "components/ui/sonner.tsx", "test/mock-api.tsx"];
    const direct = sources(src)
      .map((path) => relative(src, path))
      .filter((path) => !allowed.includes(path))
      .filter((path) => /from "sonner"/.test(readFileSync(join(src, path), "utf8")));
    expect(direct, 'import { toast } from "@/lib/toast" instead of "sonner"').toEqual([]);
  });
});
