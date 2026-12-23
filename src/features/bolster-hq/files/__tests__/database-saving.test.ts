import { beforeEach, describe, expect, it, vi } from "vitest";
import { databaseApi } from "../database/api";
import { applyChange, type Change, readProps } from "../database/model";
import { databaseActions } from "../database/store/actions";
import { lastingId, realId, whenReal } from "../database/store/ids";
import { usePending } from "../database/store/pending";
import { databaseNow } from "../database/store/snapshot";
import { redo, undo } from "../database/store/undo";
import * as tell from "../drive/tell";
import { DATABASE, row } from "./databaseRows";
import {
  arrives,
  CUT_OFF,
  files,
  REFUSED,
  serverAnswers,
  setTrouble,
  startServer,
  values,
  withValues,
} from "./databaseServer";

/* Saving while others do too. */

beforeEach(startServer);

describe("a cell someone changes", () => {
  it("shows at once, and stays while another one is saved by someone else", async () => {
    const saving = databaseActions.edit(DATABASE, {
      id: "Attic",
      values: { budget: 10 },
    });
    expect(values("Attic")).toMatchObject({ budget: 10 });
    arrives(withValues("Attic", { stage: "done" }));
    expect(values("Attic")).toMatchObject({ budget: 10, stage: "done" });

    await serverAnswers();
    await saving;
    expect(values("Attic")).toMatchObject({ budget: 10, stage: "done" });
    expect(databaseNow(DATABASE)?.pending).toBe(false);
  });

  it("is saved when they close the tab while they type in it", async () => {
    const field = document.createElement("textarea");
    field.className = "b-db-field";
    // As the field of a cell does, see WordsEditor.
    field.onblur = () =>
      void databaseActions.edit(DATABASE, {
        id: "Attic",
        values: { budget: 10 },
      });
    document.body.append(field);
    field.focus();
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    // The browser asks, as it is on its way.
    expect(closing.defaultPrevented).toBe(true);
    await serverAnswers();
    expect(values("Attic")).toMatchObject({ budget: 10 });
    field.remove();
  });

  it("goes back and says why when the server refuses it", async () => {
    setTrouble(REFUSED);
    const told = vi.spyOn(tell, "tellProblem").mockImplementation(() => {});
    const saving = databaseActions.edit(DATABASE, {
      id: "Attic",
      values: { budget: 10 },
    });
    await serverAnswers();
    await saving;
    expect(values("Attic")).toMatchObject({ budget: 1 });
    expect(told).toHaveBeenCalledOnce();
  });

  it("can be taken back and done again, without what others did since", async () => {
    void databaseActions.edit(DATABASE, {
      id: "Attic",
      values: { budget: 10, stage: "doing" },
    });
    await serverAnswers();
    arrives(withValues("Attic", { stage: "done" }));

    void undo(DATABASE);
    await serverAnswers();
    expect(values("Attic")).toMatchObject({ budget: 1, stage: "done" });
    void redo(DATABASE);
    await serverAnswers();
    expect(values("Attic")).toMatchObject({ budget: 10 });
  });
});

describe("columns", () => {
  const names = () =>
    databaseNow(DATABASE)?.props.columns.map((c) => c.name) ?? [];
  const add: Change = {
    do: "column.add",
    column: { id: "notes", name: "Notes", type: "text" },
  };

  it("come back with their name after someone deleted and undid it", async () => {
    void databaseActions.change(DATABASE, { do: "column.remove", id: "tags" });
    expect(names()).not.toContain("Tags");
    await serverAnswers();
    void undo(DATABASE);
    await serverAnswers();
    expect(names()).toContain("Tags");
  });

  it("two people add at the same moment are both there", async () => {
    void databaseActions.change(DATABASE, add);
    const file = files()[DATABASE];
    arrives({
      ...file,
      props: {
        ...applyChange(readProps(file.props), {
          do: "column.add",
          column: { id: "site", name: "Site", type: "text" },
        }),
      },
    });
    expect(names()).toEqual(expect.arrayContaining(["Notes", "Site"]));
    await serverAnswers();
    expect(names()).toEqual(expect.arrayContaining(["Notes", "Site"]));
  });
});

describe("a new row", () => {
  it("can be written in before the server knows it", async () => {
    const { ids } = databaseActions.addRows(DATABASE, [
      { title: "Shed", values: { stage: "todo" } },
    ]);
    expect(databaseNow(DATABASE)?.rows.at(-1)).toMatchObject({
      id: ids[0],
      title: "Shed",
    });
    void databaseActions.edit(DATABASE, { id: ids[0], values: { budget: 7 } });
    expect(values(ids[0])).toEqual({ stage: "todo", budget: 7 });

    await serverAnswers();
    const id = realId(ids[0]);
    expect(id).not.toBe(ids[0]);
    expect(databaseApi.changeRows).toHaveBeenCalledWith(DATABASE, [
      { id, values: { budget: 7 } },
    ]);
    expect(values(id)).toEqual({ stage: "todo", budget: 7 });
    expect(databaseNow(DATABASE)?.rows).toHaveLength(3);
  });

  it("stays the same row on screen when it gets its real id", async () => {
    const { ids } = databaseActions.addRows(DATABASE, [{ title: "" }]);
    const opened = whenReal(ids[0]);
    await serverAnswers();
    const id = await opened;
    expect(files()[id ?? ""]?.kind).toBe("page");
    expect(realId(ids[0])).toBe(id);
    expect(lastingId(id ?? "")).toBe(ids[0]);
  });

  it("is told to nobody any more when the server does not take it", async () => {
    vi.spyOn(tell, "tellProblem").mockImplementation(() => {});
    void databaseActions.edit(DATABASE, { id: "Barn", values: { budget: 3 } });
    await serverAnswers();
    setTrouble(REFUSED);
    const { ids, saved } = databaseActions.addRows(DATABASE, [{ title: "" }]);
    const opened = whenReal(ids[0]);
    await serverAnswers();
    await expect(saved).resolves.toBe(false);
    await expect(opened).resolves.toBeNull();
    expect(databaseNow(DATABASE)?.rows).toHaveLength(2);
    // It cannot be taken back either, so that is about what came before it.
    setTrouble(null);
    void undo(DATABASE);
    await serverAnswers();
    expect(values("Barn")).toEqual({ budget: 2 });
  });
});

describe("links to rows of another database", () => {
  beforeEach(() => {
    const file = files()[DATABASE];
    arrives({
      ...file,
      props: {
        ...applyChange(readProps(file.props), {
          do: "column.add",
          column: {
            id: "crew",
            name: "Crew",
            type: "relation",
            databaseId: "crews",
          },
        }),
      },
    });
    arrives({ ...file, id: "crews" });
  });

  it("are saved once the row exists", async () => {
    const { ids } = databaseActions.addRows("crews", [{ title: "Roofers" }]);
    void databaseActions.edit(DATABASE, { id: "Barn", values: { crew: ids } });
    await serverAnswers();
    expect(realId(ids[0])).not.toBe(ids[0]);
    expect(databaseApi.changeRows).toHaveBeenCalledWith(DATABASE, [
      { id: "Barn", values: { crew: [realId(ids[0])] } },
    ]);
  });

  it("stay when they are to rows this person may not see", async () => {
    arrives(row("Painters", {}, { parentId: "crews" }));
    arrives(withValues("Barn", { crew: ["secret", "Painters"] }));
    void databaseActions.edit(DATABASE, { id: "Barn", values: { crew: null } });
    await serverAnswers();
    expect(values("Barn").crew).toEqual(["secret"]);
    void undo(DATABASE);
    await serverAnswers();
    expect(values("Barn").crew).toEqual(["secret", "Painters"]);
  });
});

describe("while HQ cannot be reached", () => {
  it("changes stay on screen and arrive in their order later", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const told = vi.spyOn(tell, "tellProblem").mockImplementation(() => {});
    setTrouble(CUT_OFF);
    const answer = async () => {
      const answering = serverAnswers();
      await vi.advanceTimersByTimeAsync(100);
      await answering;
    };
    const first = databaseActions.edit(DATABASE, {
      id: "Attic",
      values: { budget: 10 },
    });
    void databaseActions.edit(DATABASE, {
      id: "Attic",
      values: { budget: 11 },
    });
    await answer();
    expect(values("Attic")).toMatchObject({ budget: 11 });
    expect(usePending.getState()).toMatchObject({ cutOff: true });
    expect(databaseNow(DATABASE)?.pending).toBe(true);
    expect(told).not.toHaveBeenCalled();

    setTrouble(null);
    window.dispatchEvent(new Event("online"));
    await answer();
    await expect(first).resolves.toBe(true);
    expect(files().Attic.props?.values).toMatchObject({ budget: 11 });
    expect(usePending.getState()).toEqual({ cutOff: false, steps: [] });
    vi.useRealTimers();
  });

  it("rows are asked for again as the same ones, so they are made once", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    setTrouble(CUT_OFF);
    databaseActions.addRows(DATABASE, [{ title: "Shed" }]);
    const once = serverAnswers();
    await vi.advanceTimersByTimeAsync(100);
    await once;
    setTrouble(null);
    const again = serverAnswers();
    await vi.advanceTimersByTimeAsync(5_000);
    await again;
    const keys = vi
      .mocked(databaseApi.addRows)
      .mock.calls.map(([, { key }]) => key);
    expect(keys).toHaveLength(2);
    expect(new Set(keys).size).toBe(1);
    vi.useRealTimers();
  });
});
