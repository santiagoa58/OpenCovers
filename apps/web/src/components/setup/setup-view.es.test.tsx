import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { ThemeProvider } from "@/lib/theme-provider";
import { useUiStore } from "@/stores/ui-store";
import { SetupView } from "./setup-view";

const TABLES = {
  tables: [
    { id: "t1", name: "Mesa 1", seats: 4, zone: "Terraza", shape: "round", posX: 0, posY: 0, rotation: 0 },
    { id: "t2", name: "Mesa 2", seats: 1, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 },
  ],
};
const SERVICES = {
  services: [{ name: "dinner", openStart: "20:00", openEnd: "23:00", days: [1, 2, 3, 4, 5, 6, 7] }],
};

describe("SetupView in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es" }));
  afterEach(() => {
    useUiStore.setState({ locale: "en" });
    window.history.replaceState(null, "", "/");
    resetApiMocks();
  });

  it("shows the sections, the cards and the rows in Spanish", async () => {
    mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
    });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const nav = await screen.findByRole("tablist", { name: "Secciones de ajustes" });
    expect(within(nav).getAllByRole("tab").map((tab) => tab.textContent)).toEqual(["Mesas y horarios", "Restaurante", "Apariencia", "Extras"]);
    expect(screen.getByRole("combobox", { name: "Buscar un ajuste" })).toBeInTheDocument();
    expect(within(nav).queryByRole("tab", { name: "Tables & hours" })).not.toBeInTheDocument();
    await userEvent.setup().click(within(nav).getByRole("tab", { name: "Mesas y horarios" }));
    expect(screen.getByText("Ajustes")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Añadir mesa" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: "Más opciones de Mesa 1" })).toBeInTheDocument();
    expect(screen.getByText("4 asientos")).toBeInTheDocument();
    expect(screen.getByText("1 asiento")).toBeInTheDocument();
    expect(screen.getByText("Sin zona")).toBeInTheDocument();
    expect(screen.getByText("Todos los días")).toBeInTheDocument();
    expect(screen.queryByText("Add table")).not.toBeInTheDocument();
    expect(screen.queryByText("4 seats")).not.toBeInTheDocument();
    expect(screen.queryByText("Every day")).not.toBeInTheDocument();
  });

  it("says in Spanish that only an admin changes tables and hours, and shows the lists to read", async () => {
    mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
    });
    renderWithApp(<SetupView venueId="v1" role="write" />);
    expect(await screen.findByText("Solo un admin puede cambiar las mesas y los horarios.")).toBeInTheDocument();
    expect(await screen.findByText("4 asientos")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Añadir mesa" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Más opciones de Mesa 1" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Organizar la sala" })).not.toBeInTheDocument();
  });

  it("finds a setting by a Spanish word, or by an English one, and names where it is in Spanish", async () => {
    const user = userEvent.setup();
    mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
    });
    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const field = await screen.findByRole("combobox", { name: "Buscar un ajuste" });
    await user.type(field, "festivo");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Días cerradosen Restaurante"]);
    await user.clear(field);
    await user.type(field, "holiday");
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual(["Días cerradosen Restaurante"]);
    await user.clear(field);
    await user.type(field, "zzz");
    expect(screen.getAllByText("No hay nada que coincida con «zzz». Prueba con uno de estos:")[0]).toBeInTheDocument();
  });

  it("shows Appearance and the rows of Extras in Spanish", async () => {
    const user = userEvent.setup();
    mockApi({
      "GET /v1/venues/v1/tables": { body: TABLES },
      "GET /v1/venues/v1/services": { body: SERVICES },
    });
    renderWithApp(
      <ThemeProvider>
        <SetupView venueId="v1" role="admin" />
      </ThemeProvider>,
    );
    await user.click(await screen.findByRole("tab", { name: "Apariencia" }));
    expect(screen.getByText("Solo en este dispositivo")).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Tema de color" })).getByRole("radio", { name: "Tinta Gris carbón neutro" })).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Claro u oscuro" })).getByRole("radio", { name: "Automático" })).toBeInTheDocument();
    expect(screen.getByRole("radiogroup", { name: "Idioma" })).toBeInTheDocument();
    expect(within(screen.getByRole("radiogroup", { name: "Formato de hora" })).getByRole("radio", { name: "24 horas 16:15" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Extras" }));
    for (const name of [/Página de reservas en línea/, /Emails a los clientes/, /Perfil público/, /Portales de reservas y agentes de IA/, /Claves de API/]) {
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-expanded", "false");
    }
    expect(screen.queryByText("Optional extras")).not.toBeInTheDocument();
  });
});
