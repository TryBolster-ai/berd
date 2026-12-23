import { beforeEach, describe, expect, it, vi } from "vitest";
import { databaseApi } from "../database/api";
import { applyChange, readProps } from "../database/model";
import { databaseActions } from "../database/store/actions";
import { databaseNow } from "../database/store/snapshot";
import { redo, undo } from "../database/store/undo";
import { DATABASE } from "./databaseRows";
import {
  arrives,
  files,
  REFUSED,
  serverAnswers,
  startServer,
  values,
  withValues,
} from "./databaseServer";

/* Taking back what one person did, while others go on. */

beforeEach(startServer);

const press = async (key: typeof undo) => {
  const pressed = key(DATABASE);
  await serverAnswers();
  return pressed;
};
const columnNames = () =>
  databaseNow(DATABASE)?.props.columns.map((c) => c.name) ?? [];

describe("taking back a change to cells", () => {
  it("leaves a cell alone that someone else has changed since", async () => {
    void databaseActions.edit(
      DATABASE,
      { id: "Attic", values: { budget: 10 } },
      { id: "Barn", values: { budget: 20 } },
    );
    await serverAnswers();
    arrives(withValues("Attic", { budget: 99 }));

    await press(undo);
    expect(values("Attic").budget).toBe(99);
    expect(values("Barn").budget).toBe(2);
    await press(redo);
    expect(values("Attic").budget).toBe(99);
    expect(values("Barn").budget).toBe(20);
  });

  it("goes on to the step before when nothing of this one is left", async () => {
    void databaseActions.edit(DATABASE, { id: "Barn", title: "Big barn" });
    void databaseActions.edit(DATABASE, { id: "Attic", values: { budget: 5 } });
    await serverAnswers();
    arrives(withValues("Attic", { budget: 99 }));

    await press(undo);
    expect(values("Attic").budget).toBe(99);
    expect(files().Barn.title).toBe("Barn");
  });

  it("knows its own words again when the server has tidied them", async () => {
    void databaseActions.edit(DATABASE, {
      id: "Barn",
      title: "  Big   barn ",
      values: { lead: ["ben", "ana", "ben"] },
    });
    await serverAnswers();
    await press(undo);
    expect(files().Barn.title).toBe("Barn");
    expect(values("Barn").lead ?? null).toBeNull();
  });
});

describe("taking back what happened in one go", () => {
  it("takes cells, new options and new rows back together", async () => {
    databaseActions.save(DATABASE, {
      changes: [
        {
          do: "option.add",
          column: "tags",
          option: { id: "door", name: "Door" },
        },
      ],
      edits: [{ id: "Attic", values: { tags: ["door"] } }],
      made: [{ title: "Shed", values: { tags: ["door"] } }],
    });
    await serverAnswers();
    expect(databaseNow(DATABASE)?.rows).toHaveLength(3);
    expect(values("Attic").tags).toEqual(["door"]);

    await press(undo);
    expect(databaseNow(DATABASE)?.rows).toHaveLength(2);
    expect(values("Attic").tags ?? null).toBeNull();
    const tags = databaseNow(DATABASE)?.props.columns.find(
      (c) => c.id === "tags",
    );
    expect(tags?.options?.map((o) => o.id)).toEqual(["roof", "wall"]);
  });
});

describe("taking back a change to a column", () => {
  it("leaves the name alone that someone else gave it since", async () => {
    void databaseActions.change(DATABASE, {
      do: "column.change",
      id: "budget",
      set: { name: "Costs", format: "EUR" },
    });
    await serverAnswers();
    const file = files()[DATABASE];
    arrives({
      ...file,
      props: {
        ...applyChange(readProps(file.props), {
          do: "column.change",
          id: "budget",
          set: { name: "Price" },
        }),
      },
    });
    await press(undo);
    expect(columnNames()).toContain("Price");
    expect(
      databaseNow(DATABASE)?.props.columns.find((c) => c.id === "budget")
        ?.format,
    ).toBe("USD");
  });

  it("brings back the values of another type, and what others wrote since", async () => {
    await Promise.all([
      databaseActions.convert(DATABASE, "budget", { type: "text" }),
      serverAnswers(),
    ]);
    // What the server makes of it.
    const file = files()[DATABASE];
    arrives({
      ...file,
      props: {
        ...applyChange(readProps(file.props), {
          do: "column.put",
          column: { id: "budget", name: "Budget", type: "text" },
        }),
      },
    });
    arrives(withValues("Barn", { budget: "35 dollars or so" }));
    arrives(withValues("Attic", { budget: "40" }));

    await press(undo);
    const budget = databaseNow(DATABASE)?.props.columns.find(
      (c) => c.id === "budget",
    );
    expect(budget).toMatchObject({ type: "number", format: "USD" });
    // Someone wrote 40 there, and that is a number.
    expect(values("Attic").budget).toBe(40);
  });

  it("leaves rows that they only look at to the server", async () => {
    arrives({ ...files().Barn, role: "viewer" });
    await Promise.all([
      databaseActions.convert(DATABASE, "budget", { type: "text" }),
      serverAnswers(),
    ]);
    // What the server makes of it, in all rows.
    const file = files()[DATABASE];
    arrives({
      ...file,
      props: {
        ...applyChange(readProps(file.props), {
          do: "column.put",
          column: { id: "budget", name: "Budget", type: "text" },
        }),
      },
    });
    arrives(withValues("Attic", { budget: "40" }));
    arrives(withValues("Barn", { budget: "50" }));

    await press(undo);
    // One refused row, and none would have its old value.
    expect(databaseApi.changeRows).toHaveBeenLastCalledWith(DATABASE, [
      { id: "Attic", values: { budget: 40 } },
    ]);
  });
});

describe("putting everything back to an earlier moment", () => {
  it("is taken back and done again by the answer that came last", async () => {
    let count = 0;
    const asked = vi
      .spyOn(databaseApi, "putBack")
      .mockImplementation(async () => {
        count += 1;
        return { eventId: `e${count}`, state: `s${count}` };
      });
    const to = { eventId: "e0", state: "s0" };
    expect(await databaseActions.putBack(DATABASE, to)).toBeTypeOf("function");
    await undo(DATABASE);
    await redo(DATABASE);
    expect(asked.mock.calls.map(([, { eventId, state }]) => [eventId, state]))
      // Each time it is about the entry that the time before made.
      .toEqual([
        ["e0", "s0"],
        ["e1", "s1"],
        ["e2", "s2"],
      ]);
  });

  it("cannot be taken back when the server refused it", async () => {
    const asked = vi.spyOn(databaseApi, "putBack").mockRejectedValue(REFUSED);
    const to = { eventId: "e0", state: "s0" };
    expect(await databaseActions.putBack(DATABASE, to)).toBeNull();
    // It goes on to what was done before.
    await press(undo);
    const again = asked.mock.calls.filter(
      ([, { eventId }]) => eventId === "e0",
    );
    expect(again).toHaveLength(1);
  });
});

describe("deleted rows", () => {
  it("come back from the message about it, also after something else was done", async () => {
    const untrash = databaseActions.trash(DATABASE, ["Attic"]);
    void databaseActions.edit(DATABASE, { id: "Barn", values: { budget: 5 } });
    await serverAnswers();
    expect(databaseNow(DATABASE)?.rows).toHaveLength(1);
    untrash();
    await serverAnswers();
    expect(databaseNow(DATABASE)?.rows).toHaveLength(2);
    expect(values("Barn").budget).toBe(5);
    await press(undo);
    expect(values("Barn").budget).toBe(2);
  });
});

describe("a copy", () => {
  it("goes away again, also while it is still being made", async () => {
    const copy = { ...files().Attic, id: "copy", position: 9 };
    const duplicate = vi
      .spyOn(databaseApi, "duplicate")
      .mockImplementation(async () => [copy]);
    void databaseActions.duplicate(DATABASE, ["Attic"]);
    await press(undo);
    expect(duplicate).toHaveBeenCalledOnce();
    expect(files().copy.trashedAt).not.toBeNull();
    expect(databaseNow(DATABASE)?.rows).toHaveLength(2);
  });
});
