/** Whether a key that somebody typed can be sent to another service at all.

A key goes out in a header, which carries only plain characters. A key copied
in its shortened form ("sk-ant…abcd"), or with an invisible character in it,
fails before anything is sent. That used to look like "the service is down", so
such a key was saved, shown as connected, and took the place of one that worked.

Not for the secret of a webhook: that one is never sent, only used to check a
signature, and may be any text. */

const PLAIN = /^[\x21-\x7e]*$/;
const PLAIN_WITH_SPACES = /^[\x20-\x7e]*$/;

/** The key without the space around it. Throws in words the person can act on
when it cannot be sent. An empty one passes: whether a key is needed is for the
caller to say. `spaces` is for the header of any HTTP service ("Token abc"). */
export function cleanKey(value, { spaces = false } = {}) {
  const key = String(value ?? "").trim();
  if (!(spaces ? PLAIN_WITH_SPACES : PLAIN).test(key))
    throw Object.assign(
      new Error("The key has a character that cannot be sent. Copy it again."),
      { statusCode: 400 },
    );
  return key;
}
