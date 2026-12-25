/**
 * NebulaNight — the Milky Way over a dark plain, built on the celestial sphere.
 *
 * Concept: one broad river of light climbs out of the horizon. The galactic
 * core sits a few degrees up, right of the text pill, so the ground cuts its
 * lower lobes and it reads as a bulge of the band, not a closed oval. What
 * looks like mist resolves into a crowd of ~50,000 faint stars whose density
 * follows the band's own light; the Great Rift and its side branches fray
 * through it as fractal dust. A still pond on the plain holds a dim, upside-
 * down piece of the core, and three trees on the right give the sky its scale.
 * The quiet sky is the point: no moon, no meteor, no cabin.
 *
 * World: the sky is a sphere at infinity. The band is a galactic frame — the
 * core direction C, the band tangent T and the galactic pole P — placed in the
 * horizon frame, so every puff of light, every dust lane and every star has a
 * true direction (l, b). Brightness is a model on the sphere: a Gaussian disc
 * whose scale height and brightness wander slowly with l, a bulge around
 * l = 0, clumped star clouds from 2-D noise, and a dust transmission field.
 * The ground is a near-flat height field (swells 0.1–0.6, a very low far
 * ridge from z 180 to 400), rendered with `terrainSlices`.
 *
 * Camera: eye 1.7. The sky goes through a cylindrical (panorama) lens —
 * x ∝ azimuth, y Mercator in altitude (conformal) — which turns the great circle into the
 * gentle arc of a photographic panorama; the ground goes through the pinhole
 * `project` of scene3d. Both share the horizon line and the focal length,
 * and the ground is so flat that the two lenses cannot be told apart there.
 * Horizon 0.86 / 0.85 / 0.85 (monitor / tablet / mobile), focal 0.9 H on the
 * landscape frames and W / 1.5 on mobile. Per platform only the heading and
 * the time of night differ: the core always lands at 0.39–0.40 W, and the
 * band is steeper in the portrait frame, so it climbs up the phone.
 *
 * Light: no directional light in the sky. Band and stars are dimmed by the
 * airmass of their own ray, T = e^(−k(X−1)) with the Kasten–Young X(alt),
 * and warm slightly toward the horizon — the extinction is derived, not
 * painted. The sky background is airglow: van Rhijn brightening toward the
 * horizon times the same extinction, plus a few irregular pools. The plain is
 * lit only by the sky: faces turned toward the core take a little more light.
 *
 * Atmosphere: haze = airglow, visibility 300, max 0.3 — the far ridge stays a
 * darker silhouette than the sky behind it.
 *
 * Band raster (review 3D1-01): the band is ~2,100 soft gradient puffs, up to
 * ~98 deep at the core. Chromium dithers each gradient with the same
 * screen-aligned 2 px checker, so the stack summed into a regular half-tone
 * hatch (hf std 6.08 at 6x vs ~1 for the open sky). The whole puff group sits
 * under one feGaussianBlur of σ = 8 user units, region-restricted to the sky:
 * that is ≥ 1 device px even on the 1/6-scale thumbnails, which removes the
 * checker, and it leaves the colour means unchanged. Stars, star-dust and
 * dust lanes are separate layers and stay sharp. Cutting the puff count far
 * enough instead (≈8×) made the band blotchy, and low-alpha flat fills shifted
 * its hue in 8-bit, so the blur is the chosen fix. Renderers that drop
 * filters show the band unblurred (and, if they do not dither, unhatched).
 *
 * Star budget: faint stars are zero-length round-cap subpaths binned into a few
 * dozen paths (DotSheet, ~14 bytes each); only the ~200 brightest are elements.
 * Fluxes follow power laws (field N(>f) ∝ f^−1.25), tints a stellar mix.
 *
 * Personal touch: the pond that keeps a little of the core's light, and a few
 * emission patches (one with a teal heart) small enough to be found, not seen.
 */
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import { type Camera, project, terrainSlices, type V3, valueNoise2D } from "./scene3d.js";
import {
  fbm1D,
  grainBrick,
  keepLightness,
  lightness,
  mix,
  n,
  rngFrom,
  shade,
  smoothPath,
  tone,
} from "./shared.js";

const DEG = Math.PI / 180;
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const smooth = (e0: number, e1: number, x: number) => {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
};
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const scale = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: V3): V3 => scale(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
/** Direction from azimuth (right of the view axis) and altitude, radians. */
const dirOf = (az: number, alt: number): V3 => [
  Math.cos(alt) * Math.sin(az),
  Math.sin(alt),
  Math.cos(alt) * Math.cos(az),
];

/** Box–Muller normal sample from a private stream. */
function gauss(rng: () => number): number {
  const u = Math.max(1e-6, rng());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rng());
}

/** Kasten–Young relative airmass for an altitude in degrees (clamped at the horizon). */
function airmass(altDeg: number): number {
  const a = Math.max(0, altDeg);
  return 1 / (Math.sin(a * DEG) + 0.50572 * (a + 6.07995) ** -1.6364);
}

/** A unit-circle puff gradient: soft Gaussian-like falloff, no rim. */
function puffGrad(id: string, color: string): string {
  return `<radialGradient id="${id}g">
  <stop offset="0" stop-color="${color}"/>
  <stop offset=".25" stop-color="${color}" stop-opacity=".78"/>
  <stop offset=".5" stop-color="${color}" stop-opacity=".37"/>
  <stop offset=".75" stop-color="${color}" stop-opacity=".1"/>
  <stop offset="1" stop-color="${color}" stop-opacity="0"/>
</radialGradient>
<circle id="${id}" r="1" fill="url(#${id}g)"/>`;
}

/**
 * Many round dots as a few paths: a zero-length subpath with round caps draws
 * a disc, so a star costs ~14 bytes and no element of its own. Dots are binned
 * by colour, diameter and opacity; each bin is one `<path>`.
 */
class DotSheet {
  private bins = new Map<string, string[]>();
  constructor(
    private wStep: number,
    private oStep: number
  ) {}
  add(x: number, y: number, r: number, col: string, op: number) {
    const w = Math.max(1, Math.round((2 * r) / this.wStep)) * this.wStep;
    const o = Math.max(1, Math.round(op / this.oStep)) * this.oStep;
    const k = `${col}|${n(w, 2)}|${n(Math.min(1, o), 2)}`;
    const d = `M${n(x)} ${n(y)}h0`;
    const list = this.bins.get(k);
    if (list) list.push(d);
    else this.bins.set(k, [d]);
  }
  toString() {
    return [...this.bins]
      .map(([k, list]) => {
        const [col, w, o] = k.split("|");
        return `<path d="${list.join("")}" stroke="${col}" stroke-width="${w}"${o === "1" ? "" : ` opacity="${o}"`}/>`;
      })
      .join("");
  }
}

/** Per-platform camera: horizon, focal, core position and band ascent at the core. */
function cameraFor(p: BrickParams) {
  const { width: W, height: H } = p.viewBox;
  const portrait = H > W;
  if (portrait) return { horizon: 0.85, focal: W / 1.5, coreX: 0.4, ascent: 86 };
  if (W / H < 1.5) return { horizon: 0.85, focal: 0.9 * H, coreX: 0.4, ascent: 50 };
  return { horizon: 0.86, focal: 0.9 * H, coreX: 0.39, ascent: 48 };
}

export function nebulaNightMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-nebula-night-${part}`);
  // Point sizes (px) follow the frame's long edge, so a star is a point on
  // every platform.
  const px = Math.max(W, H) / 3840;

  // ── Value plan. Hue follows the palette; lightness is guarded per role so
  //    the core stays the brightest diffuse light and the plain stays black.
  const bgL = lightness(c.bg);
  const night = shade(c.bg, 0.7); // zenith
  const bandCool = keepLightness(tone(mix(c.variables, c.accent, 0.45), 0.4), 0.76, 0.86);
  const core = keepLightness(tone(c.types, 0.38), 0.8, 0.88);
  // Emission patches: hydrogen (the pink role) and, once, oxygen (the teal role).
  const hydrogen = keepLightness(tone(c.constants, 0.75), 0.58, 0.7);
  const oxygen = keepLightness(tone(c.keywords, 0.75), 0.58, 0.7);
  const starTint = keepLightness(mix(bandCool, core, 0.25), 0.88, 0.97);
  const airglow = keepLightness(mix(c.bg, bandCool, 0.12), bgL + 0.035, bgL + 0.07);
  const glowTint = keepLightness(mix(airglow, bandCool, 0.35), bgL + 0.05, bgL + 0.11);
  // Band colour ramp, cool disc (0) → warm core (1).
  const ramp = [0, 0.25, 0.5, 0.75, 1].map(t => mix(bandCool, core, t));
  // Ground: sky-lit only; far ground fades into the airglow, never past it.
  const groundShadow = keepLightness(shade(c.bg, 0.55), bgL * 0.45, bgL * 0.6);
  const groundLit = keepLightness(mix(c.bg, ramp[2], 0.14), bgL * 0.85, bgL * 1.05);
  const groundHaze = keepLightness(mix(c.bg, airglow, 0.5), bgL * 0.95, bgL + 0.025);

  // ── Camera and sky lens ─────────────────────────────────────────────────────
  const cf = cameraFor(p);
  const f = cf.focal;
  const horizonY = cf.horizon * H;
  const cam: Camera = { W, H, horizon: cf.horizon, eye: 1.7, focal: f };
  /** Cylindrical panorama lens: x ∝ azimuth, y ∝ tan(altitude). */
  const sky = (d: V3) => {
    const az = Math.atan2(d[0], d[2]);
    const alt = Math.asin(Math.max(-1, Math.min(1, d[1])));
    return {
      x: W * 0.5 + f * az,
      // Mercator in altitude: conformal, so a small sky disc stays round
      // (only scaled by sec(alt)) instead of smearing into vertical streaks.
      y: horizonY - f * Math.asinh(Math.tan(Math.min(alt, 84 * DEG))),
      alt: alt / DEG,
    };
  };
  /** Altitude (deg) of the ray through screen row y. */
  const altAtY = (y: number) => Math.atan(Math.sinh((horizonY - y) / f)) / DEG;
  const yAtAlt = (altDeg: number) => horizonY - f * Math.asinh(Math.tan(altDeg * DEG));
  const azMin = -W / 2 / f;
  const azMax = W / 2 / f;
  const altTop = altAtY(0);

  // ── Airmass extinction (stars and band) and the airglow profile (sky) ───────
  const K_EXT = 0.1;
  const tAir = (altDeg: number) => (altDeg < -1 ? 0 : Math.exp(-K_EXT * (airmass(altDeg) - 1)));
  // van Rhijn: a thin emitting shell at 90 km is seen through a longer path
  // near the horizon; the scattering loss is smaller than for point sources.
  const vanRhijn = (altDeg: number) => {
    const r = 6371 / (6371 + 90);
    const ca = Math.cos(Math.max(0, altDeg) * DEG);
    return 1 / Math.sqrt(1 - r * r * ca * ca);
  };
  const glowRaw = (altDeg: number) => vanRhijn(altDeg) * Math.exp(-0.012 * (airmass(altDeg) - 1));
  let glowMax = 0;
  for (let a = 0; a <= 40; a += 0.5) glowMax = Math.max(glowMax, glowRaw(a));
  const glowAt = (altDeg: number) => (glowRaw(altDeg) - 1) / (glowMax - 1); // 0 zenith … 1 peak
  const skyAt = (altDeg: number) => {
    const g = clamp01(glowAt(altDeg));
    return mix(mix(night, c.bg, clamp01(g * 0.9)), airglow, g ** 2.6);
  };

  // ── Galactic frame on the sphere ────────────────────────────────────────────
  const azC = (cf.coreX - 0.5) * (W / f);
  const altC = 5 * DEG;
  const C = dirOf(azC, altC);
  const east: V3 = [Math.cos(azC), 0, -Math.sin(azC)];
  const up: V3 = [-Math.sin(altC) * Math.sin(azC), Math.cos(altC), -Math.sin(altC) * Math.cos(azC)];
  const T = unit(add(scale(east, Math.cos(cf.ascent * DEG)), up, Math.sin(cf.ascent * DEG)));
  const P = unit(cross(C, T));
  /** Direction of galactic (l, b) in degrees. */
  const galDir = (l: number, b: number): V3 => {
    const cl = Math.cos(l * DEG);
    const sl = Math.sin(l * DEG);
    const cb = Math.cos(b * DEG);
    return unit(add(scale(add(scale(C, cl), T, sl), cb), P, Math.sin(b * DEG)));
  };

  // ── Band model in (l, b), degrees ──────────────────────────────────────────
  const bandRng = key("band");
  const warp = fbm1D(bandRng, 3);
  const heightN = fbm1D(bandRng, 3);
  const brightN = fbm1D(bandRng, 3);
  const cloudN = valueNoise2D(bandRng, 64);
  const cloudN2 = valueNoise2D(bandRng, 64);
  /** Centre line: a slow warp of a degree or so, so the band is never ruler-straight. */
  const b0 = (l: number) => 1.1 * warp(l / 24 + 3) + 0.6 * smooth(-10, 10, l);
  const sigma = (l: number) =>
    (4.4 + 1.3 * heightN(l / 20 + 7)) * (1 + 0.3 * Math.exp(-((l / 20) ** 2)));
  const clumps = (l: number, b: number) => {
    const v = 0.5 + 0.35 * cloudN(l / 7 + 11, b / 3.5 + 5) + 0.15 * cloudN2(l / 2.6, b / 1.6);
    return clamp01(v) ** 1.5;
  };
  const disc = (l: number, b: number) => {
    const d = (b - b0(l)) / sigma(l);
    const amp = (0.55 + 0.45 * Math.exp(-((l / 38) ** 2))) * (0.8 + 0.3 * brightN(l / 15 + 2));
    // Gaussian body plus a faint exponential wing (the unresolved outer glow).
    return amp * (Math.exp(-0.5 * d * d) + 0.18 * Math.exp(-Math.abs(d) / 1.6));
  };
  const bulge = (l: number, b: number) =>
    2.1 * Math.exp(-0.5 * ((l / 7.5) ** 2 + ((b - b0(0) + 0.6) / 5.2) ** 2));
  // Star clouds: compact, brighter condensations of the disc, crowded near the
  // bulge (l, offset from the centre line, radii in degrees, strength).
  const starClouds: Array<[number, number, number, number, number]> = [
    [3.5, -3.1, 3.4, 1.7, 0.85],
    [9.5, 2.7, 2.6, 1.3, 0.5],
    [13, -2.2, 1.7, 1, 0.7],
    [19.5, -2.6, 3, 1.3, 0.5],
    [27, -3, 2.8, 1.5, 0.75],
    [33, 2.4, 3.4, 1.2, 0.35],
    [47, -2.6, 4.2, 1.5, 0.4],
    [62, 1.4, 4.6, 1.7, 0.45],
  ];
  const clouds = (l: number, b: number) => {
    let s = 0;
    for (const [cl, cb, rl, rb, k] of starClouds) {
      const u = (l - cl) / rl;
      if (Math.abs(u) > 3) continue;
      const v = (b - b0(l) - cb) / rb;
      s += k * Math.exp(-0.5 * (u * u + v * v)) * (0.7 + 0.6 * cloudN2(l / 1.1 + 30, b / 0.8));
    }
    return s;
  };

  // Dust: formless volumes with fractal edges, never drawn lines. A smooth
  // potential says where dust gathers (the Great Rift, side branches leaving
  // it at an angle, two detached patches); four octaves of domain-warped 2-D
  // noise decide where that potential condenses, so the lanes fray, split and
  // leave islands at every scale. Everything is a transmission on band light.
  interface Lane {
    l0: number;
    l1: number;
    bA: number; // offset from the centre line at l0, in degrees
    bB: number; // … and at l1
    w: number; // half-thickness, degrees
    k: number; // strength
    ph: number;
  }
  const lanes: Lane[] = [
    // The Great Rift: leaves the bulge above the centre line and crosses the
    // band slowly, so it never runs parallel to the band's edges.
    { l0: -6, l1: 56, bA: 1.9, bB: -1.2, w: 0.95, k: 1, ph: 3 },
    // Its second strand: the rift splits, and starlight shows between the two.
    { l0: 7, l1: 40, bA: 3, bB: 1.1, w: 0.55, k: 0.75, ph: 97 },
    // Side branches: tongues that leave the rift and fade out across the band.
    { l0: -9, l1: 3, bA: 7.4, bB: 2.2, w: 0.8, k: 0.8, ph: 17 },
    { l0: 5, l1: 13, bA: 1.6, bB: 6.4, w: 0.7, k: 0.72, ph: 53 },
    { l0: 6, l1: 17, bA: 0.8, bB: -3.9, w: 0.5, k: 0.62, ph: 61 },
    { l0: 21, l1: 33, bA: 1.2, bB: 5, w: 0.75, k: 0.66, ph: 71 },
    { l0: 34, l1: 46, bA: 0.2, bB: -4.2, w: 0.6, k: 0.6, ph: 83 },
    // Detached patches further up, on alternating sides.
    { l0: 57, l1: 71, bA: -2.8, bB: -0.6, w: 0.9, k: 0.62, ph: 29 },
    { l0: 76, l1: 92, bA: 2.4, bB: 0.4, w: 0.8, k: 0.55, ph: 41 },
  ];
  const dRng = key("dust");
  const gate = fbm1D(dRng, 3);
  const girth = fbm1D(dRng, 3);
  const dn = Array.from({ length: 6 }, () => valueNoise2D(dRng, 64));
  const dustAt = (l: number, b: number) => {
    const bc = b - b0(l);
    if (Math.abs(bc) > 11) return 0;
    // Domain warp: bends the noise so its features are curls, not cells.
    const wl = l + 1.5 * dn[0](l / 4.2 + 3, bc / 3 + 9);
    const wb = bc + 0.95 * dn[1](l / 3.4 + 21, bc / 2.4 + 2);
    let pot = 0;
    for (const ln of lanes) {
      if (wl < ln.l0 - 2 || wl > ln.l1 + 2) continue;
      const t = (wl - ln.l0) / (ln.l1 - ln.l0);
      const taper = smooth(-0.06, 0.2, t) * smooth(1.06, 0.6, t);
      const centre = ln.bA + (ln.bB - ln.bA) * t + 0.6 * gate(wl / 6 + ln.ph);
      const w = ln.w * (0.4 + 1.1 * (0.5 + 0.5 * girth(wl / 5 + ln.ph)));
      const dd = (wb - centre) / w;
      pot = Math.max(pot, ln.k * taper * Math.exp(-0.5 * dd * dd));
    }
    // Fractal detail, stretched along the plane (differential rotation).
    let fr = 0;
    let amp = 0.5;
    let fq = 1;
    for (let o = 0; o < 4; o++) {
      fr += amp * dn[2 + o](wl * fq * 0.42 + o * 7, wb * fq * 0.72 + o * 13);
      amp *= 0.6;
      fq *= 2.1;
    }
    // Thin connecting filaments: the crests of one warped octave.
    const fil = (1 - Math.abs(dn[2](wl / 2.6 + 40, wb / 1.7 + 8))) ** 5;
    const inBand = Math.exp(-0.5 * (bc / (1.15 * sigma(l))) ** 2);
    const v = pot * (0.84 + 1.5 * fr) + 0.36 * fr * inBand + 0.34 * fil * inBand * (0.35 + pot);
    return smooth(0.1, 1.02, v);
  };
  const tDust = (l: number, b: number) => 1 - 0.9 * dustAt(l, b);
  /** Band emission before the atmosphere (dust included) and its warm share. */
  const emission = (l: number, b: number) => {
    const dc = disc(l, b) * (0.45 + 1.1 * clumps(l, b)) + clouds(l, b);
    const bu = bulge(l, b);
    return { I: (dc + bu) * tDust(l, b), raw: dc + bu, warm: bu / (dc + bu + 1e-6) };
  };

  // Local screen frame of a direction: the projected centre and the screen
  // vectors (px per radian) along l and along b. A unit circle mapped through
  // this affine frame is the true projected shape of a small sky disc.
  const frameAt = (l: number, b: number) => {
    const d = galDir(l, b);
    const q = sky(d);
    const eps = 0.002;
    const ql = sky(galDir(l + eps / DEG, b));
    const qb = sky(galDir(l, b + eps / DEG));
    return {
      q,
      ul: { x: (ql.x - q.x) / eps, y: (ql.y - q.y) / eps },
      ub: { x: (qb.x - q.x) / eps, y: (qb.y - q.y) / eps },
    };
  };
  /** `<use>` of a unit puff as an ellipse on the sphere (radii in degrees). */
  const puff = (
    ref: string,
    l: number,
    b: number,
    rl: number,
    rb: number,
    rot: number,
    op: number
  ): string => {
    const { q, ul, ub } = frameAt(l, b);
    const cr = Math.cos(rot);
    const sr = Math.sin(rot);
    const A = { x: (ul.x * cr + ub.x * sr) * rl * DEG, y: (ul.y * cr + ub.y * sr) * rl * DEG };
    const B = { x: (-ul.x * sr + ub.x * cr) * rb * DEG, y: (-ul.y * sr + ub.y * cr) * rb * DEG };
    const R = Math.max(Math.hypot(A.x, A.y), Math.hypot(B.x, B.y));
    if (q.x < -R || q.x > W + R || q.y < -R || q.y > horizonY + R) return "";
    return `<use href="#${ref}" transform="matrix(${n(A.x)} ${n(A.y)} ${n(B.x)} ${n(B.y)} ${n(q.x)} ${n(q.y)})" opacity="${n(Math.min(1, op), 3)}"/>`;
  };

  // Sky window in galactic longitude: sample a margin around what the frame sees.
  const L_MIN = -40;
  const L_MAX = 115;

  const layers: BrickOutput[] = [];

  // ── Sky: airglow profile from the formula, sampled at fixed altitudes ───────
  const alts = [0, 0.5, 1, 2, 3, 4.5, 6, 8, 11, 15, 20, 27, 35, 45, 58, 72, 80].filter(
    a => a <= altTop + 8
  );
  const stops = alts
    .map(a => ({ off: clamp01(yAtAlt(a) / H), col: skyAt(a) }))
    .sort((a, b) => a.off - b.off);
  layers.push({
    defs: `<linearGradient id="na-sky" x1="0" y1="0" x2="0" y2="${H}" gradientUnits="userSpaceOnUse">
${stops.map(s => `  <stop offset="${n(s.off, 4)}" stop-color="${s.col}"/>`).join("\n")}
  <stop offset="1" stop-color="${skyAt(0)}"/>
</linearGradient>
<radialGradient id="na-pool">
  <stop offset="0" stop-color="${glowTint}" stop-opacity="1"/>
  <stop offset=".45" stop-color="${glowTint}" stop-opacity=".45"/>
  <stop offset=".78" stop-color="${glowTint}" stop-opacity=".1"/>
  <stop offset="1" stop-color="${glowTint}" stop-opacity="0"/>
</radialGradient>
${ramp.map((col, i) => puffGrad(`na-b${i}`, col)).join("\n")}
${puffGrad("na-h", hydrogen)}
${puffGrad("na-o", oxygen)}`,
    elements: `<rect width="${W}" height="${H}" fill="url(#na-sky)"/>`,
  });

  // Airglow pools: three irregular, edge-free pools on the horizon, unequal in
  // reach and strength (azimuth-fixed, so they belong to the sky, not the frame).
  const agRng = key("airglow");
  const pools = [
    [-0.55, 26, 3.2, 0.42],
    [0.05, 18, 2.2, 0.22],
    [0.6, 22, 2.8, 0.32],
  ].map(([az, rx, ry, op]) => {
    const x = W * 0.5 + f * (az + (agRng() - 0.5) * 0.12);
    const rxp = f * rx * DEG * (0.85 + 0.3 * agRng());
    const ryp = f * ry * DEG * (0.85 + 0.3 * agRng());
    return `<ellipse cx="${n(x)}" cy="${n(horizonY)}" rx="${n(rxp)}" ry="${n(ryp)}" fill="url(#na-pool)" opacity="${n(op * (0.9 + 0.2 * agRng()), 3)}"/>`;
  });
  layers.push({ elements: `<g>${pools.join("")}</g>` });

  // ── Band light: puffs on the sphere at four scales ─────────────────────────
  // Each level places its puffs with a probability ∝ the model's emission (so
  // density carries the brightness and the clumps), and dims each by the
  // airmass of its own ray. Colour comes from the warm share: the bulge, and
  // the reddening of a long path near the horizon.
  const rampRef = (warm: number, alt: number) =>
    `na-b${Math.round(4 * clamp01(Math.max(warm * 1.3, 0.75 * (1 - tAir(alt)))))}`;
  const IMAX = 2.6;
  const levels = [
    // count, radius (deg), elongation along l, base opacity, emission exponent, b spread (σ)
    { tag: "halo", count: 260, r: 10, el: 1.6, op: 0.022, ex: 0.7, spread: 2.2 },
    { tag: "body", count: 1600, r: 4.2, el: 1.7, op: 0.028, ex: 1, spread: 1.7 },
    { tag: "cloud", count: 6000, r: 1.7, el: 1.5, op: 0.04, ex: 1.25, spread: 1.4 },
    { tag: "grain", count: 16000, r: 0.6, el: 1.3, op: 0.055, ex: 1.6, spread: 1.2 },
  ];
  const band: string[] = [];
  for (const lv of levels) {
    const rng = key(`puffs-${lv.tag}`);
    for (let i = 0; i < lv.count; i++) {
      const l = L_MIN + rng() * (L_MAX - L_MIN);
      const b = b0(l) + gauss(rng) * sigma(l) * lv.spread * 0.6;
      const e = emission(l, b);
      const accept = clamp01((lv.tag === "halo" ? e.raw : e.I) / IMAX) ** lv.ex;
      const roll = rng();
      // Log-uniform size (×0.55 … ×1.8), so no single puff size dominates.
      const size = 0.55 * 3.3 ** rng();
      const rot = (rng() - 0.5) * 0.7;
      if (roll > accept) continue;
      const alt = sky(galDir(l, b)).alt;
      const op = lv.op * tAir(alt);
      if (op < 0.004) continue;
      const r = lv.r * size;
      band.push(puff(rampRef(e.warm, alt), l, b, r * lv.el, r, rot, op));
    }
  }
  // Emission patches: five tiny tinted nebulae strung along the bright side of
  // the rift, each a handful of soft puffs of unequal size — one of them with
  // an oxygen-coloured heart. Small enough to be found, not seen first.
  const kRng = key("knot");
  const patches: Array<[number, number, number, number, string]> = [
    // l, offset from the centre line, radius (deg), strength, gradient
    [6.2, -1.5, 0.62, 0.2, "na-h"],
    [7.6, -0.7, 0.3, 0.16, "na-o"],
    [15.2, -0.9, 0.42, 0.17, "na-h"],
    [17.4, -1.4, 0.3, 0.13, "na-h"],
    [41, 1.9, 0.6, 0.1, "na-h"],
  ];
  const glowPatches: string[] = [];
  for (const [pl, pb, pr, pk, ref] of patches)
    for (let i = 0; i < 7; i++) {
      const l = pl + gauss(kRng) * 0.55 * pr;
      const b = b0(pl) + pb + gauss(kRng) * 0.4 * pr;
      const r = pr * (0.45 + 0.9 * kRng() ** 1.5);
      const alt = sky(galDir(l, b)).alt;
      glowPatches.push(
        puff(ref, l, b, r * 1.25, r * 0.85, kRng() * 3, pk * (0.6 + 0.7 * kRng()) * tAir(alt))
      );
    }
  // One region-restricted blur over the whole puff stack (review 3D1-01).
  // Chromium dithers every radial gradient with a screen-aligned 2 px
  // checker; up to ~98 puffs overlap at the core, so the dither adds up
  // coherently into a visible half-tone hatch. A Gaussian of ≥ 1 device px
  // removes that checker; below ~1 px Chromium leaves it untouched. The
  // smallest shipped raster is the 1/6-scale thumbnail, so σ = 8 user units
  // (1.3 px there, 4 px on the 1x PNGs, 8 px at native 4K) — invisible on
  // puffs whose smallest radius is ~19 units. The region overhangs the
  // frame by 4σ so the band's exits at the frame edges are not darkened.
  const SOFT = 8;
  layers.push({
    defs: `<filter id="na-soft" filterUnits="userSpaceOnUse" x="${-4 * SOFT}" y="${-4 * SOFT}" width="${W + 8 * SOFT}" height="${n(horizonY + 8 * SOFT)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${SOFT}"/></filter>`,
    elements: `<g id="na-band" filter="url(#na-soft)">${band.join("")}</g>`,
  });

  // ── Unresolved starlight: tens of thousands of points ∝ emission ───────────
  // This is what makes the band a crowd of stars instead of a mist: the point
  // density follows the model's brightness (dust included), the brightness of
  // each point a power law, its tint the stellar mix — warm in the bulge,
  // mixed blue-white and amber along the disc.
  const tints = [
    keepLightness(mix(bandCool, c.variables, 0.35), 0.82, 0.95), // hot
    starTint, // white
    keepLightness(mix(core, c.types, 0.25), 0.82, 0.95), // cool giants
  ];
  const pickTint = (rng: () => number, warm: number) => {
    const u = rng();
    return u < 0.34 - 0.28 * warm ? 0 : u < 0.8 - 0.35 * warm ? 1 : 2;
  };
  const sdRng = key("star-dust");
  const crowd = new DotSheet(0.3 * px, 0.06);
  for (let i = 0, placed = 0; i < 420000 && placed < 60000; i++) {
    const l = L_MIN + sdRng() * (L_MAX - L_MIN);
    const b = b0(l) + gauss(sdRng) * sigma(l) * 1.35;
    const roll = sdRng();
    const u = sdRng();
    const tu = sdRng();
    const q = sky(galDir(l, b));
    if (q.x < 0 || q.x > W || q.y < 0 || q.y > horizonY) continue;
    const e = emission(l, b);
    // The conformal lens magnifies the high sky; more, fainter stars resolve
    // there, so the crowd keeps its density per screen area.
    const zoom = Math.min(4, 1 / Math.cos(Math.min(75, q.alt) * DEG) ** 2);
    if (roll > clamp01(e.I / 2.1) ** 1.15 * zoom) continue;
    const fl = Math.min(9, (1 - 0.995 * u) ** (-1 / 1.5)); // power-law flux, 1 … 9
    const a = Math.min(0.62, 0.15 * fl ** 0.75) * tAir(q.alt);
    if (a < 0.04) continue;
    placed++;
    crowd.add(q.x, q.y, 0.68 * fl ** 0.22 * px, tints[pickTint(() => tu, e.warm)], a);
  }
  layers.push({
    elements: `<g id="na-crowd" fill="none" stroke-linecap="round">${crowd}</g>`,
  });

  // ── Dust on top: sky-coloured puffs where a lane crosses band light ────────
  // A dust puff takes the colour of the sky at its altitude, so it only ever
  // removes band light; it is drawn only where there is light behind it.
  const dustBins = [2, 6, 12, 22, 40];
  const dustRef = (alt: number) => {
    let i = 0;
    while (i < dustBins.length - 1 && alt > (dustBins[i] + dustBins[i + 1]) / 2) i++;
    return i;
  };
  const dustDefs = dustBins.map((a, i) => {
    // A trace of the band's own warm light: foreground dust is lit, not void.
    const col = mix(mix(skyAt(a), night, 0.2), core, 0.035);
    return `<radialGradient id="na-d${i}g">
  <stop offset="0" stop-color="${col}"/>
  <stop offset=".3" stop-color="${col}" stop-opacity=".7"/>
  <stop offset=".6" stop-color="${col}" stop-opacity=".25"/>
  <stop offset="1" stop-color="${col}" stop-opacity="0"/>
</radialGradient>
<circle id="na-d${i}" r="1" fill="url(#na-d${i}g)"/>`;
  });
  // Three puff scales: a soft body, then ever finer shreds that carry the
  // frayed edge. Small puffs are accepted only where the field is dense, so
  // they sharpen the lanes instead of speckling the band.
  const dark: string[] = [];
  const dustLevels = [
    { tag: "body", tries: 6000, r: 0.8, op: 0.13, ex: 1.2 },
    { tag: "shred", tries: 26000, r: 0.36, op: 0.19, ex: 1.5 },
    { tag: "wisp", tries: 90000, r: 0.17, op: 0.24, ex: 1.8 },
  ];
  for (const lv of dustLevels) {
    const dkRng = key(`dust-${lv.tag}`);
    for (let i = 0; i < lv.tries; i++) {
      const l = L_MIN + dkRng() * (L_MAX - L_MIN);
      const b = b0(l) + gauss(dkRng) * sigma(l) * 1.05;
      const roll = dkRng();
      const size = lv.r * 0.6 * 2.6 ** dkRng();
      const rot = (dkRng() - 0.5) * 2.2;
      const q = sky(galDir(l, b));
      if (q.x < -60 || q.x > W + 60 || q.y < -60 || q.y > horizonY + 20) continue;
      const d = dustAt(l, b);
      if (roll > d ** lv.ex) continue;
      const behind = clamp01(emission(l, b).raw / 1.5);
      const op = lv.op * (0.4 + 0.6 * d) * behind * (0.35 + 0.65 * tAir(q.alt));
      if (op < 0.012) continue;
      dark.push(puff(`na-d${dustRef(q.alt)}`, l, b, size * 1.45, size, rot, op));
    }
  }
  layers.push({
    defs: dustDefs.join("\n"),
    elements: `<g id="na-dust">${dark.join("")}</g><g id="na-hii">${glowPatches.join("")}</g>`,
  });

  // ── Stars: uniform on the visible sphere cap, plus a share ∝ band emission ─
  // Fluxes follow N(>f) ∝ f^−1.25, the real sky's count law: thousands at the
  // limit of sight, a few dozen clear ones, a handful that carry the sky.
  // Flux sets opacity first and, once that saturates, the size of the image.
  const stRng = key("stars");
  const faint = new DotSheet(0.4 * px, 0.05);
  const bright: string[] = [];
  const halos: string[] = [];
  const flux = (u: number) => Math.min(260, (1 - 0.9995 * u) ** (-1 / 1.25));
  const emit = (q: { x: number; y: number; alt: number }, fl: number, ti: number, dim: number) => {
    if (q.x < 0 || q.x > W || q.y < 0 || q.y > horizonY + 2) return;
    const a = Math.min(0.96, 0.13 * fl ** 0.72) * tAir(q.alt) * dim;
    if (a < 0.04) return;
    const r = 0.78 * fl ** 0.27 * px;
    if (fl < 14) {
      faint.add(q.x, q.y, r, tints[ti], a);
      return;
    }
    bright.push(
      `<circle cx="${n(q.x)}" cy="${n(q.y)}" r="${n(r * 1.75, 2)}" fill="url(#na-sc${ti})" opacity="${n(a, 2)}"/>`
    );
    if (fl > 24)
      halos.push(
        `<circle cx="${n(q.x)}" cy="${n(q.y)}" r="${n(r * 7)}" fill="url(#na-sh${ti})" opacity="${n(a * clamp01(0.35 + fl / 120), 2)}"/>`
      );
  };
  // Field stars: density per steradian, so the count follows the solid angle.
  const sinTop = Math.sin(Math.min(85, altTop + 2) * DEG);
  const solid = (azMax - azMin) * sinTop;
  const nField = Math.round(2700 * solid);
  for (let i = 0; i < nField; i++) {
    const az = azMin + stRng() * (azMax - azMin);
    const alt = Math.asin(stRng() * sinTop);
    const fl = flux(stRng());
    emit(sky(dirOf(az, alt)), fl, pickTint(stRng, 0.15), 1);
  }
  // Band stars: accepted ∝ emission, thinned by dust.
  for (let i = 0, placed = 0; i < 30000 && placed < 3600; i++) {
    const l = L_MIN + stRng() * (L_MAX - L_MIN);
    const b = b0(l) + gauss(stRng) * sigma(l) * 1.1;
    const e = emission(l, b);
    const roll = stRng();
    const fl = Math.min(60, flux(stRng()));
    const ti = pickTint(stRng, e.warm);
    if (roll > clamp01(e.raw / IMAX)) continue;
    placed++;
    emit(sky(galDir(l, b)), fl, ti, 0.25 + 0.75 * tDust(l, b));
  }
  layers.push({
    defs: tints
      .map(
        (t, i) => `<radialGradient id="na-sh${i}">
  <stop offset="0" stop-color="${t}" stop-opacity=".5"/>
  <stop offset=".06" stop-color="${t}" stop-opacity=".26"/>
  <stop offset=".14" stop-color="${t}" stop-opacity=".1"/>
  <stop offset=".3" stop-color="${t}" stop-opacity=".035"/>
  <stop offset=".6" stop-color="${t}" stop-opacity=".008"/>
  <stop offset="1" stop-color="${t}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="na-sc${i}">
  <stop offset="0" stop-color="${mix(t, starTint, 0.6)}"/>
  <stop offset=".45" stop-color="${t}" stop-opacity=".85"/>
  <stop offset="1" stop-color="${t}" stop-opacity="0"/>
</radialGradient>`
      )
      .join("\n"),
    elements: `<g id="na-st"><g fill="none" stroke-linecap="round">${faint}</g>${halos.join("")}${bright.join("")}</g>`,
  });

  // ── The plain: one near-flat height field, swells near, a low ridge far ────
  const gRng = key("plain");
  const swellA = valueNoise2D(gRng, 64);
  const swellB = valueNoise2D(gRng, 64);
  const ridgeN = valueNoise2D(gRng, 64);
  const ridgeN2 = valueNoise2D(gRng, 64);
  // The pond: a still ellipse on the plain, under the core (world x, z).
  const pondC: [number, number] = [Math.tan(azC) * 24 + 1.2, 24];
  const pondR: [number, number] = [6.6, 9];
  const height = (x: number, z: number) => {
    // The fine octave fades out with distance: beyond z ≈ 40 its wavelength is
    // shorter than a slice band and would alias into horizontal streaks.
    // Level ground around the pond, or a swell would hide it at this eye height.
    const u = Math.hypot((x - pondC[0]) / (pondR[0] * 1.6), (z - pondC[1]) / (pondR[1] * 1.9));
    const level = smooth(0.8, 1.7, u);
    const near =
      level *
      (0.55 * swellA(x * 0.03 + 7, z * 0.03) +
        0.12 * smooth(45, 15, z) * swellB(x * 0.11, z * 0.11 + 3));
    // The far ridge rises over z 180–400: two or three broad, unequal hills
    // along x, never below a low base, so the sky never shows under it.
    const rise = smooth(170, 400, z);
    const hills = 0.5 + 0.5 * ridgeN(x * 0.0045 + 3, z * 0.004);
    const ridge = rise * (3 + 9 * hills ** 1.6 + 1.6 * ridgeN2(x * 0.02, z * 0.02));
    return near * (1 - 0.6 * rise) + ridge;
  };
  // Sky ambient only: the light vector points at the core's part of the sky,
  // low and to the left, so a swell facing the band takes a little more light.
  const coreLight: V3 = dirOf(azC, 14 * DEG);
  const zBottom = (f * cam.eye) / (H - horizonY);
  const terrain = terrainSlices({
    id: "na-t",
    cam,
    atm: { haze: groundHaze, visibility: 300, max: 0.3 },
    height,
    light: coreLight,
    zNear: zBottom * 0.8,
    zFar: 400,
    candidates: 2400,
    maxBand: z => (z < 40 ? 6 : 3),
    samples: 320,
    tolerance: 0.012,
    surface: lam => mix(groundShadow, groundLit, smooth(0.2, 0.29, lam)),
  });
  layers.push(terrain);

  // ── The pond: the sky mirrored about the horizon line ──────────────────────
  // For still water and a sky at infinity the mirror image is exact: a ray at
  // altitude a below the horizon shows the sky at altitude a above it. The band
  // puffs that fall into the pond's rows are therefore repeated upside down,
  // dimmed by the water's reflectance, and clipped to the shoreline.
  const pRng = key("pond");
  const shoreN = fbm1D(pRng, 4);
  const shore = Array.from({ length: 72 }, (_, i) => {
    const th = (i / 72) * Math.PI * 2;
    // Closed noise loop: sampled on a circle's worth of the wrapped lattice.
    const s0 = Math.sin(th / 2) ** 0.5; // closes the noise loop at θ = 0
    const rr = 1 + 0.42 * shoreN(i / 7) * s0;
    const bay = 1 + 0.2 * Math.sin(th * 2 + 0.7) + 0.13 * Math.sin(th * 3 + 2.6);
    return project(cam, [
      pondC[0] + pondR[0] * rr * bay * Math.cos(th),
      0,
      pondC[1] + pondR[1] * (0.7 + 0.3 * rr) * Math.sin(th),
    ]);
  });
  const shoreD = `${smoothPath([...shore, shore[0]])}Z`;
  const pTop = Math.min(...shore.map(q => q.y));
  const pBot = Math.max(...shore.map(q => q.y));
  const flipY = (y: number) => 2 * horizonY - y;
  const mirrorRng = key("mirror");
  const mirrored: string[] = [];
  for (const lv of levels.slice(0, 3)) {
    for (let i = 0; i < lv.count; i++) {
      const l = -30 + mirrorRng() * 60;
      const b = b0(l) + gauss(mirrorRng) * sigma(l) * lv.spread * 0.6;
      const roll = mirrorRng();
      const size = 0.55 * 3.3 ** mirrorRng();
      const q = sky(galDir(l, b));
      const r = lv.r * size;
      const rp = r * lv.el * DEG * f;
      if (flipY(q.y) < pTop - rp || flipY(q.y) > pBot + rp) continue;
      const e = emission(l, b);
      if (roll > clamp01((lv.tag === "halo" ? e.raw : e.I) / IMAX) ** lv.ex) continue;
      // Tiny ripples stretch the image along the line of sight (vertical).
      const op = lv.op * tAir(q.alt);
      if (op < 0.004) continue;
      mirrored.push(
        `<use href="#${rampRef(e.warm, q.alt)}" transform="matrix(${n(rp / lv.el)} 0 0 ${n((rp / lv.el) * 1.5)} ${n(q.x)} ${n(flipY(q.y))})" opacity="${n(op, 3)}"/>`
      );
    }
  }
  const mirrorStops = [0, 0.25, 0.5, 0.75, 1].map(t => {
    const y = pTop + (pBot - pTop) * t;
    // Reflectance falls as the view steepens toward the near shore.
    return `<stop offset="${t}" stop-color="${mix(groundShadow, skyAt(altAtY(flipY(y))), 0.7 - 0.3 * t)}"/>`;
  });
  layers.push({
    defs: `<linearGradient id="na-pw" x1="0" y1="${n(pTop)}" x2="0" y2="${n(pBot)}" gradientUnits="userSpaceOnUse">${mirrorStops.join("")}</linearGradient>
<clipPath id="na-pc"><path d="${shoreD}"/></clipPath>
<filter id="na-ps" filterUnits="userSpaceOnUse" x="0" y="${n(pTop - 40)}" width="${W}" height="${n(pBot - pTop + 80)}" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="${SOFT}"/></filter>`,
    elements: `<path d="${shoreD}" fill="url(#na-pw)"/>
<g clip-path="url(#na-pc)"><g filter="url(#na-ps)" opacity=".4">${mirrored.join("")}</g></g>`,
  });

  // ── Silhouettes: a broken tree line, one nearer group, reeds at the pond ───
  // The only things on the plain with a known size; they give the sky its scale.
  const treeInk = mix(groundShadow, groundHaze, 0.25);
  const farInk = mix(groundShadow, groundHaze, 0.55);
  const skylineY = (sx: number) => {
    let y = horizonY;
    for (let z = 170; z <= 400; z += 10)
      y = Math.min(
        y,
        project(cam, [((sx - W / 2) * z) / f, height(((sx - W / 2) * z) / f, z), z]).y
      );
    return y;
  };
  const tRng = key("trees");
  const standN = fbm1D(tRng, 3);
  // The far woodland is one ragged canopy line, not single trees: at 330 units
  // a crown is a few px wide, so stands merge and only their tops differ.
  const canopyA = fbm1D(tRng, 4);
  const canopyB = fbm1D(tRng, 2);
  const canopy: string[] = [];
  const step = 3.2 * px;
  for (let sx = -10; sx <= W + 10; sx += step) {
    // Stands come and go with slow noise; between them the ridge stays bare.
    const az = (sx - W / 2) / f;
    const stand = smooth(-0.12, 0.4, standN(az * 5 + 9));
    const tops = 0.5 + 0.5 * canopyA(az * 46); // crowns of unequal height
    const spire = Math.max(0, canopyB(az * 120)) ** 3; // a few stand out
    const hT = (stand * (0.7 + 3.4 * tops ** 1.5 + 2.4 * spire) * f) / 330;
    const y = skylineY(sx) + 1.5 - hT * (0.86 + 0.22 * tRng());
    canopy.push(`${n(sx + (tRng() - 0.5) * step * 0.7)} ${n(y)}`);
  }
  const farTrees = `M${canopy.join("L")}L${W + 10} ${n(horizonY + 6)}L-10 ${n(horizonY + 6)}Z`;
  // A nearer group of three trees, grown by branching: limbs taper and fork,
  // foliage sits on the outer twigs only, so sky shows through the crowns.
  const limbs = new DotSheet(1, 1);
  const twigs = new Map<number, string[]>();
  const grow = (x: number, y: number, ang: number, len: number, wid: number, depth: number) => {
    const x1 = x + Math.cos(ang) * len;
    const y1 = y - Math.sin(ang) * len;
    const bend = (tRng() - 0.5) * len * 0.25;
    const wq = Math.max(1, Math.round(wid * 2)) / 2;
    const d = `M${n(x)} ${n(y)}Q${n((x + x1) / 2 + bend)} ${n((y + y1) / 2)} ${n(x1)} ${n(y1)}`;
    const list = twigs.get(wq);
    if (list) list.push(d);
    else twigs.set(wq, [d]);
    if (depth <= 3)
      for (let k = 0; k < (depth === 3 ? 5 : 8); k++)
        limbs.add(
          x1 + gauss(tRng) * len * 0.55,
          y1 + gauss(tRng) * len * 0.4,
          len * (0.05 + 0.13 * tRng()),
          treeInk,
          1
        );
    if (depth === 0) return;
    const kids = depth > 3 && tRng() < 0.4 ? 3 : 2;
    for (let k = 0; k < kids; k++) {
      const spread = (k / (kids - 1) - 0.5) * (0.72 + 0.35 * tRng());
      // Branches turn back up toward the light.
      const na = ang + spread + (Math.PI / 2 - ang) * 0.2 + (tRng() - 0.5) * 0.25;
      grow(x1, y1, na, len * (0.68 + 0.16 * tRng()), wid * 0.64, depth - 1);
    }
  };
  for (const [sxN, z, h] of [
    [0.838, 88, 8.6],
    [0.872, 97, 6.6],
    [0.803, 108, 5.4],
  ]) {
    const x = ((sxN * W - W / 2) * z) / f;
    const q = project(cam, [x, height(x, z), z]);
    const hp = (f * h) / z;
    grow(q.x, q.y + 2, Math.PI / 2 + (tRng() - 0.5) * 0.12, hp * 0.21, hp * 0.042, 6);
  }
  // Reeds and grass on the shoreline: tapered blades against the water.
  const blades: string[] = [];
  const reedN = fbm1D(tRng, 3);
  for (let i = 0; i < 1700; i++) {
    const u = tRng() * shore.length;
    const a = shore[Math.floor(u)];
    const b = shore[(Math.floor(u) + 1) % shore.length];
    const k = u % 1;
    const x = a.x + (b.x - a.x) * k;
    const y = a.y + (b.y - a.y) * k;
    if (tRng() > smooth(-0.35, 0.4, reedN(u / 5 + 3))) continue;
    const z = (f * cam.eye) / (y - horizonY);
    const h = (f * (0.05 + 0.36 * tRng() ** 4)) / z;
    const lean = (tRng() - 0.5) * h * 0.5;
    const w = Math.max(0.8, h * 0.035);
    const x0 = x + gauss(tRng) * 4 * px;
    blades.push(
      `M${n(x0 - w)} ${n(y + 2)}Q${n(x0 + lean * 0.2)} ${n(y - h * 0.6)} ${n(x0 + lean)} ${n(y - h)}Q${n(x0 + lean * 0.3 + w)} ${n(y - h * 0.5)} ${n(x0 + w)} ${n(y + 2)}Z`
    );
  }
  layers.push({
    elements: `<path d="${farTrees}" fill="${farInk}"/>
<g id="na-trees" fill="none" stroke-linecap="round"><g stroke="${treeInk}">${[...twigs]
      .map(([w, d]) => `<path d="${d.join("")}" stroke-width="${w}"/>`)
      .join("")}</g>${limbs}</g>
<path d="${blades.join("")}" fill="${groundShadow}"/>`,
  });

  // ── Grain: breaks banding in the very dark sky ───────────────────────────
  layers.push(grainBrick("na-grain", W, H, bandCool, 0.02));

  return mergeBricks(layers);
}

export function composeNebulaNight(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(nebulaNightMotif(p), p);
}
