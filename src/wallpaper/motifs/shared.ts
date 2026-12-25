/**
 * Shared primitives for scene motifs (spike).
 *
 * Every colour is derived from the theme palette — darks and highlights are
 * produced by mixing palette roles in OKLab, never by literal hex values.
 * Nothing here uses full-canvas filters: depth comes from gradients and
 * layered paths, and the only noise is a small stitched grain tile.
 */
import { clampChroma, converter, formatHex, oklch } from "culori";
import type { BrickOutput } from "../types.js";

// ─── Determinism ─────────────────────────────────────────────────────────────

export function hashStr(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

/** mulberry32 — same generator the bricks use. */
export function rngFrom(key: string): () => number {
  let s = hashStr(key);
  return () => {
    s += 0x6d2b79f5;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Smooth 1-D value noise in [-1, 1], sampled at arbitrary x (lattice spacing 1). */
export function valueNoise1D(rng: () => number, lattice = 64): (x: number) => number {
  const v = Array.from({ length: lattice + 1 }, () => rng() * 2 - 1);
  // Close the loop: the last lattice value must equal the first, or the
  // noise jumps at every multiple of `lattice` (a visible seam). The extra
  // draw is kept so the rng sequence — and every stream after it — is unchanged.
  v[lattice] = v[0];
  return (x: number) => {
    const xi = ((Math.floor(x) % lattice) + lattice) % lattice;
    const f = x - Math.floor(x);
    const s = f * f * (3 - 2 * f);
    return v[xi] * (1 - s) + v[xi + 1] * s;
  };
}

/** Fractal sum of value noise, normalised to roughly [-1, 1]. */
export function fbm1D(rng: () => number, octaves: number): (x: number) => number {
  const layers = Array.from({ length: octaves }, () => valueNoise1D(rng));
  return (x: number) => {
    let sum = 0;
    let amp = 1;
    let norm = 0;
    for (let i = 0; i < octaves; i++) {
      sum += layers[i](x * 2 ** i) * amp;
      norm += amp;
      amp *= 0.5;
    }
    return sum / norm;
  };
}

// ─── Colour ──────────────────────────────────────────────────────────────────

/** Mix two palette colours in OKLab; t = 0 → a, t = 1 → b. */
type Lab = { l: number; a: number; b: number };
const toOklab = converter("oklab") as (c: string) => Lab | undefined;

export function mix(a: string, b: string, t: number): string {
  const p = toOklab(a);
  const q = toOklab(b);
  if (!p || !q) return a;
  const k = Math.min(1, Math.max(0, t));
  const lerp = (u: number, v: number) => u + (v - u) * k;
  return formatHex({ mode: "oklab", l: lerp(p.l, q.l), a: lerp(p.a, q.a), b: lerp(p.b, q.b) });
}

/** Scale a palette colour's OKLCH lightness (k < 1 darkens) — a palette-derived deep tone. */
export function shade(c: string, k: number): string {
  const o = oklch(c);
  if (!o) return c;
  return formatHex({ ...o, l: Math.min(1, o.l * k) });
}

/** OKLCH lightness of a palette colour (0–1). */
export function lightness(c: string): number {
  return oklch(c)?.l ?? 0;
}

/**
 * Value guard: hue and chroma follow the palette freely (a pink desert in
 * another harmony mode is intended), but lightness is clamped to the band the
 * role needs — a moon must stay brighter than the sky, sand must stay a
 * mid-tone — so the scene's value structure survives every mode.
 */
export function keepLightness(c: string, minL: number, maxL: number): string {
  const o = oklch(c);
  if (!o) return c;
  const l = Math.min(maxL, Math.max(minL, o.l));
  return formatHex(clampChroma({ ...o, l }, "oklch"));
}

/** Scale a palette colour's OKLCH chroma (0 = grey of the same lightness). */
export function tone(c: string, cScale: number): string {
  const o = oklch(c);
  if (!o) return c;
  return formatHex(clampChroma({ ...o, c: o.c * cScale }, "oklch"));
}

/** The lightest of the given palette colours. */
export function palest(cs: string[]): string {
  return cs.reduce((a, b) => (lightness(b) > lightness(a) ? b : a));
}

/** Number formatting that keeps the SVG compact and byte-stable. */
export const n = (v: number, d = 1) => Number(v.toFixed(d)).toString();

/**
 * Smooth open path through points (Catmull-Rom → cubic Bézier). Use this for
 * every organic outline: a polyline through noisy samples shows a hard kink at
 * each vertex, which is what makes procedural silhouettes look synthetic.
 */
export function smoothPath(pts: Array<{ x: number; y: number }>): string {
  let d = `M${n(pts[0].x)},${n(pts[0].y)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += `C${n(p1.x + (p2.x - p0.x) / 6)},${n(p1.y + (p2.y - p0.y) / 6)} ${n(p2.x - (p3.x - p1.x) / 6)},${n(p2.y - (p3.y - p1.y) / 6)} ${n(p2.x)},${n(p2.y)}`;
  }
  return d;
}

// ─── Shared layers ───────────────────────────────────────────────────────────

/**
 * Film grain on a small stitched tile — breaks 8-bit gradient banding on dark
 * skies. The turbulence runs once on a `tile`-sized region, never full canvas.
 */
export function grainBrick(
  id: string,
  width: number,
  height: number,
  ink: string,
  opacity: number,
  tile = 256
): BrickOutput {
  return {
    defs: `<filter id="${id}-f" filterUnits="userSpaceOnUse" x="0" y="0" width="${tile}" height="${tile}" color-interpolation-filters="sRGB">
  <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed="7" stitchTiles="stitch" result="noise"/>
  <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.6 0 0 0 -0.6" result="mask"/>
  <feComposite in="SourceGraphic" in2="mask" operator="in"/>
</filter>
<pattern id="${id}" width="${tile}" height="${tile}" patternUnits="userSpaceOnUse">
  <rect width="${tile}" height="${tile}" fill="${ink}" filter="url(#${id}-f)"/>
</pattern>`,
    elements: `<rect width="${width}" height="${height}" fill="url(#${id})" opacity="${opacity}"/>`,
  };
}

export interface StarFieldOptions {
  id: string;
  width: number;
  /** Stars are placed above this y (px) with density fading toward it. */
  horizonY: number;
  count: number;
  /** Two or three palette colours; stars pick between them. */
  tints: string[];
  /** Optional exclusion disc (e.g. around the moon). */
  avoid?: { cx: number; cy: number; r: number };
  rng: () => number;
}

/**
 * Sparse, physically plausible star field: magnitude follows a power law (many
 * faint, very few bright), density thins toward the horizon (extinction), and
 * only the brightest dozen get a shared soft halo gradient.
 */
export function starField(o: StarFieldOptions): BrickOutput {
  const { id, width, horizonY, count, tints, avoid, rng } = o;
  const haloId = `${id}-halo`;
  const dots: string[] = [];
  const halos: string[] = [];
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 6) {
    const x = rng() * width;
    const yN = rng() ** 1.35; // bias toward the zenith
    const y = yN * horizonY * 0.97;
    // Extinction: reject stars near the horizon more often.
    if (rng() < yN ** 3 * 0.85) continue;
    if (avoid && Math.hypot(x - avoid.cx, y - avoid.cy) < avoid.r) continue;
    const mag = rng() ** 4; // power law: mostly faint
    const r = 0.7 + mag * 2.6;
    const a = 0.22 + mag * 0.7 - yN * 0.15;
    const tint = tints[Math.floor(rng() * tints.length)];
    if (mag > 0.55) {
      // Bright star: soft core + a halo whose falloff approximates a camera
      // PSF (~1/r²) — steep near the centre, no visible plateau or rim.
      dots.push(
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 1.7, 2)}" fill="url(#${id}-core)" opacity="${n(a, 2)}"/>`
      );
      halos.push(
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r * 6)}" fill="url(#${haloId})" opacity="${n(a, 2)}"/>`
      );
    } else {
      dots.push(
        `<circle cx="${n(x)}" cy="${n(y)}" r="${n(r, 2)}" fill="${tint}" opacity="${n(a, 2)}"/>`
      );
    }
    placed++;
  }
  return {
    defs: `<radialGradient id="${haloId}">
  <stop offset="0" stop-color="${tints[0]}" stop-opacity="0.5"/>
  <stop offset="0.06" stop-color="${tints[0]}" stop-opacity="0.26"/>
  <stop offset="0.14" stop-color="${tints[0]}" stop-opacity="0.1"/>
  <stop offset="0.3" stop-color="${tints[0]}" stop-opacity="0.035"/>
  <stop offset="0.6" stop-color="${tints[0]}" stop-opacity="0.008"/>
  <stop offset="1" stop-color="${tints[0]}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="${id}-core">
  <stop offset="0" stop-color="${tints[0]}"/>
  <stop offset="0.45" stop-color="${tints[0]}" stop-opacity="0.85"/>
  <stop offset="1" stop-color="${tints[0]}" stop-opacity="0"/>
</radialGradient>`,
    elements: `<g id="${id}">${halos.join("")}${dots.join("")}</g>`,
  };
}

export interface MoonOptions {
  /** Id prefix — keeps several moons (or scenes) from colliding. */
  pre: string;
  cx: number;
  cy: number;
  r: number;
  /** Terminator crossing on the equator, in units of r: −0.38 ≈ 30 % crescent, +0.6 ≈ 80 % gibbous. */
  terminator: number;
  /** Degrees; the lit limb faces local −x before rotation. */
  rotate: number;
  light: string;
  warm: string;
  dark: string;
  earthshine?: number;
  /** A private stream, so the moon never shifts the rest of the scene. */
  rng: () => number;
}

/** Near-side landmarks in the disc's frame (x to the viewer's right, y down, units of the radius). */
const MARIA: ReadonlyArray<readonly [x: number, y: number, rx: number, ry: number]> = [
  // Procellarum, a chain of lobes down the left side, and the seas it runs into
  [-0.7, -0.3, 0.13, 0.2],
  [-0.62, -0.05, 0.2, 0.26],
  [-0.5, 0.16, 0.17, 0.15],
  [-0.36, -0.12, 0.13, 0.1],
  [-0.3, -0.4, 0.27, 0.25], // Imbrium
  [-0.48, 0.41, 0.1, 0.1], // Humorum
  [-0.17, 0.35, 0.18, 0.12], // Nubium
  [-0.24, 0.2, 0.11, 0.09], // Cognitum
  [-0.3, -0.76, 0.2, 0.035], // Frigoris, a thin arc along the north
  [0.02, -0.8, 0.22, 0.035],
  [0.29, -0.74, 0.16, 0.035],
  [0.25, -0.44, 0.17, 0.16], // Serenitatis
  [0.36, -0.14, 0.2, 0.15], // Tranquillitatis
  [0.52, -0.02, 0.12, 0.1],
  [0.67, 0.08, 0.1, 0.18], // Fecunditatis
  [0.5, 0.24, 0.09, 0.09], // Nectaris
  [0.79, -0.28, 0.085, 0.065], // Crisium
  [0.03, -0.24, 0.07, 0.05], // Vaporum
];
/** Dark enough to show inside the maria: titanium-rich basalts and flooded craters. */
const DARK_SPOTS: ReadonlyArray<readonly [x: number, y: number, rx: number, ry: number]> = [
  [0.38, -0.22, 0.13, 0.06],
  [-0.66, 0.05, 0.12, 0.13],
  [-0.93, 0.09, 0.05, 0.05], // Grimaldi
  [-0.1, -0.78, 0.035, 0.022], // Plato
  [0.8, -0.28, 0.055, 0.04],
];
/** Young craters with bright ejecta: x, y, crater radius, reach and number of their rays. */
const RAY_CRATERS: ReadonlyArray<
  readonly [x: number, y: number, r: number, reach: number, rays: number]
> = [
  [-0.14, 0.68, 0.034, 1.05, 15], // Tycho
  [-0.33, -0.16, 0.038, 0.3, 12], // Copernicus
  [-0.6, -0.14, 0.018, 0.2, 9], // Kepler
  [-0.67, -0.4, 0.018, 0.16, 8], // Aristarchus
  [0.56, -0.28, 0.012, 0.13, 7], // Proclus
];

/**
 * The Moon: one albedo group (highlands, maria in the real near-side layout, ray systems, craters)
 * drawn twice — once through an alpha mask made of the terminator gradient (the lit side) and once
 * faintly as earthshine. The terminator is a circle through the horn tips: outside it is lit for a
 * crescent, inside it for a gibbous moon.
 *
 * Coastlines and relief come from noise restricted to the disc: the maria are displaced by fractal
 * noise, so their shores have bays instead of ellipse edges, and the highlands are a noise height
 * field lit from the sun's side. Frequencies scale with the radius, so every size looks alike.
 */
export function moonBrick(o: MoonOptions): BrickOutput {
  const pre = o.pre;
  // Coordinates are fractions of R in the group's local frame (sun at -x).
  const R = o.r;
  const tx = o.terminator * R; // terminator crossing on the equator (< 0 crescent, > 0 gibbous)
  const hx = (tx * tx - R * R) / (2 * tx); // centre of the terminator circle
  const rho = Math.hypot(hx, R);
  const crescent = tx < 0;
  const rg = crescent ? hx + R : rho + R * 0.06; // gradient reach
  const mrng = o.rng;
  // Foreshortening toward the limb (exact on the axes, close enough between).
  const fore = (u: number) => Math.sqrt(Math.max(0.12, 1 - u * u));
  // Lit-band width at (x, y): distance inside the terminator, in units of R.
  const litDepth = (x: number, y: number) =>
    hx / R + (crescent ? -1 : 1) * Math.sqrt((rho / R) ** 2 - y * y) - x;
  const mareTone = mix(o.light, o.dark, 0.36);
  const deepMare = mix(o.light, o.dark, 0.5);
  const craterShade = mix(o.light, o.dark, 0.62);
  const craterRim = shade(o.light, 1.12);
  const seed = () => Math.floor(mrng() * 1000);

  const ellipse = (x: number, y: number, rx: number, ry: number, attrs = "") =>
    `<ellipse cx="${n(x * R, 2)}" cy="${n(y * R, 2)}" rx="${n(rx * R, 2)}" ry="${n(ry * R, 2)}"${attrs}/>`;
  const mariaEls = MARIA.map(m => ellipse(...m)).join("");
  const darkEls = DARK_SPOTS.map(m => ellipse(...m)).join("");

  // Rays: thin tapered wedges, uneven in length and direction, brightest at the crater.
  const rays = RAY_CRATERS.map(([x, y, r, reach, count], i) => {
    const spokes = Array.from({ length: count }, (_, k) => {
      const a = ((k + mrng() * 0.8) / count) * 2 * Math.PI;
      const len = r * 1.6 + reach * (0.25 + 0.75 * mrng() ** 1.6);
      const half = r * (0.25 + 0.4 * mrng());
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      const at = (d: number, w: number) =>
        `${n((x + ux * d - uy * w) * R, 2)} ${n((y + uy * d + ux * w) * R, 2)}`;
      return `M${at(0, -half)}L${at(len, 0)}L${at(0, half)}Z`;
    }).join("");
    const id = `${pre}-ray${i}`;
    return {
      def: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="${n(x * R, 2)}" cy="${n(y * R, 2)}" r="${n((reach + r) * R, 2)}">
  <stop offset="0" stop-color="${craterRim}" stop-opacity="0.6"/>
  <stop offset="0.2" stop-color="${craterRim}" stop-opacity="0.3"/>
  <stop offset="1" stop-color="${craterRim}" stop-opacity="0"/>
</radialGradient>`,
      el: `<path d="${spokes}" fill="url(#${id})"/>${ellipse(x, y, r * 2.4 * fore(x), r * 2.4 * fore(y), ` fill="url(#${pre}-splash)"`)}`,
    };
  });

  // Craters: a power-law scatter, denser in the southern highlands and along the terminator, where
  // the low sun throws long shadows. The shared gradient shades the sunward wall and lights the far.
  const craters: Array<[number, number, number]> = RAY_CRATERS.map(([x, y, r]) => [x, y, r]);
  while (craters.length < 90) {
    const nearTerminator = craters.length % 3 !== 0;
    const y = nearTerminator ? mrng() * 1.9 - 0.95 : 0.15 + mrng() * 0.8;
    const edge = litDepth(0, y);
    const x = nearTerminator ? edge - 0.42 * mrng() ** 1.4 : mrng() * 1.5 - 0.7;
    const r = Math.min(0.075, 0.011 * (1 - mrng()) ** (-1 / 1.7));
    if (Math.hypot(x, y) + r < 0.975) craters.push([x, y, r]);
  }
  const craterEls = craters
    .map(([x, y, r]) => {
      const low = Math.min(1, Math.max(0, 1 - litDepth(x, y) / 0.5));
      return ellipse(
        x,
        y,
        r * fore(x),
        r * fore(y),
        ` fill="url(#${pre}-crater)" opacity="${n(0.22 + 0.78 * low ** 1.3, 2)}"`
      );
    })
    .join("\n");

  // Crescent: lit = outside the terminator circle (centre on the dark side).
  // Gibbous: lit = inside it (centre on the bright side), soft at its rim.
  const litDefs = crescent
    ? `<radialGradient id="${pre}-moon" cx="${n(hx, 2)}" cy="0" r="${n(rg, 2)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${o.light}" stop-opacity="0"/>
  <stop offset="${n((rho - R * 0.05) / rg, 3)}" stop-color="${o.light}" stop-opacity="0"/>
  <stop offset="${n((rho + R * 0.12) / rg, 3)}" stop-color="${o.light}" stop-opacity="0.9"/>
  <stop offset="1" stop-color="${mix(o.light, o.warm, 0.3)}"/>
</radialGradient>
<radialGradient id="${pre}-moonbase" cx="${n(hx, 2)}" cy="0" r="${n(rg, 2)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${o.light}"/>
  <stop offset="${n((rho + R * 0.12) / rg, 3)}" stop-color="${o.light}"/>
  <stop offset="1" stop-color="${mix(o.light, o.warm, 0.3)}"/>
</radialGradient>`
    : `<radialGradient id="${pre}-moon" cx="${n(hx, 2)}" cy="0" r="${n(rg, 2)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${o.light}"/>
  <stop offset="${n((rho - R * 0.14) / rg, 3)}" stop-color="${o.light}" stop-opacity="0.92"/>
  <stop offset="1" stop-color="${o.light}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="${pre}-moonbase" cx="${n(hx, 2)}" cy="0" r="${n(rg, 2)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${mix(o.light, o.warm, 0.2)}"/>
  <stop offset="1" stop-color="${o.light}"/>
</radialGradient>`;
  const box = `x="${n(-R)}" y="${n(-R)}" width="${n(2 * R)}" height="${n(2 * R)}"`;
  return {
    defs: `${litDefs}
${rays.map(r => r.def).join("\n")}
<radialGradient id="${pre}-splash">
  <stop offset="0" stop-color="${craterRim}" stop-opacity="0.7"/>
  <stop offset="0.4" stop-color="${craterRim}" stop-opacity="0.3"/>
  <stop offset="1" stop-color="${craterRim}" stop-opacity="0"/>
</radialGradient>
<linearGradient id="${pre}-crater">
  <stop offset="0" stop-color="${craterShade}" stop-opacity="0.75"/>
  <stop offset="0.3" stop-color="${craterShade}" stop-opacity="0.6"/>
  <stop offset="0.55" stop-color="${craterShade}" stop-opacity="0.1"/>
  <stop offset="0.7" stop-color="${craterRim}" stop-opacity="0.1"/>
  <stop offset="0.93" stop-color="${craterRim}" stop-opacity="0.8"/>
  <stop offset="1" stop-color="${craterRim}" stop-opacity="0.2"/>
</linearGradient>
<radialGradient id="${pre}-limb" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${n(R)}">
  <stop offset="0.6" stop-color="${o.dark}" stop-opacity="0"/>
  <stop offset="0.88" stop-color="${o.dark}" stop-opacity="0.1"/>
  <stop offset="1" stop-color="${o.dark}" stop-opacity="0.3"/>
</radialGradient>
<filter id="${pre}-mariatex" filterUnits="userSpaceOnUse" ${box} color-interpolation-filters="sRGB">
  <feGaussianBlur in="SourceGraphic" stdDeviation="${n(R * 0.028, 2)}" result="b"/>
  <feTurbulence type="fractalNoise" baseFrequency="${n(5.2 / R, 5)}" numOctaves="5" seed="${seed()}" result="t"/>
  <feDisplacementMap in="b" in2="t" scale="${n(R * 0.3, 2)}" xChannelSelector="R" yChannelSelector="G"/>
</filter>
<filter id="${pre}-raytex" filterUnits="userSpaceOnUse" ${box} color-interpolation-filters="sRGB">
  <feGaussianBlur in="SourceGraphic" stdDeviation="${n(R * 0.007, 2)}" result="b"/>
  <feTurbulence type="fractalNoise" baseFrequency="${n(11 / R, 5)}" numOctaves="4" seed="${seed()}" result="t"/>
  <feDisplacementMap in="b" in2="t" scale="${n(R * 0.13, 2)}" xChannelSelector="R" yChannelSelector="G"/>
</filter>
<filter id="${pre}-moontex" filterUnits="userSpaceOnUse" ${box} color-interpolation-filters="sRGB">
  <feTurbulence type="fractalNoise" baseFrequency="${n(9 / R, 5)}" numOctaves="5" seed="${seed()}" result="t"/>
  <feColorMatrix in="t" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.2 0.6 0 0 -0.4" result="h"/>
  <feDiffuseLighting in="h" surfaceScale="${n(R * 0.0035, 2)}" diffuseConstant="1.17" lighting-color="white" result="relief">
    <feDistantLight azimuth="180" elevation="60"/>
  </feDiffuseLighting>
  <feBlend in="relief" in2="SourceGraphic" mode="multiply"/>
</filter>
<clipPath id="${pre}-moonclip"><circle r="${n(R)}"/></clipPath>
<mask id="${pre}-moonlit" maskUnits="userSpaceOnUse" ${box} style="mask-type:alpha"><circle r="${n(R)}" fill="url(#${pre}-moon)"/></mask>
<g id="${pre}-moon-albedo" clip-path="url(#${pre}-moonclip)"><g filter="url(#${pre}-moontex)">
<circle r="${n(R * 1.03)}" fill="url(#${pre}-moonbase)"/>
<g filter="url(#${pre}-mariatex)" fill="${mareTone}" opacity="0.86">${mariaEls}<g fill="${deepMare}" opacity="0.6">${darkEls}</g></g>
<g filter="url(#${pre}-raytex)">${rays.map(r => r.el).join("\n")}</g>
${craterEls}
<circle r="${n(R)}" fill="url(#${pre}-limb)"/>
</g></g>`,
    elements: `<g transform="translate(${n(o.cx)} ${n(o.cy)}) rotate(${o.rotate})">
<use href="#${pre}-moon-albedo" opacity="${o.earthshine ?? 0.035}"/>
<use href="#${pre}-moon-albedo" mask="url(#${pre}-moonlit)"/>
</g>`,
  };
}
