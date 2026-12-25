/**
 * ObsidianGlow — wet basalt sea stacks in the last glow of night.
 *
 * Concept: volcanic black rock standing in still, dark water. A thin band of
 * last light lies on the horizon ahead-left; three sea stacks of columnar
 * basalt stand to the right of it, so the light rakes across them from
 * behind: broken column faces turned toward the band catch a glassy sheen
 * while the rest of the rock stays black glass.
 *
 * Method: the world is ray-cast into LIGHTNESS FIELDS (one per stack, one for
 * the sea), and each field is written as nested vector contours (`isobands`).
 * One path per tone carries any amount of surface detail, so relief costs
 * bytes only where the tone really changes and the element count stays tiny.
 *
 * World (x right, y up, z away; units ≈ metres):
 *   · Stacks at z 90 / 45 / 25: a height map of basalt columns (Voronoi cells
 *     of a jittered hex grid). Column tops follow the stack's convex envelope,
 *     broken off in groups, so the flank is a cascade of stepped columns of
 *     irregular length and the outline is fractured, not drawn. Columns bend
 *     and lean slightly with height; cross-joints cut them into blocks, each
 *     tilted by a degree or two.
 *   · Sea: the plane y = 0 down to the bottom of the frame, with a wave slope
 *     spectrum in world space. Slopes that span enough pixels are resolved,
 *     the rest is integrated as roughness, so near water shows ripples and
 *     far water only smears, by perspective.
 *   · A low headland far right at z ≈ 170–235 gives the horizon a second plane.
 *
 * Camera: a low eye (1.0) close to the water. Monitor horizon 0.62, focal
 * 1.1 H; tablet horizon 0.60; mobile (portrait) horizon 0.64 with a ~64°
 * lens (focal = W / 1.25), so the near stack sits inside the right edge.
 *
 * Light: the band is an extended source on the horizon (core at azimuth
 * −24°, elevation 3°), sampled as four directions with their own cast
 * shadows. Every rock point is shaded from its normal: the rounded column
 * wall, the flank it belongs to, its block's tilt and fine weathering. The
 * glassy glints are the glow itself, mirrored in that normal with Fresnel
 * reflectance; nothing is painted on top (lesson 3).
 *
 * Personal touch: the band's reflection breaks into a soft light path that
 * widens toward the viewer. It is not drawn: it is the sky mirrored in the
 * wave slopes, as are the broken images of the stacks.
 */
import { oklch } from "culori";
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import { contour, type Field, isobands, rampByLightness, toneSteps } from "./isobands.js";
import { type Camera, hazeAt, norm3, project, type V3, valueNoise2D } from "./scene3d.js";
import {
  fbm1D,
  grainBrick,
  hashStr,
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

/** Keep a palette colour's chroma under a cap (hue and lightness unchanged). */
function capChroma(c: string, maxC: number): string {
  const ch = oklch(c)?.c ?? 0;
  return ch > maxC ? tone(c, maxC / ch) : c;
}

const dot3 = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
/** Schlick's Fresnel reflectance (F0 = 0.02, water) for the cosine of the incidence angle. */
const fresnel = (cos: number) => 0.02 + 0.98 * (1 - Math.max(0, Math.min(1, cos))) ** 5;
/** Integer hash to [0, 1): a stable random value per (column, block). */
const hash = (a: number, b: number, c: number) => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x3c6ef372, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 13) ^ c, 0x27d4eb2f);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  return ((h ^ (h >>> 13)) >>> 0) / 0x100000000;
};

// ─── Scalar fields as nested vector contours ─────────────────────────────────

// ─── World: three sea stacks (x, z of the centre; footprint radii; spires) ───

interface StackSpec {
  x: number;
  z: number;
  rx: number;
  rz: number;
  /** Height of the massive lower body; spires rise out of it. */
  body: number;
  spires: Array<{ dx: number; dz: number; h: number; r: number }>;
}

const STACKS: StackSpec[] = [
  {
    x: -6.6,
    z: 90,
    rx: 2.6,
    rz: 2.0,
    body: 2.4,
    spires: [
      { dx: -0.6, dz: 0.2, h: 8.2, r: 2.6 },
      { dx: 1.1, dz: -0.3, h: 5.6, r: 2.1 },
    ],
  },
  {
    x: 4.6,
    z: 45,
    rx: 3.0,
    rz: 2.3,
    body: 2.6,
    spires: [
      { dx: -1.0, dz: 0.3, h: 7.0, r: 2.3 },
      { dx: 0.8, dz: -0.2, h: 9.4, r: 2.9 },
    ],
  },
  {
    x: 9.2,
    z: 25,
    rx: 3.7,
    rz: 2.7,
    body: 2.8,
    spires: [
      { dx: -1.7, dz: 0.4, h: 5.8, r: 2.2 },
      { dx: 0.2, dz: 0, h: 9.2, r: 3.1 },
      { dx: 1.8, dz: -0.3, h: 7.4, r: 2.4 },
    ],
  },
];

interface Column {
  x: number;
  z: number;
  top: number;
  tiltX: number;
  tiltZ: number;
  near: number[];
}

interface StackMap {
  s: StackSpec;
  cols: Column[];
  /** Rock height at local (x, z), 0 outside; and the column owning the point. */
  at: (lx: number, lz: number) => number;
  owner: (lx: number, lz: number) => number;
  /** Upper bound of the rock height within ~0.25 of (x, z): empty-space skipping. */
  bound: (lx: number, lz: number) => number;
  /** Slope of the smooth envelope (the flank as one mass) at local (x, z). */
  slope: (lx: number, lz: number) => [number, number];
  /** Column axes lean and bend with height: local offset at height y. */
  bend: (y: number) => [number, number];
  ext: number;
  extZ: number;
  g: number;
}

/** Basalt as a height map: Voronoi columns under a fractured convex envelope. */
function buildStack(
  s: StackSpec,
  si: number,
  rng: () => number,
  size: number,
  g: number
): StackMap {
  const coarse = valueNoise2D(rng, 32);
  const breaks = valueNoise2D(rng, 32);
  const mass = (dx: number, dz: number) => {
    const w =
      1 + 0.17 * coarse(dx * 0.42 + si * 7, dz * 0.42 + 3) + 0.08 * coarse(dx * 1.1, dz * 1.1);
    const rho = Math.hypot(dx / s.rx, dz / s.rz) / w;
    let h = rho < 1 ? s.body * (1 - rho * rho) : 0;
    for (const sp of s.spires) {
      const d = Math.hypot(dx - sp.dx, dz - sp.dz) / (sp.r * w);
      // Convex shoulders, steep flanks (no concave witch-hat).
      if (d < 1) h = Math.max(h, sp.h * (1 - d ** 2.3) ** 1.15);
    }
    return h;
  };
  const ext = Math.max(s.rx, ...s.spires.map(q => Math.abs(q.dx) + q.r)) * 1.3;
  const extZ = Math.max(s.rz, ...s.spires.map(q => Math.abs(q.dz) + q.r)) * 1.3;
  // Buttresses: columns break off in clusters, each with its own level, so the
  // flank is a few steep cliffs with ledges, not an even staircase.
  const BIG = 1.55;
  const big: Array<{ x: number; z: number; e: number; drop: number; tx: number; tz: number }> = [];
  for (let j = -5; j <= 5; j++)
    for (let i = -5; i <= 5; i++) {
      const x = (i + (j & 1) * 0.5) * BIG + (rng() - 0.5) * 0.9 * BIG;
      const z = j * BIG * 0.866 + (rng() - 0.5) * 0.9 * BIG;
      const drop = rng() ** 2 * 1.5;
      big.push({ x, z, e: mass(x, z), drop, tx: (rng() - 0.5) * 0.9, tz: (rng() - 0.5) * 0.9 });
    }
  const cluster = (x: number, z: number) =>
    big.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
  const ni = Math.ceil(ext / size) + 2;
  const nj = Math.ceil(extZ / (size * 0.866)) + 2;
  const wi = 2 * ni + 1;
  const wj = 2 * nj + 1;
  const cols: Column[] = [];
  for (let j = -nj; j <= nj; j++)
    for (let i = -ni; i <= ni; i++) {
      const x = (i + (j & 1) * 0.5) * size + (rng() - 0.5) * 0.62 * size;
      const z = j * size * 0.866 + (rng() - 0.5) * 0.62 * size;
      const jit = rng();
      const odd = rng();
      const e = mass(x, z);
      let top = 0;
      if (e > 0.12) {
        const b = cluster(x, z);
        const br = breaks(x * 0.9 + 11, z * 0.9 + 5);
        const loss =
          0.8 * smooth(0.2, 0.8, br) + 0.34 * jit ** 2 + (odd < 0.1 ? 0.3 + 1.1 * jit : 0);
        const level = 0.5 * e + 0.5 * Math.min(b.e, e + 0.8) - b.drop;
        const lean = b.tx * (x - b.x) + b.tz * (z - b.z);
        top = Math.max(0.15 + 0.5 * jit, level + lean - loss * Math.min(1, e / 3));
      } else if (mass(x * 0.86, z * 0.86) > 0.12 && odd < 0.4) top = 0.08 + 0.42 * jit * jit; // talus
      cols.push({
        x,
        z,
        top,
        tiltX: (rng() - 0.5) * 1.5,
        tiltZ: (rng() - 0.5) * 1.5,
        near: [],
      });
    }
  const ci = (i: number, j: number) => j * wi + i;
  for (let j = 0; j < wj; j++)
    for (let i = 0; i < wi; i++) {
      const c = cols[ci(i, j)];
      for (let b = Math.max(0, j - 2); b <= Math.min(wj - 1, j + 2); b++)
        for (let a = Math.max(0, i - 2); a <= Math.min(wi - 1, i + 2); a++) {
          const o = cols[ci(a, b)];
          if (o !== c && Math.hypot(o.x - c.x, o.z - c.z) < 2 * size) c.near.push(ci(a, b));
        }
    }
  const mx = Math.ceil((2 * ext) / g) + 1;
  const mz = Math.ceil((2 * extZ) / g) + 1;
  const hm = new Float32Array(mx * mz);
  const id = new Int32Array(mx * mz);
  for (let q = 0; q < mz; q++)
    for (let p = 0; p < mx; p++) {
      const lx = -ext + p * g;
      const lz = -extZ + q * g;
      const j0 = Math.round(lz / (size * 0.866)) + nj;
      const i0 = Math.round(lx / size) + ni;
      let f1 = 1e9;
      let f2 = 1e9;
      let own = 0;
      for (let b = Math.max(0, j0 - 2); b <= Math.min(wj - 1, j0 + 2); b++)
        for (let a = Math.max(0, i0 - 2); a <= Math.min(wi - 1, i0 + 2); a++) {
          const c = cols[ci(a, b)];
          const d = Math.hypot(lx - c.x, lz - c.z);
          if (d < f1) {
            f2 = f1;
            f1 = d;
            own = ci(a, b);
          } else if (d < f2) f2 = d;
        }
      const c = cols[own];
      id[q * mx + p] = own;
      hm[q * mx + p] = c.top
        ? Math.max(
            0.03,
            c.top +
              Math.min(1, c.top) * (c.tiltX * (lx - c.x) + c.tiltZ * (lz - c.z)) -
              0.07 * Math.min(1, c.top) * Math.exp(-(f2 - f1) / (0.12 * size))
          )
        : 0;
    }
  // Envelope on a coarse grid; its central differences are the flank's slope.
  const G = 0.12;
  const sw = Math.ceil((2 * ext) / G) + 1;
  const sh = Math.ceil((2 * extZ) / G) + 1;
  const env = new Float32Array(sw * sh);
  for (let q = 0; q < sh; q++)
    for (let p = 0; p < sw; p++) env[q * sw + p] = mass(-ext + p * G, -extZ + q * G);
  const envAt = (p: number, q: number) =>
    env[Math.max(0, Math.min(sh - 1, q)) * sw + Math.max(0, Math.min(sw - 1, p))];
  const B = 0.25;
  const bw = Math.ceil((2 * ext) / B) + 1;
  const bh = Math.ceil((2 * extZ) / B) + 1;
  const cell = new Float32Array(bw * bh);
  for (let q = 0; q < mz; q++)
    for (let p = 0; p < mx; p++) {
      const k = Math.floor((q * g) / B) * bw + Math.floor((p * g) / B);
      cell[k] = Math.max(cell[k], hm[q * mx + p]);
    }
  const roof = new Float32Array(bw * bh);
  for (let q = 0; q < bh; q++)
    for (let p = 0; p < bw; p++)
      for (let b = Math.max(0, q - 1); b <= Math.min(bh - 1, q + 1); b++)
        for (let a = Math.max(0, p - 1); a <= Math.min(bw - 1, p + 1); a++)
          roof[q * bw + p] = Math.max(roof[q * bw + p], cell[b * bw + a]);
  const idx = (lx: number, lz: number) => {
    const p = Math.round((lx + ext) / g);
    const q = Math.round((lz + extZ) / g);
    return p < 0 || q < 0 || p >= mx || q >= mz ? -1 : q * mx + p;
  };
  const leanX = (rng() - 0.5) * 0.09;
  const leanZ = (rng() - 0.5) * 0.06;
  const ph = rng() * 6;
  return {
    s,
    cols,
    at: (lx, lz) => {
      const k = idx(lx, lz);
      return k < 0 ? 0 : hm[k];
    },
    owner: (lx, lz) => {
      const k = idx(lx, lz);
      return k < 0 ? -1 : id[k];
    },
    bound: (lx, lz) => {
      const p = Math.floor((lx + ext) / B);
      const q = Math.floor((lz + extZ) / B);
      // Just outside the map the first cells may still be reached by a step.
      if (p < -1 || q < -1 || p > bw || q > bh) return 0;
      return roof[Math.max(0, Math.min(bh - 1, q)) * bw + Math.max(0, Math.min(bw - 1, p))];
    },
    slope: (lx, lz) => {
      const fp = (lx + ext) / G;
      const fq = (lz + extZ) / G;
      const p = Math.floor(fp);
      const q = Math.floor(fq);
      const u = fp - p;
      const w = fq - q;
      const lerp = (d: (a: number, b: number) => number) =>
        (d(p, q) * (1 - u) + d(p + 1, q) * u) * (1 - w) +
        (d(p, q + 1) * (1 - u) + d(p + 1, q + 1) * u) * w;
      return [
        lerp((a, b) => envAt(a + 3, b) - envAt(a - 3, b)) / (6 * G),
        lerp((a, b) => envAt(a, b + 3) - envAt(a, b - 3)) / (6 * G),
      ];
    },
    bend: y => [leanX * y + 0.1 * Math.sin(y * 0.55 + ph), leanZ * y],
    ext,
    extZ,
    g,
  };
}

export function obsidianGlowMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-obsidian-glow-${part}`);

  // ── Value plan (hue follows the palette; lightness is guarded) ────────────
  const bgL = lightness(c.bg);
  const light = keepLightness(
    capChroma(palest([c.functions, c.tags, c.strings, c.numbers, c.types]), 0.045),
    0.86,
    0.95
  );
  const zenith = shade(c.bg, 0.55);
  const horizonSky = keepLightness(mix(c.bg, light, 0.2), bgL + 0.06, bgL + 0.12);
  const band = keepLightness(capChroma(mix(c.bg, light, 0.7), 0.05), 0.62, 0.74);
  const rock = keepLightness(shade(c.bg, 0.38), 0.04, 0.06); // black glass
  // Lit rock and its wet sheen stay well below the band itself: a brighter
  // rim turned every lit column face into a glassy shard (review 3D1-04).
  const sheen = keepLightness(mix(band, light, 0.4), 0.56, 0.7);
  const litRock = keepLightness(mix(band, rock, 0.3), 0.3, 0.4);
  const waterLow = shade(c.bg, 0.42);

  // ── One camera, one light, one atmosphere ─────────────────────────────────
  const portrait = H > W;
  const tablet = !portrait && W / H < 1.5;
  const cam: Camera = portrait
    ? { W, H, horizon: 0.64, eye: 1, focal: W / 1.25 }
    : { W, H, horizon: tablet ? 0.6 : 0.62, eye: 1, focal: 1.1 * H };
  const hY = cam.horizon * H;
  const az = Math.atan(-0.45); // the band: ahead-left
  const elev = (3 * Math.PI) / 180;
  const L: V3 = [Math.sin(az) * Math.cos(elev), Math.sin(elev), Math.cos(az) * Math.cos(elev)];
  const Lh = norm3([L[0], 0, L[2]]);
  const tanE = Math.tan(elev);
  // The band is a broad source: a crisp core plus its wide wash along the
  // horizon, sampled as a few directions (azimuth offset, weight). The core
  // alone gives the wet specular; the wash gives soft fill on the faces
  // turned front-left, each sample with its own cast shadows.
  const LIGHTS = [
    { da: 0, w: 1 },
    { da: -0.3, w: 0.55 },
    { da: -0.6, w: 0.32 },
    { da: 0.22, w: 0.4 },
  ].map(({ da, w }) => {
    const a = az + da;
    const dir: V3 = [Math.sin(a) * Math.cos(elev), Math.sin(elev), Math.cos(a) * Math.cos(elev)];
    return { dir, h: norm3([dir[0], 0, dir[2]]), w: w / 2.27 };
  });
  const atm = { haze: horizonSky, visibility: 150, max: 0.65 };
  const bandX = project(cam, [Math.sin(az) * 1000, 0, Math.cos(az) * 1000]).x;

  const layers: BrickOutput[] = [];

  // ── Sky (kept from the approved scene, now relative to the horizon) ───────
  const skyStops: Array<[number, string]> = [
    [0, zenith],
    // Already lifted at the height of the near stack's summit, so the rock
    // stands against it instead of dissolving.
    [0.24, mix(zenith, c.bg, 0.92)],
    [cam.horizon - 0.12, mix(c.bg, horizonSky, 0.6)],
    [cam.horizon, horizonSky],
    [1, horizonSky],
  ];
  const skyAt = (f: number) => {
    for (let i = 1; i < skyStops.length; i++) {
      const [f1, c1] = skyStops[i];
      const [f0, c0] = skyStops[i - 1];
      if (f <= f1) return mix(c0, c1, (f - f0) / Math.max(1e-6, f1 - f0));
    }
    return horizonSky;
  };
  const bandR = Math.max(W, H * 0.9) * 0.36;
  layers.push({
    defs: `<linearGradient id="og-sky" x1="0" y1="0" x2="0" y2="1">${skyStops
      .map(([f, col]) => `<stop offset="${n(f, 4)}" stop-color="${col}"/>`)
      .join("")}</linearGradient>
<radialGradient id="og-band" cx="${n(bandX)}" cy="${n(hY)}" r="${n(bandR)}" gradientTransform="translate(0 ${n(hY * 0.86)}) scale(1 0.14)" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${band}" stop-opacity="0.55"/>
  <stop offset="0.25" stop-color="${band}" stop-opacity="0.3"/>
  <stop offset="0.55" stop-color="${band}" stop-opacity="0.08"/>
  <stop offset="1" stop-color="${band}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="og-core" cx="${n(bandX)}" cy="${n(hY)}" r="${n(bandR * 0.28)}" gradientTransform="translate(0 ${n(hY * 0.97)}) scale(1 0.03)" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${light}" stop-opacity="0.22"/>
  <stop offset="0.4" stop-color="${light}" stop-opacity="0.08"/>
  <stop offset="1" stop-color="${light}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="og-wash" cx="${n(bandX)}" cy="${n(hY)}" r="${n(bandR * 1.25)}" gradientTransform="translate(0 ${n(hY * 0.65)}) scale(1 0.35)" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${band}" stop-opacity="0.08"/>
  <stop offset="0.5" stop-color="${band}" stop-opacity="0.02"/>
  <stop offset="1" stop-color="${band}" stop-opacity="0"/>
</radialGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#og-sky)"/>
<rect width="${W}" height="${H}" fill="url(#og-wash)"/>`,
  });
  layers.push(
    starField({
      id: "og-st",
      width: W,
      horizonY: hY * 0.9,
      count: portrait ? 150 : 200,
      tints: [light, keepLightness(mix(light, band, 0.4), 0.78, 0.92)],
      rng: key("stars"),
    })
  );
  // Tall enough for the whole glow (a shorter rect cut it on portrait frames).
  const bandH = Math.max(Math.min(H * 0.1, W * 0.056), bandR * 0.14);
  layers.push({
    elements: `<rect x="0" y="${n(hY - bandH)}" width="${W}" height="${n(bandH)}" fill="url(#og-band)"/>
<rect x="0" y="${n(hY - H * 0.015)}" width="${W}" height="${n(H * 0.015)}" fill="url(#og-core)"/>`,
  });

  // ── Low stratus: thin, irregular, formless layers lit from below ──────────
  // (approved; positions now relative to the band and the horizon).
  {
    const crng = key("stratus");
    const defs: string[] = [];
    const els: string[] = [];
    const specs = [
      { x: 0.08, dy: 0.085, w: 0.34, op: 0.2 },
      { x: -0.1, dy: 0.14, w: 0.22, op: 0.13 },
      { x: 0.3, dy: 0.055, w: 0.26, op: 0.12 },
      { x: 0.14, dy: 0.2, w: 0.3, op: 0.07 },
      { x: 0.56, dy: 0.11, w: 0.2, op: 0.06 },
    ];
    const span = Math.min(W, H * 1.78);
    specs.forEach((s0, k) => {
      const cx = bandX + (s0.x + 0.03 * (crng() - 0.5)) * span;
      const cy = hY - (s0.dy + 0.012 * (crng() - 0.5)) * Math.min(H, W * 0.5625);
      const rx = s0.w * span * 0.6 * (0.85 + 0.3 * crng());
      const ry = Math.min(H, W * 0.5625) * (0.022 + 0.016 * crng());
      const near = Math.exp(-(((cx - bandX) / (span * 0.35)) ** 2));
      const col = mix(horizonSky, band, 0.25 + 0.6 * near);
      const id = `og-cl${k}`;
      defs.push(`<radialGradient id="${id}" cx="${n(cx)}" cy="${n(cy)}" r="${n(rx)}" gradientTransform="translate(0 ${n(cy * (1 - ry / rx))}) scale(1 ${n(ry / rx, 4)})" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${col}" stop-opacity="${n(s0.op * (0.5 + 0.5 * near), 3)}"/>
  <stop offset="0.5" stop-color="${col}" stop-opacity="${n(s0.op * 0.35 * (0.5 + 0.5 * near), 3)}"/>
  <stop offset="1" stop-color="${col}" stop-opacity="0"/>
</radialGradient>`);
      els.push(
        `<rect x="${n(cx - rx)}" y="${n(cy - ry)}" width="${n(rx * 2)}" height="${n(ry * 2)}" fill="url(#${id})"/>`
      );
    });
    layers.push({ defs: defs.join("\n"), elements: els.join("") });
  }

  // ── Headland: a low hazy ridge far right ──────────────────────────────────
  const headTop = new Float32Array(Math.ceil(W) + 1).fill(hY);
  const headZ = 200;
  const headCol = mix(rock, atm.haze, hazeAt(atm, headZ));
  let headland = "";
  {
    const wob = fbm1D(key("headland"), 4);
    const up: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= 60; k++) {
      const t = k / 60;
      const hgt =
        4.6 * Math.sin(Math.PI * Math.min(1, t * 1.3)) ** 0.7 * (1 + 0.16 * wob(t * 9)) +
        0.35 * wob(t * 26 + 40) * smooth(0, 0.1, t);
      const q = project(cam, [55 + 150 * t, Math.max(0, hgt), 235 - 65 * t]);
      up.push(q);
      if (q.x > W * 1.1) break;
    }
    for (let k = 1; k < up.length; k++)
      for (let x = Math.max(0, Math.ceil(up[k - 1].x)); x <= Math.min(W, up[k].x); x++)
        headTop[x] =
          up[k - 1].y + ((up[k].y - up[k - 1].y) * (x - up[k - 1].x)) / (up[k].x - up[k - 1].x);
    const foot = hY + (cam.focal * cam.eye) / headZ;
    headland = `<path d="${smoothPath(up)}V${n(foot)}H${n(up[0].x)}Z" fill="${headCol}"/>`;
  }

  // ── Stacks: ray-cast each column height map into a lightness field ────────
  const lRock = lightness(rock);
  const lSky = lightness(horizonSky);
  const lLit = lightness(litRock);
  const lSheen = lightness(sheen);
  const lHaze = lightness(atm.haze);
  const step = portrait ? 2 : Math.max(2, (3 * W) / 3840);
  const salt = hashStr(`${p.seedId}-${p.harmonyMode}-obsidian-glow-blocks`);
  /** The glow as a mirror sees it: direction → brightness 0…1. */
  const glowAt = (r: V3) => {
    const da = Math.atan2(r[0], r[2]) - az;
    const el = Math.abs(r[1]) / Math.hypot(r[0], r[2]);
    return (
      Math.exp(-((el / 0.3) ** 2)) *
      (0.8 * Math.exp(-((da / 0.3) ** 2)) + 0.3 * Math.exp(-((da / 0.95) ** 2)))
    );
  };

  interface StackImage {
    f: Field;
    cov: Float32Array;
    map: StackMap;
  }
  const images: StackImage[] = STACKS.map((s, si) => {
    const pxPer = cam.focal / s.z;
    const map = buildStack(
      s,
      si,
      key(`stack${si}`),
      [0.5, 0.42, 0.37][si],
      Math.max(0.03, 2.6 / pxPer)
    );
    const weather = valueNoise2D(key(`weather${si}`), 64);
    const bump = valueNoise2D(key(`bump${si}`), 64);
    const zF = s.z - map.extZ;
    const zB = s.z + map.extZ;
    const topH = Math.max(...map.cols.map(c => c.top)) + 0.4;
    const x0 = Math.floor(W / 2 + (cam.focal * (s.x - map.ext - 0.6)) / zF) - 4;
    const x1 = W / 2 + (cam.focal * (s.x + map.ext + 0.6)) / zF + 4;
    const y0 = Math.floor(hY - (cam.focal * (topH - cam.eye)) / zF) - 4;
    const y1 = hY + (cam.focal * cam.eye) / zF + 4;
    const nx = Math.ceil((x1 - x0) / step) + 1;
    const ny = Math.ceil((y1 - y0) / step) + 1;
    const v = new Float32Array(nx * ny);
    const cov = new Float32Array(nx * ny);
    const hz = hazeAt(atm, s.z);
    const dz = map.g * 0.9;

    /** Occlusion of the light at local point (lx, y, lz) toward horizontal direction h. */
    const shadow = (lx: number, y: number, lz: number, h: V3) => {
      let over = -1;
      for (let t = 0.1; t < 7; t += 0.07 + t * 0.05) {
        const ox = lx + h[0] * t;
        const oz = lz + h[2] * t;
        if (Math.abs(ox) > map.ext || Math.abs(oz) > map.extZ) break;
        over = Math.max(over, (map.at(ox, oz) - y - t * tanE) / (0.35 + 0.12 * t));
        if (over > 1) break;
      }
      return 1 - 0.9 * smooth(-0.15, 0.9, over);
    };

    const shadeHit = (wx: number, y: number, wz: number, d: V3): number => {
      const [bx, bz] = map.bend(y);
      const lx = wx - s.x - bx;
      const lz = wz - s.z - bz;
      const id = map.owner(lx, lz);
      const c = map.cols[Math.max(0, id)];
      // Rounded column wall: soft maximum over the bisector planes.
      let nxw = 0;
      let nzw = 0;
      let wsum = 0;
      for (const k of c.near) {
        const o = map.cols[k];
        const ex = o.x - c.x;
        const ez = o.z - c.z;
        const l = Math.hypot(ex, ez);
        const pd = ((lx - c.x) * ex + (lz - c.z) * ez) / l - l / 2;
        const w = Math.exp(pd / 0.012);
        nxw += (w * ex) / l;
        nzw += (w * ez) / l;
        wsum += w;
      }
      const wall: V3 = wsum > 0 ? norm3([nxw, 0, nzw]) : [0, 0, -1];
      // The flank as one mass.
      const [gx, gz] = map.slope(lx, lz);
      const flank = norm3([-gx, 0.9, -gz]);
      // Blocks between cross-joints, each tilted a little.
      const len = 0.55 + 1.1 * hash(id, 1, salt);
      const bq = y / len + hash(id, 2, salt);
      const block = Math.floor(bq);
      const fr = bq - block;
      const joint = Math.min(fr, 1 - fr) * len;
      const tx = hash(id, block * 3 + 10, salt) - 0.5;
      const ty = hash(id, block * 3 + 11, salt) - 0.5;
      const across = lx * 0.8 - lz * 0.6;
      const wear = 0.5 + 0.5 * weather(across * 0.9 + 9, y * 0.55);
      const m = 0.12 + 0.55 * wear ** 1.5;
      const rim = smooth(0.09, 0, c.top - y);
      const b1 = bump(across * 5, y * 2.6) + 0.6 * bump(across * 12 + 5, y * 7);
      const b2 = bump(across * 5 + 31, y * 2.6 + 17) + 0.6 * bump(across * 12 + 40, y * 7 + 9);
      const nrm = norm3([
        wall[0] * (1 - m) + flank[0] * m + 0.34 * tx + 0.13 * b1,
        flank[1] * m + 0.34 * ty + 0.13 * b2 + 0.8 * rim,
        wall[2] * (1 - m) + flank[2] * m - 0.1 * tx,
      ]);
      // Light samples with their own cast shadows.
      const sx = lx + wall[0] * 0.06;
      const sz = lz + wall[2] * 0.06;
      let dif = 0;
      let open = 0;
      for (const l of LIGHTS) {
        const lam = dot3(nrm, l.dir);
        const sh = shadow(sx, y, sz, l.h);
        dif += l.w * Math.max(0, lam) * sh;
        open += l.w * sh;
      }
      // Ambient occlusion: how much rock stands around this point.
      let block8 = 0;
      for (let k = 0; k < 8; k++) {
        const th = (k * Math.PI) / 4;
        if (map.at(sx + 0.34 * Math.cos(th), sz + 0.34 * Math.sin(th)) > y + 0.1) block8++;
      }
      const ao = 1 - 0.75 * smooth(3.5, 8, block8);
      const crack = 1 - 0.55 * smooth(0.05, 0.005, joint) * wear;
      // Sky dome: the glow's half of the sky is brighter, zenith is dark.
      const side = (1 + dot3(nrm, Lh)) / 2;
      const amb = (0.16 + 0.95 * side ** 1.7 + 0.22 * Math.max(0, nrm[1])) * ao * crack;
      // Glass: the glow mirrored in this normal.
      const cos = Math.max(0, -dot3(d, nrm));
      const dn = 2 * dot3(d, nrm);
      const refl: V3 = [d[0] - dn * nrm[0], d[1] - dn * nrm[1], d[2] - dn * nrm[2]];
      const wet = smooth(0.7, 0.05, y);
      const gloss = (0.05 + 0.95 * (1 - cos) ** 4) * glowAt(refl) * open * crack;
      const lit = 1 - Math.exp(-3.1 * dif * crack * (1 - 0.35 * wet));
      let L0 = lRock + 0.62 * (lSky - lRock) * amb * (1 - 0.4 * wet);
      L0 += (lLit - lRock) * lit;
      L0 += (lSheen - L0) * Math.min(0.85, gloss * (2.6 + 1.4 * wet));
      return L0 + (lHaze - L0) * hz;
    };

    const cast = (sx: number, sy: number): number => {
      const kx = (sx - W / 2) / cam.focal;
      const ky = (hY - sy) / cam.focal;
      for (let z = zF; z < zB; z += dz) {
        const y = cam.eye + ky * z;
        if (y < 0) return -1;
        if (y > topH) return -1;
        const [bx, bz] = map.bend(y);
        if (y > map.bound(kx * z - s.x - bx, z - s.z - bz)) {
          z += 0.2;
          continue;
        }
        if (y > map.at(kx * z - s.x - bx, z - s.z - bz)) continue;
        // Refine the entry point.
        let a = z - dz;
        let b = z;
        for (let k = 0; k < 4; k++) {
          const mz = (a + b) / 2;
          if (cam.eye + ky * mz > map.at(kx * mz - s.x - bx, mz - s.z - bz)) a = mz;
          else b = mz;
        }
        return shadeHit(kx * b, cam.eye + ky * b, b, norm3([kx, ky, 1]));
      }
      return -1;
    };
    // One ray per node, then 2 × 2 where it differs from a neighbour: smooth
    // outlines and block edges.
    const probe = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) probe[j * nx + i] = cast(x0 + i * step, y0 + j * step);
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        const own = probe[j * nx + i];
        let edge = false;
        for (let b = Math.max(0, j - 1); b <= Math.min(ny - 1, j + 1) && !edge; b++)
          for (let a = Math.max(0, i - 1); a <= Math.min(nx - 1, i + 1) && !edge; a++)
            edge = Math.abs(probe[b * nx + a] - own) > 0.02;
        let sum = 0;
        let hit = 0;
        for (let k = 0; k < (edge ? 4 : 0); k++) {
          const l = cast(
            x0 + (i + (k & 1 ? 0.25 : -0.25)) * step,
            y0 + (j + (k & 2 ? 0.25 : -0.25)) * step
          );
          if (l >= 0) {
            sum += l;
            hit++;
          }
        }
        cov[j * nx + i] = edge ? hit / 4 : own >= 0 ? 1 : 0;
        v[j * nx + i] = edge ? (hit ? sum / hit : -1) : own;
      }
    // Carry the tones two nodes past the outline; the outline itself clips them.
    for (let pass = 0; pass < 2; pass++) {
      const src = v.slice();
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          if (src[j * nx + i] >= 0) continue;
          let sum = 0;
          let cnt = 0;
          for (let b = -1; b <= 1; b++)
            for (let a = -1; a <= 1; a++) {
              if (i + a < 0 || j + b < 0 || i + a >= nx || j + b >= ny) continue;
              const q = src[(j + b) * nx + i + a];
              if (q >= 0) {
                sum += q;
                cnt++;
              }
            }
          if (cnt) v[j * nx + i] = sum / cnt;
        }
    }
    return { f: { v, nx, ny, x0, y0, dx: step, dy: step }, cov, map };
  });

  // ── The sea: sky, headland and stacks mirrored in the wave slopes ─────────
  {
    const wrng = key("waves");
    // Slope spectrum: wavelength (m), rms slope, crest stretch, heading.
    const waves = [
      { l: 2.6, a: 0.008, st: 2.6, th: 0.1 },
      { l: 1.2, a: 0.013, st: 2.4, th: -0.16 },
      { l: 0.6, a: 0.036, st: 2.2, th: 0.24 },
      { l: 0.3, a: 0.046, st: 2, th: -0.3 },
      { l: 0.15, a: 0.042, st: 1.8, th: 0.12 },
    ].map(w => ({
      ...w,
      c: Math.cos(w.th),
      s: Math.sin(w.th),
      nz: valueNoise2D(wrng, 64),
      nx: valueNoise2D(wrng, 64),
    }));
    const wind = valueNoise2D(wrng, 64);
    const rag = valueNoise2D(wrng, 64);
    const rag2 = valueNoise2D(wrng, 64);
    const surf = valueNoise2D(wrng, 64);
    const cube = (l: number) => l * l * l;
    const lLow = cube(lightness(waterLow));
    const lBand = lightness(band);
    const lLight = lightness(light);
    const lHead = cube(lightness(headCol));
    const skyLut = Float32Array.from({ length: 257 }, (_, i) => lightness(skyAt(i / 256)));
    const falloff = (stops: Array<[number, number]>, r: number) => {
      for (let i = 1; i < stops.length; i++)
        if (r <= stops[i][0]) {
          const f0 = (r - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
          return stops[i - 1][1] + (stops[i][1] - stops[i - 1][1]) * f0;
        }
      return 0;
    };
    /** Sky light (cubed lightness ≈ linear) at screen point (sx, sy) above the horizon. */
    const skyLight = (sx: number, sy: number) => {
      const xi = Math.round(sx);
      if (xi >= 0 && xi <= W && sy > headTop[xi]) return lHead;
      let l = skyLut[Math.max(0, Math.min(256, Math.round((sy / H) * 256)))];
      const dx = (sx - bandX) / bandR;
      const dy = (hY - sy) / bandR;
      const r1 = Math.hypot(dx, dy / 0.14);
      if (r1 < 1)
        l +=
          (lBand - l) *
          falloff(
            [
              [0, 0.55],
              [0.25, 0.3],
              [0.55, 0.08],
              [1, 0],
            ],
            r1
          );
      // The core is brighter than paper white can show; its mirror image keeps that energy.
      const r2 = Math.hypot(dx / 0.2, dy / 0.036);
      return cube(l) + 1.25 * cube(lLight) * Math.exp(-r2 * r2);
    };
    const STR = 15;
    const quant = (q: number) => Math.log(q / (1 - q)) / 1.814; // ≈ normal quantile
    const dxC = Math.max(4, (8 * W) / 3840);
    const dyC = portrait ? 3 : Math.max(2.5, (4 * W) / 3840);
    const nx = Math.ceil(W / dxC) + 1;
    const ny = Math.ceil((H - hY) / dyC) + 1;
    const v = new Float32Array(nx * ny);
    for (let j = 0; j < ny; j++) {
      const sy = hY + Math.max(0.4, j) * dyC;
      const z = (cam.focal * cam.eye) / (sy - hY);
      const foot = (z * z * dyC) / (cam.focal * cam.eye);
      for (let i = 0; i < nx; i++) {
        const sx = i * dxC;
        const X = ((sx - W / 2) * z) / cam.focal;
        // Cat's paws: slow patches of calmer and rougher water.
        const gust = 0.75 + 0.45 * wind(X / 9 + 4, z / 13) + 0.25 * wind(X / 3.1 + 20, z / 4.7);
        let gz = 0;
        let gxx = 0;
        // Capillary ripples no frame resolves: without them near facets mirror
        // the glow as closed rings.
        let rest = 0.056 ** 2;
        for (const w of waves) {
          const k = smooth(1.6, 4.5, w.l / foot);
          if (k > 0) {
            const px = (X * w.c - z * w.s) / (w.l * w.st);
            const pz = (X * w.s + z * w.c) / w.l;
            gz += 2.4 * w.a * k * w.nz(px, pz);
            gxx += 1.3 * w.a * k * w.nx(px, pz);
          }
          rest += w.a * w.a * (1 - k * k);
        }
        // Surf: disturbed water and thin froth where rock stands close.
        let froth = 0;
        for (const im of images) {
          const { map } = im;
          const lx = X - map.s.x;
          const lz = z - map.s.z;
          if (Math.abs(lx) > map.ext + 1.2 || Math.abs(lz) > map.extZ + 1.2) continue;
          let near = 0;
          for (let k = 0; k < 12; k++) {
            const th = (k * Math.PI) / 6;
            const rr = k & 1 ? 0.45 : 1.15;
            if (map.at(lx + rr * Math.cos(th), lz + rr * Math.sin(th)) > 0) near++;
          }
          froth = Math.max(froth, near / 12);
        }
        gz *= gust;
        gxx *= gust;
        const sig = Math.sqrt(rest) * 0.62 * gust + 0.05 * froth;
        const r = Math.hypot(X, cam.eye, z);
        const d: V3 = [X / r, -cam.eye / r, z / r];
        // Unresolved ripples: stratified slopes, shifted by a ripple-shaped noise.
        const o1 = 0.5 + 0.49 * rag(sx / (dxC * 5.5), (sy - hY) / (dyC * 1.6));
        const o2 = 0.5 + 0.49 * rag2(sx / (dxC * 4), (sy - hY) / (dyC * 1.8));
        let e = 0;
        for (let k = 0; k < STR; k++) {
          const sz = gz + sig * quant((k + o1) / STR);
          const sX = gxx + 0.7 * sig * quant((((k * 4) % STR) + o2) / STR);
          const nl = Math.hypot(sX, 1, sz);
          const dn = (-d[0] * sX + d[1] - d[2] * sz) / nl;
          const rx = d[0] + (2 * dn * sX) / nl;
          const ry = Math.abs(d[1] - (2 * dn) / nl);
          const rz = Math.max(1e-3, d[2] + (2 * dn * sz) / nl);
          const F = 0.94 * fresnel(Math.max(0.01, -dn));
          let env = -1;
          for (let q = images.length - 1; q >= 0 && env < 0; q--) {
            const im = images[q];
            const zs = im.map.s.z - 0.45 * im.map.s.rz;
            if (zs <= z) continue;
            const hx = X + (rx / rz) * (zs - z);
            const hy = (ry / rz) * (zs - z);
            const fi = Math.round((W / 2 + (cam.focal * hx) / zs - im.f.x0) / step);
            const fj = Math.round((hY + (cam.focal * (cam.eye - hy)) / zs - im.f.y0) / step);
            if (fi < 0 || fj < 0 || fi >= im.f.nx || fj >= im.f.ny) continue;
            const id = fj * im.f.nx + fi;
            if (im.cov[id] > 0.5) env = cube(im.f.v[id]);
          }
          if (env < 0) env = skyLight(W / 2 + (cam.focal * rx) / rz, hY - (cam.focal * ry) / rz);
          e += F * env + (1 - F) * lLow;
        }
        let l = Math.cbrt(e / STR);
        if (froth > 0) {
          const q = surf(X * 1.6, z * 0.9) + 0.6 * surf(X * 4.3 + 9, z * 2.4);
          l += 0.2 * smooth(0.03, 0.5, froth) * smooth(-0.2, 0.9, q);
        }
        v[j * nx + i] = l;
      }
    }
    const f: Field = { v, nx, ny, x0: 0, y0: hY, dx: dxC, dy: dyC };
    let lo = 1;
    let hi = 0;
    for (const l of v) {
      lo = Math.min(lo, l);
      hi = Math.max(hi, l);
    }
    const colour = rampByLightness([shade(waterLow, 0.6), waterLow, horizonSky, band, light]);
    layers.push({
      defs: "",
      elements: `<rect x="0" y="${n(hY)}" width="${W}" height="${n(H - hY)}" fill="${colour(lo)}"/>
<g id="og-sea" transform="scale(.5)">${isobands(f, toneSteps(lo + 0.004, hi, 0.0085), colour, 0.4, dxC * dyC * 1.5)}</g>`,
    });
  }
  layers.push({ elements: headland });

  // ── Paint the stacks, far to near ─────────────────────────────────────────
  {
    const rockRamp = rampByLightness([rock, horizonSky, litRock, sheen]);
    const defs: string[] = [];
    const els = images.map((im, si) => {
      const outline = contour({ ...im.f, v: im.cov }, 0.49, 0.25, 12);
      let lo = 1;
      let hi = 0;
      for (const l of im.f.v)
        if (l >= 0) {
          lo = Math.min(lo, l);
          hi = Math.max(hi, l);
        }
      defs.push(`<clipPath id="og-sc${si}"><path d="${outline}"/></clipPath>`);
      return `<path d="${outline}" fill="${rockRamp(lo)}"/><g clip-path="url(#og-sc${si})">${isobands(im.f, toneSteps(lo + 0.004, hi, 0.0095), rockRamp, 0.35, step * step * 1.2)}</g>`;
    });
    layers.push({
      defs: defs.join(""),
      elements: `<g id="og-stacks" transform="scale(.5)">${els.join("")}</g>`,
    });
  }

  layers.push(grainBrick("og-grain", W, H, light, 0.035));
  return mergeBricks(layers);
}

export function composeObsidianGlow(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(obsidianGlowMotif(p), p);
}
