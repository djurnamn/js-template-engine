import type { ComponentNode } from "@js-template-engine/types";

import type { ImportReport } from "./report";

const PRINT_WIDTH = 80;
const INDENTATION = "  ";

/** What {@link writeTemplateModule} takes beside the template. */
export interface WriteTemplateModuleOptions {
  /**
   * `'typescript'` (the default) writes a module whose default export is
   * the template passed through `defineTemplate`; `'json'` writes the
   * template as JSON.
   */
  format?: "typescript" | "json";
  /**
   * The import's report. Each required edit is written into a TypeScript
   * module as a `TODO` comment above the place it names.
   */
  report?: ImportReport;
}

function quote(value: string): string {
  const singles = (value.match(/'/g) ?? []).length;
  const doubles = (value.match(/"/g) ?? []).length;
  const mark = doubles > singles ? "'" : '"';
  let text = "";
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (character === "\\" || character === mark) {
      text += `\\${character}`;
    } else if (character === "\n") {
      text += "\\n";
    } else if (character === "\r") {
      text += "\\r";
    } else if (character === "\t") {
      text += "\\t";
    } else if (code < 0x20 || code === 0x2028 || code === 0x2029) {
      text += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      text += character;
    }
  }
  return `${mark}${text}${mark}`;
}

/** A string as source: a template literal for text of several lines. */
function stringSource(value: string): string {
  return value.includes("\n") &&
    !value.includes("`") &&
    !value.includes("${") &&
    !value.includes("\\") &&
    !value.includes("\r")
    ? `\`${value}\``
    : quote(value);
}

const keySource = (key: string): string =>
  /^[A-Za-z_$][\w$]*$/.test(key) ? key : quote(key);

const isLeaf = (value: unknown): boolean =>
  value === null ||
  typeof value !== "object" ||
  (Array.isArray(value) ? value.length === 0 : Object.keys(value).length === 0);

class ModulePrinter {
  /**
   * @param comments - The comment lines to write above each path.
   * @param json - Whether to print JSON: every key and string in double
   *   quotes, no comma after a last entry, and no comments.
   */
  constructor(
    private readonly comments: ReadonlyMap<string, string[]>,
    private readonly json = false,
  ) {}

  /**
   * Prints a value. The first line carries no indentation; `used` is how
   * much of that line is taken before the value and after it.
   */
  print(value: unknown, depth: number, path: string, used: number): string {
    if (typeof value === "string") {
      return this.json ? JSON.stringify(value) : stringSource(value);
    }
    if (value === null || typeof value !== "object") {
      return String(value);
    }
    const inner = INDENTATION.repeat(depth + 1);
    const outer = INDENTATION.repeat(depth);
    // The comma after an entry, which JSON leaves off the last one.
    const comma = (index: number, count: number): string =>
      this.json && index === count - 1 ? "" : ",";
    if (Array.isArray(value)) {
      if (value.length === 0) {
        return "[]";
      }
      const commented = value.some((_, index) =>
        this.comments.has(`${path}[${index}]`),
      );
      if (!commented && value.every(isLeaf)) {
        const line = `[${value.map((item, index) => this.print(item, depth, `${path}[${index}]`, 0)).join(", ")}]`;
        if (!line.includes("\n") && used + line.length <= PRINT_WIDTH) {
          return line;
        }
      }
      const lines = value.flatMap((item, index) => {
        const itemPath = `${path}[${index}]`;
        const after = comma(index, value.length);
        return [
          ...this.commentLines(itemPath, inner),
          `${inner}${this.print(item, depth + 1, itemPath, inner.length + after.length)}${after}`,
        ];
      });
      return `[\n${lines.join("\n")}\n${outer}]`;
    }
    const entries = Object.entries(value).filter(
      ([, entry]) => entry !== undefined,
    );
    if (entries.length === 0) {
      return "{}";
    }
    const lines = entries.flatMap(([key, entry], index) => {
      const entryPath = path === "" ? key : `${path}.${key}`;
      const name = this.json ? JSON.stringify(key) : keySource(key);
      const start = `${inner}${name}: `;
      const after = comma(index, entries.length);
      let printed = this.print(
        entry,
        depth + 1,
        entryPath,
        start.length + after.length,
      );
      // A string too long for its line moves under its key.
      if (
        !this.json &&
        typeof entry === "string" &&
        !printed.startsWith("`") &&
        name.length > INDENTATION.length &&
        start.length + printed.length + 1 > PRINT_WIDTH
      ) {
        printed = `\n${inner}${INDENTATION}${printed}`;
        return [
          ...this.commentLines(entryPath, inner),
          `${inner}${name}:${printed},`,
        ];
      }
      return [
        ...this.commentLines(entryPath, inner),
        `${start}${printed}${after}`,
      ];
    });
    return `{\n${lines.join("\n")}\n${outer}}`;
  }

  private commentLines(path: string, indentation: string): string[] {
    return (this.comments.get(path) ?? []).map(
      (line) => `${indentation}// ${line}`,
    );
  }
}

/**
 * Writes an imported template as a file's text: a TypeScript module that a
 * person edits next, formatted as Prettier formats it with its default
 * options, or JSON formatted the same way, so running Prettier on the file
 * changes nothing.
 *
 * @param template - The template of an import.
 * @param options - The format, and the report whose required edits become
 *   `TODO` comments.
 * @returns The file's text, ending in a line break.
 *
 * @example
 * const { template, report } = importHtml('<button class="button">Save</button>');
 * writeTemplateModule(template, { report });
 * // import { defineTemplate } from "@js-template-engine/types";
 * //
 * // export default defineTemplate({
 * //   type: "component",
 * //   name: "Button",
 * //   ...
 */
export function writeTemplateModule(
  template: ComponentNode,
  options: WriteTemplateModuleOptions = {},
): string {
  if (options.format === "json") {
    return `${new ModulePrinter(new Map(), true).print(template, 0, "", 0)}\n`;
  }
  const comments = new Map<string, string[]>();
  for (const entry of options.report?.entries ?? []) {
    if (entry.required === true && entry.path !== "") {
      comments.set(entry.path, [
        ...(comments.get(entry.path) ?? []),
        `TODO: ${entry.todo ?? entry.message}`,
      ]);
    }
  }
  const body = new ModulePrinter(comments).print(
    template,
    0,
    "",
    "export default defineTemplate(".length + 2,
  );
  return [
    'import { defineTemplate } from "@js-template-engine/types";',
    "",
    `export default defineTemplate(${body});`,
    "",
  ].join("\n");
}
