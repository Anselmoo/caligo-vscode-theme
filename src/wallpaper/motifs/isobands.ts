/**
 * Scalar fields as nested vector contours: how a ray-cast image becomes a small SVG.
 * One path per tone carries any amount of detail, so bytes are spent only where the tone
 * changes. Shared by the scenes that render their world into a lightness field.
 */
import { lightness, mix } from "./shared.js";

const smooth = (e0: number, e1: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** A field sampled on a regular screen grid (node i,j at x0 + i·dx, y0 + j·dy). */
export interface Field {
  v: Float32Array;
  nx: number;
  ny: number;
  x0: number;
  y0: number;
  dx: number;
  dy: number;
}

/**
 * Closed outlines of {v > t} by marching squares, as compact path data in
 * half-pixel units (draw under scale(.5)). Regions touching the grid's border
 * close along it. Points closer than `tol` px to their chord are dropped, and
 * so are specks smaller than `minArea` px².
 */
export function contour(f: Field, t: number, tol: number, minArea: number): string {
  const { v, nx, ny } = f;
  const NX = nx + 2;
  const NY = ny + 2;
  const inside = (i: number, j: number) =>
    i > 0 && j > 0 && i <= nx && j <= ny && v[(j - 1) * nx + i - 1] > t;
  const next = new Int32Array(2 * NX * NY).fill(-1);
  const starts: number[] = [];
  const link = (a: number, b: number) => {
    next[a] = b;
    starts.push(a);
  };
  for (let j = 0; j < NY - 1; j++)
    for (let i = 0; i < NX - 1; i++) {
      const k =
        (inside(i, j) ? 1 : 0) |
        (inside(i + 1, j) ? 2 : 0) |
        (inside(i + 1, j + 1) ? 4 : 0) |
        (inside(i, j + 1) ? 8 : 0);
      if (k === 0 || k === 15) continue;
      const T = 2 * (j * NX + i);
      const B = 2 * ((j + 1) * NX + i);
      const Lf = T + 1;
      const R = T + 3;
      if (k === 1) link(Lf, T);
      else if (k === 14) link(T, Lf);
      else if (k === 2) link(T, R);
      else if (k === 13) link(R, T);
      else if (k === 4) link(R, B);
      else if (k === 11) link(B, R);
      else if (k === 8) link(B, Lf);
      else if (k === 7) link(Lf, B);
      else if (k === 3) link(Lf, R);
      else if (k === 12) link(R, Lf);
      else if (k === 6) link(T, B);
      else if (k === 9) link(B, T);
      else if (k === 5) {
        link(Lf, T);
        link(R, B);
      } else {
        link(T, R);
        link(B, Lf);
      }
    }
  // The outer ring of nodes sits on the border itself, so regions close there.
  const px = (i: number) => f.x0 + Math.min(nx - 1, Math.max(0, i - 1)) * f.dx;
  const py = (j: number) => f.y0 + Math.min(ny - 1, Math.max(0, j - 1)) * f.dy;
  const val = (i: number, j: number) =>
    i > 0 && j > 0 && i <= nx && j <= ny ? v[(j - 1) * nx + i - 1] : Number.NaN;
  const at = (e: number): [number, number] => {
    const c = e >> 1;
    const i = c % NX;
    const j = (c - i) / NX;
    const i2 = e & 1 ? i : i + 1;
    const j2 = e & 1 ? j + 1 : j;
    const a = val(i, j);
    const b = val(i2, j2);
    const q = Number.isNaN(a) || Number.isNaN(b) ? 0.5 : (t - a) / (b - a);
    return [px(i) + (px(i2) - px(i)) * q, py(j) + (py(j2) - py(j)) * q];
  };
  let d = "";
  for (const s of starts) {
    if (next[s] < 0) continue;
    const loop: Array<[number, number]> = [];
    let e = s;
    while (next[e] >= 0) {
      loop.push(at(e));
      const to = next[e];
      next[e] = -1;
      e = to;
    }
    let area = 0;
    for (let k = 0; k < loop.length; k++) {
      const [ax, ay] = loop[k];
      const [bx, by] = loop[(k + 1) % loop.length];
      area += ax * by - bx * ay;
    }
    if (Math.abs(area) / 2 < minArea) continue;
    // Greedy chord simplification.
    const keep: Array<[number, number]> = [loop[0]];
    let a = 0;
    for (let b = 2; b < loop.length; b++) {
      const [ax, ay] = loop[a];
      const [bx, by] = loop[b];
      const l = Math.hypot(bx - ax, by - ay) || 1e-6;
      let ok = b - a < 24;
      for (let m = a + 1; ok && m < b; m++)
        ok =
          Math.abs((loop[m][0] - ax) * (by - ay) - (loop[m][1] - ay) * (bx - ax)) / l <= tol &&
          l > 0.01;
      if (!ok) {
        a = b - 1;
        keep.push(loop[a]);
      }
    }
    keep.push(loop[loop.length - 1]);
    let qx = Math.round(keep[0][0] * 2);
    let qy = Math.round(keep[0][1] * 2);
    d += `M${qx} ${qy}l`;
    let first = true;
    for (let k = 1; k < keep.length; k++) {
      const x = Math.round(keep[k][0] * 2);
      const y = Math.round(keep[k][1] * 2);
      if (x === qx && y === qy) continue;
      const ex = x - qx;
      const ey = y - qy;
      d += `${first || ex < 0 ? "" : " "}${ex}${ey < 0 ? "" : " "}${ey}`;
      first = false;
      qx = x;
      qy = y;
    }
    d += first ? "0 0z" : "z";
  }
  return d;
}

/** The field as opaque nested tones: {v > t} painted in colour(t), dark to light. */
export function isobands(
  f: Field,
  levels: number[],
  colour: (l: number) => string,
  tol: number,
  minArea: number
): string {
  return levels
    .map((t, k) => {
      const d = contour(f, t, tol, minArea);
      const mid = k + 1 < levels.length ? (t + levels[k + 1]) / 2 : t;
      return d ? `<path d="${d}" fill="${colour(mid)}"/>` : "";
    })
    .join("");
}

/** Lightness steps: fine in the darks (≈ 2 code values), wider in the lights. */
export function toneSteps(lo: number, hi: number, fine: number): number[] {
  const out: number[] = [];
  for (let l = lo; l < hi; l += fine * (1 + 2.2 * smooth(0.22, 0.5, l))) out.push(l);
  return out;
}

/** Colour by OKLab lightness along a list of palette tones (dark → light). */
export function rampByLightness(cols: string[]): (l: number) => string {
  const stops = cols.map(c => ({ c, l: lightness(c) })).sort((a, b) => a.l - b.l);
  return l => {
    for (let i = 1; i < stops.length; i++)
      if (l <= stops[i].l || i === stops.length - 1)
        return mix(
          stops[i - 1].c,
          stops[i].c,
          (l - stops[i - 1].l) / Math.max(1e-6, stops[i].l - stops[i - 1].l)
        );
    return stops[0].c;
  };
}
