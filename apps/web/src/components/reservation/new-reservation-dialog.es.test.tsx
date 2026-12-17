import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUiStore } from "@/stores/ui-store";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { NavigationProvider } from "@/components/layout/navigation";
import { NewReservationDialog } from "./new-reservation-dialog";
import { ReservationTraceDialog } from "./reservation-trace-dialog";
import { WalkInDialog } from "./walk-in-dialog";
import type { Reservation } from "@/lib/api";

const TABLES = [
  { id: "t1", name: "Mesa 1", seats: 2, zone: "main", shape: "round", posX: 0, posY: 0, rotation: 0 },
  { id: "t2", name: "Mesa 2", seats: 4, zone: "main", shape: "round", posX: 0, posY: 0, rotation: 0 },
];

describe("reservation dialogs in Spanish", () => {
  beforeEach(() => useUiStore.setState({ locale: "es" }));
  afterEach(resetApiMocks);

  it("new reservation: title, labels, plural summary and validation message", async () => {
    mockApi({ "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
      "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map(t => ({ id: t.id, available: true })) } } });
    const user = userEvent.setup();
    renderWithApp(
      <NewReservationDialog venueId="v1" date="2026-11-20" time="20:30" partySize={2} open onOpenChange={vi.fn()} />,
    );
    expect(await screen.findByText("Nueva reserva")).toBeInTheDocument();
    expect(screen.getByTestId("reservation-summary")).toHaveTextContent("viernes, 20 de noviembre a las 20:30 · 2 personas · mesa reservada 2 horas");
    expect(screen.getByRole("heading", { name: "Cuándo" })).toBeInTheDocument();
    expect(await screen.findByTestId("reservation-auto-table")).toHaveTextContent("Se elige una mesa libre por ti.");
    await user.click(await screen.findByRole("radio", { name: "Elegir mesas" }));
    expect(await screen.findByText("Elige una mesa para 2 personas")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Mesa 2, 4 asientos, Libre" }));
    expect(screen.getByRole("button", { name: "Mesa 2, 4 asientos, Seleccionada" })).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "9 personas o más" }));
    await user.clear(screen.getByRole("spinbutton", { name: "Tamaño del grupo" }));
    await user.click(screen.getByRole("button", { name: "Reservar mesa" }));
    // Under the field and again in the alert above the buttons, both in Spanish.
    expect(await screen.findAllByText("Indica el tamaño del grupo.")).toHaveLength(2);
    const alert = document.querySelector<HTMLElement>("[data-slot=inline-alert]");
    expect(alert).toHaveTextContent("¿Cuántas personas?");
    expect(alert).toHaveTextContent("Cambiar tamaño del grupo");
    expect(screen.queryByText("New reservation")).not.toBeInTheDocument();
    expect(screen.queryByText("Enter the party size.")).not.toBeInTheDocument();
  });

  it("new reservation: a refused booking, its reason and the ways out, in Spanish", async () => {
    mockApi({
      "GET /v1/venues/v1/tables": { body: { tables: TABLES } },
      "GET /v1/venues/v1/tables/availability": { body: { tables: TABLES.map((t) => ({ id: t.id, available: true })) } },
      "POST /v1/venues/v1/reservations": { status: 409, body: { code: "slot_taken" } },
    });
    const user = userEvent.setup();
    renderWithApp(
      <NavigationProvider value={{ goTo: vi.fn(), openFreeTimes: vi.fn(), role: "write" }}>
        <NewReservationDialog venueId="v1" date="2026-11-20" time="20:30" partySize={2} open onOpenChange={vi.fn()} />
      </NavigationProvider>,
    );
    expect(await screen.findByRole("button", { name: "Ver todas las horas libres" })).toBeInTheDocument();
    await user.click(await screen.findByRole("radio", { name: "Elegir mesas" }));
    await user.click(await screen.findByRole("button", { name: "Mesa 2, 4 asientos, Libre" }));
    await user.click(screen.getByRole("button", { name: "Reservar mesa" }));

    await waitFor(() => expect(document.querySelector("[data-slot=inline-alert]")).not.toBeNull());
    const alert = document.querySelector<HTMLElement>("[data-slot=inline-alert]");
    expect(alert).toHaveTextContent("Esa mesa está ocupada");
    expect(alert).toHaveTextContent("Elegir una mesa");
    expect(alert).toHaveTextContent("Elegir por mí");
    expect(alert).not.toHaveTextContent("That table is taken");
  });

  it("walk-in: a table that is taken and the way to any free one, in Spanish", async () => {
    mockApi({ "POST /v1/venues/v1/reservations/walk-in": { status: 409, body: { code: "slot_taken" } } });
    const user = userEvent.setup();
    renderWithApp(<WalkInDialog venueId="v1" open onOpenChange={vi.fn()} tableId="t7" tableName="Mesa 7" />);
    await user.click(screen.getByRole("button", { name: /Sentar/ }));

    await waitFor(() => expect(document.querySelector("[data-slot=inline-alert]")).not.toBeNull());
    const alert = document.querySelector<HTMLElement>("[data-slot=inline-alert]");
    expect(alert).toHaveTextContent("Mesa 7 está ocupada");
    expect(alert).toHaveTextContent("Sentar en cualquier mesa libre");
  });

  it("walk-in: title at a table and the consent options", async () => {
    mockApi({});
    const user = userEvent.setup();
    renderWithApp(<WalkInDialog venueId="v1" open onOpenChange={vi.fn()} tableId="t1" tableName="Mesa 1" />);
    expect(await screen.findByText("Sentar en Mesa 1")).toBeInTheDocument();
    expect(screen.getByText("Para un grupo que acaba de llegar.")).toBeInTheDocument();
    // The consent question appears with the contact it is about.
    await user.type(screen.getByLabelText("Email o teléfono"), "ana@example.com");
    expect(screen.getByLabelText("Consentimiento de contacto")).toHaveTextContent("Sin preguntar");
    expect(screen.queryByText("Seat at Mesa 1")).not.toBeInTheDocument();
  });

  it("trace: channel, actor and event labels", async () => {
    const reservation = {
      id: "r1", venueId: "v1", date: "2026-11-20", time: "20:30", service: "dinner", partySize: 2,
      status: "cancelled", version: 3, bookedVia: "widget",
      guest: { name: "Jane Doe", contact: "jane@example.com", consent: "unknown" },
    } as Reservation;
    mockApi({
      "GET /v1/venues/v1/reservations/r1/trace": {
        body: {
          reservationId: "r1",
          entries: [
            { eventId: "10", type: "created", version: 1, occurredAt: "2026-11-19T18:00:00.000Z", idempotencyKey: null, channel: "widget", actor: null, recorded: true },
            { eventId: "11", type: "modified", version: 2, occurredAt: "2026-11-19T18:01:00.000Z", idempotencyKey: null, channel: "mcp", actor: "key_0123456789ab", recorded: true },
            { eventId: "12", type: "modified", version: 3, occurredAt: "2026-11-19T18:02:00.000Z", idempotencyKey: null, channel: "staff", actor: null, recorded: true },
            { eventId: "13", type: "cancelled", version: 4, occurredAt: "2026-11-19T18:03:00.000Z", idempotencyKey: null, channel: null, actor: null, recorded: false },
          ],
        },
      },
    });
    renderWithApp(<ReservationTraceDialog venueId="v1" reservation={reservation} onOpenChange={() => {}} />);
    expect(await screen.findByText("Reservas en línea")).toBeInTheDocument();
    expect(screen.getByText(/Un cliente/)).toBeInTheDocument();
    expect(screen.getByText("Un agente de IA")).toBeInTheDocument();
    expect(screen.getByText(/Clave key_0123456789ab/)).toBeInTheDocument();
    expect(screen.getByText(/Alguien del equipo/)).toBeInTheDocument();
    expect(screen.getByText("Origen desconocido")).toBeInTheDocument();
    expect(screen.getByText("Reservada")).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole("button", { name: "Detalles técnicos" })[0]);
    expect(screen.getByText("Cambio número 1")).toBeInTheDocument();
    expect(screen.queryByText("Online booking")).not.toBeInTheDocument();
  });
});
