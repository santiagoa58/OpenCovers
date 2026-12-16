import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NavigationProvider } from "@/components/layout/navigation";
import { useUiStore } from "@/stores/ui-store";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AvailabilityView } from "./availability-view";

describe("AvailabilityView in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es" }));
  afterEach(resetApiMocks);

  it("shows the title, the plural subtitle, the slot count and the date in Spanish", async () => {
    mockApi({
      "GET /v1/venues/v1/availability": {
        body: {
          availability: {
            dinner: [
              { time: "20:00", available: true, type: "standard" },
              { time: "20:15", available: false, type: "standard" },
            ],
          },
        },
      },
      "GET /v1/venues/v1/tables": { body: { tables: [] } },
    });
    renderWithApp(<AvailabilityView venueId="v1" />);

    expect(await screen.findByRole("heading", { name: "dinner" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Horas libres" })).toBeInTheDocument();
    expect(screen.getByText("Todas las horas de este día con sitio para un grupo de 2. Toca una para reservarla.")).toBeInTheDocument();
    // The day reads as people say it, in Spanish, and the count is of times, not of tables.
    expect(screen.getByText(/^Hoy · /)).toBeInTheDocument();
    expect(screen.getByText("1 de 2 horas libres")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Tamaño del grupo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "20:15, no disponible" })).toBeInTheDocument();
    expect(screen.getByText("No disponible, toca para ver por qué")).toBeInTheDocument();

    expect(screen.queryByRole("heading", { name: "Free times" })).not.toBeInTheDocument();
    expect(screen.queryByText("Not free, tap to see why")).not.toBeInTheDocument();
  });

  it("says in Spanish that there are no opening hours, who can add them, and where the way back leads", async () => {
    mockApi({
      "GET /v1/venues/v1/availability": { body: { availability: {} } },
      "GET /v1/venues/v1/services": { body: { services: [] } },
    });
    renderWithApp(
      <NavigationProvider value={{ goTo: vi.fn(), role: "admin" }}>
        <AvailabilityView venueId="v1" />
      </NavigationProvider>,
    );

    expect(await screen.findByText("Aún no hay horario de apertura")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Añadir horario de apertura" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Volver a Plano de sala" })).toBeInTheDocument();
    expect(screen.queryByText("No opening hours yet")).not.toBeInTheDocument();
  });
});
