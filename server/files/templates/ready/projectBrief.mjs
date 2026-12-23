const TASKS = "ready-project-brief-tasks";

export default {
  id: "project-brief",
  title: "Project brief",
  icon: "🧭",
  cover: "gradient:blueprint",
  about: "Why it matters, what done means, and a board for the tasks.",
  page: `
:::callout{icon="💡" tone="blue"}
**In one sentence:** what we do, for whom, and what gets better.
:::

::::columns

:::column

**Led by** [@Me](mention:person/me)

:::

:::column

**Started** [@Today](mention:date/today)

:::

:::column

**Ready by** 

:::

::::

## Why now

What happens on site or in the office today, and what it costs them. Use the words a customer used.

::::columns

:::column

### It does

-
-

:::

:::column

### It does not

-
-

:::

::::

## Done means

- [ ] A crew can use it without asking anyone how
- [ ] We know from customers that it works for them
- [ ] Help and sales know what changed

::database{id="${TASKS}"}

## What could go wrong

| What | How we would notice | What we do then |
| --- | --- | --- |
|  |  |  |
|  |  |  |

:::details[Links and background]

-

:::
`,
  inside: [
    {
      key: "tasks",
      title: "Tasks",
      icon: "📌",
      database: {
        rowName: "Task",
        columns: [
          { id: "status", name: "Status", type: "status" },
          { id: "owner", name: "Owner", type: "person" },
          { id: "due", name: "Due", type: "date", dateFormat: "relative" },
          {
            id: "size",
            name: "Size",
            type: "select",
            options: [
              { id: "small", name: "Hours", color: "green" },
              { id: "medium", name: "Days", color: "yellow" },
              { id: "large", name: "Weeks", color: "red" },
            ],
          },
        ],
        views: [
          {
            id: "board",
            name: "Board",
            type: "board",
            columns: {
              owner: { hidden: false },
              due: { hidden: false },
              size: { hidden: false },
            },
          },
          {
            id: "table",
            name: "All tasks",
            type: "table",
            sorts: [{ column: "due" }],
          },
          {
            id: "mine",
            name: "Mine",
            type: "list",
            filter: {
              all: true,
              of: [
                { column: "owner", is: "contains", value: ["me"] },
                { column: "status", is: "isNot", value: ["group:done"] },
              ],
            },
            columns: { status: { hidden: false }, due: { hidden: false } },
          },
        ],
      },
      inside: [
        {
          title: "Write down what done means",
          values: { status: "doing", owner: ["me"], size: "small" },
        },
        {
          title: "Watch someone do it the old way",
          values: { status: "todo", size: "small" },
        },
        {
          title: "Agree on the smallest version that helps",
          values: { status: "todo", owner: ["me"], size: "medium" },
        },
        {
          title: "Try it on one real job",
          values: { status: "todo", size: "large" },
        },
      ],
    },
  ],
};
