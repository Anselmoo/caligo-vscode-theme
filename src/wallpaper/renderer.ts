/**
 * Wallpaper Renderer
 *
 * Main entry point: seed + harmonyMode + platform + textVariant → SVG string.
 *
 * Pipeline:
 *   1. derivePalette(seed, themeMode) — get OKLCH-derived hex palette
 *   2. extractWallpaperColors(palette) — pick the fields we need
 *   3. composeSeedWallpaper(brickParams) → the seed's bare 3D scene
 *      (registry in compose.ts; scenes in motifs/, method in spike/scene-brief.md)
 *   4. MODE_COMPOSERS[harmonyMode](scene, params) → scene with the mode overlay
 *      (applied here once; the registry deliberately holds the mode-free motifs)
 *   5. Optionally inject textBrick (bottom-left pill, lines from labelLines)
 *   6. toSvgDocument(composed, viewBox) → final SVG string
 */

import { textBrick } from "./bricks/index.js";
import { composeSeedWallpaper } from "./compose.js";
import { mergeBricks, toSvgDocument } from "./composer.js";
import { MODE_COMPOSERS } from "./modes/index.js";
import type {
  BrickParams,
  ComposedWallpaper,
  Platform,
  TextVariant,
  WallpaperColors,
  WallpaperSpec,
} from "./types.js";
import { MODE_TOPICS, PLATFORM_SIZES } from "./types.js";

// ─── Palette extraction ───────────────────────────────────────────────────────

import type { DerivedPalette } from "../lib/palette.js";

export function extractWallpaperColors(palette: DerivedPalette): WallpaperColors {
  const h = palette.harmony;
  // For non-"none" modes the decorative wheel hues cluster near the base hue
  // (e.g. all within ±40° for analogous). Map hue* slots to the harmony
  // palette instead so every layer gets a genuinely diverse color.
  const isNone = h.mode === "none";
  return {
    bg: palette.bg0,
    bgSoft: palette.bg1,
    bgMid: palette.bg2,
    accent: palette.accent,
    accentSoft: palette.accentSoft,
    accentMuted: palette.accentMuted,
    hueRed: isNone ? palette.hueRed : h.tags,
    hueOrange: isNone ? palette.hueOrange : h.numbers,
    hueYellow: isNone ? palette.hueYellow : h.constants,
    hueGreen: isNone ? palette.hueGreen : h.strings,
    hueCyan: isNone ? palette.hueCyan : h.types,
    hueBlue: isNone ? palette.hueBlue : h.functions,
    huePurple: isNone ? palette.huePurple : h.keywords,
    strings: h.strings,
    keywords: h.keywords,
    functions: h.functions,
    types: h.types,
    variables: h.variables,
    // These 4 roles always have well-spread hues regardless of harmony mode
    constants: h.constants,
    numbers: h.numbers,
    tags: h.tags,
    attributes: h.attributes,
  };
}

// ─── Text label ───────────────────────────────────────────────────────────────

/**
 * The two label lines of a `-text` wallpaper (bottom-left pill, `textBrick`).
 *
 * `textBrick` never wraps and caps its pill at 90 % of the canvas width. On a
 * landscape canvas "<Seed> · <Topic>" fits on the large second line (the
 * longest, "Midnight Atelier · Split Complementary", ends near x 2220 of 3840
 * on monitor and x 1590 of 2732 on tablet). On the portrait mobile canvas the
 * same line would run to x ≈ 1620 of 1290, so there the seed name moves up to
 * the small first line and the second line carries only the harmony topic.
 */
export function labelLines(
  spec: Pick<WallpaperSpec, "seedDisplayName" | "harmonyMode">,
  viewBox: { width: number; height: number }
): { line1: string; line2: string } {
  const topic = MODE_TOPICS[spec.harmonyMode] ?? "Balanced";
  if (viewBox.height > viewBox.width) {
    return { line1: `Caligo · ${spec.seedDisplayName}`, line2: topic };
  }
  return { line1: "Caligo", line2: `${spec.seedDisplayName} · ${topic}` };
}

// ─── Core render function ─────────────────────────────────────────────────────

export interface RenderWallpaperOptions {
  palette: DerivedPalette;
  spec: WallpaperSpec;
}

let lastScene: { key: string; scene: ComposedWallpaper } | undefined;

/**
 * Seed-mapped scene → mode overlay (the only place the mode is applied).
 *
 * A scene is a pure function of its params and takes seconds to compute, and the `-text` twin of
 * a wallpaper (next in `buildAllSpecs`) uses the very same one, so the last scene is kept.
 */
function composeScene(params: BrickParams): ComposedWallpaper {
  const key = JSON.stringify(params);
  if (lastScene?.key !== key) {
    const modeComposer = MODE_COMPOSERS[params.harmonyMode] ?? MODE_COMPOSERS.none;
    lastScene = { key, scene: modeComposer(composeSeedWallpaper(params), params) };
  }
  return lastScene.scene;
}

/**
 * Renders a single wallpaper SVG string.
 * Call this function for each of the 300 spec combinations.
 */
export function renderWallpaperSvg(options: RenderWallpaperOptions): string {
  const { palette, spec } = options;
  const { seedId, harmonyMode, platform, textVariant } = spec;

  const colors = extractWallpaperColors(palette);
  const viewBox = PLATFORM_SIZES[platform];

  const params: BrickParams = {
    viewBox,
    colors,
    seedId,
    harmonyMode,
    platform,
  };

  const withMode = composeScene(params);

  // Optionally inject text
  let finalComposed = withMode;
  if (textVariant === "text") {
    const label = textBrick(params, { ...labelLines(spec, viewBox), position: "bottom-left" });
    const merged = mergeBricks([label]);
    finalComposed = {
      defs: [withMode.defs, merged.defs].filter(Boolean).join("\n"),
      elements: [withMode.elements, merged.elements].filter(Boolean).join("\n"),
    };
  }

  return toSvgDocument(finalComposed, viewBox);
}

// ─── Spec builder helpers ────────────────────────────────────────────────────

/** All 300 specs (50 seed×mode × 3 platforms × 2 text variants) */
export function buildAllSpecs(
  seeds: Array<{ id: string; displayName: string; harmonyMode: string }>
): WallpaperSpec[] {
  const platforms: Platform[] = ["monitor", "tablet", "mobile"];
  const textVariants: TextVariant[] = ["no-text", "text"];
  const specs: WallpaperSpec[] = [];

  for (const seed of seeds) {
    const topic = MODE_TOPICS[seed.harmonyMode] ?? "Balanced";
    for (const platform of platforms) {
      for (const textVariant of textVariants) {
        specs.push({
          seedId: seed.id,
          seedDisplayName: seed.displayName,
          harmonyMode: seed.harmonyMode,
          topic,
          platform,
          textVariant,
          displayName: `${seed.displayName} · ${topic}`,
        });
      }
    }
  }

  return specs;
}

/** File path for a wallpaper relative to the public/wallpapers directory */
export function wallpaperFilename(spec: WallpaperSpec, ext: "svg" | "png"): string {
  const mode = spec.harmonyMode === "none" ? "balanced" : spec.harmonyMode;
  const textSuffix = spec.textVariant === "text" ? "-text" : "";
  return `${spec.seedId}/${mode}/${spec.platform}${textSuffix}.${ext}`;
}

// ─── Thumbnails ───────────────────────────────────────────────────────────────

/**
 * Re-exported from ./types.js so build scripts can pull the whole thumbnail API
 * from one place. The Vue gallery imports them from ./types.js directly — this
 * module drags in the entire brick/compose library and must stay out of the
 * client bundle.
 */
export { THUMBNAIL_LONG_EDGE, thumbnailSize } from "./types.js";

/** File path for a wallpaper's gallery thumbnail, relative to public/wallpapers. */
export function thumbnailFilename(spec: WallpaperSpec): string {
  return wallpaperFilename(spec, "svg").replace(/\.svg$/, ".webp");
}
