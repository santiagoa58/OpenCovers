import { act, screen, waitFor, within } from "@testing-library/react";
import type { UIMessage } from "ai";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUndoWindow } from "@/lib/deferred";
import { signOut } from "@/lib/forget";
import { toast } from "@/lib/toast";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp, resetApiMocks } from "@/test/mock-api";
import { NavigationProvider } from "@/components/layout/navigation";
import { AssistantDock } from "./assistant-dock";
import { recent } from "./conversation-history";
import { AssistantToggle } from "./assistant-toggle";

// Only the sign-out itself is replaced: the test watches what has been sent by the time it is called.
const signOutSpy = vi.hoisted(() => vi.fn(async (): Promise<unknown> => undefined));
vi.mock("@/lib/auth-client", () => ({ authClient: { signOut: signOutSpy } }));

const VENUE = "v1";
const CHAT = `/v1/venues/${VENUE}/assistant/chat`;

const MODELS = [`openai/first`, `openai/second`].map((id, index) => ({
  id, name: index === 0 ? "First model" : "Second model", documents: true,
}));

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

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

interface Served {
  enabled: boolean;
  role: string;
  models: typeof MODELS;
}

/** What the staff routes answer when a test has not scripted them: a body for each path, whatever the method. */
function answersOf({ enabled, role, models }: Served): Record<string, unknown> {
  const venue = `/v1/venues/${VENUE}`;
  return {
    [`${venue}/waitlist`]: { entries: [] },
    "/v1/venues": { venues: [{ id: VENUE, name: "Casa Uno", timezone: "Europe/Madrid", enabled: true, role }] },
    [`${venue}/assistant`]: { enabled },
    [`${venue}/assistant/models`]: { models, defaultModel: models[0]?.id, maxAttachmentBytes: 8 * 1024 * 1024 },
    [`${venue}/reservations/search`]: { reservations: [reservation] },
    [`${venue}/config`]: { slotIntervalMinutes: 15 },
    [`${venue}/tables`]: { tables },
    [`${venue}/reservations/r1`]: reservation,
  };
}

/** The same for the routes that change something, which only a POST reaches. */
function postAnswersOf(): Record<string, unknown> {
  const venue = `/v1/venues/${VENUE}`;
  return {
    [`${venue}/reservations/r1/modify`]: { ...reservation, version: 3 },
    [`${venue}/reservations/r1/cancel`]: { ...reservation, status: "cancelled" },
    [`${venue}/waitlist/w7/cancel`]: { entries: [] },
    [`${venue}/waitlist/w3/unseat`]: { entries: [] },
    [`${venue}/seating-plan/check`]: { parties: [], problems: [], summary: { parties: 1, guests: 4, busiest: null }, suggestion: null },
  };
}

/** The answer to a chat request: its scripted stream, or the code of a chat the server turns down before any answer. */
function chatAnswer(refusal: string, queue: Chunk[][]): Response {
  return refusal ? json({ code: refusal, message: refusal, retryable: false }, 400) : stream(queue.shift() ?? []);
}

/** The API as these tests need it: JSON for the staff routes, and one scripted stream for each chat request. */
function mockServer({ enabled = true, role = "write", answers = [] as Chunk[][], models = MODELS, refusal = "", routes = {} as Record<string, unknown> } = {}) {
  const sent: Sent[] = [];
  const queue = [...answers];
  const answered = answersOf({ enabled, role, models });
  const postAnswered = postAnswersOf();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split("?")[0];
      const method = init?.method ?? "GET";
      sent.push({ method, path, body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined });
      const own = routes[`${method} ${path.replace(`/v1/venues/${VENUE}`, "")}`];
      if (own instanceof Response) return own.clone();
      if (own !== undefined) return json(own);
      if (method === "POST" && path === CHAT) return chatAnswer(refusal, queue);
      const body = (method === "POST" ? postAnswered[path] : undefined) ?? answered[path];
      return body === undefined ? json({ code: "not_found" }, 404) : json(body);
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
  await screen.findByRole("button", { name: /First model/ });
  await user.type(box, `${question}{Enter}`);
  return user;
}

/** The conversations are kept in the browser: none may outlive its test, and a later visit starts without one. */
function forgetChats() {
  localStorage.clear();
  useChatsStore.setState({ chats: {}, open: {}, unsaved: false });
}

beforeEach(() => {
  useUiStore.setState({ venueId: VENUE, timeFormat: "24h" });
  useAssistantStore.setState({ open: true, model: undefined });
});

afterEach(() => {
  resetApiMocks();
  useAssistantStore.setState({ open: false, collapsed: false, model: undefined });
  forgetChats();
});

describe("the assistant panel", () => {
  it("says it is not available, in words staff can use and with no box to write in, when the server has no key", async () => {
    mockServer({ enabled: false });
    renderWithApp(<AssistantDock />);

    expect(await screen.findByText("The assistant isn't available")).toBeInTheDocument();
    // Staff can do nothing about a missing key, so the screen never names one: that belongs in the API's log.
    expect(screen.getByText("It isn't turned on for this restaurant yet. You can still do everything in the app.")).toBeInTheDocument();
    expect(screen.queryByText(/AI_GATEWAY|Gateway|key/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("is marked as standing beside the page, so the page is not scrolled for what is typed in it", async () => {
    mockServer();
    renderWithApp(<AssistantDock />);

    // `index.css` takes the page's scroll margins away while the focus is inside what carries this mark.
    expect((await screen.findByRole("textbox")).closest("[data-beside-page]")).toHaveAttribute("id", "assistant-panel");
  });

  it("offers suggestions on an empty conversation and sends the one picked, with the language and time format", async () => {
    const server = mockServer({ answers: [[{ type: "start", messageId: "m1" }, { type: "finish", finishReason: "stop" }]] });
    renderWithApp(<AssistantDock />);

    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Who's arriving in the next hour?" }));

    await waitFor(() => expect(server.chats()).toHaveLength(1));
    const body = server.chats()[0].body as { locale: string; timeFormat: string; messages: { role: string; parts: { text?: string }[] }[] };
    expect(body).toMatchObject({ locale: "en", timeFormat: "24h" });
    expect(body.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "Who's arriving in the next hour?" }] });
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
    useAssistantStore.setState({ open: false, model: undefined });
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
    expect(within(card).getByText("Waiting for you")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(within(card).getByRole("button", { name: "Dismiss" })).toBeEnabled();
    // What still waits is counted where the person writes, so it is not lost up the conversation.
    expect(within(screen.getByTestId("assistant-waiting")).getByText("1 change waiting for you")).toBeInTheDocument();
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
    // The decided change is a record that says its state in words, and it has nothing left to decide.
    expect(screen.getByText("Applied")).toBeInTheDocument();
    expect(screen.queryByText("Waiting for you")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Dismiss" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(screen.getByText("Undone")).toBeInTheDocument());
    expect(screen.queryByText("Applied")).not.toBeInTheDocument();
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
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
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

/** The assistant proposes one change and stops for the person. */
const proposal = (toolName: string, input: Chunk): Chunk[] => [
  { type: "start", messageId: "m1" },
  { type: "start-step" },
  { type: "tool-input-available", toolCallId: "c1", toolName, input },
  { type: "tool-approval-request", approvalId: "a1", toolCallId: "c1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "tool-calls" },
];

/** The server applied the approved change and the assistant says a word about it. */
const applied = (output: Chunk, words = "Done."): Chunk[] => [
  { type: "start", messageId: "m1" },
  { type: "tool-output-available", toolCallId: "c1", output, dynamic: false },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: words },
  { type: "text-end", id: "t1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

/** The same answer for a second call of a second message. */
function renamed(chunks: Chunk[], toolCallId: string, messageId: string): Chunk[] {
  return chunks.map((chunk) => {
    if (chunk.toolCallId) return { ...chunk, toolCallId };
    return chunk.messageId ? { ...chunk, messageId } : chunk;
  });
}

const CANCEL = proposal("cancelReservation", { reservationId: "r1" });
const CANCELLED = applied({ ok: true, reservation: { id: "r1", time: "19:00", partySize: 4, guestName: "Patel", status: "cancelled", tables: [] } }, "Cancelled.");
const ANSWER: Chunk[] = [
  { type: "start", messageId: "m2" },
  { type: "start-step" },
  { type: "text-start", id: "t2" },
  { type: "text-delta", id: "t2", delta: "Nobody else." },
  { type: "text-end", id: "t2" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

describe("a cancellation the assistant proposes", () => {
  let restore: number | null = null;
  afterEach(() => {
    if (restore !== null) setUndoWindow(restore);
    restore = null;
  });
  /** The approval stays held until something flushes it, so the test can look at the card in between. */
  const hold = () => {
    restore = setUndoWindow(0);
  };

  it("is not sent at once: the card says it is about to cancel, and Undo brings the decision back", async () => {
    hold();
    const server = mockServer({ answers: [CANCEL] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    expect(within(card).getByText(/a few seconds to undo/)).toBeInTheDocument();
    expect(within(card).queryByText(/cannot be undone/i)).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Cancelling in a moment…")).toBeInTheDocument();
    expect(screen.getByText("Not cancelled yet. Undo to keep the reservation.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("assistant-waiting")).not.toBeInTheDocument();
    expect(server.chats()).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Undo" }));
    const again = await screen.findByRole("region", { name: "Cancel reservation" });
    expect(within(again).getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(within(again).getByRole("button", { name: "Dismiss" })).toBeEnabled();
    expect(screen.queryByText("Cancelling in a moment…")).not.toBeInTheDocument();
    // Nothing was sent: not the approval, and no cancel through the staff API.
    expect(server.chats()).toHaveLength(1);
    expect(server.sent.filter((request) => request.method === "POST" && request.path !== CHAT)).toHaveLength(0);
  });

  it("is sent when the window closes, and then it is final: the record says so and offers no Undo", async () => {
    const server = mockServer({ answers: [CANCEL, CANCELLED] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "approval-responded", approval: { id: "a1", approved: true } });
    expect(await screen.findByText("Reservation cancelled")).toBeInTheDocument();
    expect(screen.getByText("Applied")).toBeInTheDocument();
    expect(screen.getByText("Final. To bring the guest back, make a new reservation.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("goes first when the person writes on: their message follows the answer to it", async () => {
    hold();
    const server = mockServer({ answers: [CANCEL, CANCELLED, ANSWER] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "anyone else tonight?{Enter}");

    await waitFor(() => expect(server.chats()).toHaveLength(3));
    // The cancellation was approved, not dismissed by the new message.
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "approval-responded", approval: { approved: true } });
    const last = server.chats()[2].body as { messages: { role: string; parts: { text?: string }[] }[] };
    expect(last.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "anyone else tonight?" }] });
    expect(sentCall(server.chats()[2], "c1")).toMatchObject({ state: "output-available" });
    expect(await screen.findByText("Nobody else.")).toBeInTheDocument();
    expect(screen.getByText("Reservation cancelled")).toBeInTheDocument();
  });

  it("keeps its Undo window when the panel is closed: Undo moves to a notice, and the cancellation is sent when the window ends", async () => {
    restore = setUndoWindow(400);
    const server = mockServer({ answers: [CANCEL, CANCELLED] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");
    act(() => useAssistantStore.setState({ open: false, model: undefined }));

    // Closing sent nothing: the window the card promised is still open, and Undo is on the screen.
    expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
    expect(screen.getByText("Not cancelled yet. Undo to keep the reservation.")).toBeInTheDocument();
    expect(server.chats()).toHaveLength(1);

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "approval-responded", approval: { approved: true } });
  });

  it("is not sent when Undo is pressed on that notice: the card asks again when the panel is opened", async () => {
    hold();
    const server = mockServer({ answers: [CANCEL] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");
    act(() => useAssistantStore.setState({ open: false, model: undefined }));

    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Reservation kept")).toBeInTheDocument();
    act(() => useAssistantStore.setState({ open: true, model: undefined }));
    const again = await screen.findByRole("region", { name: "Cancel reservation" });
    expect(within(again).getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(server.chats()).toHaveLength(1);
    expect(server.sent.filter((request) => request.method === "POST" && request.path !== CHAT)).toHaveLength(0);
  });

  it("is sent through the staff API when the conversation itself goes away", async () => {
    hold();
    const server = mockServer({ answers: [CANCEL] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");
    await user.click(screen.getByRole("button", { name: "New chat" }));

    await waitFor(() =>
      expect(server.sent.filter((request) => request.method === "POST" && request.path === `/v1/venues/${VENUE}/reservations/r1/cancel`)).toHaveLength(1),
    );
    expect(server.chats()).toHaveLength(1);
  });
  it("is sent before a sign-out, which would end the session it needs", async () => {
    hold();
    const server = mockServer({ answers: [CANCEL] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");

    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");

    const cancels = () => server.sent.filter((request) => request.method === "POST" && request.path === `/v1/venues/${VENUE}/reservations/r1/cancel`);
    const order: string[] = [];
    signOutSpy.mockImplementation(async () => {
      order.push(`sign out after ${cancels().length} cancel`);
      return undefined;
    });
    await act(() => signOut());

    expect(order).toEqual(["sign out after 1 cancel"]);
    expect(cancels()).toHaveLength(1);
  });
});

describe("a waitlist change the assistant makes", () => {
  it("finds the party on the waitlist of its day, and cannot be applied when nobody is there", async () => {
    const entry = { id: "w9", guestName: "Ito", partySize: 3, date: "2030-05-12" };
    mockServer({ routes: { "GET /waitlist": { entries: [entry] } }, answers: [both(["removeFromWaitlist", { entryId: "w9", date: "2030-05-12" }], ["removeFromWaitlist", { entryId: "w8" }])] });
    renderWithApp(<AssistantDock />);
    await ask("take them off");
    const [found, lost] = await screen.findAllByRole("region", { name: "Remove from the waitlist" });
    expect(await within(found as HTMLElement).findByText("Ito")).toBeInTheDocument();
    expect(vi.mocked(fetch).mock.calls.map(([url]) => String(url))).toContain(`/v1/venues/${VENUE}/waitlist?date=2030-05-12`);
    expect(within(found as HTMLElement).getByRole("button", { name: "Apply" })).toBeEnabled();
    expect(await within(lost as HTMLElement).findByText("This party is no longer on the waitlist.")).toBeInTheDocument();
    expect(within(lost as HTMLElement).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("offers Undo after adding a party: the entry the server named is taken off again", async () => {
    const server = mockServer({
      answers: [
        proposal("addToWaitlist", { partySize: 3, guestName: "Rosa" }),
        applied({ ok: true, waiting: 1, entry: { id: "w7", partySize: 3, guestName: "Rosa" }, entries: [] }),
      ],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("put Rosa on the waitlist");

    const card = await screen.findByRole("region", { name: "Add to the waitlist" });
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Added to the waitlist")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => expect(screen.getByText("Undone")).toBeInTheDocument());
    expect(server.sent.filter((request) => request.path === `/v1/venues/${VENUE}/waitlist/w7/cancel`)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
  });

  it("offers Undo after seating a waiting party: the party goes back to its place", async () => {
    const server = mockServer({
      routes: { "GET /waitlist": { entries: [{ id: "w3", guestName: "Riley", partySize: 2 }] } },
      answers: [
        proposal("seatFromWaitlist", { entryId: "w3" }),
        applied({ ok: true, reservation: { id: "r9", time: "19:05", partySize: 2, guestName: "Riley", status: "seated", tables: [{ id: "t5", name: "T5" }] } }),
      ],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("seat the next party waiting");

    const card = await screen.findByRole("region", { name: "Seat from the waitlist" });
    await within(card).findByText("Riley");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Seated from the waitlist at T5")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() => expect(screen.getByText("Undone")).toBeInTheDocument());
    expect(server.sent.filter((request) => request.method === "POST" && request.path === `/v1/venues/${VENUE}/waitlist/w3/unseat`)).toHaveLength(1);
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


it("keeps the chosen model and selected image in the proposal and approval requests", async () => {
  const { chats } = mockServer({ answers: [PROPOSAL, APPLIED] });
  const { container } = renderWithApp(<AssistantDock />);
  const user = userEvent.setup();
  await screen.findByRole("button", { name: /First model/ });
  await user.click(screen.getByRole("button", { name: /First model/ }));
  await user.click(await screen.findByRole("menuitemradio", { name: "Second model" }));
  const picker = screen.getByRole("button", { name: /Second model/ });
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error("The attachment picker is missing");
  await user.upload(input, new File([new Uint8Array([1, 2, 3])], "schedule.webp", { type: "image/webp" }));
  await screen.findByRole("button", { name: "Remove schedule.webp" });
  await user.click(screen.getByRole("button", { name: "Send" }));
  const approve = await screen.findByRole("button", { name: "Apply" });
  expect(picker).toBeDisabled();
  await user.click(approve);
  await waitFor(() => expect(chats()).toHaveLength(2));
  for (const chat of chats()) {
    const body = chat.body as { model: string; messages: UIMessage[] };
    expect(body.model).toBe("openai/second");
    expect(body.messages[0]).toMatchObject({ role: "user", parts: expect.arrayContaining([
      { type: "file", mediaType: "image/webp", filename: "schedule.webp", url: "data:image/webp;base64,AQID" },
    ]) });
  }
});

describe("a file for the assistant", () => {
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const picker = (container: HTMLElement) => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("The attachment picker is missing");
    return input;
  };
  const sentFiles = (request: Sent) =>
    (request.body as { messages: UIMessage[] }).messages.flatMap((message) => message.parts.filter((part) => part.type === "file"));

  it("can be a photo, a PDF, a spreadsheet or a document, and goes as it is under the type its name says", async () => {
    const { chats } = mockServer({ answers: [[]] });
    const { container } = renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /First model/ });
    const input = picker(container);
    // Images by type, so a phone still offers its camera and photos; documents by the ending of their name.
    const accept = input.accept.split(",");
    expect(accept[0]).toBe("image/*");
    expect(accept).toEqual(expect.arrayContaining([".pdf", ".xlsx", ".xls", ".csv", ".docx", ".txt", XLSX, "text/csv"]));

    await user.upload(input, [
      // A device with a spreadsheet program calls a CSV that program's file; another gives a file no type at all.
      new File([new Uint8Array([1, 2, 3])], "Bookings May.CSV", { type: "application/vnd.ms-excel" }),
      new File([new Uint8Array([1, 2, 3])], "bookings.xlsx", { type: "" }),
      new File([new Uint8Array([1, 2, 3])], "menu.pdf", { type: "application/pdf" }),
    ]);
    const chips = within(await screen.findByRole("list", { name: "Attachments" })).getAllByRole("listitem");
    expect(chips.map((chip) => chip.textContent)).toEqual(["Bookings May.CSV", "bookings.xlsx", "menu.pdf"]);
    // What leaves the device is said where the files are, before they are sent.
    expect(screen.getByText("Files go to the AI service that runs the assistant as they are. Leave out guests' phone numbers and emails.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(chats()).toHaveLength(1));
    expect(sentFiles(chats()[0])).toEqual([
      { type: "file", mediaType: "text/csv", filename: "Bookings May.CSV", url: "data:text/csv;base64,AQID" },
      { type: "file", mediaType: XLSX, filename: "bookings.xlsx", url: `data:${XLSX};base64,AQID` },
      { type: "file", mediaType: "application/pdf", filename: "menu.pdf", url: "data:application/pdf;base64,AQID" },
    ]);
    expect(screen.queryByRole("list", { name: "Attachments" })).not.toBeInTheDocument();
  });

  it("shows in the message sent: a photo as a small picture, any other file as its name", async () => {
    mockServer({ answers: [[]] });
    const { container } = renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /First model/ });
    await user.upload(picker(container), [
      new File([new Uint8Array([1, 2, 3])], "list.webp", { type: "image/webp" }),
      new File([new Uint8Array([1, 2, 3])], "menu.pdf", { type: "application/pdf" }),
    ]);
    await screen.findByRole("button", { name: "Remove menu.pdf" });
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "Enter these{Enter}");

    const photo = await screen.findByRole("img", { name: "Attachment: list.webp" });
    expect(photo).toHaveAttribute("src", "data:image/webp;base64,AQID");
    expect(screen.getByText("Attachment: menu.pdf")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Attachment: menu.pdf" })).not.toBeInTheDocument();
    expect(screen.getByText("Enter these")).toBeInTheDocument();
  });

  it("is turned down with what to send instead when nothing can read it", async () => {
    mockServer();
    const { container } = renderWithApp(<AssistantDock />);
    // A file dropped on the picker, or picked on a device that ignores the list of types, still gets an answer.
    const user = userEvent.setup({ applyAccept: false });
    await screen.findByRole("button", { name: /First model/ });
    await user.upload(picker(container), new File([new Uint8Array([1, 2, 3])], "backup.zip", { type: "application/zip" }));
    expect(await screen.findByText("The assistant can't read this kind of file. Try a photo, a PDF, a spreadsheet or a document.")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Attachments" })).not.toBeInTheDocument();
  });

  it("needs a model that reads documents, unless it is an image", async () => {
    const models = [
      { id: "openai/first", name: "First model", documents: false },
      { id: "openai/second", name: "Second model", documents: true },
    ];
    mockServer({ models });
    const { container } = renderWithApp(<AssistantDock />);
    const user = userEvent.setup({ applyAccept: false });
    await screen.findByRole("button", { name: /First model/ });
    const input = picker(container);
    expect(input.accept).toBe("image/*");
    await user.upload(input, new File([new Uint8Array([1, 2, 3])], "bookings.xlsx", { type: XLSX }));
    expect(await screen.findByText("This model only reads images.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /First model/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: "Second model" }));
    await user.upload(input, new File([new Uint8Array([1, 2, 3])], "bookings.xlsx", { type: XLSX }));
    await screen.findByRole("button", { name: "Remove bookings.xlsx" });
    // With a document in hand, the model that cannot read it is no longer a choice.
    await user.click(screen.getByRole("button", { name: /Second model/ }));
    expect(await screen.findByRole("menuitemradio", { name: "First model" })).toHaveAttribute("aria-disabled", "true");
  });

  it("that the assistant could not read is named, with what to try, and leaves the conversation", async () => {
    const REFUSED: Chunk[] = [{ type: "start", messageId: "m1" }, { type: "error", errorText: "assistant_file_refused" }];
    const ANSWER: Chunk[] = [
      { type: "start", messageId: "m2" },
      { type: "start-step" },
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", delta: "Two reservations tonight." },
      { type: "text-end", id: "t1" },
      { type: "finish-step" },
      { type: "finish", finishReason: "stop" },
    ];
    const { chats } = mockServer({ answers: [REFUSED, ANSWER] });
    const { container } = renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /First model/ });
    await user.upload(picker(container), new File([new Uint8Array([1, 2, 3])], "bookings.xlsx", { type: XLSX }));
    await screen.findByRole("button", { name: "Remove bookings.xlsx" });
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "Enter these{Enter}");

    const alert = await screen.findByRole("alert");
    await waitFor(() => expect(alert).toHaveTextContent("The assistant couldn't read bookings.xlsx. Try a photo, a PDF or paste the text."));
    // The same file would end the same way, so there is nothing to press: the person sends something else.
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByText("Attachment: bookings.xlsx")).not.toBeInTheDocument();
    expect(screen.getByText("Enter these")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "Who comes tonight?{Enter}");
    expect(await screen.findByText("Two reservations tonight.")).toBeInTheDocument();
    expect(sentFiles(chats()[0])).toHaveLength(1);
    // The file that could not be read does not ride along with every later message.
    expect(sentFiles(chats()[1])).toEqual([]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("is not blamed for a failure of a message that carried none", async () => {
    mockServer({ answers: [[{ type: "start", messageId: "m1" }, { type: "error", errorText: "assistant_file_refused" }]] });
    renderWithApp(<AssistantDock />);
    await ask("Who comes tonight?");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The assistant couldn't answer.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByText("Who comes tonight?")).toBeInTheDocument();
  });

  it("the server would not take is answered in the same way", async () => {
    const { chats } = mockServer({ refusal: "assistant_attachment_invalid" });
    const { container } = renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: /First model/ });
    await user.upload(picker(container), new File([new Uint8Array([1, 2, 3])], "bookings.xlsx", { type: XLSX }));
    await screen.findByRole("button", { name: "Remove bookings.xlsx" });
    await user.click(screen.getByRole("button", { name: "Send" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Couldn't send the file. Try a photo, a PDF, a spreadsheet or a document, and check its size.");
    // It was the only thing in the message, so the message goes with it.
    await waitFor(() => expect(screen.queryByText("Attachment: bookings.xlsx")).not.toBeInTheDocument());
    expect(within(alert).queryByRole("button")).not.toBeInTheDocument();
    expect(chats()).toHaveLength(1);
  });
});

describe("the seating plan in a chat", () => {
  const planCall = (toolName: string, input: Chunk): Chunk[] => [
    { type: "start", messageId: "m1" },
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: "p1", toolName, input },
    { type: "finish-step" },
    { type: "finish", finishReason: "tool-calls" },
  ];
  const says = (words: string): Chunk[] => [
    { type: "start", messageId: "m1" },
    { type: "start-step" },
    { type: "text-start", id: "t9" },
    { type: "text-delta", id: "t9", delta: words },
    { type: "text-end", id: "t9" },
    { type: "finish-step" },
    { type: "finish", finishReason: "stop" },
  ];
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is run here without asking, and the answer goes on with the result once", async () => {
    const server = mockServer({ answers: [planCall("openSeatingPlan", { date: "2030-05-10" }), says("Everything fits.")] });
    renderWithApp(<AssistantDock />);
    await ask("plan the tenth of May");
    expect(await screen.findByText("Everything fits.")).toBeInTheDocument();
    expect(screen.getByText("Opened the seating plan")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(window.location.search).toBe("?plan=2030-05-10");
    expect(server.chats()).toHaveLength(2);
    expect(sentCall(server.chats()[1], "p1")).toMatchObject({ state: "output-available", output: { ok: true, parties: 1, toSettle: 0 } });
    expect(JSON.stringify(server.chats()[1]?.body)).not.toContain("patel@example.com");
  });

  it("tells the assistant why a call could not be followed", async () => {
    const server = mockServer({ answers: [planCall("readSeatingPlan", {}), says("Which day?")] });
    renderWithApp(<AssistantDock />);
    await ask("does it fit?");
    expect(await screen.findByText("Which day?")).toBeInTheDocument();
    expect(sentCall(server.chats()[1], "p1")).toMatchObject({ output: { ok: false, code: "no_plan_is_open" } });
    expect(screen.getByText("Couldn't do that in the seating plan")).toBeInTheDocument();
  });
});

describe("a change to several reservations at once", () => {
  const second = { ...reservation, id: "r2", date: "2030-05-11", time: "20:00", partySize: 2, guest: { name: "Sato" } };
  const MANY = proposal("changeManyReservations", { action: "cancel", reservationIds: ["r2", "r1"] });
  const routes = { "GET /reservations/r2": second, "POST /reservations/r2/cancel": { ...second, status: "cancelled" } };
  let restore: number | null = null;
  afterEach(() => {
    if (restore !== null) setUndoWindow(restore);
    restore = null;
  });

  it("moves them all to another day on one card that says where to, and Undo puts each back on its day", async () => {
    const move = proposal("changeManyReservations", { action: "move", date: "2030-05-20", reservationIds: ["r2", "r1"] });
    const changed = [{ id: "r1", previousDate: "2030-05-10" }, { id: "r2", previousDate: "2030-05-11" }];
    const server = mockServer({
      routes: { ...routes, "POST /reservations/r1/modify": reservation, "POST /reservations/r2/modify": second },
      answers: [move, applied({ ok: true, changed, refused: [] })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("move them all to the 20th");

    const card = await screen.findByRole("region", { name: "Move 2 reservations to another day" });
    expect(await within(card).findAllByRole("listitem")).toHaveLength(2);
    expect(within(card).getByText(/^To .*20.* Each keeps its time/)).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("2 reservations moved")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(server.sent.filter((request) => request.path.endsWith("/modify")).map((request) => request.body)).toEqual([{ date: "2030-05-10" }, { date: "2030-05-11" }]));
  });

  it("is one card that lists every one of them, and one approval", async () => {
    const changed = [{ id: "r1", previousStatus: "booked" }];
    const server = mockServer({
      routes,
      answers: [MANY, applied({ ok: true, changed, refused: [{ reservationId: "r2", guestName: "Sato", code: "invalid_transition" }] })],
    });
    restore = setUndoWindow(20);
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel everything in test");

    const card = await screen.findByRole("region", { name: "Cancel 2 reservations" });
    const rows = await within(card).findAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([expect.stringContaining("Patel"), expect.stringContaining("Sato")]);
    expect(within(card).getByText(/a few seconds to undo/)).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("1 reservation cancelled")).toBeInTheDocument();
    expect(screen.getByText("1 reservation stayed as it was: Sato.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    expect(sentCall(server.chats()[1] as Sent, "c1")).toMatchObject({ approval: { approved: true } });
  });

  it("cannot be applied while one of them could not be read", async () => {
    mockServer({ answers: [MANY] });
    renderWithApp(<AssistantDock />);
    await ask("cancel everything in test");
    const card = await screen.findByRole("region", { name: "Cancel 2 reservations" });
    expect(await within(card).findByText(/1 reservation couldn't be loaded/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(within(card).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("is undone as far as it can be, and the next Undo takes only the rest", async () => {
    const changed = ["r1", "r2"].map((id) => ({ id, previousStatus: "booked" }));
    const server = mockServer({
      routes: { "GET /reservations/r2": { ...second, status: "seated" }, "POST /reservations/r1/status": reservation },
      answers: [proposal("changeManyReservations", { action: "seated", reservationIds: ["r1", "r2"] }), applied({ ok: true, changed, refused: [] })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("seat them all");
    const card = await screen.findByRole("region", { name: "Seat 2 parties" });
    await within(card).findByText("Sato");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("1 of 2 undone. The rest stayed as they are.")).toBeInTheDocument();
    const tries = (id: string) => server.sent.filter((request) => request.path.endsWith(`/${id}/status`)).length;
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    await waitFor(() => expect(tries("r2")).toBe(2));
    expect(tries("r1")).toBe(1);
  });

  it("says how many could not be cancelled when it was sent on leaving", async () => {
    restore = setUndoWindow(0);
    mockServer({ routes: { "GET /reservations/r2": second }, answers: [MANY] });
    const { unmount } = renderWithApp(<AssistantDock />);
    const user = await ask("cancel everything in test");
    const card = await screen.findByRole("region", { name: "Cancel 2 reservations" });
    await within(card).findByText("Sato");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("None are cancelled yet. Undo to keep them.");
    const error = vi.spyOn(toast, "error");
    unmount();
    await waitFor(() => expect(error).toHaveBeenCalledWith("1 of 2 reservations couldn't be cancelled. Check the agenda."));
    error.mockRestore();
  });

  it("is sent through the staff API, each of them, when the conversation goes away while it is held", async () => {
    restore = setUndoWindow(0);
    const server = mockServer({ routes, answers: [MANY] });
    const { unmount } = renderWithApp(<AssistantDock />);
    const user = await ask("cancel everything in test");
    const card = await screen.findByRole("region", { name: "Cancel 2 reservations" });
    await within(card).findByText("Sato");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("None are cancelled yet. Undo to keep them.")).toBeInTheDocument();
    unmount();
    await waitFor(() => expect(server.sent.filter((request) => request.path.endsWith("/cancel")).map((request) => request.path)).toHaveLength(2));
  });

  describe("deleting cancelled ones for good", () => {
    const gone = { ...second, status: "cancelled" };
    const DELETE = proposal("changeManyReservations", { action: "delete", reservationIds: ["r2", "r1"] });
    const deleteRoutes = { "GET /reservations/r1": { ...reservation, status: "no_show" }, "GET /reservations/r2": gone };

    it("is one red card that lists them, is held with Undo first, and cannot be undone once applied", async () => {
      const changed = [{ id: "r1", status: "deleted", previousStatus: "no_show" }, { id: "r2", status: "deleted", previousStatus: "cancelled" }];
      mockServer({ routes: deleteRoutes, answers: [DELETE, applied({ ok: true, changed, refused: [] })] });
      restore = setUndoWindow(20);
      renderWithApp(<AssistantDock />);
      const user = await ask("delete the cancelled ones");

      const card = await screen.findByRole("region", { name: "Delete 2 reservations for good" });
      expect(await within(card).findAllByRole("listitem")).toHaveLength(2);
      expect(within(card).getByText(/a few seconds to undo/)).toBeInTheDocument();
      expect(within(card).getByRole("button", { name: "Apply" })).toHaveAttribute("data-variant", "destructive");
      await user.click(within(card).getByRole("button", { name: "Apply" }));

      expect(await screen.findByText("2 reservations deleted")).toBeInTheDocument();
      expect(screen.getByText("Final. A deleted reservation can't be brought back.")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    });

    it("is sent through the staff API, one delete each, when the conversation goes away while it is held", async () => {
      restore = setUndoWindow(0);
      const server = mockServer({ routes: { ...deleteRoutes, "DELETE /reservations/r1": { id: "r1", version: 3 }, "DELETE /reservations/r2": { id: "r2", version: 3 } }, answers: [DELETE] });
      const { unmount } = renderWithApp(<AssistantDock />);
      const user = await ask("delete the cancelled ones");
      const card = await screen.findByRole("region", { name: "Delete 2 reservations for good" });
      await within(card).findByText("Sato");
      await user.click(within(card).getByRole("button", { name: "Apply" }));
      expect(await screen.findByText("None are deleted yet. Undo to keep them.")).toBeInTheDocument();
      expect(screen.getByText("Deleting in a moment…")).toBeInTheDocument();
      unmount();
      await waitFor(() =>
        expect(server.sent.filter((request) => request.method === "DELETE").map((request) => request.path).sort()).toEqual([
          `/v1/venues/${VENUE}/reservations/r1`,
          `/v1/venues/${VENUE}/reservations/r2`,
        ]),
      );
    });
  });
});

/** Two changes of one step: each has an approval of its own. */
const both = (first: [string, Chunk], second: [string, Chunk]): Chunk[] => [
  { type: "start", messageId: "m1" },
  { type: "start-step" },
  ...[first, second].flatMap(([toolName, input], index) => [
    { type: "tool-input-available", toolCallId: `c${index + 1}`, toolName, input },
    { type: "tool-approval-request", approvalId: `a${index + 1}`, toolCallId: `c${index + 1}` },
  ]),
  { type: "finish-step" },
  { type: "finish", finishReason: "tool-calls" },
];
/** The answer that goes on from a step, in the message that holds it. */
const GOES_ON = ANSWER.map((part) => (part.messageId ? { ...part, messageId: "m1" } : part));
const CANCEL_AND_MOVE = both(["cancelReservation", { reservationId: "r1" }], ["modifyReservation", { reservationId: "r1", tables: ["T5"] }]);

describe("a held change and the rest of its step", () => {
  let restore: number | null = null;
  afterEach(() => {
    if (restore !== null) setUndoWindow(restore);
    restore = null;
  });
  const cancels = (sent: Sent[]) => sent.filter((request) => request.path.endsWith("/r1/cancel"));

  it("is made when its window closes, also while another change waits, and the chat goes on with both answers", async () => {
    restore = setUndoWindow(20);
    const server = mockServer({ answers: [CANCEL_AND_MOVE, GOES_ON] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel and move them");
    await user.click(within(await screen.findByRole("region", { name: "Cancel reservation" })).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Reservation cancelled")).toBeInTheDocument();
    expect(cancels(server.sent)).toHaveLength(1);
    expect(server.chats()).toHaveLength(1);
    await user.click(within(screen.getByRole("region", { name: "Move to another table" })).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1] as Sent, "c1")).toMatchObject({ state: "output-available", output: { ok: true } });
    expect(sentCall(server.chats()[1] as Sent, "c2")).toMatchObject({ approval: { approved: false } });
    expect(cancels(server.sent)).toHaveLength(1);
  });

  it("is not offered again on a page the browser kept after it was left", async () => {
    restore = setUndoWindow(0);
    const server = mockServer({ answers: [CANCEL, GOES_ON] });
    renderWithApp(<AssistantDock />);
    const user = await ask("cancel Patel");
    const card = await screen.findByRole("region", { name: "Cancel reservation" });
    await within(card).findByText("Patel");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await screen.findByText("Cancelling in a moment…");
    act(() => void window.dispatchEvent(new Event("pagehide")));
    expect(await screen.findByText("Reservation cancelled")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(cancels(server.sent)).toHaveLength(1);
  });

  it("cannot be applied with the others before every card has shown what it would do", async () => {
    mockServer({ answers: [both(["cancelReservation", { reservationId: "gone" }], ["modifyReservation", { reservationId: "r1", tables: ["T5"] }])] });
    renderWithApp(<AssistantDock />);
    await ask("cancel and move");
    const move = await screen.findByRole("region", { name: "Move to another table" });
    await waitFor(() => expect(within(move).getByRole("button", { name: "Apply" })).toBeEnabled());
    const cancel = screen.getByRole("region", { name: "Cancel reservation" });
    expect(await within(cancel).findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Apply all (2)" })).toBeDisabled();
  });
});

describe("a change approved while the rest of its step waits", () => {
  const TWO_MOVES = both(["modifyReservation", { reservationId: "r1", tables: ["T5"] }], ["modifyReservation", { reservationId: "r1", partySize: 6 }]);
  const FIRST_APPLIED_SECOND_DISMISSED: Chunk[] = [
    { type: "start", messageId: "m1" },
    { type: "tool-output-available", toolCallId: "c1", output: { ok: true, reservation: { id: "r1", time: "19:00", partySize: 4, guestName: "Patel", tables: [{ id: "t5", name: "T5" }] } }, dynamic: false },
    { type: "tool-output-denied", toolCallId: "c2" },
    { type: "finish", finishReason: "stop" },
  ];

  it("says it is approved, and lets the person write on: it is applied first, the rest dismissed, then the message", async () => {
    const server = mockServer({ answers: [TWO_MOVES, FIRST_APPLIED_SECOND_DISMISSED, ANSWER] });
    renderWithApp(<AssistantDock />);
    const user = await ask("move Patel and make it 6");
    const [first] = await screen.findAllByRole("region");
    await waitFor(() => expect(within(first).getByRole("button", { name: "Apply" })).toBeEnabled());
    await user.click(within(first).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Approved")).toBeInTheDocument();
    expect(screen.getByText("Applies once you've decided the rest.")).toBeInTheDocument();
    expect(server.chats()).toHaveLength(1);

    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "anyone else tonight?{Enter}");
    await waitFor(() => expect(server.chats()).toHaveLength(3));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ state: "approval-responded", approval: { approved: true } });
    expect(sentCall(server.chats()[1], "c2")).toMatchObject({ state: "approval-responded", approval: { approved: false } });
    const last = server.chats()[2].body as { messages: { role: string; parts: { text?: string }[] }[] };
    expect(last.messages.at(-1)).toMatchObject({ role: "user", parts: [{ type: "text", text: "anyone else tonight?" }] });
    expect(await screen.findByText("Nobody else.")).toBeInTheDocument();
    expect(screen.getByText("Applied")).toBeInTheDocument();
    expect(screen.getByText("Dismissed")).toBeInTheDocument();
  });
});

describe("an approved change whose answer never came", () => {
  it("is not called dismissed when the person writes on: nobody knows yet", async () => {
    const server = mockServer({ answers: [PROPOSAL, [{ type: "start", messageId: "m1" }, { type: "error", errorText: "transient" }], ANSWER] });
    renderWithApp(<AssistantDock />);
    const user = await ask("move the Patel party to T5");
    const card = await screen.findByRole("region", { name: "Move to another table" });
    await within(card).findByText("T1 becomes T5");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("Not finished")).toBeInTheDocument();
    const before = server.chats().length;
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "did it work?{Enter}");
    await waitFor(() => expect(server.chats().length).toBeGreaterThan(before));
    expect(sentCall(server.chats().at(-1) as Sent, "c1")).toMatchObject({ state: "output-error", errorText: expect.stringContaining("may or may not") });
    expect(await screen.findByText("This change may have been applied. Check before you make it again.")).toBeInTheDocument();
    expect(screen.queryByText("Dismissed")).not.toBeInTheDocument();
  });
});

describe("a change to the restaurant", () => {
  it("shows whose access goes, by the address the assistant never sees, and what else stops", async () => {
    const ana = { userId: "u1", name: "Ana", email: "ana@example.com", role: "write" };
    const server = mockServer({
      role: "admin",
      routes: { "GET /members": { members: [ana] }, "GET /v1/account": { account: { userId: "u1", isCreator: false } } },
      answers: [both(["removeMember", { userId: "u1" }], ["updateOnlineBooking", { maxPartySize: 6 }])],
    });
    renderWithApp(<AssistantDock />);
    await ask("remove Ana");
    const card = await screen.findByRole("region", { name: "Remove from the team" });
    expect(await within(card).findByText("You")).toBeInTheDocument();
    expect(within(card).getByText(/^ana@example.com loses access .* API keys they created for it stop working/)).toBeInTheDocument();
    // The team was read. What online booking is set to was not, so that card has nothing to show yet.
    const online = screen.getByRole("region", { name: "Change online booking" });
    expect(await within(online).findByRole("button", { name: "Try again" })).toBeInTheDocument();
    expect(within(online).getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(JSON.stringify(server.chats()[0]?.body)).not.toContain("ana@example.com");
  });

  it("shows the setting before and after in the words of Settings, and Undo puts it back", async () => {
    const server = mockServer({
      role: "admin",
      routes: { "GET /config": { leadTimeMinutes: 60, blockedDates: [] }, "PUT /config": {} },
      answers: [
        proposal("updateBookingRules", { leadTimeMinutes: 30, blockedDates: [{ from: "2030-12-25", to: "2030-12-25" }] }),
        applied({ ok: true, before: { leadTimeMinutes: 60, blockedDates: [] }, now: { leadTimeMinutes: 30 } }),
      ],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("close on Christmas Day");

    const card = await screen.findByRole("region", { name: "Change booking rules" });
    expect(await within(card).findByText("60 min becomes 30 min")).toBeInTheDocument();
    expect(within(card).getByText("Minimum notice")).toBeInTheDocument();
    expect(within(card).getByText("Closes on").parentElement).toHaveTextContent("Dec 25");
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Booking rules saved")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone")).toBeInTheDocument();
    expect(server.sent.find((request) => request.method === "PUT")?.body).toEqual({ leadTimeMinutes: 60, blockedDates: [] });
  });

  it("has nothing to apply when it is already like that", async () => {
    const hours = { name: "test", openStart: "12:00", openEnd: "15:00", days: [1, 2, 3, 4, 5, 6, 7] };
    mockServer({ role: "admin", routes: { "GET /services": { services: [hours] } }, answers: [proposal("saveOpeningHours", { name: "Test", openEnd: "15:00" })] });
    renderWithApp(<AssistantDock />);
    await ask("test closes at three");
    const card = await screen.findByRole("region", { name: "Save opening hours" });
    expect(await within(card).findByText("Nothing to change. It's already like this.")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("says which reservations removed hours leave behind, and why a table cannot go", async () => {
    const hours = { name: "test", openStart: "12:00", openEnd: "15:00", days: [1] };
    mockServer({
      role: "admin",
      routes: { "GET /services": { services: [hours] } },
      answers: [
        proposal("removeOpeningHours", { name: "test" }),
        applied({ ok: true, before: hours, reservationsStillBooked: 3 }),
        renamed(proposal("removeTable", { table: "T1" }), "c2", "m2"),
        renamed(applied({ ok: false, code: "table_in_use", reservations: 2, nextDate: "2030-05-10" }), "c2", "m2"),
      ],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("remove test");
    await user.click(within(await screen.findByRole("region", { name: "Remove opening hours" })).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("3 upcoming reservations made in these hours are still booked.")).toBeInTheDocument();
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "remove T1{Enter}");
    const card = await screen.findByRole("region", { name: "Remove table" });
    await waitFor(() => expect(within(card).getByRole("button", { name: "Apply" })).toBeEnabled());
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText(/This table has 2 reservations, the next on/)).toBeInTheDocument();
  });
});

const OPEN_ONLINE = {
  method: "PUT",
  path: "/online-booking",
  body: { enabled: true, weekdays: [5, 6], theme: { font: "serif" }, privacyNoticeUrl: null },
  summary: "Turn online booking on for Fridays and Saturdays.",
};

describe("a change made through the app's general tool", () => {
  it("lists every request of a change that makes several, on one card with one approval", async () => {
    const closed = (date: string) => ({ method: "POST", path: "/closed-dates", body: { date } });
    const requests = [...["2030-12-24", "2030-12-25", "2030-12-26", "2030-12-27", "2030-12-28", "2030-12-29"].map(closed), { method: "DELETE", path: "/closed-dates/c7" }];
    const server = mockServer({ role: "admin", answers: [proposal("changeApp", { requests, summary: "Close for the holidays." }), applied({ ok: true, done: 7, refused: 0 })] });
    renderWithApp(<AssistantDock />);
    const user = await ask("close for the holidays");

    const card = await screen.findByRole("region", { name: "Change in the app" });
    expect(within(card).getByText("7 changes, made in this order:")).toBeInTheDocument();
    expect(within(card).getAllByRole("listitem")).toHaveLength(5);
    await user.click(within(card).getByRole("button", { name: "Show all 7 changes" }));
    expect(within(card).getAllByRole("listitem")).toHaveLength(7);
    expect(within(card).getByText("Remove Closed dates › c7")).toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(await screen.findByText("Applied")).toBeInTheDocument();
  });

  it("shows the assistant's sentence and exactly what will be saved, and its way back is asking the assistant", async () => {
    const server = mockServer({ role: "admin", answers: [proposal("changeApp", OPEN_ONLINE), applied({ ok: true, data: { enabled: true } }), [{ type: "start", messageId: "m2" }, { type: "start-step" }, { type: "text-start", id: "t2" }, { type: "text-delta", id: "t2", delta: "Here is the reverse." }, { type: "text-end", id: "t2" }, { type: "finish-step" }, { type: "finish", finishReason: "stop" }]] });
    renderWithApp(<AssistantDock />);
    const user = await ask("open online booking on weekends");

    const card = await screen.findByRole("region", { name: "Change in the app" });
    expect(within(card).getByText("Turn online booking on for Fridays and Saturdays.")).toBeInTheDocument();
    expect(within(card).getByText("Where").parentElement).toHaveTextContent("Online booking");
    expect(within(card).getByText("Enabled").parentElement).toHaveTextContent("Yes");
    expect(within(card).getByText("Weekdays").parentElement).toHaveTextContent("5, 6");
    expect(within(card).getByText("Theme › font").parentElement).toHaveTextContent("serif");
    expect(within(card).getByText("Privacy notice url").parentElement).toHaveTextContent("None");
    expect(within(card).getByText("No one-tap Undo here. Afterwards you can ask the assistant to reverse it.")).toBeInTheDocument();
    // Nothing is sent before the person decides.
    expect(server.sent.filter((request) => request.method === "PUT")).toHaveLength(0);
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    await waitFor(() => expect(server.chats()).toHaveLength(2));
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ type: "tool-changeApp", approval: { approved: true } });
    expect(await screen.findByText("Applied")).toBeInTheDocument();
    expect(screen.getByText("Turn online booking on for Fridays and Saturdays.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument();
    // The way back is a request to the assistant, said in the person's name.
    await user.click(screen.getByRole("button", { name: "Ask to reverse" }));
    await waitFor(() => expect(server.chats()).toHaveLength(3));
    expect(JSON.stringify(server.chats()[2])).toContain("Reverse this change: “Turn online booking on for Fridays and Saturdays.”");
  });

  it("is dismissed without anything sent", async () => {
    const server = mockServer({ role: "admin", answers: [proposal("changeApp", OPEN_ONLINE), DENIED] });
    renderWithApp(<AssistantDock />);
    const user = await ask("open online booking on weekends");
    await user.click(within(await screen.findByRole("region", { name: "Change in the app" })).getByRole("button", { name: "Dismiss" }));

    expect(await screen.findByText("Dismissed")).toBeInTheDocument();
    expect(sentCall(server.chats()[1], "c1")).toMatchObject({ approval: { approved: false } });
    expect(server.sent.filter((request) => request.method === "PUT")).toHaveLength(0);
  });

  it("says why it could not be made, and names a removal as one", async () => {
    const removal = { method: "DELETE", path: "/blocklist/b1", summary: "Unblock the guest." };
    mockServer({
      role: "write",
      answers: [
        proposal("changeApp", OPEN_ONLINE),
        applied({ ok: false, code: "only_on_screen" }),
        renamed(proposal("changeApp", removal), "c2", "m2"),
        renamed(applied({ ok: false, code: "forbidden" }), "c2", "m2"),
      ],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("open online booking on weekends");
    await user.click(within(await screen.findByRole("region", { name: "Change in the app" })).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("This is done on its own screen in the app. Open it there.")).toBeInTheDocument();

    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "unblock her{Enter}");
    const card = await screen.findByRole("region", { name: "Remove something in the app" });
    expect(within(card).getByText("Where").parentElement).toHaveTextContent("Blocklist › b1");
    await user.click(within(card).getByRole("button", { name: "Apply" }));
    expect(await screen.findByText("You don't have permission to do this. Ask an admin.")).toBeInTheDocument();
  });
});

describe("a change of the floor layouts", () => {
  const NONE = { closed: [], extra: [], joins: [], moved: [] };
  const NORMAL = { layoutId: null, changes: NONE, changed: false, reason: "normal", choiceId: null, scheduleId: null, until: null, by: null, otherwise: null };
  const RAIN = { id: "rain", name: "Rain", changes: { ...NONE, closed: ["t1"] } };
  const PARTIES = [
    { date: "2030-06-01", parties: [{ id: "r1", time: "20:00", guestName: "Sam", partySize: 4, tables: ["t1"] }] },
    { date: "2030-06-02", parties: [{ id: "r2", time: "21:00", guestName: "", partySize: 2, tables: ["t1"] }] },
  ];
  const was = { version: 3, layouts: [RAIN], schedules: [], extraTables: [], choices: [], on: NORMAL, needTable: [], undo: null };
  const choice = { id: "c9", layoutId: null, changes: { ...NONE, closed: ["t1"], joins: [{ tables: ["t5", "x1"], seats: 9 }], extra: ["x1"] }, startsAt: "2020-01-01T10:00:00.000Z", endsAt: null, by: "Ana" };
  const view = {
    ...was,
    version: 4,
    extraTables: [{ id: "x1", name: "Extra 1", seats: 3, zone: "", shape: "round", posX: 0, posY: 0, rotation: 0 }],
    choices: [choice],
    on: { ...NORMAL, changes: choice.changes, changed: true, reason: "choice", choiceId: "c9", by: "Ana", otherwise: { layoutId: null, changed: false } },
    needTable: PARTIES,
    undo: { by: "Ana" },
  };
  const proposed = { ok: true, subject: { kind: "now", choiceId: "c9" }, was, view: { ...view, version: 3 } };
  const PREVIEW = "POST /assistant/layout-preview";
  const input = { version: 3, close: ["T1"], until: "changed" };
  const conflict = (by: string) =>
    new Response(JSON.stringify({ code: "layouts_changed", message: "layouts_changed", retryable: false, details: { by } }), { status: 409, headers: { "Content-Type": "application/json" } });
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("shows what will be true, the tables and who needs another one, then offers Undo and the way to find them a table", async () => {
    const server = mockServer({
      routes: { [PREVIEW]: proposed, "GET /layouts": view, "POST /layouts/undo": { ...was, version: 5 } },
      answers: [proposal("switchLayout", input), applied({ ok: true, subject: proposed.subject, was, view })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("T1 can't be used");

    const card = await screen.findByRole("region", { name: "Change the floor layout" });
    expect(await within(card).findByText("Normal with table changes is on until someone changes it.")).toBeInTheDocument();
    expect(within(card).getByText("Closed").parentElement).toHaveTextContent("T1");
    expect(within(card).getByText("Joined").parentElement).toHaveTextContent("T5 + Extra 1 (9 seats)");
    expect(within(card).getByText("2 parties need a new table")).toBeInTheDocument();
    expect(within(card).getByText("Sat, Jun 1, 2030").parentElement).toHaveTextContent("20:00 · Sam · 4 guests");
    expect(within(card).getByText("Sun, Jun 2, 2030").parentElement).toHaveTextContent("21:00 · Unnamed guest · 2 guests");
    expect(server.sent.find((request) => request.path.endsWith("/layout-preview"))?.body).toEqual({ tool: "switchLayout", input });
    expect(within(card).queryByRole("button", { name: "Find tables" })).not.toBeInTheDocument();
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("Normal with table changes is on until someone changes it.")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone")).toBeInTheDocument();
    expect(server.sent.find((request) => request.path.endsWith("/layouts/undo"))?.body).toEqual({ expectedVersion: 4 });
    expect(screen.queryByRole("button", { name: "Find tables" })).not.toBeInTheDocument();
  });

  it("opens the seating plan of the first day that needs one, and on a phone puts the chat away as a bar", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    mockServer({
      routes: { [PREVIEW]: proposed, "GET /layouts": view },
      answers: [proposal("switchLayout", input), applied({ ok: true, subject: proposed.subject, was, view })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("T1 can't be used");
    const apply = await screen.findByRole("button", { name: "Apply" });
    await waitFor(() => expect(apply).toBeEnabled());
    await user.click(apply);
    await user.click(await screen.findByRole("button", { name: "Find tables" }));
    expect(new URLSearchParams(window.location.search).get("plan")).toBe("2030-06-01");
    // Put away, not closed: the chat goes on and its button brings it back.
    expect(useAssistantStore.getState()).toMatchObject({ open: true, collapsed: true });
  });

  it("cannot be applied once someone else changed the layouts, and says who and what to do", async () => {
    mockServer({
      routes: { [PREVIEW]: { ok: false, code: "layouts_changed", message: "for the model", details: { by: "Luis" } } },
      answers: [proposal("switchLayout", input)],
    });
    renderWithApp(<AssistantDock />);
    await ask("T1 can't be used");
    const card = await screen.findByRole("region", { name: "Change the floor layout" });
    expect(await within(card).findByText("Luis changed the layouts in the meantime, so this can't be applied. Dismiss it and ask again.")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeDisabled();
    expect(screen.queryByText("for the model")).not.toBeInTheDocument();
  });

  it("says that nothing was applied when they changed as it was sent, and why it cannot be undone later", async () => {
    const answers = [proposal("switchLayout", input), applied({ ok: false, code: "layouts_changed", details: { by: "Luis" } })];
    mockServer({ routes: { [PREVIEW]: proposed }, answers });
    const first = renderWithApp(<AssistantDock />);
    let user = await ask("T1 can't be used");
    const press = async () => {
      const apply = await screen.findByRole("button", { name: "Apply" });
      await waitFor(() => expect(apply).toBeEnabled());
      await user.click(apply);
    };
    await press();
    expect(await screen.findByText("Luis changed the layouts in the meantime, so nothing was applied. Check what's there now, then ask again.")).toBeInTheDocument();
    first.unmount();
    forgetChats();

    mockServer({
      routes: { [PREVIEW]: proposed, "GET /layouts": view, "POST /layouts/undo": conflict("Luis") },
      answers: [proposal("switchLayout", input), applied({ ok: true, subject: proposed.subject, was, view })],
    });
    renderWithApp(<AssistantDock />);
    user = await ask("T1 can't be used");
    await press();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Luis changed the layouts after this, so it can't be undone any more.")).toBeInTheDocument();
  });

  it("offers no Undo and no tables to find once a later change replaced it", async () => {
    mockServer({
      routes: { [PREVIEW]: proposed, "GET /layouts": { ...view, version: 6 } },
      answers: [proposal("switchLayout", input), applied({ ok: true, subject: proposed.subject, was, view })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("T1 can't be used");
    const apply = await screen.findByRole("button", { name: "Apply" });
    await waitFor(() => expect(apply).toBeEnabled());
    await user.click(apply);
    expect(await screen.findByText("Applied")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Undo" })).not.toBeInTheDocument());
    expect(screen.queryByRole("button", { name: "Find tables" })).not.toBeInTheDocument();
  });

  it("shows nothing of a call that could not be done, which the assistant puts right by itself", async () => {
    const refused: Chunk[] = [
      { type: "start", messageId: "m1" },
      { type: "start-step" },
      { type: "tool-input-available", toolCallId: "c0", toolName: "switchLayout", input: { version: 3, close: ["T9"] } },
      { type: "tool-output-available", toolCallId: "c0", output: { ok: false, code: "table_not_found", message: "No such table" }, dynamic: false },
      { type: "finish-step" },
    ];
    mockServer({ routes: { [PREVIEW]: proposed }, answers: [[...refused, ...proposal("switchLayout", input).slice(1)]] });
    renderWithApp(<AssistantDock />);
    await ask("T9 can't be used");
    expect(await screen.findByRole("region", { name: "Change the floor layout" })).toBeInTheDocument();
    expect(screen.queryByText("Couldn't apply")).not.toBeInTheDocument();
  });

  describe("the way to the floor from an applied change", () => {
    const later = { ...choice, id: "c10", startsAt: "2030-06-01T08:00:00.000Z", date: "2030-06-01", allDay: true };
    const plannedView = { ...was, version: 4, choices: [later], undo: { by: "Ana" } };
    const plannedSubject = { kind: "planned", choiceId: "c10" };

    async function applyThroughDock(subject: Chunk, after: Chunk) {
      mockServer({
        routes: { [PREVIEW]: { ok: true, subject, was, view: after }, "GET /layouts": after },
        answers: [proposal("switchLayout", input), applied({ ok: true, subject, was, view: after })],
      });
      const goTo = vi.fn();
      renderWithApp(
        <NavigationProvider value={{ goTo, role: "write" }}>
          <AssistantDock />
        </NavigationProvider>,
      );
      const user = await ask("close T1 on the first of June");
      const apply = await screen.findByRole("button", { name: "Apply" });
      await waitFor(() => expect(apply).toBeEnabled());
      await user.click(apply);
      return { goTo, user };
    }

    it("for a later day opens the floor on that day, next to Undo and not instead of it", async () => {
      const { goTo, user } = await applyThroughDock(plannedSubject, plannedView);
      expect(await screen.findByRole("button", { name: "Undo" })).toBeInTheDocument();
      await user.click(await screen.findByRole("button", { name: "See the floor on Sat, Jun 1, 2030" }));
      expect(goTo).toHaveBeenCalledWith("floor", undefined, { date: "2030-06-01", time: null });
    });

    it("for part of a day also opens the floor at the time it starts", async () => {
      const part = { ...later, allDay: false, startsAt: "2030-06-01T17:00:00.000Z", endsAt: "2030-06-01T21:00:00.000Z" };
      const { goTo, user } = await applyThroughDock(plannedSubject, { ...plannedView, choices: [part] });
      await user.click(await screen.findByRole("button", { name: /^See the floor on / }));
      expect(goTo).toHaveBeenCalledWith("floor", undefined, { date: "2030-06-01", time: expect.stringMatching(/^\d\d:\d\d$/) });
    });

    it("for what is on now opens the floor as it is now", async () => {
      const { goTo, user } = await applyThroughDock(proposed.subject, view);
      await user.click(await screen.findByRole("button", { name: "See the floor" }));
      // A day and a time left in the address are taken out, so the floor is the one of now.
      expect(goTo).toHaveBeenCalledWith("floor", undefined, { date: null, time: null });
    });

    it("is not offered for a change that leaves nothing on the floor to see", async () => {
      await applyThroughDock({ kind: "saved", layoutId: "rain" }, view);
      await screen.findByRole("button", { name: "Undo" });
      expect(screen.queryByRole("button", { name: /^See the floor/ })).not.toBeInTheDocument();
    });
  });

  it("shows a layout that changes before and after, when it is on by itself, and which one wins", async () => {
    const terrace = { id: "terrace", name: "Terrace", changes: NONE };
    const always = { id: "s1", layoutId: "terrace", from: null, until: null, days: [1, 2, 3, 4, 5, 6, 7], start: null, end: null };
    const saturdays = { id: "s2", layoutId: "rain", from: null, until: null, days: [6], start: "18:00", end: "23:00" };
    const before = { ...was, layouts: [RAIN, terrace], schedules: [always] };
    const after = { ...before, layouts: [{ ...RAIN, changes: { ...NONE, closed: ["t1", "t5"] } }, terrace], schedules: [saturdays, always] };
    mockServer({ routes: { [PREVIEW]: { ok: true, subject: { kind: "saved", layoutId: "rain" }, was: before, view: after } }, answers: [proposal("saveLayout", { version: 3, layout: "Rain", close: ["T5"] })] });
    renderWithApp(<AssistantDock />);
    await ask("rain also closes T5");
    const card = await screen.findByRole("region", { name: "Change a layout" });
    expect(await within(card).findByText("T1 becomes T1, T5")).toBeInTheDocument();
    expect(within(card).getByText("Rain is saved. Rain will come on by itself: Sat · 18:00 to 23:00.")).toBeInTheDocument();
    // Said once.
    expect(within(card).queryByText("On by itself")).not.toBeInTheDocument();
    expect(within(card).getByText("When both apply, Rain is used instead of Terrace.")).toBeInTheDocument();
  });

  it("speaks Spanish", async () => {
    useUiStore.setState({ locale: "es" });
    try {
      mockServer({
        routes: { [PREVIEW]: proposed, "GET /layouts": view },
        answers: [proposal("switchLayout", input), applied({ ok: true, subject: proposed.subject, was, view })],
      });
      renderWithApp(<AssistantDock />);
      const user = userEvent.setup();
      const box = await screen.findByRole("textbox", { name: "Mensaje para el asistente" });
      await screen.findByRole("button", { name: /First model/ });
      await user.type(box, "no se puede usar la T1{Enter}");
      const card = await screen.findByRole("region", { name: "Cambiar la distribución de la sala" });
      expect(await within(card).findByText("Normal con cambios de mesas está activa hasta que alguien la cambie.")).toBeInTheDocument();
      expect(within(card).getByText("2 grupos necesitan otra mesa")).toBeInTheDocument();
      await user.click(within(card).getByRole("button", { name: "Aplicar" }));
      expect(await screen.findByRole("button", { name: "Deshacer" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Buscar mesas" })).toBeInTheDocument();
    } finally {
      useUiStore.setState({ locale: "en" });
    }
  });
});

describe("a tool that runs here", () => {
  const call = (toolName: string, input: Chunk): Chunk[] => [
    { type: "start", messageId: "m1" },
    { type: "start-step" },
    { type: "tool-input-available", toolCallId: "p1", toolName, input },
    { type: "finish-step" },
    { type: "finish", finishReason: "tool-calls" },
  ];
  // The rest of the same answer, once the result is in.
  const GOES_ON = ANSWER.map((part) => (part.messageId ? { ...part, messageId: "m1" } : part));
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("takes the person to a screen of the app, on the day asked for", async () => {
    const server = mockServer({ answers: [call("openScreen", { screen: "agenda", date: "2030-05-10" }), GOES_ON] });
    const goTo = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "write" }}>
        <AssistantDock />
      </NavigationProvider>,
    );
    await ask("show me the tenth of May");
    expect(await screen.findByText("Opened Agenda")).toBeInTheDocument();
    expect(goTo).toHaveBeenCalledWith("agenda", undefined, { date: "2030-05-10" });
    expect(sentCall(server.chats()[1] as Sent, "p1")).toMatchObject({ output: { ok: true } });
  });

  it("opens the list of days to plan, or the plan of one day when a date comes with it", async () => {
    const server = mockServer({ answers: [call("openScreen", { screen: "plan" }), GOES_ON] });
    const goTo = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "write" }}>
        <AssistantDock />
      </NavigationProvider>,
    );
    await ask("show me the plans");
    expect(await screen.findByText("Opened Plan")).toBeInTheDocument();
    expect(goTo).toHaveBeenCalledWith("plan", undefined, undefined);
    expect(sentCall(server.chats()[1] as Sent, "p1")).toMatchObject({ output: { ok: true } });
  });

  it("opens the plan of the day the assistant names, over the list", async () => {
    mockServer({ answers: [call("openScreen", { screen: "plan", date: "2030-05-10" }), GOES_ON] });
    const goTo = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "write" }}>
        <AssistantDock />
      </NavigationProvider>,
    );
    await ask("plan the tenth of May");
    expect(await screen.findByText("Opened Plan")).toBeInTheDocument();
    expect(goTo).toHaveBeenCalledWith("plan", undefined, { plan: "2030-05-10" });
  });

  it("does not open the plans for someone who can only read", async () => {
    mockServer({ answers: [call("openScreen", { screen: "plan" }), GOES_ON] });
    const goTo = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "read" }}>
        <AssistantDock />
      </NavigationProvider>,
    );
    await ask("show me the plans");
    expect(await screen.findByText("Couldn't open that screen")).toBeInTheDocument();
    expect(goTo).not.toHaveBeenCalled();
  });

  it("does not open the team for someone who may not see it", async () => {
    const server = mockServer({ answers: [call("openScreen", { screen: "team" }), GOES_ON] });
    const goTo = vi.fn();
    renderWithApp(
      <NavigationProvider value={{ goTo, role: "write" }}>
        <AssistantDock />
      </NavigationProvider>,
    );
    await ask("show me the team");
    expect(await screen.findByText("Couldn't open that screen")).toBeInTheDocument();
    expect(goTo).not.toHaveBeenCalled();
    expect(sentCall(server.chats()[1] as Sent, "p1")).toMatchObject({ output: { ok: false, code: "forbidden" } });
  });

  it("keeps the next message back until it has answered, and Stop ends it with nothing changed", async () => {
    const server = mockServer({ answers: [call("openSeatingPlan", { date: "2030-05-10" }), ANSWER] });
    // The day never finishes loading.
    const answer = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation((input, init) =>
      String(input).includes("/reservations/search") ? new Promise<Response>(() => undefined) : (answer?.(input, init) as Promise<Response>),
    );
    renderWithApp(<AssistantDock />);
    const user = await ask("plan the tenth of May");
    await waitFor(() => expect(window.location.search).toBe("?plan=2030-05-10"));
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "and tomorrow?{Enter}");
    expect(server.chats()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Stop" }));
    await user.type(screen.getByRole("textbox", { name: "Message to the assistant" }), "{Enter}");
    expect(await screen.findByText("Nobody else.")).toBeInTheDocument();
    expect(sentCall(server.chats()[1] as Sent, "p1")).toMatchObject({ state: "output-error" });
  });
});

describe("a change of when and where parties sit", () => {
  const PREVIEW = "POST /assistant/changes-preview";
  const input = { changes: [{ reservationId: "r1", time: "19:30" }, { reservationId: "r2", time: "19:30" }] };
  const place = (time: string, tables: string[], partySize = 4) => ({ time, partySize, stayMinutes: 90, tables });
  const rows = [
    { reservationId: "r1", guestName: "Patel", before: place("19:00", ["T1"]), after: place("19:30", ["T5"]) },
    { reservationId: "r2", guestName: "Sato", before: place("19:00", ["T2"], 2), after: place("19:30", ["T2"], 2) },
  ];
  const back = [
    { id: "r1", expectedVersion: 2, time: "19:00", partySize: 4, durationMinutes: 90, zone: "", tables: ["t1"] },
    { id: "r2", expectedVersion: 2, time: "19:00", partySize: 2, durationMinutes: 90, zone: "", tables: ["t2"] },
  ];
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("is one card with each party as it is and as it would be, one approval, and an Undo that puts them all back", async () => {
    const server = mockServer({
      routes: { [PREVIEW]: { ok: true, date: "2030-05-10", rows }, "POST /seating-plan": { changed: [], created: [], cancelled: [] } },
      answers: [proposal("changeReservations", input), applied({ ok: true, date: "2030-05-10", rows, back })],
    });
    renderWithApp(<AssistantDock />);
    const user = await ask("move everyone at 7 to 7:30");

    const card = await screen.findByRole("region", { name: "Change 2 reservations" });
    const list = await within(card).findByRole("list", { name: "What changes for each party" });
    const items = within(list).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("Patel");
    expect(items[0]).toHaveTextContent("Now: 19:00 · 4 guests · T1");
    expect(items[0]).toHaveTextContent("Then: 19:30 · T5");
    // What stays the same is said once, on the side as it is.
    expect(items[1]).toHaveTextContent("Then: 19:30");
    expect(items[1]).not.toHaveTextContent("Then: 19:30 · T2");
    expect(server.sent.find((request) => request.path.endsWith("/changes-preview"))?.body).toEqual({ input });
    await user.click(within(card).getByRole("button", { name: "Apply" }));

    expect(await screen.findByText("2 reservations changed")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Undo" }));
    expect(await screen.findByText("Undone")).toBeInTheDocument();
    expect(server.sent.find((request) => request.path.endsWith("/seating-plan"))?.body).toEqual({ date: "2030-05-10", changes: back, create: [], cancel: [] });
  });

  it("cannot be applied once the day changed so that it no longer works", async () => {
    mockServer({ routes: { [PREVIEW]: { ok: false, code: "cannot_place" } }, answers: [proposal("changeReservations", input)] });
    renderWithApp(<AssistantDock />);
    await ask("move everyone at 7 to 7:30");
    const card = await screen.findByRole("region", { name: "Change 2 reservations" });
    expect(await within(card).findByText(/The day has changed since this was proposed/)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "Apply" })).toBeDisabled();
  });

  it("is no card when it could not be made as asked: the assistant tells the person instead", async () => {
    const refused: Chunk[] = [
      { type: "start", messageId: "m1" },
      { type: "start-step" },
      { type: "tool-input-available", toolCallId: "c1", toolName: "changeReservations", input },
      { type: "tool-output-available", toolCallId: "c1", output: { ok: false, code: "cannot_place", message: "for the model" }, dynamic: false },
      { type: "finish-step" },
      { type: "start-step" },
      { type: "text-start", id: "t1" },
      { type: "text-delta", id: "t1", delta: "Patel can't move: no table is free at 19:30." },
      { type: "text-end", id: "t1" },
      { type: "finish-step" },
      { type: "finish", finishReason: "stop" },
    ];
    mockServer({ answers: [refused] });
    renderWithApp(<AssistantDock />);
    await ask("move everyone at 7 to 7:30");
    expect(await screen.findByText("Patel can't move: no table is free at 19:30.")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Change 2 reservations" })).not.toBeInTheDocument();
  });
});

describe("what the person has on screen", () => {
  afterEach(() => {
    window.history.replaceState(null, "", "/");
    useAssistantStore.setState({ openReservation: null });
  });

  it("goes with each message: the view and its day, the open plan and its unsaved changes, the open reservation", async () => {
    window.history.replaceState(null, "", "/?view=agenda&date=2030-05-10&plan=2030-05-10");
    useAssistantStore.setState({ openReservation: "r1" });
    const server = mockServer({ answers: [[{ type: "start", messageId: "m1" }, { type: "finish", finishReason: "stop" }]] });
    renderWithApp(<AssistantDock />);
    await ask("move this party to 8");
    await waitFor(() => expect(server.chats()).toHaveLength(1));
    const [sent] = server.chats();
    expect((sent?.body as { screen: unknown } | undefined)?.screen).toEqual({
      view: "agenda",
      date: "2030-05-10",
      plan: { date: "2030-05-10", unsavedChanges: 0 },
      reservationId: "r1",
    });
  });
});
