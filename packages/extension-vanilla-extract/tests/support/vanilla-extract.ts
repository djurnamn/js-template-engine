import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { compile, processVanillaFile } from "@vanilla-extract/integration";

import { stylesheetClassNames } from "@js-template-engine/core/emitter";

import {
  vanillaExtractExportNames,
  writeVanillaExtractModule,
  type VanillaExtractContext,
} from "../../src/write-module";

/** The package root, which the stylesheet's imports resolve from. */
const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

/** A vanilla-extract stylesheet as its real build leaves it. */
export interface CompiledVanillaExtract {
  /** The CSS the stylesheet extracts to. */
  css: string;
  /** The stylesheet's exports: each binding and the class name it holds. */
  exports: Record<string, string>;
  /** The CSS with each generated class name written as its binding's class. */
  restored(classNames: Record<string, string>): string;
}

/**
 * Builds a `.css.ts` stylesheet with vanilla-extract's own integration
 * (esbuild bundles the module, the integration evaluates it and extracts
 * its CSS), as a consumer's bundler plugin does.
 *
 * @param source - The stylesheet module's source.
 * @param fileName - The file's name, `Card.css.ts`.
 * @returns The extracted CSS and the module's exports.
 */
export async function compileVanillaExtract(
  source: string,
  fileName = "Card.css.ts",
): Promise<CompiledVanillaExtract> {
  const directory = join(
    PACKAGE_ROOT,
    "node_modules/.cache/vanilla-extract-tests",
    createHash("sha1").update(source).digest("hex").slice(0, 16),
  );
  mkdirSync(directory, { recursive: true });
  const filePath = join(directory, fileName);
  writeFileSync(filePath, source);
  const compiled = await compile({
    filePath,
    identOption: "debug",
    cwd: PACKAGE_ROOT,
  });
  let css = "";
  const module = await processVanillaFile({
    source: compiled.source,
    filePath,
    identOption: "debug",
    serializeVirtualCssPath: (file) => {
      css += file.source;
      return "extracted.css";
    },
  });
  const exports: Record<string, string> = {};
  for (const match of module.matchAll(
    /export var (\w+) = '((?:[^'\\]|\\.)*)';/g,
  )) {
    exports[match[1]] = match[2];
  }
  return {
    css,
    exports,
    restored: (classNames) => {
      let restored = css;
      // The longest generated name first: one may be a prefix of another.
      const bindings = Object.keys(exports).sort(
        (first, second) => exports[second].length - exports[first].length,
      );
      for (const binding of bindings) {
        const className = classNames[binding];
        if (className !== undefined) {
          restored = restored
            .split(`.${exports[binding]}`)
            .join(`.${className.replace(/[^\w-]/g, "\\$&")}`);
        }
      }
      return restored;
    },
  };
}

/**
 * Writes flat CSS as a vanilla-extract stylesheet and builds it for real.
 *
 * @param css - The stylesheet as flat CSS.
 * @param componentName - The component's name, which names the file.
 * @returns The module's source, and the CSS its build extracts with every
 *   generated class name written as the class it stands for.
 */
export async function buildVanillaExtract(
  css: string,
  componentName = "Card",
  context: Partial<VanillaExtractContext> = {},
): Promise<{ module: string; css: string }> {
  const classNames = stylesheetClassNames(css);
  const module = writeVanillaExtractModule(css, {
    ...context,
    componentName,
    exported: classNames,
  });
  const compiled = await compileVanillaExtract(
    module,
    `${componentName}.css.ts`,
  );
  const bindings = Object.fromEntries(
    [...vanillaExtractExportNames(classNames)].map(([className, binding]) => [
      binding,
      className,
    ]),
  );
  return { module, css: compiled.restored(bindings) };
}

/** One innermost rule of a stylesheet. */
export interface RuleEntry {
  /** The cascade layers around the rule, joined with ` | `. */
  layer: string;
  /** The properties the rule declares. */
  properties: string[];
  /** The rule as text: its at-rules, selector and declarations. */
  text: string;
  /** The rule's selector and declarations, without the at-rules around it. */
  rule: string;
}

/** The at-rules vanilla-extract writes ahead of every rule, outside any layer. */
const HOISTED_AT_RULE = /^@(?:font-face|keyframes|property)\b/;

/**
 * An at-rule's head without the always-true media queries the
 * vanilla-extract writer moves a rule into: `@media all` is no at-rule, and
 * `@media all and (min-width: 40rem)` is `@media (min-width: 40rem)`.
 */
function plainAtRule(head: string): string {
  if (!head.startsWith("@media ")) {
    return head;
  }
  const queries = head
    .slice("@media ".length)
    .split(/,\s*/)
    .map((query) =>
      query.replace(/^all(?: and \(min-width: 0\))*(?: and |$)/, ""),
    );
  return queries.every((query) => query === "")
    ? ""
    : `@media ${queries.join(", ")}`;
}

/**
 * A stylesheet as the list of its innermost rules, whitespace collapsed, a
 * selector list sorted, each rule's custom properties and `content` ahead
 * of its other declarations (where vanilla-extract writes them; neither
 * shares a value with another property, so its place decides nothing), and
 * an always-true media query read as no at-rule. Statements
 * (`@layer a, b;`) are left out, and so are `@font-face`, `@keyframes` and
 * `@property` blocks, which {@link hoistedBlocks} lists.
 *
 * @param css - The stylesheet.
 * @returns The rules, in order.
 */
export function ruleEntries(css: string): RuleEntry[] {
  const entries: RuleEntry[] = [];
  const stack: string[] = [];
  let buffer = "";
  const squash = (text: string): string => text.trim().replace(/\s+/g, " ");
  let quote: string | undefined;
  for (const character of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
    if (quote !== undefined) {
      buffer += character;
      if (character === quote) quote = undefined;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      buffer += character;
    } else if (character === "{") {
      const head = squash(buffer);
      stack.push(
        head.startsWith("@")
          ? plainAtRule(head)
          : head
              .split(/,\s*(?![^(]*\))/)
              .sort()
              .join(", "),
      );
      buffer = "";
    } else if (character === "}") {
      const declarations = buffer.split(";").map(squash).filter(Boolean);
      if (
        declarations.length > 0 &&
        !stack.some((head) => HOISTED_AT_RULE.test(head))
      ) {
        const first = (line: string): boolean =>
          line.startsWith("--") || line.startsWith("content:");
        const ordered = [
          ...declarations.filter((line) => line.startsWith("--")),
          ...declarations.filter((line) => line.startsWith("content:")),
          ...declarations.filter((line) => !first(line)),
        ];
        const around = stack.filter((head) => head !== "");
        entries.push({
          layer: around.filter((head) => head.startsWith("@layer")).join(" | "),
          properties: declarations.map((line) => line.split(":")[0].trim()),
          text: `${around.join(" | ")} { ${ordered.join("; ")} }`,
          rule: `${stack[stack.length - 1]} { ${ordered.join("; ")} }`,
        });
      }
      stack.pop();
      buffer = "";
    } else if (character === ";" && buffer.trim().startsWith("@")) {
      buffer = "";
    } else {
      buffer += character;
    }
  }
  return entries;
}

/** The cascade layers a stylesheet names, in the order it first names each. */
export function layerOrder(css: string): string[] {
  const layers: string[] = [];
  for (const match of css.matchAll(/@layer\s+([^{};]+)[{;]/g)) {
    for (const name of match[1].split(",")) {
      if (!layers.includes(name.trim())) layers.push(name.trim());
    }
  }
  return layers;
}

/**
 * The `@font-face`, `@keyframes` and `@property` blocks of a stylesheet,
 * each as text with whitespace collapsed, the layer around it left out and a
 * font face's descriptors sorted (vanilla-extract writes the family last).
 *
 * @param css - The stylesheet.
 * @returns The blocks, sorted.
 */
export function hoistedBlocks(css: string): string[] {
  const blocks: string[] = [];
  const pattern = /@(?:font-face|keyframes|property)\b[^{]*\{/g;
  for (const match of css.matchAll(pattern)) {
    let depth = 1;
    let end = match.index! + match[0].length;
    while (depth > 0 && end < css.length) {
      if (css[end] === "{") depth += 1;
      else if (css[end] === "}") depth -= 1;
      end += 1;
    }
    const text = css.slice(match.index!, end).replace(/\s+/g, " ");
    const body = /^(@font-face) \{(.*)\}$/.exec(text);
    blocks.push(
      body === null
        ? text.replace(/;? \}/g, " }")
        : `${body[1]} { ${body[2]
            .split(";")
            .map((line) => line.trim())
            .filter(Boolean)
            .sort()
            .join("; ")} }`,
    );
  }
  return blocks.sort();
}
