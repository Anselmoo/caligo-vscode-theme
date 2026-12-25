/**
 * Eclipse — totality seen from a quiet plain, built as a world and photographed.
 *
 * Concept: the Moon's black disc hangs in a navy sky. The pearly corona around
 * it is the only light above. Low all around the horizon the air beyond the
 * Moon's shadow still lies in sunlight, so it glows as one continuous 360°
 * ring. The ring is brightest where the shadow's edge lies nearest.
 *
 * World: x right, y up, z away, in metres for the land and kilometres for the
 * umbra. The umbra is an ellipse on the ground (about 110 × 90 km) whose centre
 * lies left-behind the observer. Along each azimuth, the afterglow brightness is
 * a smooth decreasing function of the eye-to-edge distance, so the ring has
 * exactly one maximum, low and right of centre, and no stripes or hot points
 * along the ridge. The land is one height field: weathered hill country (a
 * domain-warped ridged multifractal, lower toward the glow) in front of a low,
 * rounded far range (z 230–600) that stands as a hazed silhouette. Octaves
 * fade out where their cells get too thin on screen to survive the slabs.
 *
 * Camera: eye 9 m, on a rise. Monitor horizon 0.80, focal 1.0·H; tablet 0.78,
 * focal 1.0·H (it sees the central 75 % of the monitor's field); mobile 0.82,
 * focal W/(2·0.8). The sky objects (corona, Venus) are at infinity and placed
 * at fixed screen positions per platform. The disc has the same size on every
 * platform: 0.105·min(W,H) across.
 *
 * Light: the land is lit by the whole 360° twilight ring, sampled over 24
 * azimuths and weighted by its brightness there. Flanks turned toward the peak
 * warm up (L ≤ 0.3), flanks turned away stay near-black ink with a trace of
 * navy skylight, so every warm patch is the lit side of a real ridge. The
 * corona is emissive: soft helmet cones, bundles of fine rays drawn together
 * into streamers, and polar plumes that fan out, all fading radially.
 *
 * Rendering: depth slabs with Douglas–Peucker gradient stops (tolerance
 * 1.6/255 sRGB, from graphite-flux) and ≤ 3 px of constant colour per strip;
 * scene3d's fixed OKLab stop step (0.02, ≈ 5/255 here) and 14 px near strips
 * were the "wood grain" of review 3D1-11.
 *
 * Atmosphere: aerial haze 1 − e^(−z/330), capped at 0.55, toward an air colour
 * that depends on the azimuth. Where the ring is bright the air is lit warm;
 * elsewhere it is navy. Haze is always darker than the afterglow behind it, so
 * the far range stays a backlit silhouette.
 *
 * Personal touch: a short chromosphere sliver with a few tiny Baily's beads and
 * small prominences on the limb, all drawn behind the disc so the limb itself shapes them.
 */
import { clampChroma, formatHex, oklch } from "culori";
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

interface Pt {
  x: number;
  y: number;
}

const chroma = (c: string) => oklch(c)?.c ?? 0;
const hue = (c: string) => oklch(c)?.h ?? 0;
/** Angular distance between two hues, 0–180°. */
const hueDist = (a: number, b: number) => {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
};
/** Pick the palette colour with the best score among those passing `ok`. */
function pick(cands: string[], ok: (c: string) => boolean, score: (c: string) => number): string {
  const pool = cands.filter(ok);
  const list = pool.length ? pool : cands;
  return list.reduce((a, b) => (score(b) > score(a) ? b : a));
}
/** Chroma weighted toward a target hue — the warmest strong colour, by value and role. */
const warmScore = (target: number) => (c: string) =>
  chroma(c) * (0.15 + 0.85 * Math.cos((hueDist(hue(c), target) * Math.PI) / 360) ** 4);
const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/**
 * A streamer as a closed lens in its own polar frame: u runs outward from the
 * disc centre along angle `a`, v across it. `w(u)` is the half-width profile,
 * `bend(u)` a lateral drift; the base sits inside the disc, which hides it.
 */
function streamerPath(
  cx: number,
  cy: number,
  a: number,
  us: number[],
  w: (u: number) => number,
  bend: (u: number) => number
): string {
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const at = (u: number, v: number): Pt => ({ x: cx + u * ca - v * sa, y: cy + u * sa + v * ca });
  const left = us.map(u => at(u, bend(u) + w(u)));
  const right = us
    .slice(0, -1)
    .reverse()
    .map(u => at(u, bend(u) - w(u)));
  return `${smoothPath([...left, ...right])}Z`;
}

/**
 * The umbra as a ground ellipse (km): centre `c` relative to the observer,
 * semi-axes `a` × `b`, rotated by `rot`. Returns the afterglow brightness
 * (0 … 1) along an azimuth (radians, 0 = straight ahead, + = right). The
 * brightness is a smooth decreasing function of the eye-to-edge distance, so
 * the 360° ring has exactly one maximum, where the edge is nearest.
 */
function umbraRing(c: [number, number], a: number, b: number, rot: number, scale: number) {
  const cr = Math.cos(rot);
  const sr = Math.sin(rot);
  const toLocal = (v: [number, number]): [number, number] => [
    v[0] * cr + v[1] * sr,
    -v[0] * sr + v[1] * cr,
  ];
  const o = toLocal([-c[0], -c[1]]); // the observer in the ellipse's frame
  const edge = (az: number) => {
    // Ray from the observer (inside the ellipse) to the shadow's edge.
    const d = toLocal([Math.sin(az), Math.cos(az)]);
    const A = d[0] ** 2 / a ** 2 + d[1] ** 2 / b ** 2;
    const B = 2 * ((o[0] * d[0]) / a ** 2 + (o[1] * d[1]) / b ** 2);
    const C = o[0] ** 2 / a ** 2 + o[1] ** 2 / b ** 2 - 1;
    return (-B + Math.sqrt(B * B - 4 * A * C)) / (2 * A);
  };
  let nearest = Number.POSITIVE_INFINITY;
  let peak = 0;
  for (let i = 0; i < 720; i++) {
    const az = ((i - 360) / 360) * Math.PI;
    const e = edge(az);
    if (e < nearest) {
      nearest = e;
      peak = az;
    }
  }
  return { at: (az: number) => Math.exp(-(edge(az) - nearest) / scale), peak };
}

// ─── Depth slabs with error-bounded gradients (after graphite-flux) ──────────
//
// scene3d's terrainSlices emits a gradient stop only after the colour has
// moved by a fixed OKLab step (0.02). On this near-black plain that step is
// ~5/255, so every slice's gradient is a staircase and neighbouring slices
// err with different signs: stacked horizontal "wood grain" (review 3D1-11).
// This copy (graphite-flux's depthSlices) fits the stops by Douglas–Peucker
// on the sRGB colour curve, so `tolerance` here is in sRGB 0–1 units, and its
// selection tracks every candidate's outline, so no visible strip is skipped.
// Worth promoting into scene3d (one shared copy for graphite-flux and eclipse).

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

function slicesDP(o: SliceOptions): { defs: string; elements: string } {
  const { cam } = o;
  const tol = o.tolerance ?? 1 / 255;
  const S = o.samples;
  const C = o.candidates;
  const zs: number[] = [];
  const prof: Array<{ xs: number[]; hs: number[]; pts: Array<{ x: number; y: number }> }> = [];
  for (let i = 0; i <= C; i++) {
    const z = 1 / (1 / o.zFar + (1 / o.zNear - 1 / o.zFar) * (i / C));
    const half = ((cam.W * 0.54) / cam.focal) * z;
    const xs: number[] = [];
    const hs: number[] = [];
    const pts: Array<{ x: number; y: number }> = [];
    for (let k = 0; k <= S; k++) {
      const x = -half + (2 * half * k) / S; // fixed screen x for every slice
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

  // Greedy selection. A slab runs from one kept candidate to the next; it is
  // drawn with the highest outline of all candidates in it (`tops`), and each
  // column takes its colour where that outline is reached. A single profile
  // per slab would cut receding ridges into scallops.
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
  kept.forEach((_, idx) => {
    const top = Array.from(tops[idx]);
    const xs = top.map((t, k) => prof[t].xs[k]);
    const hs = top.map((t, k) => prof[t].hs[k]);
    const pts = top.map((t, k) => prof[t].pts[k]);
    const nearer = idx + 1 < kept.length ? kept[idx + 1] : -1;
    const front = nearer < 0 ? new Array(S + 1).fill(cam.H) : env[nearer - 1];
    const visible = pts.map((q, k) => q.y < front[k] + 1);
    if (!visible.some(Boolean)) return;
    const colour = (k: number) => o.surface(0, xs[k], zs[top[k]], hs[k], [0, 1, 0]);
    // Outline: one closed piece per visible run, reaching a little below what
    // covers it. A hidden neighbour ends on the surface that covers it, so
    // the chords of neighbouring slabs meet and leave no notch in a crest.
    const near = (k: number) => visible[k] || visible[k - 1] || visible[k + 1];
    let shape = "";
    for (let k = 0; k <= S; k++) {
      if (!near(k)) continue;
      const run: Pt[] = [];
      let low = 0;
      for (; k <= S && near(k); k++) {
        run.push({ x: pts[k].x, y: Math.min(pts[k].y, front[k]) });
        low = Math.max(low, pts[k].y, front[k]);
      }
      if (run.length < 2) continue;
      const base = Math.round(Math.min(cam.H, low + cam.H * 0.02));
      shape += `${relPath(run)}V${base}H${Math.round(run[0].x)}Z`;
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
    els.push(`<path d="${shape}" fill="${fill}"/>`);
  });
  return { defs: defs.join("\n"), elements: `<g id="${o.id}">${els.join("")}</g>` };
}

export function eclipseMotif(p: BrickParams): ComposedWallpaper {
  const { width: W, height: H } = p.viewBox;
  const c = p.colors;
  const key = `${p.seedId}-${p.harmonyMode}-eclipse`;
  const platform = p.platform ?? (H > W ? "mobile" : "monitor");
  const portrait = platform === "mobile";

  // ── Value plan: pick roles by value, guard lightness ──────────────────────
  const hues = [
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
  const bgL = lightness(c.bg);
  // Corona: pearly — the palest, least chromatic colour, toned nearly white.
  // The accent is deliberately not a candidate: a gold ring reads as annular.
  const coronaSrc = pick(
    hues,
    x => lightness(x) > 0.85,
    x => -chroma(x)
  );
  const corona = keepLightness(tone(coronaSrc, 0.22), 0.9, 0.97);
  const coronaOuter = keepLightness(mix(corona, c.bg, 0.12), 0.82, 0.92);
  // Twilight: the strongest warm mid-tone (accent allowed — it never touches the corona).
  const bandSrc = pick(
    [...hues, c.accent, c.accentSoft],
    x => lightness(x) > 0.55 && lightness(x) < 0.87,
    warmScore(50)
  );
  // Warm fallback: when a harmony mode has rotated every candidate away from
  // orange, pull the twilight back toward a warm hue of the same value/chroma.
  const bandOk = Math.min(1, Math.max(0, (hueDist(hue(bandSrc), 50) - 35) / 45));
  const warmRef = formatHex(
    clampChroma(
      {
        mode: "oklch",
        l: lightness(bandSrc),
        c: Math.max(0.09, Math.min(0.14, chroma(bandSrc))),
        h: 52,
      },
      "oklch"
    )
  );
  const band = tone(mix(bandSrc, warmRef, bandOk * 0.9), 0.75);
  const bandPeak = keepLightness(band, 0.46, 0.56);
  const bandGlow = keepLightness(mix(band, corona, 0.25), 0.54, 0.62);
  // The upper afterglow cools toward the navy: rose-grey, never orange.
  const bandHigh = keepLightness(mix(tone(band, 0.45), shade(c.bg, 0.6), 0.45), 0.3, 0.38);
  // Hydrogen-alpha pink-red for the chromosphere and the prominence.
  const haSrc = pick(hues, x => lightness(x) > 0.55 && lightness(x) < 0.87, warmScore(20));
  const halpha = keepLightness(tone(mix(haSrc, corona, 0.3), 0.8), 0.68, 0.8);
  const zenith = shade(c.bg, 0.55);
  const disc = shade(c.bg, 0.38);
  const discCentre = shade(c.bg, 0.5); // faint earthshine
  const starTint = palest([c.types, c.hueGreen, c.functions, corona]);

  // Land: near-black ink, a trace of navy skylight, a faint warm lift (L ≤ 0.3).
  const ink = keepLightness(mix(shade(c.bg, 0.4), band, 0.03), bgL * 0.28, bgL * 0.45);
  const inkSky = keepLightness(mix(shade(c.bg, 0.25), zenith, 0.3), bgL * 0.45, bgL * 0.7);
  const landLit = keepLightness(mix(bandPeak, ink, 0.35), 0.24, 0.3);
  // Air colours: navy where the ring is dim, warm-lit where it is bright.
  const airNavy = keepLightness(mix(c.bg, zenith, 0.3), bgL * 0.85, bgL * 1.05);
  const airWarm = keepLightness(tone(mix(bandPeak, c.bg, 0.55), 0.7), 0.22, 0.27);

  // ── Camera: one per platform, the land is photographed through it ─────────
  const camSpec = {
    monitor: { horizon: 0.8, focal: 1.0 * H },
    tablet: { horizon: 0.78, focal: 1.0 * H },
    mobile: { horizon: 0.82, focal: W / (2 * 0.8) },
  }[platform];
  const cam: Camera = { W, H, horizon: camSpec.horizon, eye: 9, focal: camSpec.focal };
  const hY = cam.horizon * H;
  /** Azimuth (radians) of screen column x. */
  const azOf = (x: number) => Math.atan((x - W * 0.5) / cam.focal);

  // ── Sky objects at infinity ────────────────────────────────────────────────
  // Landscape: the Sun's direction (tan az 0.142, tan el 0.40) through the
  // camera; portrait places it artistically at 0.5 W, 0.35 H.
  const S = Math.min(W, H);
  const R = S * 0.0525; // disc 0.105·min(W,H) across, on every platform
  const cx = portrait ? W * 0.5 : W * 0.5 + cam.focal * 0.142;
  const cy = portrait ? H * 0.35 : hY - cam.focal * 0.4;
  const eq = (-19 * Math.PI) / 180; // solar equator, tilted — never level

  // ── The ring: brightness per azimuth from the umbra's geometry ────────────
  // Umbra centre ~35 km left-behind; the nearest edge lies ~24° right.
  const ring = umbraRing([-12, -33], 56, 44, (-30 * Math.PI) / 180, 5);
  const RING_FLOOR = 0.1; // the whole horizon glows a little (it is a ring)
  const glowAt = (az: number) => RING_FLOOR + (1 - RING_FLOOR) * ring.at(az);
  const L: V3 = [Math.sin(ring.peak), Math.tan((2 * Math.PI) / 180), Math.cos(ring.peak)];

  const layers: BrickOutput[] = [];

  // ── Sky: navy at the zenith, a faint lift toward the horizon ──────────────
  const hp = (y: number) => n((y / H) * 100, 2);
  layers.push({
    defs: `<linearGradient id="ea-sky" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="${zenith}"/>
  <stop offset="${hp(cy)}%" stop-color="${mix(zenith, c.bg, 0.7)}"/>
  <stop offset="${hp(hY - H * 0.2)}%" stop-color="${c.bg}"/>
  <stop offset="${hp(hY - H * 0.05)}%" stop-color="${mix(c.bg, bandHigh, 0.1)}"/>
  <stop offset="${hp(hY)}%" stop-color="${mix(c.bg, bandHigh, 0.18)}"/>
  <stop offset="1" stop-color="${mix(c.bg, bandHigh, 0.18)}"/>
</linearGradient>`,
    elements: `<rect width="${W}" height="${H}" fill="url(#ea-sky)"/>`,
  });

  // ── Afterglow: three soft layers, each = vertical falloff × ring envelope ──
  // A layer's envelope is glowAt(az)^k sampled across the screen. The low hot
  // layer uses a steep power (it lives only near the peak), the tall faint one
  // a gentle power (it reaches round the ring). Their sum makes the glow both
  // brighter and taller toward the peak, with one maximum and no edges.
  // Warmth stays below 0.15·H above the horizon.
  const envStops = (k: number) =>
    Array.from({ length: 33 }, (_, i) => {
      const t = i / 32;
      const v = glowAt(azOf(t * W)) ** k;
      return `<stop offset="${n(t, 3)}" stop-color="white" stop-opacity="${n(v, 3)}"/>`;
    }).join("");
  const glowLayer = (id: string, reach: number, colour: string, op: number, k: number) => {
    const y0 = hY - H * reach;
    const y1 = hY + H * 0.012; // under the farthest slice's top, so no gap shows
    const fall = [0, 0.25, 0.5, 0.75, 0.9, 1]
      .map(t => {
        // Exponential-like rise toward the horizon: soft on both ends.
        const v = op * Math.exp(-3.2 * (1 - t) ** 1.4);
        return `<stop offset="${t}" stop-color="${colour}" stop-opacity="${n(t === 0 ? 0 : v, 3)}"/>`;
      })
      .join("");
    return {
      defs: `<linearGradient id="${id}v" x1="0" y1="${n(y0)}" x2="0" y2="${n(hY)}" gradientUnits="userSpaceOnUse">${fall}</linearGradient>
<linearGradient id="${id}h" x1="0" y1="0" x2="${W}" y2="0" gradientUnits="userSpaceOnUse">${envStops(k)}</linearGradient>
<mask id="${id}m" maskUnits="userSpaceOnUse" x="0" y="${n(y0)}" width="${W}" height="${n(y1 - y0)}"><rect y="${n(y0)}" width="${W}" height="${n(y1 - y0)}" fill="url(#${id}h)"/></mask>`,
      elements: `<rect y="${n(y0)}" width="${W}" height="${n(y1 - y0)}" fill="url(#${id}v)" mask="url(#${id}m)"/>`,
    };
  };
  layers.push(glowLayer("ea-g3", 0.15, bandHigh, 0.32, 0.8));
  layers.push(glowLayer("ea-g2", 0.08, bandPeak, 0.55, 1.6));
  layers.push(glowLayer("ea-g1", 0.03, bandGlow, 0.85, 2.6));

  // ── Stars and one planet: only the brightest show during totality ─────────
  layers.push(
    starField({
      id: "ea-st",
      width: W,
      horizonY: hY - H * 0.2,
      count: 34,
      tints: [starTint, corona].map(t => keepLightness(t, 0.8, 0.97)),
      avoid: { cx, cy, r: R * 6.5 },
      rng: rngFrom(`${key}-stars`),
    })
  );
  {
    // Venus, low beside the Sun — a steep PSF, no plateau.
    const vx = portrait ? W * 0.24 : cx - W * 0.24;
    const vy = portrait ? cy + H * 0.11 : cy + H * 0.1;
    const vc = keepLightness(mix(corona, band, 0.12), 0.9, 0.98);
    const vr = S * 0.0026;
    layers.push({
      defs: `<radialGradient id="ea-pl">
  <stop offset="0" stop-color="${vc}" stop-opacity="1"/>
  <stop offset="0.02" stop-color="${vc}" stop-opacity="0.85"/>
  <stop offset="0.05" stop-color="${vc}" stop-opacity="0.32"/>
  <stop offset="0.12" stop-color="${vc}" stop-opacity="0.1"/>
  <stop offset="0.3" stop-color="${vc}" stop-opacity="0.03"/>
  <stop offset="0.6" stop-color="${vc}" stop-opacity="0.008"/>
  <stop offset="1" stop-color="${vc}" stop-opacity="0"/>
</radialGradient>`,
      elements: `<circle cx="${n(vx)}" cy="${n(vy)}" r="${n(vr * 22)}" fill="url(#ea-pl)"/>`,
    });
  }

  // ── Corona (emissive, kept from the 2-D scene) ─────────────────────────────
  // Three fade gradients of different reach, all centred on the disc; each
  // starts at the limb, so geometry decides where a streamer ends.
  const fade = (id: string, reach: number, colour: string, k: number) => {
    const rr = R * reach;
    const stops = [1, 1.15, 1.4, 1.8, 2.5, 3.5, 5, 7]
      .filter(f => f < reach)
      .map(f => {
        const t = (f - 1) / (reach - 1);
        const op = (1 / f) ** k * (1 - t) ** 1.2;
        return `<stop offset="${n(f / reach, 3)}" stop-color="${colour}" stop-opacity="${n(op, 3)}"/>`;
      })
      .join("");
    return `<radialGradient id="${id}" cx="${n(cx)}" cy="${n(cy)}" r="${n(rr)}" gradientUnits="userSpaceOnUse">${stops}<stop offset="1" stop-color="${colour}" stop-opacity="0"/></radialGradient>`;
  };
  const eqDeg = n((eq * 180) / Math.PI, 1);
  // Inner corona: one continuous power-law falloff (no plateau, no rim). The
  // ellipse stretches it along the equator, so the poles stay dim and the
  // glow can never close into an even ring.
  const innerStops = [0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.45, 1.7, 2]
    .map(
      f =>
        `<stop offset="${n(f / 2.3, 3)}" stop-color="${f < 1.3 ? corona : coronaOuter}" stop-opacity="${n(0.54 * (0.7 / f) ** 4.0, 3)}"/>`
    )
    .concat(`<stop offset="1" stop-color="${coronaOuter}" stop-opacity="0"/>`)
    .join("\n");
  const coronaDefs = `${fade("ea-fs", 2.3, corona, 1.6)}
${fade("ea-fm", 4.2, corona, 1.3)}
${fade("ea-fl", 7.5, coronaOuter, 1.05)}
<radialGradient id="ea-inner" cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 2.3)}" gradientUnits="userSpaceOnUse" gradientTransform="translate(${n(cx)} ${n(cy)}) rotate(${eqDeg}) scale(1.32 0.94) rotate(${n(-eqDeg)}) translate(${n(-cx)} ${n(-cy)})">
${innerStops}
</radialGradient>
<radialGradient id="ea-limb" cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 1.3)}" gradientUnits="userSpaceOnUse">
  <stop offset="${n(1 / 1.3, 3)}" stop-color="${corona}" stop-opacity="0.3"/>
  <stop offset="${n(1.03 / 1.3, 3)}" stop-color="${corona}" stop-opacity="0.15"/>
  <stop offset="${n(1.08 / 1.3, 3)}" stop-color="${corona}" stop-opacity="0.06"/>
  <stop offset="${n(1.16 / 1.3, 3)}" stop-color="${corona}" stop-opacity="0.016"/>
  <stop offset="1" stop-color="${corona}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="ea-wash" cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 6)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${coronaOuter}" stop-opacity="0.1"/>
  <stop offset="0.3" stop-color="${coronaOuter}" stop-opacity="0.04"/>
  <stop offset="0.65" stop-color="${coronaOuter}" stop-opacity="0.008"/>
  <stop offset="1" stop-color="${coronaOuter}" stop-opacity="0"/>
</radialGradient>
<filter id="ea-soft" filterUnits="userSpaceOnUse" x="${n(cx - R * 8)}" y="${n(cy - R * 8)}" width="${n(R * 16)}" height="${n(R * 16)}">
  <feGaussianBlur stdDeviation="${n(R * 0.07, 2)}"/>
</filter>
<filter id="ea-hair" filterUnits="userSpaceOnUse" x="${n(cx - R * 6)}" y="${n(cy - R * 6)}" width="${n(R * 12)}" height="${n(R * 12)}">
  <feGaussianBlur stdDeviation="${n(R * 0.012, 2)}"/>
</filter>`;

  // Helmet streamers: a broad bulb over the limb pinching into a long stalk.
  // Clustered near the equator, east and west deliberately unequal.
  const hs = rngFrom(`${key}-helmets`);
  const helmets: string[] = [];
  const helmetSpecs: Array<[number, number, number, number]> = [
    // angle offset from the equator (deg), length (R), cone half-angle (deg), opacity
    [3, 3.6, 13, 0.3], // equatorial wings are the longest (solar minimum)
    [-11, 2.3, 10, 0.2],
    [21, 2.3, 11, 0.2],
    [40, 1.6, 8, 0.13],
    [180 - 5, 3.2, 14, 0.28],
    [180 + 10, 2.5, 10, 0.2],
    [180 - 24, 2.0, 10, 0.17],
    [180 + 32, 1.7, 9, 0.14],
    [90 - 5, 1.45, 9, 0.1], // short polar brushes
    [90 + 14, 1.25, 8, 0.08],
    [-90 + 3, 1.45, 9, 0.1],
    [-90 - 13, 1.25, 8, 0.08],
  ];
  for (const [off, len, half, op] of helmetSpecs) {
    const a = eq + ((off + (hs() - 0.5) * 4) * Math.PI) / 180;
    const uT = R * len * (0.92 + 0.16 * hs());
    const wb = R * Math.sin((half * Math.PI) / 180);
    const lean = (hs() < 0.5 ? -1 : 1) * (0.03 + 0.03 * hs());
    const us = [0.55, 0.85, 1.0, 1.2, 1.45, 1.75, 2.0, 2.4, 2.9, 3.4]
      .map(f => f * R)
      .filter(u => u < uT * 0.97);
    us.push(uT);
    // A straight cone: widest at the limb, tapering to a point (soft because
    // the radial fade and the blur take the tip away before the geometry ends).
    const w = (u: number) => {
      if (u <= R) return wb * (0.75 + 0.25 * (u / R));
      return wb * Math.max(0, 1 - (u - R) / (uT - R)) ** 1.15 * (1 - 0.35 * ((u - R) / (uT - R)));
    };
    // The long wings fade with the far-reaching gradient, the rest sooner.
    const grad = len > 2.6 ? "ea-fl" : "ea-fm";
    // Radial and straight: a gentle lean, no S-curves, no curls.
    const bend = (u: number) => (lean * Math.max(0, u - R) ** 2) / (uT || 1);
    helmets.push(
      `<path d="${streamerPath(cx, cy, a, us, w, bend)}" fill="url(#${grad})" opacity="${n(op, 2)}"/>`
    );
    // A narrower, brighter core inside each helmet — overlapping, never one edge.
    const wi = (u: number) => w(u) * 0.48;
    helmets.push(
      `<path d="${streamerPath(cx, cy, a + (hs() - 0.5) * 0.03, us, wi, bend)}" fill="url(#${grad})" opacity="${n(op * 0.9, 2)}"/>`
    );
  }

  // Fine structure: thin tapered rays that follow the field lines. `pull`
  // bends a ray sideways as it leaves the limb (in radii, reached far out):
  // inward to a streamer's axis, outward from a pole.
  const fr = rngFrom(`${key}-filaments`);
  const lenNoise = fbm1D(fr, 4);
  const opNoise = fbm1D(fr, 4);
  const filaments: string[] = [];
  const ray = (a: number, base: number, length: number, pull: number, op: number) => {
    const uT = R + length;
    const us = [0.8, 1, 1 + (0.18 * length) / R, 1 + (0.45 * length) / R, 1 + (0.75 * length) / R]
      .map(f => f * R)
      .concat(uT);
    const w = (u: number) => {
      const t = Math.max(0, u - R) / length;
      return Math.max(0.12, base * (1 + 0.8 * t) * (1 - t) ** 0.7);
    };
    const curl = (fr() - 0.5) * 0.05 * length;
    const bend = (u: number) => {
      const q = Math.max(0, u - R) / R;
      return pull * R * (1 - Math.exp(-0.9 * q)) + curl * (Math.max(0, u - R) / length) ** 2;
    };
    const grad = length > 2 * R ? "ea-fl" : length > 0.9 * R ? "ea-fm" : "ea-fs";
    filaments.push(
      `<path d="${streamerPath(cx, cy, a, us, w, bend)}" fill="url(#${grad})" opacity="${n(op, 2)}"/>`
    );
  };
  // Streamers: bundles of rays, wide over the limb, drawn together into a
  // stalk. Unequal in length, width and spacing, crowded toward the equator.
  const bundles: Array<[number, number, number, number]> = [
    // offset from the equator (deg), half-width (deg), length (R), rays
    [3, 15, 4.3, 34],
    [-11, 10, 2.5, 20],
    [21, 12, 2.7, 22],
    [40, 8, 1.6, 14],
    [-30, 9, 1.7, 14],
    [175, 16, 3.7, 34],
    [190, 9, 2.9, 20],
    [156, 11, 2.2, 20],
    [212, 10, 1.9, 16],
    [136, 7, 1.3, 11],
  ];
  for (const [off, half, len, count] of bundles) {
    for (let k = 0; k < count; k++) {
      const v = (fr() + fr() + fr()) / 1.5 - 1; // −1 … 1, denser on the axis
      const a = eq + ((off + v * half) * Math.PI) / 180;
      const length = R * len * (1 - 0.6 * Math.abs(v)) * (0.35 + 0.65 * fr() ** 0.8);
      const pull = -v * Math.sin((half * Math.PI) / 180) * 1.15;
      ray(a, R * (0.01 + 0.022 * fr() ** 1.5), length, pull, 0.05 + 0.1 * fr() ** 1.5);
    }
  }
  // Between them: short faint rays all round, whose length and brightness
  // vary slowly with the angle, so the ring never looks combed.
  for (let k = 0; k < 230; k++) {
    const t = fr();
    const a = eq + t * Math.PI * 2;
    const belt = 1 - Math.abs(Math.sin(a - eq));
    const length = R * (0.22 + 0.75 * belt) * (0.7 + 0.6 * lenNoise(t * 23)) * (0.5 + 0.8 * fr());
    ray(
      a,
      R * (0.007 + 0.016 * fr() ** 1.5),
      Math.max(0.12 * R, length),
      (fr() - 0.5) * 0.12,
      Math.max(0.03, 0.075 * (1 + 0.8 * opNoise(t * 31)) * (0.6 + 0.8 * fr()))
    );
  }
  // Polar plumes: fine, separate, fanning out like the lines of a dipole.
  for (const pole of [-1, 1]) {
    for (let k = 0; k < 46; k++) {
      const off = (fr() * 2 - 1) * 0.68; // ±39°
      const length =
        R *
        (0.4 + 0.95 * fr() ** 1.3) *
        (1 - 0.45 * Math.abs(off)) *
        (0.8 + 0.4 * lenNoise(40 + k));
      ray(
        eq + (pole * Math.PI) / 2 + off,
        R * (0.006 + 0.012 * fr()),
        length,
        off * 0.5,
        0.06 + 0.1 * fr() ** 1.6
      );
    }
  }

  layers.push({
    defs: coronaDefs,
    elements: `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 6)}" fill="url(#ea-wash)"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 3.1)}" fill="url(#ea-inner)"/>
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(R * 1.3)}" fill="url(#ea-limb)"/>
<g filter="url(#ea-soft)">${helmets.join("")}</g>
<g filter="url(#ea-hair)">${filaments.join("")}</g>`,
  });

  // ── Limb: chromosphere sliver + one prominence, then the disc over both ───
  {
    const la = eq + (38 * Math.PI) / 180; // lower-west limb, where the Sun returns
    const lx = cx + R * Math.cos(la);
    const ly = cy + R * Math.sin(la);
    const off = R * 0.011;
    const pa = la - (17 * Math.PI) / 180;
    const ca = Math.cos(pa);
    const sa = Math.sin(pa);
    const at = (u: number, v: number): Pt => ({ x: cx + u * ca - v * sa, y: cy + u * sa + v * ca });
    // A low, rounded hedgerow mound leaning slightly, plus a faint wisp above.
    const tongue = smoothPath([
      at(R * 0.97, -R * 0.05),
      at(R * 1.02, -R * 0.045),
      at(R * 1.05, -R * 0.022),
      at(R * 1.062, R * 0.006),
      at(R * 1.052, R * 0.03),
      at(R * 1.02, R * 0.042),
      at(R * 0.97, R * 0.04),
    ]);
    const wisp = smoothPath([
      at(R * 1.07, -R * 0.012),
      at(R * 1.082, R * 0.0),
      at(R * 1.08, R * 0.02),
      at(R * 1.068, R * 0.014),
      at(R * 1.07, -R * 0.012),
    ]);
    // Two smaller prominences elsewhere on the limb: a low arch and a spike.
    const small = [
      { a: eq - (62 * Math.PI) / 180, h: 0.026, w: 0.024, lean: 0.01 },
      { a: eq + (204 * Math.PI) / 180, h: 0.018, w: 0.034, lean: -0.012 },
    ].map(q => {
      const [c1, s1] = [Math.cos(q.a), Math.sin(q.a)];
      const pt = (du: number, v: number): Pt => ({
        x: cx + R * ((1 + du) * c1 - v * s1),
        y: cy + R * ((1 + du) * s1 + v * c1),
      });
      return `${smoothPath([
        pt(-0.03, -q.w),
        pt(q.h * 0.45, -q.w * 0.55 + q.lean * 0.4),
        pt(q.h, q.lean),
        pt(q.h * 0.5, q.w * 0.6 + q.lean * 0.4),
        pt(-0.03, q.w),
      ])}Z`;
    });
    // Baily's beads: the first sunlight through valleys on the Moon's limb.
    // Tiny, uneven, half hidden by the disc that is painted over them.
    const beads = [
      [2.5, 0.017, 1],
      [6.2, 0.011, 0.8],
      [8.4, 0.007, 0.6],
      [-3.4, 0.008, 0.55],
    ]
      .map(([deg, size, op]) => {
        const b = la + (deg * Math.PI) / 180;
        const [x, y] = [cx + R * 1.002 * Math.cos(b), cy + R * 1.002 * Math.sin(b)];
        return `<circle cx="${n(x, 2)}" cy="${n(y, 2)}" r="${n(R * size * 5, 2)}" fill="url(#ea-bead)" opacity="${op}"/>`;
      })
      .join("");
    const bx = cx + R * ca;
    const by = cy + R * sa;
    layers.push({
      defs: `<radialGradient id="ea-chromo" cx="${n(lx)}" cy="${n(ly)}" r="${n(R * 0.34)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${halpha}" stop-opacity="0.85"/>
  <stop offset="0.45" stop-color="${halpha}" stop-opacity="0.35"/>
  <stop offset="1" stop-color="${halpha}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="ea-prom" cx="${n(bx)}" cy="${n(by)}" r="${n(R * 0.14)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${mix(halpha, corona, 0.25)}" stop-opacity="1"/>
  <stop offset="0.6" stop-color="${halpha}" stop-opacity="0.85"/>
  <stop offset="1" stop-color="${halpha}" stop-opacity="0.45"/>
</radialGradient>
<radialGradient id="ea-bead">
  <stop offset="0" stop-color="${corona}"/>
  <stop offset="0.2" stop-color="${corona}" stop-opacity="0.9"/>
  <stop offset="0.34" stop-color="${corona}" stop-opacity="0.28"/>
  <stop offset="0.6" stop-color="${corona}" stop-opacity="0.07"/>
  <stop offset="1" stop-color="${corona}" stop-opacity="0"/>
</radialGradient>
<radialGradient id="ea-disc" cx="${n(cx - R * 0.2)}" cy="${n(cy - R * 0.15)}" r="${n(R * 1.2)}" gradientUnits="userSpaceOnUse">
  <stop offset="0" stop-color="${discCentre}"/>
  <stop offset="1" stop-color="${disc}"/>
</radialGradient>`,
      elements: `<circle cx="${n(cx + off * Math.cos(la), 2)}" cy="${n(cy + off * Math.sin(la), 2)}" r="${n(R, 2)}" fill="url(#ea-chromo)"/>
<path d="${tongue}Z" fill="url(#ea-prom)"/>
<path d="${wisp}Z" fill="url(#ea-prom)" opacity="0.45"/>
<path d="${small.join("")}" fill="${halpha}" opacity="0.7"/>
${beads}
<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(R, 2)}" fill="url(#ea-disc)"/>`,
    });
  }

  // ── Land: one height field through the camera ─────────────────────────────
  const landKey = (part: string) => rngFrom(`${key}-land-${part}`);
  const nHill = [0, 1, 2, 3, 4, 5].map(i => valueNoise2D(landKey(`hill${i}`), 64));
  const nRange = [0, 1, 2, 3, 4].map(i => valueNoise2D(landKey(`range${i}`), 64));
  const nWarp = [0, 1].map(i => valueNoise2D(landKey(`warp${i}`), 64));
  /**
   * How much of an octave survives at distance z: its cell must still be
   * ~14–30 px tall on screen, counting the grazing view of flat ground
   * (eye/z) and the slopes that face the viewer. Finer octaves would alias
   * against the depth slabs as stacked horizontal lines.
   */
  const keepOctave = (cell: number, z: number) =>
    smooth(8, 20, ((cam.focal * cell) / z) * Math.min(1, cam.eye / z + 0.16));
  /**
   * Weathered hill country: a ridged multifractal (0 … ~1), domain-warped so
   * the ridges branch and wander. Each octave is weighted by the one before,
   * so crests carry detail and hollows stay smooth.
   */
  const hills = (x: number, z: number) => {
    const wx = x + 16 * nWarp[0](x / 90, z / 90);
    const wz = z + 16 * nWarp[1](x / 90, z / 90);
    let sum = 0;
    let amp = 0.55;
    let weight = 1;
    let cell = 62;
    for (const f of nHill) {
      const keep = keepOctave(cell, z);
      if (keep <= 0) break;
      let v = 1 - Math.abs(f(wx / cell, wz / cell));
      v = v * (v * weight);
      weight = Math.min(1, v * 1.7);
      sum += v * amp * keep;
      cell /= 2.07;
      amp *= 0.47;
    }
    return sum;
  };
  // The far range: low hills, heavier on the left (where the ring is dim) and
  // opening into broad, low saddles toward the bright right.
  const rangeMass = (x: number, z: number) => {
    const az = Math.atan2(x, z);
    return 0.65 + 0.55 * smooth(0.3, -0.6, az) - 0.3 * Math.exp(-(((az - 0.5) / 0.24) ** 2));
  };
  const rangeShape = (x: number, z: number) => {
    let sum = 0;
    let amp = 0.62;
    let cell = 150;
    let weight = 1;
    for (const f of nRange) {
      const keep = smooth(9, 24, ((cam.focal * cell) / z) * 0.35);
      if (keep <= 0) break;
      const v = (0.5 + 0.5 * f(x / cell, z / cell)) * weight;
      sum += v * amp * keep;
      weight = Math.min(1, 0.35 + v);
      cell /= 2.1;
      amp *= 0.42;
    }
    return sum;
  };
  const height = (x: number, z: number) => {
    // Lower ground toward the ring's peak, so the view opens to the glow.
    const az = Math.atan2(x, z);
    const open = 1 - 0.35 * Math.exp(-(((az - 0.42) / 0.3) ** 2));
    let h = 8.5 * open * (hills(x, z) - 0.3);
    const rz = smooth(230, 420, z) * (0.6 + 0.4 * smooth(320, 600, z));
    if (rz > 0) h = h * (1 - 0.6 * rz) + rz * rangeMass(x, z) * (4 + 30 * rangeShape(x, z) ** 1.4);
    return h;
  };

  // Keep the farthest slice the skyline in at least a fifth of the columns
  // (the noise is keyed per mode): pull the far distance in until it is, so
  // no slices are spent on range hidden behind a nearer ridge everywhere.
  const skylineShare = (zf: number) => {
    const COLS = 64;
    let seen = 0;
    for (let i = 0; i < COLS; i++) {
      const u = ((i + 0.5) / COLS - 0.5) * (W / cam.focal); // x per unit z
      const angle = (z: number) => (height(u * z, z) - cam.eye) / z;
      const far = angle(zf);
      let hidden = false;
      for (let z = zf * 0.97; z > 40 && !hidden; z *= 0.97) hidden = angle(z) > far;
      if (!hidden) seen++;
    }
    return seen / COLS;
  };
  let zFar = 600;
  while (zFar > 360 && skylineShare(zFar) < 0.2) zFar -= 30;

  // Haze per azimuth: the air is lit where the ring is bright.
  const atmZ = { visibility: 330, max: 0.55 };
  const airAt = (az: number) => mix(airNavy, airWarm, glowAt(az) ** 1.4);
  // Twilight comes from the whole horizon: a face receives the ring's light
  // from every azimuth it is turned toward, each weighted by how bright the
  // ring is there. The peak models the relief, the faint rest of the ring
  // keeps the faces turned to the viewer from going flat black.
  const RING_N = 24;
  const ringLight = Array.from({ length: RING_N }, (_, i) => {
    const az = (i / RING_N) * 2 * Math.PI - Math.PI;
    const el = (3 * Math.PI) / 180;
    return {
      d: [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)] as V3,
      w: glowAt(az),
    };
  });
  // Flat ground sees this much; everything is measured against it.
  const flat = ringLight.reduce((a, q) => a + q.w * q.d[1], 0);
  const lightAt = (x: number, z: number) => {
    const e = Math.max(0.25, 0.01 * z);
    const dx = (height(x + e, z) - height(x - e, z)) / (2 * e);
    const dz = (height(x, z + e) - height(x, z - e)) / (2 * e);
    const nn = norm3([-dx, 1, -dz]);
    let ringSum = 0;
    for (const q of ringLight)
      ringSum += q.w * Math.max(0, nn[0] * q.d[0] + nn[1] * q.d[1] + nn[2] * q.d[2]);
    return { ring: ringSum / flat, up: Math.max(0, nn[1]) };
  };
  const terrain = slicesDP({
    id: "ea-t",
    cam,
    // Haze is applied in `surface` (it depends on the azimuth), so the
    // helper's own single-colour haze is switched off.
    atm: { haze: airNavy, visibility: 1, max: 0 },
    height,
    light: L,
    zNear: (0.62 * cam.focal * cam.eye) / (H - hY),
    zFar,
    candidates: 3000,
    // ≤ 3 px of constant colour per strip (at 3840 wide) everywhere.
    maxBand: 3,
    samples: 420,
    // sRGB 0–1: on near-black ground a coarser fit reads as stacked arcs.
    tolerance: 1.6 / 255,
    surface: (_lam, x, z) => {
      const az = Math.atan2(x, z);
      const { ring: warm, up } = lightAt(x, z);
      // Skylight from the navy dome on faces turned up, plus the ring.
      const base = mix(ink, inkSky, up ** 6 * 0.5);
      const body = mix(base, landLit, Math.min(0.95, (0.15 * warm) ** 1.15));
      const hz = Math.min(atmZ.max, 1 - Math.exp(-z / atmZ.visibility));
      return mix(body, airAt(az), hz);
    },
  });
  layers.push(terrain);

  layers.push(grainBrick("ea-grain", W, H, corona, 0.035));
  return mergeBricks(layers);
}

export function composeEclipse(p: BrickParams): ComposedWallpaper {
  return (MODE_COMPOSERS[p.harmonyMode] ?? MODE_COMPOSERS.none)(eclipseMotif(p), p);
}
