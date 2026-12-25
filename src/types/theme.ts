/**
 * Core Theme Type Definitions
 * Single source of truth for theme-related types across the codebase
 */

/**
 * Theme harmony mode identifier
 * Maps to HarmonyMode string union from harmony-colors.ts
 */
export type ThemeHarmonyId =
  | "balanced"
  | "analogous"
  | "monochromatic"
  | "triadic"
  | "split-complementary";

/**
 * OKLCH color representation
 */
export interface ThemeOKLCH {
  l: number;
  c: number;
  h: number;
}

/**
 * Core theme colors for display
 */
export interface ThemeColors {
  bg0: string;
  bg1: string;
  bg2: string;
  fg0: string;
  fg1: string;
  fgMuted: string;
  accent: string;
  error: string;
  /** editorWarning.foreground of the shipped theme */
  warning: string;
  /** gitDecoration.addedResourceForeground of the shipped theme (testing.iconPassed, terminal.ansiGreen as fallbacks) */
  success: string;
  /** editorInfo.foreground of the shipped theme */
  info: string;
  strings: string;
  types: string;
  functions: string;
  keywords: string;
  decorator: string;
}

/**
 * What the theme gives a terminal. Every value is an opaque #rrggbb: a shell or terminal has no
 * alpha channel, so translucent theme colours are already composited over the background.
 */
export interface ThemeTerminalColors {
  background: string;
  foreground: string;
  cursor: string;
  selection: string;
  /** ANSI colours 0 to 15: black, red, green, yellow, blue, magenta, cyan, white, then bright. */
  ansi: string[];
}

/**
 * Core color with metadata
 */
export interface ThemeCoreColor {
  key: string;
  label: string;
  hex: string;
  oklch: ThemeOKLCH;
}

/**
 * Theme seed metadata for UI display
 */
export interface ThemeSeed {
  id: string;
  slug: string;
  label: string;
}

/**
 * Theme harmony metadata for UI display
 */
export interface ThemeHarmony {
  id: ThemeHarmonyId;
  label: string;
}

/**
 * Complete theme entry in theme index
 */
export interface ThemeIndexEntry {
  key: string;
  seedId: string;
  seedSlug: string;
  seedLabel: string;
  harmonyId: ThemeHarmonyId;
  harmonyLabel: string;
  displayName: string;
  /** The theme's name as VS Code lists it, e.g. "Caligo (Aurora Noir — Monochromatic · 2 weights)". */
  vscodeLabel: string;
  colors: ThemeColors;
  terminal: ThemeTerminalColors;
  core: ThemeCoreColor[];
  oklch: {
    accent: ThemeOKLCH;
    bg: ThemeOKLCH;
    fg: ThemeOKLCH;
  };
}

/**
 * Theme index manifest
 */
export interface ThemeIndex {
  defaultThemeKey: string;
  seeds: ThemeSeed[];
  harmonies: ThemeHarmony[];
  themes: Record<string, ThemeIndexEntry>;
}
