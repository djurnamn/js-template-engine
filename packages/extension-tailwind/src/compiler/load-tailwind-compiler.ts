import { existsSync } from "node:fs";
import { resolve } from "node:path";

import { mergeStyleObjects } from "@js-template-engine/core";
import type { NestedStyleObject } from "@js-template-engine/types";

import { appendInOrder } from "../conversion/convert";
import { darkSelectorKey, isDarkSelector } from "../conversion/variants";
import {
  compiledThemeUtility,
  normalizeVariableReferences,
  type CompiledTheme,
  type ThemeVariable,
} from "../conversion/theme-tokens";
import {
  COMPILED_MERGE,
  readCandidateStyles,
  type CandidateStyles,
} from "./candidate-styles";
import { astToCss, topLevelStatements } from "./css-text";
import {
  isLayerBlock,
  readPreflightReset,
  RESET_LAYER,
  type ResetElement,
} from "./preflight-reset";
import {
  assertDesignSystem,
  createThemeLoading,
  loadInstalledTailwind,
  RESET_PREFLIGHT_IMPORT,
  withoutUtilitiesDirective,
  type TailwindAstNode,
} from "./tailwind-module";

/** Options for {@link loadTailwindCompiler}. */
export interface TailwindCompilerOptions {
  /**
   * The path of the theme stylesheet the utilities compile against, relative
   * to `base`: `@theme` blocks, `@custom-variant`, `@utility` and plain rules
   * such as `:root` variable blocks. It is compiled after Tailwind's default
   * theme, so it extends or overrides it, and its own imports resolve from
   * its directory. Without a theme, utilities compile against the default
   * theme alone.
   */
  theme?: string;
  /**
   * The theme stylesheet as CSS text, in place of `theme`. Its imports
   * resolve from `base`.
   */
  themeCss?: string;
  /**
   * The directory `theme` and the `tailwindcss` package resolve from;
   * defaults to the working directory.
   */
  base?: string;
  /**
   * The selector `dark:` utilities are written under, as the `darkSelector`
   * option of `tailwind()` takes it: a selector without `&` names a state of
   * the page's root element, one with `&` is used as written. It replaces a
   * `dark` variant the theme declares. Without it, `dark:` follows the
   * theme's `@custom-variant dark`, or `prefers-color-scheme`.
   */
  darkSelector?: string;
  /**
   * When `true`, the compiler reads the preflight stylesheet of the
   * installed `tailwindcss` and every element of a converted component
   * carries the part of it that applies to that element, so the components
   * render as they do under a Tailwind build without the page loading a
   * reset: the declarations preflight gives every element (`box-sizing`,
   * the margin, padding and border resets, on the element and its
   * `::before` and `::after`) and the ones it gives the element's tag
   * (`button`, `a`, `h1`, `ul`, `img`, ...). The rules are written under
   * the element's own selector in the cascade layer `base.reset`, a
   * sublayer of the layer Tailwind puts preflight in. The element's
   * utilities, a theme's base rules and every rule outside a layer win
   * over it, as they win over preflight. A rule of a page in a layer of its
   * own wins over it when `base` is declared before that layer, which
   * loading the compiled theme stylesheet first does; a page that declares
   * its layer first puts the reset above it. What no element
   * of a component can carry, the `html` rule with the font stack and the
   * line height and the reset of `html` and `body` themselves, is added to
   * {@link TailwindCompiler.themeCss} in the same layer. Defaults to
   * `false`.
   */
  preflightReset?: boolean;
}

/** The layer the compiler imports preflight into, to tell its rules apart. */
const PREFLIGHT_LAYER = "preflight-reset";

/** What a list of utilities compiles to for one element. */
export interface CompiledUtilities {
  /**
   * The element's style object: the utilities' rules in the order
   * Tailwind's stylesheet gives them, `&` standing for the element.
   */
  style: NestedStyleObject;
  /** The classes that are no utility of the installed Tailwind or the theme. */
  unrecognized: string[];
  /**
   * The `@property` rules the utilities bring and the `@keyframes` of the
   * animations their declarations name, each as CSS text, for the
   * component's stylesheet.
   */
  rules: string[];
}

/**
 * A loaded Tailwind compiler: the installed `tailwindcss` with a theme,
 * converting utilities synchronously.
 */
export interface TailwindCompiler {
  /** The version of the installed `tailwindcss`, such as `4.3.5`. */
  readonly tailwindVersion: string;
  /** The `darkSelector` the compiler was loaded with. */
  readonly darkSelector?: string;
  /**
   * The theme stylesheet the compiler was loaded with, absent for none: its
   * `path` as `theme` gave it, or no path for a theme given as `themeCss`.
   */
  readonly theme?: { readonly path?: string };
  /**
   * Compiles one element's utilities into its style object.
   *
   * @param classes - The utility classes, variants included.
   * @returns The style object, the classes that are no utility, and the
   *   rules the component's stylesheet needs beside the style.
   */
  convertUtilities(classes: readonly string[]): CompiledUtilities;
  /**
   * The named utility of a theme variable for one declaration, as a
   * Tailwind build that loads the theme stylesheet generates it, when that
   * utility declares exactly the declaration: `bg-primary` for
   * `background-color: var(--color-primary)` where the theme declares
   * `--color-primary`, and for `background-color: var(--primary)` where it
   * declares `--color-primary: var(--primary)` with `@theme inline`. A
   * variable of Tailwind's default theme resolves while the theme leaves
   * it in place (`bg-zinc-900` for `var(--color-zinc-900)`). `tailwind({
   * convertStyles })` writes a declaration as this utility.
   *
   * @param property - The property, kebab-case.
   * @param value - The value.
   * @param options - `kitTheme: true` resolves the variables the kit's
   *   theme declares too, for a build that loads the theme stylesheet
   *   wherever the utilities are used; `false` by default, which resolves
   *   the default theme's alone, still checked against the kit's theme.
   * @returns The utility, without variants, or `undefined` for none.
   */
  themeUtility?(
    property: string,
    value: string,
    options?: { kitTheme?: boolean },
  ): string | undefined;
  /**
   * Whether a class is a utility of the installed Tailwind or the theme.
   *
   * @param candidate - The class, variants included.
   */
  recognizes(candidate: string): boolean;
  /**
   * The classes in the order Tailwind's stylesheet writes their rules,
   * without those that are no utility: the later of two utilities of one
   * property is the one that applies.
   *
   * @param classes - The classes, variants included.
   */
  classOrder(classes: readonly string[]): string[];
  /**
   * The compiled theme stylesheet a page loads beside the converted
   * components: the theme's own rules (variable blocks such as `:root` and
   * `.dark`, base rules), compiled to plain CSS, the theme variables the
   * utilities converted so far refer to, and the `@keyframes` of an
   * animation a theme variable names. It never holds utilities or the
   * `@property` rules, and it holds Tailwind's preflight only where the
   * theme imports it by name (`@import "tailwindcss/preflight.css"
   * layer(base);`), once, in the layer the import names. Call it once every
   * component is converted. Empty when the theme and the utilities need
   * nothing. A compiler loaded with `preflightReset` adds, in the
   * `base.reset` layer, the preflight rules no element of a component
   * carries: the `html` rule and the reset of `html` and `body`. It then
   * starts with the layer order (`@layer theme, base.reset, base,
   * components, utilities;`), so a page that loads it ahead of its own
   * layered stylesheets has the reset below their layers. Where the theme
   * imports preflight as well, the imported preflight holds the rules of
   * the page and no copy of them is added.
   */
  themeCss(): string;
  /**
   * Present on a compiler loaded with `preflightReset`: the reset of one
   * element as a style object, the preflight rules that apply to the
   * element, in the `base.reset` cascade layer.
   *
   * @param element - The element's tag, left out for one decided when the
   *   component runs, whose rules then name their tags (`&:is(a)`); the
   *   attributes it can carry, when all are known, which leaves out the
   *   rules that need another; and the tags an element without a tag
   *   cannot have.
   */
  resetStyles?(element: ResetElement): NestedStyleObject;
}

/**
 * Loads the installed `tailwindcss` (version 4) with a theme stylesheet and
 * returns a compiler for `tailwind({ output: 'styles', compiler })`.
 * Loading is asynchronous; everything on the compiler is synchronous, so one
 * compiler serves every `process()` call of a build.
 *
 * Tailwind's default theme is compiled inline: a utility of the default
 * theme carries its value (`padding: calc(0.25rem * 4)`), so only the theme
 * stylesheet's own variables need to reach the page; see
 * {@link TailwindCompiler.themeCss}.
 *
 * @param options - The theme stylesheet, where it resolves from, and the
 *   dark selector.
 * @returns The compiler.
 * A theme stylesheet can import other stylesheets, by path or from an
 * installed package, and name `@plugin` and `@config` modules. Where it
 * imports `tailwindcss` itself or `tailwindcss/utilities.css`, or holds
 * `@tailwind utilities`, that part is left out: the compiler brings the
 * default theme and the utilities. An import that names
 * `tailwindcss/preflight.css` compiles Tailwind's preflight into the theme.
 *
 * @throws When `tailwindcss` 4.1.18 or later, below 5, is not installed,
 *   the theme file does not exist, or the theme does not compile.
 * @example
 * const compiler = await loadTailwindCompiler({ theme: 'src/styles/tokens.css' });
 * process(template, { extensions: [tailwind({ output: 'styles', compiler })] });
 */
export async function loadTailwindCompiler(
  options: TailwindCompilerOptions = {},
): Promise<TailwindCompiler> {
  const base = resolve(options.base ?? process.cwd());
  if (options.theme !== undefined && options.themeCss !== undefined) {
    throw new Error(
      "loadTailwindCompiler takes theme (a path) or themeCss (CSS text), not both",
    );
  }
  if (
    options.darkSelector !== undefined &&
    !isDarkSelector(options.darkSelector)
  ) {
    throw new Error(
      `loadTailwindCompiler({ darkSelector }) takes a selector, such as '[data-mode="dark"]' or ':root[data-mode="dark"] &', with & in every member of a list or in none; received ${JSON.stringify(options.darkSelector)}`,
    );
  }
  const darkSelector = options.darkSelector?.trim();
  let theme = withoutUtilitiesDirective(options.themeCss ?? "");
  if (options.theme !== undefined) {
    const themePath = resolve(base, options.theme);
    if (!existsSync(themePath)) {
      throw new Error(
        `The Tailwind theme stylesheet ${options.theme} does not exist (looked for ${themePath})`,
      );
    }
    theme = `@import ${JSON.stringify(themePath.replace(/\\/g, "/"))};`;
  }

  const installed = loadInstalledTailwind(base);
  const entry = [
    "@layer theme, base, components, utilities;",
    '@import "tailwindcss/theme.css" layer(theme) theme(inline);',
    options.preflightReset === true
      ? `@import "${RESET_PREFLIGHT_IMPORT}" layer(${PREFLIGHT_LAYER});`
      : "",
    theme,
    darkSelector === undefined
      ? ""
      : `@custom-variant dark (${darkSelectorKey(darkSelector)});`,
    "@layer utilities { @tailwind utilities; }",
  ]
    .filter((line) => line !== "")
    .join("\n");
  // Each compile reads the stylesheets itself, with loading of its own.
  const stylesheetLoading = createThemeLoading(installed);
  const compileOptions = ({
    loadStylesheet,
    loadModule,
  } = stylesheetLoading) => ({
    base,
    polyfills: 0,
    loadStylesheet,
    loadModule,
  });
  const [designSystem, stylesheet] = await Promise.all([
    installed.module.__unstable__loadDesignSystem(
      entry,
      compileOptions(createThemeLoading(installed)),
    ),
    installed.module.compile(entry, compileOptions()),
  ]);
  assertDesignSystem(designSystem, installed.version);
  const preflight =
    options.preflightReset === true
      ? readPreflightReset(stylesheet.build([]), PREFLIGHT_LAYER)
      : undefined;
  if (options.preflightReset === true && preflight === undefined) {
    throw new Error(
      `loadTailwindCompiler({ preflightReset }) found no preflight stylesheet in tailwindcss ${installed.version}`,
    );
  }

  const keyframes = new Map<string, string>();
  for (const rule of designSystem.theme.getKeyframes()) {
    if (rule.params !== undefined) {
      keyframes.set(rule.params.trim(), astToCss(rule));
    }
  }
  const compiled = new Map<string, CandidateStyles | undefined>();
  const converted = new Set<string>();

  const compileCandidate = (candidate: string): CandidateStyles | undefined => {
    if (!compiled.has(candidate)) {
      const styles = readCandidateStyles(
        candidate,
        designSystem.candidatesToAst([candidate])[0] ?? [],
      );
      compiled.set(
        candidate,
        styles.fragments.length === 0 || styles.unrelated.length > 0
          ? undefined
          : styles,
      );
    }
    return compiled.get(candidate);
  };

  // The theme's variables, for the named utilities of their declarations.
  const variables = new Map<string, ThemeVariable>();
  const inlineVariables = new Map<string, string[]>();
  for (const [
    name,
    { value, options: flags },
  ] of designSystem.theme.entries?.() ?? []) {
    const variable = {
      value,
      inline: (flags & THEME_INLINE) !== 0,
      fromDefaultTheme: (flags & THEME_DEFAULT) !== 0,
    };
    variables.set(name, variable);
    if (variable.inline && !variable.fromDefaultTheme) {
      const key = normalizeVariableReferences(value);
      inlineVariables.set(key, [...(inlineVariables.get(key) ?? []), name]);
    }
  }
  const compiledTheme: CompiledTheme = {
    variable: (name) => variables.get(name),
    inlineVariables: (value) => inlineVariables.get(value) ?? [],
    declarations: (candidate) =>
      plainDeclarations(designSystem.candidatesToAst([candidate])[0] ?? []),
  };
  const themeUtilities = new Map<string, string | undefined>();

  // An animation a declaration names itself brings its keyframes into the
  // component's stylesheet. One named through a theme variable keeps its
  // keyframes in the theme stylesheet, beside the variable.
  const keyframesOf = (animations: readonly string[]): string[] =>
    [...keyframes]
      .filter(([name]) => animations.some((value) => names(value, name)))
      .map(([, rule]) => rule);

  return {
    tailwindVersion: installed.version,
    ...(darkSelector === undefined ? {} : { darkSelector }),
    ...(options.theme !== undefined
      ? { theme: { path: options.theme } }
      : options.themeCss !== undefined
        ? { theme: {} }
        : {}),
    convertUtilities(classes) {
      const candidates = [...new Set(classes)];
      const positions = new Map(designSystem.getClassOrder(candidates));
      const unrecognized: string[] = [];
      const recognized: Array<{ styles: CandidateStyles; position: bigint }> =
        [];
      for (const candidate of candidates) {
        const position = positions.get(candidate);
        const styles =
          position === null || position === undefined
            ? undefined
            : compileCandidate(candidate);
        if (
          styles === undefined ||
          position === null ||
          position === undefined
        ) {
          unrecognized.push(candidate);
          continue;
        }
        converted.add(candidate);
        recognized.push({ styles, position });
      }
      // Array.prototype.sort is stable, so equal positions keep class order.
      recognized.sort((first, second) =>
        first.position < second.position
          ? -1
          : first.position > second.position
            ? 1
            : 0,
      );
      let style: NestedStyleObject = {};
      const rules = new Set<string>();
      const animations: string[] = [];
      const initialValues = new Map<string, string>();
      for (const { styles } of recognized) {
        // The utility's rules together, so a variant that reaches the
        // element through several selectors merges into each one's block.
        const partOf = styles.fragments.reduce<NestedStyleObject>(
          (whole, fragment) => mergeStyleObjects(whole, fragment),
          {},
        );
        for (const fragment of styles.fragments) {
          style = appendInOrder(style, fragment, { ...COMPILED_MERGE, partOf });
        }
        styles.propertyRules.forEach((rule) => rules.add(rule));
        styles.initialValues.forEach((value, name) =>
          initialValues.set(name, value),
        );
        animations.push(...styles.animations);
      }
      keyframesOf(animations).forEach((rule) => rules.add(rule));
      return {
        style: withInitialValueFallbacks(style, initialValues),
        unrecognized,
        rules: [...rules],
      };
    },
    themeUtility(property, value, options) {
      const kitTheme = options?.kitTheme === true;
      const key = `${property}\u0000${value}\u0000${kitTheme}`;
      if (!themeUtilities.has(key)) {
        themeUtilities.set(
          key,
          compiledThemeUtility(
            property,
            normalizeVariableReferences(value),
            compiledTheme,
            kitTheme,
          ),
        );
      }
      return themeUtilities.get(key);
    },
    recognizes(candidate) {
      return (
        designSystem.getClassOrder([candidate])[0]?.[1] !== null &&
        compileCandidate(candidate) !== undefined
      );
    },
    classOrder(classes) {
      return designSystem
        .getClassOrder([...new Set(classes)])
        .filter(
          (entry): entry is [string, bigint] =>
            entry[1] !== null && entry[1] !== undefined,
        )
        .sort((first, second) =>
          first[1] < second[1] ? -1 : first[1] > second[1] ? 1 : 0,
        )
        .map(([candidate]) => candidate);
    },
    ...(preflight === undefined
      ? {}
      : {
          resetStyles: (element: ResetElement) => preflight.stylesFor(element),
        }),
    themeCss() {
      const statements = topLevelStatements(stylesheet.build([...converted]))
        .filter((statement) => {
          if (/^@layer\s+utilities\b\s*[{;]/.test(statement)) {
            return false;
          }
          return !statement.startsWith("@property");
        })
        // The preflight rules a node carries are in the components; the
        // ones of the document take their place, in the base layer. A theme
        // that imports preflight itself already holds the document's rules.
        .flatMap((statement) =>
          !isLayerBlock(statement, PREFLIGHT_LAYER)
            ? [statement]
            : preflight === undefined ||
                preflight.documentRules === "" ||
                stylesheetLoading.importedPreflight()
              ? []
              : [
                  `@layer ${RESET_LAYER} {\n${preflight.documentRules
                    .split("\n")
                    .map((line) => `  ${line}`)
                    .join("\n")}\n}`,
                ],
        );
      // Keyframes stay when a rule or a variable of the stylesheet names
      // them; the ones only a converted declaration names are in the
      // component's stylesheet.
      const rest = statements
        .filter((statement) => !statement.startsWith("@keyframes"))
        .join("\n");
      const kept = statements.filter((statement) => {
        const name = /^@keyframes\s+([^\s{]+)/.exec(statement)?.[1];
        return name === undefined || names(rest, name);
      });
      if (!hasRulesIn(kept)) {
        return "";
      }
      return `${(preflight === undefined ? kept : leadingWithResetLayer(kept)).join("\n")}\n`;
    },
  };
}

/** The option bits of a theme variable: written inline, and from a default theme. */
const THEME_INLINE = 1;
const THEME_DEFAULT = 4;

/**
 * The declarations of a utility that compiles to one rule of plain
 * declarations on its own class, with nothing important and no rule
 * beside it but `@property`; a `--tw-*` property repeating the value of a
 * declaration beside it is left out (`font-bold` sets `--tw-font-weight`
 * too). `undefined` for any other utility, and for one with a custom
 * property left.
 */
function plainDeclarations(
  nodes: readonly TailwindAstNode[],
): Array<[string, string]> | undefined {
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
        node.property?.startsWith("--tw-") === true &&
        declarations.some(
          (other) =>
            other !== node &&
            other.property?.startsWith("--") === false &&
            other.value === node.value,
        )
      ),
  );
  if (kept.some((node) => (node.property as string).startsWith("--"))) {
    return undefined;
  }
  return kept.map((node) => [node.property as string, node.value as string]);
}

/**
 * The statements of a theme stylesheet with a layer order statement ahead
 * of every rule that names the reset's layer before `base`'s other content
 * and before `components` and `utilities`: a page that loads this
 * stylesheet first has the reset below every layer it declares later.
 */
function leadingWithResetLayer(statements: readonly string[]): string[] {
  const isOrder = (statement: string): boolean =>
    /^@layer\b[^{]*;$/.test(statement);
  const order = statements.find(isOrder);
  const names = (
    order === undefined
      ? ["theme", "base", "components", "utilities"]
      : order
          .replace(/^@layer\s+|;$/g, "")
          .split(",")
          .map((name) => name.trim())
  ).flatMap((name) => (name === "base" ? [RESET_LAYER, "base"] : [name]));
  const statement = `@layer ${(names.includes(RESET_LAYER) ? names : [RESET_LAYER, ...names]).join(", ")};`;
  const rest = statements.filter((one) => one !== order);
  const comments = rest.findIndex((one) => !one.startsWith("/*"));
  const lead = comments === -1 ? rest.length : comments;
  return [...rest.slice(0, lead), statement, ...rest.slice(lead)];
}

function hasRulesIn(statements: readonly string[]): boolean {
  return statements.some(
    (statement) =>
      !statement.startsWith("/*") && !/^@layer\b[^{]*;$/.test(statement),
  );
}

/** Whether CSS text names an identifier, such as an animation's keyframes. */
function names(text: string, identifier: string): boolean {
  return new RegExp(`(^|[\\s,:(])${escapeRegExp(identifier)}($|[\\s,;)])`).test(
    text,
  );
}

/**
 * Gives each `var()` that reads a registered custom property the property's
 * initial value as its fallback, where the rule holding it does not set
 * that property: the declaration then computes the same whether or not the
 * `@property` rules reach the page, as under the `inline` placement.
 */
function withInitialValueFallbacks(
  style: NestedStyleObject,
  initialValues: ReadonlyMap<string, string>,
): NestedStyleObject {
  if (initialValues.size === 0) {
    return style;
  }
  const set = new Set(
    Object.entries(style)
      .filter(([, value]) => typeof value === "string")
      .map(([key]) => key),
  );
  return Object.fromEntries(
    Object.entries(style).map(([key, value]) => {
      if (typeof value === "string") {
        return [
          key,
          value.replace(/var\((--[\w-]+)\)/g, (reference, name: string) => {
            const initialValue = initialValues.get(name);
            return initialValue === undefined || set.has(name)
              ? reference
              : `var(${name}, ${initialValue})`;
          }),
        ];
      }
      return [
        key,
        typeof value === "object" && value !== null
          ? withInitialValueFallbacks(value as NestedStyleObject, initialValues)
          : value,
      ];
    }),
  ) as NestedStyleObject;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
