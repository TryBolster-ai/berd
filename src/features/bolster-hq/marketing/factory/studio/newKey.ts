/** An id for a part of an ad that is made here, such as a hook. */
export const newKey = (prefix: string) =>
  `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
