import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { PublicProfileCard } from "./public-profile-card";
import { SetupView } from "./setup-view";

const PATH = "/v1/venues/v1/public-profile";

const PROFILE = {
  publicProfileEnabled: false,
  street: "Calle Mayor 1",
  locality: "Madrid",
  postalCode: null,
  region: null,
  country: "ES",
  phone: null,
  websiteUrl: null,
  bookingUrl: null,
  cuisine: "Spanish",
  priceRange: "$$",
  latitude: null,
  longitude: null,
};

function setup(put: Parameters<typeof mockApi>[0][string] = (r) => ({
  body: { ...PROFILE, ...(r.body as object) },
})) {
  return mockApi({
    [`GET ${PATH}`]: { body: PROFILE },
    [`PUT ${PATH}`]: put,
  });
}

async function loaded() {
  const street = await screen.findByLabelText("Street");
  await waitFor(() => expect(street).toHaveValue("Calle Mayor 1"));
}

describe("PublicProfileCard", () => {
  afterEach(resetApiMocks);

  it("gives its examples in English: a street, a phone and a country an English reader knows", async () => {
    setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    const example = (label: string) => screen.getByLabelText(label).getAttribute("placeholder");
    expect(example("Street")).toBe("123 Main Street");
    expect(example("City or town")).toBe("New York");
    expect(example("Postal code")).toBe("10001");
    expect(example("Region")).toBe("NY");
    expect(example("Country")).toBe("US");
    expect(example("Phone")).toBe("+1 212 555 0100");
    expect(example("Cuisine")).toBe("Italian");
    expect(example("Booking link")).toBe("https://example.com/book");
    expect(screen.getByText("2 letters in capitals, like US.")).toBeInTheDocument();
    for (const input of screen.getAllByRole("textbox")) {
      expect(input.getAttribute("placeholder") ?? "").not.toMatch(/Calle|Madrid|\+34|reservas/);
    }
  });

  it("loads the current profile", async () => {
    setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);

    await loaded();
    expect(screen.getByLabelText("City or town")).toHaveValue("Madrid");
    expect(screen.getByLabelText("Country")).toHaveValue("ES");
    expect(screen.getByLabelText("Cuisine")).toHaveValue("Spanish");
    expect(screen.getByLabelText("Price range")).toHaveValue("$$");
    expect(screen.getByLabelText("Publish the profile")).not.toBeChecked();
  });

  it("sends only the changed fields, and null to clear", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    await user.clear(screen.getByLabelText("Cuisine"));
    await user.type(screen.getByLabelText("Phone"), "+34 910 000 000");
    await user.type(screen.getByLabelText("Website"), "https://example.com");
    await user.click(screen.getByRole("button", { name: "Save public profile" }));

    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH)[0].body).toEqual({
      cuisine: null,
      phone: "+34 910 000 000",
      websiteUrl: "https://example.com/",
    });
    expect(await screen.findByText("Public profile saved")).toBeInTheDocument();
  });

  it("publishes at once from the switch, alone, and saves the coordinates with the button", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    await user.type(screen.getByLabelText("Latitude"), "40.4168");
    await user.click(screen.getByLabelText("Publish the profile"));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(1));
    expect(api.calls("PUT", PATH)[0].body).toEqual({ publicProfileEnabled: true });
    expect(screen.getByLabelText("Latitude")).toHaveValue("40.4168");

    await user.type(screen.getByLabelText("Longitude"), "-3.7038");
    await user.click(screen.getByRole("button", { name: "Save public profile" }));
    await waitFor(() => expect(api.calls("PUT", PATH)).toHaveLength(2));
    expect(api.calls("PUT", PATH)[1].body).toEqual({ latitude: 40.4168, longitude: -3.7038 });
  });

  it("explains what is missing when the API refuses to publish", async () => {
    const user = userEvent.setup();
    setup({ status: 409, body: { code: "public_profile_incomplete" } });
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    await user.clear(screen.getByLabelText("Street"));
    await user.click(screen.getByLabelText("Publish the profile"));
    await user.click(screen.getByRole("button", { name: "Save public profile" }));

    expect(
      await screen.findByText("The profile can't be published yet. Missing: street."),
    ).toBeInTheDocument();
  });

  it("rejects invalid input in the form and sends nothing", async () => {
    const user = userEvent.setup();
    const api = setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    const country = screen.getByLabelText("Country");
    await user.clear(country);
    await user.type(country, "es");
    await user.type(screen.getByLabelText("Website"), "http://example.com");
    await user.type(screen.getByLabelText("Booking link"), "https://user:pw@example.com");
    await user.type(screen.getByLabelText("Latitude"), "40");
    await user.click(screen.getByRole("button", { name: "Save public profile" }));

    expect(await screen.findByText(/2-letter country code in capitals/)).toBeInTheDocument();
    expect(screen.getByText(/Enter a link that starts with https:\/\//, { selector: "#pp-websiteUrl-error" })).toBeInTheDocument();
    expect(screen.getByText(/Enter a link that starts with https:\/\//, { selector: "#pp-bookingUrl-error" })).toBeInTheDocument();
    expect(screen.getByText("Enter both latitude and longitude, or leave both empty.")).toBeInTheDocument();
    expect(api.calls("PUT", PATH)).toHaveLength(0);
  });

  it("shows the public JSON-LD address and copies it", async () => {
    const user = userEvent.setup();
    setup();
    renderWithApp(<PublicProfileCard venueId="v1" />);
    await loaded();

    const url = `${window.location.origin}/v1/venues/v1/public.jsonld`;
    expect(screen.getByLabelText("Profile address for search engines")).toHaveValue(url);
    expect(screen.getByText("Publishing makes your restaurant's name public.")).toBeInTheDocument();
    expect(screen.getByText(/opening hours are published too/)).toBeInTheDocument();

    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(screen.getByRole("button", { name: "Copy address" }));
    expect(writeText).toHaveBeenCalledWith(url);
  });

  it("is only shown to an admin in the Setup view, as a closed row of Extras", async () => {
    const user = userEvent.setup();
    setup();
    window.history.replaceState(null, "", "/?section=extras");
    const { unmount } = renderWithApp(<SetupView venueId="v1" role="write" />);
    await screen.findByRole("tablist");
    expect(screen.queryByText("Public profile")).not.toBeInTheDocument();
    unmount();

    renderWithApp(<SetupView venueId="v1" role="admin" />);
    const row = await screen.findByRole("button", { name: /Public profile/ });
    expect(row).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByLabelText("Publish the profile")).not.toBeInTheDocument();
    await user.click(row);
    expect(await screen.findByLabelText("Publish the profile")).toBeVisible();
    window.history.replaceState(null, "", "/");
  });
});
