import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { LoadError } from "@/components/load-error";
import { Sidebar } from "@/components/layout/app-sidebar";
import { viewLabel } from "@/components/layout/nav-items";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp } from "@/test/mock-api";

describe("Layout in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es", sidebarCollapsed: false }));

  it("names the sidebar entries in Spanish", () => {
    renderWithApp(<Sidebar active="agenda" onSelect={() => {}} role="admin" />);
    for (const name of ["Sala", "Lista de espera", "Ajustes", "Equipo"]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    expect(screen.getByRole("button", { name: "Contraer barra lateral" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Waitlist" })).not.toBeInTheDocument();
    expect(viewLabel("waitlist")).toBe("Lista de espera");
    // The free times are reached from booking, not from the menu, and are named for what they show.
    expect(screen.queryByRole("button", { name: "Disponibilidad" })).not.toBeInTheDocument();
    expect(viewLabel("availability")).toBe("Horas libres");
    expect(screen.queryByRole("button", { name: "Ritmo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Previo al servicio" })).not.toBeInTheDocument();
  });

  it("writes the load error as a whole translated message", () => {
    renderWithApp(<LoadError title="No se pudo cargar la agenda" onRetry={() => {}} />);
    expect(screen.getByText("No se pudo cargar la agenda")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
    expect(screen.queryByText("Try again")).not.toBeInTheDocument();
  });
});
