# Rubik's Cube solver

A two-phase Rubik's Cube solver for the make.fun bounty "Build the best Rubik's Cube solver"
(`rubiks-cube-solver-01-run-20261129`, program/v1).

`main.ts` (Node 22, no dependencies, no install step) reads each instance's `cube.txt`
(54 facelet letters in U, R, F, D, L, B order) from `MAKEFUN_INPUT_DIR/<id>/` and writes a
solution move string (half-turn metric: `U`, `U2`, `U'`, ...) to
`MAKEFUN_OUTPUT_DIR/<id>/solution.txt`.

How it works: phase 1 orients every cubie and brings the four middle-slice edges into the
slice; phase 2 permutes inside that subgroup. Move and pruning tables are generated at
startup, including a combined twist+flip pruning table alongside the usual twist+slice and
flip+slice tables. The search tries several phase-1 depths, orders candidates by their
phase-2 lower bound, solves each phase 2 optimally under the remaining budget (with a cache
of optimal phase-2 results), and also searches the inverse cube and whole-cube rotations
that put each of the three axes (U/D, R/L, F/B) in the subgroup's role, keeping the shortest
total. All budgets count search nodes, never the clock — a fixed pool of 27,200,000 nodes for
the set, shared adaptively across cubes — so the output is deterministic.

Local run on the kit's practice set:

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

License: MIT (see `LICENSE`).
