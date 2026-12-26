/**
 * Pure-JS 3-way line merge (diff3) used when a managed workspace's base commit is behind
 * the latest target branch (`main`). Non-overlapping edits on the same file merge cleanly
 * without ever failing a Deploy / Push & merge click.
 */
export function merge3Way(baseText, oursText, theirsText) {
  if (oursText === theirsText) return { ok: true, content: oursText };
  if (oursText === baseText) return { ok: true, content: theirsText };
  if (theirsText === baseText) return { ok: true, content: oursText };

  const base = splitLines(baseText);
  const ours = splitLines(oursText);
  const theirs = splitLines(theirsText);
  // Guard against huge generated files (e.g. lockfiles) where O(N*M) LCS would be slow.
  if (base.length > 4_000 || ours.length > 4_000 || theirs.length > 4_000) {
    return { ok: false, content: "" };
  }

  const ourEdits = diffToRegions(base, ours);
  const theirEdits = diffToRegions(base, theirs);

  const out = [];
  let cursor = 0;
  let oi = 0;
  let ti = 0;

  while (oi < ourEdits.length || ti < theirEdits.length) {
    const o = ourEdits[oi];
    const t = theirEdits[ti];
    if (o && (!t || o.end <= t.start)) {
      if (o.start > cursor) out.push(...base.slice(cursor, o.start));
      out.push(...o.lines);
      cursor = o.end;
      oi++;
      continue;
    }
    if (t && (!o || t.end <= o.start)) {
      if (t.start > cursor) out.push(...base.slice(cursor, t.start));
      out.push(...t.lines);
      cursor = t.end;
      ti++;
      continue;
    }
    // Overlapping edit region: if both sides made the exact same edit, keep it once.
    if (
      o &&
      t &&
      o.start === t.start &&
      o.end === t.end &&
      arraysEqual(o.lines, t.lines)
    ) {
      if (o.start > cursor) out.push(...base.slice(cursor, o.start));
      out.push(...o.lines);
      cursor = o.end;
      oi++;
      ti++;
      continue;
    }
    return { ok: false, content: "" };
  }
  if (cursor < base.length) out.push(...base.slice(cursor));
  return { ok: true, content: out.join("") };
}

function splitLines(text) {
  if (!text) return [];
  return text.match(/[^\n]*\n|[^\n]+/g) ?? [];
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Computes minimal edit hunks `{ start, end, lines }` transforming `a` into `b`. */
function diffToRegions(a, b) {
  // Trim common prefix and suffix first so small edits in large files stay tiny.
  let prefix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) {
    prefix++;
  }
  let aEnd = a.length;
  let bEnd = b.length;
  while (aEnd > prefix && bEnd > prefix && a[aEnd - 1] === b[bEnd - 1]) {
    aEnd--;
    bEnd--;
  }
  const midA = a.slice(prefix, aEnd);
  const midB = b.slice(prefix, bEnd);
  if (midA.length === 0 && midB.length === 0) return [];
  if (midA.length === 0 || midB.length === 0) {
    return [{ start: prefix, end: aEnd, lines: midB }];
  }
  // If the differing middle is still huge, treat it as one hunk.
  if (midA.length * midB.length > 2_000_000) {
    return [{ start: prefix, end: aEnd, lines: midB }];
  }

  const m = midA.length;
  const n = midB.length;
  const dp = new Uint32Array((m + 1) * (n + 1));
  const stride = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i * stride + j] =
        midA[i] === midB[j]
          ? dp[(i + 1) * stride + (j + 1)] + 1
          : Math.max(dp[(i + 1) * stride + j], dp[i * stride + (j + 1)]);
    }
  }

  const regions = [];
  let i = 0;
  let j = 0;
  let hunkStart = -1;
  let hunkLines = [];
  const flush = (endIdx) => {
    if (hunkStart !== -1) {
      regions.push({
        start: prefix + hunkStart,
        end: prefix + endIdx,
        lines: hunkLines,
      });
      hunkStart = -1;
      hunkLines = [];
    }
  };
  while (i < m && j < n) {
    if (midA[i] === midB[j]) {
      flush(i);
      i++;
      j++;
    } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
      if (hunkStart === -1) hunkStart = i;
      i++;
    } else {
      if (hunkStart === -1) hunkStart = i;
      hunkLines.push(midB[j]);
      j++;
    }
  }
  if (i < m || j < n) {
    if (hunkStart === -1) hunkStart = i;
    while (j < n) {
      hunkLines.push(midB[j]);
      j++;
    }
    flush(m);
  }
  return regions;
}
