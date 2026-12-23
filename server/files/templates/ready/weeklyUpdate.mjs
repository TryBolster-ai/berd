export default {
  id: "weekly-update",
  title: "Weekly update",
  icon: "📣",
  cover: "gradient:dawn",
  about: "One screen a week: what got done, what is next and who needs help.",
  page: `
Written by [@Me](mention:person/me) on [@Today](mention:date/today)

:::callout{icon="📰" tone="orange"}
**If you read only one line:** 
:::

::::columns

:::column

### Done

-
-
-

:::

:::column

### Next week

-
-
-

:::

::::

:::callout{icon="🙋" tone="red"}
**We need help with**

- [ ] What, and from whom

:::

## What customers said

> The best and the worst sentence we heard this week

## Numbers

| What | Last week | This week | Why |
| --- | --- | --- | --- |
|  |  |  |  |
|  |  |  |  |

:::details[Small things worth knowing]

-

:::
`,
};
