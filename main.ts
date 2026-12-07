// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
// Kociemba two-phase algorithm, written from scratch: cubie model, coordinate
// move tables and pruning tables generated at startup, IDA* in both phases,
// several phase-1 probes per cube with the shortest total kept. Deterministic:
// the search is budgeted by node count, never by the clock, and every
// iteration order is fixed, so two runs write the same bytes.
//
// Input:  /input/<id>/cube.txt (54-letter Kociemba facelet string)
// Output: /output/<id>/solution.txt (moves separated by spaces, half-turn metric)
// Node 22 runs this file as-is; plain JavaScript, no dependencies.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const FACES = 'URFDLB';

// The six clockwise face turns as cubie permutations and orientation changes.
// Corners URF, UFL, ULB, UBR, DFR, DLF, DBL, DRB; edges UR, UF, UL, UB, DR, DF,
// DL, DB, FR, FL, BL, BR. (Standard Kociemba data, as in cubejs / the kit's
// own cube model; the solver, tables and search around it are this entry's.)
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

// Facelet positions (Kociemba order U, R, F, D, L, B; 9 per face, row by row
// as seen from outside with U up; F at the bottom of U's picture, F at the
// top of D's). f(face, n) is the 0-based index of facelet n (1..9) of a face.
const f = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function cubeFromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = { cp: new Array(8), co: new Array(8), ep: new Array(12), eo: new Array(12) };
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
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
  return c;
}

// ---------- 18 move tables (face*3+power; power 0 quarter, 1 half, 2 counter) ----------
function applyBasic(c, b) {
  const cp = new Array(8); const co = new Array(8);
  const ep = new Array(12); const eo = new Array(12);
  for (let i = 0; i < 8; i++) { cp[i] = c.cp[b.cp[i]]; co[i] = (c.co[b.cp[i]] + b.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { ep[i] = c.ep[b.ep[i]]; eo[i] = (c.eo[b.ep[i]] + b.eo[i]) % 2; }
  return { cp, co, ep, eo };
}
const MV = [];
for (let face = 0; face < 6; face++) {
  for (let p = 0; p < 3; p++) {
    let c = { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    for (let k = 0; k <= p; k++) c = applyBasic(c, BASIC[face]);
    MV.push(c);
  }
}
export const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];
export function applyMoves(cube, moves) {
  let c = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
  for (const m of moves) c = applyBasic(c, MV[m]);
  return c;
}
export function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------- coordinates ----------
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  let r = 1;
  for (let i = 0; i < k; i++) r = (r * (n - i)) / (i + 1);
  return r;
}
export function twistOf(co) { let t = 0; for (let i = 0; i < 7; i++) t = 3 * t + co[i]; return t; }
export function flipOf(eo) { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + eo[i]; return v; }
export function sliceOf(ep) {
  let s = 0; let k = 0;
  for (let i = 0; i < 12; i++) if (ep[i] >= 8) s += cnk(i, ++k);
  return s;
}
const SLICE_SOLVED = 494;
function permIndex(a, n) {
  let x = 0;
  for (let i = 0; i < n; i++) {
    let c = 0;
    for (let j = i + 1; j < n; j++) if (a[j] < a[i]) c++;
    x += c * FACT[n - 1 - i];
  }
  return x;
}
export function cpOf(cp) { return permIndex(cp, 8); }
export function ep8Of(ep) { return permIndex(ep.slice(0, 8), 8); }
export function spOf(ep) { return permIndex(ep.slice(8, 12).map((v) => v - 8), 4); }

function coFromTwist(t) {
  const co = new Array(8).fill(0);
  let s = 0;
  for (let i = 6; i >= 0; i--) { co[i] = t % 3; s += co[i]; t = (t / 3) | 0; }
  co[7] = (3 - (s % 3)) % 3;
  return co;
}
function eoFromFlip(v) {
  const eo = new Array(12).fill(0);
  let s = 0;
  for (let i = 10; i >= 0; i--) { eo[i] = v % 2; s += eo[i]; v = (v / 2) | 0; }
  eo[11] = s % 2;
  return eo;
}
function epFromSlice(s) {
  const ep = new Array(12).fill(-1);
  let k = 4;
  for (let i = 11; i >= 0; i--) {
    const c = cnk(i, k);
    if (s >= c) { ep[i] = 7 + k; s -= c; k--; }
  }
  let v = 0;
  for (let i = 0; i < 12; i++) if (ep[i] < 0) ep[i] = v++;
  return ep;
}
function permFromIndex(x, values) {
  const a = values.slice();
  const out = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    const f = FACT[values.length - 1 - i];
    const d = (x / f) | 0;
    x %= f;
    out[i] = a.splice(d, 1)[0];
  }
  return out;
}

// ---------- coordinate move tables (generated at startup) ----------
function buildCoordTables() {
  const twM = new Int16Array(2187 * 18);
  const flM = new Int16Array(2048 * 18);
  const slM = new Int16Array(495 * 18);
  for (let t = 0; t < 2187; t++) {
    const co = coFromTwist(t);
    for (let m = 0; m < 18; m++) {
      const mv = MV[m];
      const nc = new Array(8);
      for (let i = 0; i < 8; i++) nc[i] = (co[mv.cp[i]] + mv.co[i]) % 3;
      twM[t * 18 + m] = twistOf(nc);
    }
  }
  for (let v = 0; v < 2048; v++) {
    const eo = eoFromFlip(v);
    for (let m = 0; m < 18; m++) {
      const mv = MV[m];
      const ne = new Array(12);
      for (let i = 0; i < 12; i++) ne[i] = (eo[mv.ep[i]] + mv.eo[i]) % 2;
      flM[v * 18 + m] = flipOf(ne);
    }
  }
  for (let s = 0; s < 495; s++) {
    const ep = epFromSlice(s);
    for (let m = 0; m < 18; m++) {
      const mv = MV[m];
      const ne = new Array(12);
      for (let i = 0; i < 12; i++) ne[i] = ep[mv.ep[i]];
      slM[s * 18 + m] = sliceOf(ne);
    }
  }
  return { twM, flM, slM };
}

// Phase-2 moves: U, U2, U', D, D2, D', R2, F2, L2, B2 (moves 0,1,2,9,10,11,4,7,13,16)
const G1 = [0, 1, 2, 9, 10, 11, 4, 7, 13, 16];
function buildPhase2Tables() {
  const cpM = new Int32Array(40320 * 10);
  const epM = new Int32Array(40320 * 10);
  const spM = new Int16Array(24 * 10);
  for (let c = 0; c < 40320; c++) {
    const cp = permFromIndex(c, [0, 1, 2, 3, 4, 5, 6, 7]);
    for (let i = 0; i < 10; i++) {
      const mv = MV[G1[i]];
      const nc = new Array(8);
      for (let j = 0; j < 8; j++) nc[j] = cp[mv.cp[j]];
      cpM[c * 10 + i] = permIndex(nc, 8);
    }
  }
  for (let e = 0; e < 40320; e++) {
    const ep = permFromIndex(e, [0, 1, 2, 3, 4, 5, 6, 7]).concat([8, 9, 10, 11]);
    for (let i = 0; i < 10; i++) {
      const mv = MV[G1[i]];
      const ne = new Array(12);
      for (let j = 0; j < 12; j++) ne[j] = ep[mv.ep[j]];
      epM[e * 10 + i] = permIndex(ne.slice(0, 8), 8);
    }
  }
  for (let s = 0; s < 24; s++) {
    const ep = [0, 1, 2, 3, 4, 5, 6, 7].concat(permFromIndex(s, [8, 9, 10, 11]));
    for (let i = 0; i < 10; i++) {
      const mv = MV[G1[i]];
      const ne = new Array(12);
      for (let j = 0; j < 12; j++) ne[j] = ep[mv.ep[j]];
      spM[s * 10 + i] = permIndex(ne.slice(8, 12).map((v) => v - 8), 4);
    }
  }
  return { cpM, epM, spM };
}

// ---------- pruning tables (BFS depth from solved) ----------
function bfsPrune(n, start, next) {
  const d = new Int8Array(n).fill(-1);
  d[start] = 0;
  const q = [start];
  let head = 0;
  while (head < q.length) {
    const s = q[head++];
    for (let m = 0; m < next[1]; m++) {
      const t = next[0](s, m);
      if (d[t] < 0) { d[t] = d[s] + 1; q.push(t); }
    }
  }
  return d;
}
function buildPruneTables(T) {
  const pTw = bfsPrune(2187, 0, [(s, m) => T.twM[s * 18 + m], 18]);
  const pFl = bfsPrune(2048, 0, [(s, m) => T.flM[s * 18 + m], 18]);
  const pSl = bfsPrune(495, SLICE_SOLVED, [(s, m) => T.slM[s * 18 + m], 18]);
  const pCp = bfsPrune(40320, 0, [(s, i) => T.cpM[s * 10 + i], 10]);
  const pEp = bfsPrune(40320, 0, [(s, i) => T.epM[s * 10 + i], 10]);
  const pSp = bfsPrune(24, 0, [(s, i) => T.spM[s * 10 + i], 10]);
  // Combined tables: corner-perm x slice-perm and edge-perm x slice-perm.
  // Their BFS depth is a much tighter lower bound on the phase-2 distance
  // than the max of the single tables, which is what makes phase-2 cheap.
  const pCpSp = bfsPrune(40320 * 24, 0, [(s, i) => T.cpM[((s / 24) | 0) * 10 + i] * 24 + T.spM[(s % 24) * 10 + i], 10]);
  const pEpSp = bfsPrune(40320 * 24, 0, [(s, i) => T.epM[((s / 24) | 0) * 10 + i] * 24 + T.spM[(s % 24) * 10 + i], 10]);
  return { pTw, pFl, pSl, pCp, pEp, pSp, pCpSp, pEpSp };
}

// ---------- search ----------
const OPP = [3, 4, 5, 0, 1, 2];
let T = null;
let P = null;
let nodes = 0;
let cap = 0;
let aborted = false;

function dfs1(tw, fl, sl, depth, maxDepth, prevFace, path, sols, maxSols) {
  if (aborted) return;
  const h = Math.max(P.pTw[tw], P.pFl[fl], P.pSl[sl]);
  if (h === 0) { sols.push(path.slice(0, depth)); return; }
  if (depth + h > maxDepth) return;
  if (++nodes > cap) { aborted = true; return; }
  for (let m = 0; m < 18; m++) {
    const fa = (m / 3) | 0;
    if (fa === prevFace) continue;
    if (prevFace >= 0 && fa === OPP[prevFace] && fa < prevFace) continue;
    path[depth] = m;
    dfs1(T.twM[tw * 18 + m], T.flM[fl * 18 + m], T.slM[sl * 18 + m], depth + 1, maxDepth, fa, path, sols, maxSols);
    if (aborted) return;
    if (sols.length >= maxSols) return;
  }
}

let solDepth2 = -1;

const GLOBAL_NODE_CAP = 30000000;
const P1_FIRST_ALLOW = 1200000;
const P1_EXTRA_ALLOW = 500000;
const P2_PROBE_ALLOW = 200000;


function h2Of(cp, ep, sp) {
  const a = P.pCpSp[cp * 24 + sp];
  const b = P.pEpSp[ep * 24 + sp];
  return a > b ? a : b;
}

function dfs2(cp, ep, sp, depth, maxDepth, prevFace, path) {
  if (aborted) return false;
  const h = h2Of(cp, ep, sp);
  if (h === 0) { solDepth2 = depth; return true; }
  if (depth + h > maxDepth) return false;
  if (++nodes > cap) { aborted = true; return false; }
  for (let i = 0; i < 10; i++) {
    const m = G1[i];
    const fa = (m / 3) | 0;
    if (fa === prevFace) continue;
    if (prevFace >= 0 && fa === OPP[prevFace] && fa < prevFace) continue;
    path[depth] = m;
    if (dfs2(T.cpM[cp * 10 + i], T.epM[ep * 10 + i], T.spM[sp * 10 + i], depth + 1, maxDepth, fa, path)) return true;
    if (aborted) return false;
  }
  return false;
}

// Phase-2 IDA* for one probe: iterative deepening from h2, returns the
// shortest phase-2 found within lim, or -1. Uses the shared node budget.
function phase2Best(pr, lim) {
  for (let d2 = pr.h2; d2 <= lim; d2++) {
    const path = new Array(24);
    solDepth2 = -1;
    if (dfs2(pr.cp0, pr.ep0, pr.sp0, 0, d2, -1, path)) {
      return { d2: solDepth2, path: path.slice(0, solDepth2) };
    }
    if (aborted) return null;
    if (nodes > cap) return null;
  }
  return null;
}

function probeOf(cube, s1, d1) {
  const c2 = applyMoves(cube, s1);
  const cp0 = cpOf(c2.cp);
  const ep0 = ep8Of(c2.ep);
  const sp0 = spOf(c2.ep);
  return { s1, d1, cp0, ep0, sp0, h2: h2Of(cp0, ep0, sp0) };
}

export function getNodes() { return nodes; }

export function solveCube(cube, budget) {
  const tw0 = twistOf(cube.co);
  const fl0 = flipOf(cube.eo);
  const sl0 = sliceOf(cube.ep);
  const h1 = Math.max(P.pTw[tw0], P.pFl[fl0], P.pSl[sl0]);
  const startNodes = nodes;
  const cubeCap = startNodes + budget;
  let best = null;
  let bestLen = 99;
  let d1star = -1;
  // Pass 1: first phase-1 solution at the minimal depth, then phase-2 it.
  // This guarantees an answer; everything after only improves it.
  for (let d1 = h1; d1 <= 11 && best === null; d1++) {
    if (nodes > cubeCap) break;
    const sols = [];
    aborted = false;
    cap = Math.min(cubeCap, nodes + P1_FIRST_ALLOW);
    dfs1(tw0, fl0, sl0, 0, d1, -1, new Array(24), sols, 4);
    if (sols.length > 0) {
      d1star = d1;
      const probes = sols.map((s1) => probeOf(cube, s1, d1));
      probes.sort((a, b) => a.h2 - b.h2);
      for (const pr of probes) {
        if (best !== null) break;
        const lim = 24 - pr.d1;
        if (lim < pr.h2) continue;
        aborted = false;
        cap = Math.min(cubeCap, nodes + P2_PROBE_ALLOW);
        const r = phase2Best(pr, lim);
        if (r !== null) {
          best = pr.s1.concat(r.path);
          bestLen = pr.d1 + r.d2;
        }
      }
    }
    if (aborted && sols.length === 0) break;
  }
  // Last resort: if pass 1 found nothing (a very expensive phase 1), spend
  // the rest of this cube's budget on deeper depths rather than leaving it
  // unanswered.
  if (best === null) {
    for (let d1 = h1; d1 <= 13 && best === null; d1++) {
      if (nodes > cubeCap) break;
      const sols = [];
      aborted = false;
      cap = cubeCap;
      dfs1(tw0, fl0, sl0, 0, d1, -1, new Array(24), sols, 1);
      if (sols.length > 0) {
        const pr = probeOf(cube, sols[0], d1);
        aborted = false;
        cap = cubeCap;
        const r = phase2Best(pr, 24 - pr.d1);
        if (r !== null) {
          best = pr.s1.concat(r.path);
          bestLen = pr.d1 + r.d2;
        }
      }
    }
  }
  // Pass 2: more probes at d1* and d1*+1 (capped at depth 11), ranked by
  // d1 + h2; phase-2 the best few while the budget lasts.
  if (best !== null && bestLen > 19 && d1star >= 0) {
    for (let d1 = d1star; d1 <= Math.min(11, d1star + 1); d1++) {
      if (nodes > cubeCap || bestLen <= 19) break;
      const sols = [];
      aborted = false;
      cap = Math.min(cubeCap, nodes + P1_EXTRA_ALLOW);
      dfs1(tw0, fl0, sl0, 0, d1, -1, new Array(24), sols, 16);
      const probes = sols.map((s1) => probeOf(cube, s1, d1));
      probes.sort((a, b) => (a.d1 + a.h2) - (b.d1 + b.h2));
      for (const pr of probes.slice(0, 8)) {
        if (nodes > cubeCap || bestLen <= 19) break;
        const lim = bestLen - pr.d1 - 1;
        if (lim < pr.h2) continue;
        aborted = false;
        cap = Math.min(cubeCap, nodes + P2_PROBE_ALLOW);
        const r = phase2Best(pr, lim);
        if (r !== null) {
          best = pr.s1.concat(r.path);
          bestLen = pr.d1 + r.d2;
        }
      }
    }
  }
  return best;
}

export function initTables() {
  if (T) return;
  T = buildCoordTables();
  const T2 = buildPhase2Tables();
  T = { ...T, ...T2 };
  P = buildPruneTables(T);
}

// ---------- main ----------
function main() {
  initTables();
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  const ids = readdirSync(I).sort();
  ids.forEach((id, idx) => {
    const cube = cubeFromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    // Fair share of the remaining global node budget; unspent budget flows
    // to the cubes still to come.
    const remaining = GLOBAL_NODE_CAP - nodes;
    const left = ids.length - idx;
    const budget = Math.max(600000, Math.floor(remaining / left));
    const sol = solveCube(cube, budget) ?? [];
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), sol.map(moveName).join(' ') + '\n');
  });
}

const isMain = process.argv[1] ? import.meta.url === pathToFileURL(process.argv[1]).href : false;
if (isMain) main();


