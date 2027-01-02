/** What the server sends bit by bit, one line of JSON at a time. When the connection breaks
    it just ends, so whoever reads has to notice that the last line never came. */
export async function* linesOf<T>(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<T> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let rest = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      const lines = (rest + decoder.decode(value, { stream: true })).split(
        "\n",
      );
      rest = lines.pop() ?? "";
      for (const line of lines) if (line) yield JSON.parse(line) as T;
    }
  } catch {
    // It broke off, which whoever reads finds out by the end that is missing.
  }
}
