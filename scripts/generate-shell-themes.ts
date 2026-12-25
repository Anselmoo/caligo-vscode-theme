/**
 * Write the bash, zsh and fish colours of every theme to public/shell/, where the site serves
 * them for `curl`. Run after generate-themes-manifest.ts, whose colours it formats.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sourceFromTheme } from "../src/export/shared.js";
import { bashFormatter, fishFormatter, zshFormatter } from "../src/export/shell.js";
import type { ThemeIndex } from "../src/types/theme.js";

const PUBLIC_DIR = join(process.cwd(), "public");
const OUT_DIR = join(PUBLIC_DIR, "shell");

const manifest = JSON.parse(
  readFileSync(join(PUBLIC_DIR, "themes-manifest.json"), "utf-8")
) as ThemeIndex;
const formatters = [bashFormatter, zshFormatter, fishFormatter];

mkdirSync(OUT_DIR, { recursive: true });
for (const entry of Object.values(manifest.themes)) {
  const source = sourceFromTheme(entry);
  for (const formatter of formatters) {
    writeFileSync(
      join(OUT_DIR, `${entry.key}.${formatter.extension}`),
      formatter.generate(source).content
    );
  }
}
console.log(`✅ Wrote ${Object.keys(manifest.themes).length * formatters.length} shell themes`);
