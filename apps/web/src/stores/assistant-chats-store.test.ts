import type { UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatEntry, OWNER } from "@/lib/assistant-chat-storage";
import { claimChats, useChatsStore } from "./assistant-chats-store";

const said = (text: string): UIMessage[] => [{ id: "m1", role: "user", parts: [{ type: "text", text }] }];

function reset() {
  localStorage.clear();
  useChatsStore.setState({ chats: {}, open: {}, unsaved: false });
}

beforeEach(reset);
afterEach(() => {
  vi.restoreAllMocks();
  reset();
});

describe("the assistant's conversations in this browser", () => {
  it("are still there for a new page that reads the storage again", async () => {
    useChatsStore.getState().save("v1", "c1", said("who is arriving?"));
    vi.resetModules();

    const { useChatsStore: reloaded } = await import("./assistant-chats-store");

    expect(reloaded.getState().open).toEqual({ v1: "c1" });
    expect(reloaded.getState().chats.c1).toMatchObject({ venueId: "v1", messages: said("who is arriving?") });
  });

  it("write a conversation under its own entry, with nothing but what was said", () => {
    useChatsStore.getState().save("v1", "c1", said("hello"));

    const written = JSON.parse(localStorage.getItem(chatEntry("c1")) ?? "null");
    expect(Object.keys(written).sort()).toEqual(["createdAt", "id", "messages", "updatedAt", "venueId"]);
  });

  it("do not keep one nobody said anything in, and do not write again what is already kept", () => {
    useChatsStore.getState().save("v1", "c1", []);
    expect(localStorage.length).toBe(0);

    useChatsStore.getState().save("v1", "c1", said("hello"));
    const before = useChatsStore.getState().chats.c1;
    useChatsStore.getState().save("v1", "c1", said("hello"));
    expect(useChatsStore.getState().chats.c1).toBe(before);
  });

  it("start another and leave the one that was open in the list", () => {
    useChatsStore.getState().save("v1", "c1", said("first"));

    const next = useChatsStore.getState().start("v1");

    expect(next).not.toBe("c1");
    expect(useChatsStore.getState().open.v1).toBe(next);
    expect(useChatsStore.getState().chats.c1).toBeDefined();
    expect(localStorage.getItem(chatEntry("c1"))).not.toBeNull();
  });

  it("delete one, and an open one is replaced by an empty chat", () => {
    useChatsStore.getState().save("v1", "c1", said("first"));

    useChatsStore.getState().remove("c1");

    expect(useChatsStore.getState().chats.c1).toBeUndefined();
    expect(localStorage.getItem(chatEntry("c1"))).toBeNull();
    expect(useChatsStore.getState().open.v1).not.toBe("c1");
  });

  it("ignore an entry this build cannot read, and remove it", async () => {
    localStorage.setItem(chatEntry("bad"), JSON.stringify({ id: "bad", messages: "nope" }));
    vi.resetModules();

    const { useChatsStore: reloaded } = await import("./assistant-chats-store");

    expect(reloaded.getState().chats).toEqual({});
    expect(localStorage.getItem(chatEntry("bad"))).toBeNull();
  });

  it("say so when the browser keeps nothing, and go on in memory", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });

    useChatsStore.getState().save("v1", "c1", said("hello"));

    expect(useChatsStore.getState().unsaved).toBe(true);
    expect(useChatsStore.getState().chats.c1).toBeDefined();
  });

  it("are forgotten when somebody else signs in, and kept for the same person", () => {
    claimChats("ana");
    useChatsStore.getState().save("v1", "c1", said("hello"));

    claimChats("ana");
    expect(useChatsStore.getState().chats.c1).toBeDefined();

    claimChats("luis");
    expect(useChatsStore.getState().chats).toEqual({});
    expect(localStorage.getItem(chatEntry("c1"))).toBeNull();
    expect(localStorage.getItem(OWNER)).toBe("luis");
  });

  it("follow another tab of the browser that wrote one", () => {
    const other = { id: "c9", venueId: "v1", createdAt: 1, updatedAt: 2, messages: said("from the other tab") };
    localStorage.setItem(chatEntry("c9"), JSON.stringify(other));

    window.dispatchEvent(new StorageEvent("storage", { key: chatEntry("c9") }));
    expect(useChatsStore.getState().chats.c9?.messages).toEqual(other.messages);

    localStorage.removeItem(chatEntry("c9"));
    window.dispatchEvent(new StorageEvent("storage", { key: chatEntry("c9") }));
    expect(useChatsStore.getState().chats.c9).toBeUndefined();
  });
});
