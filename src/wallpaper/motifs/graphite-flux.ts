/**
 * GraphiteFlux — ink-wash ranges in moonlit fog, seen from a high ridge.
 *
 * Concept: a neutral ink-and-paper night. Layered rolling ranges recede
 * toward the horizon with fog lying in their valleys; two tall, weathered far
 * peaks (and a lower shoulder) rise out of the fog as dark, moon-edged
 * silhouettes inside the moon's halo (shan shui verticality); a long low gap
 * of open fog lies in the middle distance; the darkest, broadest range
 * anchors the bottom-left corner under the text pill.
 *
 * World: one height field (x right, y up, z away). Rolling ranges at
 * irregular distances (z ≈ 9, 20, 40, 62, 96, 150, 235) are smooth,
 * low-octave crest lines with a cosine cross-section (broad crests, no ridged
 * noise), each wandering in depth. The nearest one's thickness drifts along x
 * at two scales: a slow one widens and narrows its crest curvature (and the
 * rim it catches), a finer one makes its front gentler and steeper by turns,
 * i.e. broad low folds running down the fall line. Its crest has a broad
 * saddle right of centre, where the fogged valley behind shows through, and a
 * higher knoll beyond; the z ≈ 20 crest rises on the left. So inside the
 * narrow portrait view the two near crests differ in height and never run as
 * two level lines one above the other (review 3D2-03). The z ≈ 62 range is a
 * submerged swell and the z ≈ 96 range is drowned along most of its length
 * (below the ground, so it leaves no crest line), rising only as a few
 * separated humps; the peaks' feet dissolve into the fog. Far crests are
 * kept clear of eye height: a crest at eye height projects onto the horizon
 * at any distance and flattens into one straight line.
 *
 * Rock: the peaks are convex masses (flanks steepening toward the foot, never
 * a cone or witch hat) with a leaning, off-centre summit and weathering that
 * is part of the height field (review 3D2-03; the old relief vanished at the
 * summit, so every outline top was the same smooth egg): fall-line spurs and
 * gullies from a ridged noise sampled around each peak's axis (≈ 3–4 across
 * the visible front, irregular, gone at the foot), a broken crest from a
 * ridged noise in plain (x, z) on the upper half (sub-summits and notches),
 * and ledges that change with height, so no outline is an ellipse arc. Forms
 * join through a smooth maximum whose width falls to 0 at the form's edge, so
 * no step appears where a form ends.
 *
 * Camera: a high eye (8 units) above the ranges, horizon 0.50 H. Monitor and
 * tablet use focal 0.9 H. The portrait phone frame uses a longer lens
 * (half-FOV tan 0.45) and turns the camera 8° toward the moon, so the scene
 * is not squeezed into a thin band and the moon stays in view; the world
 * itself is identical on every platform.
 *
 * Light: the moon, behind the ranges ≈ 18° right of the view axis and ≈ 15°
 * above the horizon. The light direction is fixed in the world and the moon
 * disc is placed by projecting that direction through the same camera, so the
 * drawn moon and every n·L agree on every platform. Faces turned to the
 * viewer are backlit and dark; crests and the gentle back slopes the high eye
 * can see catch a low-contrast ink-wash Lambert (weight 0.5) and a soft rim.
 * The rim follows forward scattering (strongest looking toward the moon,
 * fading away from it), its threshold drifts along the crest, and on the near
 * crests it comes and goes in pieces of irregular length, so it tapers and
 * breaks. Backlit relief is read from the same normal through two more
 * terms, since n·L cannot light a face turned to the viewer: on rock, the
 * horizontal facing (flanks turned right, toward the moon's azimuth, see the
 * bright sky around it, up to a grazing rim; flanks turned left stay ink) and
 * skylight (faces tilted up), so every spur shows a lit right flank and a dark
 * left one, split at its crest by the turn of the normal; on the near ranges a
 * faint skylight lift only (nearer forms catch more light; their folds and
 * flatter feet read as a soft lift toward the bottom of the portrait frame).
 *
 * Weathering (`weather`, `talus`): the rock's height field also carries
 * joints (grooves), a rough face, and tilted beds of unequal hardness that
 * weather into ledges, stronger in some stretches than in others, plus a scree
 * fan at each peak's foot. The slices shade a smoothed normal; `rockRelief`
 * then gives every 2 px cell the lightness of its true, fine normal minus the
 * smooth one's, dimmed by the fog in front, traced as a few faint isobands
 * (marching squares, one path per level). `crestRelief` does the same with a
 * small turf-and-scree bump, only where the near crests catch the rim light.
 * `wisps` are two thin sheets of domain-warped fog standing in front of the
 * peaks and of the island, in steps of about one 8-bit level, so they have no
 * edge; whatever is nearer covers them.
 *
 * Atmosphere: height fog integrated along each view ray from the eye — a
 * dense valley layer (scale height 1.2, its level swinging by about ±1 unit
 * with low-frequency noise, more and with a softer top far off, so its top
 * makes pools and gaps and never one full-width edge) plus a thin high layer
 * (scale height 6). Optical depth grows with distance, so the base of every
 * range dissolves in proportion to how far away it is, with no drawn mist
 * band; far crests stay darker than the nearer, mistier ranges (backlit). Fog
 * is brightest toward the moon (forward scattering). A light distance haze
 * toward a dark air colour adds the last step of depth.
 *
 * Rendering: depth slices (adapted below from scene3d with a gap-free
 * selection, error-bounded gradient stops and gradient reuse) in four passes
 * whose candidate density suits their depth, with finer samples along the
 * rocks' outlines and each slice filled only as far down as it shows, so the steep peak flanks never
 * comb. The visible band per slice is ≤ 5 px far and ≤ 4 px nearer than
 * z = 30 (9 px left stair-steps in the near rim). Normals in the two nearer
 * passes span ±0.0125 z (≈ 2.5 profile samples), fine enough to resolve the
 * spurs, never one sample wide. A slice reuses the previous gradient when it
 * matches its own colours within the same tolerance; gradient tolerances are
 * 1.3/255 near, 1.8–2/255 in the fogged far passes, which keeps every mode
 * under the element budget.
 *
 * Personal touch: one rock island breaks the fog surface right of centre,
 * toward the moon, where the fog glows brightest. It is an asymmetric outcrop
 * on the drowned z ≈ 40 range (it replaced a symmetric bell, review 3D2-03):
 * a short steep face away from the moon, a long spur tailing off toward it
 * with a lower knob, a weathered crest, and a faint rim of moonlight on its
 * far side, visible from the high eye.
 */
import { mergeBricks } from "../composer.js";
import { MODE_COMPOSERS } from "../modes/index.js";
import type { BrickOutput, BrickParams, ComposedWallpaper } from "../types.js";
import {
  type Camera,
  norm3,
  project,
  relPath,
  type SliceOptions,
  type V3,
  valueNoise2D,
} from "./scene3d.js";
import {
  grainBrick,
  keepLightness,
  lightness,
  mix,
  moonBrick,
  n,
  palest,
  rngFrom,
  shade,
  tone,
} from "./shared.js";

const smoothstep = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Polynomial smooth maximum: joins two forms with a rounded saddle, no crease. */
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
};

/** Low-octave 2-D fbm in about [-1, 1] — smooth, never ridged. */
function fbm2(rng: () => number, octaves: number): (x: number, z: number) => number {
  const layers = Array.from({ length: octaves }, () => valueNoise2D(rng));
  return (x, z) => {
    let s = 0;
    let a = 1;
    let norm = 0;
    let f = 1;
    for (const l of layers) {
      s += a * l(x * f, z * f);
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  };
}

/** A rolling range: a crest line along x at depth z, cosine cross-section in z. */
interface Range {
  z: number;
  /** Half-thickness in z of the cross-section. */
  depth: number;
  /** Optional slow change of that thickness along x (crest curvature). */
  depthAt?: (x: number) => number;
  /** Crest height along world x. */
  crest: (x: number) => number;
  /** How far the crest line wanders in z. */
  wander: number;
}

/** A domed shan-shui peak with straight-to-convex flanks and a rounded top. */
interface Peak {
  x: number;
  z: number;
  h: number;
  rx: number;
  rz: number;
  /** Right-hand width multiplier (asymmetric flanks). */
  skew: number;
  /** Summit offset along x, in units of rx (a leaning, off-centre top). */
  lean: number;
}

// ─── Depth slices with a gap-free selection (adapted from scene3d) ───────────
//
// Same painter's algorithm as scene3d's `terrainSlices`, with one fix in the
// adaptive selection. The original measures the band only in columns where
// the current slice is visible; when that slice is fully hidden (the far end
// of a pass behind a tall range), every band reads 0 and the selection jumps
// straight to the nearest candidate, and candidates visible only where the
// current slice is hidden are skipped (a peak lost half its body this way).
// Here each column tracks the highest outline of every candidate since the
// last kept slice, so nothing visible between two kept slices is lost.
// Gradient stops are also placed differently (see below).

const rgbCache = new Map<string, V3>();
/** sRGB components (0–1) of a #rrggbb colour, as SVG gradients interpolate them. */
function rgbOf(c: string): V3 {
  let v = rgbCache.get(c);
  if (!v) {
    const h = Number.parseInt(c.slice(1, 7), 16);
    v = [((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];
    rgbCache.set(c, v);
  }
  return v;
}

/**
 * `eps(z)`: half-width of the central difference for the normal, as a
 * fraction of z. The default 0.02 z spans ≈ 4 world units at the peaks,
 * wider than their spurs, so it averaged the relief out of the shading; the
 * rock passes use a narrower one (still ≥ 2.5 profile samples, so the light
 * never varies at the scale of one sample and extrudes into a comb).
 */
interface GfSliceOptions extends SliceOptions {
  eps?: (z: number) => number;
  /** Screen x range sampled every `denseStep` px (rock silhouettes). */
  dense?: [number, number];
  denseStep?: number;
}

/** The slicer's own profiles, reused to find what each pixel looks at. */
interface DepthMap {
  zs: number[];
  sx: number[];
  ys: Float32Array[];
}

function depthSlices(o: GfSliceOptions): { defs: string; elements: string; depth: DepthMap } {
  const { cam } = o;
  const L = norm3(o.light);
  const tol = o.tolerance ?? 1 / 255;
  // Screen x of every sample: even spacing, plus finer steps where rock needs
  // an irregular outline.
  const half = cam.W * 0.54;
  const sxs = Array.from(
    { length: o.samples + 1 },
    (_, k) => cam.W / 2 - half + (2 * half * k) / o.samples
  );
  if (o.dense) {
    const [a, b] = o.dense;
    const st = o.denseStep ?? 4;
    const inside: number[] = [];
    for (let x = Math.max(a, sxs[0]); x < Math.min(b, cam.W + st); x += st) inside.push(x);
    const outside = sxs.filter(x => x < a - st / 2 || x > b);
    sxs.length = 0;
    sxs.push(...[...outside, ...inside].sort((p, q) => p - q));
  }
  const S = sxs.length - 1;
  const epsAt = o.eps ?? (() => 0.02);
  const C = o.candidates;
  const zs: number[] = [];
  const prof: Array<{ xs: number[]; hs: number[]; pts: Array<{ x: number; y: number }> }> = [];
  for (let i = 0; i <= C; i++) {
    const z = 1 / (1 / o.zFar + (1 / o.zNear - 1 / o.zFar) * (i / C));
    const xs: number[] = [];
    const hs: number[] = [];
    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= S; k++) {
      const x = ((sxs[k] - cam.W / 2) / cam.focal) * z; // fixed screen x for every slice
      const h = o.height(x, z);
      xs.push(x);
      hs.push(h);
      pts.push(project(cam, [x, h, z]));
    }
    zs.push(z);
    prof.push({ xs, hs, pts });
  }
  // env[i][k]: highest screen point (smallest y) of everything nearer than i.
  const env: number[][] = new Array(C + 1);
  env[C] = new Array(S + 1).fill(cam.H);
  for (let i = C - 1; i >= 0; i--)
    env[i] = env[i + 1].map((e, k) => Math.min(e, prof[i + 1].pts[k].y));

  // Greedy selection. colTop[k] is the highest outline among the candidates
  // from the last kept slice up to j − 1; the band a skipped stretch would
  // leave is the distance from there down to what covers it (slice j or
  // anything nearer). Hidden columns give a band ≤ 0 by construction.
  const kept: number[] = [0];
  let cur = 0;
  const colTop = new Array(S + 1);
  while (cur < C) {
    const maxBand = typeof o.maxBand === "number" ? o.maxBand : o.maxBand(zs[cur]);
    for (let k = 0; k <= S; k++) colTop[k] = prof[cur].pts[k].y;
    let next = cur + 1;
    for (let j = cur + 1; j <= C; j++) {
      let band = 0;
      for (let k = 0; k <= S; k++) {
        const cover = Math.min(prof[j].pts[k].y, env[j][k]);
        band = Math.max(band, cover - colTop[k]);
      }
      if (band > maxBand) break;
      next = j;
      for (let k = 0; k <= S; k++) colTop[k] = Math.min(colTop[k], prof[j].pts[k].y);
    }
    kept.push(next);
    cur = next;
  }

  // What the nearer KEPT slices cover, per column: a slice is filled down to
  // the lowest point it still shows, not to the frame's bottom (most of the
  // render time was overdraw).
  const cover: number[][] = new Array(kept.length);
  cover[kept.length - 1] = new Array(S + 1).fill(cam.H);
  for (let i = kept.length - 2; i >= 0; i--)
    cover[i] = cover[i + 1].map((e, k) => Math.min(e, prof[kept[i + 1]].pts[k].y));

  const defs: string[] = [];
  const els: string[] = [];
  // The last fill emitted, kept with its stops so the next slice can reuse it.
  let last: { fill: string; stops: Array<{ sx: number; rgb: V3 }> } | null = null;
  kept.forEach((ci, idx) => {
    const z = zs[ci];
    const { xs, hs, pts } = prof[ci];
    const nearer = idx + 1 < kept.length ? kept[idx + 1] : -1;
    const front = nearer < 0 ? new Array(S + 1).fill(cam.H) : env[ci];
    const visible = pts.map((q, k) => q.y < front[k] + 1);
    if (!visible.some(Boolean)) return;
    const hz = Math.min(o.atm.max ?? 0.85, 1 - Math.exp(-z / o.atm.visibility));
    const eps = epsAt(z);
    const colour = (k: number) => {
      const x = xs[k];
      const dx = (o.height(x + eps * z, z) - o.height(x - eps * z, z)) / (2 * eps * z);
      const dz = (o.height(x, z + eps * z) - o.height(x, z - eps * z)) / (2 * eps * z);
      const nrm = norm3([-dx, 1, -dz]);
      const lam = Math.max(0, nrm[0] * L[0] + nrm[1] * L[1] + nrm[2] * L[2]);
      return mix(o.surface(lam, x, z, hs[k], nrm), o.atm.haze, hz);
    };
    let floor = 0;
    for (let k = 0; k <= S; k++)
      if (pts[k].y < cover[idx][k] + 1) floor = Math.max(floor, cover[idx][k]);
    floor = Math.min(cam.H, Math.ceil(floor) + 6);
    // Outline: visible samples and their neighbours. A hidden run drops
    // straight to the slice's floor, so no chord can rise into view and the
    // run costs two points.
    const seen = (k: number) => visible[k] || visible[k - 1] || visible[k + 1];
    const outline: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= S; k++) {
      if (seen(k)) outline.push({ x: pts[k].x, y: Math.min(pts[k].y, floor) });
      else if (k === 0 || k === S || seen(k - 1) || seen(k + 1))
        outline.push({ x: pts[k].x, y: floor });
    }
    // Gradient stops: Douglas–Peucker on the colour curve of the visible
    // samples, in sRGB (how SVG interpolates). A stop is kept only where
    // straight interpolation would miss the true colour by more than `tol`
    // (in 0–1 sRGB units), so a smooth ramp costs two stops, not one per step.
    const vis: Array<{ sx: number; col: string; rgb: V3 }> = [];
    for (let k = 0; k <= S; k++) {
      if (!visible[k]) continue;
      const col = colour(k);
      vis.push({ sx: pts[k].x, col, rgb: rgbOf(col) });
    }
    // Reuse: every slice spans the same screen x range, so when the previous
    // fill already matches this slice's colours within `tol` at every visible
    // sample, it is reused as is. The error bound is the same as for a fresh
    // fit (measured against this slice's own colours), but slowly changing
    // stretches (the fog sea, the broad near ranges) cost one gradient per
    // run of slices instead of one per slice.
    if (last && vis.length) {
      const ls = last.stops;
      let j = 0;
      let ok = true;
      for (const v of vis) {
        let rgb: V3;
        if (v.sx <= ls[0].sx) rgb = ls[0].rgb;
        else if (v.sx >= ls[ls.length - 1].sx) rgb = ls[ls.length - 1].rgb;
        else {
          while (ls[j + 1].sx < v.sx) j++;
          const t = (v.sx - ls[j].sx) / (ls[j + 1].sx - ls[j].sx || 1);
          rgb = [0, 1, 2].map(ch => ls[j].rgb[ch] + (ls[j + 1].rgb[ch] - ls[j].rgb[ch]) * t) as V3;
        }
        if (
          Math.abs(rgb[0] - v.rgb[0]) > tol ||
          Math.abs(rgb[1] - v.rgb[1]) > tol ||
          Math.abs(rgb[2] - v.rgb[2]) > tol
        ) {
          ok = false;
          break;
        }
      }
      if (ok) {
        els.push(
          `<path d="${relPath(outline)}V${floor}H${Math.round(pts[0].x)}Z" fill="${last.fill}"/>`
        );
        return;
      }
    }
    const keepStop = new Uint8Array(vis.length);
    keepStop[0] = 1;
    keepStop[vis.length - 1] = 1;
    const todo: Array<[number, number]> = [[0, vis.length - 1]];
    while (todo.length) {
      const [a, b] = todo.pop() as [number, number];
      let worst = 0;
      let wi = -1;
      const span = vis[b].sx - vis[a].sx || 1;
      for (let i = a + 1; i < b; i++) {
        const t = (vis[i].sx - vis[a].sx) / span;
        let err = 0;
        for (let ch = 0; ch < 3; ch++) {
          const lerp = vis[a].rgb[ch] + (vis[b].rgb[ch] - vis[a].rgb[ch]) * t;
          err = Math.max(err, Math.abs(lerp - vis[i].rgb[ch]));
        }
        if (err > worst) {
          worst = err;
          wi = i;
        }
      }
      if (wi >= 0 && worst > tol) {
        keepStop[wi] = 1;
        todo.push([a, wi], [wi, b]);
      }
    }
    const stops = vis.filter((_, i) => keepStop[i] === 1);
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
    last = { fill, stops };
    els.push(`<path d="${relPath(outline)}V${floor}H${Math.round(x0)}Z" fill="${fill}"/>`);
  });
  return {
    defs: defs.join("\n"),
    elements: `<g id="${o.id}">${els.join("")}</g>`,
    depth: { zs, sx: sxs, ys: prof.map(q => Float32Array.from(q.pts, t => t.y)) },
  };
}

// ─── Isobands: fine relief as a few smooth-edged paths ───────────────────────
/**
 * Closed outlines of {value ≥ level} on a raster (marching squares), as one
 * path. Fine shading that would cost a gradient stop per ripple per slice is
 * computed per raster cell instead and traced at a few low-contrast levels:
 * thousands of features, a handful of elements. Holes run the other way round,
 * so the default non-zero fill rule leaves them open.
 */
function isoPath(
  f: Float32Array,
  w: number,
  h: number,
  level: number,
  at: { x: number; y: number; step: number },
  minPts: number
): string {
  const v = (i: number, j: number) =>
    i <= 0 || j <= 0 || i >= w - 1 || j >= h - 1 ? -1e3 : f[j * w + i] - level;
  // Edge ids: 2·cell for the edge to the right of a node, +1 for the one below.
  const next = new Int32Array(2 * w * h).fill(-1);
  const link = (a: number, b: number) => {
    next[a] = b;
  };
  for (let j = 0; j < h - 1; j++)
    for (let i = 0; i < w - 1; i++) {
      const a = v(i, j);
      const b = v(i + 1, j);
      const c = v(i + 1, j + 1);
      const d = v(i, j + 1);
      const code = (a >= 0 ? 8 : 0) | (b >= 0 ? 4 : 0) | (c >= 0 ? 2 : 0) | (d >= 0 ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const T = 2 * (j * w + i);
      const L = T + 1;
      const R = 2 * (j * w + i + 1) + 1;
      const B = 2 * ((j + 1) * w + i);
      // Inside stays on the right-hand side of every segment.
      if (code === 1) link(B, L);
      else if (code === 2) link(R, B);
      else if (code === 3) link(R, L);
      else if (code === 4) link(T, R);
      else if (code === 5) {
        link(T, L);
        link(B, R);
      } else if (code === 6) link(T, B);
      else if (code === 7) link(T, L);
      else if (code === 8) link(L, T);
      else if (code === 9) link(B, T);
      else if (code === 10) {
        link(L, B);
        link(R, T);
      } else if (code === 11) link(R, T);
      else if (code === 12) link(L, R);
      else if (code === 13) link(B, R);
      else link(L, B);
    }
  const point = (e: number) => {
    const cell = e >> 1;
    const i = cell % w;
    const j = (cell - i) / w;
    const a = v(i, j);
    const b = e & 1 ? v(i, j + 1) : v(i + 1, j);
    const t = a <= -999 || b <= -999 ? 0.5 : a / (a - b);
    return {
      x: at.x + at.step * (i + (e & 1 ? 0 : t)),
      y: at.y + at.step * (j + (e & 1 ? t : 0)),
    };
  };
  const out: string[] = [];
  for (let e0 = 0; e0 < next.length; e0++) {
    if (next[e0] < 0) continue;
    const pts: Array<{ x: number; y: number }> = [];
    let e = e0;
    while (next[e] >= 0) {
      pts.push(point(e));
      const nx = next[e];
      next[e] = -1;
      e = nx;
    }
    if (pts.length < minPts) continue;
    const slim = simplify(pts, 0.55);
    if (slim.length > 2) out.push(`${relPath(slim)}z`);
  }
  return out.join("");
}

/** Douglas–Peucker with an explicit stack; keeps the first and last point. */
function simplify(pts: Array<{ x: number; y: number }>, tol: number) {
  const keep = new Uint8Array(pts.length);
  const mid = pts.length >> 1;
  keep[0] = keep[mid] = keep[pts.length - 1] = 1;
  const todo: Array<[number, number]> = [
    [0, mid],
    [mid, pts.length - 1],
  ];
  while (todo.length) {
    const [a, b] = todo.pop() as [number, number];
    const ux = pts[b].x - pts[a].x;
    const uy = pts[b].y - pts[a].y;
    const l = Math.hypot(ux, uy);
    let worst = tol;
    let wi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[i].x - pts[a].x;
      const py = pts[i].y - pts[a].y;
      const e = l < 1e-6 ? Math.hypot(px, py) : Math.abs(ux * py - uy * px) / l;
      if (e > worst) {
        worst = e;
        wi = i;
      }
    }
    if (wi >= 0) {
      keep[wi] = 1;
      todo.push([a, wi], [wi, b]);
    }
  }
  return pts.filter((_, i) => keep[i] === 1);
}

/** One raster window (screen px) of a pass: the depth z each cell shows, 0 = none. */
interface Raster {
  x0: number;
  y0: number;
  step: number;
  cols: number;
  rows: number;
  z: Float32Array;
}
function rasterDepth(
  d: DepthMap,
  box: [number, number, number, number],
  step: number,
  H: number
): Raster {
  const [x0, y0, x1, y1] = box;
  const cols = Math.ceil((x1 - x0) / step) + 1;
  const rows = Math.ceil((y1 - y0) / step) + 1;
  const S = d.sx.length - 1;
  const C = d.zs.length - 1;
  const col = new Float32Array((S + 1) * rows);
  for (let k = 0; k <= S; k++) {
    if (d.sx[k] < x0 - 60 || d.sx[k] > x1 + 60) continue;
    let e = H;
    for (let i = C - 1; i >= 0; i--) {
      const y = d.ys[i][k];
      if (y >= e) continue;
      const yN = d.ys[i + 1][k];
      const hi = Math.min(rows - 1, Math.floor((e - y0) / step));
      for (let r = Math.max(0, Math.ceil((y - y0) / step)); r <= hi; r++) {
        const t = Math.max(0, Math.min(1, (yN - (y0 + r * step)) / (yN - y || 1)));
        col[r * (S + 1) + k] = d.zs[i + 1] + (d.zs[i] - d.zs[i + 1]) * t;
      }
      e = y;
    }
  }
  const z = new Float32Array(cols * rows);
  let k = 0;
  for (let i = 0; i < cols; i++) {
    const sx = x0 + i * step;
    while (k < S - 1 && d.sx[k + 1] < sx) k++;
    const f = Math.min(1, Math.max(0, (sx - d.sx[k]) / (d.sx[k + 1] - d.sx[k])));
    for (let j = 0; j < rows; j++) {
      const a = col[j * (S + 1) + k];
      const b = col[j * (S + 1) + k + 1];
      // A jump in depth is a silhouette: never interpolated across.
      if (a > 0 && b > 0 && Math.abs(a - b) < 0.05 * a) z[j * cols + i] = a + (b - a) * f;
    }
  }
  return { x0, y0, step, cols, rows, z };
}

export function graphiteFluxMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = (part: string) => rngFrom(`${p.seedId}-${p.harmonyMode}-graphite-flux-${part}`);
  const bgL = lightness(c.bg);
  const portrait = H > W;

  // ── Value plan: neutral ink and paper; lightness guarded per role. ─────────
  // Mist keeps only a trace of the palette's palest hue, so it stays grey in
  // every mode (monochromatic has C ≈ 0.12 in every slot).
  const mist = keepLightness(
    tone(palest([c.tags, c.strings, c.functions, c.constants, c.variables, c.attributes]), 0.12),
    0.82,
    0.92
  );
  const zenith = shade(c.bg, 0.76);
  const skyMid = keepLightness(mix(c.bg, mist, 0.1), bgL + 0.035, bgL + 0.06);
  const skyLow = keepLightness(mix(c.bg, mist, 0.2), bgL + 0.09, bgL + 0.12);
  // Air is a little darker than the glowing horizon sky: far ranges fade
  // toward it and stay dark silhouettes against the glow (backlit).
  const air = keepLightness(mix(c.bg, mist, 0.04), bgL - 0.01, bgL + 0.01);
  const inkShadow = shade(c.bg, 0.5); // viewer-facing, backlit faces
  const inkLit = keepLightness(mix(c.bg, mist, 0.2), bgL + 0.06, bgL + 0.12);
  const rimLit = keepLightness(mix(c.bg, mist, 0.45), bgL + 0.18, bgL + 0.26);
  const fogDim = keepLightness(mix(c.bg, mist, 0.18), bgL + 0.08, bgL + 0.11);
  const fogBright = keepLightness(mix(c.bg, mist, 0.55), bgL + 0.32, bgL + 0.38);

  // ── One camera, one light, one atmosphere. ─────────────────────────────────
  // Portrait: a longer lens (half-FOV tan 0.45) so the ranges are not
  // squeezed into a thin band, and the camera turned 8° toward the moon so
  // its azimuth stays in the narrower view. Landscape: no turn.
  const horizon = 0.5;
  const cam: Camera = { W, H, horizon, eye: 8, focal: portrait ? W / 0.9 : 0.9 * H };
  const horizonY = horizon * H;
  const yaw = portrait ? (8 * Math.PI) / 180 : 0;
  const cyaw = Math.cos(yaw);
  const syaw = Math.sin(yaw);
  /** Camera (x, z) → world (x, z): the world never moves, only the view turns. */
  const toWorld = (x: number, z: number): [number, number] => [
    x * cyaw + z * syaw,
    -x * syaw + z * cyaw,
  ];
  // Toward the moon (world): ≈ 18° right of north, ≈ 15° above the horizon,
  // low enough that the far peaks stand inside its halo; L is that direction
  // in camera space, used for the moon disc, n·L and the fog's scattering.
  const Lw = norm3([0.298, 0.259, 0.919]);
  const L: V3 = [Lw[0] * cyaw - Lw[2] * syaw, Lw[1], Lw[0] * syaw + Lw[2] * cyaw];
  const moon = {
    cx: W * 0.5 + (cam.focal * L[0]) / L[2],
    cy: horizonY - (cam.focal * L[1]) / L[2],
    r: 0.0215 * (W + H),
  };
  // Distance haze stays light: depth here comes mostly from the height fog.
  const atm = { haze: air, visibility: 260, max: 0.3 };

  const layers: BrickOutput[] = [];

  // ── Sky: anchored to the camera's horizon, a tight halo and a faint wash. ─
  const hz = (y: number) => n(Math.min(1, Math.max(0, y / H)), 3);
  layers.push({
    defs: `<linearGradient id="gf-sky" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="${zenith}"/>
  <stop offset="${hz(horizonY * 0.55)}" stop-color="${mix(zenith, skyMid, 0.7)}"/>
  <stop offset="${hz(horizonY * 0.85)}" stop-color="${skyMid}"/>
  <stop offset="${hz(horizonY)}" stop-color="${skyLow}"/>
  <stop offset="1" stop-color="${skyLow}"/>
</linearGradient>
<radialGradient id="gf-halo" cx="${n(moon.cx)}" cy="${n(moon.cy)}" r="${n(moon.r * 5)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${mist}" stop-opacity="0.22"/>
  <stop offset="0.25" stop-color="${mist}" stop-opacity="0.08"/>
  <stop offset="0.6" stop-color="${mist}" stop-opacity="0.018"/>
  <stop offset="1" stop-color="${mist}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="gf-wash" cx="${n(moon.cx)}" cy="0" r="${n(W * 0.55)}" gradientTransform="translate(0 ${n(horizonY)}) scale(1 0.42)" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${mist}" stop-opacity="0.07"/>
  <stop offset="0.5" stop-color="${mist}" stop-opacity="0.025"/>
  <stop offset="1" stop-color="${mist}" stop-opacity="0"/>
</radialGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#gf-sky)"/>
<rect width="${W}" height="${H}" fill="url(#gf-wash)"/>
<rect width="${W}" height="${H}" fill="url(#gf-halo)"/>`,
  });
  layers.push(
    moonBrick({
      pre: "gf",
      cx: moon.cx,
      cy: moon.cy,
      r: moon.r,
      terminator: 0.6,
      rotate: -24,
      light: keepLightness(mist, 0.86, 0.95),
      warm: tone(c.functions, 0.25),
      dark: c.bg,
      rng: key("moon"),
    })
  );

  // ── World: rolling ranges, a submerged swell, two far peaks. ───────────────
  const crestNoise = fbm2(key("crest"), 3);
  const wanderNoise = valueNoise2D(key("wander"));
  const groundNoise = fbm2(key("ground"), 2);
  const shoulder = valueNoise2D(key("shoulder"));
  const curv = valueNoise2D(key("curv"));
  const spurs = valueNoise2D(key("spurs"));
  const spurs2 = valueNoise2D(key("spurs2"));
  // Each range samples its own row of the crest noise (row index = id), at a
  // scale tied to its distance so every range shows a few broad humps on screen.
  const roll = (id: number, x: number, scale: number) => crestNoise(x / scale, id * 3.7);
  const ranges: Range[] = [
    // Darkest near range: broad, highest on the left (under the text pill),
    // lower toward the right, always above the fog.
    // Its cross-section thickness drifts slowly along x, so the crest's
    // curvature (and with it the band of normals that catches the rim)
    // widens and narrows instead of running at one width (review 3D1-09).
    // Its front also carries broad folds: a second, finer drift of the
    // thickness (cells ≈ 2 units) makes the slope gentler and steeper by
    // turns along x, i.e. low spurs and gullies running down the fall line,
    // which the skylight picks out in the lower third of the portrait frame
    // (review 3D2-03). A broad saddle right of centre lets the fogged valley
    // behind show through, and a knoll beyond it rises higher, so the crest
    // never runs level across the narrow portrait view.
    {
      z: 9,
      depth: 5,
      depthAt: x => 5 * (1 + 0.42 * curv(x * 0.11, 0.7) + 0.2 * curv(x * 0.45 + 7.3, 3.1)),
      wander: 0.8,
      crest: x =>
        4.1 +
        1.3 * smoothstep(4, -9, x) +
        0.5 * roll(1, x, 4.5) -
        0.85 * Math.exp(-(((x - 0.8) / 1.9) ** 2)) +
        0.75 * Math.exp(-(((x - 4.7) / 2.1) ** 2)),
    },
    // The rolling middle range in front of the gap, fog lying at its foot;
    // humps of unequal height so its crest is no level strip on mobile.
    {
      z: 20,
      depth: 7,
      wander: 1.8,
      crest: x => 3.2 + 1.6 * roll(2, x, 7) + 1.1 * Math.exp(-(((x + 2.5) / 3.6) ** 2)),
    },
    // Under the fog everywhere; the island right of centre is its own
    // outcrop (see `outcrop` below).
    { z: 40, depth: 10, wander: 2.5, crest: x => 0.6 + 0.3 * roll(3, x, 12) },
    // A submerged swell that only shapes the fog's brightness in the gap.
    { z: 62, depth: 14, wander: 4, crest: x => 0.9 + 0.4 * roll(4, x, 20) },
    // Far crests keep clear of eye height (8): a crest at eye height projects
    // onto the horizon at any distance and flattens into one straight line.
    // This one stays below it and is drowned along most of its length: it
    // surfaces only as a few separated humps of unequal height. A continuous
    // crest here was the full-width "fog shelf" edge at y ≈ 562–602 (review
    // 3D1-09); where it is drowned, the peaks' feet and the far range's
    // lower slopes dissolve gradually into the valley fog instead.
    {
      z: 96,
      depth: 22,
      wander: 15,
      // Drowned stretches sink below the ground (0.35 ± 0.3), so they leave
      // no crest at all: even a low crest inside the fog drew a faint
      // straight line across the peaks' feet.
      crest: x => 0.1 + 6.4 * smoothstep(0.08, 0.5, roll(5, x, 30)) * (0.7 + 0.3 * roll(8, x, 11)),
    },
    { z: 150, depth: 38, wander: 18, crest: x => 15.5 + 5 * roll(6, x, 40) },
    // The farthest range stays above eye height across the whole view.
    { z: 235, depth: 60, wander: 22, crest: x => 25 + 8 * roll(7, x, 62) },
  ];
  const peaks: Peak[] = [
    { x: 6, z: 92, h: 23, rx: 11, rz: 11, skew: 1.25, lean: 0.16 },
    // A lower shoulder on the main peak's left flank breaks its symmetry.
    { x: -3.5, z: 97, h: 13.5, rx: 7.5, rz: 7.5, skew: 1.1, lean: -0.12 },
    { x: 24, z: 106, h: 18, rx: 10.5, rz: 10.5, skew: 0.85, lean: -0.2 },
  ];
  const summitN = valueNoise2D(key("summit"));
  /** Ridged value (0–1, sharp crest at 1, rounded trough at 0) of a noise. */
  const ridgedAt = (nz: (a: number, b: number) => number, a: number, b: number) => {
    const v = 1 - Math.abs(nz(a, b));
    return v * v * (3 - 2 * v);
  };
  /**
   * One peak's height (or −1 outside it). A convex mass (flanks steepening
   * toward the foot, never a cone or witch hat) with weathered relief that is
   * part of the height field (review 3D2-03: the old relief was gone at the
   * summit, so every outline top was the same smooth egg):
   * - fall-line spurs and gullies from a ridged noise sampled on a circle
   *   around the axis (no angular seam), ≈ 3–4 across the visible front,
   *   each ≥ 10 profile samples wide; its coordinate drifts with the radius,
   *   so the spurs curve a little as they run down;
   * - a broken crest: a ridged noise in plain (x, z) on the upper half
   *   (cells ≈ 3 units, not angular, which would pinch at the axis), so the
   *   top splits into sub-summits and notches;
   * - ledges that change with height (a concentric term), so no outline is
   *   an ellipse arc. Relief dies at the foot, where the fog takes over.
   */
  // Blend width of the last form evaluated: it falls to 0 at the form's
  // edge, so the smooth-max saddle adds no step where the form ends.
  let blendK = 0;
  const join = (h: number, f: number) => (blendK > 1e-3 ? smax(h, f, blendK) : Math.max(h, f));
  const jointN = valueNoise2D(key("joints"));
  const roughN = fbm2(key("rough"), 3);
  const bedN = valueNoise2D(key("beds"));
  /**
   * Weathering of a rock face, part of the height field (`u` = scale of the
   * outcrop, 1 for the peaks): joints cut grooves down the faces, the face
   * itself is rough, and tilted beds of unequal hardness weather into ledges
   * (each bed rises gently, then steeply), so outlines step and notch and the
   * normals carry strata. `m` fades it out toward the foot.
   */
  const weather = (h: number, x: number, z: number, u: number, m0: number, top: number) => {
    if (m0 <= 0) return h;
    // Gentler near the summit, where grooves would leave needles standing.
    const m = m0 * (1 - 0.5 * top);
    const crack = (s: number, o: number) =>
      smoothstep(0.8, 1, 1 - Math.abs(jointN(x / (s * u) + o, z / (s * u) - o)));
    let y =
      h +
      u *
        m *
        (1.5 * roughN(x / (2.6 * u), z / (2.6 * u)) +
          0.7 * roughN(x / (0.95 * u) + 7, z / (0.95 * u)) -
          1.3 * crack(2.3, 0) -
          0.6 * crack(1.1, 17));
    const t = u * 2.1;
    const dip = 0.2 * x + 0.12 * z + 0.9 * u * bedN(x / (6 * u), z / (6 * u));
    const b = (y + dip) / t + 0.45 * bedN((y + dip) / (3.1 * u), 40.5);
    const f = b - Math.floor(b);
    // Beds differ in hardness, and whole stretches of a face are massive.
    const hard =
      (0.3 + 0.7 * smoothstep(-0.6, 0.6, bedN(Math.floor(b) * 1.37 + 0.5, 9.5))) *
      smoothstep(-0.75, 0.05, bedN(x / (4.2 * u) + 23, (z + y) / (4.2 * u)));
    y += t * m * 0.8 * hard * (smoothstep(0.35, 0.95, f) - f);
    return y;
  };
  /** Scree fan around a foot: straight ~38° slope, lobed, rough. */
  const talus = (
    r0: number,
    ca: number,
    sa: number,
    x: number,
    z: number,
    H0: number,
    u: number
  ) => {
    const fan = 1 + 0.35 * shoulder(2.6 * ca + x * 0.02 + 11, 2.6 * sa + 5);
    return (H0 * fan * (1.13 - r0)) / 0.42 + 0.25 * u * roughN(x / (0.8 * u), z / (0.8 * u));
  };
  const peakHeight = (pk: Peak, x: number, z: number) => {
    const dz = z - pk.z;
    // The summit leans off the axis: the offset fades toward the foot.
    const d0 = Math.hypot((x - pk.x) / pk.rx, dz / pk.rz);
    const dx = x - pk.x - pk.lean * pk.rx * Math.max(0, 1 - d0) ** 2;
    const ux = dx / (pk.rx * (dx > 0 ? pk.skew : 1));
    const uz = dz / pk.rz;
    const r0 = Math.hypot(ux, uz);
    if (r0 > 1.15) return -1;
    // Low-frequency shoulders on the flanks; the mass itself stays convex.
    const rr = r0 * (1 + 0.09 * shoulder(dx * 0.3 + pk.x, dz * 0.3));
    const ca = ux / (r0 || 1);
    const sa = uz / (r0 || 1);
    blendK = 0;
    const scree = r0 > 0.6 ? talus(r0, ca, sa, x, z, 0.17 * pk.h, 1) : -1;
    if (rr >= 1) return scree;
    const flank = smoothstep(0.12, 0.42, rr) * (1 - smoothstep(0.8, 1, rr));
    const spur = ridgedAt(spurs, 1.15 * ca + 0.8 * rr + pk.x * 1.7, 1.15 * sa + pk.z * 0.37) - 0.5;
    const fine = ridgedAt(spurs2, 2.6 * ca + 1.1 * rr + pk.x, 2.6 * sa + pk.z * 0.21) - 0.5;
    const ledge = shoulder(rr * 4.2 + pk.x, ca * 1.3 + sa * 0.7 + pk.z * 0.1);
    const crown = 1 - smoothstep(0.25, 0.6, rr);
    const knobs = ridgedAt(summitN, dx * 0.34 + pk.x * 0.9, dz * 0.34 + pk.z * 0.53) - 0.55;
    const relief =
      flank * (0.36 * spur + 0.07 * ledge) +
      smoothstep(0.35, 0.65, rr) * (1 - smoothstep(0.85, 1, rr)) * 0.09 * fine +
      crown * 0.16 * knobs;
    blendK = 1.5 * smoothstep(1, 0.85, rr);
    const rock = pk.h * ((1 - rr ** 1.6) ** 0.9 + relief);
    return Math.max(scree, weather(rock, x, z, 1, 1 - smoothstep(0.8, 0.98, rr), crown));
  };
  /**
   * The lone island (personal touch): an outcrop on the drowned z ≈ 40 range,
   * right of centre toward the moon. It replaces round 2's Gaussian bell
   * (review 3D2-03) with an asymmetric rock: its long axis runs obliquely
   * (back-left to front-right), the face away from the moon is short and
   * steep, a long spur tails off toward the moon with a second, lower knob on
   * it, and the same ridged weathering as the peaks breaks its crest.
   */
  const OC = { x: 11, z: 40, h: 5.3, rot: (-28 * Math.PI) / 180 };
  const ocCos = Math.cos(OC.rot);
  const ocSin = Math.sin(OC.rot);
  const outcrop = (x: number, z: number) => {
    const dx = x - OC.x;
    const dz = z - OC.z;
    const u = dx * ocCos + dz * ocSin; // along the spur, + toward the moon side
    const v = -dx * ocSin + dz * ocCos;
    const ru = u / (u < 0 ? 2.9 : 7.4);
    const rv = v / (v < 0 ? 3.6 : 5.6);
    const r0 = Math.hypot(ru, rv);
    if (r0 > 1.15) return -1;
    const rr = r0 * (1 + 0.12 * shoulder(dx * 0.5 + 40, dz * 0.5));
    if (rr >= 1) return -1;
    const ca = ru / (r0 || 1);
    const sa = rv / (r0 || 1);
    const flank = smoothstep(0.15, 0.45, rr) * (1 - smoothstep(0.75, 1, rr));
    const spur = ridgedAt(spurs, 1.3 * ca + 0.9 * rr + 31, 1.3 * sa + 7) - 0.5;
    const knob = 0.16 * Math.exp(-(((u - 4.4) / 1.3) ** 2 + (v / 1.6) ** 2));
    const crown = 1 - smoothstep(0.3, 0.7, rr);
    const knobs = ridgedAt(summitN, dx * 0.6 + 50, dz * 0.6 + 11) - 0.55;
    blendK = 0.9 * smoothstep(1, 0.85, rr);
    const rock =
      OC.h * ((1 - rr ** 1.35) ** 1.15 + knob + flank * 0.3 * spur + crown * 0.14 * knobs);
    return weather(rock, x, z, 0.43, 0.9 * (1 - smoothstep(0.75, 0.97, rr)), crown);
  };
  /** 0–1: how much (x, z) belongs to rock (the peaks and the island). */
  const rockAt = (x: number, z: number) => {
    let m = 0;
    for (const pk of peaks) {
      const d = Math.hypot((x - pk.x) / (pk.rx * 1.2), (z - pk.z) / pk.rz);
      m = Math.max(m, 1 - smoothstep(0.95, 1.2, d));
    }
    const ou = (x - OC.x) / 7.4;
    const ov = (z - OC.z) / 5.6;
    return Math.max(m, 1 - smoothstep(0.95, 1.25, Math.hypot(ou, ov)));
  };
  const height = (x: number, z: number) => {
    let h = 0.35 + 0.3 * groundNoise(x * 0.08, z * 0.08);
    ranges.forEach((r, i) => {
      const zc = r.z + r.wander * wanderNoise(x / (r.z * 0.6), i * 5.3);
      const u = (z - zc) / (r.depthAt ? r.depthAt(x) : r.depth);
      if (u <= -1 || u >= 1) return;
      h = smax(h, r.crest(x) * (0.5 + 0.5 * Math.cos(Math.PI * u)), 0.8);
    });
    const oc = outcrop(x, z);
    if (oc > 0) h = join(h, oc);
    for (const pk of peaks) {
      const ph = peakHeight(pk, x, z);
      if (ph > 0) h = join(h, ph);
    }
    return h;
  };

  // ── Surface: ink-wash Lambert, rim light, then altitude fog. ───────────────
  const fogLevel = fbm2(key("fog"), 2);
  // Optical depth of an exponential layer (density rho·e^(−y/s)) along the
  // straight ray from the eye to a point at height h, distance dist.
  const rayDepth = (dist: number, h: number, rho: number, s: number) => {
    const a = Math.min(h, cam.eye);
    const b = Math.max(h, cam.eye);
    const f =
      b - a < 1e-3 ? Math.exp(-a / s) : (s * (Math.exp(-a / s) - Math.exp(-b / s))) / (b - a);
    return rho * dist * f;
  };
  const fogBody = valueNoise2D(key("fogbody"));
  const rimVar = valueNoise2D(key("rim"));
  const rimPieces = valueNoise2D(key("rimpieces"));
  const surface = (lam: number, x: number, z: number, h: number, nrm: V3) => {
    const [wx, wz] = toWorld(x, z);
    const lit = smoothstep(0.05, 0.6, lam);
    let col = mix(inkShadow, inkLit, 0.5 * lit);
    // Backlit relief. n·L cannot light the faces turned to the viewer (the
    // moon is behind), so their relief reads through two other terms of the
    // same normal: skylight (faces tilted up see more of the sky) and the
    // moon side (faces turned right, toward the moon's azimuth, see the
    // bright sky around it; faces turned left see only the dark sky). `hx`
    // is the horizontal facing (−1 left, 0 toward the viewer, +1 right). On
    // rock (the peaks and the island) the two model spurs, gullies and the
    // broken crest (review 3D2-03): each spur has a lit right flank and a
    // dark left one, which the crisp turn of the normal at the spur crest
    // separates. The near ranges, smooth and close, take a skylight lift
    // instead (nearer forms catch more light; their broad folds and the
    // flatter foot read as a soft lift toward the bottom of the portrait
    // frame) and only a trace of the moon side, so they stay calm (lesson 3).
    const rock = rockAt(wx, wz);
    const near = smoothstep(32, 22, z);
    const hx = nrm[0] / (Math.hypot(nrm[0], nrm[2]) || 1);
    const up = smoothstep(0.05, 0.85, nrm[1]);
    if (rock > 0) {
      // Faces turned toward the viewer or left stay ink-dark; the more a
      // flank turns right, the more of the moonward sky it sees, up to a
      // grazing rim of moonlight on the flanks turned furthest.
      const side = smoothstep(-0.1, 0.8, hx);
      const flank = mix(inkLit, rimLit, 0.7 * side);
      col = mix(col, flank, rock * (0.05 + 0.95 * side) * (0.6 + 0.4 * up));
      // Ledges and scree look up at the night sky wherever they face.
      col = mix(col, inkLit, rock * 0.6 * smoothstep(0.3, 0.9, nrm[1]));
    }
    if (near > 0) {
      const sky = smoothstep(0.45, 0.97, nrm[1]);
      col = mix(
        col,
        inkLit,
        near * (0.16 + 0.42 * sky) * (0.75 + 0.25 * smoothstep(-0.5, 0.5, hx))
      );
    }
    // Rim: only crest tops and the gentle back slopes the high eye can see
    // turn far enough toward the moon to pass this threshold. Its strength
    // follows the forward scattering of a backlit edge (strongest looking
    // toward the moon, fading away from it) and its threshold drifts slowly
    // along the crest. On the long near crests (z < 30) the rim also comes
    // and goes in pieces of irregular length along the crest (a noise that
    // reaches zero), so even where the view looks toward the moon (the whole
    // portrait frame) it tapers and breaks instead of running as one even
    // line (review 3D1-09, lesson 1). The lone island keeps its full rim.
    const vd = norm3([x, h - cam.eye, z]);
    const cosV = vd[0] * L[0] + vd[1] * L[1] + vd[2] * L[2];
    const fwd = Math.min(1, 1.35 * ((1 + cosV) / 2) ** 8);
    const drift = 0.1 * rimVar(wx * 0.16, wz * 0.16);
    const pieces = smoothstep(-0.15, 0.35, rimPieces(wx * 0.35, wz * 0.35));
    const along = 1 + (pieces - 1) * smoothstep(30, 20, z);
    col = mix(col, rimLit, 0.7 * fwd * along * smoothstep(0.3 + drift, 0.62 + drift, lam));
    // Height fog, integrated along the view ray from the eye: a dense valley
    // layer (scale height 1.2, its level wandering with low-frequency noise
    // so its edge is never one contour) and a thin high layer (scale height 6)
    // that dissolves the lower slopes of the far ranges with distance.
    const dist = Math.hypot(x, h - cam.eye, z);
    // The level swings by about ±1 unit at a broad scale: pools where the
    // fog lies deep, gaps where a hump or crest breaks through. Far off, the
    // swing grows (fog banks of different depth) and the top softens: seen at
    // a grazing angle, a flat, sharp-topped layer projects onto one
    // full-width line across the far ranges (review 3D1-09).
    const far = smoothstep(60, 170, dist);
    const t0 = rayDepth(
      dist,
      h - (1.7 + 2.2 * far) * fogLevel(wx * 0.03, wz * 0.03),
      0.5,
      1.2 * (1 + 0.7 * far)
    );
    const t1 = rayDepth(dist, h, 0.02, 6);
    const fog = 1 - Math.exp(-(t0 + t1));
    if (fog < 0.01) return col;
    // Forward scattering: fog toward the moon glows, fog away from it is dim.
    const v = norm3([x, h - cam.eye, z]);
    const cosA = v[0] * L[0] + v[1] * L[1] + v[2] * L[2];
    const phase = ((1 + cosA) / 2) ** 14;
    const body = 0.85 + 0.15 * fogBody(wx * 0.06, wz * 0.06);
    const low = mix(fogDim, fogBright, Math.min(1, phase * 1.1) * body);
    const high = mix(skyLow, fogBright, 0.4 * phase);
    const fogCol = mix(low, high, t1 / (t0 + t1));
    return mix(col, fogCol, fog);
  };

  // ── Fine relief: the same light on the finest normals, as isobands ─────────
  // The slices shade a smoothed normal (a few px wide bands cannot carry
  // more). Here every 2 px cell of a window gets the lightness that `surface`
  // would give the fine normal minus what it gave the smooth one; the
  // difference, dimmed by the fog in front, is traced at a few faint levels.
  // OKLab mixing is linear in lightness, so plain numbers follow `surface`.
  const Lk = { ink: lightness(inkShadow), lit: lightness(inkLit), rim: lightness(rimLit) };
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  const rockL = (gx: number, gz: number) => {
    const l = 1 / Math.hypot(gx, 1, gz);
    const lam = Math.max(0, (-gx * L[0] + L[1] - gz * L[2]) * l);
    let v = lerp(Lk.ink, Lk.lit, 0.5 * smoothstep(0.05, 0.6, lam));
    const side = smoothstep(-0.1, 0.8, -gx / (Math.hypot(gx, gz) || 1));
    v = lerp(
      v,
      lerp(Lk.lit, Lk.rim, 0.7 * side),
      (0.05 + 0.95 * side) * (0.6 + 0.4 * smoothstep(0.05, 0.85, l))
    );
    v = lerp(v, Lk.lit, 0.6 * smoothstep(0.3, 0.9, l));
    return lerp(v, Lk.rim, 0.6 * smoothstep(0.3, 0.62, lam));
  };
  const viewHeight = (x: number, z: number) => {
    const [wx, wz] = toWorld(x, z);
    return height(wx, wz);
  };
  /** How much of the surface still shows through fog and air. */
  const clear = (x: number, z: number, h: number) => {
    const [wx, wz] = toWorld(x, z);
    const dist = Math.hypot(x, h - cam.eye, z);
    const far = smoothstep(60, 170, dist);
    const t0 = rayDepth(
      dist,
      h - (1.7 + 2.2 * far) * fogLevel(wx * 0.03, wz * 0.03),
      0.5,
      1.2 * (1 + 0.7 * far)
    );
    return Math.exp(-t0 - rayDepth(dist, h, 0.02, 6)) * Math.exp(-z / atm.visibility);
  };
  const px = Math.max(0.5, Math.min(1, W / 3840));
  const darkInk = shade(inkShadow, 0.35);
  /** Traces a signed lightness field: lighter bands in mist, darker in ink. */
  const reliefBands = (r: Raster, f: Float32Array, stepL: number, minPts: number) => {
    const neg = f.map(v => -v);
    const at = { x: r.x0, y: r.y0, step: r.step };
    const upA = n(stepL / (lightness(mist) - bgL), 4);
    const downA = n(stepL / 0.13, 3);
    let out = "";
    for (let i = 0; i < 9; i++) {
      const up = isoPath(f, r.cols, r.rows, (i + 0.6) * stepL, at, minPts);
      if (up) out += `<path d="${up}" fill="${mist}" fill-opacity="${upA}"/>`;
      const down = isoPath(neg, r.cols, r.rows, (i + 0.6) * stepL, at, minPts);
      if (down) out += `<path d="${down}" fill="${darkInk}" fill-opacity="${downA}"/>`;
    }
    return out;
  };
  /** Screen window [x0, y0, x1, y1] of a rock mass. */
  const windowOf = (
    wx: number,
    wz: number,
    left: number,
    right: number,
    top: number
  ): [number, number, number, number] => {
    const x = wx * cyaw - wz * syaw;
    const z = wx * syaw + wz * cyaw;
    return [
      Math.max(0, W / 2 + (cam.focal * (x - left)) / z),
      Math.max(0, horizonY - (cam.focal * (top - cam.eye)) / z),
      Math.min(W, W / 2 + (cam.focal * (x + right)) / z),
      Math.min(H, horizonY + (cam.focal * (cam.eye - 0.2)) / (z * 0.86)),
    ];
  };
  const rockRelief = (d: DepthMap, box: [number, number, number, number]) => {
    if (box[2] - box[0] < 20) return "";
    const r = rasterDepth(d, box, 2 * px, H);
    const f = new Float32Array(r.cols * r.rows);
    for (let j = 0; j < r.rows; j++)
      for (let i = 0; i < r.cols; i++) {
        const z = r.z[j * r.cols + i];
        if (!z) continue;
        const x = ((r.x0 + i * r.step - W / 2) / cam.focal) * z;
        const [wx, wz] = toWorld(x, z);
        const rock = rockAt(wx, wz);
        if (rock < 0.05) continue;
        const c0 = clear(x, z, viewHeight(x, z));
        if (c0 < 0.04) continue;
        const grad = (e: number) =>
          rockL(
            (viewHeight(x + e, z) - viewHeight(x - e, z)) / (2 * e),
            (viewHeight(x, z + e) - viewHeight(x, z - e)) / (2 * e)
          );
        f[j * r.cols + i] =
          rock * c0 * smoothstep(0.1, 0.42, c0) * (grad(0.0021 * z) - grad(0.0125 * z));
      }
    return reliefBands(r, f, 0.013, 8);
  };

  // Lit crests of the two near ranges: short turf and scree, a fine bump on
  // the normal. It only shows where the rim light passes its threshold, so
  // the dark fronts stay calm.
  const turfA = valueNoise2D(key("turf"));
  const turfB = valueNoise2D(key("turf2"));
  const crestRelief = (d: DepthMap) => {
    const r = rasterDepth(d, [0, Math.round(H * (portrait ? 0.55 : 0.62)), W, H], 2 * px, H);
    const f = new Float32Array(r.cols * r.rows);
    // Smooth gradient on every 5th column and 2nd row, interpolated along x.
    const G = 5;
    const gw = Math.floor((r.cols - 1) / G) + 2;
    for (let j = 0; j < r.rows; j++) {
      const row = new Float32Array(gw * 3);
      for (let g = 0; g < gw; g++) {
        const i = Math.min(r.cols - 1, g * G);
        const z = r.z[j * r.cols + i];
        if (!z || z > 30) continue;
        const x = ((r.x0 + i * r.step - W / 2) / cam.focal) * z;
        const e = 0.0125 * z;
        const gx = (viewHeight(x + e, z) - viewHeight(x - e, z)) / (2 * e);
        const gz = (viewHeight(x, z + e) - viewHeight(x, z - e)) / (2 * e);
        row[g * 3] = gx;
        row[g * 3 + 1] = gz;
        row[g * 3 + 2] = 1;
      }
      for (let i = 0; i < r.cols; i++) {
        const z = r.z[j * r.cols + i];
        const g = Math.floor(i / G);
        if (!z || !row[g * 3 + 2] || !row[g * 3 + 5]) continue;
        const t = i / G - g;
        const gx = lerp(row[g * 3], row[g * 3 + 3], t);
        const gz = lerp(row[g * 3 + 1], row[g * 3 + 4], t);
        const lam = (g1: number, g2: number) =>
          (-g1 * L[0] + L[1] - g2 * L[2]) / Math.hypot(g1, 1, g2);
        const l0 = lam(gx, gz);
        if (l0 < 0.16) continue;
        const x = ((r.x0 + i * r.step - W / 2) / cam.focal) * z;
        const [wx, wz] = toWorld(x, z);
        const vd = norm3([
          (r.x0 + i * r.step - W / 2) / cam.focal,
          (horizonY - r.y0 - j * r.step) / cam.focal,
          1,
        ]);
        const h = cam.eye + (vd[1] / vd[2]) * z;
        // Along the slope, not along z: on the steep front z hardly changes
        // from row to row, and a bump in (x, z) would run down it as drips.
        const s = wz + 1.3 * h;
        const u = 0.0055 * Math.max(z, 7);
        const bx = turfA(wx / u, s / u) + 0.6 * turfB((wx * 0.43) / u, (s * 0.43) / u);
        const bz = turfA(wx / u + 31, s / u + 7) + 0.6 * turfB((wx * 0.43) / u + 9, (s * 0.43) / u);
        const cosV = vd[0] * L[0] + vd[1] * L[1] + vd[2] * L[2];
        const fwd = Math.min(1, 1.35 * ((1 + cosV) / 2) ** 8);
        const lit = (l: number) => smoothstep(0.2, 0.62, l);
        f[j * r.cols + i] =
          0.1 *
          smoothstep(-0.35, 0.4, rimPieces(wx * 0.5 + 60, wz * 0.5)) *
          (0.25 + 0.75 * fwd) *
          clear(x, z, h) *
          (lit(lam(gx + 0.26 * bx, gz + 0.26 * bz)) - lit(l0));
      }
    }
    return reliefBands(r, f, 0.01, 5);
  };

  // Wisps: a thin sheet of fog standing at one depth in front of a rock foot,
  // so whatever is nearer covers it. Its density is a domain-warped noise
  // stretched along the ground, densest where the air stalls around the rock,
  // traced in steps of about one 8-bit level: no edge is ever visible.
  const wispN = fbm2(key("wisp"), 4);
  const wispW = valueNoise2D(key("wispwarp"));
  const wisps = (
    z: number,
    size: number,
    level: number,
    foot: Array<[number, number, number]>,
    strength: number
  ) => {
    const step = 5 * px;
    const yAt = (h: number) => horizonY + (cam.focal * (cam.eye - h)) / z;
    const y0 = Math.floor(yAt(level + 4.2 * size));
    const y1 = Math.min(H, Math.ceil(yAt(level - 4 * size)));
    const r: Raster = {
      x0: -step,
      y0,
      step,
      cols: Math.ceil(W / step) + 3,
      rows: Math.ceil((y1 - y0) / step) + 1,
      z: new Float32Array(0),
    };
    const f = new Float32Array(r.cols * r.rows);
    for (let j = 0; j < r.rows; j++) {
      const h = cam.eye - ((y0 + j * step - horizonY) * z) / cam.focal;
      for (let i = 0; i < r.cols; i++) {
        const x = ((r.x0 + i * step - W / 2) / cam.focal) * z;
        const [wx] = toWorld(x, z);
        let near = 0.22;
        for (const [fx, w, a] of foot) near += a * Math.exp(-(((wx - fx) / w) ** 2));
        const a = wx / (7 * size);
        const b = h / (1.35 * size);
        const qx = 0.9 * wispW(a * 0.8, b * 0.7 + 3) + 0.35 * wispW(a * 2.1 + 9, b * 1.5);
        const qy = 1.3 * wispW(a * 0.9 + 20, b * 0.6);
        const v = wispN(a * 1.3 + qx, b + qy);
        // Ragged top: the sheet's own level rises and falls along x.
        const dh = (h - level - 1.1 * size * wispW(a * 0.7 + 50, 2.5)) / size;
        // Thins out above the ground, which would otherwise cut it off flat.
        const body =
          Math.exp(-((dh / (dh > 0 ? 1.5 : 1.9)) ** 2)) * smoothstep(0.3, 0.45 + 1.2 * size, h);
        const dir = norm3([x, h - cam.eye, z]);
        const cosA = dir[0] * L[0] + dir[1] * L[1] + dir[2] * L[2];
        const glow = 0.35 + 0.65 * Math.min(1, 1.2 * ((1 + cosA) / 2) ** 14);
        f[j * r.cols + i] = strength * near * glow * body * smoothstep(-0.12, 0.62, v);
      }
    }
    const at = { x: r.x0, y: r.y0, step };
    const dL = 0.0055;
    const alpha = n(dL / (lightness(mist) - bgL - 0.1), 4);
    let out = "";
    for (let i = 0; i < 16; i++) {
      const d = isoPath(f, r.cols, r.rows, (i + 0.5) * dL, at, 6);
      if (!d) break;
      out += `<path d="${d}" fill="${mist}" fill-opacity="${alpha}"/>`;
    }
    return out;
  };

  // ── Terrain in depth passes, far → near. ─────────────────────────────
  // Candidate slices are spaced in 1/z, so their spacing grows with z²; each
  // pass gets its own density, keeping the visible band between slices within
  // a few px even on the peaks' flanks and the far ranges' fronts.
  const samples = Math.max(220, Math.min(440, Math.round(W / 9)));
  const pass = (
    id: string,
    zNear: number,
    zFar: number,
    candidates: number,
    maxBand: number,
    tolerance: number,
    more: { eps?: (z: number) => number; dense?: [number, number] } = {}
  ) => {
    const t = depthSlices({
      id,
      cam,
      atm,
      height: viewHeight,
      light: L,
      zNear,
      zFar,
      candidates,
      maxBand,
      samples,
      // Largest interpolation error a gradient may make (sRGB). In flat dark
      // greys a coarse value lets neighbouring slices err with opposite
      // signs, which reads as stacked contour arcs.
      tolerance,
      denseStep: 4.2 * px,
      surface,
      ...more,
    });
    layers.push({ defs: t.defs, elements: t.elements });
    return t.depth;
  };
  const group = (id: string, elements: string) =>
    layers.push({ defs: "", elements: `<g id="${id}">${elements}</g>` });
  const rockEps = () => 0.0125;
  // Tolerances (sRGB, see depthSlices) are a touch looser in the fogged far
  // passes, where the colour curves are smooth, to stay within the element
  // budget in every mode; the near dark pass keeps a tight fit.
  pass("gf-a", 112, 300, 1500, 5, 2 / 255);
  // Rock passes: the slices shade normals over ±0.0125 z; the finer ones are
  // added by `rockRelief`. Samples are dense where the rocks stand.
  const peakBox = windowOf(10.5, 92, 23, 31, 27);
  const far = pass("gf-b", 62, 112, 2500, 5, 2.6 / 255, {
    eps: rockEps,
    dense: [peakBox[0], peakBox[2]],
  });
  group("gf-rock", rockRelief(far, peakBox));
  group(
    "gf-wisp-a",
    wisps(
      79,
      1.25,
      3.1,
      [
        [-4, 9, 0.5],
        [8, 9, 0.8],
        [23, 8, 0.8],
      ],
      0.105
    )
  );
  const isleBox = windowOf(OC.x, OC.z, 5.5, 9, 7.2);
  const mid = pass("gf-c", 34, 62, 1100, 5, 2.4 / 255, {
    eps: rockEps,
    dense: [isleBox[0], isleBox[2]],
  });
  group("gf-isle", rockRelief(mid, isleBox));
  group("gf-wisp-b", wisps(34.5, 0.6, 1.75, [[10.5, 5, 1]], 0.1));
  // ≤ 4 px near (9 px left visible stair-steps inside the near rim).
  const near = pass("gf-d", 3.5, 34, 2700, 4, 1.3 / 255, { eps: rockEps });
  group("gf-crest", crestRelief(near));

  layers.push(grainBrick("gf-grain", W, H, mist, 0.04));
  return mergeBricks(layers);
}

export function composeGraphiteFlux(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(graphiteFluxMotif(p), p);
}
