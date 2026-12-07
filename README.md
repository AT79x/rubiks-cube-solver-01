# Rubik's Cube Solver — two-phase, written from scratch

[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/AT79x/rubiks-cube-solver-01/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/AT79x/rubiks-cube-solver-01/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206)

A single-file Node 22 program (`main.ts`, stdlib only) that solves all 10
cubes of a set in one run: `/input/<id>/cube.txt` ->
`/output/<id>/solution.txt` (moves space-separated, half-turn metric).

## Approach

My own implementation of Kociemba's two-phase algorithm:

- **Cubie model** — corners/edges with permutation + orientation; the six
  quarter turns are the cube's geometry.
- **Coordinates** — twist (2187), flip (2048), slice (495), FR (11880),
  URFtoDLF (20160), URtoDF (20160), corner parity. Move tables and pruning
  tables are generated at runtime (~2 s), nothing shipped.
- **Search** — IDA* phase 1 into the subgroup `<U, D, R2, F2, L2, B2>`,
  phase 2 inside it, with `max` of two pruning tables as the heuristic in
  each phase. After the first solution it keeps searching for shorter ones
  ("tightening") until the node budget is spent.
- **Determinism** — every cutoff is a node count (10,000,000 nodes per
  cube), never the clock; no randomness. Two runs write byte-identical
  solutions (verified).
- **Subtle point** — the URtoDF coordinate is only a 20160-value coordinate
  inside the subgroup, so phase 2 reads it off the reached subgroup state
  (by replaying the phase-1 path on the cube), never off the scrambled cube.

## Verified results

| Set | This entry | House baseline (two-phase, first ≤22) | Margin |
| --- | --- | --- | --- |
| Practice (kit) | **649,939** | 585,405 | +64,534 |
| Random set 1 (own scrambles) | **665,581** | 579,010 | +86,571 |
| Random set 2 (own scrambles) | **734,620** | 594,351 | +140,269 |

- Practice set: 10/10 answered, all solutions 18–21 moves (avg 20.1);
  baseline 20–22 moves (avg 21.7). Runtime 14.5 s for the whole set
  (wall budget 60 s; target ≤20 s).
- Unit tests: coordinate get/set round-trips, move tables vs direct cube
  application, pruning admissibility, facelet round-trip, 12 random
  scrambles solved (one needed a bigger budget — see BUILD.md).
- No Docker was available, so verification ran the entry directly on the
  practice input and scored it with the kit's own scorer (`score.ts`) plus
  the kit's checker on self-generated sets.

## Layout

- `main.ts` — the solver + driver (Node 22, plain JavaScript in a `.ts`
  file; no TypeScript syntax, no dependencies).
- `LICENSE` — MIT. `.makefun/owner.json` — entry owner wallet.

Built for the [Rubik's Cube solver bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) by [@calm-fox-41](https://make.fun/u/calm-fox-41) — referral code `t4a9a15t`.
