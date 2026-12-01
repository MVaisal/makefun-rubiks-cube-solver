// Rubik's Cube solver for make.fun bounty rubiks-cube-solver-01-run-20261129 (program/v1).
// Two-phase search written for this entry: phase 1 orients all cubies and brings the four
// middle-slice edges into the slice; phase 2 permutes within that subgroup. Move and pruning
// tables are built at startup (including a combined twist+flip pruning table). The search
// keeps the shortest total found over several phase-1 depths, over the inverse cube, and
// over whole-cube rotations that put each of the three axes in the subgroup's role, under a
// fixed node budget (never the clock), so two runs
// on the same input write identical bytes. Input: MAKEFUN_INPUT_DIR/<id>/cube.txt (54 letters,
// faces U R F D L B). Output: MAKEFUN_OUTPUT_DIR/<id>/solution.txt (moves U, U2, U', ...).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------- cubie model ----------
// Corners: 0 URF, 1 UFL, 2 ULB, 3 UBR, 4 DFR, 5 DLF, 6 DBL, 7 DRB.
// Edges:   0 UR, 1 UF, 2 UL, 3 UB, 4 DR, 5 DF, 6 DL, 7 DB, 8 FR, 9 FL, 10 BL, 11 BR.
// Faces:   0 U, 1 R, 2 F, 3 D, 4 L, 5 B. Move m = face*3+power, power 0/1/2 = quarter/half/counter.
const FACE_LETTERS = 'URFDLB';
const QCP = [
  [3, 0, 1, 2, 4, 5, 6, 7],
  [4, 1, 2, 0, 7, 5, 6, 3],
  [1, 5, 2, 3, 0, 4, 6, 7],
  [0, 1, 2, 3, 5, 6, 7, 4],
  [0, 2, 6, 3, 4, 1, 5, 7],
  [0, 1, 3, 7, 4, 5, 2, 6],
];
const QCO = [
  [0, 0, 0, 0, 0, 0, 0, 0],
  [2, 0, 0, 1, 1, 0, 0, 2],
  [1, 2, 0, 0, 2, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 2, 0, 0, 2, 1, 0],
  [0, 0, 1, 2, 0, 0, 2, 1],
];
const QEP = [
  [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11],
  [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0],
  [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11],
  [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11],
  [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11],
  [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7],
];
const QEO = [
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1],
];

type Cubie = { cp: number[]; co: number[]; ep: number[]; eo: number[] };

function solvedCubie(): Cubie {
  return {
    cp: [0, 1, 2, 3, 4, 5, 6, 7],
    co: [0, 0, 0, 0, 0, 0, 0, 0],
    ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
}
function cloneCubie(c: Cubie): Cubie {
  return { cp: c.cp.slice(), co: c.co.slice(), ep: c.ep.slice(), eo: c.eo.slice() };
}
function copyInto(dst: Cubie, src: Cubie): void {
  for (let i = 0; i < 8; i++) {
    dst.cp[i] = src.cp[i];
    dst.co[i] = src.co[i];
  }
  for (let i = 0; i < 12; i++) {
    dst.ep[i] = src.ep[i];
    dst.eo[i] = src.eo[i];
  }
}
const midScratch: Cubie = solvedCubie();
// Scratch buffers for applyQuarter: fully overwritten on every call, never held across calls.
const _cp = new Array(8);
const _co = new Array(8);
const _ep = new Array(12);
const _eo = new Array(12);
function applyQuarter(c: Cubie, face: number): void {
  const mcp = QCP[face];
  const mco = QCO[face];
  const mep = QEP[face];
  const meo = QEO[face];
  for (let to = 0; to < 8; to++) {
    const from = mcp[to];
    _cp[to] = c.cp[from];
    _co[to] = (c.co[from] + mco[to]) % 3;
  }
  for (let to = 0; to < 12; to++) {
    const from = mep[to];
    _ep[to] = c.ep[from];
    _eo[to] = (c.eo[from] + meo[to]) % 2;
  }
  for (let i = 0; i < 8; i++) {
    c.cp[i] = _cp[i];
    c.co[i] = _co[i];
  }
  for (let i = 0; i < 12; i++) {
    c.ep[i] = _ep[i];
    c.eo[i] = _eo[i];
  }
}
function applyMove(c: Cubie, m: number): void {
  const face = (m / 3) | 0;
  const times = (m % 3) + 1;
  for (let k = 0; k < times; k++) applyQuarter(c, face);
}
function applyMoves(c: Cubie, moves: number[]): void {
  for (const m of moves) applyMove(c, m);
}
function isSolved(c: Cubie): boolean {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}
function inverseCubie(c: Cubie): Cubie {
  const r = solvedCubie();
  for (let i = 0; i < 8; i++) {
    r.cp[c.cp[i]] = i;
    r.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    r.ep[c.ep[i]] = i;
    r.eo[c.ep[i]] = c.eo[i];
  }
  return r;
}
function moveName(m: number): string {
  return FACE_LETTERS[(m / 3) | 0] + ['', '2', "'"][m % 3];
}
function invMove(m: number): number {
  const p = m % 3;
  return ((m / 3) | 0) * 3 + (p === 1 ? 1 : 2 - p);
}

// ---------- facelet string <-> cubie ----------
const FIDX = (face: string, n: number) => 9 * FACE_LETTERS.indexOf(face) + n - 1;
const CORNER_FACELET: number[][] = [
  [FIDX('U', 9), FIDX('R', 1), FIDX('F', 3)],
  [FIDX('U', 7), FIDX('F', 1), FIDX('L', 3)],
  [FIDX('U', 1), FIDX('L', 1), FIDX('B', 3)],
  [FIDX('U', 3), FIDX('B', 1), FIDX('R', 3)],
  [FIDX('D', 3), FIDX('F', 9), FIDX('R', 7)],
  [FIDX('D', 1), FIDX('L', 9), FIDX('F', 7)],
  [FIDX('D', 7), FIDX('B', 9), FIDX('L', 7)],
  [FIDX('D', 9), FIDX('R', 9), FIDX('B', 7)],
];
const EDGE_FACELET: number[][] = [
  [FIDX('U', 6), FIDX('R', 2)],
  [FIDX('U', 8), FIDX('F', 2)],
  [FIDX('U', 4), FIDX('L', 2)],
  [FIDX('U', 2), FIDX('B', 2)],
  [FIDX('D', 6), FIDX('R', 8)],
  [FIDX('D', 2), FIDX('F', 8)],
  [FIDX('D', 4), FIDX('L', 8)],
  [FIDX('D', 8), FIDX('B', 8)],
  [FIDX('F', 6), FIDX('R', 4)],
  [FIDX('F', 4), FIDX('L', 6)],
  [FIDX('B', 6), FIDX('L', 4)],
  [FIDX('B', 4), FIDX('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

function toFacelets(c: Cubie): string {
  const out = new Array(54).fill('');
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACE_LETTERS[i];
  for (let i = 0; i < 8; i++) {
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  }
  for (let i = 0; i < 12; i++) {
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  }
  return out.join('');
}
function fromFacelets(s: string): Cubie | null {
  if (!/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACE_LETTERS[i]) return null;
  const c = solvedCubie();
  const seenC = new Set<number>();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex(
      (cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2,
    );
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set<number>();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

// ---------- coordinates ----------
function twistCoord(co: number[]): number {
  let v = 0;
  for (let i = 0; i < 7; i++) v = v * 3 + co[i];
  return v;
}
function setTwist(co: number[], v: number): void {
  let sum = 0;
  for (let i = 6; i >= 0; i--) {
    co[i] = v % 3;
    sum += co[i];
    v = (v / 3) | 0;
  }
  co[7] = (3 - (sum % 3)) % 3;
}
function flipCoord(eo: number[]): number {
  let v = 0;
  for (let i = 0; i < 11; i++) v = v * 2 + eo[i];
  return v;
}
function setFlip(eo: number[], v: number): void {
  let sum = 0;
  for (let i = 10; i >= 0; i--) {
    eo[i] = v % 2;
    sum += eo[i];
    v = (v / 2) | 0;
  }
  eo[11] = sum % 2;
}
const BINOM: number[][] = (() => {
  const b: number[][] = [];
  for (let n = 0; n <= 12; n++) {
    b.push(new Array(13).fill(0));
    b[n][0] = 1;
    for (let k = 1; k <= n; k++) b[n][k] = (b[n - 1][k - 1] || 0) + (b[n - 1][k] || 0);
  }
  return b;
})();
function sliceCoord(ep: number[]): number {
  const pos: number[] = [];
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) pos.push(i);
  // pos has 4 entries p0<p1<p2<p3; solved positions 8,9,10,11 must rank 0.
  const s = BINOM[pos[0]][1] + BINOM[pos[1]][2] + BINOM[pos[2]][3] + BINOM[pos[3]][4];
  return 494 - s;
}
function setSlice(ep: number[], v: number): void {
  let s = 494 - v;
  const pos = [0, 0, 0, 0];
  for (let k = 4; k >= 1; k--) {
    let p = k - 1;
    while (p + 1 <= 11 && BINOM[p + 1][k] <= s) p++;
    pos[k - 1] = p;
    s -= BINOM[p][k];
  }
  const isSlice = new Array(12).fill(false);
  for (const p of pos) isSlice[p] = true;
  let a = 0;
  let b = 8;
  for (let i = 0; i < 12; i++) ep[i] = isSlice[i] ? b++ : a++;
}
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function permRank(p: number[]): number {
  const n = p.length;
  let v = 0;
  for (let i = 0; i < n; i++) {
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[j] < p[i]) cnt++;
    v += cnt * FACT[n - 1 - i];
  }
  return v;
}
function permUnrank(v: number, n: number): number[] {
  const avail: number[] = [];
  for (let i = 0; i < n; i++) avail.push(i);
  const p: number[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const f = FACT[i];
    const idx = Math.floor(v / f);
    v -= idx * f;
    p.push(avail.splice(idx, 1)[0]);
  }
  return p;
}
function cpCoord(cp: number[]): number {
  return permRank(cp);
}
function permRankRange(p: number[], start: number, n: number, sub: number): number {
  let v = 0;
  for (let i = 0; i < n; i++) {
    const a = p[start + i] - sub;
    let cnt = 0;
    for (let j = i + 1; j < n; j++) if (p[start + j] - sub < a) cnt++;
    v += cnt * FACT[n - 1 - i];
  }
  return v;
}
function epCoord(ep: number[]): number {
  return permRankRange(ep, 0, 8, 0);
}
function spCoord(ep: number[]): number {
  return permRankRange(ep, 8, 4, 8);
}

// ---------- tables (built once at startup) ----------
const PHASE2_MOVES = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
let twistMove: Uint16Array;
let flipMove: Uint16Array;
let sliceMove: Uint16Array;
let cpMove: Uint32Array;
let epMove: Uint32Array;
let spMove: Uint8Array;
let pruneTS: Uint8Array;
let pruneFS: Uint8Array;
let pruneTF: Uint8Array;
let pruneCS: Uint8Array;
let pruneES: Uint8Array;

function buildTables(): void {
  twistMove = new Uint16Array(2187 * 18);
  flipMove = new Uint16Array(2048 * 18);
  sliceMove = new Uint16Array(495 * 18);
  cpMove = new Uint32Array(40320 * 10);
  epMove = new Uint32Array(40320 * 10);
  spMove = new Uint8Array(24 * 10);

  for (let t = 0; t < 2187; t++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      setTwist(c.co, t);
      applyMove(c, m);
      twistMove[t * 18 + m] = twistCoord(c.co);
    }
  }
  for (let f = 0; f < 2048; f++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      setFlip(c.eo, f);
      applyMove(c, m);
      flipMove[f * 18 + m] = flipCoord(c.eo);
    }
  }
  for (let s = 0; s < 495; s++) {
    for (let m = 0; m < 18; m++) {
      const c = solvedCubie();
      setSlice(c.ep, s);
      applyMove(c, m);
      sliceMove[s * 18 + m] = sliceCoord(c.ep);
    }
  }
  for (let v = 0; v < 40320; v++) {
    const perm = permUnrank(v, 8);
    for (let k = 0; k < 10; k++) {
      const c = solvedCubie();
      c.cp = perm.slice();
      applyMove(c, PHASE2_MOVES[k]);
      cpMove[v * 10 + k] = cpCoord(c.cp);
      const d = solvedCubie();
      for (let i = 0; i < 8; i++) d.ep[i] = perm[i];
      applyMove(d, PHASE2_MOVES[k]);
      epMove[v * 10 + k] = epCoord(d.ep);
    }
  }
  for (let v = 0; v < 24; v++) {
    const perm = permUnrank(v, 4);
    for (let k = 0; k < 10; k++) {
      const c = solvedCubie();
      for (let i = 0; i < 4; i++) c.ep[8 + i] = 8 + perm[i];
      applyMove(c, PHASE2_MOVES[k]);
      spMove[v * 10 + k] = spCoord(c.ep);
    }
  }

  pruneTS = new Uint8Array(2187 * 495).fill(255);
  pruneFS = new Uint8Array(2048 * 495).fill(255);
  pruneTF = new Uint8Array(2187 * 2048).fill(255);
  pruneCS = new Uint8Array(40320 * 24).fill(255);
  pruneES = new Uint8Array(40320 * 24).fill(255);
  bfsPhase1(pruneTS, twistMove);
  bfsPhase1(pruneFS, flipMove);
  bfsTwistFlip();
  bfsPhase2(pruneCS, cpMove);
  bfsPhase2(pruneES, epMove);
}
function bfsPhase1(table: Uint8Array, moveA: Uint16Array): void {
  table[0] = 0;
  let frontier: number[] = [0];
  let depth = 0;
  while (frontier.length > 0) {
    depth++;
    const next: number[] = [];
    for (const state of frontier) {
      const a = Math.floor(state / 495);
      const s = state % 495;
      for (let m = 0; m < 18; m++) {
        const ns = moveA[a * 18 + m] * 495 + sliceMove[s * 18 + m];
        if (table[ns] === 255) {
          table[ns] = depth;
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
}
function bfsTwistFlip(): void {
  pruneTF[0] = 0;
  let frontier: number[] = [0];
  let depth = 0;
  while (frontier.length > 0) {
    depth++;
    const next: number[] = [];
    for (const state of frontier) {
      const tw = Math.floor(state / 2048);
      const fl = state % 2048;
      for (let m = 0; m < 18; m++) {
        const ns = twistMove[tw * 18 + m] * 2048 + flipMove[fl * 18 + m];
        if (pruneTF[ns] === 255) {
          pruneTF[ns] = depth;
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
}
function bfsPhase2(table: Uint8Array, moveA: Uint32Array): void {
  table[0] = 0;
  let frontier: number[] = [0];
  let depth = 0;
  while (frontier.length > 0) {
    depth++;
    const next: number[] = [];
    for (const state of frontier) {
      const a = Math.floor(state / 24);
      const s = state % 24;
      for (let k = 0; k < 10; k++) {
        const ns = moveA[a * 10 + k] * 24 + spMove[s * 10 + k];
        if (table[ns] === 255) {
          table[ns] = depth;
          next.push(ns);
        }
      }
    }
    frontier = next;
  }
}
function phase1H(twist: number, flip: number, slice: number): number {
  const a = pruneTS[twist * 495 + slice];
  const b = pruneFS[flip * 495 + slice];
  const c = pruneTF[twist * 2048 + flip];
  return a > b ? (a > c ? a : c) : b > c ? b : c;
}
function phase2H(cp: number, ep: number, sp: number): number {
  const a = pruneCS[cp * 24 + sp];
  const b = pruneES[ep * 24 + sp];
  return a > b ? a : b;
}

// ---------- search budgets (node counts only, never the clock) ----------
const TOTAL_NODE_POOL = 27200000; // whole set of 10 cubes
const MIN_CUBE_BUDGET = 1200000; // always enough to answer every cube
const ENUM_NODES_PER_DEPTH = 2000000; // phase-1 enumeration cap per depth
const CAND_COLLECT_CAP = 48000; // phase-1 finishes kept while enumerating one depth
const CAND_KEEP = 4800; // finishes per depth that get a phase-2 solve, best lower bound first
const PHASE2_CAP = 480000; // nodes per single phase-2 solve

let spent = 0; // nodes spent on the current cube
let orientLimit = 0; // spent value at which the current orientation stops
let enumNodes = 0;
let enumLimit = 0;
let enumStop = false;
let p2Nodes = 0;
let p2Limit = 0;
let p2Stop = false;
let budgetHit = false;

function allowedAfter(lastFace: number, face: number): boolean {
  if (lastFace < 0) return true;
  if (face === lastFace) return false;
  // Opposite faces commute: keep one order only (smaller face number first).
  if (face % 3 === lastFace % 3 && face < lastFace) return false;
  return true;
}

// Phase-2 results cache: optimal path found, or the largest depth proven to hold no solution.
// Lookups only (never iterated), so it cannot affect determinism.
type P2Entry = { len: number; path: number[] } | { gt: number };
const p2Cache = new Map<number, P2Entry>();
function p2Key(cp: number, ep: number, sp: number): number {
  return (cp * 40320 + ep) * 24 + sp;
}

const dfs2CandK: Int16Array[] = [];
const dfs2CandH: Int16Array[] = [];
for (let i = 0; i < 20; i++) {
  dfs2CandK.push(new Int16Array(10));
  dfs2CandH.push(new Int16Array(10));
}

function phase2Solve(cp: number, ep: number, sp: number, maxDepth: number): number[] | null {
  if (cp === 0 && ep === 0 && sp === 0) return [];
  const key = p2Key(cp, ep, sp);
  const ent = p2Cache.get(key);
  if (ent !== undefined) {
    if ('path' in ent) {
      if (ent.len <= maxDepth) return ent.path.slice();
      return null;
    }
    if (ent.gt >= maxDepth) return null;
  }
  const lower = phase2H(cp, ep, sp);
  if (lower > maxDepth) return null;
  p2Nodes = 0;
  p2Limit = PHASE2_CAP;
  p2Stop = false;
  const path: number[] = [];
  let provenGt = ent !== undefined && 'gt' in ent ? ent.gt : lower - 1;
  for (let bound = Math.max(lower, provenGt + 1); bound <= maxDepth; bound++) {
    path.length = 0;
    if (dfs2(cp, ep, sp, 0, bound, -1, path)) {
      const found = path.slice();
      p2Cache.set(key, { len: found.length, path: found });
      return found.slice();
    }
    if (budgetHit || p2Stop) {
      if (provenGt >= lower - 1 && provenGt > (ent !== undefined && 'gt' in ent ? ent.gt : -1)) {
        p2Cache.set(key, { gt: provenGt });
      }
      return null;
    }
    provenGt = bound;
  }
  p2Cache.set(key, { gt: maxDepth });
  return null;
}
function dfs2(cp: number, ep: number, sp: number, depth: number, bound: number, lastFace: number, path: number[]): boolean {
  if (budgetHit || p2Stop) return false;
  spent++;
  p2Nodes++;
  if (spent > orientLimit) {
    budgetHit = true;
    return false;
  }
  if (p2Nodes > p2Limit) {
    p2Stop = true;
    return false;
  }
  if (depth === bound) return cp === 0 && ep === 0 && sp === 0;
  const h = phase2H(cp, ep, sp);
  if (depth + h > bound) return false;
  // Try moves that lower the bound first (ties by move number): same search, found sooner.
  const candK = dfs2CandK[depth];
  const candH = dfs2CandH[depth];
  let n = 0;
  for (let k = 0; k < 10; k++) {
    const m = PHASE2_MOVES[k];
    const face = (m / 3) | 0;
    if (!allowedAfter(lastFace, face)) continue;
    const ncp = cpMove[cp * 10 + k];
    const nep = epMove[ep * 10 + k];
    const nsp = spMove[sp * 10 + k];
    const nh = phase2H(ncp, nep, nsp);
    if (depth + 1 + nh > bound) continue;
    candK[n] = k;
    candH[n] = nh;
    n++;
  }
  for (let i = 1; i < n; i++) {
    const kk = candK[i];
    const hh = candH[i];
    const mm = PHASE2_MOVES[kk];
    let j = i - 1;
    while (j >= 0 && (candH[j] > hh || (candH[j] === hh && PHASE2_MOVES[candK[j]] > mm))) {
      candK[j + 1] = candK[j];
      candH[j + 1] = candH[j];
      j--;
    }
    candK[j + 1] = kk;
    candH[j + 1] = hh;
  }
  for (let i = 0; i < n; i++) {
    const k = candK[i];
    const m = PHASE2_MOVES[k];
    path.push(m);
    if (dfs2(cpMove[cp * 10 + k], epMove[ep * 10 + k], spMove[sp * 10 + k], depth + 1, bound, (m / 3) | 0, path)) {
      return true;
    }
    path.pop();
    if (budgetHit || p2Stop) return false;
  }
  return false;
}

type Cand = { p1: number[]; cp: number; ep: number; sp: number; h2: number };
const dfs1CandM: Int16Array[] = [];
const dfs1CandH: Int16Array[] = [];
for (let i = 0; i < 13; i++) {
  dfs1CandM.push(new Int16Array(18));
  dfs1CandH.push(new Int16Array(18));
}

// ---------- whole-cube rotations ----------
// The phase-2 subgroup is tied to the U/D axis. Rotating the whole cube puts a different
// axis (R/L or F/B) in that role, which often reaches a shorter total. A rotation is a
// signed permutation M of sticker positions/normals (3D coordinates: x=R, y=U, z=F);
// letters are renamed by the same M so centres stay standard, and solution moves map
// back through the inverse rename. Verified against the kit's cube model.
type Rot = { perm: number[]; invRename: number[] };
function faceletGeom(): { p: number[]; n: number[] }[] {
  const g: { p: number[]; n: number[] }[] = [];
  const push = (p: number[], n: number[]) => g.push({ p, n });
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, 1, r - 1], [0, 1, 0]); // U
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([1, 1 - r, 1 - c], [1, 0, 0]); // R
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, 1 - r, 1], [0, 0, 1]); // F
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([c - 1, -1, 1 - r], [0, -1, 0]); // D
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([-1, 1 - r, c - 1], [-1, 0, 0]); // L
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) push([1 - c, 1 - r, -1], [0, 0, -1]); // B
  return g;
}
const FACE_NORMALS = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0], [-1, 0, 0], [0, 0, -1]];
function makeRot(M: number[][]): Rot {
  const geom = faceletGeom();
  const applyM = (v: number[]) => [
    M[0][0] * v[0] + M[0][1] * v[1] + M[0][2] * v[2],
    M[1][0] * v[0] + M[1][1] * v[1] + M[1][2] * v[2],
    M[2][0] * v[0] + M[2][1] * v[1] + M[2][2] * v[2],
  ];
  const eq = (a: number[], b: number[]) => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];
  const perm = new Array(54);
  for (let i = 0; i < 54; i++) {
    const p2 = applyM(geom[i].p);
    const n2 = applyM(geom[i].n);
    perm[i] = geom.findIndex((g) => eq(g.p, p2) && eq(g.n, n2));
  }
  const rename = FACE_NORMALS.map((n) => FACE_NORMALS.findIndex((x) => eq(x, applyM(n))));
  const invRename = new Array(6);
  rename.forEach((f2, f) => {
    invRename[f2] = f;
  });
  // perm maps source facelet -> dest facelet; store also the rename for rotateFacelets.
  return { perm, invRename, rename } as Rot & { rename: number[] };
}
const ROTATIONS: (Rot & { rename: number[] })[] = [
  makeRot([[1, 0, 0], [0, 1, 0], [0, 0, 1]]), // identity: U/D axis
  makeRot([[0, -1, 0], [1, 0, 0], [0, 0, 1]]), // about F axis: R/L axis takes the U/D role
  makeRot([[1, 0, 0], [0, 0, -1], [0, 1, 0]]), // about R axis: F/B axis takes the U/D role
];
function rotateFacelets(s: string, rot: Rot & { rename: number[] }): string {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[rot.perm[i]] = FACE_LETTERS[rot.rename[FACE_LETTERS.indexOf(s[i])]];
  return out.join('');
}
function mapMovesBack(moves: number[], rot: Rot): number[] {
  return moves.map((m) => rot.invRename[(m / 3) | 0] * 3 + (m % 3));
}

function searchOrientation(start: Cubie, subBudget: number, bestLen: number): number[] | null {
  orientLimit = spent + subBudget;
  budgetHit = false;
  let localBest: number[] | null = null;
  const limit = () => Math.min(bestLen, localBest === null ? Infinity : localBest.length);
  const t0 = twistCoord(start.co);
  const f0 = flipCoord(start.eo);
  const s0 = sliceCoord(start.ep);
  const lower1 = phase1H(t0, f0, s0);
  for (let d1 = lower1; d1 <= 12; d1++) {
    if (d1 >= limit()) break;
    if (budgetHit || spent >= orientLimit) break;
    // Enumerate this depth's phase-1 finishes under their own cap, keeping every
    // finish found even when the cap stops the enumeration early.
    const cands: Cand[] = [];
    const seen = new Set<number>();
    enumNodes = 0;
    enumLimit = Math.min(ENUM_NODES_PER_DEPTH, orientLimit - spent);
    enumStop = false;
    const path1: number[] = [];
    dfs1(start, t0, f0, s0, 0, d1, -1, path1, (p1) => {
      if (cands.length >= CAND_COLLECT_CAP) {
        enumStop = true;
        return;
      }
      copyInto(midScratch, start);
      applyMoves(midScratch, p1);
      const cp = cpCoord(midScratch.cp);
      const ep = epCoord(midScratch.ep);
      const sp = spCoord(midScratch.ep);
      const h2 = phase2H(cp, ep, sp);
      if (d1 + h2 >= limit()) return;
      const key = p2Key(cp, ep, sp);
      if (seen.has(key)) return;
      seen.add(key);
      cands.push({ p1, cp, ep, sp, h2 });
    });
    cands.sort((a, b) => {
      if (a.h2 !== b.h2) return a.h2 - b.h2;
      for (let i = 0; i < a.p1.length; i++) {
        if (a.p1[i] !== b.p1[i]) return a.p1[i] - b.p1[i];
      }
      return 0;
    });
    const keep = Math.min(cands.length, CAND_KEEP);
    for (let ci = 0; ci < keep; ci++) {
      const cand = cands[ci];
      if (budgetHit || spent >= orientLimit) break;
      if (d1 + cand.h2 >= limit()) break;
      const maxP2 = limit() === Infinity ? 18 : limit() - 1 - d1;
      if (maxP2 < 0) break;
      const p2 = phase2Solve(cand.cp, cand.ep, cand.sp, maxP2);
      if (p2 === null) continue;
      const full = simplifyMoves(cand.p1.concat(p2));
      if (localBest === null || full.length < localBest.length) localBest = full;
    }
  }
  return localBest;
}

function solveOne(cube: Cubie, budget: number): { moves: number[]; used: number } {
  spent = 0;
  if (isSolved(cube)) return { moves: [], used: 0 };
  let best: number[] | null = null;
  const facelets = toFacelets(cube);
  // Six views of the same cube: three axes, each forward and inverse. Fixed shares of
  // the cube's node budget; nodes a view does not spend carry to the views after it.
  const shares = [0.2, 0.17, 0.17, 0.16, 0.15, 0.15];
  let carry = 0;
  let view = 0;
  for (let r = 0; r < ROTATIONS.length; r++) {
    const rot = ROTATIONS[r];
    const frameCube = r === 0 ? cube : fromFacelets(rotateFacelets(facelets, rot));
    if (frameCube === null) continue;
    for (let inv = 0; inv < 2; inv++) {
      const start = inv === 0 ? frameCube : inverseCubie(frameCube);
      const sub = Math.floor(budget * shares[view]) + carry;
      view++;
      let res = searchOrientation(start, sub, best === null ? Infinity : best.length);
      carry = Math.max(0, orientLimit - spent);
      if (res === null) continue;
      if (inv === 1) res = invertMoves(res);
      res = simplifyMoves(mapMovesBack(res, rot));
      if (best === null || res.length < best.length) best = res;
    }
  }
  if (best === null) {
    // Should not happen with correct tables; retry the plain view with a larger share.
    const res = searchOrientation(cube, budget, Infinity);
    if (res !== null) best = res;
  }
  return { moves: best ?? [], used: spent };
}
function dfs1(
  start: Cubie,
  twist: number,
  flip: number,
  slice: number,
  depth: number,
  bound: number,
  lastFace: number,
  path: number[],
  onGoal: (p: number[]) => void,
): void {
  if (budgetHit || enumStop) return;
  spent++;
  enumNodes++;
  if (spent > orientLimit) {
    budgetHit = true;
    return;
  }
  if (enumNodes > enumLimit) {
    enumStop = true;
    return;
  }
  if (depth === bound) {
    if (twist === 0 && flip === 0 && slice === 0) onGoal(path.slice());
    return;
  }
  const h = phase1H(twist, flip, slice);
  if (depth + h > bound) return;
  const candM = dfs1CandM[depth];
  const candH = dfs1CandH[depth];
  let n = 0;
  for (let m = 0; m < 18; m++) {
    const face = (m / 3) | 0;
    if (!allowedAfter(lastFace, face)) continue;
    const tw = twistMove[twist * 18 + m];
    const fl = flipMove[flip * 18 + m];
    const sl = sliceMove[slice * 18 + m];
    const nh = phase1H(tw, fl, sl);
    if (depth + 1 + nh > bound) continue;
    candM[n] = m;
    candH[n] = nh;
    n++;
  }
  for (let i = 1; i < n; i++) {
    const mm = candM[i];
    const hh = candH[i];
    let j = i - 1;
    while (j >= 0 && (candH[j] > hh || (candH[j] === hh && candM[j] > mm))) {
      candM[j + 1] = candM[j];
      candH[j + 1] = candH[j];
      j--;
    }
    candM[j + 1] = mm;
    candH[j + 1] = hh;
  }
  for (let i = 0; i < n; i++) {
    const m = candM[i];
    path.push(m);
    dfs1(
      start,
      twistMove[twist * 18 + m],
      flipMove[flip * 18 + m],
      sliceMove[slice * 18 + m],
      depth + 1,
      bound,
      (m / 3) | 0,
      path,
      onGoal,
    );
    path.pop();
    if (budgetHit || enumStop) return;
  }
}
function invertMoves(moves: number[]): number[] {
  const out: number[] = [];
  for (let i = moves.length - 1; i >= 0; i--) {
    out.push(invMove(moves[i]));
  }
  return out;
}
function simplifyMoves(moves: number[]): number[] {
  // Merge same-face neighbours; opposite faces commute, so bubble them together first.
  const q = (m: number) => (m % 3) + 1; // quarter turns 1..3
  const fromQ = (face: number, quarters: number) => face * 3 + (quarters - 1);
  let arr = moves.slice();
  let changed = true;
  while (changed) {
    changed = false;
    const out: number[] = [];
    for (const m of arr) {
      if (out.length > 0) {
        const last = out[out.length - 1];
        const lf = (last / 3) | 0;
        const mf = (m / 3) | 0;
        if (lf === mf) {
          out.pop();
          const sum = (q(last) + q(m)) % 4;
          if (sum !== 0) out.push(fromQ(lf, sum));
          changed = true;
          continue;
        }
      }
      out.push(m);
    }
    arr = out;
    // X Y X with Y opposite X -> Y X X (then the merge above applies next pass).
    for (let i = 0; i + 2 < arr.length; i++) {
      const f0 = (arr[i] / 3) | 0;
      const f1 = (arr[i + 1] / 3) | 0;
      const f2 = (arr[i + 2] / 3) | 0;
      if (f0 === f2 && f1 % 3 === f0 % 3 && f1 !== f0) {
        const tmp = arr[i + 1];
        arr[i + 1] = arr[i + 2];
        arr[i + 2] = tmp;
        changed = true;
      }
    }
  }
  return arr;
}

// ---------- entry ----------
function main(): void {
  const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  buildTables();
  const ids = readdirSync(inputDir).sort();
  let poolSpent = 0;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i];
    const text = readFileSync(join(inputDir, id, 'cube.txt'), 'utf8').trim();
    const cube = fromFacelets(text);
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    // Deterministic adaptive share: each cube may borrow 30% above an equal share of
    // what is left; nodes a cube does not spend stay in the pool for the cubes after it.
    const cubesLeft = ids.length - i;
    const remaining = TOTAL_NODE_POOL - poolSpent;
    let budget = cubesLeft === 1 ? remaining : Math.floor((remaining * 13) / (10 * cubesLeft));
    if (budget < MIN_CUBE_BUDGET) budget = MIN_CUBE_BUDGET;
    const { moves, used } = solveOne(cube, budget);
    poolSpent += used;
    mkdirSync(join(outputDir, id), { recursive: true });
    writeFileSync(join(outputDir, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
  }
}
main();
