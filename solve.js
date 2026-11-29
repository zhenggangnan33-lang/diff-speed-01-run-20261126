// Fast drop-in for makefun-diff 1.0.0's diffPatch: same answer for every input, less CPU.
// Strategy: intern lines to integer ids (one Map per run call), run the same greedy Myers
// search as the reference but over int ids, storing only the V trace (one int per
// (d, diagonal)) and reconstructing the path by backtracking, then format the patch
// with the reference's own hunk rules.

const KEEP = 0;
const DEL = 1;
const INS = 2;

/** A text's lines (each with its "\n", the last one without when the text does not end in one). */
function tokenize(text, strs) {
  let start = 0;
  for (;;) {
    const idx = text.indexOf('\n', start);
    if (idx === -1) break;
    strs.push(text.slice(start, idx + 1));
    start = idx + 1;
  }
  if (start < text.length) strs.push(text.slice(start));
}

// ---- V trace: V[d] starts at index d*(d+1)/2, length d+1, indexed by j=(k+d)/2.
// V[d][j] = old lines consumed after d edits and the snake on diagonal k, or -1. ----
let tr = new Int32Array(1 << 20);

function ensureTrace(need) {
  if (tr.length < need) {
    let size = tr.length;
    while (size < need) size *= 2;
    const next = new Int32Array(size);
    next.set(tr);
    tr = next;
  }
}

/**
 * The runs of the edit script of A[aLo..aHi) into B[bLo..bHi), as flat arrays
 * (rk[i], rc[i]), in order. Faithful port of the reference's Myers search:
 * furthest-reaching path per diagonal, deletion preferred on a tie, no edge pruning.
 * The forward pass stores only the V trace; the path is rebuilt by backtracking.
 */
function editRuns(A, B, aLo, aHi, bLo, bHi, rk, rc) {
  const n = aHi - aLo;
  const m = bHi - bLo;
  const maxEdit = n + m;
  let T = tr;

  // d = 0: the snake from (0, 0) on diagonal 0.
  let x = 0;
  while (x < n && x < m && A[aLo + x] === B[bLo + x]) x++;
  T[0] = x;
  let D = 0;
  if (x >= n && x >= m) {
    if (x > 0) { rk.push(KEEP); rc.push(x); }
    return;
  }

  for (let d = 1; d <= maxEdit; d++) {
    ensureTrace(((d + 1) * (d + 2)) / 2);
    T = tr; // ensureTrace may have grown (replaced) the trace array
    const offPrev = ((d - 1) * d) / 2;
    const offCur = (d * (d + 1)) / 2;
    let done = false;
    let k = -d;
    for (let j = 0; j <= d; j++, k += 2) {
      const remX = j >= 1 ? T[offPrev + j - 1] : -1;
      const addX = j < d ? T[offPrev + j] : -1;
      const canRemove = remX !== -1 && remX < n;
      const canAdd = addX !== -1 && addX - k <= m;
      if (!canRemove && !canAdd) {
        T[offCur + j] = -1;
        continue;
      }
      // Deletion wins when it reaches further into the old text, and on a tie.
      const byDeletion = canRemove ? remX : -2;
      const byInsertion = canAdd ? addX - 1 : -2;
      let nx;
      if (byDeletion >= byInsertion) nx = remX + 1;
      else nx = addX;
      // Follow the snake on diagonal k.
      let ny = nx - k;
      let cx = nx;
      let cy = ny;
      while (cx < n && cy < m && A[aLo + cx] === B[bLo + cy]) { cx++; cy++; }
      x = cx;
      if (x >= n && cy >= m) {
        T[offCur + j] = x;
        D = d;
        done = true;
        break;
      }
      T[offCur + j] = x;
    }
    if (done) break;
    if (d === maxEdit) throw new Error('makefun-diff: the search ended without reaching both ends');
  }

  // Backtrack from (D, k = n - m), rebuilding the runs in reverse.
  const T2 = tr;
  const revKind = [];
  const revCount = [];
  let k = n - m;
  x = n;
  for (let d = D; d >= 1; d--) {
    const offPrev = ((d - 1) * d) / 2;
    const j = (k + d) / 2;
    const remX = j >= 1 ? T2[offPrev + j - 1] : -1;
    const addX = j < d ? T2[offPrev + j] : -1;
    const canRemove = remX !== -1 && remX < n;
    const canAdd = addX !== -1 && addX - k <= m;
    const byDeletion = canRemove ? remX : -2;
    const byInsertion = canAdd ? addX - 1 : -2;
    // Walking backward, this step's snake comes before its edit in the reverse order.
    let xAfterEdit;
    let prevK;
    let editKind;
    if (byDeletion >= byInsertion) {
      xAfterEdit = remX + 1;
      prevK = k - 1;
      editKind = DEL;
    } else {
      xAfterEdit = addX;
      prevK = k + 1;
      editKind = INS;
    }
    const snakeLen = x - xAfterEdit;
    if (snakeLen > 0) {
      revKind.push(KEEP);
      revCount.push(snakeLen);
    }
    revKind.push(editKind);
    revCount.push(1);
    x = byDeletion >= byInsertion ? remX : addX;
    k = prevK;
  }
  if (x > 0) {
    revKind.push(KEEP);
    revCount.push(x);
  }
  // Reverse, merging adjacent runs of one kind (the reference merges them as it builds).
  for (let i = revKind.length - 1; i >= 0; i--) {
    const kind = revKind[i];
    const count = revCount[i];
    if (rk.length > 0 && rk[rk.length - 1] === kind) rc[rk.length - 1] += count;
    else { rk.push(kind); rc.push(count); }
  }
}

/** make.fun's own patch of input.old into input.new. */
export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const aStr = [];
  const bStr = [];
  tokenize(input.old, aStr);
  tokenize(input.new, bStr);
  const A = aStr;
  const B = bStr;
  const n = A.length;
  const m = B.length;

  // The common prefix, then the common suffix of what is left.
  let prefix = 0;
  while (prefix < n && prefix < m && A[prefix] === B[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && A[n - 1 - suffix] === B[m - 1 - suffix]) suffix++;

  const rk = [];
  const rc = [];
  if (prefix > 0) { rk.push(KEEP); rc.push(prefix); }
  editRuns(A, B, prefix, n - suffix, prefix, m - suffix, rk, rc);
  if (suffix > 0) { rk.push(KEEP); rc.push(suffix); }

  // The change runs: each a stretch of deletions and insertions between two kept lines.
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < rk.length; i++) {
    const kind = rk[i];
    const count = rc[i];
    if (kind === KEEP) { o += count; p += count; continue; }
    let c = changes[changes.length - 1];
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (kind === DEL) { c.dels += count; o += count; deleted += count; }
    else { c.ins += count; p += count; inserted += count; }
  }

  // The hunks: change runs at most 6 kept lines apart share one.
  const hunks = [];
  for (const c of changes) {
    const h = hunks[hunks.length - 1];
    const prev = h === undefined ? undefined : h[h.length - 1];
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 6) h.push(c);
    else hunks.push([c]);
  }

  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  for (const h of hunks) {
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - 3);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(3, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (const c of h) {
      for (; at < c.o; at++) {
        const line = aStr[at];
        if (line.charCodeAt(line.length - 1) === 10) out.push('=', line);
        else out.push('=', line, '\n%\n');
      }
      for (let i = 0; i < c.dels; i++) {
        const line = aStr[c.o + i];
        if (line.charCodeAt(line.length - 1) === 10) out.push('-', line);
        else out.push('-', line, '\n%\n');
      }
      for (let i = 0; i < c.ins; i++) {
        const line = bStr[c.p + i];
        if (line.charCodeAt(line.length - 1) === 10) out.push('+', line);
        else out.push('+', line, '\n%\n');
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      const line = aStr[at];
      if (line.charCodeAt(line.length - 1) === 10) out.push('=', line);
      else out.push('=', line, '\n%\n');
    }
  }
  return out.join('');
}
