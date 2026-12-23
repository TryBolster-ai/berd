const AGAIN_MS = 1_500;

/** Fetches the code of a part of HQ that is not in the first download, and a second
    time before it gives up, because React remembers a failure for as long as the tab is
    open. It fails without a connection, and after HQ was updated, when the server has
    other code than this tab asks for. */
export const loadTwice = <T>(get: () => Promise<T>): Promise<T> =>
  get().catch(() =>
    new Promise((next) => setTimeout(next, AGAIN_MS)).then(get),
  );
