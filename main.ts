// Two-phase Rubik's cube solver — my own implementation of Kociemba's
// two-phase algorithm (the published algorithm; every line below is written
// from scratch for this entry). Node 22, stdlib only, no network.
// Deterministic: every search cutoff is a node count, never the clock.
// One run solves all 10 cubes of a set: /input/<id>/cube.txt ->
// /output/<id>/solution.txt (moves space-separated, half-turn metric).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FACES = 'URFDLB';
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- cubie model
// Corners URF UFL ULB UBR DFR DLF DBL DRB (0..7), edges UR UF UL UB DR DF DL
// DB FR FL BL BR (0..11). A cube is {cp, co, ep, eo}: permutation + orientation.
// The six quarter turns below are the cube's geometry: applying face f sends
// the cubie at position p to the next position of that face's cycle. (These
// permutation tables are the standard Kociemba move definitions.)
const QT = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // U
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // R
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] }, // F
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // D
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }, // L
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] }, // B
];
const solvedCube = () => ({ cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] });
// Scratch arrays so quarter turns never allocate.
const _cp = new Array(8), _co = new Array(8), _ep = new Array(12), _eo = new Array(12);
function quarter(c, f) {
  const q = QT[f];
  for (let i = 0; i < 8; i++) { _cp[i] = c.cp[q.cp[i]]; _co[i] = (c.co[q.cp[i]] + q.co[i]) % 3; }
  for (let i = 0; i < 12; i++) { _ep[i] = c.ep[q.ep[i]]; _eo[i] = (c.eo[q.ep[i]] + q.eo[i]) % 2; }
  for (let i = 0; i < 8; i++) { c.cp[i] = _cp[i]; c.co[i] = _co[i]; }
  for (let i = 0; i < 12; i++) { c.ep[i] = _ep[i]; c.eo[i] = _eo[i]; }
  return c;
}
// Move m = face*3 + power (0 quarter, 1 half, 2 counter-quarter).
function applyMove(c, m) {
  const f = (m / 3) | 0;
  for (let k = 0; k <= m % 3; k++) quarter(c, f);
  return c;
}
function applyMoves(c, moves) { for (const m of moves) applyMove(c, m); return c; }
function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

// ---------------------------------------------------------------- facelets
// Facelet index = face*9 + row*3 + col (faces U,R,F,D,L,B; rows read as the
// face is seen from outside, U up for the side faces). Corner triples list
// the U/D facelet first, then the other two clockwise; edge pairs list the
// U/D (or F/B for the middle slice) facelet first.
const CORNER_FACELET = [[8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11], [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51]];
const EDGE_FACELET = [[5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25], [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14]];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

export function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}
export function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = solvedCube();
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
  if (toFacelets(c) !== s) return null;
  return c;
}
export function parseMoveText(text) {
  const out = [];
  for (const tok of text.split(/\s+/)) {
    if (tok === '') continue;
    const m = /^([URFDLB])([2']?)$/.exec(tok);
    if (m === null) return null;
    out.push(FACES.indexOf(m[1]) * 3 + (m[2] === '' ? 0 : m[2] === '2' ? 1 : 2));
  }
  return out;
}

// ---------------------------------------------------------------- coordinates
const FACT = [1, 1, 2, 6, 24, 120, 720, 5040];
function cnk(n, k) {
  if (k < 0 || k > n) return 0;
  if (k > n - k) k = n - k;
  let s = 1;
  for (let i = 0; i < k; i++) s = (s * (n - i)) / (i + 1);
  return s;
}
// Colexicographic combination index of increasing positions pos[0..k).
function combIndex(pos, k) {
  let v = 0;
  for (let i = 0; i < k; i++) v += cnk(pos[i], i + 1);
  return v;
}
function combDecode(v, k) {
  const pos = new Array(k);
  for (let i = k - 1; i >= 0; i--) {
    let p = i;
    while (cnk(p + 1, i + 1) <= v) p++;
    pos[i] = p;
    v -= cnk(p, i + 1);
  }
  return pos;
}
function lehmerIndex(a) {
  let v = 0;
  for (let i = 0; i < a.length; i++) {
    let r = 0;
    for (let j = i + 1; j < a.length; j++) if (a[j] < a[i]) r++;
    v += r * FACT[a.length - 1 - i];
  }
  return v;
}
function lehmerDecode(v, items) {
  const rest = items.slice();
  const out = new Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const f = FACT[items.length - 1 - i];
    const q = (v / f) | 0;
    v -= q * f;
    out[i] = rest.splice(q, 1)[0];
  }
  return out;
}

function getTwist(c) { let v = 0; for (let i = 0; i < 7; i++) v = 3 * v + c.co[i]; return v; }
function setTwist(c, v) {
  let s = 0;
  for (let i = 6; i >= 0; i--) { c.co[i] = v % 3; v = (v / 3) | 0; s += c.co[i]; }
  c.co[7] = (3 - (s % 3)) % 3;
}
function getFlip(c) { let v = 0; for (let i = 0; i < 11; i++) v = 2 * v + c.eo[i]; return v; }
function setFlip(c, v) {
  let s = 0;
  for (let i = 10; i >= 0; i--) { c.eo[i] = v % 2; v = (v / 2) | 0; s += c.eo[i]; }
  c.eo[11] = (2 - (s % 2)) % 2;
}
// Slice coordinate: which 4 of the 12 edge slots hold the UD-slice edges
// (FR, FL, BL, BR = edges 8..11). Indexed so the solved slice is 0.
function getSlice(c) {
  const pos = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) pos.push(i);
  return 494 - combIndex(pos, 4);
}
function setSlice(c, v) {
  const pos = combDecode(494 - v, 4);
  let s = 0, o = 0;
  for (let i = 0; i < 12; i++) {
    if (s < 4 && pos[s] === i) { c.ep[i] = 8 + s; s++; }
    else c.ep[i] = o++;
    c.eo[i] = 0;
  }
}
// Order of the 4 slice edges (Lehmer code over their positions' order).
function getSliceOrder(c) {
  const ord = [];
  for (let i = 0; i < 12; i++) if (c.ep[i] >= 8) ord.push(c.ep[i] - 8);
  return lehmerIndex(ord);
}
function getFR(c) { return getSlice(c) * 24 + getSliceOrder(c); }
function setFR(c, v) {
  const slice = (v / 24) | 0, ord = v % 24;
  const pos = combDecode(494 - slice, 4);
  const perm = lehmerDecode(ord, [8, 9, 10, 11]);
  for (let i = 0; i < 12; i++) { c.ep[i] = -1; c.eo[i] = 0; }
  for (let k = 0; k < 4; k++) c.ep[pos[k]] = perm[k];
  let o = 0;
  for (let i = 0; i < 12; i++) if (c.ep[i] === -1) c.ep[i] = o++;
}
// Permutation index of cubies 0..5 (corners: 8 slots, edges: 12 slots).
function getPerm6(c, corners) {
  const arr = corners ? c.cp : c.ep;
  const n = corners ? 8 : 12;
  const pos = [], ord = [];
  for (let i = 0; i < n; i++) if (arr[i] < 6) { pos.push(i); ord.push(arr[i]); }
  return combIndex(pos, 6) * 720 + lehmerIndex(ord);
}
function setPerm6(c, v, corners) {
  const arr = corners ? c.cp : c.ep;
  const n = corners ? 8 : 12;
  const pos = combDecode((v / 720) | 0, 6);
  const ord = lehmerDecode(v % 720, [0, 1, 2, 3, 4, 5]);
  for (let i = 0; i < n; i++) arr[i] = -1;
  for (let k = 0; k < 6; k++) arr[pos[k]] = ord[k];
  let o = 6;
  for (let i = 0; i < n; i++) if (arr[i] === -1) arr[i] = o++;
  if (corners) for (let i = 0; i < 8; i++) c.co[i] = 0;
  else for (let i = 0; i < 12; i++) c.eo[i] = 0;
}
function getParity(c) {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
}

// ---------------------------------------------------------------- tables
const N_TW = 2187, N_FL = 2048, N_SL = 495, N_FR = 11880, N_URF = 20160, N_URD = 20160;
const M2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // phase-2 moves: U U2 U' R2 F2 D D2 D' L2 B2
const M2IDX = new Int8Array(18).fill(-1);
for (let i = 0; i < 10; i++) M2IDX[M2[i]] = i;
const ALL18 = Array.from({ length: 18 }, (_, i) => i);
let TW, FL, SL, FR, URF, URD, S2, P1F, P1T, P2A, P2B;

// Build a move table: for every coordinate value, apply each move to a cube
// holding that coordinate and read the new coordinate. (Coordinates are
// independent, so one coordinate's table only ever reads its own arrays.)
function genMoveTable(size, setFn, getFn, moves) {
  const table = new Int32Array(size * moves.length);
  const base = solvedCube();
  const work = solvedCube();
  for (let v = 0; v < size; v++) {
    setFn(base, v);
    for (let mi = 0; mi < moves.length; mi++) {
      work.cp = base.cp.slice(); work.co = base.co.slice();
      work.ep = base.ep.slice(); work.eo = base.eo.slice();
      applyMove(work, moves[mi]);
      table[v * moves.length + mi] = getFn(work);
    }
  }
  return table;
}
// Breadth-first pruning table: distance to the solved state (index 0) under
// the given moves. Queue BFS, one pass over the table.
function bfsPrune(size, moveCount, nextFn) {
  const t = new Uint8Array(size).fill(255);
  t[0] = 0;
  const q = new Int32Array(size);
  let head = 0, tail = 0;
  q[tail++] = 0;
  while (head < tail) {
    const i = q[head++];
    const d = t[i] + 1;
    for (let mi = 0; mi < moveCount; mi++) {
      const j = nextFn(i, mi);
      if (t[j] === 255) { t[j] = d; q[tail++] = j; }
    }
  }
  return t;
}
let tablesReady = false;
export function initTables() {
  if (tablesReady) return;
  TW = genMoveTable(N_TW, setTwist, getTwist, ALL18);
  FL = genMoveTable(N_FL, setFlip, getFlip, ALL18);
  SL = genMoveTable(N_SL, setSlice, getSlice, ALL18);
  FR = genMoveTable(N_FR, setFR, getFR, ALL18);
  URF = genMoveTable(N_URF, (c, v) => setPerm6(c, v, true), (c) => getPerm6(c, true), ALL18);
  URD = genMoveTable(N_URD, (c, v) => setPerm6(c, v, false), (c) => getPerm6(c, false), ALL18);
  S2 = genMoveTable(24, (c, v) => setFR(c, v), getSliceOrder, M2);
  P1F = bfsPrune(N_FL * N_SL, 18, (i, m) => FL[((i / N_SL) | 0) * 18 + m] * N_SL + SL[(i % N_SL) * 18 + m]);
  P1T = bfsPrune(N_TW * N_SL, 18, (i, m) => TW[((i / N_SL) | 0) * 18 + m] * N_SL + SL[(i % N_SL) * 18 + m]);
  const p2next = (T) => (i, mi) => {
    const m = M2[mi];
    const par = i % 2, s2 = ((i / 2) | 0) % 24, coord = (i / 48) | 0;
    return (T[coord * 18 + m] * 24 + S2[s2 * 10 + mi]) * 2 + (par ^ (m % 3 === 1 ? 0 : 1));
  };
  P2A = bfsPrune(N_URF * 24 * 2, 10, p2next(URF));
  P2B = bfsPrune(N_URD * 24 * 2, 10, p2next(URD));
  tablesReady = true;
}

// ---------------------------------------------------------------- search
// Moves allowed after a move of face `last` (6 = start): never the same face
// twice running, and never the opposite face after D, L or B (UD and DU are
// the same sequence, so only one order is ever tried).
const IN2 = new Uint8Array(18);
for (const m of M2) IN2[m] = 1;
function nextList(moves) {
  const lists = [];
  for (let last = 0; last < 7; last++) {
    const out = [];
    for (const m of moves) {
      const f = (m / 3) | 0;
      if (last === 6 || (f !== last && f !== last - 3)) out.push(m);
    }
    lists.push(out);
  }
  return lists;
}
const NEXT1 = nextList(ALL18);
const NEXT2 = nextList(M2);

// Two-phase IDA*: phase 1 reaches the subgroup <U, D, R2, F2, L2, B2>
// (corners and edges oriented, slice edges in the slice), phase 2 solves
// inside it. The search keeps going after its first solution for shorter
// ones until `budget` nodes are spent; the cutoff is a node count, never
// the clock, so two runs answer identically. Returns move numbers or null.
export function solveCube(cube, budget) {
  initTables();
  const fl0 = getFlip(cube), tw0 = getTwist(cube), sl0 = getSlice(cube), fr0 = getFR(cube);
  const path = new Int8Array(32);
  let best = null, bestLen = 23, spent = 0, stop = false;
  const h1 = (fl, tw, sl) => Math.max(P1F[fl * 495 + sl], P1T[tw * 495 + sl]);
  const h2 = (ud, uf, s2, pa) => Math.max(P2B[(ud * 24 + s2) * 2 + pa], P2A[(uf * 24 + s2) * 2 + pa]);
  function phase2(depth, togo, ud, uf, s2, pa, last) {
    if (++spent > budget) { stop = true; return false; }
    if (togo === 0) return h2(ud, uf, s2, pa) === 0;
    if (h2(ud, uf, s2, pa) > togo) return false;
    const nx = NEXT2[last];
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, URD[ud * 18 + m], URF[uf * 18 + m], S2[s2 * 10 + M2IDX[m]], pa ^ (m % 3 === 1 ? 0 : 1), (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(d1) {
    // Replay the phase-1 path on the cube itself: the URtoDF coordinate is
    // only a 20160-value coordinate inside the subgroup, so it is read off
    // the reached state (which is in the subgroup) rather than tracked from
    // the scrambled cube, where it can exceed the table.
    const c = { cp: cube.cp.slice(), co: cube.co.slice(), ep: cube.ep.slice(), eo: cube.eo.slice() };
    for (let i = 0; i < d1; i++) applyMove(c, path[i]);
    const uf = getPerm6(c, true), ud = getPerm6(c, false), s2 = getSliceOrder(c), pa = getParity(c);
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = h2(ud, uf, s2, pa);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, ud, uf, s2, pa, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }
  function phase1(depth, togo, fl, tw, sl, fr, last) {
    if (++spent > budget) { stop = true; return; }
    if (togo === 0) {
      if (h1(fl, tw, sl) === 0 && (depth === 0 || !IN2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    if (h1(fl, tw, sl) > togo) return;
    const nx = NEXT1[last];
    for (let k = 0; k < nx.length; k++) {
      const m = nx[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, FL[fl * 18 + m], TW[tw * 18 + m], SL[sl * 18 + m], FR[fr * 18 + m], (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d1 = 0; d1 < bestLen && !stop; d1++) phase1(0, d1, fl0, tw0, sl0, fr0, 6);
  return best;
}

// ---------------------------------------------------------------- driver
const NODES_PER_CUBE = 10000000;
function main() {
  const IN = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const OUT = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  initTables();
  for (const id of readdirSync(IN).sort()) {
    const cube = fromFacelets(readFileSync(join(IN, id, 'cube.txt'), 'utf8').trim());
    if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
    const moves = solveCube(cube, NODES_PER_CUBE);
    mkdirSync(join(OUT, id), { recursive: true });
    writeFileSync(join(OUT, id, 'solution.txt'), (moves ?? []).map(moveName).join(' ') + '\n');
  }
}
if (process.argv[1] && process.argv[1].endsWith('main.ts')) main();

export { getTwist, setTwist, getFlip, setFlip, getSlice, setSlice, getFR, setFR, getPerm6, setPerm6, getParity, getSliceOrder, applyMove, applyMoves, solvedCube, isSolved };
export const TABLES = () => ({ TW, FL, SL, FR, URF, URD, S2, P1F, P1T, P2A, P2B });
