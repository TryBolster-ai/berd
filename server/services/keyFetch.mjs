const REDIRECTS = [301, 302, 303, 307, 308];
const MOST_REDIRECTS = 3;

/** Where an answer sends the request on to, when that is the same host. */
function nextOnHost(res, url) {
  const location = REDIRECTS.includes(res.status)
    ? res.headers.get("location")
    : null;
  if (!location || !URL.canParse(location, url)) return null;
  const next = new URL(location, url);
  return next.origin === url.origin && !next.username && !next.password
    ? next
    : null;
}

/** What browsers make of a request that is sent on. */
function sentOn(options, status) {
  const { method = "GET" } = options;
  const asGet =
    (status === 303 && method !== "HEAD") ||
    (status < 303 && method === "POST");
  if (!asGet) return options;
  const { body: _body, ...rest } = options;
  const headers = Object.entries(rest.headers ?? {}).filter(
    ([name]) => !/^content-/i.test(name),
  );
  return { ...rest, method: "GET", headers: Object.fromEntries(headers) };
}

/**
 * `fetch` for a request that carries a key. `who` is what an error calls the other
 * side.
 *
 * It goes along with a redirect only on the same host, and returns any other as it
 * is: a key in a header of its own used to go to whatever host an answer named.
 * `addKey` puts a key that belongs in the address on each new one.
 *
 * fetch's own errors are not passed on. They repeat the address or header that could
 * not be used, with the key in it, and reached whoever had asked.
 */
export async function keyFetch(who, address, options = {}, addKey = () => {}) {
  let url = new URL(address);
  let request = options;
  try {
    for (let count = 0; ; count += 1) {
      addKey(url);
      const res = await fetch(url, { ...request, redirect: "manual" });
      const next = count < MOST_REDIRECTS ? nextOnHost(res, url) : null;
      if (!next) return res;
      await res.body?.cancel();
      request = sentOn(request, res.status);
      url = next;
    }
  } catch (err) {
    if (err.name === "TimeoutError" || err.name === "AbortError") throw err;
    throw Object.assign(
      new Error(
        `${who} could not be reached, or the request or key is not valid`,
      ),
      { statusCode: 502 },
    );
  }
}
