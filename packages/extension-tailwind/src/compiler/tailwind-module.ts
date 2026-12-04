import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, resolve } from "node:path";

/** One node of the syntax tree Tailwind compiles a utility into. */
export interface TailwindAstNode {
  kind: "rule" | "at-rule" | "declaration" | "comment" | "context" | "at-root";
  /** A style rule's selector. */
  selector?: string;
  /** An at-rule's name with its `@`, such as `@media`. */
  name?: string;
  /** An at-rule's prelude. */
  params?: string;
  /** A declaration's property. */
  property?: string;
  /** A declaration's value. */
  value?: string;
  /** Whether a declaration is `!important`. */
  important?: boolean;
  nodes?: TailwindAstNode[];
}

/** The part of Tailwind's design system the compiler reads. */
export interface TailwindDesignSystem {
  /** Each class with its place in Tailwind's stylesheet, `null` when it is no utility. */
  getClassOrder(classes: string[]): Array<[string, bigint | null]>;
  /** Each class's rules, empty when it is no utility. */
  candidatesToAst(classes: string[]): TailwindAstNode[][];
  theme: {
    getKeyframes(): TailwindAstNode[];
    /**
     * Each theme variable with its value and its options, a bit set:
     * `1` inline, `4` default.
     */
    entries?(): Iterable<[string, { value: string; options: number }]>;
  };
}

/** What Tailwind's stylesheet loading asks of its host. */
export interface TailwindCompileOptions {
  base: string;
  polyfills: number;
  loadStylesheet(
    id: string,
    base: string,
  ): Promise<{ path: string; base: string; content: string }>;
  loadModule(
    id: string,
    base: string,
    resourceHint: "plugin" | "config",
  ): Promise<{ path: string; base: string; module: unknown }>;
}

/** The part of the `tailwindcss` package the compiler uses. */
export interface TailwindModule {
  compile(
    css: string,
    options: TailwindCompileOptions,
  ): Promise<{ build(candidates: string[]): string }>;
  __unstable__loadDesignSystem(
    css: string,
    options: TailwindCompileOptions,
  ): Promise<TailwindDesignSystem>;
}

/** The installed `tailwindcss` package. */
export interface InstalledTailwind {
  module: TailwindModule;
  /** Its version, such as `4.3.5`. */
  version: string;
  /** The package's directory, which holds its stylesheets. */
  directory: string;
}

/** The first `tailwindcss` version with every function the compiler calls. */
export const MINIMUM_TAILWIND_VERSION = "4.1.18";

const INSTALL_HINT =
  `Install tailwindcss ${MINIMUM_TAILWIND_VERSION} or later, below 5, beside the templates ` +
  "(npm install --save-dev tailwindcss), or leave the compiler out to convert with the built-in table.";

/**
 * Finds and loads the `tailwindcss` package: the one installed for the
 * given directory, else the one installed beside this package.
 *
 * @param base - The directory to resolve `tailwindcss` from.
 * @returns The package, its version and its directory.
 * @throws When no `tailwindcss` is installed, or the installed version is
 *   older than {@link MINIMUM_TAILWIND_VERSION} or not version 4.
 */
export function loadInstalledTailwind(base: string): InstalledTailwind {
  const requireFromBase = createRequire(join(resolve(base), "package.json"));
  let packagePath: string | undefined;
  let requirePackage: NodeJS.Require = requireFromBase;
  for (const candidate of [requireFromBase, require]) {
    try {
      packagePath = candidate.resolve("tailwindcss/package.json");
      requirePackage = candidate;
      break;
    } catch {
      // Not installed there; try the next place.
    }
  }
  if (packagePath === undefined) {
    throw new Error(
      `The Tailwind compiler needs the tailwindcss package, which is not installed. ${INSTALL_HINT}`,
    );
  }
  const { version } = JSON.parse(readFileSync(packagePath, "utf8")) as {
    version: string;
  };
  const module = isSupportedVersion(version)
    ? (requirePackage("tailwindcss") as Partial<TailwindModule>)
    : {};
  if (
    typeof module.compile !== "function" ||
    typeof module.__unstable__loadDesignSystem !== "function"
  ) {
    throw new Error(unsupportedVersionMessage(version));
  }
  return {
    module: module as TailwindModule,
    version,
    directory: dirname(packagePath),
  };
}

/**
 * Checks that a loaded design system has every function the compiler
 * calls.
 *
 * @param designSystem - The design system Tailwind loaded.
 * @param version - The installed version, for the message.
 * @throws When a function is missing, naming the installed version and the
 *   minimum.
 */
export function assertDesignSystem(
  designSystem: Partial<TailwindDesignSystem>,
  version: string,
): asserts designSystem is TailwindDesignSystem {
  if (
    typeof designSystem.getClassOrder !== "function" ||
    typeof designSystem.candidatesToAst !== "function" ||
    typeof designSystem.theme?.getKeyframes !== "function"
  ) {
    throw new Error(unsupportedVersionMessage(version));
  }
}

function unsupportedVersionMessage(version: string): string {
  return `The Tailwind compiler needs tailwindcss ${MINIMUM_TAILWIND_VERSION} or later, below 5, and version ${version} is installed. ${INSTALL_HINT}`;
}

function isSupportedVersion(version: string): boolean {
  const [major, minor, patch] = version
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10));
  const [, minimumMinor, minimumPatch] = MINIMUM_TAILWIND_VERSION.split(
    ".",
  ).map((part) => Number.parseInt(part, 10));
  return (
    major === 4 &&
    (minor > minimumMinor || (minor === minimumMinor && patch >= minimumPatch))
  );
}

/**
 * Removes the `@tailwind utilities` directives from a theme stylesheet's
 * text: the compiler emits the utilities itself, in a layer of their own.
 *
 * @param css - The stylesheet text.
 * @returns The text without the directives.
 * @example
 * withoutUtilitiesDirective('@tailwind utilities;\n@theme {}'); // '\n@theme {}'
 */
export function withoutUtilitiesDirective(css: string): string {
  return css.replace(/@tailwind\s+utilities\b[^;{}]*;/g, "");
}

/**
 * The id the compiler's own entry imports preflight by, to read the reset
 * from: apart from an import of preflight a theme stylesheet writes itself.
 */
export const RESET_PREFLIGHT_IMPORT = "tailwindcss/preflight.css?reset";

/** The stylesheet and module loading of one compile, and what it loaded. */
export interface ThemeLoading
  extends Pick<TailwindCompileOptions, "loadStylesheet" | "loadModule"> {
  /**
   * Whether a stylesheet of the theme imported Tailwind's preflight itself,
   * by package subpath or by file path.
   */
  importedPreflight(): boolean;
}

/**
 * Creates the stylesheet and module loading a theme compiles with.
 *
 * A stylesheet import resolves as a file beside the importing stylesheet,
 * else as a package found from its directory, by the package's `exports`
 * under the `style` condition, its `style` field, or its `index.css`.
 * An import of `tailwindcss` itself, the whole framework, gets an empty
 * stylesheet in its place, as does one of `tailwindcss/utilities.css`: the
 * compiler's own entry brings the default theme and emits the utilities, and
 * preflight is no part of a theme that did not ask for it. An import that
 * names `tailwindcss/preflight.css` or `tailwindcss/theme.css` gets that
 * stylesheet, as an import of the same file by path does. A `@plugin` or
 * `@config` module is resolved from the stylesheet naming it and loaded with
 * `require`.
 *
 * @param installed - The installed `tailwindcss`.
 * @returns The `loadStylesheet` and `loadModule` functions for one compile,
 *   and whether the theme imported preflight.
 */
export function createThemeLoading(installed: InstalledTailwind): ThemeLoading {
  const preflightPath = join(installed.directory, "preflight.css");
  let importedPreflight = false;
  return {
    importedPreflight: () => importedPreflight,
    loadStylesheet: async (id, base) => {
      if (id === RESET_PREFLIGHT_IMPORT) {
        return {
          path: preflightPath,
          base: installed.directory,
          content: readFileSync(preflightPath, "utf8"),
        };
      }
      const ownStylesheet =
        /^tailwindcss(\/(index|theme|preflight|utilities)(\.css)?)?$/.exec(id);
      if (ownStylesheet !== null) {
        const file = `${ownStylesheet[2] ?? "index"}.css`;
        const path = join(installed.directory, file);
        const compiled = file === "theme.css" || file === "preflight.css";
        importedPreflight = importedPreflight || file === "preflight.css";
        return {
          path,
          base: installed.directory,
          content: compiled ? readFileSync(path, "utf8") : "",
        };
      }
      const path = resolveStylesheet(id, base);
      importedPreflight = importedPreflight || isSameFile(path, preflightPath);
      return {
        path,
        base: dirname(path),
        content: withoutUtilitiesDirective(readFileSync(path, "utf8")),
      };
    },
    loadModule: async (id, base, resourceHint) => {
      const directive = resourceHint === "plugin" ? "@plugin" : "@config";
      let path: string;
      try {
        path = createRequire(join(base, "package.json")).resolve(id);
      } catch {
        throw new Error(
          `The Tailwind theme names ${directive} "${id}", which is not found from ${base}`,
        );
      }
      try {
        const loaded = createRequire(path)(path) as { default?: unknown };
        return {
          path,
          base: dirname(path),
          module:
            typeof loaded === "object" &&
            loaded !== null &&
            loaded.default !== undefined
              ? loaded.default
              : loaded,
        };
      } catch (error) {
        // eslint-disable-next-line preserve-caught-error -- the message carries the original's; attaching a cause would change the thrown error
        throw new Error(
          `The Tailwind theme names ${directive} "${id}", which could not be loaded, so this ${resourceHint} is not supported by the compiler: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  };
}

/** Whether two paths name one file, through links too. */
function isSameFile(first: string, second: string): boolean {
  try {
    return realpathSync(first) === realpathSync(second);
  } catch {
    return false;
  }
}

/** The path a stylesheet import names, from the importing directory. */
function resolveStylesheet(id: string, base: string): string {
  if (isAbsolute(id)) {
    return id;
  }
  const beside = fileAt(resolve(base, id));
  if (beside !== undefined) {
    return beside;
  }
  if (id.startsWith(".")) {
    throw new Error(
      `The Tailwind theme imports "${id}", which does not exist in ${base}`,
    );
  }
  const segments = id.split("/");
  const name = id.startsWith("@")
    ? segments.slice(0, 2).join("/")
    : segments[0];
  const subpath = `.${id.slice(name.length)}`;
  const packageDirectory = findPackage(name, base);
  if (packageDirectory === undefined) {
    throw new Error(
      `The Tailwind theme imports "${id}", which is neither a file in ${base} nor an installed package; install ${name}`,
    );
  }
  const manifest = JSON.parse(
    readFileSync(join(packageDirectory, "package.json"), "utf8"),
  ) as { exports?: unknown; style?: unknown; main?: unknown };
  const candidates = [
    exportedStylesheet(manifest.exports, subpath),
    ...(subpath === "."
      ? [
          typeof manifest.style === "string" ? manifest.style : undefined,
          typeof manifest.main === "string" && manifest.main.endsWith(".css")
            ? manifest.main
            : undefined,
          "index.css",
        ]
      : [subpath]),
  ];
  for (const candidate of candidates) {
    const found =
      candidate === undefined
        ? undefined
        : fileAt(join(packageDirectory, candidate));
    if (found !== undefined) {
      return found;
    }
  }
  throw new Error(
    `The Tailwind theme imports "${id}", and the package ${name} has no stylesheet there`,
  );
}

/** The file at a path, or at the path with `.css` added. */
function fileAt(path: string): string | undefined {
  return [path, `${path}.css`].find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );
}

/** The directory of a package, found in `node_modules` from a directory up. */
function findPackage(name: string, from: string): string | undefined {
  let directory = resolve(from);
  for (;;) {
    const candidate = join(directory, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      return candidate;
    }
    const parent = dirname(directory);
    if (parent === directory) {
      return undefined;
    }
    directory = parent;
  }
}

/**
 * The file a package's `exports` give a subpath for a stylesheet import:
 * the `style` condition, else `default`.
 */
function exportedStylesheet(
  exports: unknown,
  subpath: string,
): string | undefined {
  if (typeof exports === "string") {
    return subpath === "." ? exports : undefined;
  }
  if (typeof exports !== "object" || exports === null) {
    return undefined;
  }
  const entries = exports as Record<string, unknown>;
  if (!Object.keys(entries).some((key) => key.startsWith("."))) {
    return subpath === "." ? conditionTarget(entries) : undefined;
  }
  if (entries[subpath] !== undefined) {
    return conditionTarget(entries[subpath]);
  }
  for (const [pattern, target] of Object.entries(entries)) {
    const star = pattern.indexOf("*");
    if (star === -1) {
      continue;
    }
    const before = pattern.slice(0, star);
    const after = pattern.slice(star + 1);
    if (
      subpath.length >= pattern.length - 1 &&
      subpath.startsWith(before) &&
      subpath.endsWith(after)
    ) {
      return conditionTarget(target)?.replace(
        "*",
        subpath.slice(before.length, subpath.length - after.length),
      );
    }
  }
  return undefined;
}

function conditionTarget(target: unknown): string | undefined {
  if (typeof target === "string") {
    return target;
  }
  if (typeof target !== "object" || target === null) {
    return undefined;
  }
  const conditions = target as Record<string, unknown>;
  return (
    conditionTarget(conditions.style) ?? conditionTarget(conditions.default)
  );
}
