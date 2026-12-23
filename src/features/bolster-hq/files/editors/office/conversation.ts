/* What HQ's page and the office editors' frame say to each other. The frame's side of the
   same list, with the same names, is office/src/conversation.js, which also says when
   each one is sent.

   The editors are a program by others under another licence, on an address of their own.
   HQ knows them only by what is in this file. It never reaches into the frame, and
   whatever comes out of it is treated as the file's own content: shown or handed on, and
   never trusted to be anything else, see fromFrame.ts. */

import { isAnswerTo, mayBeSaid } from "./fromFrame";

export type OfficeKind = "document" | "sheet" | "slides";

export interface Me {
  clientId: string;
  userId: string;
  name: string;
  color: string;
}

export interface OfficeTheme {
  dark: boolean;
  font: string;
  /** By the names that office/src/editor/look.css uses. */
  colors: Record<string, string>;
}

/** From the server's list, see server/files/live.mjs. `body` is the editors' own. */
export interface LiveEntry {
  seq: number;
  kind: "join" | "leave" | "changes" | "lock" | "release";
  clientId: string;
  userId: string;
  n: number | null;
  at: number;
  body: unknown;
  /** Of who came, for `join`. */
  name?: string;
  color?: string;
}

/** What the frame wants in the list. */
export interface LiveItem {
  kind: "changes" | "lock" | "release";
  /** The newest entry with changes that these count from. */
  seen?: number;
  /** Nothing more is coming, so somebody else may write. */
  done?: boolean;
  body: unknown;
}

/** A place in the file, in a form only the frame can read. It gives one for what is
    selected, takes `{person: clientId}` for where somebody is, and those in spots.ts. */
export type Place = unknown;

export interface Selected {
  /** Empty when nothing is selected. */
  text: string;
  /** What a comment there is about: the text, or the paragraph, the empty cell or the
      picture that the cursor is on. */
  about: string;
  place: Place;
}

export interface Opening {
  kind: OfficeKind;
  ext: string;
  title: string;
  me: Me;
  /** The file itself, or what somebody's frame made of it. One of the two. */
  bytes?: ArrayBuffer;
  base?: ArrayBuffer;
  /** Of the file, when it has one. Without the right one it says "protected". */
  password?: string;
  entries: LiveEntry[];
  /** Whether there is a list to follow. */
  live: boolean;
  canEdit: boolean;
  theme: OfficeTheme;
}

export interface Opened {
  /** What the file has and will not have any more once it is saved here, as in "it loses
      its sections". */
  losses: string[];
}

export interface Written {
  bytes: Uint8Array<ArrayBuffer>;
  ext: string;
  /** Everything up to this entry is in the bytes, and maybe more. */
  seq: number;
}

/** One step of an agent, as server/files/agent/operations.mjs checked it. Where that says
    which file in HQ is the `picture`, the frame gets the picture itself, as a Blob. */
export type OfficeStep = { do: string } & Record<string, unknown>;

/** What HQ can ask, with the answers. */
export interface Asks {
  hello(): void;
  /** For a frame that only fetches the editors, see warm.ts. */
  warm(kinds: OfficeKind[]): void;
  open(opening: Opening): Opened;
  /** Resolves when everything the person did in there is in the list. */
  handOver(): void;
  exportFile(): Written;
  /** What is on screen, when the list went on without this tab. Null when the list has
      all of it, unless `isAll`. */
  rescue(isAll: boolean): Uint8Array<ArrayBuffer> | null;
  run(steps: OfficeStep[]): string[];
  read(): string;
  undo(): void;
  /** Whether it is still in the file. */
  goTo(place: Place): boolean;
  pdf(): Uint8Array<ArrayBuffer>;
}
/** What HQ tells, without an answer. */
interface Tells {
  entry(entry: LiveEntry): void;
  cursor(where: { clientId: string; at: string | null }): void;
  setTheme(theme: OfficeTheme): void;
  setReadOnly(on: boolean): void;
  setNarrow(on: boolean): void;
  present(on: boolean): void;
  focus(): void;
}

/** What the frame says, and HQ answers or takes note of. */
export interface FrameSays {
  putBase(base: Uint8Array<ArrayBuffer>): Promise<ArrayBuffer | null>;
  mayWrite(seen: number): Promise<boolean>;
  putMedia(picture: {
    name: string;
    bytes: Uint8Array<ArrayBuffer>;
  }): Promise<void>;
  getMedia(name: string): Promise<ArrayBuffer>;
  send(item: LiveItem): void;
  doneWriting(): void;
  unsent(on: boolean): void;
  cursor(at: string): void;
  selection(selected: Selected | null): void;
  comment(): void;
  presenting(on: boolean): void;
  openLink(url: string): void;
  press(key: string): void;
  problem(problem: { code: string; text: string }): void;
}

/** What went wrong in the frame. `code` is a word HQ can act on. */
export class OfficeProblem extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Message {
  id?: number;
  say?: string;
  what?: unknown;
  answer?: unknown;
  error?: { code: string; message: string };
}

const STRANGE = "The editor did something unexpected. Load the page again.";

export type OfficeFrame = ReturnType<typeof talkTo>;

/** Hands the frame one end of a channel and talks over the other. */
/** @param answers all of them, except for a frame that opens no file */
export function talkTo(
  target: Window,
  address: string,
  answers: Partial<FrameSays>,
) {
  const { port1: port, port2 } = new MessageChannel();
  const waiting = new Map<
    number,
    {
      say: keyof Asks;
      resolve: (value: unknown) => void;
      reject: (err: Error) => void;
    }
  >();
  let count = 0;
  let isClosed = false;
  const closed = () => new OfficeProblem("closed", "The editor was closed");

  const answer = async ({ id, say, what }: Message) => {
    const reply: Message = { id };
    try {
      if (!mayBeSaid(String(say), what))
        throw new Error("The editor said something that makes no sense");
      const respond = answers[say as keyof FrameSays] as (
        what: unknown,
      ) => unknown;
      reply.answer = await respond(what);
    } catch (err) {
      const { message } = err as Error;
      if (!id) console.error("[files]", err);
      reply.error = { code: "failed", message };
    }
    if (id) port.postMessage(reply);
  };

  port.onmessage = ({ data }: MessageEvent<Message | null>) => {
    if (data?.say) return void answer(data);
    const asked = waiting.get(data?.id ?? 0);
    if (!data || !asked) return;
    waiting.delete(data.id ?? 0);
    const { error } = data;
    if (error)
      asked.reject(
        new OfficeProblem(String(error.code), String(error.message)),
      );
    else if (isAnswerTo(asked.say, data.answer)) asked.resolve(data.answer);
    else asked.reject(new OfficeProblem("failed", STRANGE));
  };
  target.postMessage({ office: 1 }, address, [port2]);

  return {
    ask: <K extends keyof Asks>(say: K, ...[what]: Parameters<Asks[K]>) =>
      new Promise<ReturnType<Asks[K]>>((resolve, reject) => {
        if (isClosed) return reject(closed());
        const id = ++count;
        waiting.set(id, {
          say,
          resolve: resolve as (value: unknown) => void,
          reject,
        });
        port.postMessage({ id, say, what });
      }),
    tell: <K extends keyof Tells>(say: K, ...[what]: Parameters<Tells[K]>) =>
      port.postMessage({ say, what }),
    /** Whoever still waits for an answer hears that there will be none. */
    close() {
      isClosed = true;
      port.close();
      for (const { reject } of waiting.values()) reject(closed());
      waiting.clear();
    },
  };
}
