/**
 * How sure the importer is of one thing it wrote:
 *
 * - `inferred`: read from the input by a rule that has one answer.
 * - `guessed`: the likeliest of several readings; check it.
 * - `left`: not in the input, or not safe to decide; a person finishes it.
 */
export type ReportKind = "inferred" | "guessed" | "left";

/** One thing the importer inferred, guessed or left for a person. */
export interface ReportEntry {
  /** How sure the importer is. */
  kind: ReportKind;
  /**
   * What the entry is about: `structure`, `whitespace`, `naming`, `styles`,
   * `variant`, `props`, `script`, `id`, `element`, `annotation` or `form`.
   */
  topic: string;
  /**
   * The path of the node in the template, as a validation error names it
   * (`children[0].children[2]`); empty for the component as a whole.
   */
  path: string;
  /** What was read, and what a person does about it. */
  message: string;
  /**
   * True when the template does not validate until a person makes the edit
   * the message names.
   */
  required?: boolean;
  /**
   * A required edit in a few words, as a TypeScript module carries it in a
   * `TODO` comment above the place.
   */
  todo?: string;
}

/** The naming convention an import read the classes with. */
export interface ReportedConvention {
  /** The convention's name. */
  name: "bem" | "suit";
  /**
   * The options the extension is built with for the template to render the
   * input's classes: the ones given to the import and the ones it found;
   * empty when the defaults do.
   */
  options: Record<string, unknown>;
  /**
   * The options among them the import found itself, which the build must
   * be given: a casing, a namespace, a state written as a class.
   */
  required: Record<string, unknown>;
  /** How many of the input's class tokens the convention explains. */
  explained: number;
  /** How many class tokens the input has. */
  total: number;
  /** Whether the convention was chosen by score among several. */
  chosen: boolean;
}

/** Everything an import has to say about what it wrote. */
export interface ImportReport {
  /** The component's name. */
  name: string;
  /** The entries, in document order within each kind. */
  entries: ReportEntry[];
  /** The convention the classes were read with, if any. */
  convention?: ReportedConvention;
  /**
   * How many `style` attributes were written as the node's style, and how
   * many were left out of the template; absent when the HTML had none.
   */
  styleAttributes?: { written: number; left: number };
}

const HEADINGS: Record<ReportKind, string> = {
  left: "Left for a person",
  guessed: "Guessed",
  inferred: "Inferred",
};

/**
 * A convention as the call that builds its extension: `bem()`, or
 * `bem({ casing: { block: 'pascal' } })`.
 *
 * @param convention - The convention and the options it needs.
 * @returns The call, as source text.
 */
export function conventionCall(convention: ReportedConvention): string {
  return Object.keys(convention.options).length === 0
    ? `${convention.name}()`
    : `${convention.name}(${JSON.stringify(convention.options)
        .replace(/"([A-Za-z_$][\w$]*)":/g, "$1: ")
        .replace(/"/g, "'")
        .replace(/\{/g, "{ ")
        .replace(/\}/g, " }")
        .replace(/,/g, ", ")})`;
}

/**
 * Writes a report as Markdown: what is left for a person first, then what
 * was guessed, then what was inferred, each entry with its node path.
 *
 * @param report - The report of an import.
 * @returns The Markdown text, ending in a line break.
 *
 * @example
 * const { report } = importHtml('<button class="button">Save</button>');
 * console.log(formatReport(report));
 */
export function formatReport(report: ImportReport): string {
  const lines: string[] = [`# Import report: ${report.name}`, ""];
  const required = report.entries.filter((entry) => entry.required === true);
  lines.push(
    required.length === 0
      ? "The template validates as written."
      : `The template does not validate until ${required.length === 1 ? "one edit is" : `${required.length} edits are`} made; ${required.length === 1 ? "it is" : "they are"} marked **required** below.`,
    "Static HTML holds no props, events, conditions, iteration or slots: add the ones the component needs.",
    "",
  );
  if (report.convention !== undefined) {
    const { convention } = report;
    lines.push(
      `Naming convention: \`${conventionCall(convention)}\`, which explains ${convention.explained} of ${convention.total} class ${convention.total === 1 ? "token" : "tokens"}${convention.chosen ? " (chosen by score)" : ""}.`,
      "",
    );
  }
  for (const kind of ["left", "guessed", "inferred"] as const) {
    const entries = report.entries.filter((entry) => entry.kind === kind);
    if (entries.length === 0) {
      continue;
    }
    lines.push(`## ${HEADINGS[kind]}`, "");
    for (const entry of entries) {
      const where = entry.path === "" ? "component" : entry.path;
      lines.push(
        `- ${entry.required === true ? "**required** " : ""}\`${where}\` (${entry.topic}): ${entry.message}`,
      );
    }
    lines.push("");
  }
  return `${lines.join("\n").trimEnd()}\n`;
}

/**
 * Writes a report as the few lines a command prints: the counts, then what
 * is left for a person and what was guessed, one line each. What was
 * inferred is counted alone; {@link formatReport} lists it.
 *
 * @param report - The report of an import.
 * @returns The lines.
 *
 * @example
 * for (const line of summarizeReport(report)) console.log(line);
 */
export function summarizeReport(report: ImportReport): string[] {
  const count = (kind: ReportKind): number =>
    report.entries.filter((entry) => entry.kind === kind).length;
  const required = report.entries.filter(
    (entry) => entry.required === true,
  ).length;
  const lines = [
    `${report.name}: ${count("left")} left for a person${required === 0 ? "" : ` (${required} required before it validates)`}, ${count("guessed")} guessed, ${count("inferred")} inferred`,
  ];
  if (report.convention !== undefined) {
    lines.push(
      `  naming: ${conventionCall(report.convention)} explains ${report.convention.explained} of ${report.convention.total} class tokens`,
    );
  }
  if (report.styleAttributes !== undefined) {
    const { written, left } = report.styleAttributes;
    lines.push(
      `  style attributes: ${written} written as node styles, ${left} left out`,
    );
  }
  for (const kind of ["left", "guessed"] as const) {
    for (const entry of report.entries) {
      if (entry.kind === kind) {
        lines.push(
          `  ${entry.required === true ? "required" : kind} ${entry.path === "" ? "component" : entry.path}: ${entry.message}`,
        );
      }
    }
  }
  return lines;
}
