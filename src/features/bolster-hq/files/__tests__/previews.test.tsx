import { fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { passing } from "../passing";
import { connectPreviews } from "../previews/connect";
import { fill } from "../previews/drawing/frame";
import { drawerOf } from "../previews/kinds";
import { createLine } from "../previews/line";
import { load, nameOf } from "../previews/load";
import { Drawn } from "../previews/looks/Drawn";
import { PageLook } from "../previews/looks/PageLook";
import { TextTable } from "../previews/looks/TextTable";
import { createShelf } from "../previews/shelf";
import type { Preview } from "../previews/types";
import { useFiles } from "../useFiles";
import { byId, fileWith } from "./driveFiles";

const get = vi.hoisted(() => vi.fn());
const makePreview = vi.hoisted(() => vi.fn());
vi.mock("../previews/previewApi", () => ({ previewApi: { get } }));
vi.mock("../previews/making", () => ({ makePreview }));

const picture = (text: string): Preview => ({
  is: "picture",
  data: new Blob([text]),
});
/** A promise that is settled from outside. */
const wait = () => {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe("work in a line", () => {
  it("does only a few at once, in order, and never what nobody waits for", async () => {
    const line = createLine(2);
    const began: number[] = [];
    const jobs = [0, 1, 2, 3].map(() => wait());
    const stop = new AbortController();
    const all = jobs.map(({ promise }, i) =>
      line(
        async () => {
          began.push(i);
          await promise;
        },
        i === 2 ? stop.signal : undefined,
      ),
    );
    await Promise.resolve();
    expect(began).toEqual([0, 1]);
    stop.abort();
    await expect(all[2]).rejects.toThrow("Stopped");
    jobs[0].resolve();
    await all[0];
    await vi.waitFor(() => expect(began).toEqual([0, 1, 3]));
    jobs[1].resolve();
    jobs[3].resolve();
    await Promise.all([all[1], all[3]]);
    // One that fails does not hold up the next.
    await expect(line(() => Promise.reject(new Error("no")))).rejects.toThrow();
    await expect(line(async () => "yes")).resolves.toBe("yes");
  });
});

describe("the previews a tab keeps", () => {
  it("asks once for everyone who shows it, and then has it at once", async () => {
    const shelf = createShelf(2);
    const is = picture("a");
    const ask = vi.fn(async () => is);
    const [one, two] = [shelf.take("a", ask), shelf.take("a", ask)];
    expect(shelf.peek("a")).toBeUndefined();
    expect(await one.ready).toBe(is);
    expect(await two.ready).toBe(is);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(shelf.peek("a")).toBe(is);
  });

  it("stops asking for what is out of sight, and asks again after a failure", async () => {
    const shelf = createShelf(2);
    const signals: AbortSignal[] = [];
    const never = (signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<Preview>(() => {});
    };
    const [one, two] = [shelf.take("a", never), shelf.take("a", never)];
    one.leave();
    one.leave();
    expect(signals[0].aborted).toBe(false);
    two.leave();
    expect(signals[0].aborted).toBe(true);

    const failed = shelf.take("b", () => Promise.reject(new Error("offline")));
    expect(await failed.ready).toBeNull();
    failed.leave();
    const is = picture("b");
    expect(await shelf.take("b", async () => is).ready).toBe(is);
  });

  it("lets go of the ones not seen for longest, and of none on the screen", async () => {
    const shelf = createShelf(2);
    const show = async (name: string) => {
      const taken = shelf.take(name, async () => picture(name));
      await taken.ready;
      return taken;
    };
    const shown = await show("a");
    for (const name of ["b", "c", "d"]) (await show(name)).leave();
    const has = ["a", "b", "c", "d"].filter((name) => shelf.peek(name));
    expect(has).toEqual(["a", "d"]);
    shown.leave();
  });
});

describe("the picture in a tile", () => {
  // Addresses were once shared, and let go while a tile that came back still used one.
  it("has an address of its own for as long as it shows", () => {
    const live = new Set<string>();
    let made = 0;
    vi.spyOn(URL, "createObjectURL").mockImplementation(() => {
      made += 1;
      live.add(`blob:${made}`);
      return `blob:${made}`;
    });
    vi.spyOn(URL, "revokeObjectURL").mockImplementation((url) => {
      live.delete(url);
    });
    const [first, second] = [new Blob(["1"]), new Blob(["2"])];
    const one = render(<Drawn data={first} />);
    const other = render(<Drawn data={first} />);
    const pictureIn = ({ container }: typeof one) => {
      const img = container.querySelector("img");
      if (!img) throw new Error("No picture");
      return img;
    };
    const gone = pictureIn(one);
    one.unmount();
    // Still on its way into a tile that is out of sight again.
    expect(live.size).toBe(2);
    fireEvent.load(gone);
    const only = () => [pictureIn(other).getAttribute("src")];
    expect([...live]).toEqual(only());

    // Loaded, and it stays: whoever drags a card sees a copy of it.
    fireEvent.load(pictureIn(other));
    expect([...live]).toEqual(only());
    other.rerender(<Drawn data={second} />);
    expect([...live]).toEqual(only());
    fireEvent.load(pictureIn(other));
    other.unmount();
    expect(live.size).toBe(0);
    vi.restoreAllMocks();
  });
});

describe("what is asked for", () => {
  it("is something else when the file looks different", () => {
    const file = fileWith({ id: "a", kind: "pdf", rev: 3 });
    const names = [
      file,
      { ...file, preview: "p1" },
      { ...file, preview: "p2" },
      { ...file, rev: 4 },
    ].map(nameOf);
    expect(new Set(names).size).toBe(4);
    // A new name or place changes nothing about it.
    expect(nameOf({ ...file, title: "New" })).toBe(nameOf(file));
  });

  it("reads a text that was cut in the middle of a letter", async () => {
    const bytes = new TextEncoder().encode("Größe: 5 €");
    get.mockResolvedValueOnce(new Response(bytes.slice(0, -1)));
    const file = fileWith({ id: "a", kind: "text", ext: "txt", size: 9_000 });
    const { signal } = new AbortController();
    expect(await load(file, signal)).toEqual({ is: "text", text: "Größe: 5 " });
    get.mockResolvedValueOnce(new Response(bytes));
    const whole = { ...file, size: bytes.length };
    expect(await load(whole, signal)).toEqual({
      is: "text",
      text: "Größe: 5 €",
    });
  });
});

describe("a picture from the server", () => {
  const file = fileWith({ id: "a", kind: "image", ext: "png", preview: "p1" });
  const { signal } = new AbortController();
  const answer = (type: string) =>
    new Response(new Blob(["x"], { type }), {
      headers: { "content-type": type },
    });

  it("is only ever a WebP or a JPEG", async () => {
    for (const type of ["image/webp", "image/jpeg"]) {
      get.mockResolvedValueOnce(answer(type));
      expect((await load(file, signal))?.is).toBe("picture");
    }
    for (const type of ["image/svg+xml", "text/html", "application/json"]) {
      get.mockResolvedValueOnce(answer(type));
      expect(await load(file, signal)).toBeNull();
    }
  });
});

describe("the size of a preview", () => {
  it("fills a tile and is never blown up", () => {
    expect(fill({ width: 4_000, height: 3_000 })).toMatchObject({
      width: 440,
      height: 330,
    });
    expect(fill({ width: 100, height: 80 })).toMatchObject({
      scale: 1,
      width: 100,
      height: 80,
    });
    // The page of a PDF is sharp at any size.
    expect(fill({ width: 220, height: 300 }, { enlarge: true }).scale).toBe(2);
  });
  it("leaves out what is far outside of it", () => {
    expect(fill({ width: 1_000, height: 100_000 }).height).toBe(616);
    expect(fill({ width: 100_000, height: 1_000 }).width).toBe(660);
  });
});

describe("having a preview made", () => {
  let stop = () => {};
  beforeEach(() => {
    vi.useFakeTimers();
    makePreview.mockReset();
    stop = connectPreviews();
  });
  afterEach(() => {
    stop();
    vi.useRealTimers();
    useFiles.setState({ files: {} });
  });
  const pdf = fileWith({ id: "a", kind: "pdf", ext: "pdf" });
  const made = () => makePreview.mock.calls.map(([file]) => file.rev);
  const pass = async (ms: number) => {
    await vi.advanceTimersByTimeAsync(ms);
    await vi.dynamicImportSettled();
    await vi.advanceTimersByTimeAsync(0);
  };

  it("happens at once for a new file, and after a while for a change", async () => {
    passing.tell({ file: pdf, data: new Blob(["x"]) });
    await pass(1);
    expect(made()).toEqual([1]);
    for (const rev of [2, 3, 4]) {
      passing.tell({ file: { ...pdf, rev }, data: new Uint8Array([1]) });
      await pass(1_000);
    }
    expect(made()).toEqual([1]);
    await pass(4_000);
    expect(made()).toEqual([1, 4]);
  });

  it("happens when someone opens an old one who may change it", async () => {
    const open = async (file: typeof pdf) => {
      useFiles.setState({ files: byId(file) });
      passing.tell({ id: file.id, data: Promise.resolve(new Blob(["x"])) });
      await pass(5_000);
      return made().length;
    };
    expect(await open({ ...pdf, role: "commenter" })).toBe(0);
    expect(await open({ ...pdf, preview: "p1" })).toBe(0);
    expect(await open({ ...pdf, trashed: true })).toBe(0);
    expect(await open({ ...pdf, kind: "sheet", ext: "xlsx" })).toBe(0);
    expect(await open(pdf)).toBe(1);
  });

  it("is not for what HQ shows without a picture", () => {
    for (const kind of ["page", "database", "folder", "text"] as const)
      expect(drawerOf(fileWith({ id: "a", kind }))).toBeUndefined();
    const table = fileWith({ id: "a", kind: "sheet", ext: "csv" });
    expect(drawerOf(table)).toBeUndefined();
    expect(drawerOf(fileWith({ id: "a", kind: "image" }))).toBeDefined();
  });
});

describe("a page and a table, small", () => {
  it("shows the lines of a page, and nothing about files that are not shared", () => {
    useFiles.setState({ files: byId(fileWith({ id: "b", title: "Prices" })) });
    const { container } = render(
      <PageLook
        file={fileWith({ id: "a", title: "Plan", cover: "gradient:sky" })}
        lines={[
          { look: "heading", level: 1, text: "Goals" },
          { look: "item", depth: 1, mark: "2.", text: "Two" },
          { look: "item", depth: 0, done: true, text: "Three" },
          { look: "cells", isHead: true, cells: ["Job", "Price"] },
          { look: "file", id: "b" },
          { look: "file", id: "secret" },
          { look: "picture", id: "secret" },
        ]}
      />,
    );
    expect(container.textContent).toBe("PlanGoals2.TwoThreeJobPricePrices");
    expect(container.querySelector(".b-look-tick.is-done")).not.toBeNull();
    expect(container.querySelector(".is-sky")).not.toBeNull();
  });

  it("shows a CSV up to the last whole line", () => {
    const file = fileWith({ id: "a", kind: "sheet", ext: "csv", size: 900 });
    const { container } = render(
      <TextTable
        file={file}
        text={'Item,Price,Unit,Note\n"Slate, grey",12\nTi'}
      />,
    );
    const rows = [...container.querySelectorAll(".b-look-table > div")].map(
      (row) => [...row.children].map((cell) => cell.textContent),
    );
    expect(rows).toEqual([
      ["Item", "Price", "Unit"],
      ["Slate, grey", "12", ""],
    ]);
  });
});
