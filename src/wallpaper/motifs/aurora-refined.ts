/**
 * AuroraNoir — an aurora curtain folding over the arctic tundra, built in 3D.
 *
 * Concept: one green aurora curtain hangs over a frozen lake in snowy tundra on
 * a clear arctic night. Its near leg comes in from the left across the sky, the
 * curtain turns edge-on just right of centre, and its far leg recedes to the
 * right toward a dark, backlit ridge on the horizon. Where the curtain turns
 * edge-on the light gathers into a bright fold that fades out over tens of px
 * on both sides; the near leg, seen face-on, stays thin and translucent, its
 * rays gathered in irregular bundles.
 *
 * World: x right, y up, z away (scene units; the eye stands 1.7 high). The
 * curtain is a vertical emissive sheet whose plan-view footprint is a smooth
 * S-curve (FOOTPRINT) that turns nearly radial over z ≈ 64–100 but never
 * doubles back on screen. The sheet has a thickness (bell-distributed ray
 * offsets, wider where it runs edge-on), and an edge-on ray is as wide as
 * that projected thickness. Its hem hangs at ≈18 with a per-ray ragged
 * offset, its ray tops at 27–49, so the hem drops toward the horizon with
 * distance and the fold reads in depth by itself. Ray spacing is clumped
 * (exponential gaps scaled by a slow density field, varied ray widths) where
 * rays are wide enough to tell apart, and even on the compressed far leg.
 * The land is one height field: near snow swells with wind drifts, a frozen
 * lake (LAKE, 5 below the eye), a far shore with uneven groups of conifers at
 * z ≈ 150–170, one snow-dusted ridge at z ≈ 140–285 and a faint far range. It
 * is marched per screen column into a lightness field, which is written as
 * nested vector contours (`isobands`): one path per tone, true occlusion.
 *
 * Camera: eye 1.7. Monitor horizon 0.80, focal 0.9·H; tablet 0.78, 0.9·H
 * (it sees the central 75 % of the monitor's field); mobile horizon 0.84 with
 * a portrait long lens, focal = W / (2 · 0.45), so the fold fills the frame
 * instead of shrinking into a strip.
 *
 * Light: the curtain is emissive. Its brightness per screen area follows the
 * path length of the view ray through the sheet, 1 / sin φ (φ between the view
 * ray and the sheet in plan), so the fold brightens from geometry. Its colour
 * follows altitude (green core just above the hem, violet tops), and airmass
 * extinction dims and greys the far leg toward the horizon. Below the hem
 * each ray continues as a skirt of varied length that starts at the ray's
 * own foot value with a flat slope (C1 at the hem), so the lower edge falls
 * off softly and no plateau sits under it (lesson 5, 3D1-06). The ground is
 * lit BY the curtain: a Lambert sum over light samples along the sheet,
 * weighted by their emission and 1/d², mapped by a response centred on flat
 * ground (not clamped at it), between a teal-black shadow and a faint green,
 * so drift faces turned toward the curtain lift inside the snow (3D1-07).
 *
 * Atmosphere: haze = a dark airglow; the ridge stays darker than the airglow
 * sky behind it (backlit), and the conifers darker than the ridge's snow.
 *
 * Personal touch: the ice carries a soft, rough mirror image of the curtain,
 * brightest under the fold and darkened along the far shore by the mirrored
 * trees. A few dwarf-birch twigs stand through the near snow.
 */

import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import { type Field, isobands, rampByLightness, toneSteps } from "./isobands.js";
import { type Camera, project, type V3, valueNoise2D } from "./scene3d.js";
import {
  grainBrick,
  keepLightness,
  lightness,
  mix,
  n,
  rngFrom,
  shade,
  starField,
  tone,
} from "./shared.js";

// ─── Small numeric helpers ───────────────────────────────────────────────────

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Smooth 1-D value noise in [-1, 1], periodic over `size` lattice units (no seam at the wrap). */
function noise1D(rng: () => number, size = 256): (x: number) => number {
  const v = Array.from({ length: size }, () => rng() * 2 - 1);
  return (x: number) => {
    const i = Math.floor(x);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    const a = v[((i % size) + size) % size];
    const b = v[(((i + 1) % size) + size) % size];
    return a + (b - a) * s;
  };
}

/**
 * Band-limited fbm along the curtain. Each octave fades out once its period
 * on screen (px per world unit / frequency) drops below ~30 px, so the far leg,
 * compressed by perspective, never aliases into a barcode (lesson 10); the
 * near leg keeps all its octaves.
 */
function bandFbm(rng: () => number, octaves: number, freq: number) {
  const layers = Array.from({ length: octaves }, () => noise1D(rng));
  return (u: number, pxPerUnit: number) => {
    let sum = 0;
    let norm = 0;
    let amp = 1;
    let f = freq;
    for (const layer of layers) {
      const w = smooth(26, 90, pxPerUnit / f);
      sum += w * amp * layer(u * f);
      norm += amp;
      amp *= 0.55;
      f *= 2.13;
    }
    return sum / norm;
  };
}

/**
 * Gradient stops sampled from a monotone C1 (PCHIP) curve through `anchors`
 * ([offset, opacity] pairs). A piecewise-linear ramp changes slope at each
 * stop, and those slope breaks line up across neighbouring rays into faint
 * horizontal ledges (Mach bands).
 */
function smoothStops(
  anchors: Array<[number, number]>,
  count: number,
  colorAt: (t: number) => string
): string {
  const k = anchors.length - 1;
  const h = anchors.slice(0, k).map((a, i) => anchors[i + 1][0] - a[0]);
  const d = anchors.slice(0, k).map((a, i) => (anchors[i + 1][1] - a[1]) / h[i]);
  const m = anchors.map((_, i) => {
    if (i === 0) return 0;
    if (i === k) return d[k - 1];
    if (d[i - 1] * d[i] <= 0) return 0;
    const w1 = 2 * h[i] + h[i - 1];
    const w2 = h[i] + 2 * h[i - 1];
    return (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
  });
  const at = (t: number) => {
    const i = Math.min(
      k - 1,
      anchors.findIndex((_a, j) => j < k && t <= anchors[j + 1][0])
    );
    const u = (t - anchors[i][0]) / h[i];
    const h00 = 2 * u ** 3 - 3 * u ** 2 + 1;
    const h10 = u ** 3 - 2 * u ** 2 + u;
    const h01 = -2 * u ** 3 + 3 * u ** 2;
    const h11 = u ** 3 - u ** 2;
    return (
      h00 * anchors[i][1] + h10 * h[i] * m[i] + h01 * anchors[i + 1][1] + h11 * h[i] * m[i + 1]
    );
  };
  return Array.from({ length: count + 1 }, (_, j) => {
    const t = j / count;
    const o = Math.max(0, Math.min(1, at(t)));
    return `<stop offset="${n(t, 3)}" stop-color="${colorAt(t)}" stop-opacity="${n(o, 3)}"/>`;
  }).join("");
}

// ─── Camera per platform (direction-3d §2) ───────────────────────────────────

function cameraFor(p: BrickParams): Camera {
  const { width: W, height: H } = p.viewBox;
  const eye = 1.7;
  // Portrait: a long lens (half-width tangent 0.45, ≈48°) keeps the fold large.
  if (p.platform === "mobile" || H > W) return { W, H, horizon: 0.84, eye, focal: W / (2 * 0.45) };
  if (p.platform === "tablet") return { W, H, horizon: 0.78, eye, focal: 0.9 * H };
  return { W, H, horizon: 0.8, eye, focal: 0.9 * H };
}

// ─── The curtain's footprint in plan view (x, z) ─────────────────────────────

/**
 * Control points of the sheet's S-curve. The near leg starts off-frame left,
 * the tangent turns nearly radial (edge-on, sin φ down to ≈ 0.05) over
 * z ≈ 64–100 — the fold — and the far leg recedes right toward the ridge.
 * Screen x never runs backwards (min sin φ > 0): an earlier footprint doubled
 * back there, which stacked the rays into a vertical wall with a notch in
 * the hem (3D1-06).
 */
const FOOTPRINT: Array<[number, number]> = [
  [-150, 44],
  [-95, 46],
  [-52, 49],
  [-20, 53],
  [0, 60],
  [5, 70],
  [8.7, 84],
  [14.5, 102],
  [25, 122],
  [44, 147],
  [80, 184],
  [128, 232],
  [190, 282],
  [250, 330],
];

interface SheetPoint {
  x: number;
  z: number;
  /** Unit tangent in plan. */
  tx: number;
  tz: number;
}

/** Arc-length parametrised Catmull-Rom curve through FOOTPRINT. */
function sheetCurve(): { length: number; at: (u: number) => SheetPoint } {
  const P = FOOTPRINT;
  const pts: Array<[number, number]> = [];
  const SUB = 80;
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)];
    const p1 = P[i];
    const p2 = P[i + 1];
    const p3 = P[Math.min(P.length - 1, i + 2)];
    for (let j = 0; j < SUB; j++) {
      const t = j / SUB;
      const t2 = t * t;
      const t3 = t2 * t;
      const cr = (a: number, b: number, c: number, d: number) =>
        0.5 *
        (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
      pts.push([cr(p0[0], p1[0], p2[0], p3[0]), cr(p0[1], p1[1], p2[1], p3[1])]);
    }
  }
  pts.push(P[P.length - 1]);
  const cum = [0];
  for (let i = 1; i < pts.length; i++)
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const length = cum[cum.length - 1];
  const at = (u: number): SheetPoint => {
    const uu = Math.min(length, Math.max(0, u));
    let lo = 0;
    let hi = cum.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= uu) lo = mid;
      else hi = mid;
    }
    const f = (uu - cum[lo]) / (cum[hi] - cum[lo] || 1);
    const a = pts[lo];
    const b = pts[hi];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const l = Math.hypot(dx, dz) || 1;
    return { x: a[0] + dx * f, z: a[1] + dz * f, tx: dx / l, tz: dz / l };
  };
  return { length, at };
}

// ─── Scalar fields as nested vector contours ─────────────────────────────────

// ─── The scene ───────────────────────────────────────────────────────────────

export function auroraRefinedMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-aurora-refined-${part}`);
  const cam = cameraFor(p);
  const horizonY = cam.horizon * H;
  const scale = Math.max(W, H) / 3840;

  // ── Value plan: hue follows the palette, lightness is guarded per role ────
  const night = shade(c.bg, 0.6);
  const airglow = mix(c.bg, c.accent, 0.24);
  const hem = keepLightness(mix(c.accent, c.variables, 0.3), 0.62, 0.9);
  const fringe = keepLightness(c.strings, 0.6, 0.88);
  const mid = mix(hem, fringe, 0.55);
  const groundShadow = keepLightness(shade(c.bg, 0.32), 0.05, 0.09);
  const frostShadow = keepLightness(mix(shade(c.bg, 0.55), airglow, 0.35), 0.12, 0.15);
  const frostLit = keepLightness(tone(mix(c.bg, hem, 0.45), 0.6), 0.31, 0.36);
  const hazeCol = keepLightness(mix(airglow, groundShadow, 0.5), 0.1, 0.15);
  const glint = keepLightness(tone(mix(c.bg, hem, 0.6), 0.75), 0.42, 0.5);

  const layers: BrickOutput[] = [];

  // ── Sky: zenith night to bg, then a calm airglow toward the horizon ──────
  layers.push({
    defs: `<linearGradient id="ar-sky" x1="0" y1="0" x2="0" y2="${n(horizonY)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${night}"/>
  <stop offset="0.5" stop-color="${mix(night, c.bg, 0.55)}"/>
  <stop offset="0.8" stop-color="${c.bg}"/>
  <stop offset="0.94" stop-color="${mix(c.bg, airglow, 0.3)}"/>
  <stop offset="1" stop-color="${mix(c.bg, airglow, 0.46)}"/>
</linearGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#ar-sky)"/>`,
  });

  layers.push(
    starField({
      id: "ar-st",
      width: W,
      horizonY,
      count: Math.round(380 * Math.sqrt((W * H) / (3840 * 2160))),
      tints: [mix(c.strings, c.functions, 0.4), c.strings, mix(c.variables, c.strings, 0.5)].map(
        t => keepLightness(t, 0.78, 0.97)
      ),
      rng: key("stars"),
    })
  );

  // ── The curtain: an emissive sheet in world space ─────────────────────────
  const sheet = sheetCurve();
  const L = sheet.length;
  const bundles = bandFbm(key("bundles"), 2, 0.035);
  const tops = bandFbm(key("tops"), 3, 0.03);
  const hemWave = bandFbm(key("hem"), 4, 0.025);
  const skirtLen = bandFbm(key("skirt"), 2, 0.06);
  // Ray density along the sheet: rays gather in bundles with gaps between.
  const density = bandFbm(key("density"), 2, 0.09);
  const rayRng = key("rays");
  const thickRng = key("thick");
  const hemRng = key("hem-rag");
  const HEM = 18;
  const THICK = 0.9;
  const COVER = 3; // mean number of steps a ray spans
  const RAY_FOOT = 0.5; // ray opacity at the hem, where the skirt takes over

  /** Screen-space derivatives of the sheet at arc length u. */
  const local = (u: number) => {
    const q = sheet.at(u);
    const r = Math.hypot(q.x, q.z);
    const cross = q.tx * q.z - q.tz * q.x; // r · sin φ (φ: view ray to sheet, in plan), signed
    // Emission and thickness follow the angle averaged over a stretch of the
    // sheet: the fold then brightens and fades gradually on both sides
    // instead of ending in one straight vertical cut.
    let soft = 0;
    for (let k = -3; k <= 3; k++) {
      const m = sheet.at(u + k * 10);
      soft += Math.abs(m.tx * m.z - m.tz * m.x) / Math.hypot(m.x, m.z) / 7;
    }
    const dxdu = (cam.focal * cross) / (q.z * q.z); // px per world unit along the sheet
    // Px per unit used to band-limit noise: never below the vertical scale,
    // so the edge-on fold keeps its detail instead of losing every octave.
    const pxPer = Math.max(Math.abs(dxdu), (cam.focal * 0.35) / q.z);
    return { q, r, sinPhi: soft, dxdu, pxPer };
  };
  const hemAlt = (u: number, pxPer: number) => HEM + 1.6 * hemWave(u, pxPer);
  // Airmass extinction: the curtain dims and greys as it nears the horizon.
  const extinction = (r: number, alt: number) => {
    const sinEl = Math.sin(Math.atan2(alt - cam.eye, r));
    const airmass = Math.min(22, 1 / Math.max(0.045, sinEl));
    return Math.exp(-0.075 * (airmass - 1));
  };
  // Long-exposure response: emission per screen area ∝ path length 1/sin φ.
  const pathGain = (sinPhi: number) => Math.min(2.8, 1 / Math.max(0.15, sinPhi)) ** 0.8;

  const BUCKETS = 4; // colour variants by extinction (greyer toward the horizon)
  const rayGroups: string[][] = Array.from({ length: BUCKETS }, () => []);
  const skirtGroups: string[][] = Array.from({ length: BUCKETS }, () => []);
  const lights: Array<{ x: number; y: number; z: number; w: number }> = [];
  // Light of the curtain per screen column, for its reflection in the ice.
  const BINS = 120;
  const glow = new Float64Array(BINS);
  const glowY = new Float64Array(BINS);
  const targetPx = 4.6 * scale;
  let u = 0;
  let lastLight = -1e9;
  while (u < L) {
    const a = local(u);
    // Clumped spacing (lesson 10, 3D1-06 "barcode"): gaps are exponential
    // (many small, a few wide) and scaled by a slow density field, so rays
    // gather in bundles instead of repeating at one pitch.
    // Only where rays are wide enough to be told apart: on the far leg,
    // compressed by perspective, clumps would turn into a row of blobs.
    const cl = smooth(10, 40, a.pxPer / scale);
    const dens = 0.5 + 0.5 * density(u, a.pxPer);
    const r = rayRng();
    const clumped = (0.15 + 0.85 * -Math.log(1 - 0.98 * r)) * (1.45 - 0.9 * dens);
    const gap = cl * clumped + (1 - cl) * (0.7 + 0.6 * r);
    const du = Math.max(0.04, (targetPx * gap) / Math.max(a.pxPer, Math.abs(a.dxdu)));
    // Each ray spans 1.5–5 steps (varied widths); neighbours overlap where
    // the rays crowd, and a bundle gap may stay dark.
    const cover = 1.5 + 3.5 * rayRng();
    const u1 = Math.min(L, u + cover * du);
    const b = local(u1);
    // The sheet has a thickness: each ray sits a little in front of or behind
    // the centre line, drawn from a bell (mean of three uniforms) so the
    // spread has no hard edge. Face-on this only shifts depth; edge-on (the
    // fold) it spreads the caustic into a band tens of px wide that fades
    // out on both sides, instead of one crisp vertical line.
    const thick = THICK + 2.6 * (1 - smooth(0.08, 0.42, a.sinPhi));
    const off = 1.4 * thick * ((thickRng() + thickRng() + thickRng()) / 3 - 0.5);
    const ax = a.q.x + off * a.q.tz;
    const az = a.q.z - off * a.q.tx;
    const bx = b.q.x + off * b.q.tz;
    const bz = b.q.z - off * b.q.tx;
    const t = u / L;
    const env = smooth(0, 0.05, t) * smooth(1, 0.8, t);
    const clump = (0.5 + 0.5 * bundles(u, a.pxPer)) ** 1.6;
    const fine = 0.55 + 0.9 * rayRng() ** 1.5;
    const ext = extinction(a.r, HEM);
    const emission = env * (0.22 + 0.78 * clump) * pathGain(a.sinPhi) * ext;
    const topJit = 0.85 + 0.3 * rayRng();
    if (env > 0.05 && u - lastLight > L / 40) {
      // Light samples for the ground, before the per-ray striation.
      lights.push({ x: a.q.x, y: HEM + 8, z: a.q.z, w: env * (0.3 + 0.7 * clump) });
      lastLight = u;
    }
    const op = Math.min(0.9, (0.85 / COVER) * emission * fine);
    // A ragged hem: each ray's lower end hangs a little lower or higher.
    const rag = -1.5 * hemRng() ** 2 + 0.3 * hemRng();
    const hA = hemAlt(u, a.pxPer) + rag;
    const hB = hemAlt(u1, b.pxPer) + rag;
    const top = HEM + (9 + 22 * (0.5 + 0.5 * tops(u, a.pxPer))) * topJit;
    const p0 = project(cam, [ax, hA, az]);
    const p1 = project(cam, [bx, hB, bz]);
    const p2 = project(cam, [bx, top, bz]);
    const p3 = project(cam, [ax, top, az]);
    // Edge-on, a ray is as wide as the sheet's projected thickness, never a
    // sliver: the fold's light then gathers into one soft band (pathGain
    // sets how bright) instead of thinning out where the rays crowd.
    const wMin = (0.6 * thick * cam.focal) / a.q.z;
    const w = p1.x - p0.x;
    if (Math.abs(w) < wMin) {
      const mid = (p0.x + p1.x) / 2;
      const half = (w < 0 ? -wMin : wMin) / 2;
      p0.x = p3.x = mid - half;
      p1.x = p2.x = mid + half;
    }
    const onScreen = Math.max(p0.x, p1.x) > -20 && Math.min(p0.x, p1.x) < W + 20;
    const bucket = Math.min(BUCKETS - 1, Math.floor((1 - ext) * BUCKETS * 1.25));
    if (onScreen && op > 0.012) {
      const bin = Math.floor((((p0.x + p1.x) / 2 / W) * BINS) | 0);
      if (bin >= 0 && bin < BINS) {
        const m = op * Math.abs(p1.x - p0.x);
        glow[bin] += m;
        glowY[bin] += m * (horizonY - p0.y);
      }
      // The ray ramp is mapped to each ray's own box, so the true top is kept
      // even above the frame; the frame crops it.
      rayGroups[bucket].push(
        `<path d="M${n(p0.x)} ${n(p0.y)}L${n(p1.x)} ${n(p1.y)}L${n(p2.x)} ${n(p2.y)}L${n(p3.x)} ${n(p3.y)}Z" opacity="${n(op, 2)}"/>`
      );
      // The skirt continues each ray below the hem and fades into the sky, so
      // the hem has a soft falloff on both sides (lesson 5, 3D1-06). It starts
      // at the ray's own bottom value with a flat slope (both ramps are C1 at
      // the hem), and its length varies per ray, so no plateau with a crisp
      // upper edge sits under the hem. Damped (not cut) where the sheet runs
      // edge-on, so the fold does not grow a bright column below the hem.
      const skirtGate = 0.45 + 0.55 * smooth(0.1, 0.4, a.sinPhi);
      {
        const sk = (4 + 4 * (0.5 + 0.5 * skirtLen(u, a.pxPer))) * (0.7 + 0.6 * hemRng());
        const s0 = project(cam, [ax, hA - sk, az]);
        const s1 = project(cam, [bx, hB - sk, bz]);
        s0.x = p0.x; // same columns as the (possibly widened) ray
        s1.x = p1.x;
        const sop = Math.min(0.8, op * RAY_FOOT * skirtGate);
        if (sop > 0.012)
          skirtGroups[bucket].push(
            `<path d="M${n(p0.x)} ${n(p0.y)}L${n(p1.x)} ${n(p1.y)}L${n(s1.x)} ${n(s1.y)}L${n(s0.x)} ${n(s0.y)}Z" opacity="${n(sop, 2)}"/>`
          );
      }
    }
    u += du;
  }

  // Ray ramp from the hem (bottom of each ray's box) to its top: it starts at
  // RAY_FOOT with a flat slope (meeting the skirt), peaks just above the hem
  // in the green core, then violet, fading into the sky. Greyed per
  // extinction bucket.
  const rampDefs = Array.from({ length: BUCKETS }, (_, k) => {
    const grey = (col: string) => mix(col, airglow, 0.2 * k);
    return `<linearGradient id="ar-ray${k}" x1="0" y1="1" x2="0" y2="0">${smoothStops(
      [
        [0, RAY_FOOT],
        [0.05, 0.8],
        [0.09, 0.88],
        [0.22, 0.46],
        [0.42, 0.23],
        [0.7, 0.1],
        [1, 0],
      ],
      20,
      t =>
        grey(
          t <= 0.18
            ? hem
            : t <= 0.4
              ? mix(hem, mid, (t - 0.18) / 0.22)
              : t <= 0.7
                ? mix(mid, fringe, (t - 0.4) / 0.3)
                : fringe
        )
    )}</linearGradient>
<linearGradient id="ar-sk${k}" x1="0" y1="0" x2="0" y2="1">${smoothStops(
      [
        [0, 1],
        [0.16, 0.86],
        [0.4, 0.45],
        [0.68, 0.13],
        [1, 0],
      ],
      12,
      () => grey(hem)
    )}</linearGradient>`;
  }).join("\n");

  // A very faint wash of aurora light in the air around the fold — tight and
  // weak, never a broad glow cut by the ridge (lesson 4).
  const fold = project(cam, [5, HEM + 10, 70]);
  layers.push({
    defs: `${rampDefs}
<filter id="ar-soft" filterUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${n(horizonY)}">
  <feGaussianBlur stdDeviation="${n(2.6 * scale, 2)} ${n(0.8 * scale, 2)}"/>
</filter>
<radialGradient id="ar-wash" cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(${n(fold.x)} ${n(fold.y)}) scale(${n(W * 0.42)} ${n(H * 0.3)})">
  <stop offset="0" stop-color="${hem}" stop-opacity="0.035"/>
  <stop offset="0.5" stop-color="${hem}" stop-opacity="0.012"/>
  <stop offset="1" stop-color="${hem}" stop-opacity="0"/>
</radialGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#ar-wash)"/>
<g id="ar-curtain" filter="url(#ar-soft)">${skirtGroups.map((g, k) => (g.length ? `<g fill="url(#ar-sk${k})">${g.join("")}</g>` : "")).join("")}${rayGroups.map((g, k) => (g.length ? `<g fill="url(#ar-ray${k})">${g.join("")}</g>` : "")).join("")}</g>`,
  });

  // ── The land: snowy tundra, a frozen lake, a conifer shore, one ridge ─────
  const LAKE = -3.3; // the ice lies 5 below the eye
  const swellA = valueNoise2D(key("swell-a"), 64);
  const swellB = valueNoise2D(key("swell-b"), 64);
  const crestA = valueNoise2D(key("crest-a"), 64);
  const crestB = valueNoise2D(key("crest-b"), 64);
  const hummock = valueNoise2D(key("hummock"), 64);
  const drift = valueNoise2D(key("drift"), 64);
  const shoreN = valueNoise2D(key("shore"), 64);
  const cover = valueNoise2D(key("cover"), 64);
  const iceN = valueNoise2D(key("ice"), 64);
  const portrait = H > W;
  const nearZ = portrait ? 34 : 44;
  /** Near shore: a low point reaches into the lake on the right. */
  const zShore = (x: number) => {
    const t = x / nearZ;
    return (
      nearZ +
      7 * shoreN(x * 0.045, 1.7) +
      1.3 * shoreN(x * 0.16, 9.2) +
      24 * smooth(portrait ? 0.24 : 0.62, portrait ? 0.62 : 1.05, t) +
      9 * smooth(-0.35, -1.1, t)
    );
  };
  const zFarShore = (x: number) => 150 + 12 * shoreN(x * 0.018, 21.4) + 3 * shoreN(x * 0.08, 33.1);
  /** World height; `fine` adds the relief only near ground can show. */
  const height = (x: number, z: number) => {
    if (z < 95) {
      const d = zShore(x) - z;
      if (d <= 0) return LAKE;
      const bank = smooth(0, 9, d);
      const body = smooth(0, 16, d);
      let h = bank * (0.32 + 0.16 * hummock(x * 0.35, z * 0.35));
      h += body * (0.75 + 0.85 * swellA(x * 0.07, z * 0.07) + 0.62 * swellB(x * 0.17, z * 0.17));
      const w = smooth(62, 26, z);
      if (w > 0) {
        // Wind drifts (sastrugi): long low ridges across the wind.
        const a = x * 0.88 + z * 0.47;
        const b = z * 0.88 - x * 0.47;
        const q = b + 0.8 * drift(a * 0.16 + 5, b * 0.2);
        h += body * w * (0.13 * drift(a * 0.21, q * 0.5) + 0.03 * drift(a * 0.5 + 40, q * 1.3));
        h += body * w * 0.17 * hummock(x * 0.55 + 11, z * 0.55);
      }
      return LAKE + Math.max(0.12 * bank, h);
    }
    const d = z - zFarShore(x);
    if (d <= 0) return LAKE;
    const base = LAKE + 3.1 * smooth(0, 34, d) + 0.5 * smooth(0, 6, d);
    const crestH = 9 + 6 * crestA(x * 0.011, 3.3) + 2 * crestB(x * 0.05, 7.1);
    // Shallow gullies down the ridge's face, gone at its crest and foot.
    const face = smooth(150, 180, z) * smooth(215, 195, z);
    const gully = face * (1.5 * crestA(x * 0.07 + 9, z * 0.02) + 0.8 * crestB(x * 0.16, z * 0.035));
    const ridge = (crestH + gully) * (smooth(140, 205, z) - 0.45 * smooth(215, 285, z));
    const farH = 15 + 9 * crestB(x * 0.008, 13.7) + 3 * crestA(x * 0.03, 21.2);
    return base + Math.max(ridge, farH * smooth(300, 380, z));
  };

  // The curtain lights the ground: Lambert over the light samples, with an
  // inverse-square falloff, normalised so open snow near the viewer is ≈ 1.
  const irradiance = (x: number, y: number, z: number, nrm: V3) => {
    let e = 0;
    for (const l of lights) {
      const dx = l.x - x;
      const dy = l.y - y;
      const dz = l.z - z;
      const d2 = dx * dx + dy * dy + dz * dz;
      const lam = nrm[0] * dx + nrm[1] * dy + nrm[2] * dz;
      if (lam > 0) e += (l.w * lam) / (d2 * Math.sqrt(d2));
    }
    return e;
  };
  const eRef = irradiance(0, LAKE, 32, [0, 1, 0]) || 1;

  // Conifers stand in uneven groups on the far shore, and a few on the point.
  const stand = valueNoise2D(key("stand"), 64);
  const trng = key("trees");
  interface Tree {
    x: number;
    z: number;
    h: number;
  }
  const trees: Tree[] = [];
  for (const [off, dens] of [
    [15, 0.62],
    [7, 0.5],
    [2.5, 0.36],
  ]) {
    const half = ((W * 0.55) / cam.focal) * 170;
    for (let x = -half; x < half; x += 0.7 + 1.5 * trng()) {
      const g = 0.5 + 0.5 * stand(x * 0.045 + off * 0.02, 4.4) + 0.22 * stand(x * 0.2, off);
      const size = trng();
      const keep = trng();
      const dz = trng();
      const m = smooth(dens - 0.22, dens + 0.3, g);
      if (keep > 0.12 + 0.88 * m) continue;
      trees.push({
        x,
        z: zFarShore(x) + off + 4 * dz,
        h: (2 + 5.2 * size ** 1.4) * (0.55 + 0.45 * m),
      });
    }
  }
  for (let k = 0; k < 9; k++) {
    const t = (portrait ? 0.38 : 0.86) + (portrait ? 0.09 : 0.07) * (trng() + trng() - 1);
    const z = (portrait ? 47 : 60) + 5 * (trng() - 0.5);
    trees.push({ x: t * z, z, h: 1.4 + 4.4 * trng() ** 1.5 });
  }
  trees.sort((a, b) => b.z - a.z);
  /** Mirrored tree tops per screen column: how far down the ice they darken. */
  const mirror = new Float32Array(BINS * 4);
  for (const t of trees) {
    if (t.z < 95) continue;
    const q = project(cam, [t.x, 2 * LAKE - height(t.x, t.z) - t.h, t.z]);
    const w = Math.max(1, (0.16 * t.h * cam.focal) / t.z / (W / mirror.length));
    for (let k = Math.floor(-w); k <= w; k++) {
      const b = Math.round((q.x / W) * mirror.length + k);
      if (b >= 0 && b < mirror.length)
        mirror[b] = Math.max(mirror[b], (q.y - horizonY) * (1 - 0.25 * Math.abs(k / w)));
    }
  }
  const soften = (v: Float64Array | Float32Array, r: number) =>
    Array.from(v, (_, i) => {
      let sum = 0;
      let wt = 0;
      for (let k = -3 * r; k <= 3 * r; k++) {
        const j = Math.min(v.length - 1, Math.max(0, i + Math.round(k)));
        const w = Math.exp(-((k / r) ** 2) / 2);
        sum += w * v[j];
        wt += w;
      }
      return sum / wt;
    });
  const mirrorS = soften(mirror, 16);
  const glowS = soften(glow, 3);
  const glowYS = soften(glowY, 3);
  const glowMax = Math.max(...glowS) || 1;
  const bilinear = (v: number[], sx: number) => {
    const f = Math.min(v.length - 1.001, Math.max(0, (sx / W) * v.length - 0.5));
    const i = Math.floor(f);
    return v[i] + (v[i + 1] - v[i]) * (f - i);
  };

  const lShadow = lightness(groundShadow);
  const lFrost0 = lightness(frostShadow);
  const lFrost1 = lightness(frostLit);
  const lHaze = lightness(hazeCol);
  /** Lightness of the land at a ground point seen at screen (sx, sy). */
  const landTone = (x: number, z: number, h: number, sx: number, sy: number): number => {
    const hz = Math.min(0.45, 1 - Math.exp(-z / 150));
    if (h <= LAKE + 1e-6) {
      // Rough ice: a soft mirror. The curtain's image is smeared over a wide
      // range of elevations; the shore's trees darken the far ice.
      const em = sy - horizonY;
      const g = bilinear(glowS, sx);
      const hemUp = g > 1e-6 ? bilinear(glowYS, sx) / g : 1e6;
      const sig = 0.13 * cam.focal;
      const lum = (g / glowMax) ** 0.7 * Math.exp(-(((hemUp - em) / sig) ** 2) / 2);
      const wind = iceN(x * 0.035 + 3, z * 0.03) + 0.45 * iceN(x * 0.11, z * 0.07 + 8);
      const snow = smooth(0.05, 0.75, wind + 0.15 * iceN(x * 0.5, z * 0.24));
      const wood = smooth(1.5, 0.7, em / Math.max(1, bilinear(mirrorS, sx)));
      const ice = lShadow + 0.055 + 0.33 * lum * (1 - 0.72 * wood);
      const dust = lFrost0 + 0.42 * (lFrost1 - lFrost0) + 0.05 * lum;
      const l = ice + (dust - ice) * 0.62 * snow;
      return l + (lHaze - l) * hz * 0.5;
    }
    const e = z < 95 ? 0.06 : 0.9;
    let nrmX = (height(x - e, z) - height(x + e, z)) / (2 * e);
    let nrmZ = (height(x, z - e) - height(x, z + e)) / (2 * e);
    // Wind crust: a fine ripple of the surface, only where it spans pixels.
    const crust = smooth(75, 30, z);
    if (crust > 0) {
      nrmX += crust * 0.09 * hummock(x * 1.5 + 3, z * 1.9);
      nrmZ += crust * (0.1 * drift(x * 1.1, z * 2.1) + 0.07 * drift(x * 2.6 + 9, z * 4.6));
    }
    const ln = Math.hypot(nrmX, 1, nrmZ);
    const nrm: V3 = [nrmX / ln, 1 / ln, nrmZ / ln];
    // Response centred on flat ground (0.55): faces turned toward the
    // curtain lift, faces turned away sink, so relief reads from n · L.
    const irr = irradiance(x, h, z, nrm) / eRef;
    if (z < 95) {
      const lit = smooth(-0.3, 1.3, 0.62 + 0.85 * (irr - 1));
      // Dwarf scrub breaks through where the wind strips the swells; its edge
      // is a frayed partial cover, never one contour.
      const strip =
        0.55 * swellA(x * 0.07, z * 0.07) +
        0.6 * cover(x * 0.13 + 7, z * 0.13) +
        smooth(70, 28, z) *
          (0.3 * cover(x * 0.7, z * 0.55 + 30) +
            0.24 * cover(x * 1.9, z * 1.3) +
            0.2 * cover(x * 4.1 + 6, z * 2.6));
      const bare = 0.8 * smooth(0.34, 0.95, strip);
      const edge = 0.12 * smooth(2.5, 0, zShore(x) - z); // thinner snow at the ice
      const snow = lFrost0 + (lFrost1 - lFrost0) * lit;
      const l = snow + (lShadow + 0.02 + 0.05 * lit - snow) * Math.max(bare, edge);
      return l + (lHaze - l) * hz * 0.6;
    }
    const lit = smooth(0.1, 1.5, irr / (0.35 + 0.0011 * z));
    const wood = smooth(16, 2, z - zFarShore(x)) * 0.45;
    const thin = 0.5 + 0.5 * cover(x * 0.05, z * 0.03) + 0.3 * cover(x * 0.17 + 3, z * 0.06);
    const snow = lFrost0 + 0.01 + 0.62 * (lFrost1 - lFrost0) * lit * smooth(-0.1, 0.9, thin);
    const l = snow + (lShadow - snow) * wood;
    return l + (lHaze - l) * hz;
  };

  // Each screen column is marched near → far; whatever rises above the nearer
  // ground is a visible strip and is added to the rows it covers, by area.
  {
    const dx = Math.max(2.5, 4 * scale);
    const dy = Math.max(2, 3 * scale);
    const nx = Math.ceil(W / dx) + 1;
    const rowsUp = Math.ceil((0.11 * cam.focal) / dy); // room above the horizon
    const y0 = horizonY - rowsUp * dy;
    const ny = Math.ceil((H - y0) / dy) + 2;
    const v = new Float32Array(nx * ny);
    const area = new Float32Array(nx * ny);
    const sky: Array<{ x: number; y: number }> = [];
    const STEPS = 1700;
    const zNear = (0.8 * (cam.eye - LAKE - 2.6) * cam.focal) / (H - horizonY);
    for (let i = 0; i < nx; i++) {
      const sx = i * dx;
      const kx = (sx - W / 2) / cam.focal;
      let top = H + 2 * dy;
      let from = top; // lower end of the strip not yet painted
      let hidden = false;
      const paint = (yTop: number, z: number, h: number) => {
        const tone1 = landTone(kx * z, z, h, sx, (yTop + from) / 2);
        const a = (yTop - y0) / dy + 0.5;
        const b = (from - y0) / dy + 0.5;
        for (let j = Math.max(0, Math.floor(a)); j < Math.min(ny, b); j++) {
          const w = Math.min(j + 1, b) - Math.max(j, a);
          if (w <= 0) continue;
          v[j * nx + i] += w * tone1;
          area[j * nx + i] += w;
        }
        from = yTop;
      };
      let pz = zNear;
      let ph = LAKE;
      for (let k = 0; k <= STEPS; k++) {
        const z = 1 / (1 / zNear + ((1 / 400 - 1 / zNear) * k) / STEPS);
        const h = height(kx * z, z);
        const y = horizonY + (cam.focal * (cam.eye - h)) / z;
        if (y < top) {
          if (hidden && from > top) paint(top, pz, ph); // finish the crest first
          hidden = false;
          top = y;
          pz = z;
          ph = h;
          if (from - top >= 0.4 * dy) paint(top, z, h);
        } else hidden = true;
      }
      if (from > top) paint(top, pz, ph);
      sky.push({ x: sx, y: top });
      let last = 0;
      for (let j = ny - 1; j >= 0; j--) {
        const id = j * nx + i;
        // Above the skyline the last tone carries on; the outline clips it.
        if (area[id] > 0.02) last = v[id] / area[id];
        v[id] = last;
      }
    }
    let lo = 1;
    let hi = 0;
    for (const l of v) {
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
    }
    const colour = rampByLightness([groundShadow, frostShadow, frostLit, glint]);
    const line = `M${sky.map(q => `${n(q.x)} ${n(q.y)}`).join("L")}V${H}H0Z`;
    const field: Field = { v, nx, ny, x0: 0, y0, dx, dy };
    const steps = toneSteps(lo + 0.003, hi, 0.0075);
    layers.push({
      defs: `<clipPath id="ar-lc"><path d="${line}"/></clipPath>`,
      elements: `<path d="${line}" fill="${colour(lo)}"/><g clip-path="url(#ar-lc)"><g id="ar-land" transform="scale(.5)">${isobands(field, steps, colour, 0.35, dx * dy * 2)}</g></g>`,
    });
  }

  // ── Conifers: irregular boughs, opaque silhouettes in the haze of their depth
  {
    const brng = key("boughs");
    const groups = new Map<string, string>();
    for (const t of trees) {
      const foot = project(cam, [t.x, height(t.x, t.z) - 0.1, t.z]);
      const px = (t.h * cam.focal) / t.z;
      if (foot.x < -px || foot.x > W + px || px < 3) continue;
      const wide = px * (0.15 + 0.07 * brng());
      const lean = px * 0.03 * (brng() - 0.5);
      const tiers = Math.round(Math.min(15, Math.max(4, px / (7 * scale))));
      const side = (dir: number) => {
        const out: string[] = [];
        for (let k = 1; k <= tiers; k++) {
          const u = k / tiers;
          const reach = wide * u ** 0.8 * (0.55 + 0.6 * brng()) * (k === tiers ? 0.45 : 1);
          const yy = foot.y - px * (1 - u) * 0.94;
          const cx = foot.x + lean * (1 - u);
          out.push(`${n(cx + dir * reach)} ${n(yy + px * 0.012)}`);
          if (k < tiers) out.push(`${n(cx + dir * reach * 0.4)} ${n(yy - px * 0.008)}`);
        }
        return out;
      };
      const right = side(1);
      const left = side(-1).reverse();
      const hz = Math.min(0.4, 1 - Math.exp(-t.z / 700));
      const col = mix(groundShadow, hazeCol, Math.round(hz * 40) / 40);
      const d = `M${n(foot.x + lean)} ${n(foot.y - px)}L${[...right, ...left].join("L")}Z`;
      groups.set(col, (groups.get(col) ?? "") + d);
    }
    layers.push({
      elements: `<g id="ar-trees">${[...groups].map(([col, d]) => `<path d="${d}" fill="${col}"/>`).join("")}</g>`,
    });
  }

  // ── Dwarf birch: sparse twigs that stand through the snow of the near swells
  {
    const wrng = key("twigs");
    const parts: string[] = [];
    const zNear = ((cam.eye - LAKE - 0.8) * cam.focal) / (H - horizonY);
    for (let k = 0; k < 900; k++) {
      const z = 1 / (1 / zNear + (1 / 62 - 1 / zNear) * wrng());
      const x = (wrng() - 0.5) * 1.1 * (W / cam.focal) * z;
      const luck = wrng();
      const size = wrng();
      const count = 5 + Math.floor(7 * wrng());
      const bends = Array.from({ length: count * 3 }, () => wrng());
      if (zShore(x) - z < 3) continue;
      // Loose drifts of scrub, thinning out at their edges.
      const g = cover(x * 0.13 + 7, z * 0.13) + 0.5 * cover(x * 0.45 + 60, z * 0.4);
      if (luck > 0.75 * smooth(0.1, 0.8, g)) continue;
      const foot = project(cam, [x, height(x, z) - 0.02, z]);
      const px = ((0.22 + 0.5 * size ** 2) * cam.focal) / z;
      for (let t = 0; t < count; t++) {
        const a = (bends[3 * t] - 0.5) * 1.5;
        const l = px * (0.45 + 0.55 * bends[3 * t + 1]) * (1 - 0.35 * Math.abs(a));
        const c1 = a * 0.35 + 0.25 * (bends[3 * t + 2] - 0.5);
        const w = Math.max(0.5, px * 0.022);
        const x0 = foot.x + a * px * 0.12;
        const tip = `${n(x0 + l * Math.sin(a))} ${n(foot.y - l * Math.cos(a))}`;
        const mx = x0 + l * 0.5 * Math.sin(c1);
        const my = foot.y - l * 0.5 * Math.cos(c1);
        parts.push(
          `M${n(x0 - w)} ${n(foot.y)}Q${n(mx - w * 0.7)} ${n(my)} ${tip}Q${n(mx + w * 0.7)} ${n(my)} ${n(x0 + w)} ${n(foot.y)}Z`
        );
      }
    }
    layers.push({
      elements: `<path id="ar-twigs" d="${parts.join("")}" fill="${mix(groundShadow, frostShadow, 0.35)}"/>`,
    });
  }

  layers.push(grainBrick("ar-grain", W, H, mix(c.strings, c.accent, 0.3), 0.035));
  return mergeBricks(layers);
}

/** Motif + the stock mode composer, i.e. exactly what would ship. */
export function composeAuroraRefined(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(auroraRefinedMotif(p), p);
}
