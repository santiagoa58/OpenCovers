import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Sidebar } from "@/components/layout/app-sidebar";
import type { Invitation, Member } from "@/lib/api";
import { mockApi, renderWithApp, resetApiMocks } from "@/test/mock-api";
import { TeamView } from "./team-view";

const MEMBERS: Member[] = [
  { userId: "u1", name: "Ana", email: "ana@example.com", role: "admin" },
  { userId: "u2", name: "Bo", email: "bo@example.com", role: "write" },
];

const TWO_ADMINS: Member[] = [MEMBERS[0], { ...MEMBERS[1], role: "admin" }];

const INVITATION: Invitation = {
  id: "i1",
  role: "read",
  email: "new@example.com",
  status: "pending",
  createdAt: "2026-11-16T10:00:00Z",
  expiresAt: "2026-11-19T10:00:00Z",
  redeemedAt: null,
  revokedAt: null,
};

const LIST_MEMBERS = "GET /v1/venues/v1/members";
const LIST_INV = "GET /v1/venues/v1/invitations";
const CREATE_INV = "POST /v1/venues/v1/invitations";

function setup(extra: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi({
    [LIST_MEMBERS]: { body: { members: MEMBERS } },
    [LIST_INV]: { body: { invitations: [INVITATION] } },
    ...extra,
  });
  renderWithApp(<TeamView venueId="v1" />);
  return { api, user: userEvent.setup() };
}

describe("TeamView", () => {
  afterEach(resetApiMocks);

  it("summarises people, admins and pending invites", async () => {
    setup();
    const summary = await screen.findByTestId("team-summary");
    expect(summary).toHaveTextContent("2 people");
    expect(summary).toHaveTextContent("1 admin");
    expect(summary).toHaveTextContent("1 invitation waiting");
  });

  it("shows each member's initial and each invitation's status", async () => {
    setup();
    expect(await screen.findByText("A")).toBeInTheDocument();
    expect(screen.getByText("B")).toBeInTheDocument();
    const row = screen.getByText("new@example.com").closest("li") as HTMLElement;
    expect(within(row).getByText("Pending")).toBeInTheDocument();
    expect(within(row).getByText("View only")).toBeInTheDocument();
    // A friendly day, never a clock with seconds.
    expect(within(row).getByText("Expires Thu, Nov 19")).toBeInTheDocument();
  });

  it("lists members with their role", async () => {
    setup();
    expect(await screen.findByLabelText("Role of bo@example.com")).toHaveValue("write");
    expect(screen.getByText("ana@example.com")).toBeInTheDocument();
  });

  it("explains the only admin instead of offering a role change or removal that would fail", async () => {
    setup({ "GET /v1/account": { body: { account: { userId: "u1", isCreator: true } } } });
    const row = (await screen.findByText("ana@example.com")).closest("li") as HTMLElement;
    expect(within(row).getByTestId("team-only-admin")).toHaveTextContent(
      "Only admin. Make someone else an admin before changing or removing this one.",
    );
    expect(screen.queryByLabelText("Role of ana@example.com")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remove ana@example.com" })).not.toBeInTheDocument();
    // The person looking at the page is marked, so they know which row is theirs.
    expect(await within(row).findByText("You")).toBeInTheDocument();
  });

  it("removes a member only after the confirm dialog", async () => {
    const { api, user } = setup({
      "DELETE /v1/venues/v1/members/u2": { body: { member: { userId: "u2", role: "write" } } },
    });
    await user.click(await screen.findByRole("button", { name: "Remove bo@example.com" }));
    expect(api.calls("DELETE", "/v1/venues/v1/members/u2")).toHaveLength(0);

    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }),
    );
    await waitFor(() =>
      expect(api.calls("DELETE", "/v1/venues/v1/members/u2")).toHaveLength(1),
    );
  });

  it("surfaces the last_admin error", async () => {
    // Two admins on screen, but another device demoted one a moment ago: the engine has the last word.
    const { user } = setup({
      [LIST_MEMBERS]: { body: { members: TWO_ADMINS } },
      "DELETE /v1/venues/v1/members/u1": { status: 409, body: { code: "last_admin" } },
    });
    await user.click(await screen.findByRole("button", { name: "Remove ana@example.com" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }),
    );
    expect(await screen.findByText(
      "A restaurant needs at least one admin. Make someone else an admin first.",
    )).toBeInTheDocument();
  });

  it("changes a member's role from the selector", async () => {
    const { api, user } = setup({
      "PATCH /v1/venues/v1/members/u2": { body: { member: { userId: "u2", role: "admin" } } },
    });
    await user.selectOptions(await screen.findByLabelText("Role of bo@example.com"), "admin");
    await waitFor(() =>
      expect(api.calls("PATCH", "/v1/venues/v1/members/u2")).toHaveLength(1),
    );
    expect(api.calls("PATCH", "/v1/venues/v1/members/u2")[0].body).toEqual({ role: "admin" });
    expect(await screen.findByText("Role changed")).toBeInTheDocument();
  });

  it("surfaces last_admin when demoting the only admin", async () => {
    const { user } = setup({
      [LIST_MEMBERS]: { body: { members: TWO_ADMINS } },
      "PATCH /v1/venues/v1/members/u1": { status: 409, body: { code: "last_admin" } },
    });
    await user.selectOptions(await screen.findByLabelText("Role of ana@example.com"), "read");
    expect(await screen.findByText(
      "A restaurant needs at least one admin. Make someone else an admin first.",
    )).toBeInTheDocument();
  });

  it("offers Make creator only to the instance creator, for other members", async () => {
    const { api, user } = setup({
      "GET /v1/account": { body: { account: { userId: "u1", isCreator: true } } },
      "POST /v1/account/transfer-creator": { body: { creator: { userId: "u2" } } },
    });
    expect(
      await screen.findByRole("button", { name: "Let bo@example.com add restaurants instead of you" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Let ana@example.com add restaurants instead of you" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Let bo@example.com add restaurants instead of you" }));
    expect(api.calls("POST", "/v1/account/transfer-creator")).toHaveLength(0);
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Hand over" }),
    );
    await waitFor(() =>
      expect(api.calls("POST", "/v1/account/transfer-creator")).toHaveLength(1),
    );
    expect(api.calls("POST", "/v1/account/transfer-creator")[0].body).toEqual({ userId: "u2" });
  });

  it("hides Make creator from everyone else", async () => {
    setup({ "GET /v1/account": { body: { account: { userId: "u1", isCreator: false } } } });
    await screen.findByText("bo@example.com");
    expect(screen.queryByRole("button", { name: /add restaurants/ })).not.toBeInTheDocument();
  });

  it("creates an invitation and shows the token once", async () => {
    const { api, user } = setup({
      [CREATE_INV]: {
        status: 201,
        body: { invitation: { ...INVITATION, id: "i2", email: null, token: "i2.secret" } },
      },
    });
    const writeText = vi.spyOn(navigator.clipboard, "writeText");
    await user.click(await screen.findByRole("button", { name: /Add member/ }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("radio", { name: /Can edit/ }));
    await user.click(within(dialog).getByRole("button", { name: "Get invitation link" }));

    expect(await within(dialog).findByText("i2.secret")).toBeInTheDocument();
    expect(api.calls("POST", "/v1/venues/v1/invitations")[0].body).toEqual({ role: "write" });
    await user.click(within(dialog).getByRole("button", { name: "Copy code" }));
    expect(writeText).toHaveBeenCalledWith("i2.secret");

    const link = `${window.location.origin}/#/invite?token=i2.secret`;
    expect(within(dialog).getByTestId("invite-link")).toHaveTextContent(link);
    await user.click(within(dialog).getByRole("button", { name: "Copy link" }));
    expect(writeText).toHaveBeenCalledWith(link);

    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByText("i2.secret")).not.toBeInTheDocument());
  });

  it("revokes a pending invitation", async () => {
    const { api, user } = setup({
      "DELETE /v1/venues/v1/invitations/i1": {
        body: { invitation: { ...INVITATION, status: "revoked" } },
      },
    });
    await user.click(await screen.findByRole("button", { name: "Cancel invitation" }));
    expect(api.calls("DELETE", "/v1/venues/v1/invitations/i1")).toHaveLength(0);
    await user.click(await screen.findByRole("button", { name: "Cancel invitation" }));
    await waitFor(() =>
      expect(api.calls("DELETE", "/v1/venues/v1/invitations/i1")).toHaveLength(1),
    );
  });

  it("keeps a pending invitation when the confirmation is declined", async () => {
    const { api, user } = setup();
    await user.click(await screen.findByRole("button", { name: "Cancel invitation" }));
    expect(
      await screen.findByRole("heading", { name: `Cancel the invitation for ${INVITATION.email}?` }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Keep invitation" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(api.calls("DELETE", "/v1/venues/v1/invitations/i1")).toHaveLength(0);
  });
});

describe("Sidebar", () => {
  it("shows the Team entry to admins only", () => {
    const admin = renderWithApp(<Sidebar active="agenda" onSelect={() => {}} role="admin" />);
    expect(screen.getByRole("button", { name: "Team" })).toBeInTheDocument();
    admin.unmount();
    for (const role of ["write", "read", undefined] as const) {
      const other = renderWithApp(<Sidebar active="agenda" onSelect={() => {}} role={role} />);
      expect(screen.queryByRole("button", { name: "Team" })).not.toBeInTheDocument();
      other.unmount();
    }
  });
});
