import { describe, expect, it } from "vitest";
import {
  availableValues,
  blankDefinition,
  camelKey,
  newStep,
  uniqueKey,
} from "../workflows/definition";
import {
  defaultGroupKey,
  groupItems,
  searchItems,
} from "../workflows/groupItems";
import type { Connector, HqList, ListItem } from "../workflows/types";

const list: HqList = {
  id: "l1",
  name: "Bugs",
  channelId: "bugs",
  fields: [
    { key: "name", label: "Name", type: "text" },
    { key: "source", label: "Source", type: "select", options: ["Internal"] },
    {
      key: "status",
      label: "Status",
      type: "select",
      options: ["New", "Done"],
    },
  ],
};
const item = (id: string, values: Record<string, string>): ListItem => ({
  id,
  listId: "l1",
  values,
  createdAt: "",
});

describe("lists", () => {
  it("groups by status in the order of its options, unknown values last", () => {
    const items = [
      item("a", { status: "Old" }),
      item("b", { status: "Done" }),
      item("c", { status: "New" }),
      item("d", {}),
    ];
    expect(defaultGroupKey(list)).toBe("status");
    expect(groupItems(list, items, "status").map((g) => g.name)).toEqual([
      "New",
      "Done",
      "Old",
      "None",
    ]);
  });

  it("searches every value", () => {
    const items = [item("a", { name: "Save fails" }), item("b", { name: "x" })];
    expect(searchItems(items, "SAVE").map((i) => i.id)).toEqual(["a"]);
  });
});

describe("workflow editor", () => {
  it("makes valid, unique keys", () => {
    expect(camelKey("Customer email (work)")).toBe("customerEmailWork");
    expect(camelKey("2nd contact")).toBe("field2ndContact");
    expect(uniqueKey("step", ["step", "step2"])).toBe("step3");
  });

  it("offers a step only the values that exist before it", () => {
    const connectors = [
      {
        id: "hq",
        name: "Bolster HQ",
        triggers: [
          { id: "form.submitted", name: "", config: [], outputs: ["date"] },
        ],
        actions: [
          { id: "post_message", name: "", input: [], outputs: ["messageId"] },
        ],
      },
    ] as unknown as Connector[];
    const definition = blankDefinition("bugs");
    definition.steps.push(newStep(definition.steps, "bugs"));
    expect(availableValues(definition, 0, connectors, [])).toEqual([
      "trigger.request",
      "trigger.date",
    ]);
    expect(availableValues(definition, 1, connectors, [])).toContain(
      "steps.message.messageId",
    );
  });
});
