export default {
  id: "decision-record",
  title: "Decision record",
  icon: "⚖️",
  cover: "gradient:graphite",
  about: "What we chose, what else was possible, and why. For later.",
  page: `
:::callout{icon="🟡" tone="yellow"}
**Open.** Once it is decided, say what here, in one sentence.
:::

::::columns

:::column

**Owner** [@Me](mention:person/me)

:::

:::column

**Written on** [@Today](mention:date/today)

:::

:::column

**Asked for advice** 

:::

::::

## What is going on

The facts as they are now, without a solution yet. Someone who joins in a year should understand it.

## What matters most

1.
2.
3.

## What we could do

| | What is good | What is not | How hard it is to undo |
| --- | --- | --- | --- |
| **Do nothing** |  |  |  |
| **First idea** |  |  |  |
| **Second idea** |  |  |  |

## What we do, and why

We choose … because …

::::columns

:::column

:::callout{icon="👍" tone="green"}
**What gets better**

-

:::

:::

:::column

:::callout{icon="👎" tone="red"}
**What we give up**

-

:::

:::

::::

## Look at it again

- [ ] When this happens, we think again: 
- [ ] Tell everyone who has to work with it
`,
};
