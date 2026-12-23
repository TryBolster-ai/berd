const SCORES = "ready-hiring-scorecard-scores";

export default {
  id: "hiring-scorecard",
  title: "Hiring scorecard",
  icon: "🎓",
  cover: "gradient:sky",
  about:
    "The same questions for everyone, and a score with the reason beside it.",
  page: `
:::callout{icon="🤐" tone="blue"}
**Fill this in alone, right after the talk.** Read what the others wrote only when yours is done.
:::

::::columns

:::column

**Who and for what** 

:::

:::column

**By** [@Me](mention:person/me)

:::

:::column

**On** [@Today](mention:date/today)

:::

::::

::database{id="${SCORES}"}

## What to ask

:::details[Solving problems]
- Tell me about something that broke. How did you find out why?
- What did you try first, and what would you try first now?

:::

:::details[Making it simple]
- Explain something you know well to someone on a building site.
- What did you leave out of the last thing you made, and why?

:::

:::details[Working with others]
- When did you change your mind because of someone else?
- What would the person you found hardest to work with say of you?

:::

:::details[Caring about the customer]
- Whose day got better because of your work? How do you know?
- What would you want to see on your first visit to a site?

:::

::::columns

:::column

### What speaks for them

-
-

:::

:::column

### What I am not sure of

-
-

:::

::::

## My answer

- [ ] Yes, and I would be sorry to lose them
- [ ] Yes
- [ ] No
- [ ] Not for this, but perhaps for:

:::callout{icon="⚠️" tone="gray"}
Write down only what has to do with the work. Never age, family, health, faith or where someone is from.
:::
`,
  inside: [
    {
      key: "scores",
      title: "Scores",
      icon: "📊",
      database: {
        rowName: "What we look for",
        columns: [
          {
            id: "score",
            name: "Score",
            type: "select",
            options: [
              { id: "strong", name: "Strong", color: "green" },
              { id: "good", name: "Good", color: "blue" },
              { id: "mixed", name: "Mixed", color: "yellow" },
              { id: "weak", name: "Weak", color: "red" },
            ],
          },
          {
            id: "why",
            name: "What they said or did",
            type: "text",
            hint: "What you heard or saw, not how it felt.",
          },
        ],
        views: [
          {
            id: "table",
            name: "Table",
            type: "table",
            wrap: true,
            columns: {
              title: { width: 230 },
              score: { width: 110 },
              why: { width: 330 },
            },
          },
        ],
      },
      inside: [
        { title: "Solves problems" },
        { title: "Makes it simple" },
        { title: "Knows the trade, or wants to" },
        { title: "Works well with others" },
        { title: "Cares about the customer" },
      ],
    },
  ],
};
