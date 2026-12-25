import type { ExportSource } from "./shared.js";

export type ExportFormat =
  | "css-custom-properties"
  | "css-oklch"
  | "scss-variables"
  | "design-tokens-w3c"
  | "tailwind-config"
  | "json-flat"
  | "json-grouped"
  | "shell-bash"
  | "shell-zsh"
  | "shell-fish";

export interface ExportOptions {
  /**
   * Optional prefix applied to exported token names.
   */
  prefix?: string;
}

export interface ExportResult {
  format: ExportFormat;
  content: string;
  filename: string;
  mimeType: string;
}

export interface ExportFormatter {
  format: ExportFormat;
  label: string;
  extension: string;
  mimeType: string;
  generate(source: ExportSource, options?: ExportOptions): ExportResult;
}
