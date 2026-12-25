import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { currentThreadKey, dmThreadKey } from "../lib/directMessages";
import { createSeedWorkspace } from "../seedData";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import {
  changesBetween,
  type NewChange,
  pickShared,
  type SharedData,
  withChange,
} from "../sync/changes";
import type { PersistedHqData } from "../types";
import { whenSaved } from "../updates/whenSaved";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));

describe("changes", () => {
  const seed = () => pickShared(createSeedWorkspace());
  const editChannel = (data: SharedData, edit: object): SharedData => ({
    ...data,
    channels: data.channels.map((c, i) => (i === 0 ? { ...c, ...edit } : c)),
  });

  it("name one item and only what is different about it", () => {
    const before = seed();
    const [first] = before.channels;
    const now = editChannel(before, {
      desc: "New",
      unread: 9,
      memberIds: [...first.memberIds.slice(1), "zoe"],
    });
    expect(changesBetween(before, now)).toEqual([
      {
        collection: "channels",
        key: first.id,
        op: "update",
        set: { desc: "New" },
        lists: { memberIds: { add: ["zoe"], remove: [first.memberIds[0]] } },
      },
    ]);
  });

  it("never take a missing item for a deleted one", () => {
    const before = seed();
    const now = {
      ...before,
      channels: [],
      tasks: [],
      brainDocs: {},
      messages: {},
      dailyNotepads: {},
    };
    expect(changesBetween(before, now)).toEqual([]);
  });

  it("give the same workspace on another device, also when repeated", () => {
    const before = seed();
    const now: SharedData = {
      ...editChannel(before, { name: "renamed", agentIds: [] }),
      companyName: "Acme",
      tasks: [{ ...before.tasks[0], id: "t-new" }, ...before.tasks],
      dailyNotepads: {
        ...before.dailyNotepads,
        sarah: [
          { id: "top", type: "note", text: "First" },
          ...before.dailyNotepads.sarah.map((b, i) =>
            i === 0 ? { ...b, text: "Edited" } : b,
          ),
        ],
      },
    };
    const changes = changesBetween(before, now);
    const once = changes.reduce(withChange, before);
    expect(once).toEqual(now);
    expect(changes.reduce(withChange, once)).toEqual(now);
  });

  it("take a removed person off every list", () => {
    const after = withChange(seed(), {
      collection: "people",
      key: "marcus",
      op: "delete",
    });
    expect(after.people.some((p) => p.id === "marcus")).toBe(false);
    expect(after.channels.flatMap((c) => c.memberIds)).not.toContain("marcus");
  });
});

describe("a shared workspace", () => {
  let server: PersistedHqData;
  let sent: (NewChange & { id: string })[];
  let reachable: boolean;
  let refuse: string | null;
  let signedIn: boolean;
  /** Messages the server got, and how it answers them. */
  let posts: { threadKey: string; message: { id: string; text: string } }[];
  let deletes: string[];
  /** What agents were asked, and when the last one may answer. */
  let asked: { path: string; threadKey: string; messageId: string }[];
  let answers: Promise<void>;
  let postStatus: number;
  const hq = () => useBolsterHqStore.getState();
  const sentChannels = () => sent.filter((c) => c.collection === "channels");

  beforeEach(async () => {
    window.localStorage.clear();
    await hq().resetWorkspaceData();
    server = { ...createSeedWorkspace(), currentUserId: "sarah" };
    sent = [];
    reachable = true;
    refuse = null;
    signedIn = true;
    posts = [];
    deletes = [];
    asked = [];
    answers = Promise.resolve();
    postStatus = 200;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (!reachable) throw new Error("unreachable");
        const path = new URL(url).pathname;
        if (!signedIn)
          return Response.json({ error: "Sign in" }, { status: 401 });
        if (path === "/api/v1/messages") {
          if (postStatus !== 200)
            return Response.json({ error: "No" }, { status: postStatus });
          posts.push(JSON.parse(String(init?.body)));
        }
        if (init?.method === "DELETE") deletes.push(path);
        if (path.endsWith("/answer")) {
          asked.push({ path, ...JSON.parse(String(init?.body)) });
          await answers;
          return Response.json({ done: true, answered: false });
        }
        if (path === "/api/v1/workspace")
          return Response.json({ workspace: structuredClone(server) });
        if (path === "/api/v1/workspace/changes") {
          if (refuse) return Response.json({ error: refuse }, { status: 409 });
          const { change } = JSON.parse(String(init?.body));
          sent.push(change);
          server = { ...server, ...withChange(pickShared(server), change) };
        }
        return Response.json({ ok: true, status: "applied" });
      }),
    );
    useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
    await hq().hydrate();
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    useBolsterHqStore.setState({
      controlPlaneUrl: "",
      isOnline: true,
      serverAuthenticated: false,
    });
  });

  it("keeps a colleague's channel that this device has never seen", async () => {
    server.channels.push({
      ...server.channels[0],
      id: "theirs",
      name: "theirs",
    });
    hq().createChannel("mine", false);
    await vi.waitFor(() => expect(sentChannels()).toHaveLength(1));
    expect(sentChannels()[0]).toMatchObject({ key: "mine", op: "create" });
    expect(server.channels.map((c) => c.id)).toEqual(
      expect.arrayContaining(["theirs", "mine"]),
    );
  });

  it("keeps work done offline and adds it to what others did", async () => {
    hq().setNetworkOnline(false);
    const task = hq().tasks[0];
    hq().renameTask(task.id, "Renamed offline");
    server.tasks = server.tasks.map((t) =>
      t.id === task.id ? { ...t, status: "done", title: "Theirs" } : t,
    );
    await new Promise((r) => setTimeout(r, 220));
    expect(sent).toHaveLength(0);
    // Opened again before the connection is back.
    await hq().hydrate();
    expect(hq().tasks.find((t) => t.id === task.id)).toMatchObject({
      title: "Renamed offline",
      status: "done",
    });
    hq().setNetworkOnline(true);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(server.tasks.find((t) => t.id === task.id)).toMatchObject({
      title: "Renamed offline",
      status: "done",
    });
  });

  it("keeps what is changed while HQ is still opening", async () => {
    const task = hq().tasks[0];
    const opening = hq().hydrate();
    hq().renameTask(task.id, "Renamed early");
    await opening;
    await vi.waitFor(() =>
      expect(server.tasks.find((t) => t.id === task.id)?.title).toBe(
        "Renamed early",
      ),
    );
    expect(hq().tasks.find((t) => t.id === task.id)?.title).toBe(
      "Renamed early",
    );
  });

  it("shows what is really there after a refusal", async () => {
    refuse = "That name is already taken";
    hq().createChannel("taken", true);
    expect(hq().channels.some((c) => c.id === "taken")).toBe(true);
    await vi.waitFor(() =>
      expect(hq().channels.some((c) => c.id === "taken")).toBe(false),
    );
    expect(hq().activeChannelId).not.toBe("taken");
  });

  it("loses nothing when an update restarts HQ", async () => {
    const [task] = hq().tasks;
    hq().renameTask(task.id, "Renamed just now");
    expect(await whenSaved()).toBe(true);
    expect(server.tasks.find((t) => t.id === task.id)?.title).toBe(
      "Renamed just now",
    );

    let arrive = () => {};
    const answer = vi.mocked(fetch).getMockImplementation();
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).endsWith("/api/v1/messages"))
        await new Promise<void>((done) => {
          arrive = done;
        });
      return answer?.(url, init) ?? Response.error();
    });
    void hq().sendText("engineering", "On its way");
    expect(await whenSaved(300)).toBe(false);
    arrive();
    expect(await whenSaved()).toBe(true);
    expect(posts.map((p) => p.message.text)).toEqual(["On its way"]);
  });

  it("sends a new channel before the first message in it", async () => {
    hq().createChannel("fresh", false);
    await hq().sendText("fresh", "Hello");
    const paths = () =>
      vi
        .mocked(fetch)
        .mock.calls.map(
          ([url, init]) => `${init?.method} ${new URL(String(url)).pathname}`,
        )
        .filter((c) => /POST .*(changes|messages)$/.test(c));
    await vi.waitFor(() =>
      expect(paths()).toEqual([
        "POST /api/v1/workspace/changes",
        "POST /api/v1/messages",
      ]),
    );
  });

  it("does not undo others' work when HQ is opened again", async () => {
    const { id } = hq().tasks[0];
    server.tasks = server.tasks.map((t) =>
      t.id === id ? { ...t, title: "Theirs" } : t,
    );
    await hq().hydrate();
    expect(hq().tasks.find((t) => t.id === id)?.title).toBe("Theirs");
    server.tasks = server.tasks.map((t) =>
      t.id === id ? { ...t, title: "Theirs again" } : t,
    );
    await hq().hydrate();
    await hq().hydrate();
    expect(sent).toEqual([]);
    expect(server.tasks.find((t) => t.id === id)?.title).toBe("Theirs again");
  });

  it("never sends one person's message as the next one signed in", async () => {
    const [{ id: channel }] = hq().channels;
    useBolsterHqStore.setState({ serverAuthenticated: true });
    hq().setNetworkOnline(false);
    await hq().sendText(channel, "From Sarah");
    expect(hq().outbox).toHaveLength(1);
    // Marcus signs in on this computer.
    useBolsterHqStore.setState({ isOnline: true });
    server.currentUserId = "marcus";
    await hq().hydrate();
    await hq().flushOutbox();
    expect(hq().currentUserId).toBe("marcus");
    expect(posts).toEqual([]);
    expect(hq().outbox).toEqual([]);
    expect(JSON.stringify(hq().messages)).not.toContain("From Sarah");
    expect(hq().chatDrafts[channel] ?? "").toBe("");
    // It is still there for her.
    server.currentUserId = "sarah";
    await hq().hydrate();
    await vi.waitFor(() =>
      expect(posts.map((p) => p.message.text)).toEqual(["From Sarah"]),
    );
  });

  it("deletes a message everywhere while its agent still answers", async () => {
    const key = hq().channels[0].id;
    let answer = () => {};
    answers = new Promise<void>((r) => {
      answer = r;
    });
    hq().setNetworkOnline(false);
    await hq().sendText(key, "@coder wrong channel");
    const id = hq().messages[key].at(-1)?.id ?? "";
    expect(asked).toEqual([]);
    hq().setNetworkOnline(true);
    await vi.waitFor(() =>
      expect(asked).toMatchObject([{ threadKey: key, messageId: id }]),
    );
    // Nothing else waits until it has answered.
    await vi.waitFor(() => expect(hq().syncingOutbox).toBe(false));
    expect(hq().outbox).toEqual([]);
    hq().deleteMessage(key, id);
    await vi.waitFor(() => expect(deletes).toEqual([`/api/v1/messages/${id}`]));
    answer();
  });

  it("asks an agent that an older version left waiting, without sending again", async () => {
    const key = hq().channels[0].id;
    hq().setNetworkOnline(false);
    await hq().sendText(key, "hello");
    const { payload, ...item } = hq().outbox[0];
    const { asks: _, ...old } = payload as { asks: unknown };
    useBolsterHqStore.setState({
      outbox: [
        {
          ...item,
          payload: { ...old, delivered: true, responderAgentId: "coder" },
        },
      ],
    });
    hq().setNetworkOnline(true);
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    expect(asked[0].path).toBe("/api/v1/agents/coder/answer");
    expect(posts).toEqual([]);
  });

  it("takes a message away with the page it tells about, once that is gone", async () => {
    const [key, [message]] = Object.entries(hq().messages)[0];
    const isThere = () => hq().messages[key].some((m) => m.id === message.id);
    reachable = false;
    await expect(hq().deleteSavedPage(key, message.id)).rejects.toThrow();
    expect(isThere()).toBe(true);
    reachable = true;
    await hq().deleteSavedPage(key, message.id);
    expect(deletes).toEqual([`/api/v1/messages/${message.id}/page`]);
    expect(isThere()).toBe(false);
  });

  it("keeps a chat with an agent under the person who has it", async () => {
    const me = hq().currentUserId;
    const key = dmThreadKey("agent:coder", me);
    expect(key).not.toBe(dmThreadKey("agent:coder", "marcus"));
    // Saved by a version from before chats with agents were someone's own.
    expect(currentThreadKey("dm:agent:coder", me)).toBe(key);
    expect(currentThreadKey(key, "marcus")).toBe(key);
    // The agent answers without being mentioned.
    await hq().sendText(key, "hello");
    await vi.waitFor(() =>
      expect(asked).toMatchObject([
        { path: "/api/v1/agents/coder/answer", threadKey: key },
      ]),
    );
    expect(posts.map((p) => p.threadKey)).toEqual([key]);
  });

  it("adds a person as one change, and leaves nothing when refused", async () => {
    refuse = "That person is already here";
    hq().addPerson({ name: "Benjamin", role: "" });
    const id = hq().people.at(-1)?.id ?? "";
    expect(hq().channels.find((c) => !c.private)?.memberIds).toContain(id);
    await vi.waitFor(() =>
      expect(hq().people.some((p) => p.id === id)).toBe(false),
    );
    refuse = null;
    hq().addPerson({ name: "Benjamin", role: "" });
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 220));
    expect(sent).toEqual([
      expect.objectContaining({ collection: "people", op: "create" }),
    ]);
  });

  it("says so when the session has ended, and sends after signing in", async () => {
    signedIn = false;
    const { id } = hq().tasks[0];
    hq().renameTask(id, "While signed out");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("signed out"),
        expect.anything(),
      ),
    );
    await vi.waitFor(() => expect(hq().unsentChanges).toBe(1));
    signedIn = true;
    await hq().hydrate();
    await vi.waitFor(() =>
      expect(server.tasks.find((t) => t.id === id)?.title).toBe(
        "While signed out",
      ),
    );
    await vi.waitFor(() => expect(hq().unsentChanges).toBe(0));
  });

  it("comes back to live updates that were refused, until the person is out", async () => {
    const streams: { readyState: number; onerror?: () => void }[] = [];
    vi.stubGlobal(
      "EventSource",
      class {
        static CLOSED = 2;
        readyState = 1;
        addEventListener() {}
        close() {}
        constructor() {
          streams.push(this);
        }
      },
    );
    vi.useFakeTimers();
    const refused = async () => {
      const stream = streams.at(-1);
      if (stream) stream.readyState = 2;
      stream?.onerror?.();
      await vi.advanceTimersByTimeAsync(6_000);
    };
    const stop = hq().connectRealtimeEvents();
    // A short break, after which the browser connects by itself.
    streams[0].onerror?.();
    await vi.advanceTimersByTimeAsync(6_000);
    expect(streams).toHaveLength(1);
    // The server restarts behind a proxy.
    await refused();
    expect(streams).toHaveLength(2);
    // They were removed, or signed out somewhere else.
    signedIn = false;
    vi.mocked(toast.error).mockClear();
    await refused();
    expect(streams).toHaveLength(2);
    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("signed out"),
      expect.anything(),
    );
    stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });
});
