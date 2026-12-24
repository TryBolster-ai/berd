import { Editor } from "@tiptap/core";
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import { AnswerRows } from "../agents/AnswerRows";
import { useAnswers } from "../agents/answers";
import { setConnected } from "../apps/__tests__/connected";
import { ModCard } from "../apps/AppCard";
import { useApps } from "../apps/useApps";
import { ConversationComposer } from "../chat/ConversationComposer";
import { BlobStoreLivePanel } from "../components/Milestone2Panels";
import { SettingsView } from "../components/SettingsView";
import { VaultPanel } from "../components/settings/VaultPanel";
import { editorExtensions } from "../files/editors/page/extensions";
import { AskBox } from "../files/editors/page/features/together/asking/AskBox";
import {
  askFor,
  openAsking,
} from "../files/editors/page/features/together/asking/asking";
import type { OpenPage } from "../files/editors/page/features/types";
import { Reply } from "../files/panels/agent/Reply";
import type { FileChatMessage, HqFile } from "../files/types";
import type { HqMod } from "../mods/types";
import { useBolsterHqStore } from "../store/useBolsterHqStore";
import type { ChatMessage, HqPerson, SettingsSectionId } from "../types";
import type { HqList, Workflow } from "../workflows/types";
import { ListView } from "../workflows/ListView";
import { useWorkflows } from "../workflows/useWorkflows";

/* Pages and panels that cannot do their work without something outside HQ, and the two
   pages of Settings that keep the keys of HQ itself. */

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), message: vi.fn(), error: vi.fn() },
}));
const filesApi = vi.hoisted(() => ({ suggest: vi.fn() }));
vi.mock("../files/api", () => ({ fileApi: filesApi }));

/** What the server was asked to change. */
let sent: { method: string; path: string; body: unknown }[];
/** What it answers to that, and what there is to read, by path. */
let answer: () => Response;
let there: Record<string, unknown>;

const person = (permissions: HqPerson["permissions"]) =>
  useBolsterHqStore.setState({
    serverAuthenticated: true,
    currentUserId: "ada",
    people: [
      { id: "ada", name: "Ada Cole", handle: "@ada", permissions } as HqPerson,
    ],
  });
const refuses = (error: string, status = 403) => {
  answer = () => Response.json({ error }, { status });
};

beforeEach(() => {
  sent = [];
  answer = () => Response.json({ ok: true });
  there = {};
  vi.clearAllMocks();
  vi.stubGlobal("fetch", async (url: string, init: RequestInit = {}) => {
    const { pathname, search } = new URL(url);
    const path = pathname.replace("/api/v1", "");
    if ((init.method ?? "GET") === "GET")
      return Response.json(there[path] ?? {});
    sent.push({
      method: String(init.method),
      path: path + search,
      body: init.body && JSON.parse(String(init.body)),
    });
    return answer();
  });
  useBolsterHqStore.setState({ controlPlaneUrl: "http://hq.test" });
  person(["admin"]);
  setConnected({});
});
afterEach(() => {
  vi.unstubAllGlobals();
  useBolsterHqStore.setState({ controlPlaneUrl: "" });
});

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
const CONNECT_AI = "Connect an AI account";

describe("the vault", () => {
  const secret = (handle: string, provider: string) => ({
    handle,
    label: handle,
    provider,
    scope: "workspace",
    injectMode: "bearer",
    headerName: "Authorization",
    allowedDomains: [],
    rotatedAt: "",
    configured: true,
  });
  beforeEach(() => {
    there["/vault/secrets"] = {
      secrets: [secret("vault://billing", "stripe")],
    };
  });
  const save = async (handle: string, value: string) => {
    const user = userEvent.setup();
    await user.type(
      screen.getByPlaceholderText("vault://handle-name"),
      `${handle}`,
    );
    await user.type(screen.getByPlaceholderText(/^Secret/), value);
    await user.click(button("Encrypt & save to Vault"));
  };

  it("shows what is there to everybody, and the form and Delete to an admin", async () => {
    person([]);
    render(<VaultPanel />);
    expect(await screen.findByText("vault://billing")).toBeInTheDocument();
    expect(screen.getByText(/^Only an admin can/)).toBeInTheDocument();
    noButton("Delete");
    noButton("Encrypt & save to Vault");
    act(() => person(["admin"]));
    expect(button("Delete")).toBeInTheDocument();
    expect(button("Encrypt & save to Vault")).toBeInTheDocument();
  });

  it("says that a secret is removed only when it is", async () => {
    const user = userEvent.setup();
    render(<VaultPanel />);
    await screen.findByText("vault://billing");
    refuses("Only an admin can change keys");
    await user.click(button("Delete"));
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Only an admin can change keys"),
    );
    expect(toast.success).not.toHaveBeenCalled();

    answer = () => Response.json({ ok: true });
    await user.click(button("Delete"));
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Removed vault://billing"),
    );
    expect(sent.at(-1)).toMatchObject({
      method: "DELETE",
      path: "/vault/secrets?handle=vault%3A%2F%2Fbilling",
    });
  });

  it("tells why a secret was not saved, and keeps what was typed", async () => {
    render(<VaultPanel />);
    refuses("Anthropic is connected in Apps now", 409);
    await save("vault://mine", "made-up");
    await vi.waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "Anthropic is connected in Apps now",
      ),
    );
    expect(screen.getByPlaceholderText("vault://handle-name")).toHaveValue(
      "vault://mine",
    );
  });

  it("leaves a renewed secret what it was, and starts the next one afresh", async () => {
    render(<VaultPanel />);
    await screen.findByText("vault://billing");
    await save("billing", "made-up");
    await vi.waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(sent.at(-1)?.body).toMatchObject({
      handle: "billing",
      provider: "stripe",
      secretValue: "made-up",
    });
    await vi.waitFor(() =>
      expect(screen.getByPlaceholderText("vault://handle-name")).toHaveValue(
        "",
      ),
    );
    await save("weather", "made-up");
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.at(-1)?.body).toMatchObject({ provider: "custom" });
  });
});

describe("file storage", () => {
  const status = {
    mode: "local",
    s3Configured: false,
    fixed: false,
    bucket: "(local object store)",
    region: "us-east-1",
    endpoint: "(AWS default)",
    prefix: "bolster-hq/",
    localDir: "",
    blobCount: 0,
    totalBytes: 0,
  };
  const ours = { ...status, mode: "s3", s3Configured: true, bucket: "ours" };
  const open = async (now: object) => {
    there["/blobs/status"] = now;
    render(<BlobStoreLivePanel />);
    await screen.findByText(/object\(s\)/);
  };

  it("is connected on its own page: the bucket and both keys in one go", async () => {
    const user = userEvent.setup();
    await open(status);
    expect(screen.getByLabelText("Bucket")).toHaveValue("");
    await user.type(screen.getByLabelText("Bucket"), "ours");
    await user.type(screen.getByLabelText("Access key ID"), "made-up-id");
    await user.type(screen.getByLabelText("Secret access key"), "made-up-key");
    answer = () => Response.json(ours);
    await user.click(button("Save"));
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Files are kept in ours now"),
    );
    expect(sent).toEqual([
      {
        method: "PUT",
        path: "/blobs/config",
        body: {
          bucket: "ours",
          region: "us-east-1",
          endpoint: "",
          prefix: "bolster-hq/",
          accessKeyId: "made-up-id",
          secretAccessKey: "made-up-key",
        },
      },
    ]);
    // Never shown again, and left alone the next time.
    expect(screen.getByLabelText("Secret access key")).toHaveValue("");
    await user.click(button("Save"));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1].body).not.toHaveProperty("accessKeyId");
    expect(sent[1].body).not.toHaveProperty("secretAccessKey");
  });

  it("says when the keys are missing, and why something was not saved", async () => {
    const user = userEvent.setup();
    await open({ ...status, bucket: "ours" });
    expect(screen.getByText(/keys are missing/)).toBeInTheDocument();
    refuses("The key has a character that cannot be sent. Copy it again.", 400);
    await user.type(screen.getByLabelText("Access key ID"), "made…up");
    await user.click(button("Save"));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Copy it again/);
    expect(screen.getByLabelText("Access key ID")).toHaveValue("made…up");
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("can only be looked at when it is set where the server is started", async () => {
    await open({ ...ours, fixed: true });
    expect(screen.getByLabelText("Bucket")).toHaveValue("ours");
    expect(screen.getByLabelText("Bucket")).toHaveAttribute("readonly");
    expect(screen.queryByLabelText("Access key ID")).toBeNull();
    noButton("Save");
    expect(screen.getByText(/changed there and not here/)).toBeInTheDocument();
  });

  it("can only be looked at by those who are no admin", async () => {
    person([]);
    await open(ours);
    expect(screen.getByLabelText("Bucket")).toHaveAttribute("readonly");
    noButton("Save");
    expect(screen.getByText(/^Only an admin can/)).toBeInTheDocument();
  });

  it("names no bucket that is not there", async () => {
    there["/blobs/status"] = status;
    useBolsterHqStore.setState({ settingsSection: "storage" });
    render(<SettingsView />);
    await screen.findByText(/object\(s\)/);
    expect(screen.queryByText(/s3:\/\//)).toBeNull();
  });
});

describe("a mod among the apps", () => {
  const says = (over: Partial<HqMod>) => {
    const mod = { id: "m1", enabled: true, live: null, paused: null, ...over };
    const { container, unmount } = render(
      <ModCard mod={mod as HqMod} onOpen={() => {}} />,
    );
    const text = container.textContent;
    unmount();
    return text;
  };

  it("needs attention while it cannot work", () => {
    expect(says({ missingKeys: [] })).toMatch(/On$/);
    // An older server says nothing about keys.
    expect(says({})).toMatch(/On$/);
    expect(says({ missingKeys: ["weather"] })).toMatch(/Needs attention$/);
    expect(says({ paused: "It failed too often" })).toMatch(/Needs attention$/);
    expect(says({ enabled: false, missingKeys: ["weather"] })).toMatch(/Off$/);
  });
});

describe("a chat with an agent", () => {
  const OWN = "dm:to-agent:coder:ada";
  const composer = (threadKey: string) =>
    render(
      <ConversationComposer
        threadKey={threadKey}
        channelId={null}
        target="Coder"
        activeVoiceTarget={null}
        onToggleVoice={() => {}}
        onEditLast={() => false}
      />,
    );

  it("asks for an AI account before anybody writes, and a channel does not", () => {
    const { unmount } = composer(OWN);
    expect(button(CONNECT_AI)).toBeInTheDocument();
    act(() => setConnected({ openai: [{}] }));
    noButton(CONNECT_AI);
    unmount();
    setConnected({});
    composer("general");
    noButton(CONNECT_AI);
  });

  it("asks once, also below an answer that failed for it", () => {
    const failed = (threadKey: string) => {
      useBolsterHqStore.setState({
        messages: { [threadKey]: [{ id: "q", text: "Hi" } as ChatMessage] },
      });
      useAnswers.setState({
        answers: [
          {
            id: "a",
            question: {
              agentId: "coder",
              addressed: true,
              threadKey,
              messageId: "q",
              inThread: false,
            },
            handle: "@coder",
            name: "Coder",
            askedBy: "ada",
            text: "",
            failed: { reason: "No AI account is connected.", needsAi: true },
          },
        ],
      });
      return render(<AnswerRows threadKey={threadKey} />);
    };
    const { unmount } = failed(OWN);
    expect(screen.getByRole("alert")).toHaveTextContent("No AI account");
    noButton(CONNECT_AI);
    unmount();
    failed("general");
    expect(button(CONNECT_AI)).toBeInTheDocument();
    act(() => useAnswers.setState({ answers: [] }));
  });
});

describe("an agent in Files", () => {
  const file = { id: "f1", kind: "page", title: "Plan" } as HqFile;
  const failed = {
    id: "a1",
    role: "agent",
    text: "No AI account is connected.",
    at: "",
    canUndo: false,
    failed: true,
  } as FileChatMessage;

  it("asks for an AI account below the last answer that failed", () => {
    const { rerender } = render(
      <Reply file={file} message={failed} onAgain={() => {}} />,
    );
    expect(button(CONNECT_AI)).toBeInTheDocument();
    // One from before, with other questions since.
    rerender(<Reply file={file} message={failed} />);
    noButton(CONNECT_AI);
    // With an account connected it failed for something else.
    setConnected({ google: [{}] });
    rerender(<Reply file={file} message={failed} onAgain={() => {}} />);
    noButton(CONNECT_AI);
    expect(button("Try again")).toBeInTheDocument();
  });

  it("asks for one in the page only after it could not write", async () => {
    const page: OpenPage = {
      id: "f1",
      readOnly: false,
      file: () => ({ ...file, role: "editor" }) as HqFile,
    };
    const editor = new Editor({
      extensions: editorExtensions(page, new Y.Doc()),
    });
    render(<AskBox editor={editor} page={page} />);
    act(() => void openAsking(editor, page));
    expect(screen.getByLabelText("What the agent should do")).toHaveFocus();
    noButton(CONNECT_AI);
    // biome-ignore lint/correctness/useYield: it fails before the first word
    filesApi.suggest.mockImplementation(async function* () {
      throw new Error("No AI account is connected.");
    });
    await act(
      () => askFor(editor, page, { text: "A poem" }) ?? Promise.resolve(),
    );
    expect(screen.getByRole("alert")).toHaveTextContent("No AI account");
    expect(button(CONNECT_AI)).toBeInTheDocument();
    // What was asked is still there after a click in the window that connects one.
    fireEvent.pointerDown(document.body);
    expect(screen.getByText("Try again")).toBeInTheDocument();
    act(() => setConnected({ anthropic: [{}] }));
    noButton(CONNECT_AI);
    editor.destroy();
  });
});

describe("Routines", () => {
  it("ask for an AI account at their top", () => {
    useBolsterHqStore.setState({
      settingsSection: "routines" as SettingsSectionId,
    });
    render(<SettingsView />);
    expect(button(CONNECT_AI)).toBeInTheDocument();
    act(() => setConnected({ anthropic: [{}] }));
    noButton(CONNECT_AI);
  });
});

describe("a list that workflows fill", () => {
  const list: HqList = {
    id: "bugs",
    name: "Bug tracker",
    channelId: "general",
    fields: [{ key: "request", label: "Name", type: "text" }],
  };
  const hq = { connectorId: "hq", connectionId: null, when: [] };
  const github = { connectorId: "github", connectionId: "g1", when: [] };
  const workflow = (over: Partial<Workflow> = {}, listId = "bugs") =>
    ({
      id: "w1",
      name: "Bug request form",
      channelId: "general",
      enabled: true,
      ownerId: "ada",
      definition: {
        trigger: { ...hq, type: "form.submitted", config: {} },
        steps: [
          {
            ...{ ...hq, id: "item", action: "create_item", onError: "stop" },
            input: { listId },
          },
          {
            ...{ ...github, id: "issue", action: "create_issue" },
            ...{ input: {}, onError: "stop" },
          },
        ],
      },
      ...over,
    }) as Workflow;
  const show = (...workflows: Workflow[]) => {
    useWorkflows.setState({ workflows, items: { bugs: [] } });
    there["/workflows/lists/bugs/items"] = { items: [] };
    return render(<ListView list={list} />);
  };

  it("says that GitHub is missing, and connects it from there", async () => {
    const user = userEvent.setup();
    show(workflow());
    await user.click(button("Connect GitHub"));
    expect(useApps.getState().opened).toEqual(["github"]);
    act(() => setConnected({ github: [{ id: "g1" }] }));
    expect(screen.queryByLabelText("Connect these first")).toBeNull();
  });

  it("says so too when that connection is broken, or replaced by another", () => {
    show(workflow());
    act(() =>
      setConnected({
        github: [{ id: "g1", status: "broken", note: "Put in a new token." }],
      }),
    );
    expect(screen.getByText("Put in a new token.")).toBeInTheDocument();
    // Connecting GitHub again makes another connection, which no workflow uses yet.
    act(() => setConnected({ github: [{ id: "g2" }] }));
    expect(screen.getByText("The GitHub connection is gone")).toBeVisible();
    expect(screen.getByText(/that use it: Bug request form/)).toBeVisible();
  });

  it("asks for nothing that its own workflows do not use", () => {
    show(
      workflow({ enabled: false }),
      workflow({ channelId: "sales" }),
      workflow({}, "another-list"),
    );
    expect(screen.queryByLabelText("Connect these first")).toBeNull();
  });
});
