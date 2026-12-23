/* Which files this person asked for, on this computer, so that opening the link
   again says so. The server is not asked, because its answer would tell whether
   there is a file. */
const KEY = "bolster-hq:files-asked:v1";
/** More would only be old ones. */
const MOST = 50;

type Asked = Record<string, string>;

const read = (): Asked => {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Asked;
  } catch {
    return {};
  }
};

export const askedAt = (personId: string, fileId: string): string | null =>
  read()[`${personId}/${fileId}`] ?? null;

/** With null, forgets it: they got in, and may have to ask again some day. */
export function rememberAsking(
  personId: string,
  fileId: string,
  at: string | null,
) {
  const { [`${personId}/${fileId}`]: _before, ...rest } = read();
  const kept = Object.entries(rest).slice(1 - MOST);
  if (at) kept.push([`${personId}/${fileId}`, at]);
  try {
    localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // Full or switched off. They asked all the same.
  }
}
