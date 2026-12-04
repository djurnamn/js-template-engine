/**
 * Reads the tables of `src/conversion/tailwind-utilities.ts` from the
 * installed tailwindcss: every static utility that compiles to plain
 * declarations, and every functional root that writes one property
 * whatever the type of its value, with the values Tailwind's default theme
 * names for it. The test that holds the committed tables to the installed
 * package compares them with what this reads, and prints the file when the
 * two differ.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

import type {
  TailwindFunctionalRoot,
  TailwindThemeNamespace,
} from "../../src/conversion/tailwind-utilities";

const require = createRequire(import.meta.url);
const tailwindDirectory = path.dirname(
  require.resolve("tailwindcss/package.json"),
);

interface AstNode {
  kind: string;
  selector?: string;
  name?: string;
  property?: string;
  value?: string;
  important?: boolean;
  nodes?: AstNode[];
}

interface DesignSystem {
  utilities: { keys(kind: "static" | "functional"): Iterable<string> };
  candidatesToAst(classes: string[]): AstNode[][];
  canonicalizeCandidates(classes: string[]): string[];
  getClassList(): Array<[string, unknown]>;
}

/** The tables as read from the installed tailwindcss. */
export interface UtilityTable {
  /** The installed version. */
  version: string;
  statics: Record<string, Record<string, string>>;
  roots: Record<string, TailwindFunctionalRoot>;
  namespaces: Record<string, TailwindThemeNamespace>;
}

/** Values of each type an arbitrary value can have, a typeless `var()` among them. */
const PROBES = [
  "7.5px",
  "7",
  "7%",
  "#123456",
  "var(--probe)",
  "probe",
  "7ms",
  "7deg",
];

function loadStylesheet(id: string, base: string) {
  const file = id.startsWith("tailwindcss/")
    ? path.join(tailwindDirectory, id.slice("tailwindcss/".length))
    : path.resolve(base, id);
  return Promise.resolve({
    path: file,
    base: path.dirname(file),
    content: readFileSync(file, "utf8"),
  });
}

/** The default theme's variables, by name. */
function themeVariables(): Map<string, string> {
  const css = readFileSync(path.join(tailwindDirectory, "theme.css"), "utf8");
  const variables = new Map<string, string>();
  for (const [, name, value] of css.matchAll(/(--[\w-]+):\s*([^;{}]+);/g)) {
    variables.set(name, value.replace(/\s+/g, " ").trim());
  }
  return variables;
}

/** A length times a number, as one length: `calc(0.25rem * 6)` is `1.5rem`. */
function foldProducts(value: string): string {
  return value.replace(
    /calc\((-?\d*\.?\d+)([a-z%]+) \* (-?\d*\.?\d+)\)/g,
    (_, amount: string, unit: string, factor: string) =>
      `${parseFloat((Number(amount) * Number(factor)).toFixed(4))}${unit}`,
  );
}

/**
 * Reads the tables from the installed tailwindcss.
 *
 * @returns The static utilities and the functional roots.
 */
export async function readUtilityTable(): Promise<UtilityTable> {
  const tailwindcss = require("tailwindcss") as {
    __unstable__loadDesignSystem(
      css: string,
      options: { base: string; loadStylesheet: typeof loadStylesheet },
    ): Promise<DesignSystem>;
  };
  const designSystem = await tailwindcss.__unstable__loadDesignSystem(
    '@import "tailwindcss/theme.css" layer(theme); @import "tailwindcss/utilities.css" layer(utilities);',
    { base: tailwindDirectory, loadStylesheet },
  );
  const theme = themeVariables();
  const inline = (value: string): string | undefined => {
    let text = value;
    for (let depth = 0; depth < 6 && text.includes("var("); depth += 1) {
      text = text.replace(
        /var\((--[\w-]+)\)/g,
        (reference, name: string) => theme.get(name) ?? reference,
      );
    }
    return text.includes("var(") ? undefined : foldProducts(text);
  };

  /**
   * A class's declarations when it compiles to one rule of plain
   * declarations on its own class: no nested rule, no at-rule but
   * `@property`, nothing important. A `--tw-*` declaration repeating the
   * value of the declaration beside it is left out; a class composing its
   * value from other `--tw-*` properties is not plain.
   */
  const plain = (
    candidate: string,
    keepReferences = false,
  ): Array<[string, string]> | undefined => {
    const nodes = designSystem.candidatesToAst([candidate])[0] ?? [];
    const rules = nodes.filter((node) => node.kind === "rule");
    if (
      rules.length !== 1 ||
      nodes.some(
        (node) =>
          node.kind !== "rule" &&
          !(node.kind === "at-rule" && node.name === "@property"),
      ) ||
      /[\s:>+~[]/.test((rules[0].selector ?? "").replace(/\\./g, ""))
    ) {
      return undefined;
    }
    const declarations = rules[0].nodes ?? [];
    if (
      declarations.some(
        (node) =>
          node.kind !== "declaration" ||
          node.important === true ||
          node.property === undefined ||
          node.value === undefined,
      )
    ) {
      return undefined;
    }
    const kept = declarations.filter(
      (node) =>
        !(
          node.property?.startsWith("--tw-") &&
          declarations.some(
            (other) =>
              other !== node &&
              !other.property?.startsWith("--") &&
              other.value === node.value,
          )
        ),
    );
    const result: Array<[string, string]> = [];
    for (const node of kept) {
      const property = node.property as string;
      const value = keepReferences
        ? (node.value as string)
        : inline(node.value as string);
      if (
        property.startsWith("--") ||
        value === undefined ||
        value.includes("--tw-") ||
        result.some(([known]) => known === property)
      ) {
        return undefined;
      }
      result.push([property, value]);
    }
    return result.length === 0 ? undefined : result;
  };
  const canonical = (candidate: string): string =>
    designSystem.canonicalizeCandidates([candidate])[0] ?? candidate;

  // Static utilities: of several with the same declarations, the one
  // Tailwind itself writes the others as.
  const staticNames = [...designSystem.utilities.keys("static")];
  const bySignature = new Map<string, string[]>();
  for (const name of staticNames) {
    const declarations = plain(name);
    if (declarations === undefined) {
      continue;
    }
    const signature = JSON.stringify(declarations);
    bySignature.set(signature, [...(bySignature.get(signature) ?? []), name]);
  }
  const statics: Record<string, Record<string, string>> = {};
  for (const [signature, names] of bySignature) {
    const chosen =
      names.find((name) => canonical(name) === name) ??
      names.find((name) => names.includes(canonical(name))) ??
      names[0];
    const name = names.includes(canonical(chosen)) ? canonical(chosen) : chosen;
    statics[name] = Object.fromEntries(
      JSON.parse(signature) as Array<[string, string]>,
    );
  }

  // Functional roots that write one property, whatever their value's type.
  const functionalNames = [...designSystem.utilities.keys("functional")];
  const candidates = new Map<string, string[]>();
  for (const root of functionalNames) {
    if (root.startsWith("-") || root.includes("[") || root === "") {
      continue;
    }
    const properties = new Set<string>();
    let verbatim = true;
    for (const probe of PROBES) {
      const declarations = plain(`${root}-[${probe}]`, true);
      if (
        declarations === undefined ||
        declarations.length !== 1 ||
        declarations[0][1] !== probe
      ) {
        verbatim = false;
        break;
      }
      properties.add(declarations[0][0]);
    }
    if (verbatim && properties.size === 1) {
      const [property] = properties;
      candidates.set(property, [...(candidates.get(property) ?? []), root]);
    }
  }
  const classList = designSystem.getClassList().map(([name]) => name);
  const rootNames = new Set([...staticNames, ...functionalNames]);
  const roots: Record<string, TailwindFunctionalRoot> = {};
  for (const [property, names] of candidates) {
    const written = /^(.*)-\[7\.5px\]$/.exec(
      canonical(`[${property}:7.5px]`),
    )?.[1];
    const root =
      written !== undefined && names.includes(written)
        ? written
        : [...names].sort(
            (first, second) =>
              first.length - second.length || (first < second ? -1 : 1),
          )[0];
    const raw = (candidate: string): string | undefined => {
      const declarations = plain(candidate, true);
      return declarations?.length === 1 && declarations[0][0] === property
        ? declarations[0][1]
        : undefined;
    };
    const spacing = raw(`${root}-7`) === "calc(var(--spacing) * 7)";
    const signed =
      spacing &&
      functionalNames.includes(`-${root}`) &&
      raw(`-${root}-7`) === "calc(var(--spacing) * -7)";
    const values: Record<string, string> = {};
    for (const name of classList) {
      if (!name.startsWith(`${root}-`) || staticNames.includes(name)) {
        continue;
      }
      const suffix = name.slice(root.length + 1);
      // A longer root claims the class (`inset-x-1` is no value of `inset`).
      if (
        [...rootNames].some(
          (other) =>
            other.length > root.length &&
            (name === other || name.startsWith(`${other}-`)),
        ) ||
        (spacing && /^\d+(\.\d+)?$/.test(suffix)) ||
        (raw(name) ?? "var(--color-").includes("var(--color-")
      ) {
        continue;
      }
      const declarations = plain(name);
      if (declarations?.length === 1 && declarations[0][0] === property) {
        values[suffix] = declarations[0][1];
      }
    }
    roots[root] = {
      property,
      ...(spacing ? { spacing: signed ? "signed" : "positive" } : {}),
      ...(Object.keys(values).length > 0 ? { values } : {}),
    };
  }

  // Theme namespaces: for each variable of the default theme, the roots
  // whose utility of it declares exactly `var()` of the variable, as
  // Tailwind compiles it without inlining the theme (`bg-zinc-900` is
  // `background-color: var(--color-zinc-900)`). A variable is read as a
  // namespace and a suffix at each of its dashes; a nested key
  // (`--text-sm--line-height`) is no value.
  const found = new Map<string, Map<string, Set<string>>>();
  const properties = new Map<string, string>();
  for (const variable of theme.keys()) {
    const words = variable.slice(2).split("-");
    for (let index = 1; index < words.length; index += 1) {
      const namespace = `--${words.slice(0, index).join("-")}`;
      const suffix = words.slice(index).join("-");
      if (suffix === "" || suffix.includes("--")) {
        continue;
      }
      for (const root of functionalNames) {
        if (root.startsWith("-") || root.includes("[") || root === "") {
          continue;
        }
        const declarations = plain(`${root}-${suffix}`, true);
        if (
          declarations?.length !== 1 ||
          declarations[0][1] !== `var(${variable})`
        ) {
          continue;
        }
        const rootsOfNamespace =
          found.get(namespace) ?? new Map<string, Set<string>>();
        found.set(namespace, rootsOfNamespace);
        rootsOfNamespace.set(
          root,
          (rootsOfNamespace.get(root) ?? new Set()).add(suffix),
        );
        properties.set(`${namespace} ${root}`, declarations[0][0]);
      }
    }
  }
  const namespaces: Record<string, TailwindThemeNamespace> = {};
  for (const [namespace, rootsOfNamespace] of found) {
    const values = [
      ...new Set([...rootsOfNamespace.values()].flatMap((set) => [...set])),
    ];
    // Every root of a namespace takes each of its values; a table that
    // listed values per root would be needed otherwise.
    for (const [root, suffixes] of rootsOfNamespace) {
      if (suffixes.size !== values.length) {
        throw new Error(
          `The theme namespace ${namespace} has values its root ${root} does not take`,
        );
      }
    }
    namespaces[namespace] = {
      roots: sorted(
        Object.fromEntries(
          [...rootsOfNamespace.keys()].map((root) => [
            root,
            properties.get(`${namespace} ${root}`) as string,
          ]),
        ),
      ),
      values: [...values].sort(),
    };
  }

  const { version } = JSON.parse(
    readFileSync(path.join(tailwindDirectory, "package.json"), "utf8"),
  ) as { version: string };
  return {
    version,
    statics: sorted(statics),
    roots: sorted(roots),
    namespaces: sorted(namespaces),
  };
}

function sorted<Value>(record: Record<string, Value>): Record<string, Value> {
  return Object.fromEntries(
    Object.entries(record).sort(([first], [second]) =>
      first < second ? -1 : first > second ? 1 : 0,
    ),
  );
}

/**
 * The source of `src/conversion/tailwind-utilities.ts` for a table, before
 * formatting.
 *
 * @param table - The tables as read.
 * @returns The file's text.
 */
export function printUtilityTable(table: UtilityTable): string {
  return `/**
 * What the installed tailwindcss, version ${table.version}, compiles its own
 * utilities to, for the utilities style conversion writes: every static
 * utility that is plain declarations on its own class, and every functional
 * root that writes one property whatever the type of its value. Values are
 * those of Tailwind's default theme, written out. A third table lists the
 * default theme's variables by namespace, with the roots whose utility of
 * such a variable declares exactly a reference to it. Generated from the
 * package; a test holds the tables to what the installed package compiles.
 */

/** A functional root that writes one property. */
export interface TailwindFunctionalRoot {
  /** The property the root writes. */
  property: string;
  /**
   * Whether a number is a multiple of the spacing unit (\`ms-4\`), and
   * whether the root has a negative form (\`-ms-4\`).
   */
  spacing?: 'positive' | 'signed';
  /** The values the default theme names, by their suffix. */
  values?: Readonly<Record<string, string>>;
}

/** A namespace of theme variables, such as \`--color\`. */
export interface TailwindThemeNamespace {
  /**
   * The roots whose utility of a variable of the namespace declares
   * exactly \`var()\` of it, each with the property it declares:
   * \`bg\` writes \`background-color: var(--color-zinc-900)\` as \`bg-zinc-900\`.
   */
  roots: Readonly<Record<string, string>>;
  /** The default theme's variables of the namespace, by their suffix. */
  values: readonly string[];
}

/** Each static utility with the declarations it compiles to. */
export const TAILWIND_STATIC_UTILITIES: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = ${JSON.stringify(table.statics, null, 2)};

/** Each functional root, by its name. */
export const TAILWIND_FUNCTIONAL_ROOTS: Readonly<
  Record<string, TailwindFunctionalRoot>
> = ${JSON.stringify(table.roots, null, 2)};

/** Each theme namespace of the default theme, by its name. */
export const TAILWIND_THEME_NAMESPACES: Readonly<
  Record<string, TailwindThemeNamespace>
> = ${JSON.stringify(table.namespaces, null, 2)};
`;
}
