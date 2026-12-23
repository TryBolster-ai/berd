/** An address for the bytes that only this tab can open. A plain address to the server
    cannot be used: HQ's sign-in does not go along with it. Let it go with `release`. */
export interface Address {
  url: string;
  release: () => void;
}

const asData = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });

/**
 * A blob address belongs to HQ itself. An SVG can hold scripts, and someone who opens
 * the picture in a tab of its own ("Open image in new tab") would run them with their
 * own sign-in. So an SVG gets an address with everything in it, which browsers keep
 * apart from HQ.
 */
export async function addressFor(blob: Blob, mime: string): Promise<Address> {
  const typed = blob.slice(0, blob.size, mime);
  if (/svg|xml|html/i.test(mime))
    return { url: await asData(typed), release: () => {} };
  const url = URL.createObjectURL(typed);
  return { url, release: () => URL.revokeObjectURL(url) };
}
