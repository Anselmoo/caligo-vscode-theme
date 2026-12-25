import { converter } from "culori";
import { describe, expect, it } from "vitest";
import { wcagContrastRatio } from "../contrast.js";
import { derivePalette } from "../palette.js";
import { expandSeedVariants, loadAllSeeds } from "../seeds.js";
import { CHART_HUES } from "../semantic-colors.js";
import { buildVscodeThemeJson } from "../vscode-theme.js";

const toOklch = converter("oklch") as (c: string) => { h?: number };
const hueDistance = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

const MODES = {
  none: "Balanced",
  analogous: "Analogous",
  monochromatic: "Monochromatic",
  "split-complementary": "SplitComplementary",
  triadic: "Triadic",
} as const;

const themes = (await loadAllSeeds()).flatMap(expandSeedVariants).map(seed => ({
  id: seed.id,
  colors: buildVscodeThemeJson(derivePalette(seed, MODES[seed.harmony ?? "none"])).colors,
}));

describe("chart colours", () => {
  it("covers every theme", () => {
    expect(themes).toHaveLength(50);
  });

  // VS Code paints failure icons with charts.red and success icons with charts.green, so the
  // names are a contract. The decorative wheel rotates with the accent and cannot honour it.
  it("shows the hue each chart colour is named after, in every theme", () => {
    const wrong = themes.flatMap(t =>
      Object.entries(CHART_HUES)
        .filter(([name, hue]) => hueDistance(toOklch(t.colors[`charts.${name}`]).h ?? 0, hue) > 15)
        .map(([name]) => `${t.id} charts.${name} ${t.colors[`charts.${name}`]}`)
    );
    expect(wrong).toEqual([]);
  });

  it("keeps chart glyphs at 3:1 or better on the surfaces they are drawn on", () => {
    for (const t of themes)
      for (const name of Object.keys(CHART_HUES))
        for (const bg of ["editor.background", "sideBar.background"])
          expect(
            wcagContrastRatio(t.colors[`charts.${name}`], t.colors[bg]),
            `${t.id} charts.${name} on ${bg}`
          ).toBeGreaterThanOrEqual(3);
  });

  it("feeds confetti from the chart colours, as VS Code does by default", () => {
    const order = ["red", "orange", "yellow", "green", "blue", "purple"];
    for (const t of themes)
      expect(order.map((_, i) => t.colors[`confetti.color${i + 1}`])).toEqual(
        order.map(name => t.colors[`charts.${name}`])
      );
  });
});
