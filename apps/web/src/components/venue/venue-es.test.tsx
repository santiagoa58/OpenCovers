import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp } from "@/test/mock-api";
import { EmptyVenues } from "./empty-venues";

describe("Venues in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es" }));

  it("shows the empty screen and the creation dialog in Spanish", async () => {
    const user = userEvent.setup();
    renderWithApp(<EmptyVenues />);
    expect(screen.getByRole("heading", { name: "Aún no tienes restaurantes" })).toBeInTheDocument();
    expect(screen.queryByText("No restaurants yet")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Añadir tu restaurante" }));
    expect(await screen.findByRole("heading", { name: "Añadir restaurante" })).toBeInTheDocument();
    expect(screen.getByText("Zona horaria")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Añadir restaurante" }));
    expect(await screen.findByText("Escribe un nombre.")).toBeInTheDocument();
    expect(screen.queryByText("Enter a name.")).not.toBeInTheDocument();
  });
});
