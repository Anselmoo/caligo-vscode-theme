/**
 * Terminal colour themes for bash, zsh and fish: one sourced file per shell.
 *
 * Two kinds of colour go in, on purpose:
 *   - Program output (`ls`, `grep`, the prompt) names ANSI colours by number, and the file sets
 *     those sixteen colours in the terminal itself (OSC 4). Programs that already print red then
 *     print Caligo's red, and terminals that refuse OSC 4 still show a sensible colour.
 *   - The command line being typed uses the editor's syntax colours as hex, so a string or a
 *     keyword looks the same in the shell as in VS Code. Both zsh and fish approximate hex on
 *     terminals without 24-bit colour. bash cannot highlight its command line.
 */
import { flattenHex } from "../lib/contrast.js";
import type { ExportSource } from "./shared.js";
import type { ExportFormat, ExportFormatter } from "./types.js";

type Shell = "bash" | "zsh" | "fish";

export const SHELLS: Record<Shell, { format: ExportFormat; rc: string }> = {
  bash: { format: "shell-bash", rc: "~/.bashrc" },
  zsh: { format: "shell-zsh", rc: "~/.zshrc" },
  fish: { format: "shell-fish", rc: "~/.config/fish/config.fish" },
};

const SITE = "https://anselmoo.github.io/caligo-vscode-theme";

/** File types by SGR code: colour carries the kind, and only what can hurt gets a background. */
const LS_COLORS = [
  "rs=0",
  "di=1;34",
  "ln=36",
  "or=31",
  "mi=31",
  "so=35",
  "pi=33",
  "do=35",
  "bd=1;33",
  "cd=1;33",
  "ex=32",
  "su=30;41",
  "sg=30;43",
  "tw=30;42",
  "ow=30;44",
  "st=30;44",
  ...["tar", "tgz", "gz", "bz2", "xz", "zst", "zip", "7z", "rar", "deb", "rpm", "jar"].map(
    ext => `*.${ext}=33`
  ),
  ...["png", "jpg", "jpeg", "gif", "webp", "avif", "svg", "mp4", "mkv", "webm", "mp3", "flac"].map(
    ext => `*.${ext}=35`
  ),
  ...["bak", "log", "old", "orig", "swp", "tmp"].map(ext => `*.${ext}=90`),
].join(":");

/** The BSD and macOS `ls` spelling of the file types above. */
const LSCOLORS = "exgxfxdxcxdxdxabadacae";

const GREP_COLORS = "ms=1;33:mc=1;33:sl=:cx=:fn=35:ln=90:bn=90:se=90";

/** The colours of a command line, by what each word is. */
function roles({ groups, terminal }: ExportSource) {
  const on = (hex: string) => flattenHex(hex, terminal.background);
  return {
    text: on(terminal.foreground),
    muted: on(groups.foregrounds["fg-muted"].hex),
    faint: on(terminal.ansi[8]),
    command: on(groups.syntax["syntax-functions"].hex),
    keyword: on(groups.syntax["syntax-keywords"].hex),
    string: on(groups.syntax["syntax-strings"].hex),
    option: on(groups.syntax["syntax-types"].hex),
    expansion: on(groups.syntax["syntax-decorator"].hex),
    error: on(groups.semantic.error.hex),
    accent: on(groups.accent.accent.hex),
    selection: on(terminal.selection),
  };
}

/** `#0f0e17` as the `rgb:0f/0e/17` every OSC-capable terminal parses. */
const xcolor = (hex: string) => `rgb:${hex.slice(1, 3)}/${hex.slice(3, 5)}/${hex.slice(5, 7)}`;

/** OSC sequences that give the terminal the theme's own colours, one per printf argument. */
function paletteCodes({ terminal }: ExportSource): string[] {
  return [
    ...terminal.ansi.map((hex, i) => `4;${i};${xcolor(hex)}`),
    `10;${xcolor(terminal.foreground)}`,
    `11;${xcolor(terminal.background)}`,
    `12;${xcolor(terminal.cursor)}`,
    `17;${xcolor(terminal.selection)}`,
  ];
}

const RESET_CODES = ["104", "110", "111", "112", "117"];

/** `printf` one OSC sequence per quoted argument; the format string is reused for each. */
function printOsc(codes: string[]): string {
  return [`  printf '\\033]%s\\007' \\`, `    ${codes.map(c => `'${c}'`).join(" \\\n    ")}`].join(
    "\n"
  );
}

function header(source: ExportSource, shell: Shell): string {
  const file = `~/.config/caligo/caligo.${shell}`;
  return [
    `# Caligo — ${source.title}, terminal colours for ${shell}`,
    "#",
    "#   mkdir -p ~/.config/caligo",
    `#   curl -fsSL ${SITE}/shell/${source.key}.${shell} -o ${file}`,
    "#",
    `# Then, in ${SHELLS[shell].rc}:`,
    "#",
    `#   source ${file}`,
    "#",
    "# Set these before that line to change what it does:",
    "#   CALIGO_TERMINAL=0   keep the terminal's own colours, theme the shell only",
    ...(shell === "fish" ? [] : ["#   CALIGO_PROMPT=1     use the small Caligo prompt"]),
  ].join("\n");
}

const posixTerminal = (
  source: ExportSource
) => `# Give the terminal the theme's sixteen colours, or hand its own ones back.
caligo_terminal() {
${printOsc(paletteCodes(source))}
}
caligo_terminal_reset() {
${printOsc(RESET_CODES)}
}
# VS Code's terminal follows the editor theme already; the Linux console has no OSC.
if [ "\${CALIGO_TERMINAL:-1}" != 0 ] && [ -t 1 ] && [ "\${TERM_PROGRAM:-}" != vscode ]; then
  case "\${TERM:-dumb}" in
    dumb | linux) ;;
    *) caligo_terminal ;;
  esac
fi

# ls, tree, fd, eza and completion lists; LSCOLORS is the BSD and macOS ls.
export LS_COLORS='${LS_COLORS}'
export LSCOLORS='${LSCOLORS}'
export GREP_COLORS='${GREP_COLORS}'`;

function bash(source: ExportSource): string {
  return `${header(source, "bash")}

case $- in
  *i*) ;;
  *) return 0 ;;
esac

${posixTerminal(source)}

# Completion lists: file types in colour, the part already typed picked out.
# The marked region needs bash 5.2; older versions ignore it.
bind 'set colored-stats on' 2>/dev/null
bind 'set colored-completion-prefix on' 2>/dev/null
bind 'set active-region-start-color "\\e[30;43m"' 2>/dev/null
bind 'set active-region-end-color "\\e[0m"' 2>/dev/null

# The $ turns red when the last command failed.
if [ "\${CALIGO_PROMPT:-0}" = 1 ]; then
  PS1='\\[\\e[90m\\]\\u@\\h\\[\\e[0m\\] \\[\\e[1;34m\\]\\w\\[\\e[0m\\] \\[\\e[$(($? ? 31 : 32))m\\]\\$\\[\\e[0m\\] '
fi
`;
}

function zsh(source: ExportSource): string {
  const c = roles(source);
  const styles: [string, string][] = [
    ["default", `fg=${c.text}`],
    ["unknown-token", `fg=${c.error}`],
    ["reserved-word", `fg=${c.keyword}`],
    ["command", `fg=${c.command}`],
    ["builtin", `fg=${c.command}`],
    ["function", `fg=${c.command}`],
    ["alias", `fg=${c.command}`],
    ["suffix-alias", `fg=${c.command},underline`],
    ["global-alias", `fg=${c.command}`],
    ["hashed-command", `fg=${c.command}`],
    ["arg0", `fg=${c.command}`],
    ["precommand", `fg=${c.keyword},underline`],
    ["autodirectory", `fg=${c.accent},underline`],
    ["path", `fg=${c.text},underline`],
    ["single-hyphen-option", `fg=${c.option}`],
    ["double-hyphen-option", `fg=${c.option}`],
    ["single-quoted-argument", `fg=${c.string}`],
    ["double-quoted-argument", `fg=${c.string}`],
    ["dollar-quoted-argument", `fg=${c.string}`],
    ["rc-quote", `fg=${c.expansion}`],
    ["dollar-double-quoted-argument", `fg=${c.expansion}`],
    ["back-double-quoted-argument", `fg=${c.expansion}`],
    ["back-dollar-quoted-argument", `fg=${c.expansion}`],
    ["globbing", `fg=${c.expansion}`],
    ["history-expansion", `fg=${c.expansion}`],
    ["command-substitution-delimiter", `fg=${c.expansion}`],
    ["process-substitution-delimiter", `fg=${c.expansion}`],
    ["back-quoted-argument-delimiter", `fg=${c.expansion}`],
    ["assign", `fg=${c.text}`],
    ["commandseparator", `fg=${c.keyword}`],
    ["redirection", `fg=${c.keyword}`],
    ["comment", `fg=${c.muted}`],
  ];
  return `${header(source, "zsh")}
#
# Works before or after zsh-syntax-highlighting and zsh-autosuggestions. Needs zsh 5.7.

[[ -o interactive ]] || return 0

${posixTerminal(source)}

# Without 24-bit colour, let zsh pick the nearest colour the terminal has.
[[ \${COLORTERM:-} == (truecolor|24bit) ]] || zmodload zsh/nearcolor 2>/dev/null

# Completion lists use the same file colours as ls.
zstyle ':completion:*' list-colors "\${(s.:.)LS_COLORS}"

# The line editor: marked region, incremental search, control characters, completion suffix.
zle_highlight=(
  'region:fg=${c.text},bg=${c.selection}'
  'isearch:fg=${c.accent},underline'
  'special:fg=${c.expansion}'
  'suffix:fg=${c.muted}'
  'paste:none'
)

# zsh-syntax-highlighting, in the colours of the editor.
typeset -gA ZSH_HIGHLIGHT_STYLES
ZSH_HIGHLIGHT_STYLES+=(
${styles.map(([name, style]) => `  ${name} '${style}'`).join("\n")}
)

# zsh-autosuggestions
typeset -g ZSH_AUTOSUGGEST_HIGHLIGHT_STYLE='fg=${c.faint}'

# The % turns red when the last command failed.
if [[ \${CALIGO_PROMPT:-0} == 1 ]]; then
  PROMPT='%F{8}%n@%m%f %B%F{blue}%~%f%b %(?.%F{green}.%F{red})%#%f '
fi
`;
}

function fish(source: ExportSource): string {
  const c = Object.fromEntries(
    Object.entries(roles(source)).map(([role, hex]) => [role, hex.slice(1)])
  ) as ReturnType<typeof roles>;
  const highlight: [string, string][] = [
    ["normal", c.text],
    ["command", c.command],
    ["builtin", c.command],
    ["function", c.command],
    ["keyword", c.keyword],
    ["quote", c.string],
    ["redirection", c.keyword],
    ["end", c.keyword],
    ["error", c.error],
    ["param", c.text],
    ["valid_path", "--underline"],
    ["option", c.option],
    ["comment", c.muted],
    ["operator", c.expansion],
    ["escape", c.expansion],
    ["autosuggestion", c.faint],
    ["selection", `${c.text} --background=${c.selection}`],
    ["search_match", `--background=${c.selection}`],
    ["history_current", "--bold"],
    ["cancel", c.error],
    ["cwd", "blue"],
    ["cwd_root", "red"],
    ["user", "green"],
    ["host", "normal"],
    ["host_remote", "yellow"],
    ["status", "red"],
  ];
  const pager: [string, string][] = [
    ["progress", c.muted],
    ["prefix", `${c.accent} --bold`],
    ["completion", c.text],
    ["description", c.muted],
    ["selected_background", `--background=${c.selection}`],
  ];
  return `${header(source, "fish")}

if status is-interactive
    # Give the terminal the theme's sixteen colours, or hand its own ones back.
    function caligo_terminal
${printOsc(paletteCodes(source)).replace(/^/gm, "      ")}
    end
    function caligo_terminal_reset
${printOsc(RESET_CODES).replace(/^/gm, "      ")}
    end
    # VS Code's terminal follows the editor theme already; the Linux console has no OSC.
    if test "$CALIGO_TERMINAL" != 0; and isatty stdout; and test "$TERM_PROGRAM" != vscode
        and not contains -- "$TERM" "" dumb linux
        caligo_terminal
    end

    # ls, tree, fd, eza and completion lists; LSCOLORS is the BSD and macOS ls.
    set -gx LS_COLORS '${LS_COLORS}'
    set -gx LSCOLORS '${LSCOLORS}'
    set -gx GREP_COLORS '${GREP_COLORS}'

    # The command line, in the colours of the editor.
${highlight.map(([name, value]) => `    set -g fish_color_${name} ${value}`).join("\n")}

    # The completion pager.
${pager.map(([name, value]) => `    set -g fish_pager_color_${name} ${value}`).join("\n")}
end
`;
}

function shellFormatter(
  shell: Shell,
  label: string,
  render: (source: ExportSource) => string
): ExportFormatter {
  const { format } = SHELLS[shell];
  const mimeType = "text/plain";
  return {
    format,
    label,
    extension: shell,
    mimeType,
    generate: source => ({
      format,
      content: render(source),
      filename: `caligo.${shell}`,
      mimeType,
    }),
  };
}

export const bashFormatter = shellFormatter("bash", "Terminal: bash", bash);
export const zshFormatter = shellFormatter("zsh", "Terminal: zsh", zsh);
export const fishFormatter = shellFormatter("fish", "Terminal: fish", fish);
