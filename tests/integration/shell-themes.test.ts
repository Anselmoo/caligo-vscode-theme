/**
 * The shell themes, loaded by the shells themselves.
 *
 * A string comparison would only pin what the generator wrote. Here bash, zsh and fish read the
 * files on a pseudo-terminal and report what they made of them. A shell that is not installed is
 * skipped, except where REQUIRE_SHELLS is set (CI installs all three).
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  buildCoreColors,
  extractManifestColors,
  extractTerminalColors,
} from "../../scripts/generate-themes-manifest";
import { sourceFromTheme } from "../../src/export/shared";
import { bashFormatter, fishFormatter, zshFormatter } from "../../src/export/shell";
import type { ThemeIndexEntry } from "../../src/types/theme";

const themesDir = join(process.cwd(), "themes");
const keys = readdirSync(themesDir)
  .filter(f => /^Caligo-.*\.json$/.test(f))
  .map(f => f.replace(".json", ""));

function sourceOf(key: string) {
  const theme = JSON.parse(readFileSync(join(themesDir, `${key}.json`), "utf-8"));
  const colors = extractManifestColors(theme);
  return sourceFromTheme({
    key,
    seedLabel: key,
    harmonyLabel: "test",
    colors,
    terminal: extractTerminalColors(theme.colors),
    core: buildCoreColors(colors),
  } as unknown as ThemeIndexEntry);
}

const has = (command: string) => spawnSync(command, ["--version"]).status === 0;
// `script` gives the shell a terminal; only the util-linux one takes these flags.
const hasPty = process.platform === "linux" && has("script");
const required = Boolean(process.env.REQUIRE_SHELLS);

let dir: string;
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "caligo-shell-"));
  for (const key of keys) {
    const source = sourceOf(key);
    for (const f of [bashFormatter, zshFormatter, fishFormatter]) {
      writeFileSync(join(dir, `${key}.${f.extension}`), f.generate(source).content);
    }
  }
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Interactive, without the machine's own startup files. */
const interactive = {
  bash: "bash --norc --noprofile -i",
  zsh: "zsh -f -i",
  fish: "fish --no-config -i",
};
type Shell = keyof typeof interactive;

/** Run `commands` in an interactive shell on a pseudo-terminal; return everything it printed. */
function onTerminal(shell: Shell, commands: string, env: Record<string, string> = {}): string {
  const file = join(dir, `run.${shell}`);
  writeFileSync(file, commands);
  return execFileSync(
    "script",
    ["-qec", `${interactive[shell]} -c 'source ${file}'`, "/dev/null"],
    {
      encoding: "utf-8",
      env: {
        PATH: process.env.PATH ?? "",
        HOME: dir,
        TERM: "xterm-256color",
        COLORTERM: "truecolor",
        LANG: "C.UTF-8",
        ...env,
      },
    }
  ).replace(/\r\n/g, "\n");
}

const xcolor = (hex: string) => `rgb:${hex.slice(1, 3)}/${hex.slice(3, 5)}/${hex.slice(5, 7)}`;
const osc = (body: string) => `\x1b]${body}\x07`;

/** What a terminal must receive for this theme, read from the theme itself. */
function expectedPalette(key: string): string {
  const { terminal } = sourceOf(key);
  return [
    ...terminal.ansi.map((hex, i) => osc(`4;${i};${xcolor(hex)}`)),
    osc(`10;${xcolor(terminal.foreground)}`),
    osc(`11;${xcolor(terminal.background)}`),
    osc(`12;${xcolor(terminal.cursor)}`),
    osc(`17;${xcolor(terminal.selection)}`),
  ].join("");
}

const KEY = "Caligo-DeepSable";

describe("shell themes: colours", () => {
  it("covers all 50 themes with sixteen opaque ANSI colours", () => {
    expect(keys).toHaveLength(50);
    for (const key of keys) {
      const { terminal } = sourceOf(key);
      expect(terminal.ansi).toHaveLength(16);
      const all = [...terminal.ansi, terminal.background, terminal.selection, terminal.cursor];
      for (const hex of all) expect(hex).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("takes the ANSI colours from the theme VS Code gets", () => {
    const { colors } = JSON.parse(readFileSync(join(themesDir, `${KEY}.json`), "utf-8"));
    const { ansi } = sourceOf(KEY).terminal;
    expect(ansi[1]).toBe(colors["terminal.ansiRed"].toLowerCase());
    expect(ansi[12]).toBe(colors["terminal.ansiBrightBlue"].toLowerCase());
  });
});

describe.each(["bash", "zsh", "fish"] as const)("shell themes: %s", shell => {
  const available = hasPty && has(shell);

  it.runIf(required)("is installed where shells are required", () => {
    expect(available).toBe(true);
  });

  it.runIf(available)("parses the file of every theme", () => {
    const check = shell === "fish" ? "--no-execute" : "-n";
    const failed = keys.filter(key => {
      const run = spawnSync(shell, [check, join(dir, `${key}.${shell}`)], { encoding: "utf-8" });
      return run.status !== 0 || run.stderr !== "";
    });
    expect(failed).toEqual([]);
  });

  it.runIf(available)("sends the terminal exactly the theme's palette, and nothing else", () => {
    expect(onTerminal(shell, `source ${dir}/${KEY}.${shell}\n`)).toContain(expectedPalette(KEY));
    const visible = onTerminal(shell, `source ${dir}/${KEY}.${shell}; echo END\n`)
      // biome-ignore lint/suspicious/noControlCharactersInRegex: OSC and CSI sequences are the subject
      .replace(/\x1b\][^\x1b\x07]*(\x1b\\|\x07)|\x1b[[(>=?][0-9;?]*[A-Za-z]?/g, "");
    expect(visible.trim()).toBe("END");
  });

  it.runIf(available)("leaves the terminal's colours alone when told to, and in VS Code", () => {
    const load = `source ${dir}/${KEY}.${shell}\n`;
    const ansiSet = "\x1b]4;";
    expect(onTerminal(shell, load, { CALIGO_TERMINAL: "0" })).not.toContain(ansiSet);
    expect(onTerminal(shell, load, { TERM_PROGRAM: "vscode" })).not.toContain(ansiSet);
    expect(onTerminal(shell, load, { TERM: "linux" })).not.toContain(ansiSet);
  });

  it.runIf(available)("hands the terminal its own colours back", () => {
    const out = onTerminal(shell, `source ${dir}/${KEY}.${shell}\ncaligo_terminal_reset\n`);
    expect(out).toContain(["104", "110", "111", "112", "117"].map(osc).join(""));
  });

  it.runIf(available)("writes LS_COLORS that ls accepts", () => {
    const out = onTerminal(
      shell,
      `source ${dir}/${KEY}.${shell}\nmkdir -p ${dir}/lsdir/sub\nls --color=always ${dir}/lsdir\n`,
      { CALIGO_TERMINAL: "0" }
    );
    expect(out).not.toMatch(/unparsable|unrecognized/);
    expect(out).toContain("\x1b[1;34msub");
  });
});

describe("shell themes: what each shell does with its file", () => {
  const { groups, terminal } = sourceOf(KEY);
  const strings = groups.syntax["syntax-strings"].hex;
  const rgb = (hex: string) =>
    [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)).join(";");

  it.runIf(hasPty && has("fish"))("fish paints quotes in the editor's string colour", () => {
    const out = onTerminal("fish", `source ${dir}/${KEY}.fish\nset_color $fish_color_quote\n`, {
      CALIGO_TERMINAL: "0",
    });
    expect(out).toContain(`38;2;${rgb(strings)}m`);
  });

  it.runIf(hasPty && has("zsh"))("zsh hands the highlighter the editor's string colour", () => {
    const out = onTerminal(
      "zsh",
      `source ${dir}/${KEY}.zsh\nprint -r -- "$ZSH_HIGHLIGHT_STYLES[single-quoted-argument]"\n` +
        `print -P -- "%F{${strings}}x%f"\nprint -r -- "$ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE"\n`,
      { CALIGO_TERMINAL: "0" }
    );
    expect(out).toContain(`fg=${strings}`);
    expect(out).toContain(`fg=${terminal.ansi[8]}`);
    expect(out).toContain(`\x1b[38;2;${rgb(strings)}m`);
  });

  it.runIf(hasPty && has("bash"))("bash colours the prompt only on request", () => {
    // `\${PS1@P}` expands the prompt as bash would print it.
    const show = (setup: string) =>
      onTerminal(
        "bash",
        `PS1=mine\nsource ${dir}/${KEY}.bash\n${setup}\nprintf '%s' "\${PS1@P}"\n`,
        {
          CALIGO_TERMINAL: "0",
        }
      );
    expect(show("true")).toBe("mine");
    const themed = (setup: string) =>
      onTerminal("bash", `source ${dir}/${KEY}.bash\n${setup}\nprintf '%s' "\${PS1@P}"\n`, {
        CALIGO_TERMINAL: "0",
        CALIGO_PROMPT: "1",
      });
    expect(themed("true")).toMatch(/\[32m\W*[$#]/);
    expect(themed("false")).toMatch(/\[31m\W*[$#]/);
  });
});
