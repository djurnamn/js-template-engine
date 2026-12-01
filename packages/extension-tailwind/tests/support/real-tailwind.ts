/**
 * Compares what a component shows built two ways: from the stylesheet the
 * engine writes, and from the classes it renders once the installed
 * tailwindcss turns them into a stylesheet. Both stylesheets are read with
 * their cascade (specificity, then order), for every combination of the
 * component's props and of the states the rules depend on.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const tailwindDirectory = path.dirname(
  require.resolve("tailwindcss/package.json"),
);

interface Compiler {
  build(candidates: string[]): string;
}
let compiler: Promise<Compiler> | undefined;
const compiled = new Map<string, string>();

/**
 * The stylesheet the installed tailwindcss writes for a list of classes.
 * A compiler serves several calls and keeps the classes it has seen, so the
 * stylesheet may hold rules of earlier lists too; they match no class of
 * this one.
 */
export async function tailwindStylesheet(
  candidates: readonly string[],
): Promise<string> {
  const key = [...new Set(candidates)].sort().join(" ");
  const known = compiled.get(key);
  if (known !== undefined) {
    return known;
  }
  // A compiler's stylesheet grows with every class; start over now and then.
  if (compiler === undefined || compiled.size % 20 === 0) {
    const tailwindcss = require("tailwindcss") as {
      compile(
        css: string,
        options: {
          loadStylesheet(
            id: string,
            base: string,
          ): Promise<{ path: string; base: string; content: string }>;
        },
      ): Promise<Compiler>;
    };
    compiler = tailwindcss.compile(
      '@layer theme, utilities; @import "tailwindcss/theme.css" layer(theme); @import "tailwindcss/utilities.css" layer(utilities);',
      {
        loadStylesheet: async (id, base) => {
          const file = id.startsWith("tailwindcss/")
            ? path.join(tailwindDirectory, id.slice("tailwindcss/".length))
            : path.resolve(base, id);
          return {
            path: file,
            base: path.dirname(file),
            content: readFileSync(file, "utf8"),
          };
        },
      },
    );
  }
  const css = (await compiler).build([...new Set(candidates)]);
  compiled.set(key, css);
  return css;
}

// --- Reading a stylesheet ---------------------------------------------------

interface CssNode {
  /** The selector or at-rule prelude; `undefined` for a declaration. */
  prelude?: string;
  property?: string;
  value?: string;
  nodes?: CssNode[];
}

/** Parses CSS, nested rules included, into a tree. */
function parseCss(source: string): CssNode[] {
  const css = source.replace(/\/\*[^]*?\*\//g, "");
  let index = 0;
  const block = (): CssNode[] => {
    const nodes: CssNode[] = [];
    let text = "";
    let depth = 0;
    let quote: string | undefined;
    while (index < css.length) {
      const character = css[index];
      index += 1;
      if (quote !== undefined) {
        text += character;
        if (character === "\\") {
          text += css[index];
          index += 1;
        } else if (character === quote) {
          quote = undefined;
        }
        continue;
      }
      if (character === '"' || character === "'") {
        quote = character;
        text += character;
      } else if (character === "(" || character === "[") {
        depth += 1;
        text += character;
      } else if (character === ")" || character === "]") {
        depth -= 1;
        text += character;
      } else if (character === "{" && depth === 0) {
        nodes.push({ prelude: text.trim(), nodes: block() });
        text = "";
      } else if ((character === ";" || character === "}") && depth === 0) {
        const declaration = text.trim();
        if (declaration.startsWith("@")) {
          nodes.push({ prelude: declaration });
        } else if (declaration !== "") {
          const colon = declaration.indexOf(":");
          nodes.push({
            property: declaration.slice(0, colon).trim(),
            value: declaration.slice(colon + 1).trim(),
          });
        }
        text = "";
        if (character === "}") {
          return nodes;
        }
      } else {
        text += character;
      }
    }
    return nodes;
  };
  return block();
}

interface Rule {
  atRules: string[];
  selectors: string[];
  declarations: Array<{ property: string; value: string; important: boolean }>;
}

interface Sheet {
  rules: Rule[];
  /** The initial value of each registered custom property. */
  registered: Record<string, string | undefined>;
}

function splitTop(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const character of text) {
    if (character === "(" || character === "[") depth += 1;
    if (character === ")" || character === "]") depth -= 1;
    if (character === separator && depth === 0) {
      parts.push(current);
      current = "";
    } else {
      current += character;
    }
  }
  parts.push(current);
  return parts;
}

function flatten(
  nodes: readonly CssNode[],
  atRules: string[],
  parents: string[] | null,
  sheet: Sheet,
): void {
  const own = nodes.filter((node) => node.property !== undefined);
  if (parents !== null && own.length > 0) {
    sheet.rules.push({
      atRules,
      selectors: parents,
      declarations: own.map((node) => ({
        property: node.property as string,
        value: (node.value as string).replace(/\s*!important$/, ""),
        important: /!important$/.test(node.value as string),
      })),
    });
  }
  for (const node of nodes) {
    if (node.prelude === undefined || node.nodes === undefined) {
      continue;
    }
    if (node.prelude.startsWith("@")) {
      const [name] = node.prelude.split(/[\s(]/);
      if (name === "@property") {
        sheet.registered[node.prelude.slice("@property".length).trim()] =
          node.nodes.find((child) => child.property === "initial-value")?.value;
      } else if (name === "@keyframes") {
        // No element rule.
      } else if (name === "@layer") {
        flatten(node.nodes, atRules, parents, sheet);
      } else if (name === "@supports") {
        // Tailwind's fallback for browsers without @property.
        if (!/-webkit-hyphens|margin-trim/.test(node.prelude)) {
          flatten(node.nodes, atRules, parents, sheet);
        }
      } else {
        flatten(
          node.nodes,
          [...atRules, node.prelude.replace(/\s+/g, " ")],
          parents,
          sheet,
        );
      }
      continue;
    }
    const selectors: string[] = [];
    for (const parent of parents ?? [null]) {
      for (const selector of splitTop(node.prelude, ",")) {
        const trimmed = selector.trim();
        selectors.push(
          parent === null
            ? trimmed
            : trimmed.includes("&")
              ? trimmed.split("&").join(parent)
              : `${parent} ${trimmed}`,
        );
      }
    }
    flatten(node.nodes, atRules, selectors, sheet);
  }
}

function readSheet(css: string): Sheet {
  const sheet: Sheet = { rules: [], registered: {} };
  flatten(parseCss(css), [], null, sheet);
  return sheet;
}

/**
 * Whether a compound selector matches an element with the given classes in
 * a world of states (pseudo-classes, attributes), with its specificity.
 * Every state it asks about is added to `atoms`.
 */
function evaluate(
  selector: string,
  classes: readonly string[],
  world: ReadonlySet<string>,
  atoms: Set<string>,
): { match: boolean; specificity: number } {
  const text = selector.trim();
  let index = 0;
  let match = true;
  let specificity = 0;
  while (index < text.length) {
    const character = text[index];
    if (character === ".") {
      let end = index + 1;
      let name = "";
      while (end < text.length) {
        if (text[end] === "\\") {
          name += text[end + 1];
          end += 2;
        } else if (/[\w-]/.test(text[end]) || text.charCodeAt(end) > 127) {
          name += text[end];
          end += 1;
        } else {
          break;
        }
      }
      if (!classes.includes(name)) match = false;
      specificity += 100;
      index = end;
    } else if (character === "[") {
      const end = text.indexOf("]", index);
      const atom = text.slice(index, end + 1).replace(/"/g, "'");
      atoms.add(atom);
      if (!world.has(atom)) match = false;
      specificity += 100;
      index = end + 1;
    } else if (character === ":") {
      const element = text[index + 1] === ":";
      let end = index + (element ? 2 : 1);
      let name = "";
      while (end < text.length && /[\w-]/.test(text[end])) {
        name += text[end];
        end += 1;
      }
      let argument: string | undefined;
      if (text[end] === "(") {
        let depth = 0;
        let close = end;
        for (; close < text.length; close += 1) {
          if (text[close] === "(") depth += 1;
          if (text[close] === ")") {
            depth -= 1;
            if (depth === 0) break;
          }
        }
        argument = text.slice(end + 1, close);
        end = close + 1;
      }
      if (element) {
        atoms.add(`::${name}`);
        if (!world.has(`::${name}`)) match = false;
        specificity += 1;
      } else if (
        argument !== undefined &&
        (name === "where" || name === "is" || name === "not")
      ) {
        const members = splitTop(argument, ",").map((member) =>
          evaluate(member, classes, world, atoms),
        );
        const any = members.some((member) => member.match);
        if (name === "not" ? any : !any) match = false;
        if (name !== "where") {
          specificity += Math.max(
            ...members.map((member) => member.specificity),
          );
        }
      } else {
        const atom = `:${name}${argument === undefined ? "" : `(${argument})`}`;
        atoms.add(atom);
        if (!world.has(atom)) match = false;
        specificity += 100;
      }
      index = end;
    } else if (/[a-zA-Z]/.test(character)) {
      specificity += 1;
      while (index < text.length && /[\w-]/.test(text[index])) index += 1;
    } else {
      index += 1;
    }
  }
  return { match, specificity };
}

/** An at-rule in one spelling, or `null` for one that always applies here. */
function normalizeAtRule(atRule: string): string | null {
  const text = atRule.replace(/\s+/g, " ").trim();
  if (/^@media \(hover: ?hover\)$/.test(text)) {
    return null;
  }
  return text
    .replace(
      /\(min-width: ?([\d.]+)px\)/,
      (_match, pixels: string) => `(width >= ${Number(pixels) / 16}rem)`,
    )
    .replace(/\(min-width: ?([\d.]+rem)\)/, "(width >= $1)");
}

const SIDES = ["top", "right", "bottom", "left"];
const four = (value: string): string[] => {
  const parts = splitTop(value.trim(), " ").filter(Boolean);
  return [
    parts[0],
    parts[1] ?? parts[0],
    parts[2] ?? parts[0],
    parts[3] ?? parts[1] ?? parts[0],
  ];
};
const two = (value: string): string[] => {
  const parts = splitTop(value.trim(), " ").filter(Boolean);
  return [parts[0], parts[1] ?? parts[0]];
};
const FLOW: Record<string, string> = {
  "inline-start": "left",
  "inline-end": "right",
  "block-start": "top",
  "block-end": "bottom",
};

/** A declaration as the physical longhands it sets, in a horizontal, left-to-right box. */
function longhands(property: string, value: string): Array<[string, string]> {
  let match: RegExpExecArray | null;
  if (property.startsWith("--")) return [[property, value]];
  if (/^(margin|padding)$/.test(property)) {
    return four(value).map((part, index) => [
      `${property}-${SIDES[index]}`,
      part,
    ]);
  }
  if (property === "inset") {
    return four(value).map((part, index) => [SIDES[index], part]);
  }
  if ((match = /^(margin|padding|inset)-(inline|block)$/.exec(property))) {
    const sides = match[2] === "inline" ? ["left", "right"] : ["top", "bottom"];
    const family = match[1];
    return two(value).map((part, index) => [
      family === "inset" ? sides[index] : `${family}-${sides[index]}`,
      part,
    ]);
  }
  if (
    (match =
      /^(margin|padding|inset)-(inline-start|inline-end|block-start|block-end)$/.exec(
        property,
      ))
  ) {
    return [
      [
        match[1] === "inset" ? FLOW[match[2]] : `${match[1]}-${FLOW[match[2]]}`,
        value,
      ],
    ];
  }
  if ((match = /^border-(width|style|color)$/.exec(property))) {
    const part = match[1];
    return four(value).map((piece, index) => [
      `border-${SIDES[index]}-${part}`,
      piece,
    ]);
  }
  if ((match = /^border-(inline|block)-(width|style|color)$/.exec(property))) {
    const sides = match[1] === "inline" ? ["left", "right"] : ["top", "bottom"];
    const part = match[2];
    return two(value).map((piece, index) => [
      `border-${sides[index]}-${part}`,
      piece,
    ]);
  }
  if ((match = /^border(?:-(top|right|bottom|left))?$/.exec(property))) {
    let width = "medium";
    let style = "none";
    let color = "currentcolor";
    for (const token of splitTop(value.trim(), " ").filter(Boolean)) {
      if (/^(\d|\.\d|thin$|medium$|thick$|calc)/.test(token)) width = token;
      else if (
        /^(none|solid|dashed|dotted|double|hidden|groove|ridge|inset|outset)$/.test(
          token,
        )
      )
        style = token;
      else color = token;
    }
    return (match[1] ? [match[1]] : SIDES).flatMap((side) => [
      [`border-${side}-width`, width] as [string, string],
      [`border-${side}-style`, style] as [string, string],
      [`border-${side}-color`, color] as [string, string],
    ]);
  }
  if (property === "border-radius" && !value.includes("/")) {
    const corners = ["top-left", "top-right", "bottom-right", "bottom-left"];
    return four(value).map((part, index) => [
      `border-${corners[index]}-radius`,
      part,
    ]);
  }
  if (property === "gap") {
    const [row, column] = two(value);
    return [
      ["row-gap", row],
      ["column-gap", column],
    ];
  }
  if (property === "overflow") {
    const [x, y] = two(value);
    return [
      ["overflow-x", x],
      ["overflow-y", y],
    ];
  }
  return [[property, value]];
}

interface Winner {
  value: string;
  important: boolean;
  specificity: number;
}

/** The states a sheet asks about for an element, and its winning declarations in a world. */
function cascade(
  sheet: Sheet,
  classes: readonly string[],
): {
  atoms: Set<string>;
  at(world: ReadonlySet<string>): Map<string, Winner>;
} {
  const atoms = new Set<string>();
  for (const rule of sheet.rules) {
    for (const atRule of rule.atRules) {
      const normalized = normalizeAtRule(atRule);
      if (normalized !== null) atoms.add(normalized);
    }
    for (const selector of rule.selectors) {
      evaluate(selector, classes, new Set(), atoms);
    }
  }
  return {
    atoms,
    at(world) {
      const winners = new Map<string, Winner>();
      for (const rule of sheet.rules) {
        if (
          !rule.atRules.every((atRule) => {
            const normalized = normalizeAtRule(atRule);
            return normalized === null || world.has(normalized);
          })
        ) {
          continue;
        }
        let best: number | null = null;
        for (const selector of rule.selectors) {
          const result = evaluate(selector, classes, world, new Set());
          if (result.match && (best === null || result.specificity > best)) {
            best = result.specificity;
          }
        }
        if (best === null) {
          continue;
        }
        for (const declaration of rule.declarations) {
          for (const [property, value] of longhands(
            declaration.property,
            declaration.value,
          )) {
            const current = winners.get(property);
            const candidate = {
              value,
              important: declaration.important,
              specificity: best,
            };
            if (
              current === undefined ||
              (candidate.important !== current.important
                ? candidate.important
                : candidate.specificity >= current.specificity)
            ) {
              winners.set(property, candidate);
            }
          }
        }
      }
      return winners;
    },
  };
}

function normalizeValue(value: string): string {
  let text = value.trim().replace(/\s+/g, " ");
  text = text.replace(
    /calc\(([\d.]+)rem \* ([\d.]+)\)/g,
    (_match, unit: string, count: string) =>
      `${Number((Number(unit) * Number(count)).toFixed(4))}rem`,
  );
  text = text.replace(/\b0px\b/g, "0").replace(/(^| )0(rem|em)\b/g, "$10");
  if (/^#[0-9a-f]{3}$/i.test(text)) {
    text = `#${[...text.slice(1)].map((digit) => digit + digit).join("")}`;
  }
  return text.toLowerCase();
}

/** The winners as computed-like values: custom properties resolved, spelling normalized. */
function resolved(
  winners: Map<string, Winner>,
  sheet: Sheet,
  theme: Record<string, string>,
): Record<string, string> {
  const lookup = (name: string): string | undefined =>
    winners.get(name)?.value ?? sheet.registered[name] ?? theme[name];
  const resolve = (value: string, depth = 0): string => {
    if (depth > 10) return value;
    let out = "";
    let index = 0;
    while (index < value.length) {
      if (value.startsWith("var(", index)) {
        let nesting = 0;
        let close = index + 3;
        for (; close < value.length; close += 1) {
          if (value[close] === "(") nesting += 1;
          if (value[close] === ")") {
            nesting -= 1;
            if (nesting === 0) break;
          }
        }
        const inner = value.slice(index + 4, close);
        const [name, ...fallback] = splitTop(inner, ",");
        const found = lookup(name.trim());
        out +=
          found !== undefined && found !== ""
            ? resolve(found, depth + 1)
            : fallback.length > 0
              ? resolve(fallback.join(",").trim(), depth + 1)
              : `var(${inner})`;
        index = close + 1;
      } else {
        out += value[index];
        index += 1;
      }
    }
    return out;
  };
  const values: Record<string, string> = {};
  for (const [property, winner] of winners) {
    if (!property.startsWith("--tw-")) {
      values[property] = normalizeValue(resolve(winner.value));
    }
  }
  return values;
}

function themeOf(sheet: Sheet): Record<string, string> {
  const theme: Record<string, string> = {};
  for (const rule of sheet.rules) {
    if (rule.selectors.some((selector) => /:root|:host/.test(selector))) {
      for (const declaration of rule.declarations) {
        if (declaration.property.startsWith("--")) {
          theme[declaration.property] = declaration.value;
        }
      }
    }
  }
  return theme;
}

// --- Comparing two builds ---------------------------------------------------

/** The classes an html build puts on its element for the given props. */
export function classesFor(
  html: string,
  props: Record<string, unknown>,
  tag = "div",
): string[] {
  const classes =
    new RegExp(`<${tag}[^>]*? class="([^"]*)"`).exec(html)?.[1].split(" ") ??
    [];
  for (const [, condition, conditional] of html.matchAll(
    /<!-- if (.*?): class="([^"]*)"(?: style="[^"]*")? -->/g,
  )) {
    const holds = new Function(...Object.keys(props), `return (${condition});`)(
      ...Object.values(props),
    ) as unknown;
    if (holds) {
      classes.push(...conditional.split(" "));
    }
  }
  return classes.filter(Boolean);
}

function combinations(
  space: Record<string, readonly unknown[]>,
): Array<Record<string, unknown>> {
  return Object.entries(space).reduce<Array<Record<string, unknown>>>(
    (all, [name, values]) =>
      all.flatMap((props) =>
        values.map((value) => ({ ...props, [name]: value })),
      ),
    [{}],
  );
}

function subsets(items: readonly string[]): Array<Set<string>> {
  return items.reduce<Array<Set<string>>>(
    (all, item) => [...all, ...all.map((subset) => new Set([...subset, item]))],
    [new Set()],
  );
}

/**
 * Compares the html output of a CSS build with that of a utility build of
 * the same component, the utilities compiled by the installed tailwindcss.
 *
 * @param cssHtml - The CSS build: a `<style>` and the element.
 * @param utilityHtml - The utility build: the element, and a `<style>` for
 *   whatever stayed CSS.
 * @param space - Each prop with the values to try.
 * @returns The differences found, each as text; empty when the two builds
 *   show the same declarations everywhere.
 */
export async function compareBuilds(
  cssHtml: string,
  utilityHtml: string,
  space: Record<string, readonly unknown[]>,
): Promise<string[]> {
  const styleOf = (html: string): string =>
    /<style>([^]*?)<\/style>/.exec(html)?.[1] ?? "";
  const cssSheet = readSheet(styleOf(cssHtml));
  const differences: string[] = [];
  for (const props of combinations(space)) {
    const cssClasses = classesFor(cssHtml, props);
    const utilityClasses = classesFor(utilityHtml, props);
    const tailwindSheet = readSheet(
      `${await tailwindStylesheet(utilityClasses)}\n${styleOf(utilityHtml)}`,
    );
    const theme = themeOf(tailwindSheet);
    const authored = cascade(cssSheet, cssClasses);
    const utilities = cascade(tailwindSheet, utilityClasses);
    const atoms = [...new Set([...authored.atoms, ...utilities.atoms])].filter(
      (atom) => !/^:root|^:host/.test(atom),
    );
    for (const world of subsets(atoms.slice(0, 8))) {
      const expected = resolved(authored.at(world), cssSheet, theme);
      const actual = resolved(utilities.at(world), tailwindSheet, theme);
      for (const property of new Set([
        ...Object.keys(expected),
        ...Object.keys(actual),
      ])) {
        if (
          expected[property] !== actual[property] &&
          // Tailwind's border width utilities set a solid style themselves.
          !(
            /^border-\w+-style$/.test(property) &&
            expected[property] === undefined &&
            actual[property] === "solid"
          )
        ) {
          differences.push(
            `${JSON.stringify(props)} [${[...world].join(" ")}] ${property}: css ${expected[property]}, utilities ${actual[property]} (${utilityClasses.join(" ")})`,
          );
        }
      }
    }
  }
  return differences;
}

/**
 * Compiles a stylesheet with the installed tailwindcss as a project's build
 * does, resolving its `@apply` statements and its `@reference`.
 *
 * @param css - The stylesheet.
 * @param stylesheets - The stylesheets it names by a relative specifier,
 *   such as the theme its `@reference` points at.
 * @returns The compiled CSS.
 */
export async function compileWithTailwind(
  css: string,
  stylesheets: Record<string, string> = {},
): Promise<string> {
  const tailwindcss = require("tailwindcss") as {
    compile(
      css: string,
      options: {
        base: string;
        loadStylesheet(
          id: string,
          base: string,
        ): Promise<{ path: string; base: string; content: string }>;
      },
    ): Promise<Compiler>;
  };
  const built = await tailwindcss.compile(css, {
    base: tailwindDirectory,
    loadStylesheet: async (id, base) => {
      if (stylesheets[id] !== undefined) {
        return { path: path.join(base, id), base, content: stylesheets[id] };
      }
      const file =
        id === "tailwindcss"
          ? path.join(tailwindDirectory, "index.css")
          : id.startsWith("tailwindcss/")
            ? path.join(tailwindDirectory, id.slice("tailwindcss/".length))
            : path.resolve(base, id);
      return {
        path: file,
        base: path.dirname(file),
        content: readFileSync(file, "utf8"),
      };
    },
  });
  return built.build([]);
}

/**
 * Compares two stylesheets for elements carrying the given classes: what
 * each declares for every class list, in every combination of the states
 * its rules depend on, with custom properties resolved and spelling
 * normalized.
 *
 * @param expectedCss - One stylesheet.
 * @param actualCss - The other.
 * @param classLists - The class lists an element is tried with.
 * @param themeCss - A stylesheet whose `:root` variables both read.
 * @returns The differences found, each as text; empty when the two
 *   stylesheets show the same declarations everywhere.
 */
export function compareStylesheets(
  expectedCss: string,
  actualCss: string,
  classLists: ReadonlyArray<readonly string[]>,
  themeCss = "",
): string[] {
  // Tailwind spells one selector two ways: `:has(*:is(X))` in a stylesheet
  // it compiles, `:has(:is(X))` in a utility read from its design system.
  const spelled = (css: string): string => css.replace(/\*:is\(/g, ":is(");
  const expectedSheet = readSheet(spelled(expectedCss));
  const actualSheet = readSheet(spelled(actualCss));
  const theme = themeOf(readSheet(themeCss));
  const differences: string[] = [];
  for (const classes of classLists) {
    const expected = cascade(expectedSheet, classes);
    const actual = cascade(actualSheet, classes);
    const atoms = [...new Set([...expected.atoms, ...actual.atoms])].filter(
      (atom) => !/^:root|^:host/.test(atom),
    );
    for (const world of subsets(atoms.slice(0, 8))) {
      const one = resolved(expected.at(world), expectedSheet, theme);
      const other = resolved(actual.at(world), actualSheet, theme);
      for (const property of new Set([
        ...Object.keys(one),
        ...Object.keys(other),
      ])) {
        if (one[property] !== other[property]) {
          differences.push(
            `.${classes.join(".")} [${[...world].join(" ")}] ${property}: expected ${one[property]}, actual ${other[property]}`,
          );
        }
      }
    }
  }
  return differences;
}

/**
 * What a stylesheet declares for an element carrying the given classes in
 * one world of states, with its cascade read (importance, specificity, then
 * order) and custom properties resolved.
 *
 * @param css - The stylesheet, nested rules included.
 * @param classes - The element's classes.
 * @param world - The states that hold: at-rules as the stylesheet spells
 *   them (`@media (width >= 48rem)`), pseudo-classes (`:hover`).
 * @param themeCss - A stylesheet whose `:root` variables it reads.
 * @returns The winning value of each physical longhand.
 */
export function winningValues(
  css: string,
  classes: readonly string[],
  world: readonly string[] = [],
  themeCss = "",
): Record<string, string> {
  const sheet = readSheet(css.replace(/\*:is\(/g, ":is("));
  return resolved(
    cascade(sheet, classes).at(new Set(world)),
    sheet,
    themeOf(readSheet(themeCss)),
  );
}

/** The states a stylesheet's rules for an element depend on. */
export function statesOf(css: string, classes: readonly string[]): string[] {
  return [...cascade(readSheet(css), classes).atoms];
}
