/**
 * Alpine valley at first light — the 3D reference scene.
 *
 * Theme: ships for **Deep Sable** since the seed swap of 2026-10-21 (see the
 * registry in src/wallpaper/compose.ts). The file keeps its historical name
 * `mandarian.ts` because spike/scene-brief.md and scene3d.ts cite it as the
 * reference implementation of the 3D method. Deep Sable's cool blue-violet
 * night gives the snow and shadow faces their tone; the warm horizon glow is
 * the palette's warmest hue, so the scene still works on a cool palette.
 *
 * Concept: the sun is just below the far range, right of centre. The sky
 * climbs from deep night blue to a warm glow pooled on the horizon, and a
 * river winds out of the valley toward the viewer, mirroring that glow.
 *
 * World (x right, y up, z away; 1 unit ≈ 100 m): one height field, a ridged
 * multifractal whose amplitude grows from low forested slopes near the viewer
 * (z ≈ 2–8) to a tall range from mid distance on (z ≈ 34–70). A valley is
 * carved along the river's centre line; the river is the part of the valley
 * floor below the water line. Conifer forest covers the land below a tree
 * line that wanders with its own noise at two scales.
 *
 * Camera: eye 3 units above the valley floor. Landscape frames keep the
 * approved monitor lens (focal 0.62 H, horizon 0.58), so the tablet shows the
 * central 75 % of the monitor's view. Portrait gets a wide lens (≈77°
 * horizontal) and a horizon at 0.62, so the valley is not a narrow slot; the
 * glow pools and the river's reflection are sized by the lens, not the frame.
 *
 * Light: one low sun, right and beyond the range (Lambert, n·L). Faces turned
 * to it take the warm alpenglow, faces turned away sit in cold blue shadow,
 * and the crisp ridge between them follows from the geometry alone.
 *
 * Right range (east of the river, z ≈ 15–35 as seen): its camera-facing
 * slopes cannot see this sun, so with the light alone it read as one flat
 * blue mass (review 3D1-12). Three changes, masked to it so the left wall
 * is untouched: spur geometry in the height field (ridged noise stretched
 * along z, domain-warped, its own rng key), light from a finer surface
 * there, and the bounce light of the sunlit left wall across the
 * valley (a second Lambert term toward the west), which models the spurs:
 * flanks turned to the wall warm up, flanks turned away stay blue.
 *
 * Atmosphere: aerial perspective toward an opaque cool air colour
 * (visibility 30, capped at 0.62), so the far range is hazed but stays solid.
 *
 * Mountains: gullies and ribs follow the fall line of the smooth relief
 * (gullyNoise) and are part of the height field, so light and silhouette both
 * carry them. Bare rock shows where the true normal is too steep to hold snow
 * and on the ribs; ledges and gullies keep it.
 *
 * Water: a mirrored world. Each water point sends its reflected ray through
 * the land behind it, so banks and mountains darken the water at the shore and
 * the open water carries the sky. The glow lies on it as a broad path that
 * widens toward the viewer, broken by ripples that get finer with distance.
 *
 * Rendering: adaptive depth slabs (painter's algorithm), with measured fixes
 * against combs on steep walls and strata on the lower slopes:
 *   · the relief is band-limited per distance (no octave finer than ~4
 *     profile samples), so far crests lose their aliased micro-spikes;
 *   · near the viewer the light is taken over a wider footprint (a low-pass
 *     in depth);
 *   · each slab's gradient is an error-bounded fit, its outline the highest of
 *     all candidates in it, and candidates crowd where the walls stand
 *     (terrainSlicesLocal).
 * Conifers are drawn only where they stand against something different:
 * sky, rock or water at the forest's edge; and in the near field, where each
 * tree is big enough to read against the slope behind it, as a stand
 * scattered in world space.
 *
 * Personal touch: the river's last bend catches the brightest light.
 */
import { converter, formatHex, oklch } from "culori";
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import {
  type Camera,
  coniferRow,
  hazeAt,
  norm3,
  project,
  relPath,
  type SliceOptions,
  type SliceProfile,
  type V3,
  valueNoise2D,
} from "./scene3d.js";
import {
  grainBrick,
  keepLightness,
  mix,
  n,
  palest,
  rngFrom,
  shade,
  starField,
  tone,
} from "./shared.js";

// ─── Colour roles by value and hue (slot names do not describe hue) ──────────

function hueDist(a: number, b: number): number {
  const d = Math.abs(a - b) % 360;
  return d > 180 ? 360 - d : d;
}

/** The candidate closest in hue to `target`, if chromatic enough and within `maxDh`. */
function nearestHue(cands: string[], target: number, minC: number, maxDh: number) {
  let best: string | undefined;
  let bestD = maxDh;
  for (const c of cands) {
    const o = oklch(c);
    if (!o || o.h === undefined || o.c < minC) continue;
    const d = hueDist(o.h, target);
    if (d <= bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * Ridged multifractal (0 … ~1), band-limited. Same lattices and rng order as
 * scene3d's ridged2D, so the big forms are identical; but each octave fades
 * out smoothly once its lattice cell spans fewer than ~4 profile samples
 * (`dx` = world distance between samples at that depth). A hard cutoff would
 * leave a seam at a fixed distance, i.e. a new terrace line.
 */
function ridgedBandLimited(rng: () => number, octaves: number, base: number) {
  const layers = Array.from({ length: octaves }, () => valueNoise2D(rng));
  return (x: number, z: number, dx: number) => {
    let sum = 0;
    let amp = 0.5;
    let weight = 1;
    let freq = 1;
    for (const f of layers) {
      const cell = 1 / (base * freq); // world size of one lattice cell
      const keep = smooth(2.5, 5, cell / dx);
      if (keep <= 0) break; // finer octaves are finer still
      let s = 1 - Math.abs(f(x * base * freq, z * base * freq));
      s *= s;
      s *= weight;
      weight = Math.min(1, s * 2);
      sum += s * amp * keep;
      freq *= 2.03;
      amp *= 0.5;
    }
    return sum;
  };
}

/**
 * Gullies that follow the slope (a directional erosion noise). Every lattice
 * cell holds a jittered pivot and a cosine wave whose crests run down the
 * local fall line, so ribs and gullies always drain downhill. Each octave
 * bends its fall line by the slope of the octaves before it, which makes the
 * small gullies branch off the large ones. Returns one value per octave.
 */
function gullyNoise(rng: () => number, octaves: number, cell: number) {
  const N = 64;
  const jit = Float64Array.from({ length: N * N * 2 }, () => rng() * 0.6 - 0.3);
  return (x: number, z: number, gx: number, gz: number): number[] => {
    const out: number[] = [];
    let sx = gx;
    let sz = gz;
    let size = cell;
    for (let o = 0; o < octaves; o++) {
      const l = Math.hypot(sx, sz) || 1;
      const px = -sz / l; // across the fall line
      const pz = sx / l;
      const qx = x / size + 17.3 * o;
      const qz = z / size + 9.1 * o;
      const ix = Math.floor(qx);
      const iz = Math.floor(qz);
      let sum = 0;
      let der = 0;
      let wSum = 0;
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const id = 2 * ((((ix + i) % N) + N) % N) * N + 2 * ((((iz + j) % N) + N) % N);
          const dx = qx - ix - i - 0.5 - jit[id];
          const dz = qz - iz - j - 0.5 - jit[id + 1];
          const w = Math.exp(-2.6 * (dx * dx + dz * dz));
          const ph = (dx * px + dz * pz) * 5.6;
          sum += Math.cos(ph) * w;
          der -= Math.sin(ph) * w;
          wSum += w;
        }
      out.push(sum / wSum);
      const k = (0.75 * l * der) / wSum;
      sx += k * px;
      sz += k * pz;
      size *= 0.47;
    }
    return out;
  };
}

// ─── Depth slabs (private copy of scene3d.terrainSlices, three changes) ───────

const toOklab = converter("oklab");
const okCache = new Map<string, V3>();
function okl(c: string): V3 {
  let v = okCache.get(c);
  if (!v) {
    const o = toOklab(c) as { l: number; a: number; b: number } | undefined;
    v = [o?.l ?? 0, o?.a ?? 0, o?.b ?? 0];
    okCache.set(c, v);
  }
  return v;
}

interface SlabOptions extends Omit<SliceOptions, "after" | "tolerance"> {
  /** Largest OKLab error of a gradient fit at distance z. */
  tolerance: (z: number) => number;
  /** Distance of the candidate at t = 0 (far) … 1 (near). */
  depth: (t: number) => number;
  /** As upstream, plus the plain profile at the slab's far edge. */
  after?: (s: SliceProfile, edge: { xs: number[]; hs: number[] }) => string;
}
const UP: V3 = [0, 1, 0];

/**
 * scene3d.terrainSlices with three changes (candidates for promotion). Slabs
 * instead of slices: see the greedy selection. Short pieces instead of fills
 * down to the frame's bottom: see the outline. And the gradient stops: upstream adds a stop only once the colour has drifted more than
 * `tolerance` from the previous stop, so a visible sample can show a colour
 * interpolated between distant stops, off by up to the tolerance. Where a
 * wall recedes across the screen (Mandarian's lit left wall), every column is
 * won by a different slice; each carries its own, uncorrelated error, and
 * side by side they read as fine vertical streaks. Here the stops are an
 * error-bounded fit: every visible sample (and its neighbours, which colour
 * the half column either side) is within `tolerance` of its true colour.
 */
function terrainSlicesLocal(o: SlabOptions): { defs: string; elements: string } {
  const { cam } = o;
  const S = o.samples;
  const C = o.candidates;
  const zs: number[] = [];
  const prof: Array<{ xs: number[]; hs: number[]; pts: Array<{ x: number; y: number }> }> = [];
  for (let i = 0; i <= C; i++) {
    const z = o.depth(i / C);
    const half = ((cam.W * 0.54) / cam.focal) * z;
    const xc = ((cam.cx ?? 0.5) - 0.5) * (cam.W / cam.focal) * z;
    const xs: number[] = [];
    const hs: number[] = [];
    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= S; k++) {
      const x = xc - half + (2 * half * k) / S;
      const h = o.height(x, z);
      xs.push(x);
      hs.push(h);
      pts.push(project(cam, [x, h, z]));
    }
    zs.push(z);
    prof.push({ xs, hs, pts });
  }
  const env: number[][] = new Array(C + 1);
  env[C] = new Array(S + 1).fill(cam.H);
  for (let i = C - 1; i >= 0; i--)
    env[i] = env[i + 1].map((e, k) => Math.min(e, prof[i + 1].pts[k].y));

  // Greedy selection. A slab runs from one kept candidate up to the next and
  // is drawn with the highest outline of every candidate in it (`tops`), each
  // column coloured where that outline is reached. A single profile per slab
  // would cut receding ridges into scallops one band high.
  const kept: number[] = [0];
  const tops: Int32Array[] = [];
  let cur = 0;
  while (cur < C) {
    const maxBand = typeof o.maxBand === "number" ? o.maxBand : o.maxBand(zs[cur]);
    const top = new Int32Array(S + 1).fill(cur);
    let next = cur + 1;
    for (let j = cur + 1; j <= C; j++) {
      let band = 0;
      for (let k = 0; k <= S; k++) {
        const cover = Math.min(prof[j].pts[k].y, env[j][k]);
        band = Math.max(band, cover - prof[top[k]].pts[k].y);
      }
      if (band > maxBand) break;
      next = j;
      if (j < C)
        for (let k = 0; k <= S; k++) if (prof[j].pts[k].y < prof[top[k]].pts[k].y) top[k] = j;
    }
    // Candidate `next` opens the next slab, so it does not count in this one.
    for (let k = 0; k <= S; k++) {
      if (top[k] !== next) continue;
      top[k] = cur;
      for (let j = cur + 1; j < next; j++) if (prof[j].pts[k].y < prof[top[k]].pts[k].y) top[k] = j;
    }
    tops.push(top);
    kept.push(next);
    cur = next;
  }
  tops.push(new Int32Array(S + 1).fill(C));

  const defs: string[] = [];
  const els: string[] = [];
  kept.forEach((ci, idx) => {
    const z = zs[ci];
    const top = Array.from(tops[idx]);
    const xs = top.map((i, k) => prof[i].xs[k]);
    const hs = top.map((i, k) => prof[i].hs[k]);
    const pts = top.map((i, k) => prof[i].pts[k]);
    const tol = o.tolerance(z);
    const nearer = idx + 1 < kept.length ? kept[idx + 1] : -1;
    const front = nearer < 0 ? new Array(S + 1).fill(cam.H) : env[nearer - 1];
    const visible = pts.map((q, k) => q.y < front[k] + 1);
    if (!visible.some(Boolean)) return;
    const colour = (k: number) => {
      const zk = zs[top[k]];
      return mix(o.surface(0, xs[k], zk, hs[k], UP), o.atm.haze, hazeAt(o.atm, zk));
    };
    const near = (k: number) => visible[k] || visible[k - 1] || visible[k + 1];
    // Outline: one closed piece per visible run, reaching only a little below
    // what covers it. Filling every slice down to the frame's bottom would
    // paint the lower half hundreds of times over.
    let shape = "";
    for (let k = 0; k <= S; k++) {
      if (!near(k)) continue;
      const run: Array<{ x: number; y: number }> = [];
      let low = 0;
      for (; k <= S && near(k); k++) {
        // A hidden neighbour ends on what covers it: on a receding ridge each
        // column is won by another slab, and chords that dive to the slab's
        // own hidden profile notch the crest into teeth one column wide.
        run.push({ x: pts[k].x, y: Math.min(pts[k].y, front[k]) });
        low = Math.max(low, pts[k].y, front[k]);
      }
      if (run.length < 2) continue;
      const base = Math.round(Math.min(cam.H, low + cam.H * 0.03));
      shape += `${relPath(run)}V${base}H${Math.round(run[0].x)}Z`;
    }
    // An error-bounded fit. Stops come from visible samples and
    // their neighbours, and a segment grows only while the interpolated colour
    // stays within `tol` of the true colour at every visible sample it spans.
    const E = pts.map((_, k) => k).filter(near);
    const cols = E.map(k => colour(k));
    const labs = cols.map(okl);
    const fits = (a: number, b: number) => {
      const xa = pts[E[a]].x;
      const span = pts[E[b]].x - xa || 1;
      for (let m = a + 1; m < b; m++) {
        if (!visible[E[m]]) continue;
        const t = (pts[E[m]].x - xa) / span;
        const A = labs[a];
        const B = labs[b];
        const M = labs[m];
        const d = Math.hypot(
          A[0] + (B[0] - A[0]) * t - M[0],
          A[1] + (B[1] - A[1]) * t - M[1],
          A[2] + (B[2] - A[2]) * t - M[2]
        );
        if (d > tol) return false;
      }
      return true;
    };
    const stopIdx = [0];
    let a = 0;
    for (let b = 2; b < E.length; b++) {
      if (!fits(a, b)) {
        a = b - 1;
        stopIdx.push(a);
      }
    }
    if (E.length > 1) stopIdx.push(E.length - 1);
    const stops = stopIdx
      .filter((v, i2, arr) => i2 === 0 || v !== arr[i2 - 1])
      .map(m => ({ sx: pts[E[m]].x, col: cols[m] }))
      .filter(
        (c2, i2, arr) => i2 === 0 || c2.sx > arr[i2 - 1].sx + 0.5 || c2.col !== arr[i2 - 1].col
      );
    const x0 = pts[0].x;
    const x1 = pts[S].x;
    const id = `${o.id}${idx}`;
    let fill: string;
    if (stops.length === 1) fill = stops[0].col;
    else {
      defs.push(
        `<linearGradient id="${id}" x1="${Math.round(x0)}" x2="${Math.round(x1)}" y2="0" gradientUnits="userSpaceOnUse">${stops
          .map(
            c =>
              `<stop offset="${n((c.sx - x0) / (x1 - x0), 3).replace(/^0\./, ".")}" stop-color="${c.col}"/>`
          )
          .join("")}</linearGradient>`
      );
      fill = `url(#${id})`;
    }
    els.push(`<path d="${shape}" fill="${fill}"/>`);
    if (o.after) {
      const zNext = nearer < 0 ? o.zNear : zs[nearer];
      els.push(o.after({ index: idx, z, zNext, xs, hs, pts, visible }, prof[ci]));
    }
  });
  return { defs: defs.join("\n"), elements: `<g id="${o.id}">${els.join("")}</g>` };
}

/** Indices of an error-bounded piecewise-linear fit through evenly spaced colours. */
function fitStops(labs: V3[], tol: number): number[] {
  const idx = [0];
  let a = 0;
  for (let b = 2; b < labs.length; b++) {
    let ok = true;
    for (let m = a + 1; m < b && ok; m++) {
      const t = (m - a) / (b - a);
      let d = 0;
      for (let c = 0; c < 3; c++)
        d += (labs[a][c] + (labs[b][c] - labs[a][c]) * t - labs[m][c]) ** 2;
      ok = d <= tol * tol;
    }
    if (!ok) {
      a = b - 1;
      idx.push(a);
    }
  }
  if (labs.length > 1) idx.push(labs.length - 1);
  return idx;
}

export function mandarianMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-mandarian-${part}`);
  const all = [
    c.accent,
    c.accentSoft,
    c.accentMuted,
    c.hueRed,
    c.hueOrange,
    c.hueYellow,
    c.hueGreen,
    c.hueCyan,
    c.hueBlue,
    c.huePurple,
    c.strings,
    c.keywords,
    c.functions,
    c.types,
    c.variables,
    c.constants,
    c.numbers,
    c.tags,
    c.attributes,
  ];

  // ── Value plan. Hue follows the palette; lightness is guarded per role. ────
  // A cool palette (e.g. Deep Sable, monochromatic) may have no warm hue at
  // all: fall back to a desaturated palest colour instead of failing.
  const warmCands = all.filter(x => nearestHue([x], 55, 0.03, 50));
  const warmHaze = warmCands.length ? palest(warmCands) : tone(palest(all), 0.4);
  const glowHue = nearestHue([c.accent, c.accentSoft, ...all], 60, 0.06, 35) ?? warmHaze;
  const glow = keepLightness(mix(glowHue, warmHaze, 0.25), 0.66, 0.78);
  const glowCore = keepLightness(mix(glow, warmHaze, 0.55), 0.84, 0.9);
  const coolHue = nearestHue(all, 260, 0.04, 70);
  const cool = coolHue ? keepLightness(coolHue, 0.55, 0.75) : tone(warmHaze, 0.15);
  const roseHue = nearestHue(all, 20, 0.07, 45);
  const rose = roseHue ? keepLightness(tone(roseHue, 0.7), 0.5, 0.66) : mix(glow, cool, 0.5);

  const zenith = keepLightness(shade(tone(cool, 0.8), 0.32), 0.1, 0.14);
  const upper = keepLightness(mix(zenith, cool, 0.25), 0.2, 0.26);
  const lowSky = keepLightness(mix(upper, rose, 0.3), 0.3, 0.38);
  const horizonSky = keepLightness(mix(lowSky, glow, 0.35), 0.4, 0.48);

  // Rock: alpenglow on sunward faces, cold blue in shadow; air between ranges.
  const alpenglow = keepLightness(mix(glow, rose, 0.45), 0.58, 0.7);
  const rockShadow = keepLightness(mix(zenith, cool, 0.35), 0.17, 0.24);
  const air = keepLightness(mix(lowSky, cool, 0.25), 0.3, 0.38);
  const forest = keepLightness(mix(zenith, shade(c.bg, 0.5), 0.5), 0.05, 0.08);

  // ── One camera, one light, one atmosphere for the whole scene ─────────────
  // The viewer stands above a valley, looking up it toward the range.
  // Landscape frames keep the approved monitor camera (vertical FOV fixed, so
  // the tablet sees the central 75 %). Portrait gets its own wide lens
  // (~77° horizontal) and a lower horizon, so the valley is not a narrow slot.
  const portrait = W < H;
  const cam: Camera = portrait
    ? { W, H, horizon: 0.62, eye: 3, focal: W / (2 * 0.8) }
    : { W, H, horizon: 0.58, eye: 3, focal: 0.62 * H };
  // Screen sizes of sky objects scale with the focal length (constant angular
  // size); u = 1 on the monitor reference camera (focal 0.62 · 2160).
  const u = cam.focal / (0.62 * 2160);
  // Where the sun is about to rise: one fixed world direction, projected.
  const g = { x: W * (cam.cx ?? 0.5) + 384 * u, y: cam.horizon * H + 43.2 * u };
  const sunDir: [number, number, number] = [0.85, 0.35, 0.3]; // low sun right, beyond the range
  const atm = { haze: air, visibility: 30, max: 0.62 };
  const layers: BrickOutput[] = [];

  const pool = (
    id: string,
    cx: number,
    cy: number,
    rx: number,
    ry: number,
    col: string,
    op: number
  ): BrickOutput => ({
    defs: `<radialGradient id="${id}" cx="${n(cx)}" cy="${n(cy)}" r="${n(rx)}" gradientTransform="translate(0 ${n(cy * (1 - ry / rx))}) scale(1 ${n(ry / rx, 4)})" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${col}" stop-opacity="${n(op, 3)}"/>
  <stop offset="0.4" stop-color="${col}" stop-opacity="${n(op * 0.45, 3)}"/>
  <stop offset="0.75" stop-color="${col}" stop-opacity="${n(op * 0.12, 3)}"/>
  <stop offset="1" stop-color="${col}" stop-opacity="0"/>
</radialGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#${id})"/>`,
  });

  // ── Sky ─────────────────────────────────────────────────────────────────────
  layers.push({
    defs: `<linearGradient id="md-sky" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="${zenith}"/>
  <stop offset="0.3" stop-color="${mix(zenith, upper, 0.7)}"/>
  <stop offset="0.48" stop-color="${upper}"/>
  <stop offset="0.6" stop-color="${lowSky}"/>
  <stop offset="0.72" stop-color="${horizonSky}"/>
  <stop offset="1" stop-color="${horizonSky}"/>
</linearGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#md-sky)"/>`,
  });
  // Glow pools sized by the lens, not the frame: a frame-relative pool turns
  // into a round dome on a portrait screen (lesson 4), so it is also dimmer there.
  const glowOp = portrait ? 0.75 : 1;
  layers.push(pool("md-glow", g.x, g.y, 1536 * u, 432 * u, glow, 0.55 * glowOp));
  layers.push(pool("md-glow2", g.x, g.y + 21.6 * u, 537.6 * u, 108 * u, glowCore, 0.6 * glowOp));
  layers.push(
    starField({
      id: "md-st",
      width: W,
      horizonY: 0.42 * H,
      count: 170,
      tints: [cool, warmHaze].map(t => keepLightness(t, 0.82, 0.95)),
      rng: key("stars"),
    })
  );

  // ── Terrain: ridged alpine relief, a valley carved along the river ────────
  // Profile samples per slice. Where a ridge or wall recedes across the
  // screen, every sample column is won by a different slice, so the straight
  // chords between columns notch the crest into saw-teeth one column wide.
  // 840 columns over 3840 px halve those teeth (measured: 420 → 840 → 1680
  // shrink them in step); scaled with the frame width, every platform gets
  // the same pixel pitch.
  const SAMPLES = Math.round((840 * W) / 3840);
  // Detail is band-limited against a fixed angular pitch (the approved
  // monitor look: 420 samples over 3840 px at focal 0.62 · 2160), so the
  // terrain is the same world on every platform and sample count.
  const sampleDx = (z: number) => (2 * ((3840 * 0.54) / (0.62 * 2160)) * z) / 420;
  const relief = ridgedBandLimited(key("terrain"), 6, 0.075);
  const sunX = (g.x - cam.W * 0.5) / cam.focal; // world x per unit z toward the glow
  const riverX = (z: number) => sunX * z * 0.9 + 0.9 * Math.sin(z * 0.3 + 1.5) * Math.min(1, 8 / z);
  const water = 0.02;
  // The right range (east of the river; what the camera sees of it lies at
  // z ≈ 15–35). Its camera-facing slopes turn away from the low sun, so it
  // read as one flat blue mass. It carries spur geometry, is lit from a
  // finer surface, and catches the bounce light of the sunlit left wall
  // (see lightAt). 0 on the left wall and the valley floor.
  const rightRange = (x: number, z: number) =>
    smooth(0.3, 1.5, (x - riverX(z)) / (0.9 + 0.12 * z)) * smooth(13, 20, z);
  // Spurs: ridged noise stretched along z, so the crests run down toward
  // the viewer and each spur has one flank facing the sunlit left wall (west)
  // and one facing east. Domain-warped so the spacing is irregular (no
  // barcode); cells ~3.5 units across, band-limited like the relief.
  const spurRng = key("spurs");
  const spurOct = [valueNoise2D(spurRng, 64), valueNoise2D(spurRng, 64)];
  const spurWarp = valueNoise2D(spurRng, 64);
  const spurs = (x: number, z: number, dx: number) => {
    const wx = x + 2.4 * spurWarp(x * 0.07, z * 0.07);
    let sum = 0;
    let amp = 1;
    let weight = 1;
    let fx = 1 / 3.5;
    let fz = 1 / 11;
    for (const f of spurOct) {
      const keep = smooth(2.5, 5, 1 / fx / dx);
      if (keep <= 0) break;
      let r = 1 - Math.abs(f(wx * fx, z * fz));
      r *= r;
      sum += r * amp * keep * weight;
      weight = Math.min(1, r * 1.6);
      fx *= 2.1;
      fz *= 2.1;
      amp *= 0.4;
    }
    return sum - 0.24; // ≈ the median, so the range keeps its height
  };
  const shoreNoise = valueNoise2D(key("shore"), 64);
  // `lod` > 1 drops more fine octaves: the lighting uses a coarser surface
  // than the silhouette (see `lightAt`).
  const baseHeight = (x: number, z: number, lod = 1) => {
    // Forested slopes near the viewer, a tall range from mid distance on.
    const amp = 0.9 + 17 * smooth(8, 34, z);
    const valleyW = 0.9 + 0.12 * z;
    // Bays and points: the bank wanders with its own noise at two scales
    // (calmer far away, where a bay would show as a one-pixel line).
    const d =
      Math.abs(x - riverX(z)) / valleyW +
      smooth(58, 28, z) *
        (0.2 * shoreNoise(x * 0.9, z * 0.9) + 0.09 * shoreNoise(x * 2.7 + 31, z * 2.7));
    const floor = smooth(0.35, 2.2, d); // 0 on the valley floor, 1 on the flanks
    const dx = lod * sampleDx(z);
    const r = relief(x, z, dx);
    const mR = rightRange(x, z);
    // Spurs live on the mountain flanks, not on the low ground between.
    const spur = mR > 0 ? 0.15 * amp * mR * smooth(0.05, 0.3, r) * spurs(x, z, dx) : 0;
    return amp * r * floor + spur * floor + 0.25 * floor * Math.min(1, z / 10) - 0.15 * (1 - floor);
  };
  // Gullies and ribs cut into the flanks, along the fall line of the smooth
  // relief. They are cached on a polar grid (x/z, ln z; ≈ 6 × 8 px on screen),
  // the same world grid on every platform. Coarsest rib spacing ≈ 250 m.
  const GULLY_AMP = [0.34, 0.17, 0.085];
  const GULLY_CELL = 2.7;
  const gully = gullyNoise(key("gullies"), 3, GULLY_CELL);
  const DU = 0.0045;
  const DV = 0.006;
  const gullyCache = new Map<number, number>();
  const gullyNode = (iu: number, iv: number) => {
    const id = (iu + 4096) * 4096 + iv;
    let v = gullyCache.get(id);
    if (v === undefined) {
      const z = 8 * Math.exp(iv * DV);
      const x = iu * DU * z;
      const e = 0.5;
      const gx = (baseHeight(x + e, z, 3) - baseHeight(x - e, z, 3)) / (2 * e);
      const gz = (baseHeight(x, z + e, 3) - baseHeight(x, z - e, 3)) / (2 * e);
      // Only where there is a slope to run down: none on valley floors.
      const slope = smooth(0.25, 1.1, Math.hypot(gx, gz)) * smooth(9, 15, z);
      v = 0;
      if (slope > 0) {
        const g3 = gully(x, z, gx, gz);
        let cell = GULLY_CELL;
        for (let o = 0; o < 3; o++) {
          v += GULLY_AMP[o] * slope * g3[o] * smooth(3.5, 8, cell / sampleDx(z));
          cell *= 0.47;
        }
      }
      gullyCache.set(id, v);
    }
    return v;
  };
  /** Relief of the gullies at a point: > 0 on ribs, < 0 in gullies. */
  const gullyAt = (x: number, z: number) => {
    if (z <= 9) return 0;
    const fu = x / z / DU;
    const fv = Math.log(z / 8) / DV;
    const iu = Math.floor(fu);
    const iv = Math.floor(fv);
    const a = fu - iu;
    const b = fv - iv;
    return (
      (gullyNode(iu, iv) * (1 - a) + gullyNode(iu + 1, iv) * a) * (1 - b) +
      (gullyNode(iu, iv + 1) * (1 - a) + gullyNode(iu + 1, iv + 1) * a) * b
    );
  };
  const rawHeight = (x: number, z: number, lod = 1) => baseHeight(x, z, lod) + gullyAt(x, z);
  const height = (x: number, z: number) => Math.max(water, rawHeight(x, z));
  /** Surface normal from a central difference of width 2e on a surface of the given lod. */
  const normalAt = (x: number, z: number, e: number, lod = 1) => {
    const hh = (a: number, b: number) => Math.max(water, rawHeight(a, b, lod));
    const dx = (hh(x + e, z) - hh(x - e, z)) / (2 * e);
    const dz = (hh(x, z + e) - hh(x, z - e)) / (2 * e);
    const ny = 1 / Math.hypot(dx, 1, dz);
    return { dx, dz, ny };
  };
  const L = Math.hypot(...sunDir);
  /**
   * Lambert term for shading. A slab's colour is constant downward, so light
   * that varies along x at the scale of one or two profile samples would be
   * extruded into vertical streaks. The light therefore reads a surface
   * without the very finest octave; the silhouette keeps every octave. Near
   * the viewer the footprint widens, a low-pass in depth against thin stacked
   * strata where the slopes are seen almost edge-on.
   *
   * `bounce`: the sunlit left wall is a large warm secondary source for the
   * right range across the valley (direction BOUNCE, west and toward us).
   * The right range's camera-facing slopes cannot see the sun, so this
   * reflected light is what models their spurs and sub-ridges: flanks turned
   * toward the wall warm up, flanks turned away stay cold blue.
   */
  const BOUNCE: V3 = norm3([-0.9, 0.15, -0.35]);
  const lightAt = (x: number, z: number) => {
    // The right range is lit from the finest surface, so its spurs shade.
    const mR = rightRange(x, z);
    const lod = 1.8 - 0.4 * mR;
    const e = (0.07 - 0.059 * smooth(8, 14, z)) * z;
    const { dx, dz, ny } = normalAt(x, z, e, lod);
    const lam = Math.max(0, (-dx * sunDir[0] + sunDir[1] - dz * sunDir[2]) * (ny / L));
    const bounce = mR * Math.max(0, (-dx * BOUNCE[0] + BOUNCE[1] - dz * BOUNCE[2]) * ny);
    return { lam, bounce, ny };
  };
  const waterCol = keepLightness(mix(horizonSky, zenith, 0.5), 0.22, 0.28);

  // Conifer forest below the tree line on all but the steepest slopes.
  // The tree line wanders with noise at two scales: the fine one frays it,
  // the broad one lets forest tongues climb gullies and rock spurs reach down,
  // so the forest edge never runs along one contour (that reads as a hedge or
  // a mesa). Forest gives way to rock over a soft band.
  const lineNoise = valueNoise2D(key("treeline"), 64);
  const tongueNoise = valueNoise2D(key("tongues"), 64);
  const treeline = (x: number, z: number) =>
    1.6 +
    0.1 * z +
    1.1 * lineNoise(x * 0.35, z * 0.35) +
    0.25 * lineNoise(x * 1.7 + 9, z * 1.3) +
    2 * smooth(14, 8, z) +
    1.4 * tongueNoise(x * 0.09, z * 0.09);
  const forestAmount = (x: number, z: number, h: number, ny: number) =>
    smooth(0.45, -0.45, h - treeline(x, z)) * smooth(0.42, 0.62, ny);
  const rockNoise = valueNoise2D(key("rock"), 64);
  const stoneShadow = keepLightness(mix(zenith, rockShadow, 0.35), 0.1, 0.14);
  const stoneLit = keepLightness(mix(alpenglow, stoneShadow, 0.55), 0.26, 0.33);
  const edgeTree = mix(forest, rockShadow, 0.22); // close to the canopy they edge
  const bankCol = mix(forest, rockShadow, 0.25);
  const trees = key("trees");
  const standRng = key("stand");

  const horizonY = cam.horizon * cam.H;
  // The nearest slice must reach the frame's bottom edge on every lens, or a
  // strip of flat slice colour shows below the last river piece.
  const zNear = Math.min(2.4, (0.95 * cam.focal * (cam.eye - water)) / (cam.H - horizonY));
  type Top = { y: number; forest: boolean; top: number };
  const columns = Array.from({ length: SAMPLES + 1 }, () => [] as Top[]);

  /** Colour of the land before haze: snow, bare rock and forest. */
  const landColour = (x: number, z: number, h: number) => {
    const { lam, bounce, ny } = lightAt(x, z);
    const light = Math.min(1, lam * 1.15 + 0.5 * bounce) ** 1.1;
    // Snow slides off steep faces and is blown off the ribs; it stays in the
    // gullies and on ledges. The noise runs in (x, height), so on a steep face
    // it is as detailed downward as across.
    const fine = smooth(1.2, 2.6, 0.4 / sampleDx(z));
    const broad = rockNoise((x + 0.5 * z) * 0.75, h * 1.1);
    // Ledges: thinner in height than they are long, and dipping, so they
    // follow the bedding of the rock instead of the contour lines.
    const ledge = rockNoise((x - 0.4 * z) * 1.7 + 9, h * 3.4 + 1.5 * x);
    const grit = fine * rockNoise((x + 0.3 * z) * 4.1 + 23, h * 5.3);
    const patch = 0.55 * broad + 0.7 * ledge + 0.6 * grit;
    const bareness = 0.74 - 1.5 * ny + 0.55 * gullyAt(x, z) + 0.24 * patch;
    const bare = smooth(-0.05, 0.12, bareness) * smooth(9, 14, z);
    const snow = mix(rockShadow, alpenglow, light);
    const rock = mix(stoneShadow, stoneLit, light * (1 + 0.5 * ledge + 0.5 * grit));
    const ground = mix(snow, rock, 0.9 * bare);
    // Under the canopy the light only lifts the forest a little: the slope
    // reads through its trees, not through bands of lit ground.
    const woods = mix(forest, snow, 0.06 + 0.16 * lam ** 1.5);
    return mix(ground, woods, forestAmount(x, z, h, ny));
  };

  // ── Water: a mirrored world on a rippled surface ──────────────────────────
  // A ray from the eye to a water point leaves it upward in the same azimuth.
  // So each screen column needs one profile of the land behind it; the mirrored
  // ray either hits that land (dark banks, mountains) or reaches the sky.
  const REFL_Z: number[] = [];
  for (let z = 2; z < 70; z *= 1.035) REFL_Z.push(z);
  const colX = (k: number) => cam.W * ((cam.cx ?? 0.5) - 0.54 + (1.08 * k) / SAMPLES);
  const reflCols = new Map<number, { h: number[]; col: Array<V3 | undefined> }>();
  const reflCol = (k: number) => {
    let q = reflCols.get(k);
    if (!q) {
      const ux = (colX(k) - cam.W * (cam.cx ?? 0.5)) / cam.focal;
      const h = REFL_Z.map(z => {
        const hh = height(ux * z, z);
        return hh > water + 0.03 && hh < treeline(ux * z, z) ? hh + 0.25 : hh;
      });
      q = { h, col: [] };
      reflCols.set(k, q);
    }
    return q;
  };
  const lerp3 = (a: V3, b: V3, t: number): V3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];
  const hexOf = (v: V3) => formatHex({ mode: "oklab", l: v[0], a: v[1], b: v[2] });
  const skyStops: Array<[number, V3]> = [
    [0, okl(zenith)],
    [0.3, okl(mix(zenith, upper, 0.7))],
    [0.48, okl(upper)],
    [0.6, okl(lowSky)],
    [0.72, okl(horizonSky)],
  ];
  const poolAt = (px: number, py: number, rx: number, ry: number, cy: number) => {
    const t = Math.hypot((px - g.x) / rx, (py - cy) / ry);
    if (t >= 1) return 0;
    if (t < 0.4) return 1 - (0.55 * t) / 0.4;
    return t < 0.75 ? 0.45 - (0.33 * (t - 0.4)) / 0.35 : 0.12 * (1 - (t - 0.75) / 0.25);
  };
  const [glowLab, coreLab] = [okl(glow), okl(glowCore)];
  /** Sky colour at a screen point, the same gradient and glow pools as above. */
  const skyAt = (px: number, py: number): V3 => {
    const t = Math.max(0, py / H);
    let i = 0;
    while (i < skyStops.length - 2 && skyStops[i + 1][0] < t) i++;
    const [t0, a] = skyStops[i];
    const [t1, b] = skyStops[i + 1];
    let v = lerp3(a, b, Math.min(1, (t - t0) / (t1 - t0)));
    v = lerp3(v, glowLab, 0.55 * glowOp * poolAt(px, py, 1536 * u, 432 * u, g.y));
    return lerp3(v, coreLab, 0.6 * glowOp * poolAt(px, py, 537.6 * u, 108 * u, g.y + 21.6 * u));
  };
  // Ripples: noise whose crests lie across the view and whose size on screen
  // shrinks with the square root of the depth below the horizon, so they get
  // finer with distance and never fall below what a row can show.
  const ripN = [0, 1, 2].map(i => valueNoise2D(key(`ripple${i}`), 64));
  const laneN = valueNoise2D(key("lanes"), 64);
  const rippleAt = (px: number, dy: number) => {
    const r = Math.sqrt(dy);
    const a = (px - g.x) / u / r;
    const b = 3.6 * r;
    const skew = ripN[2](a * 0.09, b * 0.07);
    const w1 = ripN[0](a * 0.24 + 40, b + a * 0.06 + skew);
    const w2 = ripN[1](a * 0.5 + 11, b * 2.1 - a * 0.1);
    const w3 = ripN[2](a * 0.09 + 23, b * 0.4 + 5);
    return 0.55 * w1 + 0.4 * w2 * smooth(60, 260, dy) + 0.35 * w3;
  };
  const deep = okl(keepLightness(mix(waterCol, zenith, 0.6), 0.13, 0.17));
  const pathLab = okl(mix(glow, glowCore, 0.45));
  // Ripples smear the mirror image vertically: many weighted elevations.
  const TAPS = Array.from({ length: 11 }, (_, i): [number, number] => {
    const t = (i - 5) / 5;
    return [Math.exp(0.95 * t), Math.exp(-1.6 * t * t)];
  });
  const tapSum = TAPS.reduce((a, t) => a + t[1], 0);
  for (const t of TAPS) t[1] /= tapSum;
  const waterAt = (k: number, z: number): V3 => {
    const px = colX(k);
    const dy = (cam.focal * (cam.eye - water)) / z / u; // depth below the horizon, monitor px
    const q = reflCol(k);
    // Calm lanes and breezy patches, long across the view.
    const lane = laneN(((px - g.x) / u / Math.sqrt(dy)) * 0.045 + 7, Math.sqrt(dy) * 0.33);
    const rip = rippleAt(px, dy) * (0.75 + 0.5 * lane);
    const s = cam.eye / z;
    let v: V3 = [0, 0, 0];
    let i0 = 0;
    while (i0 < REFL_Z.length && REFL_Z[i0] <= z * 1.01) i0++;
    for (const [m, w] of TAPS) {
      const st = s * m * (1 + 0.5 * rip);
      let c3: V3 | undefined;
      for (let i = i0; i < REFL_Z.length; i++) {
        if (q.h[i] <= water + st * (REFL_Z[i] - z)) continue;
        c3 = q.col[i];
        if (!c3) {
          const zz = REFL_Z[i];
          const xx = ((px - cam.W * (cam.cx ?? 0.5)) / cam.focal) * zz;
          c3 = okl(mix(landColour(xx, zz, height(xx, zz)), atm.haze, hazeAt(atm, zz)));
          q.col[i] = c3;
        }
        break;
      }
      c3 ??= skyAt(px, horizonY - cam.focal * st);
      v = [v[0] + w * c3[0], v[1] + w * c3[1], v[2] + w * c3[2]];
    }
    // Looking down more steeply, less sky is mirrored and the dark body shows.
    v = lerp3(v, deep, 0.45 * smooth(0.15, 1, s));
    // The glow's path: broad, widening toward the viewer, broken by ripples.
    const half = 95 + 0.33 * dy;
    const path = Math.exp(-(((px - g.x) / u / half) ** 2));
    const amt = path * (0.34 + 0.4 * Math.exp(-dy / 420)) * (1 + 0.95 * rip + 0.25 * lane);
    return lerp3(v, pathLab, Math.min(0.8, Math.max(0, amt)));
  };
  /** Water between two kept slices, as thin rows cut at the true waterline. */
  let rowId = 0;
  let pendingZ: number | undefined;
  const waterRows = (s: SliceProfile, far: { xs: number[]; hs: number[] }): string => {
    const { visible, zNext } = s;
    const z = s.z;
    // Far slabs are thinner than a pixel on the water: collect them until a
    // row is worth drawing.
    pendingZ ??= z;
    const zFrom = pendingZ;
    if ((cam.focal * (cam.eye - water)) / zNext - (cam.focal * (cam.eye - water)) / zFrom < 1.6 * u)
      return "";
    pendingZ = undefined;
    const { xs, hs } = far;
    const yOf = (zz: number) => (cam.focal * (cam.eye - water)) / zz;
    let out = "";
    let k = 0;
    while (k <= SAMPLES) {
      if (hs[k] > water + 1e-4) {
        k++;
        continue;
      }
      let e = k;
      let seen = false;
      while (e <= SAMPLES && hs[e] <= water + 1e-4) seen = visible[e++] || seen;
      const k0 = k;
      const k1 = e - 1;
      k = e;
      if (!seen) continue;
      /** World x/z where the ground crosses the water line near sample ks. */
      const edge = (ks: number, dir: -1 | 1, zz: number) => {
        const step = (xs[1] - xs[0]) / z;
        let a = xs[ks] / z;
        let n0 = 0;
        const wet = (uu: number) => rawHeight(uu * zz, zz) <= water;
        while (!wet(a) && n0++ < 12) a -= dir * step;
        if (n0 > 12) return xs[ks] / z;
        let b = a + dir * step;
        n0 = 0;
        while (wet(b) && n0++ < 12) {
          a = b;
          b += dir * step;
        }
        for (let i = 0; i < 9; i++) {
          const m = (a + b) / 2;
          if (wet(m)) a = m;
          else b = m;
        }
        return a;
      };
      const X = (uu: number) => cam.W * (cam.cx ?? 0.5) + cam.focal * uu;
      const y0 = yOf(zFrom) - 1.5;
      const y1 = yOf(zNext);
      const rows = Math.max(1, Math.ceil((y1 - y0) / (Math.min(4, 1.6 + 0.004 * (y0 / u)) * u)));
      let l0 = X(edge(k0, -1, zFrom));
      let r0 = X(edge(k1, 1, zFrom));
      for (let i = 0; i < rows; i++) {
        const ya = y0 + ((y1 - y0) * i) / rows;
        const yb = y0 + ((y1 - y0) * (i + 1)) / rows;
        const l1 = X(edge(k0, -1, (cam.focal * (cam.eye - water)) / yb));
        const r1 = X(edge(k1, 1, (cam.focal * (cam.eye - water)) / yb));
        const zm = (cam.focal * (cam.eye - water)) / ((ya + yb) / 2);
        const labs: V3[] = [];
        for (let m = k0; m <= k1; m++) labs.push(waterAt(m, zm));
        const idx = fitStops(labs, 0.011);
        const x0 = colX(k0);
        const x1 = Math.max(x0 + 1, colX(k1));
        let fill = hexOf(labs[0]);
        if (idx.length > 1) {
          const id = `md-w${rowId++}`;
          out += `<linearGradient id="${id}" x1="${Math.round(x0)}" x2="${Math.round(x1)}" y2="0" gradientUnits="userSpaceOnUse">${idx
            .map(
              m =>
                `<stop offset="${n((colX(k0 + m) - x0) / (x1 - x0), 3).replace(/^0\./, ".")}" stop-color="${hexOf(labs[m])}"/>`
            )
            .join("")}</linearGradient>`;
          fill = `url(#${id})`;
        }
        // One extra pixel below, so neighbouring rows leave no seam.
        const [t, b] = [n(horizonY + ya), n(horizonY + yb + 1)];
        out += `<path d="M${n(l0)} ${t}H${n(r0)}L${n(r1)} ${b}H${n(l1)}Z" fill="${fill}"/>`;
        l0 = l1;
        r0 = r1;
      }
    }
    return out;
  };

  /**
   * The near conifer stand between two kept slices (z1 < z0): trees scattered
   * in world (x, z), so they are not rows along slice lines (lesson 6); each
   * stands on the true ground and is sized by its own distance. Painted after
   * the farther slice and before the nearer one, so nearer ground hides their
   * feet. Density fades out by z ≈ 17, where the edge-only trees take over.
   */
  const stand = (z0: number, z1: number) => {
    const density = 26 * (1 - smooth(7, 17, (z0 + z1) / 2)); // trees per unit²
    const half = ((cam.W * 0.54) / cam.focal) * z0;
    const xc = ((cam.cx ?? 0.5) - 0.5) * (cam.W / cam.focal) * z0;
    let count = density * 2 * half * (z0 - z1);
    const found: Array<{ x: number; y: number; z: number; h: number; w: number; r: number[] }> = [];
    while (count > 0) {
      // Fractional remainders draw a tree with that probability.
      const draw = standRng() < Math.min(1, count);
      count -= 1;
      const zt = z1 + (z0 - z1) * standRng();
      const xt = xc + half * (2 * standRng() - 1);
      const hw = 0.16 + 0.27 * standRng() ** 1.3; // 16–43 m, most trees on the low side
      const r = Array.from({ length: 8 }, () => standRng());
      if (!draw) continue;
      const h0 = height(xt, zt);
      if (h0 <= water + 0.06) continue;
      if (forestAmount(xt, zt, h0, normalAt(xt, zt, 0.02 * zt).ny) < 0.6) continue;
      const base = project(cam, [xt, h0, zt]);
      const hp = (cam.focal * hw) / zt;
      if (base.y - hp > cam.H || base.x < -hp || base.x > cam.W + hp) continue;
      found.push({ x: base.x, y: base.y, z: zt, h: hp, w: hp * (0.26 + 0.08 * r[0]), r });
    }
    if (!found.length) return "";
    found.sort((a, b) => b.z - a.z); // far to near within the gap
    const parts = found.map(t => {
      // A spire of irregular branch tiers; finer tiers on bigger trees.
      const tiers = Math.max(3, Math.min(7, Math.round(t.h / 16)));
      const lean = (t.r[1] - 0.5) * t.w * 0.12;
      const side = (dir: 1 | -1, seed: number) => {
        const pts: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < tiers; i++) {
          const uu = (i + 1) / tiers;
          const j = t.r[(seed + i) % 8];
          const outer = t.w * 0.5 * uu ** 0.85 * (0.82 + 0.36 * j);
          const yy = t.y + t.h * 0.06 - t.h * (1 - uu) * 0.94;
          pts.push({ x: t.x + lean * (1 - uu) + dir * outer, y: yy });
          if (i < tiers - 1)
            pts.push({
              x: t.x + lean * (1 - uu) + dir * outer * 0.38,
              y: yy - t.h * (0.05 + 0.03 * j),
            });
        }
        return pts;
      };
      const tip = { x: t.x + lean, y: t.y + t.h * 0.06 - t.h };
      return `${relPath([tip, ...side(1, 2), ...side(-1, 5).reverse()])}Z`;
    });
    const zm = (z0 + z1) / 2;
    return `<path d="${parts.join("")}" fill="${mix(forest, atm.haze, hazeAt(atm, zm))}"/>`;
  };

  const terrain = terrainSlicesLocal({
    id: "md-t",
    cam,
    atm,
    height,
    light: sunDir,
    zNear,
    zFar: 70,
    // Candidates crowd where the steep walls stand (z 12–45): evenly spaced
    // in 1/z, neighbours there lie 10 px apart on a wall, and every material
    // edge breaks into teeth one column wide.
    depth: t => {
      const inv = [1 / 70, 1 / 45, 1 / 12, 1 / zNear];
      const at = [0, 0.12, 0.7, 1];
      const i = t < at[1] ? 0 : t < at[2] ? 1 : 2;
      return 1 / (inv[i] + ((inv[i + 1] - inv[i]) * (t - at[i])) / (at[i + 1] - at[i]));
    },
    candidates: 3000,
    maxBand: z => (z < 12 ? 12 : 8),
    samples: SAMPLES,
    // Each slice fits its own piecewise-linear gradient; its error lands at
    // different x on neighbouring slices and reads as fine streaks, so the
    // fit is error-bounded (terrainSlicesLocal) and tight.
    tolerance: z => (z < 14 ? 0.012 : 0.02),
    surface: (_lam, x, z, h) => {
      // Open water is painted by waterRows; what shows of this is the wet bank.
      if (h <= water + 1e-4) return bankCol;
      return landColour(x, z, h);
    },
    after: (s, edge) => {
      let out = waterRows(s, edge);
      // Per screen column, a stack of painted slice tops (y, forest, top of
      // the unbroken forest run). A tree is drawn only where it stands
      // against something other than forest — sky, rock or water — because
      // inside the forest mass it would be invisible and only cost bytes.
      const tree = (cam.focal * 0.32) / s.z;
      const e = 0.02 * s.z;
      // Forest only where the surface colour is forest too: same tree line,
      // same slope limit, so no clump floats on bare rock.
      const land = (k: number) => {
        const h = s.hs[k];
        if (h <= water + 0.06 || h >= treeline(s.xs[k], s.z) - 0.2) return false;
        return forestAmount(s.xs[k], s.z, h, normalAt(s.xs[k], s.z, e).ny) > 0.55;
      };
      const forestHere: boolean[] = [];
      const against: boolean[] = [];
      s.pts.forEach((q, k) => {
        if (!s.visible[k]) return;
        const st = columns[k];
        while (st.length && st[st.length - 1].y >= q.y) st.pop();
        const above = st[st.length - 1];
        const runTop = above?.forest ? above.top : q.y;
        against[k] = !above?.forest || above.top > q.y - 0.7 * tree;
        forestHere[k] = land(k);
        st.push({ y: q.y, forest: forestHere[k], top: forestHere[k] ? runTop : q.y });
      });
      if (s.z < 24)
        out += coniferRow(cam, s, {
          hMin: 0.2,
          hMax: 0.45,
          colour: mix(mix(forest, edgeTree, smooth(9, 15, s.z)), atm.haze, hazeAt(atm, s.z)),
          rng: trees,
          where: (_x, _h, k) => forestHere[k] === true && against[k] === true,
        });
      // Near the viewer the canopy itself is the texture: each tree is big
      // enough to stand against the slope behind it.
      if (s.z < 17) out += stand(s.z, s.zNext);
      return out;
    },
  });
  layers.push(terrain);

  layers.push(grainBrick("md-grain", W, H, warmHaze, 0.03));
  return mergeBricks(layers);
}

export function composeMandarian(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(mandarianMotif(p), p);
}
