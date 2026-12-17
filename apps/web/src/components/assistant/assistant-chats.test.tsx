import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatEntry, readEverything } from "@/lib/assistant-chat-storage";
import { useChatsStore } from "@/stores/assistant-chats-store";
import { useAssistantStore } from "@/stores/assistant-store";
import { useUiStore } from "@/stores/ui-store";
import { renderWithApp, resetApiMocks } from "@/test/mock-api";
import { AssistantDock } from "./assistant-dock";
import { keptMessages } from "./kept-messages";

const VENUE = "v1";
const CHAT = `/v1/venues/${VENUE}/assistant/chat`;
const MODELS = [{ id: "openai/first", name: "First model", documents: true }];

type Chunk = Record<string, unknown>;

const ANSWER: Chunk[] = [
  { type: "start", messageId: "a1" },
  { type: "start-step" },
  { type: "text-start", id: "t1" },
  { type: "text-delta", id: "t1", delta: "Three parties." },
  { type: "text-end", id: "t1" },
  { type: "finish-step" },
  { type: "finish", finishReason: "stop" },
];

const sse = (chunks: Chunk[]) => `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("")}data: [DONE]\n\n`;
const sseHeaders = { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" };
const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });

/** The staff routes the panel reads, and a chat that answers with `answers` in turn, or is left open when `hang` is set. */
function mockServer({ answers = [ANSWER], hang = false } = {}) {
  const queue = [...answers];
  const chats: { messages: UIMessage[]; id: string }[] = [];
  let open: ReadableStreamDefaultController<Uint8Array> | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = String(input).split("?")[0];
      if (init?.method === "POST" && path === CHAT) {
        chats.push(JSON.parse(String(init.body)));
        if (!hang) return new Response(sse(queue.shift() ?? []), { headers: sseHeaders });
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            open = controller;
            controller.enqueue(new TextEncoder().encode(sse([{ type: "start", messageId: "a1" }]).replace("data: [DONE]\n\n", "")));
          },
        });
        return new Response(body, { headers: sseHeaders });
      }
      const answered: Record<string, unknown> = {
        "/v1/venues": { venues: [{ id: VENUE, name: "Casa Uno", timezone: "Europe/Madrid", enabled: true, role: "write" }] },
        [`/v1/venues/${VENUE}/assistant`]: { enabled: true },
        [`/v1/venues/${VENUE}/assistant/models`]: { models: MODELS, defaultModel: MODELS[0].id, maxAttachmentBytes: 8 * 1024 * 1024 },
      };
      return path in answered ? json(answered[path]) : new Response(JSON.stringify({ code: "not_found" }), { status: 404 });
    }),
  );
  return { chats, finish: () => open?.close() };
}

const narrow = () => vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));

const said = (text: string): UIMessage[] => [
  { id: `u-${text}`, role: "user", parts: [{ type: "text", text }] },
  { id: `a-${text}`, role: "assistant", parts: [{ type: "text", text: `Answer to ${text}` }] },
];

/** What a page that was open before leaves in the browser, and what a new page then reads. */
function keepEarlier(id: string, messages: UIMessage[], updatedAt: number, venueId = VENUE) {
  const chat = { id, venueId, createdAt: updatedAt, updatedAt, messages: keptMessages(messages) };
  localStorage.setItem(chatEntry(id), JSON.stringify(chat));
}

/** A new page: the store reads what the browser holds. */
const reload = () => useChatsStore.setState({ ...readEverything(), unsaved: false });
const forgetChats = () => {
  localStorage.clear();
  useChatsStore.setState({ chats: {}, open: {}, unsaved: false });
};

async function ask(text: string) {
  const user = userEvent.setup();
  await screen.findByRole("option", { name: "First model" });
  await user.type(await screen.findByRole("textbox", { name: "Message to the assistant" }), `${text}{Enter}`);
  return user;
}

beforeEach(() => {
  useUiStore.setState({ venueId: VENUE, timeFormat: "24h" });
  useAssistantStore.setState({ open: true, collapsed: false, model: undefined });
});

afterEach(() => {
  resetApiMocks();
  useAssistantStore.setState({ open: false, collapsed: false, model: undefined });
  forgetChats();
});

describe("a conversation kept in this browser", () => {
  it("is shown again after a reload, with nothing sent for it", async () => {
    const server = mockServer();
    const first = renderWithApp(<AssistantDock />);
    await ask("who is arriving?");
    expect(await screen.findByText("Three parties.")).toBeInTheDocument();
    await waitFor(() => expect(Object.values(readEverything().chats)).toHaveLength(1));
    first.unmount();

    reload();
    renderWithApp(<AssistantDock />);

    expect(await screen.findByText("Three parties.")).toBeInTheDocument();
    expect(screen.getByText("who is arriving?")).toBeInTheDocument();
    await screen.findByRole("option", { name: "First model" });
    expect(server.chats).toHaveLength(1);
  });

  it("goes on from where it was: the next message carries what was said before", async () => {
    keepEarlier("old", said("tables for tonight"), Date.now());
    useChatsStore.setState({ ...readEverything(), open: { [VENUE]: "old" } });
    const server = mockServer();
    renderWithApp(<AssistantDock />);

    await screen.findByText("Answer to tables for tonight");
    await ask("and tomorrow?");

    await waitFor(() => expect(server.chats).toHaveLength(1));
    expect(server.chats[0].id).toBe("old");
    expect(server.chats[0].messages.map((message) => message.parts[0])).toMatchObject([
      { text: "tables for tonight" },
      { text: "Answer to tables for tonight" },
      { text: "and tomorrow?" },
    ]);
  });

  it("restores a change that waited for the person as dismissed, and a call that was running as ended", async () => {
    const waiting: UIMessage[] = [
      { id: "u1", role: "user", parts: [{ type: "text", text: "move Patel to T5" }] },
      {
        id: "a1",
        role: "assistant",
        parts: [
          { type: "tool-listTables", toolCallId: "c0", state: "input-available", input: {} },
          {
            type: "tool-modifyReservation",
            toolCallId: "c1",
            state: "approval-requested",
            input: { reservationId: "r1", tables: ["T5"] },
            approval: { id: "a1" },
          },
        ],
      } as UIMessage,
    ];
    keepEarlier("old", waiting, Date.now());
    useChatsStore.setState({ ...readEverything(), open: { [VENUE]: "old" } });
    const server = mockServer();
    renderWithApp(<AssistantDock />);

    expect(await screen.findByText("Dismissed")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Apply" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("assistant-waiting")).not.toBeInTheDocument();
    // Nothing is running, so nothing goes on by itself.
    await screen.findByRole("option", { name: "First model" });
    expect(screen.queryByText("Thinking…")).not.toBeInTheDocument();
    expect(server.chats).toHaveLength(0);
  });

  it("never writes the bytes of an attached file", async () => {
    const withFile: UIMessage[] = [
      {
        id: "u1",
        role: "user",
        parts: [
          { type: "file", mediaType: "application/pdf", filename: "bookings.pdf", url: `data:application/pdf;base64,${"QUJD".repeat(500)}` },
          { type: "text", text: "read this" },
        ],
      },
    ];
    // Kept the way the panel keeps what it is given, by a conversation that has the file in memory.
    useChatsStore.getState().save(VENUE, "c1", keptMessages(withFile));

    const written = localStorage.getItem(chatEntry("c1")) ?? "";
    expect(written).toContain("bookings.pdf");
    expect(written).not.toContain("QUJD");
    reload();
    mockServer();
    useChatsStore.setState({ open: { [VENUE]: "c1" } });
    renderWithApp(<AssistantDock />);
    // The thread still shows that a file was sent.
    expect(await screen.findByText("Attachment: bookings.pdf")).toBeInTheDocument();
  });

  it("is told plainly when the browser has no room, and works on in this page", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    mockServer();
    renderWithApp(<AssistantDock />);

    await ask("who is arriving?");

    expect(await screen.findByText("Three parties.")).toBeInTheDocument();
    expect(screen.getByText("There's no room left on this device to keep chats. This one stays while this page is open.")).toBeInTheDocument();
    vi.restoreAllMocks();
  });
});

describe("earlier chats", () => {
  beforeEach(() => {
    const now = Date.now();
    keepEarlier("lunch", said("book lunch for 6"), now - 3 * 60 * 60 * 1000);
    keepEarlier("tables", said("which tables are free?"), now - 10 * 60 * 1000);
    keepEarlier("elsewhere", said("another restaurant"), now, "v2");
    keepEarlier("current", said("the one in use"), now);
    useChatsStore.setState({ ...readEverything(), open: { [VENUE]: "current" } });
    mockServer();
  });

  it("lists those of this restaurant but the open one, newest first, each with its first request and when it was used", async () => {
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Earlier chats" }));

    const rows = await screen.findAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByText("which tables are free?")).toBeInTheDocument();
    expect(within(rows[0]).getByText("10 min ago")).toBeInTheDocument();
    expect(within(rows[1]).getByText("book lunch for 6")).toBeInTheDocument();
    expect(within(rows[1]).getByText("3 h ago")).toBeInTheDocument();
    expect(screen.queryByText("another restaurant")).not.toBeInTheDocument();
    expect(screen.getByText(/stay on this device/)).toBeInTheDocument();
  });

  it("opens one to go on with it, and the open one joins the list", async () => {
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Earlier chats" }));

    await user.click(await screen.findByRole("button", { name: "Continue: book lunch for 6" }));

    expect(await screen.findByText("Answer to book lunch for 6")).toBeInTheDocument();
    expect(screen.queryByText("Answer to the one in use")).not.toBeInTheDocument();
    expect(useChatsStore.getState().open[VENUE]).toBe("lunch");
    await user.click(screen.getByRole("button", { name: "Earlier chats" }));
    expect(within(await screen.findByRole("list")).getByText("the one in use")).toBeInTheDocument();
  });

  it("deletes one after asking, and keeps it when they keep it", async () => {
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Earlier chats" }));

    await user.click(await screen.findByRole("button", { name: "Delete chat: book lunch for 6" }));
    await user.click(await screen.findByRole("button", { name: "Keep" }));
    expect(localStorage.getItem(chatEntry("lunch"))).not.toBeNull();

    await user.click(screen.getByRole("button", { name: "Delete chat: book lunch for 6" }));
    expect(await screen.findByText("Delete this chat?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete chat" }));

    await waitFor(() => expect(screen.queryByText("book lunch for 6")).not.toBeInTheDocument());
    expect(localStorage.getItem(chatEntry("lunch"))).toBeNull();
    expect(screen.getByText("which tables are free?")).toBeInTheDocument();
  });

  it("starts another chat without losing the one that was open", async () => {
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "New chat" }));

    expect(await screen.findByText("What do you need?")).toBeInTheDocument();
    expect(localStorage.getItem(chatEntry("current"))).not.toBeNull();
    await user.click(await screen.findByRole("button", { name: "Earlier chats" }));
    expect(await within(await screen.findByRole("list")).findByText("the one in use")).toBeInTheDocument();
  });

  it("has no control for them while there are none", async () => {
    forgetChats();
    renderWithApp(<AssistantDock />);

    await screen.findByRole("textbox", { name: "Message to the assistant" });
    expect(screen.queryByRole("button", { name: "Earlier chats" })).not.toBeInTheDocument();
  });
});

describe("the assistant on a narrow screen", () => {
  beforeEach(narrow);

  it("is put away as a bar and brought back, with the screen behind it in use meanwhile", async () => {
    mockServer();
    renderWithApp(
      <>
        <button type="button">Behind</button>
        <AssistantDock />
      </>,
    );
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Collapse the assistant" }));

    const bar = await screen.findByTestId("assistant-bar");
    expect(within(bar).getByText("Assistant")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Nothing covers the page, and nothing blocks a tap on it.
    expect(document.body.style.pointerEvents).not.toBe("none");
    await user.click(screen.getByRole("button", { name: "Behind" }));

    await user.click(within(bar).getByRole("button", { name: /Show the chat/ }));
    expect(await screen.findByRole("textbox", { name: "Message to the assistant" })).toBeInTheDocument();
    expect(screen.queryByTestId("assistant-bar")).not.toBeInTheDocument();
  });

  it("says in the bar that it is still answering, and goes back to waiting when it is done", async () => {
    const server = mockServer({ hang: true });
    renderWithApp(<AssistantDock />);
    const user = await ask("who is arriving?");

    await user.click(await screen.findByRole("button", { name: "Collapse the assistant" }));

    expect(await within(await screen.findByTestId("assistant-bar")).findByText("Answering…")).toBeInTheDocument();
    await act(async () => server.finish());
    expect(await within(screen.getByTestId("assistant-bar")).findByText("Tap to go back to the chat")).toBeInTheDocument();
  });

  it("still closes from the bar", async () => {
    mockServer();
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Collapse the assistant" }));

    await user.click(within(await screen.findByTestId("assistant-bar")).getByRole("button", { name: "Close the assistant" }));

    expect(screen.queryByTestId("assistant-bar")).not.toBeInTheDocument();
    expect(useAssistantStore.getState()).toMatchObject({ open: false, collapsed: false });
  });

  it("sits above the seating plan's bar when there is one", async () => {
    mockServer();
    const bar = document.createElement("div");
    bar.dataset.testid = "plan-bar";
    // 100 px of the window, from the bottom, are the plan's bar's.
    bar.getBoundingClientRect = () => ({ top: window.innerHeight - 100 }) as DOMRect;
    document.body.append(bar);
    renderWithApp(<AssistantDock />);
    const user = userEvent.setup();

    await user.click(await screen.findByRole("button", { name: "Collapse the assistant" }));

    expect((await screen.findByTestId("assistant-bar")).style.getPropertyValue("--seating-bar")).toBe("100px");
    bar.remove();
  });
});
