/**
 * VoidEmber — the last coal of a dying world: a lava river leaves a far volcano, winds through
 * an eroded basalt valley and passes the viewer on the right. The lava is the only strong light.
 *
 * Method: the valley is one height field (metres; x right, y up, z away) seen through one camera.
 * Each screen column marches its ray plane front to back, every visible point is shaded in linear
 * light, and a film curve turns radiance into lightness. The result is written as nested vector
 * contours (`isobands`), so detail costs bytes only where the tone changes.
 *
 * World: walls of eroded noise (each octave damped where the slope is already steep) with basalt
 * layers, broken clinker on the valley floor, a stratovolcano at z = 4300. The river's course is
 * a curve over ln(z), so its bends keep their size on screen. Every function is continuous and
 * band-limited by the pixel footprint: a jump in height shows up as a vertical streak.
 *
 * Light: the river, a side stream and the vent are sampled as area sources with cast shadows; the
 * same sources light the smoke through a closed-form single-scattering integral. A faint glow
 * behind the peaks separates the ridges.
 *
 * Lava: drawn in the river's own frame (metres across and along the flow). A dark skin is torn
 * open where the current runs; the middle outpaces the banks and drags the tears into arcs, rafts
 * and films drift on the melt, the crust folds like rope. The melt is sampled four times finer than
 * the land and its light blooms into its surroundings. One black-body ramp serves rock and melt.
 *
 * Personal touch: the thin side stream that falls over the ledges on the right.
 */
import { clampChroma, formatHex, oklch } from "culori";
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import { type Field, isobands, rampByLightness, toneSteps } from "./isobands.js";
import {
  grainBrick,
  hashStr,
  keepLightness,
  mix,
  n,
  palest,
  rngFrom,
  shade,
  starField,
  tone,
} from "./shared.js";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};

/** The palette colour nearest to a target hue, preferring vivid ones; the role decides, not the slot name. */
function nearestHue(cs: string[], hue: number, minC: number): string {
  let best = cs[0];
  let bestScore = Number.POSITIVE_INFINITY;
  for (const col of cs) {
    const o = oklch(col);
    if (!o || (o.c ?? 0) < minC) continue;
    const dh = Math.abs((((o.h ?? 0) - hue + 540) % 360) - 180);
    const score = dh - (o.c ?? 0) * 50;
    if (score < bestScore) {
      bestScore = score;
      best = col;
    }
  }
  return best;
}

const hash = (i: number, j: number, k: number) => {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(j + 0x3c6ef372, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13) ^ k, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
};

/** Value noise in [-1, 1]; `D` receives its gradient. */
const D = { x: 0, z: 0 };
function noiseD(x: number, z: number, seed: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
  const dx = 30 * fx * fx * (fx * (fx - 2) + 1);
  const dz = 30 * fz * fz * (fz * (fz - 2) + 1);
  const a = hash(i, j, seed);
  const b = hash(i + 1, j, seed);
  const c = hash(i, j + 1, seed);
  const d = hash(i + 1, j + 1, seed);
  const k1 = b - a;
  const k2 = c - a;
  const k4 = a - b - c + d;
  D.x = 2 * dx * (k1 + k4 * uz);
  D.z = 2 * dz * (k2 + k4 * ux);
  return 2 * (a + k1 * ux + k2 * uz + k4 * ux * uz) - 1;
}
function fbm(x: number, z: number, seed: number, oct: number): number {
  let s = 0;
  let a = 0.5;
  for (let o = 0; o < oct; o++) {
    s += Math.min(1, oct - o) * a * noiseD(x, z, seed + o);
    const t = 1.6 * x - 1.2 * z + 7.1;
    z = 1.2 * x + 1.6 * z + 3.7;
    x = t;
    a *= 0.5;
  }
  return s;
}

/**
 * Eroded relief: each octave is damped where the slope so far is already steep, so gullies and
 * scree stay smooth while crests and shoulders keep their broken detail (as weathering does).
 */
function eroded(x: number, z: number, seed: number, oct: number): number {
  let s = 0;
  let a = 0.5;
  let dx = 0;
  let dz = 0;
  for (let o = 0; o < oct; o++) {
    const v = noiseD(x, z, seed + o);
    // A rounded |v|: a true crease flips the slope and would tear the octaves above it.
    const av = Math.sqrt(v * v + 0.012);
    const r = 1 - av * 1.35;
    const sg = (-1.35 * v) / av;
    dx += D.x * sg * 0.55;
    dz += D.z * sg * 0.55;
    s += (Math.min(1, oct - o) * a * r) / (1 + 0.5 * (dx * dx + dz * dz));
    const t = 1.6 * x - 1.2 * z + 11.3;
    z = 1.2 * x + 1.6 * z + 5.9;
    x = t;
    a *= o < 2 ? 0.48 : 0.41;
  }
  return s;
}

/** Cellular noise: e = F2 − F1 (0 on a seam between plates), id = the plate's random value. */
const C = { e: 0, id: 0, dx: 0, dz: 0 };
function cells(x: number, z: number, seed: number): void {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  let f1 = 9;
  let f2 = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const px = ix + i + 0.1 + 0.8 * hash(ix + i, iz + j, seed);
      const pz = iz + j + 0.1 + 0.8 * hash(ix + i, iz + j, seed + 1);
      const d = Math.hypot(x - px, z - pz);
      if (d < f1) {
        f2 = f1;
        f1 = d;
        C.id = hash(ix + i, iz + j, seed + 2);
        C.dx = x - px;
        C.dz = z - pz;
      } else if (d < f2) f2 = d;
    }
  C.e = f2 - f1;
}

/** Catmull-Rom curve through [t, v] keys sorted by t. */
function curveAt(k: Array<[number, number]>, t: number): number {
  const last = k.length - 1;
  if (t <= k[0][0]) return k[0][1] + ((k[1][1] - k[0][1]) / (k[1][0] - k[0][0])) * (t - k[0][0]);
  if (t >= k[last][0]) return k[last][1];
  let i = 0;
  while (t > k[i + 1][0]) i++;
  const [t1, v1] = k[i];
  const [t2, v2] = k[i + 1];
  const [t0, v0] = k[Math.max(0, i - 1)];
  const [t3, v3] = k[Math.min(last, i + 2)];
  const h = t2 - t1;
  const u = (t - t1) / h;
  const m1 = ((v2 - v0) / (t2 - t0)) * h;
  const m2 = ((v3 - v1) / (t3 - t1)) * h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * v1 + (u3 - 2 * u2 + u) * m1 + (3 * u2 - 2 * u3) * v2 + (u3 - u2) * m2
  );
}

// ─── World ───────────────────────────────────────────────────────────────────

/** Course of the lava river: ln(z) → x / z (its bearing), so bends keep their size on screen. */
const COURSE: Array<[number, number]> = (
  [
    [30, 0.86],
    [50, 0.6],
    [85, 0.27],
    [135, 0.02],
    [210, -0.03],
    [330, 0.17],
    [520, 0.12],
    [800, -0.1],
    [1300, -0.13],
    [2100, -0.02],
    [3300, -0.1],
  ] as Array<[number, number]>
).map(([z, b]) => [Math.log(z), b]);
const VENT = { x: -430, z: 4300, h: 830, r: 95 };
const CASCADE = { x0: 172, z0: 300, z1: 640 };

function makeWorld(seed: number) {
  const courseX = (z: number) => {
    const b = curveAt(COURSE, Math.log(Math.max(20, z)));
    return b * z + 0.06 * z * fbm(Math.log(z) * 4.2, 3.3, seed + 900, 4);
  };
  const widthAt = (z: number) =>
    (9 + 0.007 * z) * (1 + 0.8 * fbm(Math.log(z) * 5, 1.7, seed + 910, 3));
  // The course, tabulated over ln(z): position, width, slope and arc length. The slope turns an
  // offset at equal depth into metres across the flow; with the arc length it gives the river's
  // own frame (`a` across, `b` along), in which the lava's skin is drawn.
  const T0 = Math.log(20);
  const TN = 6000;
  const TD = (Math.log(9000) - T0) / TN;
  const tab = {
    x: new Float64Array(TN + 1),
    w: new Float64Array(TN + 1),
    c: new Float64Array(TN + 1),
    n: new Float64Array(TN + 1),
    b: new Float64Array(TN + 1),
  };
  for (let k = 0; k <= TN; k++) {
    const z = Math.exp(T0 + k * TD);
    const d = (courseX(z * 1.015) - courseX(z * 0.985)) / (0.03 * z);
    tab.x[k] = courseX(z);
    tab.w[k] = widthAt(z);
    tab.c[k] = 1 / Math.hypot(1, d);
    tab.n[k] = d * tab.c[k];
    if (k)
      tab.b[k] =
        tab.b[k - 1] + Math.hypot(tab.x[k] - tab.x[k - 1], z - Math.exp(T0 + (k - 1) * TD));
  }
  const look = (t: Float64Array, z: number) => {
    const f = Math.min(TN - 1e-6, Math.max(0, (Math.log(z) - T0) / TD));
    const k = f | 0;
    return t[k] + (t[k + 1] - t[k]) * (f - k);
  };
  const riverX = (z: number) => look(tab.x, z);
  const riverW = (z: number) => look(tab.w, z);
  const across = (z: number) => look(tab.c, z);
  const FLOW = { a: 0, b: 0 };
  const flowAt = (x: number, z: number) => {
    const dx = x - riverX(z);
    FLOW.a = dx * across(z);
    FLOW.b = look(tab.b, z) + dx * look(tab.n, z);
  };
  const level = (z: number) => 0.012 * z + 0.0000085 * z * z;
  const cascadeX = (z: number) =>
    CASCADE.x0 + 0.24 * (z - CASCADE.z0) + 34 * fbm(z / 55, 8.8, seed + 920, 4);

  // Lateral position in the river, −1 … 1 between its banks.
  const lateral = (x: number, z: number, foot: number) => {
    const w = riverW(z);
    const ragged = 0.2 * (1 - smooth(1.5, 9, foot)) * fbm(x / 7, z / 9, seed + 930, 4);
    return ((x - riverX(z)) * across(z)) / w + ragged;
  };
  const cascadeS = (x: number, z: number) => {
    if (z < CASCADE.z0 - 30 || z > CASCADE.z1) return 9;
    const w = 2.3 * (1 + 0.6 * noiseD(z / 17, 4.4, seed + 925));
    return Math.abs(x - cascadeX(z) + 2 * fbm(x / 5, z / 7, seed + 926, 2)) / w;
  };

  const height = (x: number, z: number, foot: number): number => {
    const oct = (base: number, max: number) =>
      Math.max(1, Math.min(max, Math.log2(base / Math.max(foot, 0.05)) - 0.6));
    const L = level(z);
    const s = lateral(x, z, foot);
    const as = Math.abs(s);
    const w = riverW(z);
    const off = Math.abs(x - riverX(z)) * across(z);
    const alive = 1 - smooth(2300, 2700, z);
    const right = x > riverX(z);

    const vw = 34 + 0.085 * z;
    const grow = smooth(vw, vw + 90 + 0.34 * z, off);
    // Lava field beside the river: hummocks, pressure ridges, then blocks.
    let floor = L + 1.2 + 5 * eroded(x / 60, z / 60, seed + 20, oct(60, 7)) - 1.6;
    // Clinker: broken relief everywhere, single blocks only here and there.
    const rubble = (1 - smooth(0.4, 1.6, foot)) * (1 - 0.75 * smooth(0.12, 0.5, grow));
    if (rubble > 0) {
      const patch = smooth(-0.2, 0.3, fbm(x / 26, z / 26, seed + 42, 3));
      floor += rubble * (0.5 + 1.5 * patch) * eroded(x / 7, z / 7, seed + 44, oct(7, 6));
      const jx = 0.35 * noiseD(x / 2.1, z / 2.1, seed + 41);
      cells(x / 4.3 + jx, z / 4.3 - jx, seed + 40);
      const block = smooth(0.72, 1, C.id) * smooth(0.04, 0.5, C.e);
      cells(x / 1.6 - jx, z / 1.6 + jx, seed + 43);
      floor += rubble * patch * (1.7 * block + 0.75 * smooth(0.6, 1, C.id) * smooth(0, 0.5, C.e));
    }
    floor +=
      alive *
      (1.6 + 1.6 * noiseD(x / 11, z / 11, seed + 56)) *
      Math.exp(-(((off - w * 1.18) / (w * 0.22)) ** 2)); // levee

    // Valley walls: relief grows with the distance from the river.
    const scale = 210 + 0.16 * Math.min(z, 3000);
    const rel = eroded(x / scale + 4.2, z / scale + (right ? 1.7 : 9.1), seed, oct(scale, 11));
    const amp = (right ? 175 : 150) * (0.55 + 0.0011 * Math.min(z, 1600));
    let wall = amp * grow * (0.22 + 1.15 * rel);
    // Basalt flows lie in layers: benches with steeper risers between them.
    const layer = 15;
    const q = wall / layer + 0.6 * noiseD(x / 90, z / 90, seed + 60);
    const fr = q - Math.floor(q);
    wall += layer * 0.55 * grow * smooth(130, 420, z) * (smooth(0.55, 0.95, fr) - fr);
    // The step the side stream falls over, facing the viewer.
    const e = 26 * fbm(x / 80, 2.2, seed + 70, 4);
    const zz = z + e;
    const bench =
      0.3 * clamp01((zz - 310) / 300) * 300 +
      13 * smooth(330, 345, zz) +
      17 * smooth(405, 425, zz) +
      24 * smooth(505, 530, zz);
    wall = Math.max(wall, bench * smooth(70, 130, x) * (0.75 + 0.6 * rel));

    let h = floor + wall;
    // The volcano at the head of the valley.
    const vx = x - VENT.x;
    const vz = z - VENT.z;
    const vr = Math.hypot(vx, vz);
    if (vr < 3400) {
      const az = Math.atan2(vz, vx);
      const gully = eroded(az * 4.5, vr / 900, seed + 80, oct(300, 8));
      const t = vr / 3400;
      let cone = VENT.h * (0.42 * (1 - t) + 0.58 * Math.exp(-vr / 620));
      cone += 105 * (gully - 0.5) * smooth(60, 700, vr) * (1 - t);
      if (vr < 150) cone = Math.min(cone, VENT.h * 0.9 + 40 * fbm(az * 2, 1, seed + 85, 3));
      h = Math.max(h, L * 0.4 + cone);
    }
    // Banks: torn, half-chilled crust, never a smooth ramp.
    if (as > 0.9 && as < 2.6 && foot < 2)
      h +=
        (1 - smooth(0.5, 2, foot)) *
        smooth(2.6, 1.6, as) *
        2.6 *
        (eroded(x / 3.2, z / 3.2, seed + 57, oct(3.2, 5)) - 0.45);
    const cs = cascadeS(x, z);
    if (cs < 2.2) h -= 3.2 * (1 - smooth(0.7, 2.2, cs));
    // The river lies in its bed.
    let bed = L - 0.6 + 0.2 * fbm(x / 2.2, z / 2.2, seed + 50, oct(2.2, 3));
    if (as < 1.2 && foot < 0.5) {
      flowAt(x, z);
      const b = FLOW.b + 10 * s * s;
      bed +=
        0.34 *
        (1 - smooth(0.2, 0.5, foot)) *
        noiseD(FLOW.a / 3.5, b / 0.8 + 1.5 * noiseD(FLOW.a / 2, b / 5, seed + 59), seed + 58);
    }
    return (
      bed +
      (h - bed) *
        (1 -
          alive *
            (1 -
              smooth(
                0.96,
                Math.max(
                  1.12,
                  1.35 + 0.55 * (1 - smooth(1.5, 9, foot)) * fbm(x / 5, z / 5, seed + 55, 4)
                ),
                as
              )))
    );
  };

  /** Glow of the lava surface, 0 (black crust) … 1 (yellow-white melt). */
  const heat = (x: number, z: number, foot: number): number => {
    const s = lateral(x, z, foot);
    const as = Math.abs(s);
    let T = 0;
    if (as < 1.12 && z < 2600) {
      flowAt(x, z);
      const a = FLOW.a;
      // The middle runs faster than the banks and drags the skin into long, downstream arcs.
      const b = FLOW.b + 10 * s * s;
      const deep = foot * (1 + z / 30); // a pixel covers far more ground in depth than across
      const oct = (size: number, max: number) =>
        Math.max(0, Math.min(max, Math.log2(size / Math.max(deep, 0.04)) + 0.5));
      const wa = 1.5 * fbm(a / 5, b / 12, seed + 103, 3);
      const wb = 4 * fbm(a / 5 + 9, b / 12, seed + 104, 3);
      // Where the skin is torn open: a wandering main current, plus the shear along the banks.
      const slow = 0.5 + 0.5 * noiseD(b / 31, 6.1, seed + 101);
      const s0 = 0.4 * noiseD(b / 42, 0.7, seed + 100);
      const current = Math.exp(-(((s - s0) / (0.24 + 0.2 * slow)) ** 2));
      const shear =
        Math.exp(-(((as - 0.8) / 0.09) ** 2)) *
        smooth(0, 0.4, noiseD(b / 19, s > 0 ? 3 : 8, seed + 107));
      const skin = fbm((a + wa) / 2.6, (b + wb) / 12, seed + 105, 1 + oct(4, 6));
      const q = 0.62 * current + 0.2 * shear - 0.3 + 0.85 * skin;
      const edge = 0.012 + 0.05 * smooth(0.3, 4, deep);
      const torn = smooth(-edge, edge, q);
      const melt = 0.42 + 0.54 * smooth(0, 0.6, q);
      // Thin chilled films ride on the melt, drawn out into streaks.
      const film = fbm((a + wa * 1.4) / 0.62, (b + wb) / 5.5, seed + 106, oct(0.62, 5));
      const floes = fbm((a + wa * 1.7) / 1.5, (b + 1.3 * wb) / 6.5, seed + 112, 1 + oct(1.5, 5));
      const hair = fbm((a + 1.2 * wa) / 0.24, (b + wb) / 4.2, seed + 113, oct(0.24, 3));
      const raft = smooth(-0.03, 0.04 + edge, floes);
      const veil =
        (1 - 0.3 * smooth(-0.1, 0.28, film)) *
        (1 - 0.22 * smooth(-0.1, 0.25, hair)) *
        (1 - raft * (0.42 + 0.3 * smooth(0.02, 0.22, floes)));
      // Crust: black, still red-hot along the tears, with a few open cracks that die out.
      const c1 = Math.abs(fbm((a + 2 * wa) / 3.4, (b + 2 * wb) / 8, seed + 108, 1 + oct(3, 4)));
      const alive = smooth(0.08, 0.42, fbm(a / 6 + 3, b / 15, seed + 109, 2) + 0.35 * current);
      const cw = 0.008 + 0.03 * alive * alive;
      const cw2 = Math.max(cw, deep * 0.05);
      const crack = 0.5 * alive * (cw / cw2) ** 0.4 * Math.exp(-((c1 / cw2) ** 1.4));
      const ember = 0.3 * Math.exp(Math.min(0, q) / 0.07) + 0.05;
      T = (1 - torn) * Math.max(crack, ember) + torn * melt * veil;
      T *= 1 - 0.35 * smooth(300, 1500, z);
      T *= 1 - smooth(0.84, 0.98, as); // the melt ends where the bank begins
    }
    // Breakouts: a few seams still glowing in the lava field near the banks.
    if (as > 1.05 && foot < 2.2 && as < 6) {
      const patch = smooth(0.22, 0.5, fbm(x / 34 + 5, z / 34, seed + 110, 3)) * smooth(6, 2, as);
      if (patch > 0) {
        const c = Math.abs(fbm(x / 7 + 1.5 * patch, z / 9, seed + 111, 4));
        const cw = 0.006 + 0.02 * patch * patch;
        const wide = Math.max(cw, foot * (1 + z / 30) * 0.03);
        T = Math.max(T, 0.4 * patch * Math.sqrt(cw / wide) * Math.exp(-((c / wide) ** 1.4)));
      }
    }
    const cs = cascadeS(x, z);
    if (cs < 1.4) {
      const run = 0.6 + 0.4 * fbm(x / 1.3, z / 9, seed + 120, 3);
      T = Math.max(
        T,
        (1 - smooth(0.35, 1.3, cs)) * run * (0.7 + 0.3 * noiseD(z / 12, 2, seed + 121))
      );
    }
    return clamp01(T);
  };
  return { height, heat, riverX, riverW, level, cascadeX };
}

interface Emitter {
  x: number;
  y: number;
  z: number;
  /** Radiant power (radiance × area). */
  p: number;
  /** Squared softening radius. */
  r2: number;
}

export function voidEmberMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const id = `${p.seedId}-${p.harmonyMode}-void-ember`;
  const portrait = H > W;
  const seed = hashStr(id) & 0xffff;

  // ── Tones: one black-body ramp for rock, smoke and melt ───────────────────
  const all = [
    c.constants,
    c.numbers,
    c.attributes,
    c.variables,
    c.strings,
    c.keywords,
    c.tags,
    c.hueRed,
    c.hueOrange,
    c.hueYellow,
    c.accent,
    c.accentSoft,
  ];
  const ember = nearestHue(all, 30, 0.12);
  const warm = nearestHue(all, 85, 0.05);
  const vivid = (col: string, l: number, ch: number) => {
    const o = oklch(col);
    return o ? formatHex(clampChroma({ ...o, l, c: Math.min(ch, o.c ?? 0) }, "oklch")) : col;
  };
  const ramp = rampByLightness([
    shade(c.bg, 0.3),
    vivid(mix(c.bg, ember, 0.06), 0.15, 0.036),
    vivid(mix(c.bg, ember, 0.35), 0.27, 0.068),
    vivid(mix(c.bg, ember, 0.75), 0.42, 0.135),
    vivid(ember, 0.58, 0.2),
    vivid(mix(ember, warm, 0.4), 0.72, 0.17),
    vivid(mix(ember, warm, 0.8), 0.84, 0.14),
    vivid(warm, 0.94, 0.07),
  ]);
  const Lmin = 0.055;
  /** Film response: scene radiance → OKLab lightness. */
  const radiance = (T: number) => 5.2 * T ** 2.7;
  const film = (r: number) => Lmin + 0.89 * (1 - Math.exp(-0.98 * Math.cbrt(r)));

  // ── Camera ────────────────────────────────────────────────────────────────
  const eyeOver = 30;
  const focal = portrait ? W / 1.05 : 0.86 * H;
  const cx = portrait ? 0.4 : 0.47;
  const hY = (portrait ? 0.5 : 0.42) * H;
  const w = makeWorld(seed);
  const eye = w.level(45) + eyeOver;

  // ── Column march: every screen column walks its ray plane front to back ───
  const step = Math.max(3, (4 * W) / 3840) * (portrait ? 0.8 : 1);
  const nx = Math.ceil(W / step) + 1;
  const ny = Math.ceil(H / step) + 1;
  const NZ = 1500;
  const zNear = ((focal * (eyeOver - 12)) / (H - hY)) * 0.85;
  const zFar = 7600;
  const lr = Math.log(zFar / zNear) / (NZ - 1);
  const zs = Float32Array.from({ length: NZ }, (_, k) => zNear * Math.exp(k * lr));
  const hm = new Float32Array(nx * NZ);
  const hitZ = new Float32Array(nx * ny).fill(-1);
  const hitY = new Float32Array(nx * ny);
  const skyline = new Float32Array(nx);
  for (let i = 0; i < nx; i++) {
    const u = (i * step - cx * W) / focal;
    let top = ny; // rows below `top` are already covered
    let prev = 1e9;
    let prevZ = zNear;
    let prevH = 0;
    for (let k = 0; k < NZ; k++) {
      const z = zs[k];
      const h = w.height(u * z, z, Math.max(z * lr, (z * step) / focal));
      hm[i * NZ + k] = h;
      const sy = (hY - (focal * (h - eye)) / z) / step;
      if (sy < top) {
        const from = Math.max(0, Math.ceil(sy));
        for (let j = Math.min(ny - 1, Math.ceil(top) - 1); j >= from; j--) {
          const f = prev > sy + 1e-6 && prev < 1e8 ? clamp01((prev - j) / (prev - sy)) : 1;
          hitZ[j * nx + i] = prevZ + (z - prevZ) * f;
          hitY[j * nx + i] = prevH + (h - prevH) * f;
        }
        top = sy;
      }
      prev = sy;
      prevZ = z;
      prevH = h;
    }
    skyline[i] = Math.max(0, top) * step;
  }
  const heightAt = (x: number, z: number) => {
    const fi = (((x / z) * focal + cx * W) / step) | 0;
    if (fi < 0 || fi >= nx || z <= zNear) return -1e9;
    const k = Math.min(NZ - 1, (Math.log(z / zNear) / lr) | 0);
    return hm[fi * NZ + k];
  };

  // ── The lava as light sources ─────────────────────────────────────────────
  const em: Emitter[] = [];
  for (let z = zNear * 0.8; z < 2600; z *= 1.07) {
    const len = z * 0.07;
    const wd = w.riverW(z);
    em.push({
      x: w.riverX(z),
      y: w.level(z) + 0.6,
      z,
      p: 2.5 * len * wd,
      r2: (wd * 1.1) ** 2 + (len / 3) ** 2,
    });
  }
  for (let z = CASCADE.z0; z < CASCADE.z1; z += 22) {
    const x = w.cascadeX(z);
    em.push({ x, y: w.height(x, z, 1) + 2, z: z - 3, p: 150, r2: 90 });
  }
  const vent: Emitter = { x: VENT.x, y: VENT.h * 0.97, z: VENT.z, p: 700000, r2: 150 ** 2 };
  em.push(vent);

  /** Light scattered into the ray by smoke, from every source (single scattering, closed form). */
  const airlight = (dx: number, dy: number, dz: number, tMax: number) => {
    let a = 0;
    for (const e of em) {
      const ey = e.y - eye;
      const tp = e.x * dx + ey * dy + e.z * dz;
      const d = Math.sqrt(Math.max(0, e.x * e.x + ey * ey + e.z * e.z - tp * tp) + e.r2 * 2.5);
      a += (e.p / d) * (Math.atan((tMax - tp) / d) + Math.atan(tp / d));
    }
    return a;
  };

  const v = new Float32Array(nx * ny); // scene radiance, exposed after the bloom
  const glow = new Float32Array(nx * ny); // the lava's own share of it
  const horizonGlow = 0.011;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const q = j * nx + i;
      const sx = i * step;
      const sy = j * step;
      const u = (sx - cx * W) / focal;
      const tv = (hY - sy) / focal;
      const nrm = 1 / Math.hypot(u, tv, 1);
      const z = hitZ[q];
      if (z < 0) {
        // Sky: night above, a smoky afterglow of the eruption low down.
        const el = Math.max(0, tv);
        const air = airlight(u * nrm, tv * nrm, nrm, 20000);
        // The plume leans with the wind and frays out as it climbs.
        const vx = VENT.x / VENT.z;
        const vy = (VENT.h - eye) / VENT.z;
        const up = tv - vy;
        const lean = u - vx - 0.75 * Math.max(0, up) ** 1.25;
        const wx = 0.5 * fbm(u * 5, tv * 5 + 3, seed + 210, 4);
        const wy = 0.5 * fbm(u * 5 + 8, tv * 5, seed + 211, 4);
        const puff = 0.5 + 0.9 * fbm(u * 7 + wx * 1.6, tv * 6 + wy * 1.6, seed + 200, 7);
        const wide = 0.035 + 0.42 * Math.max(0, up);
        const body = up > -0.02 ? Math.exp(-((lean / wide) ** 2)) * smooth(-0.02, 0.03, up) : 0;
        const plume =
          body * clamp01(puff) * (0.2 * Math.exp(-up / 0.07) + 0.02 * Math.exp(-up / 0.35));
        const veil = 0.55 + 0.75 * clamp01(0.5 + fbm(u * 2.2 + wx, tv * 7 + wy, seed + 220, 6));
        const r =
          0.0009 + horizonGlow * Math.exp(-el / 0.14) * veil + air * 0.0000016 * veil + plume;
        v[q] = r;
        continue;
      }
      const x = u * z;
      const y = hitY[q];
      const foot = Math.max(0.06, (z * step) / focal);
      const h0 = w.height(x, z, foot);
      const nxv = -(w.height(x + foot, z, foot) - h0) / foot;
      const nzv = -(w.height(x, z + foot, foot) - h0) / foot;
      const nl = 1 / Math.hypot(nxv, 1, nzv);
      const Nx = nxv * nl;
      const Ny = nl;
      const Nz = nzv * nl;
      let E = 0;
      for (const e of em) {
        const lx = e.x - x;
        const ly = e.y - y;
        const lz = e.z - z;
        const d2 = lx * lx + ly * ly + lz * lz + e.r2;
        const bound = e.p / d2;
        if (bound < 0.004) continue;
        const d = Math.sqrt(d2);
        const cosN = (lx * Nx + ly * Ny + lz * Nz) / d;
        const cN = e === vent ? cosN : cosN + 0.06;
        if (cN <= 0) continue;
        const g = bound * cN * (0.3 + 0.7 * clamp01(-ly / d));
        if (g < 0.002) continue;
        // Shadow: does the land rise above the line to the source?
        let vis = 1;
        for (let k = 1; k <= 7 && vis > 0; k++) {
          const t = (k - 0.5) / 8;
          const over = heightAt(x + lx * t, z + lz * t) - (y + ly * t);
          vis = Math.min(vis, 1 - over / (0.6 + 0.035 * d));
        }
        if (vis > 0) E += g * Math.min(1, vis);
      }
      // Smoky sky light from above, and the glow behind the peaks grazing the crests.
      const skyE = 0.013 * (0.4 + 0.6 * Ny) + 0.085 * Math.max(0, 0.25 * Ny + 0.95 * Nz - 0.1 * Nx);
      const albedo =
        0.085 *
        (0.5 +
          0.7 * clamp01(0.5 + fbm(x / (0.4 + foot * 3), z / (0.4 + foot * 3) + y, seed + 301, 3))) *
        (0.8 + 0.5 * fbm(x / (6 + z * 0.02), z / (6 + z * 0.02) + y / 5, seed + 300, 3));
      const T = w.heat(x, z, foot);
      const melt = radiance(T);
      let r = albedo * (E * 1.15 + skyE);
      glow[q] = melt;
      const dist = z / nrm;
      const tr = Math.exp(-dist / 5200);
      const air = airlight(u * nrm, tv * nrm, nrm, dist);
      r = r * tr + 0.0075 * (1 - tr) + air * 0.0000016;
      v[q] = r;
    }

  // ── Lens and smoke bloom: the melt's light spreads over its surroundings ──
  const spread = (src: Float32Array, rad: number) => {
    let cur = src;
    for (let pass = 0; pass < 3; pass++)
      for (const [m, len, stride, hop] of [
        [ny, nx, 1, nx],
        [nx, ny, nx, 1],
      ]) {
        const out = new Float32Array(cur.length);
        for (let l = 0; l < m; l++) {
          const o = l * hop;
          let sum = 0;
          for (let k = -rad; k <= rad; k++)
            sum += cur[o + Math.min(len - 1, Math.max(0, k)) * stride];
          for (let k = 0; k < len; k++) {
            out[o + k * stride] = sum / (2 * rad + 1);
            sum +=
              cur[o + Math.min(len - 1, k + rad + 1) * stride] -
              cur[o + Math.max(0, k - rad) * stride];
          }
        }
        cur = out;
      }
    return cur;
  };
  const unit = Math.min(W, H) / 2160 / (step / 4);
  const near = spread(glow, Math.max(1, Math.round(3 * unit)));
  const wide = spread(glow, Math.max(3, Math.round(16 * unit)));
  for (let q = 0; q < v.length; q++) v[q] += 0.1 * near[q] + 0.045 * wide[q];

  // ── The melt again, four times finer, where there is any ──────────────────
  const fx = 2 * nx - 1;
  const fy = 2 * ny - 1;
  const lava = new Float32Array(fx * fy);
  const bil = (g: Float32Array, i: number, j: number) => {
    const a = (j >> 1) * nx + (i >> 1);
    const b = a + (i & 1);
    const c = a + (j & 1) * nx;
    return (g[a] + g[b] + g[c] + g[c + (i & 1)]) / 4;
  };
  const hot = spread(glow, 1);
  for (let j = 0; j < fy; j++)
    for (let i = 0; i < fx; i++) {
      const q = j * fx + i;
      const base = bil(v, i, j);
      let g = 0;
      if (bil(hot, i, j) > 1e-4) {
        const a = (j >> 1) * nx + (i >> 1);
        const b = a + (j & 1) * nx;
        const z = bil(hitZ, i, j);
        // Across a ridge line the two depths do not belong together.
        if (hitZ[a] > 0 && Math.abs(hitZ[b] - hitZ[a]) < 0.12 * z) {
          const foot = (z * step) / focal / 2;
          const dz = (Math.abs(hitZ[b] - hitZ[a]) || foot) / 5;
          const u = ((i * step) / 2 - cx * W) / focal;
          for (const [ox, oz] of [
            [-0.25, -1],
            [0.25, 1],
            [0.25, -1],
            [-0.25, 1],
          ])
            g += radiance(w.heat(u * z + ox * foot, z + oz * dz, foot)) / 4;
        } else g = bil(glow, i, j);
      }
      lava[q] = film(base + g);
    }
  for (let q = 0; q < v.length; q++) v[q] = film(v[q] + glow[q]);

  // ── Fields → vector: the sky in fine steps, the land clipped to its skyline ─
  const layers: BrickOutput[] = [];
  const air = v.slice();
  for (let i = 0; i < nx; i++) {
    const edge = Math.min(ny - 1, Math.ceil(skyline[i] / step));
    for (let j = edge; j < ny; j++) air[j * nx + i] = air[Math.max(0, edge - 1) * nx + i];
    for (let j = 0; j <= edge; j++) v[j * nx + i] = v[Math.min(ny - 1, edge + 1) * nx + i];
  }
  const paint = (field: Float32Array, fine: number, tol: number, k = 1) => {
    let lo = 1;
    let hi = 0;
    for (const l of field) {
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
    }
    const f: Field = {
      v: field,
      nx: k * (nx - 1) + 1,
      ny: k * (ny - 1) + 1,
      x0: 0,
      y0: 0,
      dx: step / k,
      dy: step / k,
    };
    return `<rect width="${W}" height="${H}" fill="${ramp(lo)}"/><g transform="scale(.5)">${isobands(f, toneSteps(lo + fine / 2, hi, fine), ramp, tol, step * step * 1.3)}</g>`;
  };
  const outline = Array.from(skyline, (y, i) => `${n(i * step)} ${n(y)}`).join("L");
  layers.push({ elements: `<g id="ve-sky">${paint(air, 0.0042, 0.7)}</g>` });
  const sky = Math.min(...skyline);
  layers.push(
    starField({
      id: "ve-st",
      width: W,
      horizonY: Math.max(sky, hY * 0.8),
      count: portrait ? 70 : 90,
      tints: [
        keepLightness(tone(palest([c.keywords, c.functions, c.strings, c.types]), 0.2), 0.8, 0.93),
      ],
      avoid: {
        cx: cx * W + (focal * VENT.x) / VENT.z,
        cy: hY - (focal * VENT.h) / VENT.z,
        r: 0.17 * focal,
      },
      rng: rngFrom(`${id}-stars`),
    })
  );
  layers.push({
    defs: `<clipPath id="ve-land"><path d="M0 ${H}L${outline}L${W} ${H}z"/></clipPath>`,
    elements: `<g clip-path="url(#ve-land)">${paint(lava, 0.0095, 0.4, 2)}</g>`,
  });
  layers.push(grainBrick("ve-grain", W, H, ramp(0.8), 0.03));
  return mergeBricks(layers);
}

export function composeVoidEmber(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(voidEmberMotif(p), p);
}
