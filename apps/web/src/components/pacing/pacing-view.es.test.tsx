import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { PacingView } from "./pacing-view";

describe("PacingView in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es" }));
  afterEach(() => vi.unstubAllGlobals());

  it("shows the title, the peak, the legend and the selected slot in Spanish", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ pacing: [{ service: "dinner", slots: [{ time: "20:00", capacity: 10, covers: 4 }] }] }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <PacingView venueId="v1" date="2026-11-21" time="20:00" onSelectTime={() => {}} />
      </QueryClientProvider>,
    );

    expect(await screen.findByText("máximo a las 20:00, 4 de 10 asientos")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Ocupación por hora" })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: /Ocupación a lo largo del día/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ver horas posteriores" })).toBeInTheDocument();
    expect(screen.getByTestId("floor-slot-20:00")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("menos del 50% de los asientos")).toBeInTheDocument();
    expect(screen.getByTitle("20:00, 4 de 10 asientos reservados")).toBeInTheDocument();

    expect(screen.queryByRole("heading", { name: "Pacing" })).not.toBeInTheDocument();
    expect(screen.queryByText("Quiet")).not.toBeInTheDocument();
  });
});
