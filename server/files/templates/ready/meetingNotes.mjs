export default {
  id: "meeting-notes",
  title: "Meeting notes",
  icon: "📝",
  cover: "gradient:sand",
  about: "What was said, what was decided and who does what next.",
  page: `
:::callout{icon="🎯" tone="yellow"}
**What should be clear when everyone leaves?** Write it here first.
:::

::::columns

:::column

**When** [@Today](mention:date/today)

:::

:::column

**Notes by** [@Me](mention:person/me)

:::

:::column

**Also there** 

:::

::::

## To talk about

1. The thing that cannot wait
2. What changed since last time
3. Anything else

## Notes

-

## Decided

:::callout{icon="✅" tone="green"}
One line for each decision, for those who were not there.
:::

## Next steps

- [ ] What, who and by when
- [ ] 

:::details[Left for next time]

-

:::
`,
};
