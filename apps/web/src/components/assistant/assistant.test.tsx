import { screen, waitFor, within } from "@testing-library/react";
import type { UIMessage } from "ai";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AssistantDock, recent } from "./assistant-dock";
import { AssistantToggle } from "./assistant-toggle";

const VENUE = "v1";
const CHAT = `/v1/venues/${VENUE}/assistant/chat`;

const reservation = {
  id: "r1",
  venueId: VENUE,
  date: "2030-05-10",
  time: "19:00",
  service: "dinner",
  partySize: 4,
  status: "booked",
  version: 1,
  bookedVia: "staff",
  guest: { name: "Patel", contact: "patel@example.com" },
  tables: ["t1"],
};

const tables = [
  { id: "t1", name: "T1", seats: 4, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 },
  { id: "t5", name: "T5", seats: 6, zone: "", shape: "square", posX: 0, posY: 0, rotation: 0 },
];

type Chunk = Record<string, unknown>;

/** The first answer of a conversation: the assistant looks the tables up and proposes to move the party to T5. */
const PROPOSAL: Chunk[] = [
  { type: "start", messageId: "m1" },
  { type: "start-step" },
  { type: "tool-input-available", toolCallId: "c0", toolName: "listTables", input: {} },
  { type: "tool-output-available", toolCallId: "c0", output: { ok: true, tables: [] }, dynamic: false },
  { type: "finish-step" },
  { type: "start-step" },
  { type: "tool-input-available", toolCallId: "c1", toolName: "modifyReservation", input: { reservationId: "r1", tables: ["T5"] } },
  { type: "tool-approval-request", approvalId: "a1", toolCallId: "c1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "tool-calls" },
];

const APPLIED: Chunk[] = [
  { type: "start", messageId: "m1" },
  {
    type: "tool-output-available",
    toolCallId: "c1",
    output: { ok: true, reservation: { id: "r1", time: "19:00", partySize: 4, guestName: "Patel", tables: [{ id: "t5", name: "T5" }] } },
    dynamic: false,
  },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "Done." },
  { type: "text-end", id: "t1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

const DENIED: Chunk[] = [
  { type: "start", messageId: "m1" },
  { type: "tool-output-denied", toolCallId: "c1" },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "Left as it was." },
  { type: "text-end", id: "t1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

function stream(chunks: Chunk[]): Response {
  const body = `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
  return new Response(body, { headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" } });
}

interface Sent {
  method: string;
  path: string;
  body: unknown;
}

/** The API as these tests need it: JSON for the staff routes, and one scripted stream for each chat request. */
function mockServer({ enabled = true, role = "write", answers = [] as Chunk[][] } = {}) {
  const sent: Sent[] = [];
  const queue = [...answers];
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split("?")[0];
      const method = init?.method ?? "GET";
      sent.push({ method, path, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      if (method === "POST" && path === CHAT) return stream(queue.shift() ?? []);
      if (method === "POST" && path === `/v1/venues/${VENUE}/reservations/r1/modify`) return json({ ...reservation, version: 3 });
      if (path === "/v1/venues") return json({ venues: [{ id: VENUE, name: "Casa Uno", timezone: "Europe/Madrid", enabled: true, role }] });
      if (path === `/v1/venues/${VENUE}/assistant`) return json({ enabled });
      if (path === `/v1/venues/${VENUE}/tables`) return json({ tables });
      if (path === `/v1/venues/${VENUE}/reservations/r1`) return json(reservation);
      return json({ code: "not_found" }, 404);
    }),
  );
  return { sent, chats: () => sent.filter((request) => request.method === "POST" && request.path === CHAT) };
}

/** The tool call of the last assistant message of a chat request, as the browser sent it. */
function sentCall(request: Sent, toolCallId: string) {
  const messages = (request.body as { messages: { role: string; parts: Record<string, unknown>[] }[] }).messages;
  return messages.flatMap((message) => message.parts).find((part) => part.toolCallId === toolCallId);
}

async function ask(question: string) {
  const user = userEvent.setup();
  const box = await screen.findByRole("textbox", { name: "Message to the assistant" });
  await user.type(box, `${question}{Enter}`);
  return user;
}

beforeEach(() => {
  useUiStore.setState({ venueId: VENUE, timeFormat: "24h" });
  useAssistantStore.setState({ open: true });
});

afterEach(() => {
  resetApiMocks();
  useAssistantStore.setState({ open: false });
});

describe("the assistant panel", () => {
  it("says it is not set up, with no box to write in, when the server has no key", async () => {
    mockServer({ enabled: false });
    renderWithApp(<AssistantDock />);

    expect(await screen.findByText("The assistant is not set up")).toBeInTheDocument();
    expect(screen.getByText(/AI_GATEWAY_API_KEY/)).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("offers suggestions on an empty conversation and sends the one picked, with the language and time format", async () => {
    const server = mockServer({ answers: [[{ type: "start", messageId: "m1" }, { type: "finish", finishReason: "stop" }]] });
    renderWithApp(<AssistantDock />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Who is arriving in the next hour?" }));

    await waitFor(() => expect(server.chats()).toHaveLength(1));
    const body = server.chats()[0].body as { locale: string; timeFormat: string; messages: { role: string; parts: { text?: string }[] }[] };
    expect(body).toMatchObject({ locale: "en", timeFormat: "24h" });
    expect(body.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "Who is arriving in the next hour?" }] });
  });

  it("is not there for a member who can only read", async () => {
    mockServer({ role: "read" });
    renderWithApp(
      <>
        <AssistantToggle />
        <AssistantDock />
      </>,
    );

    await waitFor(() => expect(vi.mocked(fetch)).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText("Assistant")).not.toBeInTheDocument());
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("opens and closes from its button", async () => {
    mockServer();
    useAssistantStore.setState({ open: false });
    renderWithApp(
      <>
        <AssistantToggle />
        <AssistantDock />
      </>,
    );

    const user = userEvent.setup();
    const toggle = await screen.findByRole("button", { name: "Assistant" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);

    const box = await screen.findByRole("textbox", { name: "Message to the assistant" });
    await waitFor(() => expect(box).toHaveFocus());
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("textbox")).not.toBeInTheDocument());
    await waitFor(() => expect(toggle).toHaveFocus());
  });
});

describe("a change the assistant proposes", () => {
  it("is previewed from the reservation as it is now, before and after, and waits", async () => {
    const server = mockServer({ answers: [PROPOSAL] });
    renderWithApp(<AssistantDock />);
    await ask("move the Patel party to T5");

    const card = await screen.findByRole("region", { name: "Move to another table" });
    // Who and what come from the staff API (the reservation and the table names), not from the model's words.
    expect(await within(card).findByText("Patel")).toBeInTheDocument();
    expect(within(card).getByText(/Party of 4/)).toHaveTextContent("19:00");
    expect(within(card).getByText("T1 becomes T5")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(within(card).getByRole("button", { name: "Dismiss" })).toBeEnabled();
    // The lookup is one quiet line.
    expect(screen.getByText("Checked the tables")).toBeInTheDocument();
    // Nothing was written, and no second request was made.
    expect(server.chats()).toHaveLength(1);
    expect(server.sent.filter((request) => request.method === "POST" && request.path !== CHAT)).toHaveLength(0);
    // A guest's contact is not shown here.
    expect(screen.queryByText(/patel@example.com/)).not.toBeInTheDocument();
  });

  it("is applied by the server once approved, then offers Undo, which restores what was there", async () => {
    const server = mockServer({ answers: [PROPOSAL, APPLIED] });
    renderWithApp(<AssistantDock />);
    const user = await ask("move the Patel party to T5");

    const card = await screen.findByRole("region", { name: "Move to another table" });
    await within(card).findByText("T1 becomes T5");
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({
      type: "tool-modifyReservation",
      state: "approval-responded",
      approval: { id: "a1", approved: true },
    });
    expect(await screen.findByText("Moved to T5")).toBeInTheDocument();
    expect(await screen.findByText("Done.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByText("Undone")).toBeInTheDocument());
    const undo = server.sent.find((request) => request.path === `/v1/venues/${VENUE}/reservations/r1/modify`);
    expect(undo?.body).toMatchObject({ date: "2030-05-10", time: "19:00", partySize: 4, tables: ["t1"] });
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("is not applied when dismissed: the server is told no", async () => {
    const server = mockServer({ answers: [PROPOSAL, DENIED] });
    renderWithApp(<AssistantDock />);
    const user = await ask("move the Patel party to T5");

    const card = await screen.findByRole("region", { name: "Move to another table" });
    await user.click(within(card).getByRole("button", { name: "Dismiss" }));

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "approval-responded", approval: { id: "a1", approved: false } });
    expect(await screen.findByText("Dismissed")).toBeInTheDocument();
    expect(await screen.findByText("Left as it was.")).toBeInTheDocument();
    expect(server.sent.filter((request) => request.method === "POST" && request.path !== CHAT)).toHaveLength(0);
  });

  it("is dismissed for the person when they write something else instead of deciding", async () => {
    const server = mockServer({ answers: [PROPOSAL, [{ type: "start", messageId: "m2" }, { type: "finish", finishReason: "stop" }]] });
    renderWithApp(<AssistantDock />);
    const user = await ask("move the Patel party to T5");
    await screen.findByRole("region", { name: "Move to another table" });

    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "never mind{Enter}");

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "output-denied", approval: { approved: false } });
    expect(await screen.findByText("Dismissed")).toBeInTheDocument();
  });
});

describe("what goes back to the server", () => {
  const say = (role: "user" | "assistant", index: number, text = "x"): UIMessage => ({ id: `m${index}`, role, parts: [{ type: "text", text }] });
  const turns = (count: number, text?: string) =>
    Array.from({ length: count }, (_, index) => [say("user", index * 2, text), say("assistant", index * 2 + 1, text)]).flat();

  it("is the whole of a short conversation", () => {
    const messages = turns(5);
    expect(recent(messages)).toBe(messages);
  });

  it("is the latest turns of a long one, starting at something the person said", () => {
    const sent = recent(turns(40));
    expect(sent.length).toBeLessThanOrEqual(40);
    expect(sent[0].role).toBe("user");
    expect(sent.at(-1)?.id).toBe("m79");
  });

  it("drops the oldest turns of one that is too large, and always keeps the last turn", () => {
    const sent = recent(turns(6, "y".repeat(30_000)));
    expect(JSON.stringify(sent).length).toBeLessThanOrEqual(120_000);
    expect(sent[0].role).toBe("user");
    expect(sent.at(-1)?.id).toBe("m11");
    expect(recent(turns(1, "y".repeat(200_000)))).toHaveLength(2);
  });
});
