/** What the page of every new bug asks. */
const REPORT = `
## What happened

What they saw, with a photo or a recording of the screen.

## What should have happened

## How to see it yourself

1.
2.
3.

::::columns

:::column

**Phone, tablet or computer** 

:::

:::column

**With or without signal** 

:::

::::

:::details[For whoever fixes it]

- [ ] Seen it happen myself
- [ ] A test fails without the fix
- [ ] Whoever told us knows it is fixed

:::
`;

export default {
  id: "bug-triage",
  title: "Bug triage",
  icon: "🐞",
  about:
    "A board from “new” to “fixed”, with a form that asks the right things.",
  database: {
    rowName: "Bug",
    columns: [
      { id: "number", name: "Number", type: "counter", prefix: "BUG-" },
      {
        id: "status",
        name: "Status",
        type: "status",
        options: [
          { id: "new", name: "New", color: "gray", group: "todo" },
          { id: "seen", name: "Confirmed", color: "yellow", group: "todo" },
          { id: "doing", name: "Being fixed", color: "blue", group: "doing" },
          { id: "fixed", name: "Fixed", color: "green", group: "done" },
          { id: "wont", name: "Not a bug", color: "brown", group: "done" },
        ],
      },
      {
        id: "harm",
        name: "How bad",
        type: "select",
        hint: "Judge it by what it does to someone on a job, not by how hard it is to fix.",
        options: [
          { id: "stops", name: "Stops the work", color: "red" },
          { id: "slows", name: "Slows the work", color: "orange" },
          { id: "looks", name: "Looks wrong", color: "gray" },
        ],
      },
      {
        id: "where",
        name: "Where",
        type: "multi",
        options: [
          { id: "phone", name: "Phone", color: "blue" },
          { id: "tablet", name: "Tablet", color: "purple" },
          { id: "computer", name: "Computer", color: "pink" },
        ],
      },
      { id: "owner", name: "Fixed by", type: "person" },
      { id: "reporter", name: "Reported by", type: "person" },
      {
        id: "since",
        name: "Reported on",
        type: "date",
        dateFormat: "relative",
      },
    ],
    next: 2,
    views: [
      {
        id: "board",
        name: "Board",
        type: "board",
        template: "ready-bug-triage-report",
        columns: {
          number: { hidden: false },
          harm: { hidden: false },
          where: { hidden: false },
          owner: { hidden: false },
        },
      },
      {
        id: "worst",
        name: "Worst first",
        type: "table",
        template: "ready-bug-triage-report",
        sorts: [{ column: "harm" }, { column: "since" }],
        filter: {
          all: true,
          of: [{ column: "status", is: "isNot", value: ["group:done"] }],
        },
      },
      {
        id: "mine",
        name: "Mine",
        type: "list",
        template: "ready-bug-triage-report",
        filter: {
          all: true,
          of: [
            { column: "owner", is: "contains", value: ["me"] },
            { column: "status", is: "isNot", value: ["group:done"] },
          ],
        },
        columns: { status: { hidden: false }, harm: { hidden: false } },
      },
    ],
  },
  inside: [
    {
      key: "report",
      title: "Bug report",
      icon: "🐞",
      isForRows: true,
      values: {
        status: "new",
        reporter: ["me"],
        since: { start: "today" },
      },
      page: REPORT,
    },
    {
      title: "Example: a photo turns up in the wrong room",
      number: 1,
      values: {
        status: "new",
        harm: "slows",
        where: ["phone"],
        reporter: ["me"],
        since: { start: "today" },
      },
      page: `
:::callout{icon="👋" tone="blue"}
This card shows how a good report reads. Throw it away once you have a real one.
:::

## What happened

A photo that was taken in the kitchen is in the bathroom.

## What should have happened

It is in the room that was open when the photo was taken.

## How to see it yourself

1. Open a job on a phone and go to the kitchen
2. Turn off the signal and take a photo
3. Go to the bathroom and turn the signal on again
`,
    },
  ],
};
