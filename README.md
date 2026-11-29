[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/zhenggangnan33-lang/diff-speed-01-run-20261126/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/zhenggangnan33-lang/diff-speed-01-run-20261126/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed: a faster drop-in for makefun-diff 1.0.0

`main.ts` reads every case from `/input/cases.json` and answers each with `run` from
`solve.js`, writing `/output/answers.json`. `solve.js` returns, for every case, exactly
the answer makefun-diff 1.0.0 returns — the same patch of `{ old, new }`, byte for byte —
only faster.

How it is faster: lines are compared as strings (no interning pass), and the Myers
greedy search runs over a compact V trace — one integer per `(d, diagonal)` — instead of
allocating a path object per step as the reference does. The edit script is rebuilt by
backtracking the trace, reproducing the reference's furthest-reaching paths, its
deletion-preferred tie-break, and its no-edge-pruning rule exactly. The patch formatting
follows the reference's hunk rules (3 lines of context, runs at most 6 kept lines apart
share a hunk, deletions before insertions).

Locally graded on the practice set with the kit's `grade-local`: all 4 cases identical
to the reference, deterministic across runs.
