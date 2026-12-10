import type {
  NestedStyleObject,
  Stylesheet,
  StylesheetRule,
  StylesheetTools,
  TextStylesheetFormat,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import { sass, SASS_LAYER_ORDER_FILE, SCSS_DIALECT } from "../src/index";

/** What the tools were asked to assemble. */
interface Assembled {
  stylesheet: Stylesheet;
  format: TextStylesheetFormat;
}

/**
 * Stand-ins for the engine's serializers: one declaration per line under
 * the rule's selector, `@include` keys as statements, and an assembly that
 * records what it was handed.
 */
function fakeTools(assembled: Assembled[] = []): StylesheetTools {
  const nestedRules = (rule: StylesheetRule): string[] => [
    `${rule.selector} {\n${Object.entries(rule.style)
      .map(([key, value]) =>
        key.startsWith("@") ? `  ${key};` : `  ${key}: ${String(value)};`,
      )
      .join("\n")}\n}`,
  ];
  return {
    textStylesheet: (stylesheet, format) => {
      assembled.push({ stylesheet, format });
      return [
        stylesheet.componentStyle,
        ...stylesheet.rules.flatMap((rule) => format.rule(rule)),
      ]
        .filter((part) => part !== undefined)
        .join("\n\n");
    },
    flatRules: nestedRules,
    nestedRules,
    fail: (message) => {
      throw new Error(message);
    },
  };
}

function stylesheetOf(
  rules: StylesheetRule[],
  rest: Partial<Stylesheet> = {},
): Stylesheet {
  return {
    componentName: "Card",
    rules,
    resolvedAtRules: ["include"],
    overrides: {},
    classNames: () => new Set(),
    carriedTogether: () => true,
    ...rest,
  };
}

describe("sass()", () => {
  it("is a stylesheet language extension that writes scss", () => {
    const extension = sass();
    expect(extension.key).toBe("sass");
    expect(extension.kind).toBe("stylesheet-language");
    expect(extension.writer.language).toBe("scss");
    expect(extension.writer.fileExtension).toBe("scss");
    expect(extension.writer.styleBlockLanguage).toBe("scss");
    expect(extension.writer.needsCompilation).toBe(true);
    expect(extension.writer.passesThrough).toEqual(["include"]);
    expect(extension.writer.unresolvedSource?.interpolation?.open).toBe("#{");
    expect(
      extension.writer.companionFiles?.("@use './layer-order' as *;\n.a {}", {
        layer: { name: "kit", order: ["base", "kit"] },
      }),
    ).toEqual([
      { path: SASS_LAYER_ORDER_FILE, content: "@layer base, kit;\n" },
    ]);
    expect(
      extension.writer.companionFiles?.(".a {}", { layer: { name: "kit" } }),
    ).toEqual([]);
    expect(extension.classScope).toBeUndefined();
  });

  it("claims the @include at-rule and reads a preamble from its component block", () => {
    expect(sass().atRules?.names).toEqual(["include"]);
    expect(sass().overrideKeys).toEqual({ component: ["preamble"] });
  });

  it("writes no stylesheet of its own under output: false", () => {
    const source = sass({ output: false });
    expect(source.key).toBe("sass");
    expect("kind" in source).toBe(false);
    expect("writer" in source).toBe(false);
    expect(source.atRules.names).toEqual(["include"]);
  });

  it("nests every key", () => {
    expect(SCSS_DIALECT).toEqual({
      unspellable: "suffix",
      nestsUnderComplexParent: true,
    });
  });

  it("checks the value of an @include key", () => {
    const validateValue = sass().atRules!.validateValue!;
    expect(validateValue("@include ring", true)).toBeUndefined();
    expect(validateValue("@include ring", {})).toBeUndefined();
    expect(validateValue("@include ring", { color: "red" })).toBeUndefined();
    for (const value of ["ring", 1, false, [], { $expression: "x" }]) {
      expect(validateValue("@include ring", value)).toBe(
        "An '@include' value must be `true` (a no-content statement) or an object (a content block)",
      );
    }
  });

  it("checks extensions.sass: a string preamble, on the component alone", () => {
    const validate = sass().validateOverrides!;
    const context = { twoWayProps: [] };
    const component = (extensions: unknown, child?: unknown): never =>
      ({
        type: "component",
        name: "Card",
        extensions,
        children: [{ type: "element", tag: "div", ...(child as object) }],
      }) as never;
    expect(
      validate(component({ sass: { preamble: "$gap: 4px;" } }), context),
    ).toEqual([]);
    expect(validate(component({ sass: { preamble: 5 } }), context)).toEqual([
      {
        message:
          "'extensions.sass.preamble' must be a string of Sass: the @use lines, variables and mixins the component's styles resolve against",
        nodePath: "extensions.sass.preamble",
      },
    ]);
    expect(validate(component({ sass: "x" }), context)).toEqual([
      {
        message:
          "'extensions.sass' must be an object, such as { preamble: \"@use 'tokens';\" }",
        nodePath: "extensions.sass",
      },
    ]);
    expect(
      validate(
        component({}, { extensions: { sass: { preamble: "$gap: 4px;" } } }),
        context,
      ),
    ).toEqual([
      {
        message:
          "'extensions.sass' is read on the component alone, where its 'preamble' is the component's Sass preamble; a node takes none",
        nodePath: "children[0].extensions.sass",
      },
    ]);
    expect(
      validate(
        [{ type: "element", tag: "div", extensions: { sass: {} } }] as never,
        context,
      )[0].nodePath,
    ).toBe("[0].extensions.sass");
  });
});

describe("the scss writer", () => {
  it("hands the rules to the text assembly with its loads and its layer order load", () => {
    const assembled: Assembled[] = [];
    const css = sass().writer.write(
      stylesheetOf([{ selector: ".card", style: { color: "red" } }]),
      fakeTools(assembled),
    );
    expect(css).toBe(".card {\n  color: red;\n}");
    const { format } = assembled[0];
    expect(format.layerOrderLoad).toBe("@use './layer-order' as *;");
    expect(format.leadingStatements?.test("@use 'tokens';")).toBe(true);
    expect(format.leadingStatements?.test("@forward 'tokens';")).toBe(true);
    expect(format.leadingStatements?.test("@import 'tokens';")).toBe(false);
    expect(format.componentStyle).toBeUndefined();
  });

  it("writes the component style at file scope, as it stands", () => {
    expect(
      sass().writer.write(
        stylesheetOf([{ selector: ".card", style: { color: "$tone" } }], {
          componentStyle: "$tone: red;",
        }),
        fakeTools(),
      ),
    ).toBe("$tone: red;\n\n.card {\n  color: $tone;\n}");
  });

  it("writes extensions.sass.preamble first, ahead of the component style", () => {
    const assembled: Assembled[] = [];
    sass().writer.write(
      stylesheetOf([], {
        componentStyle: "@keyframes spin { to { rotate: 1turn; } }",
        overrides: { sass: { preamble: "  @use 'tokens' as *;\n" } },
      }),
      fakeTools(assembled),
    );
    expect(assembled[0].stylesheet.componentStyle).toBe(
      "@use 'tokens' as *;\n\n@keyframes spin { to { rotate: 1turn; } }",
    );
  });

  it("leads with the loads of both, the preamble first, then the rest of each", () => {
    const assembled: Assembled[] = [];
    sass().writer.write(
      stylesheetOf([], {
        componentStyle:
          "@use 'tokens';\n@forward 'mixins' with (\n  $gap: 4px\n);\n.x { color: red; }",
        overrides: {
          sass: { preamble: "// loads\n@use 'sass:math';\n@mixin m {}" },
        },
      }),
      fakeTools(assembled),
    );
    expect(assembled[0].stylesheet.componentStyle).toBe(
      "// loads\n@use 'sass:math';\n@use 'tokens';\n@forward 'mixins' with (\n  $gap: 4px\n);\n\n@mixin m {}\n\n.x { color: red; }",
    );
  });

  it("writes the preamble alone when the component has no style", () => {
    const assembled: Assembled[] = [];
    sass().writer.write(
      stylesheetOf([], {
        overrides: { sass: { preamble: "$gap: 4px;" } },
      }),
      fakeTools(assembled),
    );
    expect(assembled[0].stylesheet.componentStyle).toBe("$gap: 4px;");
  });
});

describe("the @include claim", () => {
  const resolve = (
    styles: NestedStyleObject[],
    componentStyle = "",
    options: Parameters<typeof sass>[0] = {},
    overrides: Record<string, unknown> = {},
  ) =>
    sass({ ...options, output: false }).atRules.resolve!(
      { language: "css", componentStyle, overrides, styles },
      fakeTools(),
    );

  it("resolves nothing when nothing asks for it", () => {
    expect(resolve([{ color: "red" }])).toBeUndefined();
    expect(resolve([{ color: "red" }], "$tone: red;")).toBeUndefined();
  });

  it("resolves an include against the preamble", () => {
    expect(
      resolve(
        [{ "@include ring": true, color: "red" }, { margin: 0 }],
        "@mixin ring { outline: 2px solid; }",
      ),
    ).toEqual({
      componentStyle: undefined,
      styles: [{ outline: "2px solid", color: "red" }, { margin: "0" }],
    });
  });

  it("resolves an include nested in a block", () => {
    expect(
      resolve(
        [{ ":hover": { "@include ring": true } }],
        "@mixin ring { outline: 2px solid; }",
      ),
    ).toBeDefined();
  });

  it("resolves against extensions.sass.preamble, ahead of the component style", () => {
    expect(
      resolve(
        [{ gap: "$gap" }],
        "@keyframes spin { to { rotate: 1turn; } }",
        { loadPaths: ["."] },
        { sass: { preamble: "$gap: 4px;" } },
      ),
    ).toEqual({
      componentStyle: "@keyframes spin {\n  to {\n    rotate: 1turn;\n  }\n}",
      styles: [{ gap: "4px" }],
    });
  });

  it("gives back a nested key as the author wrote it, with or without its &", () => {
    // Blocks nested as the engine's SCSS writer nests them, a pseudo key
    // given its `&`.
    const block = (selector: string, style: object): string =>
      `${selector.startsWith(":") ? `&${selector}` : selector} {\n${Object.entries(
        style,
      )
        .map(([key, value]) =>
          typeof value === "object"
            ? block(key, value as object)
            : `${key}: ${String(value)};`,
        )
        .join("\n")}\n}`;
    const tools: StylesheetTools = {
      ...fakeTools(),
      nestedRules: (rule) => [block(rule.selector, rule.style)],
    };
    expect(
      sass({ loadPaths: ["."], output: false }).atRules.resolve!(
        {
          language: "css",
          componentStyle: "",
          overrides: {},
          styles: [
            {
              color: "red",
              ":hover": { color: "blue" },
              "&:focus-visible": { color: "green" },
              "& > li": { margin: 0 },
              "@media (min-width: 40rem)": { ":active": { color: "black" } },
            },
          ],
        },
        tools,
      )?.styles,
    ).toEqual([
      {
        color: "red",
        ":hover": { color: "blue" },
        "&:focus-visible": { color: "green" },
        "& > li": { margin: "0" },
        "@media (min-width: 40rem)": { ":active": { color: "black" } },
      },
    ]);
  });

  it("keeps expression values out of the compile and puts them back", () => {
    const binding = { $expression: "tone" };
    expect(
      resolve(
        [{ "@include ring": true, color: binding, $expression: "style" }],
        "@mixin ring { outline: 2px solid; }",
      )?.styles[0],
    ).toEqual({ outline: "2px solid", color: binding, $expression: "style" });
  });

  it("resolves with an importer", () => {
    const importer = {
      canonicalize: (url: string) =>
        url === "pkg:acme/tokens" ? new URL("acme:tokens") : null,
      load: () => ({ contents: "$gap: 4px;", syntax: "scss" as const }),
    };
    expect(
      resolve([{ gap: "$gap" }], '@use "pkg:acme/tokens" as *;', {
        importers: [importer],
      })?.styles,
    ).toEqual([{ gap: "4px" }]);
  });

  it("fails through the engine, naming the language being written", () => {
    expect(() => resolve([{ "@include missing": true }])).toThrowError(
      "Sass resolution failed (styling.language: 'css'): ",
    );
  });

  it("warns about a selector left holding interpolation", () => {
    const warning = sass().atRules!.unresolvedKeyWarning!;
    expect(warning("&:hover", { hasClass: true })).toBeUndefined();
    expect(warning("&:not(#{&}--dense)", { hasClass: true })).toBe(
      "The selector '&:not(#{&}--dense)' holds Sass interpolation, and these styles are not compiled through Sass, so it is written to the stylesheet as it stands and matches nothing. Set the styling language to 'scss', or write the selector without #{...}",
    );
    expect(warning("#{&}--dense", { hasClass: false })).toContain(
      "The element has no class for Sass to build on, so the 'scss' language would not help",
    );
  });
});
