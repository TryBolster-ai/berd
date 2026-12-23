import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HqServerError } from "../../platform/bridge";
import {
  type FrameSays,
  type Opened,
  OfficeProblem,
} from "../editors/office/conversation";
import type { HqFile } from "../types";
import { FILE_ID, fakeOfficeServer } from "./officeServer";

/* What somebody sees when HQ's server, or a part of the editors, is gone for a moment
   while a file opens. */

type Answers = Partial<FrameSays>;
/** What each frame does when it is asked to open the file, one after the other. The last
    one counts for all that follow. */
let plans: ((answers: Answers) => Promise<Opened>)[] = [];
/** What happened, in order. */
let deeds: string[] = [];
let live: ReturnType<typeof fakeOfficeServer>;
let address: () => Promise<string | null>;

vi.mock("../editors/office/conversation", async (original) => ({
  ...(await original<object>()),
  talkTo: (_window: Window, _address: string, answers: Answers) => ({
    ask: async (say: string) => {
      deeds.push(say);
      if (say !== "open") return null;
      const plan = plans.length > 1 ? plans.shift() : plans[0];
      return plan?.(answers);
    },
    tell: () => {},
    close: () => {},
  }),
}));
vi.mock("../editors/office/stage", () => ({
  hqRoot: () => document.body,
  createStage: () => ({
    load: async () => ({
      contentWindow: window,
      style: {},
      remove: () => {},
    }),
    fill: () => {},
    remove: () => {},
  }),
}));
vi.mock("../editors/office/officeApi", () => ({
  officeAddress: () => address(),
  officeApi: (_file: string, clientId: string) => live.apiFor(clientId),
}));
const { createSession } = await import("../editors/office/session");

const file = {
  id: FILE_ID,
  title: "Plan",
  kind: "document",
  ext: "docx",
  size: 10,
  rev: 1,
} as unknown as HqFile;
const opens = async () => ({ losses: [] });
const isMissing = async () => {
  throw new OfficeProblem("unreached", "The editor could not be reached.");
};
const isDamaged = async () => {
  throw new OfficeProblem("damaged", "The editor could not open this file.");
};

let session: ReturnType<typeof createSession>;
const begin = () => {
  session = createSession({ file, version: null, readOnly: false });
};
const now = () => session.view.getState();
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const timesOpened = () => deeds.filter((deed) => deed === "open").length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, "error").mockImplementation(() => {});
  live = fakeOfficeServer();
  // Somebody has the file open already, so there may be something to go back from.
  live.server.base = new ArrayBuffer(1);
  address = async () => "http://office";
  deeds = [];
});
afterEach(() => {
  session.end();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

test("a part of the editor that did not come is fetched again, and it goes on opening", async () => {
  plans = [isMissing, isMissing, opens];
  begin();
  await wait(500);
  expect(now()).toMatchObject({ phase: "opening", problem: null });
  await wait(1_000);
  expect(timesOpened()).toBe(2);
  expect(now().phase).toBe("opening");
  await wait(2_000);
  expect(now()).toMatchObject({ phase: "open", notice: null });
});

test("nothing is loaded while HQ does not answer, and the file opens once it does", async () => {
  plans = [opens];
  address = async () => {
    throw new Error("The HQ server could not be reached");
  };
  begin();
  await wait(5_000);
  expect(now().phase).toBe("opening");
  expect(deeds).toEqual([]);
  // What answers for a server that is starting.
  address = async () => {
    throw new HqServerError("Bad gateway", 502);
  };
  await wait(5_000);
  expect(now().phase).toBe("opening");
  address = async () => "http://office";
  await wait(10_000);
  expect(now().phase).toBe("open");
});

test("after half a minute it says that HQ cannot be reached, and not to go back", async () => {
  plans = [isMissing];
  begin();
  await wait(29_000);
  expect(now().phase).toBe("opening");
  await wait(5_000);
  expect(now()).toMatchObject({ phase: "failed", canGoBack: false });
  expect(now().problem).toContain("HQ or its editors could not be reached");
  const times = timesOpened();
  await wait(60_000);
  expect(timesOpened()).toBe(times);
  // Asked to try again, it has as much patience as the first time.
  plans = [isMissing, opens];
  session.retry();
  await wait(1_500);
  expect(now().phase).toBe("open");
});

test("a file that cannot be opened is not opened again", async () => {
  plans = [isDamaged];
  begin();
  await wait(0);
  expect(now()).toMatchObject({
    phase: "failed",
    problem: "The editor could not open this file.",
    canGoBack: true,
  });
  await wait(60_000);
  expect(timesOpened()).toBe(1);
});

test("what HQ says no to is said at once", async () => {
  plans = [opens];
  live.server.refusals = [403];
  begin();
  await wait(0);
  expect(now()).toMatchObject({ phase: "failed", problem: "No" });
});

test("a file that stops the editor still says so at once", async () => {
  let frame: Answers = {};
  plans = [
    async (answers) => {
      frame = answers;
      return opens();
    },
  ];
  begin();
  await wait(0);
  frame.problem?.({ code: "stopped", text: "" });
  await wait(0);
  expect(now()).toMatchObject({
    phase: "failed",
    problem: "The editor stops when it shows this file.",
    canGoBack: true,
  });
});

test("when a part does not come after the file opened, the words are kept before it opens again", async () => {
  let frame: Answers = {};
  plans = [
    async (answers) => {
      frame = answers;
      return opens();
    },
    opens,
  ];
  begin();
  await wait(0);
  deeds = [];
  frame.problem?.({ code: "unreached", text: "" });
  await wait(0);
  expect(deeds).toEqual(["rescue"]);
  expect(now()).toMatchObject({ phase: "open", notice: "loading" });
  await wait(1_000);
  expect(deeds).toEqual(["rescue", "hello", "open"]);
  expect(now()).toMatchObject({ phase: "open", notice: null });
});

test("while it is loaded again it says so, also when HQ comes back only then", async () => {
  let frame: Answers = {};
  const waits = () => new Promise<Opened>(() => {});
  plans = [
    async (answers) => {
      frame = answers;
      return opens();
    },
    waits,
  ];
  begin();
  await wait(0);
  live.server.isDown = true;
  frame.problem?.({ code: "unreached", text: "" });
  await wait(4_000);
  expect(now().notice).toBe("cut off");
  live.server.isDown = false;
  await wait(2_000);
  expect(now()).toMatchObject({ phase: "open", notice: "loading" });
});

test("a list that is over while the file opens ends that at once", async () => {
  // The editor waits for a word from the others, which never comes.
  plans = [() => new Promise<Opened>(() => {}), opens];
  begin();
  await wait(0);
  live.server.session = "s2";
  live.tell({ session: "s1", over: true });
  await wait(1_500);
  expect(now().phase).toBe("open");
});
