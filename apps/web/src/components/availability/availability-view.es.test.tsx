import { screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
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
    expect(screen.getByRole("heading", { name: "Disponibilidad" })).toBeInTheDocument();
    expect(screen.getByText(/Toca una hora libre para reservar mesa para 2 comensales\./)).toBeInTheDocument();
    // The day reads as people say it, in Spanish, and the count is of times, not of tables.
    expect(screen.getByText(/^Hoy · /)).toBeInTheDocument();
    expect(screen.getByText("1 de 2 horas libres")).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Tamaño del grupo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "20:15, completo" })).toBeInTheDocument();
    expect(screen.getByText("Completo: toca para ver por qué")).toBeInTheDocument();

    expect(screen.queryByRole("heading", { name: "Availability" })).not.toBeInTheDocument();
    expect(screen.queryByText("Full: tap to see why")).not.toBeInTheDocument();
  });
});
