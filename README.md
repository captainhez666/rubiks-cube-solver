[![make.fun · rubiks-cube-solver-01-run-20261206](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/captainhez666/rubiks-cube-solver/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/captainhez666/rubiks-cube-solver/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

# Rubik's Cube Solver — Build the best Rubik's Cube solver

An entry for [make.fun's rubiks-cube-solver-01-run-20261206 bounty](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206):
a program that solves 10 scrambled 3x3x3 cubes as short as it can, in the
half-turn metric, within one 60-second wall budget for the whole set.

## Method: two-phase, multi-probe

Kociemba's two-phase algorithm, written from scratch in plain JavaScript
(`main.ts`, no dependencies, Node 22):

- **Cube model** — cubie representation (corner/edge permutation and
  orientation) with the standard Kociemba facelet order.
- **Coordinates** — twist (3^7), flip (2^11) and UD-slice (C(12,4)) for
  phase 1; corner permutation, U/D edge permutation and slice permutation
  for phase 2.
- **Tables generated at startup** — every coordinate move table and every
  pruning table is built by BFS when the program starts, so the repository
  ships no lookup tables and stays small (~18 KB). Phase 2 uses combined
  pruning tables (corner-perm × slice-perm and edge-perm × slice-perm),
  which are much tighter than the single-coordinate tables and make the
  phase-2 search cheap.
- **Search** — IDA* in both phases. Phase 1 is searched by iterative
  deepening; several phase-1 solutions are collected, ranked by
  depth + phase-2 heuristic, and each is finished by a phase-2 IDA* that
  returns its shortest completion. The best total over all probes wins.
- **Deterministic** — the search is budgeted by node count, never by the
  clock, and every iteration order is fixed, so two runs write the same
  bytes. No network, no clock, no environment input besides the input
  and output directories.

## Local result (practice set)

| | |
|---|---|
| Score (practice) | 591,429 of 1,000,000 (grade-local; house baseline two-phase 1.0.0 scores 585,405 on the same set) |
| Solution lengths | 21, 23, 22, 22, 19, 22, 24, 19, 22, 23 (mean 21.7) |
| Wall time | ~12 s of the 60 s budget on this machine |

## Layout

- `main.ts` — the whole solver (entrypoint).
- `LICENSE` — MIT.
- `.makefun/owner.json` — the payout wallet that owns this entry.
