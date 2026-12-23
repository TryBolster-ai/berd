/** A new id that no other device will also pick. Counting up, or using only the
    clock, gave two people the same id, and one's item replaced the other's.
    `crypto.randomUUID` is not used because it is missing on plain http pages. */
export const newId = (prefix: string) =>
  `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10).padEnd(8, "0")}`;
