import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { useUiStore } from "@/stores/ui-store";
import { CreateVenueDialog } from "./create-venue-dialog";

afterEach(() => {
  vi.restoreAllMocks();
  useUiStore.setState({ locale: "es" });
});

async function createWith(locale: "es" | "en") {
  useUiStore.setState({ locale });
  const create = vi.spyOn(api, "createVenue").mockResolvedValue({ venue: { id: "v1", name: "Casa" } });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <CreateVenueDialog />
    </QueryClientProvider>,
  );
  await userEvent.click(screen.getByRole("button"));
  await userEvent.type(screen.getByRole("textbox"), "Casa");
  await userEvent.click(screen.getByRole("button", { name: locale === "en" ? "Add restaurant" : "Añadir restaurante" }));
  await waitFor(() => expect(create).toHaveBeenCalled());
  return create;
}

describe("creating a venue", () => {
  it("sends the language the owner uses in the app as the booking page's language", async () => {
    const create = await createWith("en");
    expect(create.mock.calls[0][0]).toMatchObject({ name: "Casa", locale: "en" });
  });

  it("sends Spanish for an owner who uses the app in Spanish", async () => {
    const create = await createWith("es");
    expect(create.mock.calls[0][0]).toMatchObject({ name: "Casa", locale: "es" });
  });
});
