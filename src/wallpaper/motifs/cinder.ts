/**
 * Cinder — a burnt forest at night, lit only by what still smoulders.
 *
 * Concept: the fire has passed. Charred snags stand in thick smoke over a
 * forest floor of ash; three things still glow and are the only light: a
 * smouldering log right of centre, a scattered bed of coals far left and a
 * hollow stump on the right that glows at its foot. The smoke drifts left and
 * cools from rust (low, where the embers light it) to ash (high). No horizon:
 * the ground dissolves into the smoke.
 *
 * World (x right, y up, z away; metres): a gently undulating forest floor
 * (height field, ±0.3) from the frame bottom to z 70; ~100 snags as tapered,
 * leaning cylinders (r 0.12–0.35, h 1.5–14) in a clumped scatter over z 2–36;
 * the log lies diagonally from (0.25, 9.6) to (2.75, 8.55), the stump stands
 * at (4, 6), the coal bed spreads around (−6, 16). Smoke is a set of formless
 * world-space volumes (centre, radius) placed in the same depth order as
 * everything else, so the snags in front of the log's lit smoke belly stand
 * dark against it. Emitters (coals, cracks, sparks) are painted last, since
 * their light scatters in the air in front of the ground.
 *
 * Camera: eye 1.6. Monitor and tablet: horizon 0.55, focal 0.75·H (constant
 * vertical field, so the tablet sees the central 75 %). Mobile: horizon 0.52,
 * focal W/1.4 (≈70° across), panned (yawed) about the eye so the log sits
 * near 0.55 W. The world is identical on every platform; only the camera
 * changes. (A yaw, not `cam.cx`: terrainSlices offsets its samples by cx
 * twice, which leaves the right edge of a shifted view uncovered.)
 *
 * Light: nine point lights (three along the log, one in the stump's hollow,
 * five over the coal bed), each I/(1 + (d/r)²)·max(0, n·L) against the true
 * normal — ground pools take the terrain's shape, snags are shaded across
 * their width from sampled cylinder normals with a crisp terminator, strongest
 * low on the trunk. Sky light is a faint ash ambient on up-facing ground.
 *
 * Atmosphere: smoke air, visibility 10 (thick). Every colour is mixed toward
 * the opaque air colour at its own altitude (warm low smoke, darker high
 * smoke), never toward transparency; far snags stay readable at 80 %.
 *
 * Wood: every trunk, limb and log is a round form shaded across short strips
 * from its true normal (`skin`): the ember lamps, the lit smoke belly over the
 * log (an area light) and the smoke behind (a wrapped rim). On the near forms
 * the normal is tilted by a char relief (`barkOf`): alligator plates longer
 * than wide, drying checks along the grain, patches that stay smooth. The
 * strips sample the relief every ~5 px and a kernel of ~2 px reconstructs it
 * between them, inside a crisp outline clip. Trunks flare into roots whose
 * outline is projected on the ground, stand in heaped ash, break off in a long
 * splinter and carry limbs that taper, bend and fork in world space. The left
 * framing snag also takes a backdrop rim (3D2-05): toward its silhouette it
 * picks up the colour of the smoke behind it, most on the plume's side.
 *
 * Embers: the log is charcoal, so dark plates hide the heat and the cracks
 * between them glow, only along its underside; the stump's hollow holds a bed
 * of coals. Specks lie only beside what still glows.
 *
 * Ash: drifts of four band-limited octaves (each fades before it aliases),
 * lit at a grazing angle by the embers and the belly; fallen logs, twigs and
 * char flakes lie on it with a soft contact shadow.
 *
 * Personal touch: the snags standing beside the log catch its light low on
 * their facing side, as if the forest were still warm inside.
 */
import { converter, formatHex, oklch } from "culori";
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import {
  type Camera,
  hazeAt,
  norm3,
  project,
  type SliceProfile,
  terrainSlices,
  type V3,
  valueNoise2D,
} from "./scene3d.js";
import {
  fbm1D,
  grainBrick,
  keepLightness,
  lightness,
  mix,
  n,
  palest,
  rngFrom,
  shade,
  smoothPath,
  starField,
  tone,
} from "./shared.js";

// ─── Small helpers ───────────────────────────────────────────────────────────

/** Palette role whose OKLCH hue is nearest `target` (chroma >= minC). */
function byHue(cands: string[], target: number, minC: number): string {
  let best = cands[0];
  let bestD = Number.POSITIVE_INFINITY;
  for (const c of cands) {
    const o = oklch(c);
    if (!o || (o.c ?? 0) < minC) continue;
    const dh = Math.abs((((o.h ?? 0) - target + 540) % 360) - 180);
    if (dh < bestD) {
      bestD = dh;
      best = c;
    }
  }
  return best;
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
/** Wrapped Lambert: light from a broad source still reaches faces turned sideways. */
const wrap = (nl: number, w: number) => Math.max(0, (nl + w) / (1 + w));
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Standard normal sample from a seeded uniform stream (Box-Muller). */
const gauss = (rng: () => number) =>
  Math.sqrt(-2 * Math.log(1 - rng() * 0.999)) * Math.cos(2 * Math.PI * rng());

interface Pt {
  x: number;
  y: number;
}

// Shading runs on OKLab triples; hex strings are made only for the stops kept.
type Lab = [number, number, number];
const toOklab = converter("oklab") as (
  c: string
) => { l: number; a: number; b: number } | undefined;
const lab = (c: string): Lab => {
  const o = toOklab(c);
  return [o?.l ?? 0, o?.a ?? 0, o?.b ?? 0];
};
const lerpLab = (a: Lab, b: Lab, t: number): Lab => {
  const k = clamp(t, 0, 1);
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
};
const hexOf = (c: Lab) => formatHex({ mode: "oklab", l: c[0], a: c[1], b: c[2] });

/**
 * Gradient stops for colours sampled at `us` (0–1): a sample is kept only
 * where the straight ramp between its kept neighbours would miss it by more
 * than `tol` (OKLab), so dark, featureless bark costs two stops.
 */
function rampStops(us: number[], cols: Lab[], tol: number): string {
  const keep = us.map((_, i) => i === 0 || i === us.length - 1);
  const stack: Array<[number, number]> = [[0, us.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop() as [number, number];
    let worst = -1;
    let err = tol;
    for (let m = a + 1; m < b; m++) {
      const t = (us[m] - us[a]) / (us[b] - us[a]);
      const e = Math.hypot(
        cols[a][0] + (cols[b][0] - cols[a][0]) * t - cols[m][0],
        cols[a][1] + (cols[b][1] - cols[a][1]) * t - cols[m][1],
        cols[a][2] + (cols[b][2] - cols[a][2]) * t - cols[m][2]
      );
      if (e > err) {
        err = e;
        worst = m;
      }
    }
    if (worst > 0) {
      keep[worst] = true;
      stack.push([a, worst], [worst, b]);
    }
  }
  return us
    .map((u, i) =>
      keep[i]
        ? `<stop offset="${n(u, 3).replace(/^0\./, ".")}" stop-color="${hexOf(cols[i])}"/>`
        : ""
    )
    .join("");
}

/** Cellular noise: F2 − F1, 0 on the border between two cells (a char crack). */
function cellular(x: number, y: number, seed: number): number {
  const hash = (i: number, j: number, k: number) => {
    let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263) + seed * 7919 + k * 1274126177) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  let f1 = 9;
  let f2 = 9;
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) {
      const d = Math.hypot(
        x - (ix + i + 0.1 + 0.8 * hash(ix + i, iy + j, 1)),
        y - (iy + j + 0.1 + 0.8 * hash(ix + i, iy + j, 2))
      );
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return f2 - f1;
}

/** Char relief at (arc length s, height h) in metres: height and crack depth 0–1. */
type Bark = (s: number, h: number) => { b: number; cav: number };

/** One cross-section of a round, charred form, seen from the eye. */
interface Ring {
  /** Screen centre and half-widths (px) to the left and right of it. */
  c: Pt;
  wl: number;
  wr: number;
  /** World centre, radius, position along the form (m). */
  q: V3;
  r: number;
  h: number;
  /** World axes: screen-right, toward the eye, along the form. */
  side: V3;
  face: V3;
  up: V3;
  /** Outward flare of the surface at this height (−dr/dh), per angle. */
  flare?: (th: number) => number;
}

interface SkinOptions {
  id: string;
  /** Painter's distance (haze). */
  zc: number;
  /** Samples across the width. */
  K: number;
  bark: Bark | null;
  /** Finite-difference step for the relief (m). */
  eps: number;
  /** Slow char tone along the form (0.6–1.3). */
  tone: (h: number) => number;
  rim?: number;
  /** Glow (0–1) of the surface at (arc, height, crack depth). */
  ember?: (s: number, h: number, cav: number) => number;
  tol?: number;
}

/** A polyline whose corners are rounded by `r` px: small, blunt, splintered edges. */
function roundedLine(pts: Pt[], r: number): string {
  let d = "";
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const c = pts[i + 1];
    const la = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const lc = Math.hypot(c.x - b.x, c.y - b.y) || 1;
    const ra = Math.min(r, la * 0.45);
    const rc = Math.min(r, lc * 0.45);
    d += `L${n(b.x + ((a.x - b.x) * ra) / la)},${n(b.y + ((a.y - b.y) * ra) / la)}Q${n(b.x)},${n(b.y)} ${n(b.x + ((c.x - b.x) * rc) / lc)},${n(b.y + ((c.y - b.y) * rc) / lc)}`;
  }
  const last = pts[pts.length - 1];
  return `${d}L${n(last.x)},${n(last.y)}`;
}

/** A point light on or just above the forest floor. */
interface Lamp {
  p: V3;
  /** Intensity at the source (1 = the log at its hottest). */
  I: number;
  /** Distance at which the light has fallen to half. */
  r: number;
  /** Colour family: 0 log (orange), 1 stump (hot), 2 coal bed (deep red). */
  tint: 0 | 1 | 2;
}

interface Snag {
  x: number;
  z: number;
  r: number;
  h: number;
  /** Lean of the top in world metres (x, z). */
  lx: number;
  lz: number;
  taper: number;
  /** Main limbs (they fork on their own). */
  stubs: number;
  key: string;
  /**
   * Backdrop rim (review 3D2-05), for the near framing snag: its flanks
   * catch the light of what stands behind them, strongest on the side
   * turned toward the log's lit smoke, rolling off around the cylinder.
   */
  rim?: number;
}

/** Something painted at one distance, in the painter's order of the terrain. */
interface Item {
  z: number;
  draw: () => BrickOutput;
}

export function cinderMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-cinder-${part}`);

  // ── Value plan: night ink darkest, smoke air a step up, embers the only heat
  const bgL = lightness(c.bg);
  const warmCands = [
    c.hueOrange,
    c.numbers,
    c.variables,
    c.strings,
    c.hueRed,
    c.accentSoft,
    c.types,
    c.constants,
  ];
  // Three ember temperatures: the log orange, the stump hotter, the bed deeper.
  const emberLog = keepLightness(byHue(warmCands, 38, 0.1), 0.6, 0.68);
  const yellowish = byHue([...warmCands, c.hueYellow, c.attributes], 72, 0.05);
  const emberHot = keepLightness(mix(emberLog, yellowish, 0.55), 0.8, 0.88);
  const emberDeep = keepLightness(byHue(warmCands, 22, 0.1), 0.5, 0.56);
  const tints = [emberLog, mix(emberLog, emberHot, 0.6), emberDeep];

  const coolSrc = palest([c.functions, c.types, c.hueBlue, c.hueCyan, c.tags, c.keywords]);
  const ash = tone(coolSrc, 0.16);
  // Air at three altitudes: warm low smoke, darker smoke aloft, night at the top.
  const hazeLow = keepLightness(mix(mix(c.bg, ash, 0.3), emberLog, 0.05), bgL + 0.07, bgL + 0.1);
  const hazeHigh = keepLightness(mix(c.bg, ash, 0.18), bgL + 0.025, bgL + 0.05);
  const night = shade(c.bg, 0.7);
  const air = (y: number) =>
    mix(mix(hazeLow, hazeHigh, smooth(1, 8, y)), night, 0.75 * smooth(8, 22, y));
  const soot = shade(c.bg, 0.6);
  const bark = shade(c.bg, 0.55);
  const barkAmb = keepLightness(mix(bark, ash, 0.1), bgL * 0.55, bgL * 0.75);
  const floorChar = keepLightness(mix(c.bg, ash, 0.05), bgL * 0.6, bgL * 0.8);
  const floorAsh = keepLightness(mix(c.bg, ash, 0.16), bgL - 0.01, bgL + 0.02);
  const smokeAsh = keepLightness(mix(c.bg, ash, 0.42), bgL + 0.14, bgL + 0.2);
  // What each ember's light looks like on each material (albedo-limited).
  const litOn = (base: string, lo: number, hi: number) =>
    tints.map(t => keepLightness(mix(t, base, 0.3), lo, hi));
  const groundLit = litOn(floorAsh, 0.4, 0.5);
  const barkLit = litOn(bark, 0.27, 0.35);
  const smokeLit = litOn(smokeAsh, 0.4, 0.48);

  // ── One camera per platform, same world ───────────────────────────────────
  const portrait = H > W;
  const cam: Camera = portrait
    ? { W, H, horizon: 0.52, eye: 1.6, focal: W / 1.4 }
    : { W, H, horizon: 0.55, eye: 1.6, focal: 0.75 * H };
  const f = cam.focal;
  // Mobile pans right (a yaw about the eye, not a shifted view centre) so the
  // log sits near 0.55 W; the eye stays at the origin, so what hides what is
  // the same world on every platform.
  const yaw = portrait ? Math.atan(1.5 / 9) - Math.atan((0.05 * W) / f) : 0;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  /** World → camera space. */
  const toCam = (q: V3): V3 => [q[0] * cy - q[2] * sy, q[1], q[0] * sy + q[2] * cy];
  /** Camera-space ground point → world (x, z). */
  const toWorld = (x: number, z: number) => [x * cy + z * sy, -x * sy + z * cy];
  const P = (q: V3) => project(cam, toCam(q));
  /** Distance along the view axis (what the painter's order and haze use). */
  const depth = (q: V3) => toCam(q)[2];
  const atm = { haze: hazeLow, visibility: 10, max: 0.8 };
  // The ground dissolves fully: its own cap is higher, so no horizon line shows.
  const groundAtm = { haze: hazeLow, visibility: 10, max: 0.95 };
  const hz = (z: number) => hazeAt(atm, z);
  /** Opaque aerial perspective at the point's own altitude. */
  const fog = (col: string, y: number, z: number) => mix(col, air(y), hz(z));

  // ── Ground: a gently undulating forest floor, calm in front ───────────────
  const g1 = valueNoise2D(key("ground"), 64);
  const g2 = valueNoise2D(key("ground2"), 64);
  const patchN = valueNoise2D(key("patch"), 64);
  // Settled ash: soft drifts and hollows on top of the slow undulation. Each
  // octave fades out before its wavelength, foreshortened on the ground,
  // falls under a few px (it would alias into lines).
  const relief: Array<[number, number, (x: number, z: number) => number]> = [
    [2.1, 0.1, valueNoise2D(key("ash0"))],
    [0.95, 0.044, valueNoise2D(key("ash1"))],
    [0.42, 0.013, valueNoise2D(key("ash2"))],
    [0.2, 0.005, valueNoise2D(key("ash3"))],
  ];
  const seen = (wave: number, z: number) => smooth(9, 26, (wave * f * cam.eye) / (z * z));
  /** Ash heaped against each foot (filled once the snags stand). */
  const mounds: Array<{ x: number; z: number; r: number; h: number }> = [];
  const height = (x: number, z: number) => {
    let h =
      smooth(1.4, 6, z) * (0.3 * g1(x * 0.16, z * 0.16) + 0.08 * g2(x * 0.5 + 7, z * 0.5 + 3));
    for (const [wave, amp, noise] of relief) {
      const k = seen(wave, z);
      // Turned lattice, so no octave lines up with the view.
      if (k > 0)
        h += k * amp * noise((0.8 * x + 0.6 * z) / wave + 11, (0.8 * z - 0.6 * x) / wave + 5);
    }
    for (const m of mounds) {
      const d2 = ((x - m.x) ** 2 + (z - m.z) ** 2) / (m.r * m.r);
      if (d2 < 9) h += m.h * Math.exp(-d2);
    }
    return h;
  };

  // ── Embers in world space ─────────────────────────────────────────────────
  const logA: V3 = [0.25, 0, 9.6];
  const logB: V3 = [2.75, 0, 8.55];
  const logR = 0.21;
  const logAt = (t: number): V3 => {
    const x = logA[0] + (logB[0] - logA[0]) * t;
    const z = logA[2] + (logB[2] - logA[2]) * t;
    return [x, height(x, z) + logR * 0.8, z];
  };
  const stumpP: V3 = [4, height(4, 6), 6];
  // The lit smoke belly over the log, as an area light for the snags' flanks.
  const belly: V3 = (() => {
    const lq = logAt(0.5);
    return [lq[0] - 0.3, lq[1] + 1.25, lq[2] + 0.25];
  })();
  const bedC = { x: -6, z: 16 };
  const lamps: Lamp[] = [];
  for (const [t, I] of [
    [0.3, 0.9],
    [0.52, 1.4],
    [0.72, 1.0],
  ] as const) {
    const q = logAt(t);
    // In front of and just under the log, where its glowing underside faces.
    lamps.push({ p: [q[0], q[1] - 0.05, q[2] - 0.35], I, r: 1, tint: 0 });
  }
  lamps.push({
    p: [stumpP[0] - 0.05, stumpP[1] + 0.3, stumpP[2] - 0.45],
    I: 0.55,
    r: 0.75,
    tint: 1,
  });
  {
    const rng = key("bedlamps");
    for (let i = 0; i < 5; i++) {
      const x = bedC.x + gauss(rng) * 1.1;
      const z = bedC.z + gauss(rng) * 0.8;
      lamps.push({ p: [x, height(x, z) + 0.3, z], I: 0.3 + 0.25 * rng(), r: 0.8, tint: 2 });
    }
  }

  /** Per-lamp light at q (with Lambert against `nrm` unless null). */
  const lightAt = (q: V3, nrm: V3 | null) =>
    lamps.map(l => {
      const v: V3 = [l.p[0] - q[0], l.p[1] - q[1], l.p[2] - q[2]];
      const d = Math.hypot(v[0], v[1], v[2]) || 1e-3;
      const k = l.I / (1 + (d / l.r) ** 2);
      return nrm ? k * Math.max(0, dot(nrm, [v[0] / d, v[1] / d, v[2] / d])) : k;
    });
  /** Light a base colour with the lamps' contributions on a material. */
  const lightUp = (base: string, ks: number[], litCols: string[], gain: number) => {
    let out = base;
    let sum = 0;
    let col = "";
    ks.forEach((k, i) => {
      if (k < 0.003) return;
      const lc = litCols[lamps[i].tint];
      col = sum === 0 ? lc : mix(col, lc, k / (sum + k));
      sum += k;
    });
    if (sum > 0) out = mix(base, col, Math.min(1, sum * gain) ** 0.85);
    return out;
  };

  // ── Snags: a clumped scatter over a fixed world region ────────────────────
  // Angular wedges (seen from the eye) kept clear in front of each ember.
  const wedge = (x: number, z: number, x0: number, x1: number, zMax: number) =>
    z < zMax && x / z > x0 / zMax - 0.02 && x / z < x1 / zMax + 0.02;
  const blocked = (x: number, z: number) =>
    wedge(x, z, logA[0] - 0.25, logB[0] + 0.25, 9.6) ||
    wedge(x, z, stumpP[0] - 0.6, stumpP[0] + 0.6, 6.6) ||
    wedge(x, z, bedC.x - 0.9, bedC.x + 0.9, 16.5) ||
    Math.hypot(x - 1.5, z - 9) < 1.4 ||
    Math.hypot(x - stumpP[0], z - stumpP[2]) < 0.9;
  const snags: Snag[] = [];
  {
    const rng = key("scatter");
    const z0 = 2.2;
    const z1 = 36;
    const halfW = (z: number) => 1.3 * z + 0.6;
    const centres = Array.from({ length: 10 }, () => {
      const z = Math.sqrt(z0 * z0 + rng() * (z1 * z1 - z0 * z0));
      return { x: (2 * rng() - 1) * halfW(z), z };
    });
    const pts: Array<{ x: number; z: number }> = [];
    // The personal touch: a few snags just beside and behind the log.
    for (const [x, z] of [
      [-0.75, 9.9],
      [3.55, 9.2],
      [1.15, 10.7],
    ] as const)
      pts.push({ x: x + (rng() - 0.5) * 0.3, z: z + (rng() - 0.5) * 0.3 });
    let guard = 0;
    while (pts.length < 96 && guard++ < 6000) {
      let x: number;
      let z: number;
      if (rng() < 0.84) {
        const cc = centres[Math.floor(rng() * centres.length)];
        x = cc.x + gauss(rng) * 1.5;
        z = cc.z + gauss(rng) * 1.5;
      } else {
        z = Math.sqrt(z0 * z0 + rng() * (z1 * z1 - z0 * z0));
        x = (2 * rng() - 1) * halfW(z);
      }
      if (z < z0 || z > z1 || Math.abs(x) > halfW(z) || blocked(x, z)) continue;
      if (pts.some(q => Math.hypot(q.x - x, q.z - z) < 1.15)) continue;
      pts.push({ x, z });
    }
    pts.forEach((q, i) => {
      const r2 = key(`snag-${i}`);
      const cls = r2();
      const tall = cls > 0.74;
      const stumpy = cls < 0.4;
      const h = stumpy ? 1.5 + 2 * r2() : tall ? 8 + 6 * r2() : 3.5 + 4.5 * r2();
      const r = clamp((tall ? 0.18 : 0.12) + 0.17 * r2(), 0.12, 0.35);
      const lean = (r2() * 6 * Math.PI) / 180; // ≤ 6°
      const dir = r2() * Math.PI * 2;
      snags.push({
        x: q.x,
        z: q.z,
        r,
        h,
        lx: Math.tan(lean) * h * Math.cos(dir),
        lz: Math.tan(lean) * h * Math.sin(dir) * 0.5,
        taper: tall ? 0.45 + 0.2 * r2() : 0.2 + 0.3 * r2(),
        stubs: tall ? 3 + Math.floor(r2() * 4) : !stumpy ? 1 + Math.floor(r2() * 3) : 0,
        key: `snag-${i}`,
      });
    });
    // Two near snags frame the view. The left one (3D2-05) is a burnt trunk
    // snapped at 3.4 m with a ragged top and two stubs inside the frame,
    // leaning a little outward, at x/z = -0.67: wholly inside the tablet
    // frame (edge at -0.89; at -0.8 it was a full-height edge sliver) and
    // wholly outside the panned mobile one; it carries the backdrop rim.
    // The right one stands a little deeper and is snapped off at ~4 m, so
    // its broken top sits inside the monitor frame.
    snags.push(
      {
        x: -2,
        z: 3,
        r: 0.17,
        h: 3.4,
        lx: -0.3,
        lz: 0,
        taper: 0.35,
        stubs: 3,
        key: "near-l",
        rim: 1,
      },
      { x: 4.45, z: 4.6, r: 0.2, h: 4.1, lx: -0.2, lz: 0, taper: 0.22, stubs: 3, key: "near-r" }
    );
  }

  // Contact shadow (ambient occlusion) on the ground round each snag's foot.
  const grid = new Map<string, Snag[]>();
  const cell = (x: number, z: number) => `${Math.floor(x / 2)},${Math.floor(z / 2)}`;
  for (const s of snags) {
    const k = cell(s.x, s.z);
    grid.set(k, [...(grid.get(k) ?? []), s]);
  }
  /** Fallen wood lying on the ash: soft contact shadow along its length. */
  const lying: Array<{ a: V3; b: V3; r: number }> = [];
  const occlusion = (x: number, z: number) => {
    let ao = 1;
    for (const w of lying) {
      const ex = w.b[0] - w.a[0];
      const ez = w.b[2] - w.a[2];
      const t = clamp(((x - w.a[0]) * ex + (z - w.a[2]) * ez) / (ex * ex + ez * ez), 0, 1);
      const d = Math.hypot(x - w.a[0] - ex * t, z - w.a[2] - ez * t) / (w.r * 2.1);
      if (d < 2.5) ao *= 1 - 0.65 * Math.exp(-d * d);
    }
    for (let i = -1; i <= 1; i++)
      for (let j = -1; j <= 1; j++)
        for (const s of grid.get(cell(x + i * 2, z + j * 2)) ?? []) {
          const d = Math.hypot(x - s.x, z - s.z);
          ao *= 1 - 0.6 * Math.exp(-((d / (s.r * 3.2)) ** 2));
        }
    return ao;
  };

  const layers: BrickOutput[] = [];
  let uid = 0;
  // Bark strips sample the relief every ~5 px; this small vertical kernel,
  // inside the crisp outline clip, reconstructs it between the samples (raw
  // strips showed as blocks at 2x). One definition, applied per trunk only.
  const barkBlur = (5 * W) / 3840;
  layers.push({
    defs: `<filter id="cb-bark" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${n(barkBlur * 0.1, 2)} ${n(barkBlur * 0.42, 2)}"/></filter>`,
    elements: "",
  });

  /** A formless soft volume: rotated elliptical radial gradient, no edge. */
  const volume = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    col: string,
    op: number
  ): BrickOutput => {
    const id = `cbv${uid++}`;
    return {
      defs: `<radialGradient id="${id}" cx="${n(cx)}" cy="${n(cy)}" r="${n(rx)}" gradientTransform="rotate(${n(rot)} ${n(cx)} ${n(cy)}) translate(0 ${n(cy * (1 - ry / rx))}) scale(1 ${n(ry / rx, 3)})" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${col}" stop-opacity="${n(op, 3)}"/><stop offset=".35" stop-color="${col}" stop-opacity="${n(op * 0.62, 3)}"/><stop offset=".7" stop-color="${col}" stop-opacity="${n(op * 0.17, 3)}"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`,
      elements: `<rect x="${n(cx - rx * 1.05)}" y="${n(cy - rx * 1.05)}" width="${n(rx * 2.1)}" height="${n(rx * 2.1)}" fill="url(#${id})"/>`,
    };
  };
  /** An emitter: hot core, steep PSF-like falloff, no edge (tight, lesson 4). */
  const glow = (
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    rot: number,
    core: string,
    col: string,
    op: number
  ): BrickOutput => {
    const id = `cbg${uid++}`;
    return {
      defs: `<radialGradient id="${id}" cx="${n(cx)}" cy="${n(cy)}" r="${n(rx)}" gradientTransform="rotate(${n(rot)} ${n(cx)} ${n(cy)}) translate(0 ${n(cy * (1 - ry / rx))}) scale(1 ${n(ry / rx, 3)})" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="${core}" stop-opacity="${n(op, 3)}"/><stop offset=".12" stop-color="${mix(core, col, 0.5)}" stop-opacity="${n(op * 0.62, 3)}"/><stop offset=".35" stop-color="${col}" stop-opacity="${n(op * 0.22, 3)}"/><stop offset=".7" stop-color="${col}" stop-opacity="${n(op * 0.05, 3)}"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></radialGradient>`,
      elements: `<rect x="${n(cx - rx * 1.05)}" y="${n(cy - rx * 1.05)}" width="${n(rx * 2.1)}" height="${n(rx * 2.1)}" fill="url(#${id})"/>`,
    };
  };

  // ── Sky: the air at the altitude a view ray reaches ~10 m out ─────────────
  {
    const hY = cam.horizon * H;
    const stops: string[] = [];
    for (let i = 0; i <= 8; i++) {
      const s = (i / 8) * hY;
      const alt = cam.eye + ((hY - s) * 10) / f;
      stops.push(`<stop offset="${n(s / H, 3)}" stop-color="${air(alt)}"/>`);
    }
    stops.push(`<stop offset="1" stop-color="${hazeLow}"/>`);
    layers.push({
      defs: `<linearGradient id="cbk" x1="0" y1="0" x2="0" y2="1">${stops.join("")}</linearGradient>`,
      elements: `<rect width="${W}" height="${H}" fill="url(#cbk)"/>`,
    });
  }
  // A few stars where the smoke thins, high up only.
  layers.push(
    starField({
      id: "cbst",
      width: W,
      horizonY: H * (portrait ? 0.3 : 0.4),
      count: portrait ? 14 : 24,
      tints: [
        keepLightness(tone(coolSrc, 0.2), 0.74, 0.84),
        keepLightness(mix(coolSrc, emberLog, 0.3), 0.66, 0.78),
      ],
      rng: key("stars"),
    })
  );

  // ── Depth-ordered items: snags, smoke volumes, the three embers ───────────
  const items: Item[] = [];
  const onScreen = (x0: number, x1: number) => x1 > -40 && x0 < W + 40;

  // ── Charred wood: one shading for trunks, limbs, fallen logs ──────────────
  const LB = {
    amb: lab(barkAmb),
    soot: lab(shade(c.bg, 0.42)),
    dust: lab(mix(floorAsh, ash, 0.1)),
    lit: barkLit.map(lab),
    belly: lab(smokeLit[0]),
    smokeAsh: lab(smokeAsh),
    deep: lab(emberDeep),
    log: lab(emberLog),
    hot: lab(emberHot),
  };
  const airLab = (y: number) => lab(air(y));
  /** Everything one cross-section needs to know about the light around it. */
  const spotAt = (q: V3, zc: number, sy0: number) => {
    const bv: V3 = [belly[0] - q[0], belly[1] - q[1], belly[2] - q[2]];
    const bd = Math.hypot(bv[0], bv[1], bv[2]) || 1;
    const near = lamps
      .map(l => {
        const w: V3 = [l.p[0] - q[0], l.p[1] - q[1], l.p[2] - q[2]];
        const d = Math.hypot(w[0], w[1], w[2]) || 1e-3;
        return {
          k: l.I / (1 + (d / l.r) ** 2),
          u: [w[0] / d, w[1] / d, w[2] / d] as V3,
          col: LB.lit[l.tint],
        };
      })
      .filter(l => l.k > 0.003);
    const gl = Math.hypot(bv[0], bv[2]) || 1;
    // What stands behind the form at this screen height: the smoke a view ray
    // reaches ~10 m out (as the sky gradient).
    const backAlt = Math.max(0.4, cam.eye + ((cam.horizon * H - sy0) * 10) / f);
    const airQ = airLab(q[1]);
    return {
      near,
      v: norm3([q[0], 0, q[2]]),
      b: [bv[0] / bd, bv[1] / bd, bv[2] / bd] as V3,
      kBelly: 0.5 / (1 + (bd / 2.6) ** 2),
      // The plume's glow beyond the reach of its own falloff: enough to draw
      // the relief on the side turned toward it.
      kFar: 0.2 / (1 + (bd / 9) ** 2),
      g: [bv[0] / gl, 0, bv[2] / gl] as V3,
      air: airQ,
      rim: lerpLab(airQ, LB.smokeAsh, 0.3),
      back: airLab(backAlt),
      hz: hz(zc),
    };
  };
  /** Colour of charred wood from its normal; `cav` 0–1 is how deep in a crack. */
  const charCol = (
    sp: ReturnType<typeof spotAt>,
    nrm: V3,
    cav: number,
    charK: number,
    rimW: number,
    ember: number
  ): Lab => {
    const open = 1 - 0.8 * cav;
    let col = lerpLab(LB.amb, LB.soot, cav);
    // Ash settles on what faces up.
    col = lerpLab(col, LB.dust, 0.55 * smooth(0.45, 0.95, nrm[1]) * open);
    let sum = 0;
    let lc: Lab = LB.amb;
    for (const l of sp.near) {
      const k = l.k * Math.max(0, dot(nrm, l.u)) * charK * open;
      if (k < 0.003) continue;
      lc = sum === 0 ? l.col : lerpLab(lc, l.col, k / (sum + k));
      sum += k;
    }
    if (sum > 0) col = lerpLab(col, lc, Math.min(1, sum * 1.2) ** 0.85);
    const nb = dot(nrm, sp.b);
    col = lerpLab(col, LB.belly, Math.min(0.45, sp.kBelly * wrap(nb, 0.5) * charK * open));
    col = lerpLab(col, LB.belly, sp.kFar * Math.max(0, nb) * charK * open);
    const nv = dot(nrm, sp.v);
    col = lerpLab(
      col,
      sp.rim,
      Math.min(0.6, 0.7 * wrap(nv, 0.45) * (0.6 + 0.4 * charK) * (1 - 0.6 * cav))
    );
    if (rimW > 0) {
      // Backdrop rim (3D2-05): grows toward the silhouette, weighted to the
      // side turned toward the log's plume.
      const gs = Math.max(0, dot(nrm, sp.g));
      const k = rimW * clamp(1 + nv, 0, 1) ** 0.9 * (0.3 + 0.6 * gs) * (0.7 + 0.3 * charK) * open;
      col = lerpLab(col, lerpLab(sp.back, LB.belly, 0.18 * gs), Math.min(0.92, k));
    }
    if (ember > 0.01) {
      const heat =
        ember < 0.5
          ? lerpLab(LB.deep, LB.log, ember * 2)
          : lerpLab(LB.log, LB.hot, (ember - 0.5) * 2);
      col = lerpLab(col, heat, Math.min(1, ember * 1.6));
    }
    // Emission reaches the eye attenuated less than reflected light.
    return lerpLab(col, sp.air, sp.hz * (1 - 0.55 * Math.min(1, ember)));
  };
  const smallN = valueNoise2D(key("barkn"), 64);
  /**
   * Alligator char: plates longer than wide, split by cracks, over deep
   * drying checks that run with the grain. Plate strength wanders, so some
   * wood stays almost smooth (no tiling, lesson 10).
   */
  const barkOf = (S: number, seed: number): Bark => {
    const o = (seed * 13.7) % 50;
    return (s, h) => {
      const ws = s + 0.7 * S * smallN(s / (2.6 * S) + o, h / (3.4 * S));
      const wh = h + 1.1 * S * smallN(h / (3 * S) + 17, s / (1.7 * S) + o);
      const e = cellular(ws / S, wh / (S * 2.3) + o, seed);
      const plate = smooth(-0.45, 0.35, smallN(s / 0.23 + o, h / 0.42 + 31));
      const e2 = cellular(ws / (S * 0.42) + 9, wh / (S * 0.6), seed + 5);
      const check =
        smooth(0.86, 0.99, 1 - Math.abs(smallN(ws / (2.1 * S) + o + 3, h / (15 * S)))) *
        smooth(-0.3, 0.3, smallN(s / (5 * S), h / (9 * S) + o));
      const crack = (1 - smooth(0.02, 0.2, e)) * (0.12 + 0.75 * plate);
      return {
        b:
          S *
          (0.42 * smooth(0, 0.55, e) * (0.3 + 0.7 * plate) +
            0.07 * smooth(0, 0.4, e2) +
            0.17 * smallN(s / (0.6 * S), h / (6 * S)) -
            0.5 * check),
        cav: Math.min(1, Math.max(crack, check)),
      };
    };
  };

  /**
   * The surface of a round form: short strips across it (one per pair of
   * rings), each a gradient whose stops come from the true cylinder normal at
   * that angle, tilted by the flare and by the char relief.
   */
  const skin = (rings: Ring[], o: SkinOptions): { defs: string; strips: string } => {
    let defs = "";
    let strips = "";
    const ov = (1.5 * W) / 3840;
    for (let j = 0; j + 1 < rings.length; j++) {
      const a = rings[j];
      const b = rings[j + 1];
      const dx = b.c.x - a.c.x;
      const dy = b.c.y - a.c.y;
      const l = Math.hypot(dx, dy) || 1;
      const px = -dy / l;
      const py = dx / l;
      const q: V3 = [(a.q[0] + b.q[0]) / 2, (a.q[1] + b.q[1]) / 2, (a.q[2] + b.q[2]) / 2];
      const r = (a.r + b.r) / 2;
      const h = (a.h + b.h) / 2;
      const wl = (a.wl + b.wl) / 2;
      const wr = (a.wr + b.wr) / 2;
      const cx = (a.c.x + b.c.x) / 2;
      const cyS = (a.c.y + b.c.y) / 2;
      const sp = spotAt(q, o.zc, cyS);
      const charK = o.tone(h);
      const us: number[] = [];
      const cols: Lab[] = [];
      for (let k = 0; k <= o.K; k++) {
        const u = -1 + (2 * k) / o.K;
        const th = Math.asin(clamp(u, -0.999, 0.999));
        const co = Math.cos(th);
        let gs = 0;
        let gh = -(a.flare?.(th) ?? 0);
        let cav = 0;
        const s = r * th;
        if (o.bark) {
          const m = o.bark(s, h);
          gs = (o.bark(s + o.eps, h).b - m.b) / o.eps;
          gh += (o.bark(s, h + o.eps).b - m.b) / o.eps;
          cav = m.cav;
        }
        const nrm = norm3([
          u * a.side[0] + co * a.face[0] - gs * (co * a.side[0] - u * a.face[0]) - gh * a.up[0],
          u * a.side[1] + co * a.face[1] - gs * (co * a.side[1] - u * a.face[1]) - gh * a.up[1],
          u * a.side[2] + co * a.face[2] - gs * (co * a.side[2] - u * a.face[2]) - gh * a.up[2],
        ]);
        us.push(k / o.K);
        cols.push(charCol(sp, nrm, cav, charK, o.rim ?? 0, o.ember?.(s, h, cav) ?? 0));
      }
      const id = `${o.id}${j}`;
      const X0 = cx - px * wl;
      const Y0 = cyS - py * wl;
      defs += `<linearGradient id="${id}" x1="${n(X0)}" y1="${n(Y0)}" x2="${n(cx + px * wr)}" y2="${n(cyS + py * wr)}" gradientUnits="userSpaceOnUse">${rampStops(us, cols, o.tol ?? 0.012)}</linearGradient>`;
      // A quad a little wider than the form (the clip trims it), overlapping
      // the next strip by ~1.5 px, so no seam shows.
      const ex = (dx / l) * ov;
      const ey = (dy / l) * ov;
      const g = 1.35;
      const quad = [
        [a.c.x - px * a.wl * g, a.c.y - py * a.wl * g],
        [a.c.x + px * a.wr * g, a.c.y + py * a.wr * g],
        [b.c.x + ex + px * b.wr * g, b.c.y + ey + py * b.wr * g],
        [b.c.x + ex - px * b.wl * g, b.c.y + ey - py * b.wl * g],
      ];
      strips += `<path d="M${quad.map(c => `${n(c[0])},${n(c[1])}`).join("L")}Z" fill="url(#${id})"/>`;
    }
    return { defs, strips };
  };

  /** A round, tapered, crooked piece of wood along world points. */
  const limb = (pts: V3[], rad: number[], barkS = 0): BrickOutput => {
    const sp = pts.map(P);
    const zs = pts.map(depth);
    if (Math.min(...zs) < 0.6) return { defs: "", elements: "" };
    const w = rad.map((r, i) => Math.max(0.6, (f * r) / zs[i]));
    const m = pts.length - 1;
    const dirs = sp.map((_, i) => {
      const a = sp[Math.max(0, i - 1)];
      const b = sp[Math.min(m, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
    });
    const left = sp.map((q, i) => ({ x: q.x + dirs[i].y * w[i], y: q.y - dirs[i].x * w[i] }));
    const right = sp.map((q, i) => ({ x: q.x - dirs[i].y * w[i], y: q.y + dirs[i].x * w[i] }));
    // A snapped, slanting end rather than a round cap.
    const e = sp[m];
    const t1 = {
      x: e.x + dirs[m].x * w[m] * 1.9 + dirs[m].y * w[m] * 0.5,
      y: e.y + dirs[m].y * w[m] * 1.9 - dirs[m].x * w[m] * 0.5,
    };
    const d = `${smoothPath(left)}L${n(t1.x)},${n(t1.y)}L${n(right[m].x)},${n(right[m].y)}${smoothPath([...right].reverse()).replace(/^M[^C]*/, "")}Q${n(sp[0].x - dirs[0].x * w[0] * 0.9)},${n(sp[0].y - dirs[0].y * w[0] * 0.9)} ${n(left[0].x)},${n(left[0].y)}Z`;
    const mid = pts[m >> 1];
    const zc = zs[m >> 1];
    const flat = hexOf(charCol(spotAt(mid, zc, sp[m >> 1].y), [-mid[0] / zc, 0.2, -1], 0, 1, 0, 0));
    const el = `<path d="${d}" fill="${flat}"/>`;
    if (w[0] < 6 || hz(zc) > 0.62) return { defs: "", elements: el };
    const id = `cbm${uid++}`;
    const rings: Ring[] = [];
    const R = barkS ? Math.max(m, Math.ceil(Math.hypot(e.x - sp[0].x, e.y - sp[0].y) / 6)) : m;
    let run = 0;
    for (let i = 0; i <= R; i++) {
      const g = (i / R) * m;
      const i0 = Math.min(m - 1, Math.floor(g));
      const t = g - i0;
      const A = pts[i0];
      const B = pts[i0 + 1];
      const q: V3 = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t];
      const up = norm3([B[0] - A[0], B[1] - A[1], B[2] - A[2]]);
      const v = norm3([q[0], q[1] - cam.eye, q[2]]);
      let side = norm3(cross(up, v));
      const c0 = P(q);
      const c1 = P([q[0] + side[0] * 0.01, q[1] + side[1] * 0.01, q[2] + side[2] * 0.01]);
      // Screen right of the direction of travel, as skin() lays its gradient.
      const dr = dirs[i0];
      if ((c1.x - c0.x) * -dr.y + (c1.y - c0.y) * dr.x < 0) side = [-side[0], -side[1], -side[2]];
      const va = dot(v, up);
      const face = norm3([va * up[0] - v[0], va * up[1] - v[1], va * up[2] - v[2]]);
      const ww = w[i0] + (w[i0 + 1] - w[i0]) * t;
      if (i > 0)
        run += Math.hypot(
          q[0] - rings[i - 1].q[0],
          q[1] - rings[i - 1].q[1],
          q[2] - rings[i - 1].q[2]
        );
      rings.push({ c: c0, wl: ww, wr: ww, q, r: rad[i0], h: run, side, face, up });
    }
    const r0 = rings[0];
    r0.c = { x: r0.c.x - dirs[0].x * w[0], y: r0.c.y - dirs[0].y * w[0] };
    // The last ring reaches over the snapped end.
    const lr = rings[R];
    rings.push({
      ...lr,
      c: { x: lr.c.x + dirs[m].x * w[m] * 2.2, y: lr.c.y + dirs[m].y * w[m] * 2.2 },
    });
    const sk = skin(rings, {
      id: `${id}s`,
      zc,
      K: barkS ? clamp(Math.round(w[0] / 2), 8, 24) : 8,
      bark: barkS ? barkOf(barkS, uid) : null,
      eps: barkS * 0.2,
      tone: () => 1,
      tol: barkS ? 0.016 : 0.012,
    });
    return {
      defs: `${sk.defs}<clipPath id="${id}"><path d="${d}"/></clipPath>`,
      elements: `${el}<g clip-path="url(#${id})">${barkS ? `<g filter="url(#cb-bark)">${sk.strips}</g>` : sk.strips}</g>`,
    };
  };

  /**
   * A dead limb: it leaves the trunk with a collar, bends, forks once or twice
   * and ends snapped. Built in world space in the plane facing the eye, with a
   * little depth, so it foreshortens and takes light like everything else.
   */
  const branch = (
    rng: () => number,
    from: V3,
    sd: number,
    el: number,
    len: number,
    r0: number,
    level: number,
    v: V3
  ): BrickOutput[] => {
    const m = 7;
    const side: V3 = [v[2], 0, -v[0]];
    const pts: V3[] = [from];
    const rad: number[] = [r0 * (level === 0 ? 1.45 : 1.1)];
    let ang = el;
    const curl = (rng() - 0.35) * 0.16;
    const dz = (rng() - 0.5) * 0.7;
    const out: BrickOutput[] = [];
    const kids: Array<() => BrickOutput[]> = [];
    let q = from;
    for (let i = 1; i <= m; i++) {
      ang += curl + (rng() - 0.5) * 0.34;
      const st = len / m;
      const ca = Math.cos(ang) * sd;
      q = [
        q[0] + st * (ca * side[0] + dz * 0.5 * v[0]),
        q[1] + st * Math.sin(ang),
        q[2] + st * (ca * side[2] + dz * 0.5 * v[2]),
      ];
      const r = r0 * (1 - 0.8 * (i / m) ** 0.85);
      pts.push(q);
      rad.push(r);
      if (level < 2 && i >= 2 && i <= 5 && rng() < (level === 0 ? 0.5 : 0.3)) {
        const at = q;
        const a2 = ang + (rng() < 0.6 ? 1 : -1) * (0.45 + 0.5 * rng());
        const l2 = len * (1 - i / m) * (0.6 + 0.6 * rng());
        kids.push(() => branch(rng, at, sd, a2, l2, r * 0.72, level + 1, v));
      }
    }
    for (const k of kids) out.push(...k());
    out.push(limb(pts, rad));
    return out;
  };

  /** One snag: opaque body shaded across its width, faded upward by altitude. */
  const snagItem = (s: Snag, opts: { hollow?: boolean } = {}): Item | null => {
    const rng = rngFrom(`${p.seedId}-${p.harmonyMode}-cinder-${s.key}-shape`);
    const gy = height(s.x, s.z);
    const base: V3 = [s.x, gy, s.z];
    const zc = depth(base);
    const pxM = f / zc; // px per metre here
    const wPx = s.r * pxM;
    const hPx = s.h * pxM;
    const v = norm3([s.x, 0, s.z]);
    const side: V3 = [v[2], 0, -v[0]];
    const face: V3 = [-v[0], 0, -v[2]];
    const swell = rng() * 6.28;
    const crook = fbm1D(rng, 2);
    const cr0 = crook(3);
    const rough = fbm1D(rng, 2);
    // Root flare: a few buttresses at random angles (0 faces the eye).
    const nToes = 4 + Math.floor(rng() * 3);
    const toes = Array.from({ length: nToes }, (_, i) => ({
      th: -Math.PI + ((i + 0.2 + 0.6 * rng()) / nToes) * Math.PI * 2,
      a: (0.25 + 0.55 * rng()) * (opts.hollow ? 0.6 : 1),
    }));
    const lobes = (th: number) => {
      let k = 0.16;
      for (const t of toes) {
        const d = ((th - t.th + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
        k += t.a * Math.exp(-((d / 0.36) ** 2));
      }
      return k;
    };
    const hf = s.r * 1.25;
    const rT = (h: number) => {
      const t = clamp(h / s.h, 0, 1);
      return s.r * (1 - s.taper * t ** 0.9) * (1 + 0.05 * Math.sin(swell + t * 9));
    };
    const rAt = (th: number, h: number) => rT(h) * (1 + lobes(th) * Math.exp(-Math.max(0, h) / hf));
    /** Silhouette half-width: the widest root on that side, not the one at 90°. */
    const halfW = (sd: number, h: number) => {
      if (h > hf * 4) return rAt((sd * Math.PI) / 2, h);
      let m = 0;
      for (let k = 0; k <= 8; k++) {
        const th = Math.PI * (0.18 + (0.32 * k) / 8);
        m = Math.max(m, rAt(sd * th, h) * Math.sin(th));
      }
      return m;
    };
    const axis = (h: number): V3 => {
      const t = Math.max(0, h / s.h);
      const k = t ** 1.3;
      const w = 0.9 * s.r * (crook(3 + Math.max(0, h) * 0.45) - cr0);
      return [base[0] + s.lx * k + w * side[0], base[1] + h, base[2] + s.lz * k + w * side[2]];
    };
    {
      const t = P(axis(s.h));
      const b = P(base);
      const reach = wPx * 2.5 + 40;
      if (!onScreen(Math.min(t.x, b.x) - reach, Math.max(t.x, b.x) + reach)) return null;
      if (t.y > H + 10) return null;
    }
    // Char plates are resolved only on near trunks that some light reaches.
    const fine = wPx > 20 && zc < 12.5;
    const S = Math.max(0.05, 14 / pxM);
    // Outline: the bark's own unevenness steps the silhouette in and out.
    const nO = clamp(Math.ceil(hPx / (fine ? 15 : 34)), 5, 110);
    const left: Pt[] = [];
    const right: Pt[] = [];
    for (let i = 0; i <= nO; i++) {
      const h = (s.h * i) / nO;
      const q = axis(h);
      const sp = P(q);
      const k = f / depth(q);
      const am = fine ? 0.11 : 0.09;
      const j1 = i ? 1 + am * rough(h / (S * 3)) : 1;
      const j2 = i ? 1 + am * rough(h / (S * 3) + 31) : 1;
      left.push({ x: sp.x - k * halfW(-1, h) * j1, y: sp.y });
      right.push({ x: sp.x + k * halfW(1, h) * j2, y: sp.y });
    }
    // The break: wood tears along the grain, so one side stands up as a long
    // splinter and the rest is short, uneven shards — never an even crown.
    const topL = left[nO];
    const topR = right[nO];
    const wTop = Math.max(2, topR.x - topL.x);
    const T = wTop > 40 ? 15 : wTop > 12 ? 9 : 4;
    const u0 = rng() < 0.5 ? 0.08 + 0.25 * rng() : 0.67 + 0.25 * rng();
    const tall = opts.hollow ? 0.55 : 0.7 + 1.7 * rng();
    const chain: Pt[] = [];
    let shardMax = 0;
    for (let i = 0; i <= T; i++) {
      const u = clamp((i + (i > 0 && i < T ? (rng() - 0.5) * 0.7 : 0)) / T, 0, 1);
      const env = Math.max(0, 1 - Math.abs(u - u0) / 0.75) ** 2.2;
      const e = wTop * (tall * env * (0.72 + 0.28 * rng()) + (i % 2 ? 0.26 : 0.04) * rng());
      shardMax = Math.max(shardMax, e);
      chain.push({ x: topL.x + wTop * u, y: topL.y + (topR.y - topL.y) * u - e });
    }
    const top = roundedLine([topL, ...chain, topR], Math.max(0.6, wTop * 0.025));
    // The foot: its true outline on the ground, root by root.
    const foot: Pt[] = [];
    const F = wPx > 12 ? 22 : 6;
    let zFront = zc;
    let drop = 0;
    for (let i = 0; i <= F; i++) {
      const th = Math.PI / 2 - (Math.PI * i) / F;
      const R = rAt(th, 0);
      const q: V3 = [
        base[0] + R * (Math.sin(th) * side[0] + Math.cos(th) * face[0]),
        0,
        base[2] + R * (Math.sin(th) * side[2] + Math.cos(th) * face[2]),
      ];
      q[1] = i === 0 || i === F ? gy : height(q[0], q[2]) - 0.02;
      const sp = i === 0 ? right[0] : i === F ? left[0] : P(q);
      foot.push(sp);
      zFront = Math.min(zFront, depth(q));
      drop = Math.max(drop, sp.y - left[0].y);
    }
    const tail = (d: string) => d.replace(/^M[^C]*/, "");
    const d = `${smoothPath(left)}${top}${tail(smoothPath([...right].reverse()))}${tail(smoothPath(foot))}Z`;

    // Limbs, painted first: they come out from behind the silhouette.
    const limbs: BrickOutput[] = [];
    let sdLast = rng() < 0.5 ? -1 : 1;
    for (let k = 0; k < s.stubs; k++) {
      const t = clamp(0.36 + (0.56 * (k + 0.2 + 0.6 * rng())) / s.stubs, 0, 0.94);
      const h = t * s.h;
      const q = axis(h);
      const sd = rng() < 0.7 ? -sdLast : sdLast;
      sdLast = sd;
      const r = rT(h);
      const leader = s.h > 3.2 && k === s.stubs - 1 && rng() < 0.4;
      const el = leader ? 1.05 + 0.25 * rng() : -0.1 + 0.95 * rng() + 0.3 * t;
      const len = leader ? s.h * (0.2 + 0.14 * rng()) : r * (3 + 9 * rng() ** 1.5);
      const from: V3 = [q[0] + sd * r * 0.55 * side[0], q[1], q[2] + sd * r * 0.55 * side[2]];
      limbs.push(...branch(rng, from, sd, el, len, r * (leader ? 0.55 : 0.2 + 0.16 * rng()), 0, v));
    }

    const id = `cbt${uid++}`;
    const b0 = P(base);
    const bT = P(axis(s.h));
    // Unlit body by altitude: hazed toward the air it stands in, top to foot.
    let defs = `<linearGradient id="${id}v" x1="${n(b0.x)}" y1="${n(b0.y)}" x2="${n(bT.x)}" y2="${n(bT.y)}" gradientUnits="userSpaceOnUse">${[
      0, 0.25, 0.5, 0.75, 1,
    ]
      .map(t => `<stop offset="${t}" stop-color="${fog(barkAmb, gy + t * s.h, zc)}"/>`)
      .join("")}</linearGradient>`;
    let els = `<path d="${d}" fill="url(#${id}v)"/>`;
    if (wPx >= 1.3 && hPx > 4) {
      const char = fbm1D(rng, 3);
      const cOff = rng() * 50;
      const lit = lightAt([s.x, gy + 0.3, s.z], null).reduce((a, b) => a + b, 0) > 0.04;
      const step = fine ? (opts.hollow ? 4 : zc < 7 ? 5 : 6.5) : (lit ? 18 : 44) * (W / 3840);
      const hLo = -(drop + 3) / pxM;
      const hHi = s.h + (shardMax + 3) / pxM;
      const M = clamp(Math.ceil(((hHi - hLo) * pxM) / step), 1, 520);
      const rings: Ring[] = [];
      for (let j = 0; j <= M; j++) {
        const h = hLo + ((hHi - hLo) * j) / M;
        const q = axis(h);
        const k = f / depth(q);
        const fall = Math.exp(-Math.max(0, h) / hf);
        rings.push({
          c: P(q),
          wl: k * halfW(-1, h),
          wr: k * halfW(1, h),
          q: h < 0 ? base : q,
          r: rT(h),
          h,
          side,
          face,
          up: [0, 1, 0],
          flare: fall > 0.02 ? th => Math.min(1.3, 0.75 * lobes(th) * fall) : undefined,
        });
      }
      const eSeed = 40 * rng();
      // The hollow stump: an arch the fire ate into the foot, hot at its
      // floor, its rim broken by the char; heat still sits in cracks near it.
      const mouth = (x: number, h: number, cav: number) => {
        const y = Math.max(0, h) / 0.27;
        const xx = (x - 0.03) / (0.13 * (1 - 0.3 * y));
        const grit = smallN(x * 21 + 3, h * 15);
        const m = 1 - xx * xx - y * y + 0.28 * grit;
        // A bed of coals: dark lumps, the heat in the gaps between them, and
        // only toward the floor; the throat above is dull and full of char.
        const gap =
          1 -
          smooth(
            0.02,
            0.5,
            cellular((x + 0.05 * grit) / 0.085 + 3, (h + 0.03 * smallN(x * 13, h * 11)) / 0.065, 77)
          );
        const inside =
          smooth(-0.15, 0.75, m) * clamp((0.34 + 0.36 * gap) * (1.05 - 0.95 * y), 0.05, 0.72);
        const near = Math.exp(-Math.max(0, -m) / 0.9);
        return Math.max(inside, 0.42 * cav * near);
      };
      const warm = clamp(
        lightAt([s.x, gy + 0.4, s.z], null).reduce((a, b) => a + b, 0) * 1.5,
        0,
        0.32
      );
      const cracks = (x: number, h: number, cav: number) =>
        cav < 0.55
          ? 0
          : warm *
            smooth(0.55, 1, cav) *
            smooth(0.2, 0.6, smallN(x * 2.6 + eSeed, h * 1.9 + 7)) *
            Math.exp(-Math.max(0, h) / 0.9);
      const sk = skin(rings, {
        id: `${id}s`,
        zc,
        K: fine ? clamp(Math.round(wPx / 2.5), 10, 40) : 8,
        bark: fine ? barkOf(S, 3 + (uid % 97)) : null,
        eps: S * 0.16,
        tone: h => clamp(1 + 0.8 * char(h * 0.32 + cOff), 0.6, 1.3),
        rim: s.rim,
        tol: fine ? 0.016 : 0.012,
        ember: fine ? (opts.hollow ? mouth : warm > 0.04 ? cracks : undefined) : undefined,
      });
      defs += `${sk.defs}<clipPath id="${id}c"><path d="${d}"/></clipPath>`;
      els += `<g clip-path="url(#${id}c)">${fine ? `<g filter="url(#cb-bark)">${sk.strips}</g>` : sk.strips}</g>`;
    }
    const lm = mergeBricks(limbs);
    return {
      z: Math.min(zc, zFront + 0.25 * s.r),
      draw: () => ({ defs: `${lm.defs ?? ""}${defs}`, elements: `${lm.elements}${els}` }),
    };
  };
  for (const s of snags) mounds.push({ x: s.x, z: s.z, r: s.r * 2.6, h: 0.05 + s.r * 0.22 });
  for (const s of snags) {
    const it = snagItem(s);
    if (it) items.push(it);
  }

  // ── Smoke: formless volumes in world space, lit from below by distance ────
  /** A smoke volume at world centre q, radius R (m), vertical squash k. */
  const smoke = (q: V3, R: number, k: number, rot: number, op: number, dark = false) => {
    const sp = P(q);
    const zc = depth(q);
    const rx = (f * R) / zc;
    if (!onScreen(sp.x - rx, sp.x + rx) || sp.y - rx > H) return;
    // Underside lit: light measured at the volume's lower part.
    const under: V3 = [q[0], q[1] - R * k * 0.5, q[2]];
    const body = dark ? soot : lightUp(smokeAsh, lightAt(under, null), smokeLit, 1.4);
    // A volume is part of the medium: only the smoke in front of it veils it.
    const col = mix(body, air(q[1]), hz(zc) * 0.5);
    items.push({ z: zc, draw: () => volume(sp.x, sp.y, rx, rx * k, rot, col, op) });
  };
  {
    const rng = key("plumes");
    // Each ember's plume rises and drifts left (the wind), cooling as it climbs.
    const plume = (src: V3, count: number, scale: number) => {
      for (let i = 1; i <= count; i++) {
        const t = i / count;
        const q: V3 = [
          src[0] - 3.2 * scale * t ** 1.3 + (rng() - 0.5) * 0.5,
          src[1] + 0.9 + 6 * scale * t,
          src[2] + 0.6 * t + (rng() - 0.5) * 0.4,
        ];
        const R = (0.8 + 2.4 * t) * scale * (0.85 + 0.3 * rng());
        // Keep the volume's bottom above its own ground (no terrain-cut edge).
        const k = Math.min(0.65, (0.9 * (q[1] - height(q[0], q[2]))) / R);
        smoke(q, R, k, -6 - 12 * rng(), (0.4 * (1 - t) ** 1.1 + 0.08) * (0.6 + 0.4 * scale));
      }
    };
    plume(logAt(0.5), 6, 1);
    // The warm belly: smoke hanging low over the log, lit from below. It sits
    // at the log's distance, so the snags in front stand dark against it.
    const lq = logAt(0.5);
    smoke([lq[0] - 0.3, lq[1] + 1.25, lq[2] + 0.25], 2.3, 0.55, -6, 0.5);
    smoke([lq[0] - 1.1, lq[1] + 2.4, lq[2] + 0.6], 2.6, 0.5, -10, 0.3);
    smoke([bedC.x + 0.2, height(bedC.x, bedC.z) + 1.1, bedC.z + 0.3], 2.6, 0.42, -4, 0.32);
    plume([stumpP[0], stumpP[1] + 0.6, stumpP[2]], 3, 0.55);
    plume([bedC.x, height(bedC.x, bedC.z) + 0.4, bedC.z], 4, 0.8);
  }
  {
    // The high pall: big ash and soot masses, darker ones give depth.
    const rng = key("pall");
    for (let i = 0; i < 16; i++) {
      const z = 8 + 32 * rng();
      const x = (2 * rng() - 1) * 1.3 * z;
      const y = 3 + 12 * rng();
      const dark = rng() < 0.35;
      smoke(
        [x, y, z],
        3 + 6 * rng(),
        0.4 + 0.2 * rng(),
        -4 - 10 * rng(),
        dark ? 0.22 + 0.15 * rng() : 0.14 + 0.16 * rng(),
        dark
      );
    }
    // Fine structure: torn, stretched wisps riding the log's plume, each far
    // too faint to read alone (no outline, lesson 9).
    const wr = key("wisps");
    const wn = fbm1D(key("wispbend"), 2);
    const src = logAt(0.5);
    for (let i = 0; i < 42; i++) {
      const t = wr() ** 1.3;
      const strand = Math.floor(wr() * 4);
      const x = src[0] - 0.2 - 3.4 * t ** 1.3 + (0.35 + 1.5 * t) * wn(t * 3.2 + strand * 9.7);
      const y = src[1] + 0.6 + 6.4 * t + 0.4 * (wr() - 0.5);
      const dark = wr() < 0.4;
      smoke(
        [x, y, src[2] + 0.3 + 1.2 * wr()],
        (0.28 + 1.1 * t) * (0.7 + 0.6 * wr()),
        0.3 + 0.2 * wr(),
        -58 + 40 * t + 26 * (wr() - 0.5),
        (dark ? 0.13 : 0.1) * (1 - 0.5 * t) * (0.6 + 0.6 * wr()),
        dark
      );
    }
    // Low ground smoke drifting between the trunks.
    const lrng = key("lowsmoke");
    for (let i = 0; i < 10; i++) {
      const z = 5 + 28 * lrng();
      const x = (2 * lrng() - 1) * 1.2 * z;
      const R = 1.6 + 2.6 * lrng();
      const y = height(x, z) + 0.5 + 0.4 * lrng();
      const k = Math.min(0.35, (0.85 * (y - height(x, z))) / R);
      smoke([x, y, z], R, k, -3 + 6 * lrng(), 0.16 + 0.16 * lrng());
    }
  }

  // Emitters are painted after the terrain: their light scatters in the air
  // in front of the ground, so a nearer ground slice must never cut a halo
  // into a hard half-ellipse (lesson 5). Nothing stands in front of them.
  const emissive: BrickOutput[] = [];
  /** True if a snag nearer than q stands in front of it (seen from the eye). */
  const hidden = (q: V3, size: number) =>
    snags.some(
      s => s.z < q[2] - 0.3 && Math.abs(s.x / s.z - q[0] / q[2]) < s.r / s.z + size / q[2]
    );

  // ── Ember 1: the smouldering log ──────────────────────────────────────────
  {
    const rng = key("log");
    const M = 24;
    const topE: Pt[] = [];
    const botE: Pt[] = [];
    const mids: V3[] = [];
    // A round trunk section (3D1-10: it read as a flat bar): the radius
    // swells and thins along the length, two knots and burnt-out hollows
    // break the top line, and a snapped branch stub rises from it.
    const bumpN = fbm1D(rng, 3);
    const bOff = rng() * 40;
    const knots = [
      [0.2 + 0.06 * rng(), 0.45],
      [0.62 + 0.08 * rng(), 0.35],
    ];
    const rAt = (t: number) =>
      logR * (1.12 - 0.3 * t) * (1 + 0.07 * Math.sin(t * 9 + 1) + 0.05 * bumpN(t * 2.2 + bOff));
    const topBump = (t: number) =>
      0.22 * bumpN(t * 5 + bOff + 9) +
      knots.reduce((a, [kt, ka]) => a + ka * Math.exp(-(((t - kt) / 0.045) ** 2)), 0);
    for (let i = 0; i <= M; i++) {
      const t = i / M;
      const q = logAt(t);
      const r = rAt(t);
      const c: V3 = [q[0], q[1] - logR + r + 0.04 * Math.sin(Math.PI * t), q[2]];
      mids.push(c);
      topE.push(P([c[0], c[1] + r * (1 + topBump(t)), c[2]]));
      botE.push(P([c[0], c[1] - r * 0.95, c[2]]));
    }
    const hAt = (i: number) => botE[i].y - topE[i].y;
    const h0 = hAt(0);
    const hM = hAt(M);
    // Ends: a blunt sawn left end, a ragged snapped right end.
    const lEnd = [
      botE[0],
      { x: botE[0].x - h0 * 0.1, y: botE[0].y - h0 * 0.35 },
      { x: topE[0].x - h0 * 0.08, y: topE[0].y + h0 * 0.2 },
      topE[0],
    ];
    const rEnd = [
      topE[M],
      { x: topE[M].x + hM * 0.3, y: topE[M].y + hM * 0.12 },
      { x: topE[M].x + hM * 0.12, y: topE[M].y + hM * 0.42 },
      { x: topE[M].x + hM * 0.4, y: topE[M].y + hM * 0.62 },
      { x: botE[M].x + hM * 0.15, y: botE[M].y - hM * 0.1 },
      botE[M],
    ];
    const d = `${smoothPath(topE)}${roundedLine(rEnd, hM * 0.1)}${smoothPath([...botE].reverse()).replace(/^M[^C]*/, "")}${roundedLine(lEnd, h0 * 0.1)}Z`;
    // Around the circumference, top to bottom: normals from up, through facing
    // the viewer, to down — shaded per section so the bands follow the log's
    // uneven top. Three lights, each from the normal: the coals beneath (the
    // lower front), the lit smoke belly above (a dim warm crown) and the smoke
    // behind (a wrapped rim along the top silhouette). The underside itself
    // smoulders: emission strongest at the bottom.
    const q = mids[M >> 1];
    const zq = depth(q);
    const view = norm3([q[0], q[1] - cam.eye, q[2]]);
    const sections: string[] = [];
    let defs = "";
    const ov = (1.5 * W) / 3840;
    const V = 26;
    const us = Array.from({ length: V + 1 }, (_, k) => k / V);
    const span = Math.abs(topE[M].x - topE[0].x);
    const Ms = clamp(Math.ceil(span / 4), 24, 150);
    const len = Math.hypot(logB[0] - logA[0], logB[2] - logA[2]);
    const relief = barkOf(Math.max(0.055, (13 * depth(q)) / f), 41);
    const heatN = fbm1D(key("logheat"), 3);
    const along3 = norm3([logB[0] - logA[0], 0, logB[2] - logA[2]]);
    const pick = (e: Pt[], g: number) => {
      const i = Math.min(M - 1, Math.floor(g));
      return {
        x: e[i].x + (e[i + 1].x - e[i].x) * (g - i),
        y: e[i].y + (e[i + 1].y - e[i].y) * (g - i),
      };
    };
    for (let i = 0; i < Ms; i++) {
      const t = (i + 0.5) / Ms;
      const qc = logAt(t);
      const under: V3 = [qc[0], qc[1] - logR * 1.4, qc[2] - logR * 1.2];
      const bv = norm3([belly[0] - qc[0], belly[1] - qc[1], belly[2] - qc[2]]);
      const airQ = lab(air(qc[1]));
      const rimQ = lerpLab(airQ, LB.smokeAsh, 0.3);
      // The heat is in the middle; the ends are already cold.
      const heat = smooth(0.02, 0.4, t) * smooth(1, 0.66, t) * (0.8 + 0.45 * heatN(t * 7));
      const lx = t * len;
      const cols = us.map((w): Lab => {
        const v = 2 * w - 1;
        const s = logR * Math.asin(clamp(v, -0.999, 0.999));
        const e = 0.012;
        const m = relief(s, lx);
        const gs = (relief(s + e, lx).b - m.b) / e;
        const gl = (relief(s, lx + e).b - m.b) / e;
        const co = Math.sqrt(Math.max(0, 1 - v * v));
        const nrm = norm3([-gl * along3[0], -v + gs * co, -co - gs * v - gl * along3[2]]);
        const toL = norm3([under[0] - qc[0], under[1] - qc[1] + v * logR, under[2] - qc[2]]);
        const open = 1 - 0.75 * m.cav;
        let body = lerpLab(LB.amb, LB.soot, m.cav);
        body = lerpLab(body, LB.dust, 0.6 * smooth(0.5, 1, nrm[1]) * open);
        body = lerpLab(body, LB.lit[0], (0.25 + heat) * Math.max(0, dot(nrm, toL)) * open);
        body = lerpLab(body, LB.belly, 0.6 * wrap(dot(nrm, bv), 0.3) * open);
        body = lerpLab(body, rimQ, 0.55 * wrap(dot(nrm, view), 0.3) * open);
        // Charcoal glows from inside: the plates stay dark, the cracks between
        // them carry the heat, and only the underside is burning through.
        const low = smooth(-0.35, 0.95, v + 0.35 * heatN(lx * 3 + 20));
        const glowK = heat * Math.max(1.5 * low * m.cav, 0.62 * smooth(0.45, 1, v) * low);
        const em = clamp(glowK, 0, 1);
        if (em > 0.01) {
          const hotC =
            em < 0.5 ? lerpLab(LB.deep, LB.log, em * 2) : lerpLab(LB.log, LB.hot, (em - 0.5) * 2);
          body = lerpLab(body, hotC, em * 1.5);
        }
        return lerpLab(body, airQ, hz(zq) * (0.75 - 0.4 * em));
      });
      const t0 = pick(topE, t * M);
      const b0 = pick(botE, t * M);
      defs += `<linearGradient id="cbl${i}" x1="${n(t0.x)}" y1="${n(t0.y)}" x2="${n(b0.x)}" y2="${n(b0.y)}" gradientUnits="userSpaceOnUse">${rampStops(us, cols, 0.012)}</linearGradient>`;
      // A quad over the section, reaching well past the outline (the clip
      // trims it) and overlapping its neighbour so no seam shows.
      const a0 = pick(topE, (i / Ms) * M);
      const a1 = pick(topE, ((i + 1) / Ms) * M);
      const xa = i === 0 ? a0.x - h0 : a0.x;
      const xb = i === Ms - 1 ? a1.x + hM : a1.x + ov;
      sections.push(
        `<path d="M${n(xa)},${n(a0.y - h0)}H${n(xb)}V${n(Math.max(b0.y, a1.y) + h0)}H${n(xa)}Z" fill="url(#cbl${i})"/>`
      );
    }
    // A snapped limb rising from the top, leaning back toward the left, and a
    // short broken one farther along.
    const br = key("logbranch");
    const lv = norm3([q[0], 0, q[2]]);
    const j1 = logAt(0.36);
    const j2 = logAt(0.78);
    const snapped = mergeBricks([
      ...branch(br, [j1[0], j1[1] + logR * 0.6, j1[2]], -1, 1.0, 0.62, 0.05, 0, lv),
      ...branch(br, [j2[0], j2[1] + logR * 0.4, j2[2]], 1, 0.7, 0.34, 0.04, 1, lv),
    ]);
    defs += `<clipPath id="cblc"><path d="${d}"/></clipPath>`;
    const cold = fog(barkAmb, q[1], zq);
    items.push({
      z: zq,
      draw: () => ({
        defs: `${defs}${snapped.defs}`,
        elements: `${snapped.elements}<path d="${d}" fill="${cold}"/><g clip-path="url(#cblc)"><g filter="url(#cb-bark)">${sections.join("")}</g></g>`,
      }),
    });
    // Coals glowing under the log's front edge: tight halos (lesson 4).
    const spanAll = Math.abs(botE[M].x - botE[0].x);
    for (const [t, len, op] of [
      [0.3, 0.1, 0.6],
      [0.52, 0.16, 0.9],
      [0.7, 0.09, 0.7],
    ] as const) {
      const i = Math.round(t * M);
      const b = botE[i];
      emissive.push(
        glow(
          b.x,
          b.y - hAt(i) * 0.08,
          spanAll * len * 1.3,
          hAt(i) * 0.42,
          0,
          emberHot,
          emberLog,
          op * 0.5
        )
      );
    }
    // Sparks lifting off the log, drifting left with the smoke.
    const sr = key("sparks");
    for (let i = 0; i < 9; i++) {
      const lift = 0.4 + 3.2 * sr() ** 1.4;
      const sq: V3 = [
        q[0] - 0.3 + (sr() - 0.5) * 1.4 - lift * 0.45,
        q[1] + lift,
        q[2] + (sr() - 0.5) * 0.6,
      ];
      if (hidden(sq, 0.05)) continue; // behind a nearer snag
      const sp = P(sq);
      const rad = Math.max(1.1, (f * 0.01) / depth(sq)) * (1 - 0.45 * (lift / 3.6));
      emissive.push(
        glow(sp.x, sp.y, rad * 5, rad * 5, 0, emberHot, emberLog, 0.8 - 0.35 * (lift / 3.6))
      );
    }
  }

  // ── Ember 2: the coal bed, scattered, no single focus ─────────────────────
  {
    const rng = key("bed");
    for (let i = 0; i < 46; i++) {
      const cl = rng() < 0.65 ? -0.8 : 1.1;
      const x = bedC.x + cl + gauss(rng) * (cl < 0 ? 0.9 : 0.55);
      const z = bedC.z + gauss(rng) * (cl < 0 ? 0.7 : 0.45);
      const q: V3 = [x, height(x, z) + 0.02, z];
      const s = 0.03 + 0.09 * rng() ** 2;
      const hot = rng() < 0.2;
      if (hidden(q, s)) continue;
      const sp = P(q);
      const rx = Math.max(1.4, (f * s) / depth(q)) * 2.6;
      // Emitters punch through the smoke more than lit surfaces do.
      const core = mix(hot ? emberHot : emberLog, hazeLow, hz(z) * 0.3);
      const col = mix(emberDeep, hazeLow, hz(z) * 0.4);
      emissive.push(glow(sp.x, sp.y, rx, rx * 0.42, 0, core, col, hot ? 0.95 : 0.65));
    }
  }

  // ── Fallen wood, char flakes and ember specks on the ash ──────────────────
  {
    const rng = key("fallen");
    /** A crooked piece of wood lying on the ground from (x, z) along `dir`. */
    const lay = (x: number, z: number, dir: number, len: number, r: number, barky: boolean) => {
      const m = 6;
      const bend = (rng() - 0.5) * 0.5;
      const pts: V3[] = [];
      const rad: number[] = [];
      for (let i = 0; i <= m; i++) {
        const t = i / m;
        const a = dir + bend * (t - 0.5);
        const px = x + Math.cos(a) * len * (t - 0.5);
        const pz = z + Math.sin(a) * len * (t - 0.5);
        const rr =
          r *
          (barky ? 1 - 0.45 * t : 0.62 + 0.38 * Math.sin(Math.PI * (0.12 + 0.8 * t))) *
          (0.92 + 0.16 * rng());
        // It rests on the drifts, half sunk where the ash has blown over it.
        pts.push([px, height(px, pz) + rr * 0.45, pz]);
        rad.push(rr);
      }
      const zs = pts.map(depth);
      if (Math.min(...zs) < 1.15) return;
      const sp = pts.map(P);
      if (!onScreen(Math.min(...sp.map(q => q.x)), Math.max(...sp.map(q => q.x)))) return;
      if (r > 0.03) lying.push({ a: pts[0], b: pts[m], r });
      const pxM = f / zs[3];
      const lv = norm3([x, 0, z]);
      const body = mergeBricks([
        // One or two broken limbs still on the larger pieces.
        ...(barky
          ? [2, 4]
              .filter(() => rng() < 0.7)
              .flatMap(i =>
                branch(
                  rng,
                  pts[i],
                  rng() < 0.5 ? -1 : 1,
                  0.5 + 0.6 * rng(),
                  r * (2 + 4 * rng()),
                  r * 0.3,
                  1,
                  lv
                )
              )
          : []),
        limb(pts, rad, barky ? Math.max(0.045, 13 / pxM) : 0),
      ]);
      items.push({ z: Math.min(...zs) - r * 0.5, draw: () => body });
    };
    // Larger pieces: placed by hand where a light or the open ash shows them.
    for (const [x, z, dir, len, r] of [
      [-0.75, 5.1, 0.32, 1.9, 0.085],
      [1.55, 4.25, 2.75, 1.5, 0.07],
      [2.9, 6.9, 0.5, 1.7, 0.075],
      [-2.6, 7.6, -0.3, 2.2, 0.1],
      [4.9, 7.4, 2.5, 1.6, 0.08],
      [-0.6, 8.3, 2.3, 1.2, 0.06],
      [-4.6, 11.5, 0.2, 2.4, 0.11],
      [3.4, 10.4, 0.1, 1.8, 0.08],
    ])
      lay(x, z, dir, len, r, true);
    for (let i = 0; i < 80; i++) {
      const near = rng() < 0.45;
      const src = rng() < 0.6 ? logAt(rng()) : stumpP;
      const z = near ? src[2] - 0.3 + gauss(rng) * 0.9 : 2.9 + 8 * rng() ** 1.3;
      const x = near ? src[0] + gauss(rng) * 1.1 : (2 * rng() - 1) * 1.2 * z;
      if (Math.hypot(x - stumpP[0], z - stumpP[2]) < 0.6) continue;
      lay(
        x,
        z,
        (rng() - 0.5) * 1.3 + (rng() < 0.5 ? Math.PI : 0),
        0.16 + 0.6 * rng() ** 2,
        0.004 + 0.007 * rng(),
        false
      );
    }
    // Close to the eye (only the portrait frame looks down that far).
    for (let i = 0; i < 16; i++) {
      const z = 1.35 + 1.5 * rng();
      lay(
        (2 * rng() - 1) * 0.8 * z,
        z,
        (rng() - 0.5) * 1.4,
        0.1 + 0.3 * rng(),
        0.003 + 0.005 * rng(),
        false
      );
    }
    // Char flakes: small, dark, irregular chips, clustered, lit as the ground.
    const cr = key("flakes");
    const clump = Array.from({ length: 22 }, (_, i) => {
      const z = i < 16 ? 2.8 + 6.5 * cr() ** 1.2 : 1.4 + 1.4 * cr();
      return { x: (2 * cr() - 1) * 1.1 * z, z };
    });
    for (let i = 0; i < 560; i++) {
      const cc = clump[Math.floor(cr() * clump.length)];
      const x = cc.x + gauss(cr) * 0.5;
      const z = cc.z + gauss(cr) * 0.45;
      if (z < 1.2) continue;
      const q: V3 = [x, height(x, z), z];
      const sp = P(q);
      if (!onScreen(sp.x, sp.x)) continue;
      const w = ((0.008 + 0.022 * cr() ** 2) * f) / depth(q);
      const k = 0.4 + 0.25 * cr();
      const a0 = cr() * 6.28;
      const poly = Array.from({ length: 6 }, (_, j) => {
        const a = a0 + (j / 6) * Math.PI * 2;
        const r = w * (0.65 + 0.5 * cr());
        return `${n(sp.x + r * Math.cos(a))},${n(sp.y + r * k * Math.sin(a))}`;
      });
      const tilt = norm3([gauss(cr) * 0.5, 1, -0.3 + gauss(cr) * 0.5]);
      const dark = cr() < 0.7;
      const base2 = mix(dark ? soot : floorAsh, ash, dark ? 0 : 0.06);
      const col = fog(lightUp(base2, lightAt(q, tilt), groundLit, dark ? 0.9 : 2), q[1], depth(q));
      items.push({
        z: depth(q) - 0.03,
        draw: () => ({ defs: "", elements: `<path d="M${poly.join("L")}Z" fill="${col}"/>` }),
      });
    }
    // Ember specks: only where something still glows.
    const er = key("specks");
    const gid = (k: number) => `cbe${k}`;
    emissive.push({
      defs: [emberHot, emberLog]
        .map(
          (h, k) =>
            `<radialGradient id="${gid(k)}"><stop offset="0" stop-color="${h}"/><stop offset=".16" stop-color="${mix(h, emberLog, 0.5)}" stop-opacity=".7"/><stop offset=".42" stop-color="${emberDeep}" stop-opacity=".2"/><stop offset="1" stop-color="${emberDeep}" stop-opacity="0"/></radialGradient>`
        )
        .join(""),
      elements: "",
    });
    for (let i = 0; i < 90; i++) {
      const atLog = i < 62;
      const t = 0.12 + 0.76 * er();
      const c0 = atLog ? logAt(t) : stumpP;
      const x = c0[0] + gauss(er) * (atLog ? 0.12 : 0.34);
      const z = c0[2] - (atLog ? 0.2 : 0.42) - Math.abs(gauss(er)) * (atLog ? 0.42 : 0.3);
      const q: V3 = [x, height(x, z) + 0.01, z];
      if (hidden(q, 0.02)) continue;
      const sp = P(q);
      const far = Math.hypot(x - c0[0], z - c0[2]);
      const r = Math.max(1.6, ((0.006 + 0.016 * er() ** 2) * f) / depth(q)) * 2.4;
      emissive.push({
        defs: "",
        elements: `<ellipse cx="${n(sp.x)}" cy="${n(sp.y)}" rx="${n(r)}" ry="${n(r * 0.6)}" fill="url(#${gid(er() < 0.25 ? 0 : 1)})" opacity="${n((0.35 + 0.6 * er()) * Math.exp(-far * 0.9), 2)}"/>`,
      });
    }
  }

  // ── Ember 3: the hollow stump, glowing at its foot ────────────────────────
  {
    const st: Snag = {
      x: stumpP[0],
      z: stumpP[2],
      r: 0.4,
      h: 1.25,
      lx: 0.05,
      lz: 0,
      taper: 0.25,
      stubs: 0,
      key: "stump",
    };
    const body = snagItem(st, { hollow: true });
    if (body) items.push(body);
    const rng = key("stumpglow");
    // On the face turned to the eye, where the hollow opens.
    const sl = Math.hypot(stumpP[0], stumpP[2]);
    const foot = P([
      stumpP[0] - (0.44 * stumpP[0]) / sl,
      stumpP[1] + 0.04,
      stumpP[2] - (0.44 * stumpP[2]) / sl,
    ]);
    const wPx = (f * 0.4) / depth(stumpP);
    // The hollow: the fire has eaten a low arch into the foot. An extended
    // emitter (broad, flat-topped volume) with a small hot core in its mouth,
    // and a thin bloom along the ground where its light spills out.
    emissive.push(volume(foot.x, foot.y - wPx * 0.1, wPx * 0.8, wPx * 0.5, 0, tints[1], 0.2));
    emissive.push(
      glow(
        foot.x,
        foot.y + wPx * 0.08,
        wPx * 1.2,
        wPx * 0.12,
        0,
        emberHot,
        tints[1],
        0.2 + 0.1 * rng()
      )
    );
  }

  // ── Terrain, with every item painted between the slices at its distance ───
  items.sort((a, b) => b.z - a.z);
  let cursor = 0;
  const flush = (zMin: number) => {
    let s = "";
    const parts: BrickOutput[] = [];
    while (cursor < items.length && items[cursor].z >= zMin) parts.push(items[cursor++].draw());
    if (!parts.length) return { defs: "", elements: s };
    const m = mergeBricks(parts);
    s = m.elements;
    return { defs: m.defs ?? "", elements: s };
  };
  const zFar = 70;
  const zNear = (0.85 * f * cam.eye) / ((1 - cam.horizon) * H);
  const before = flush(zFar);
  const itemDefs: string[] = [before.defs];
  const terrain = terrainSlices({
    id: "cbq",
    cam,
    atm: groundAtm,
    height: (x, z) => {
      const [wx, wz] = toWorld(x, z);
      return height(wx, wz);
    },
    // Up: lam is the sky ambient term; the embers are point lights below.
    light: [0, 1, 0],
    zNear,
    zFar,
    candidates: 3000,
    // 4 px wherever the floor is seen near; a taller band under the text
    // pill showed as faint horizontal streaks at 2x.
    maxBand: z => (z < 22 ? 4 : 5),
    samples: Math.max(160, Math.round((420 * W) / 3840)),
    tolerance: 0.013,
    surface: (lam, cxz, cz, h, nc) => {
      const [x, z] = toWorld(cxz, cz);
      const nrm: V3 = [nc[0] * cy + nc[2] * sy, nc[1], -nc[0] * sy + nc[2] * cy];
      const patch = smooth(-0.25, 0.45, patchN(x * 0.45, z * 0.45));
      // Ash lies thicker in some places than in others, down to small flecks
      // of bare char; both scales fade before they alias.
      const fleck =
        seen(0.5, z) * patchN(x * 2.1 + 9, z * 2.1) +
        0.7 * seen(0.22, z) * patchN(z * 4.7, x * 4.7);
      let col = mix(floorChar, floorAsh, clamp(0.35 + 0.5 * patch + 0.28 * fleck, 0, 1));
      col = mix(col, ash, 0.04 * lam);
      // The lit smoke over the log is a low, broad light: drifts catch it on
      // the side turned toward it and fall dark behind.
      const bx = belly[0] - x;
      const by = belly[1] - h;
      const bz = belly[2] - z;
      const bd = Math.hypot(bx, by, bz) || 1;
      const kb = Math.max(0, (nrm[0] * bx + nrm[1] * by + nrm[2] * bz) / bd);
      col = mix(col, smokeLit[0], Math.min(0.5, (1.1 * kb) / (1 + (bd / 3) ** 2)));
      col = lightUp(col, lightAt([x, h, z], nrm), groundLit, 2.2);
      const ao = occlusion(x, z);
      return ao < 0.995 ? mix(soot, col, ao) : col;
    },
    after: (s: SliceProfile) => {
      const it = flush(s.zNext);
      if (it.defs) itemDefs.push(it.defs);
      return it.elements;
    },
  });
  const rest = flush(Number.NEGATIVE_INFINITY);
  layers.push({
    defs: `${terrain.defs}\n${itemDefs.join("\n")}\n${rest.defs}`,
    elements: `${before.elements}${terrain.elements}${rest.elements}`,
  });

  layers.push(mergeBricks(emissive));

  // In-scatter over the log: the warm belly of smoke it lights (faint wash).
  {
    const q = logAt(0.5);
    const sp = P([q[0] - 0.4, q[1] + 1.2, q[2]]);
    const rx = (f * 3.2) / depth(q);
    layers.push(
      volume(sp.x, sp.y, rx, rx * 0.6, -8, mix(smokeLit[0], air(1.2), hz(q[2]) * 0.5), 0.3)
    );
  }

  // Quiet vignette keeps the corners calm; grain breaks banding.
  layers.push({
    defs: `<radialGradient id="cbw" cx="0.55" cy="0.62" r="0.8"><stop offset="0.5" stop-color="${night}" stop-opacity="0"/><stop offset="1" stop-color="${night}" stop-opacity="0.32"/></radialGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#cbw)"/>`,
  });
  layers.push(grainBrick("cbn", W, H, smokeAsh, 0.04));
  return mergeBricks(layers);
}

export function composeCinder(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(cinderMotif(p), p);
}
