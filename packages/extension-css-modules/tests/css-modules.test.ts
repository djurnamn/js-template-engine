import type {
  ClassScope,
  ProcessingOptions,
  ProcessResult,
  StylesheetPlacement,
  StylesheetWriter,
  Template,
} from "@js-template-engine/types";
import * as sass from "sass";
import { describe, expect, it } from "vitest";

import {
  applyStylingExtensions,
  collectCss,
  createNamingExtension,
  normalizeTemplate,
  planTargets,
  process as processTemplate,
  stylesheetFiles,
  TemplateError,
  type ResolvedClassScope,
  type StylingExtension,
  type TargetExtension,
} from "@js-template-engine/core";
import {
  classScopeLinkFor,
  collectClassScopeWarnings,
  GLOBAL_CLASS_SCOPE,
  resolveClassScope,
  stylesheetFileName,
  stylesheetWriterFor,
  type ComponentClassScope,
} from "@js-template-engine/core/emitter";
import { less } from "@js-template-engine/extension-less";

import { classLookup, cssModules } from "../src/index";

const card: Template = {
  type: "component",
  name: "Card",
  style:
    "@keyframes card-in { from { opacity: 0; } } .card .card__media > img { display: block; }",
  children: [
    {
      type: "element",
      tag: "article",
      attributes: {
        class: ["card", "p-4", { $expression: "tone" }],
        style: {
          padding: "1rem",
          animation: "card-in 200ms ease-out",
          ":hover": { color: "red" },
          "&.is-open": { display: "block" },
          ".card--large &": { fontSize: "2rem" },
          "&:not(.is-muted)": { opacity: 1 },
          '& > .card__body[data-state="a.b"]': { margin: 0 },
          "@media (min-width: 40.5rem)": {
            "&.card--wide": { width: "100%" },
          },
          ":global(.theme-dark) &": { color: "white" },
        },
      },
      conditionalAttributes: [
        {
          condition: "elevated",
          attributes: {
            class: ["card--elevated", "shadow-lg"],
            style: { boxShadow: "0 1px 2px black" },
          },
        },
        { condition: "flat", attributes: { class: ["card--flat"] } },
      ],
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { style: { color: "blue" } },
        },
      ],
    },
  ],
};

/** The styling a test names, as the engine resolves it for a target that imports its stylesheet. */
interface NamedStyling {
  placement?: string;
  language?: "scss" | "less";
  classScope?: "global" | "module" | ClassScope;
}

/** The writer a test's language names. */
function writerOf(language: NamedStyling["language"]): StylesheetWriter {
  return language === "less" ? less().writer : stylesheetWriterFor(language);
}

/** A class scope as a build whose target imports its stylesheet resolves it. */
function resolvedScope(
  classScope: NamedStyling["classScope"],
): ResolvedClassScope | undefined {
  if (classScope === undefined || classScope === "global") {
    return undefined;
  }
  const scope = classScope === "module" ? cssModules().classScope : classScope;
  return {
    scope,
    link: classScopeLinkFor(scope, { binding: ["separate-file"] }) ?? {
      kind: "stylesheet",
    },
  };
}

/** The resolved styling options a test's named styling stands for. */
function stylingOf(styling: NamedStyling): {
  placement: string;
  writer: StylesheetWriter;
  classScope?: ResolvedClassScope;
} {
  return {
    placement: styling.placement ?? "separate-file",
    writer: writerOf(styling.language),
    classScope: resolvedScope(styling.classScope),
  };
}

function scopeOf(
  template: Template,
  styling: NamedStyling,
): ComponentClassScope {
  const component = normalizeTemplate(template, "Component");
  const resolved = stylingOf(styling);
  const plan = planTargets(
    component.children,
    resolved.placement,
    undefined,
    component.selectorClasses,
    component.name,
  );
  return resolveClassScope(component, plan, resolved);
}

/**
 * Processes a template with the class scope and language a test names,
 * each passed as the extension that brings it.
 */
function process(
  template: Template,
  options: Omit<ProcessingOptions, "styling"> & {
    styling?: Omit<NonNullable<ProcessingOptions["styling"]>, "language"> & {
      language?: "css" | "scss" | "less";
      classScope?: "global" | "module";
    };
  } = {},
): ProcessResult {
  const { classScope, language, ...styling } = options.styling ?? {};
  return processTemplate(template, {
    ...options,
    extensions: [
      ...(options.extensions ?? []),
      ...(classScope === "module" ? [cssModules()] : []),
      ...(language === "less" ? [less()] : []),
    ],
    styling: {
      ...styling,
      ...(language === "scss" || language === "css" ? { language } : {}),
    },
  });
}

/**
 * A target that writes a `module` style block and imports a stylesheet
 * under a binding, each under the placements given.
 */
function fakeTarget(
  key: string,
  links?: { module: StylesheetPlacement[] },
): TargetExtension {
  return {
    key,
    kind: "target",
    ...(links === undefined
      ? {}
      : {
          stylesheetLinks: {
            binding: links.module,
            scopedBlocks: {
              module: {
                placements: links.module,
                attribute: "module",
                binding: "$style",
              },
            },
          },
        }),
    render: (component): ProcessResult => ({
      files: [{ path: `${component.name}.${key}`, content: key }],
      warnings: [],
    }),
  };
}

describe("the css modules scope", () => {
  const { classScope: scope } = cssModules();

  it("is a class scope extension", () => {
    expect(cssModules().key).toBe("css-modules");
    expect(cssModules().kind).toBe("class-scope");
    expect(scope.name).toBe("module");
  });

  it("names its stylesheet, its links and its lookup", () => {
    expect(scope.stylesheetFileName("Button", "scss")).toBe(
      "Button.module.scss",
    );
    expect(scope.importSpecifier("Button", "scss")).toBe(
      "./Button.module.scss",
    );
    expect(scope.links).toEqual([
      { kind: "scoped-block", block: "module" },
      { kind: "binding", form: "default", name: "styles" },
    ]);
    expect(scope.lookup("styles", "button")).toBe("styles['button']");
  });

  it("is read through the first of its links a target declares", () => {
    expect(classScopeLinkFor(scope, { binding: ["separate-file"] })).toEqual({
      kind: "binding",
      form: "default",
      name: "styles",
    });
    expect(
      classScopeLinkFor(scope, {
        binding: ["separate-file"],
        scopedBlocks: {
          module: {
            placements: ["in-file"],
            attribute: "module",
            binding: "$style",
          },
        },
      }),
    ).toEqual({ kind: "scoped-block", attribute: "module", binding: "$style" });
    expect(classScopeLinkFor(scope, undefined)).toBeUndefined();
    expect(classScopeLinkFor(GLOBAL_CLASS_SCOPE, undefined)).toEqual({
      kind: "stylesheet",
    });
  });

  it.each<[NamedStyling, string]>([
    [{}, "Button.css"],
    [{ classScope: "global", language: "scss" }, "Button.scss"],
    [{ classScope: "module" }, "Button.module.css"],
    [{ classScope: "module", language: "scss" }, "Button.module.scss"],
    [{ classScope: "module", language: "less" }, "Button.module.less"],
  ])("names the stylesheet for %j", (styling, expected) => {
    expect(stylesheetFileName("Button", stylingOf(styling))).toBe(expected);
    expect(stylesheetFiles("Button", ".a {}", stylingOf(styling))[0].path).toBe(
      expected,
    );
  });
});

describe("the css modules extension beside a stylesheet language extension", () => {
  it("names the stylesheet in the language the build writes", () => {
    const styled: Template = [
      {
        type: "element",
        tag: "div",
        attributes: { class: "box", style: { color: "red" } },
      },
    ];
    const target: TargetExtension = {
      ...fakeTarget("one", { module: ["separate-file"] }),
      render: (component, options): ProcessResult => ({
        files: stylesheetFiles(component.name, ".box {}", options.styling),
        warnings: [],
      }),
    };
    for (const [extensions, path] of [
      [[cssModules()], "Component.module.css"],
      [[cssModules(), less()], "Component.module.less"],
      [[less(), cssModules()], "Component.module.less"],
    ] as const) {
      expect(
        processTemplate(styled, {
          extensions: [target, ...extensions],
          styling: { placement: "separate-file" },
        }).files[0].path,
      ).toBe(path);
    }
    expect(
      processTemplate(styled, {
        extensions: [target, cssModules()],
        styling: { placement: "separate-file", language: "scss" },
      }).files[0].path,
    ).toBe("Component.module.scss");
  });
});

describe("the classes a module scope makes local", () => {
  const scope = scopeOf(card, { classScope: "module" });

  it("reads them from the rules the component emits", () => {
    expect([...scope.scopedClasses].sort()).toEqual([
      "card",
      "card--elevated",
      "card--large",
      "card--wide",
      "card__body",
      "card__media",
      "is-muted",
      "is-open",
    ]);
  });

  it("leaves every other class a plain string", () => {
    // A utility, a class with no rule, a class only `:global()` names, the
    // text of an attribute selector's value and a number in a media query.
    for (const className of [
      "p-4",
      "shadow-lg",
      "card--flat",
      "theme-dark",
      "b",
      "5rem",
      "tone",
    ]) {
      expect(scope.reference(className)).toBeUndefined();
    }
  });

  it("reads every class in bracket form", () => {
    expect(scope.reference("card")).toBe("styles['card']");
    expect(scope.reference("card--large")).toBe("styles['card--large']");
    expect(scope.reference("is-open", "$style")).toBe("$style['is-open']");
    expect(classLookup("styles", "card__body")).toBe("styles['card__body']");
    expect(classLookup("styles", "it's")).toBe("styles[`it's`]");
  });

  it("names the stylesheet file, its specifier and the import statement", () => {
    expect(scope.stylesheetFile).toBe("Card.module.css");
    expect(scope.importSpecifier).toBe("./Card.module.css");
    expect(scope.binding).toEqual({
      kind: "binding",
      form: "default",
      name: "styles",
    });
    expect(scope.importStatement(true)).toBe(
      "import styles from './Card.module.css';",
    );
    expect(scope.importStatement(false)).toBe("import './Card.module.css';");
  });

  it("scopes nothing under the global scope", () => {
    const global = scopeOf(card, {});
    expect(global.scopedClasses.size).toBe(0);
    expect(global.reference("card")).toBeUndefined();
    expect(global.stylesheetFile).toBe("Card.css");
    expect(global.binding).toBeUndefined();
    expect(global.importStatement(true)).toBe("import './Card.css';");
  });

  it("resolves a name joined to its parent in a nested stylesheet", () => {
    const nested = scopeOf(
      {
        type: "component",
        name: "Chip",
        style:
          "// a note about file.scss\n.chip { &--selected { color: red; } &__icon, .chip__label { margin: 0; } @media print { &.is-printed { display: none; } } }\n.w-1\\/2 { width: 50%; }",
        children: [],
      },
      { classScope: "module", language: "scss" },
    );
    expect([...nested.scopedClasses].sort()).toEqual([
      "chip",
      "chip--selected",
      "chip__icon",
      "chip__label",
      "is-printed",
      "w-1/2",
    ]);
    expect(nested.reference("w-1/2")).toBe("styles['w-1/2']");
  });

  it("leaves out a parent rule that builds to no rule of its own", () => {
    // `.box { &--wide { ... } }` compiles to `.box--wide` alone.
    const scope = scopeOf(
      {
        type: "component",
        name: "Box",
        style: ".box { &--wide { width: 100%; } .box__inner { margin: 0; } }",
        children: [],
      },
      { classScope: "module", language: "scss" },
    );
    expect([...scope.scopedClasses].sort()).toEqual([
      "box",
      "box--wide",
      "box__inner",
    ]);
    const alone = scopeOf(
      {
        type: "component",
        name: "Box",
        style: ".box { &--wide { width: 100%; } }",
        children: [],
      },
      { classScope: "module", language: "scss" },
    );
    expect([...alone.scopedClasses]).toEqual(["box--wide"]);
  });

  it("reads both :global forms, :local and a @scope prelude", () => {
    const scope = scopeOf(
      {
        type: "component",
        name: "Menu",
        style: [
          ":global .a .b { color: red; }",
          ":global(.c) .d { color: red; }",
          ".e :global .f :local .g { color: red; }",
          ":local(.h) .i { color: red; }",
          "@scope (.root) to (.limit) { .j { color: red; } }",
          "@scope (:global(.outer)) { .k { color: red; } }",
        ].join("\n"),
        children: [],
      },
      { classScope: "module" },
    );
    expect([...scope.scopedClasses].sort()).toEqual([
      "d",
      "e",
      "g",
      "h",
      "i",
      "j",
      "k",
      "limit",
      "root",
    ]);
    expect(scope.reference("a")).toBeUndefined();
    expect(scope.reference("outer")).toBeUndefined();
  });
});

describe("the classes a module scope reads from a rule of statements", () => {
  const applied: Template = {
    type: "component",
    name: "Chip",
    children: [
      {
        type: "element",
        tag: "span",
        attributes: {
          class: ["chip"],
          style: {
            "@apply px-2": true,
            "&.is-on": { "@apply font-bold": true },
            "&.is-off": { "@extend .muted": true },
          },
        },
      },
    ],
  };

  it("counts a rule holding only a statement a build expands", () => {
    // A statement is something its rule builds to, unless the stylesheet's
    // language says it writes nothing: `@extend` is Sass's, so it is read
    // as silent in scss and as any other statement in css.
    expect([
      ...scopeOf(applied, { classScope: "module", language: "scss" })
        .scopedClasses,
    ]).toEqual(["chip", "is-on"]);
    expect([
      ...scopeOf(applied, { classScope: "module" }).scopedClasses,
    ]).toEqual(["chip", "is-on", "is-off"]);
  });
});

describe("the classes a module scope reads from emitted scss", () => {
  const include = (style: object): Template => ({
    type: "component",
    name: "Inc",
    style: "@mixin body { color: red; @content; }",
    children: [
      {
        type: "element",
        tag: "div",
        attributes: { class: ["inc"], style: style as never },
      },
    ],
  });
  const scss = { classScope: "module", language: "scss" } as const;

  /** The component's scss as emitted, compiled, as a consumer's build does. */
  function compiled(template: Template): string {
    const component = normalizeTemplate(template, "Component");
    const plan = planTargets(
      component.children,
      "separate-file",
      undefined,
      component.selectorClasses,
      component.name,
    );
    return sass.compileString(
      collectCss(component, plan, "separate-file", "scss"),
    ).css;
  }

  it.each([
    ["an include alone", { "@include body": true }],
    ["an include under :hover", { ":hover": { "@include body": true } }],
    ["an include with a content block", { "@include body": { margin: 0 } }],
  ])("scopes the class of a node styled through %s", (_label, style) => {
    const template = include(style);
    const scope = scopeOf(template, scss);
    expect(scope.reference("inc")).toBe("styles['inc']");
    // End to end: the class the lookup reads is defined once Sass has run.
    expect(compiled(template)).toMatch(/\.inc(:hover)? \{/);
  });

  it("scopes only classes the compiled stylesheet is certain to define", () => {
    const template: Template = {
      type: "component",
      name: "Tones",
      style: [
        "$tones: (red, blue);",
        "@mixin unused { .in-mixin { color: red; } }",
        "@mixin used { .from-mixin { color: red; } }",
        "@each $tone in $tones { .s--#{$tone} { color: $tone; } .each-static { margin: 0; } }",
        "@if false { .never { color: red; } }",
        ".tones { @include used; &--#{nth($tones, 1)} { color: red; } &.is-on { color: blue; } }",
        ".plain { color: red; }",
      ].join("\n"),
      children: [],
    };
    const scope = scopeOf(template, scss);
    expect([...scope.scopedClasses].sort()).toEqual([
      "is-on",
      "plain",
      "tones",
    ]);
    const css = compiled(template);
    for (const className of scope.scopedClasses) {
      expect(css).toContain(`.${className}`);
    }
    // What the engine cannot know stays a plain string, never a lookup.
    for (const className of ["in-mixin", "never", "s--red", "each-static"]) {
      expect(scope.reference(className)).toBeUndefined();
    }
    expect(css).not.toContain(".in-mixin");
    expect(css).not.toContain(".never");
  });

  it("reads the flat css a less stylesheet compiles to", () => {
    const scope = scopeOf(
      {
        type: "component",
        name: "Row",
        children: [
          {
            type: "element",
            tag: "div",
            attributes: {
              class: "row",
              style: { color: "red", "&.is-on": { color: "blue" } },
            },
          },
        ],
      },
      { classScope: "module", language: "less" },
    );
    expect([...scope.scopedClasses].sort()).toEqual(["is-on", "row"]);
    expect(scope.stylesheetFile).toBe("Row.module.less");
  });
});

describe("a class scope description of another form", () => {
  // A scope whose stylesheet is a script module with one export per class:
  // the description alone says how it is named, linked and read.
  const typed: ClassScope = {
    name: "typed",
    links: [{ kind: "binding", form: "namespace", name: "classes" }],
    stylesheetFileName: (name) => `${name}.css.ts`,
    importSpecifier: (name) => `./${name}.css`,
    lookup: (binding, className) =>
      `${binding}.${className.replace(/-+(\w)/g, (_match, letter: string) => letter.toUpperCase())}`,
    scopedClasses: () => new Set(["card", "card--large"]),
  };

  it("resolves through the description", () => {
    const scope = scopeOf(card, { classScope: typed });
    expect(scope.stylesheetFile).toBe("Card.css.ts");
    expect(scope.link).toBe("binding");
    expect(scope.styleBlock).toBeUndefined();
    expect(scope.reference("card--large")).toBe("classes.cardLarge");
    expect(scope.reference("p-4")).toBeUndefined();
    expect(scope.importStatement(true)).toBe(
      "import * as classes from './Card.css';",
    );
    expect(
      stylesheetFiles("Card", "", stylingOf({ classScope: typed }))[0].path,
    ).toBe("Card.css.ts");
  });
});

describe("class scope support", () => {
  const styled: Template = [
    {
      type: "element",
      tag: "div",
      attributes: { class: "box", style: { color: "red" } },
    },
  ];

  it("rejects the module scope on the html target", () => {
    expect(() =>
      process(styled, {
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).toThrowError(
      new TemplateError(
        "The 'html' target does not support the 'module' class scope",
      ),
    );
  });

  it("rejects the module scope on a target that declares no placement for it", () => {
    expect(() =>
      process(styled, {
        extensions: [fakeTarget("plain")],
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).toThrowError(
      "The 'plain' target does not support the 'module' class scope",
    );
  });

  it.each(["inline", "in-file"] as const)(
    "rejects the module scope under a placement the target does not list: %s",
    (placement) => {
      expect(() =>
        process(styled, {
          extensions: [fakeTarget("one", { module: ["separate-file"] })],
          styling: { classScope: "module", placement },
        }),
      ).toThrowError(
        `The 'one' target supports the 'module' class scope only with the 'separate-file' stylesheet placement; received '${placement}'`,
      );
    },
  );

  it("lists every placement the target supports", () => {
    expect(() =>
      process(styled, {
        extensions: [
          fakeTarget("two", { module: ["in-file", "separate-file"] }),
        ],
        styling: { classScope: "module", placement: "inline" },
      }),
    ).toThrowError(
      "The 'two' target supports the 'module' class scope only with the 'in-file' and 'separate-file' stylesheet placements; received 'inline'",
    );
  });

  it("rejects the module scope beside an unlinked stylesheet", () => {
    expect(() =>
      process(styled, {
        extensions: [fakeTarget("one", { module: ["separate-file"] })],
        styling: {
          classScope: "module",
          placement: "separate-file",
          stylesheetLink: "none",
        },
      }),
    ).toThrowError(
      "The 'one' target supports the 'module' class scope only with the 'component' stylesheet link; received 'none'",
    );
  });

  it("rejects the module scope beside classes computed at run time", () => {
    // A minimal styling extension in runtime mode, standing in for
    // bem({ mode: 'runtime' }) without a cross-package dependency.
    const runtimeStyling: StylingExtension = {
      key: "bem",
      kind: "styling",
      classKind: "semantic",
      runtime: {
        importSource: "use-bem",
        elementSeparator: "__",
        modifierSeparator: "--",
        call: () => ({
          block: "box",
          declaresBlock: true,
          elementName: undefined,
          staticModifiers: [],
          conditionalModifiers: [],
          contributedClasses: ["box"],
          foldedConditionalClasses: [],
        }),
      },
      contributeClasses: () => ["box"],
    };
    const options = {
      extensions: [
        fakeTarget("one", { module: ["separate-file"] }),
        runtimeStyling,
      ],
    };
    expect(() =>
      process(styled, {
        ...options,
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).toThrowError(
      "The 'one' target does not support the 'module' class scope beside classes computed at run time (by the 'bem' extension)",
    );
    expect(() =>
      process(styled, {
        ...options,
        styling: { placement: "separate-file" },
      }),
    ).not.toThrow();
  });

  it("accepts the module scope where the target lists the placement", () => {
    const result = process(styled, {
      extensions: [fakeTarget("one", { module: ["separate-file"] })],
      styling: { classScope: "module", placement: "separate-file" },
    });
    expect(result.files[0].path).toBe("Component.one");
    expect(result.warnings).toEqual([]);
  });

  it("accepts the global scope everywhere", () => {
    expect(
      process(styled, { styling: { classScope: "global" } }).files[0].path,
    ).toBe("Component.html");
  });

  it("reserves the import binding in a scripted target under the module scope", () => {
    const withStylesProp: Template = {
      type: "component",
      name: "Box",
      props: { styles: { type: "string" } },
      children: [{ type: "element", tag: "div" }],
    };
    const target = fakeTarget("one", { module: ["separate-file"] });
    expect(() =>
      process(withStylesProp, {
        extensions: [target],
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).toThrowError(
      "The prop 'styles' takes the name of the binding the component reads its classes from under the 'module' class scope",
    );
    expect(() =>
      process(withStylesProp, { extensions: [target] }),
    ).not.toThrow();
  });

  it.each([
    [
      "a script declaration",
      { script: "const styles = 1;" },
      "script declares",
    ],
    [
      "a script declaration of the style block name",
      { script: "function $style() {}" },
      "script declares '$style'",
    ],
    [
      "an import binding",
      { imports: ["import styles from './theme';"] },
      "imports declare",
    ],
    [
      "a declaration among the imports",
      { imports: ["let styles = 0;"] },
      "imports declare",
    ],
    [
      "the target's own script override",
      { extensions: { one: { script: "let styles;" } } },
      "script declares",
    ],
  ])("rejects %s that takes a binding name", (_label, parts, message) => {
    const template = {
      type: "component",
      name: "Box",
      children: [{ type: "element", tag: "div" }],
      ...parts,
    } as Template;
    const target = fakeTarget("one", { module: ["separate-file"] });
    expect(() =>
      process(template, {
        extensions: [target],
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).toThrowError(message);
    expect(() => process(template, { extensions: [target] })).not.toThrow();
  });
});

describe("class scope warnings", () => {
  const warningsOf = (template: Template, styling: NamedStyling): string[] =>
    collectClassScopeWarnings(
      normalizeTemplate(template, "Component"),
      stylingOf(styling),
    ).map((warning) => warning.message);

  const template: Template = {
    type: "component",
    name: "Card",
    style: "@keyframes card-in { from { opacity: 0; } }",
    children: [
      {
        type: "element",
        tag: "article",
        attributes: {
          class: "card",
          style: {
            animation: "card-in 200ms ease-out, 1s linear infinite fade",
            ".theme-dark &": { color: "white" },
            ":global(.theme-light) &": { color: "black" },
            "#app &": { margin: 0 },
            "&.is-open": { animationName: "none" },
            "&.card--busy": { animation: "var(--spin) 1s" },
          },
        },
        conditionalAttributes: [
          { condition: "open", attributes: { class: "is-open" } },
        ],
        extensions: { react: { attributes: { class: "card card--busy" } } },
      },
    ],
  };

  it("says nothing under the global scope", () => {
    expect(warningsOf(template, {})).toEqual([]);
  });

  it("names a class no node carries, an id and an animation with no keyframes", () => {
    const warnings = warningsOf(template, { classScope: "module" });
    expect(warnings).toHaveLength(3);
    expect(warnings[0]).toContain(
      "The class 'theme-dark' is named by the stylesheet of 'Card' and carried by none of its nodes",
    );
    expect(warnings[0]).toContain("':global(.theme-dark)'");
    expect(warnings[1]).toContain("The id 'app' is named by a selector");
    expect(warnings[2]).toContain(
      "The animation 'fade' has no @keyframes in the stylesheet of 'Card'",
    );
  });

  it("leaves animation names unchecked where Sass passes through", () => {
    const warnings = warningsOf(template, {
      classScope: "module",
      language: "scss",
    });
    expect(warnings).toHaveLength(2);
    expect(warnings.join("\n")).not.toContain("animation");
  });

  it("names a class only a selector the engine cannot read could define", () => {
    const template: Template = {
      type: "component",
      name: "Swatch",
      style: [
        "@each $tone in (red, blue) { .swatch--#{$tone} { color: $tone; } }",
        "@mixin on { .is-on { color: red; } }",
        ".swatch { color: black; }",
      ].join("\n"),
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { class: "swatch swatch--red u-pad" },
          conditionalAttributes: [
            { condition: "on", attributes: { class: "is-on" } },
          ],
        },
      ],
    };
    const warnings = warningsOf(template, {
      classScope: "module",
      language: "scss",
    });
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain(
      "The class 'swatch--red' may be defined by '.swatch--#{...}' in the stylesheet of 'Swatch', a selector with Sass interpolation",
    );
    expect(warnings[0]).toContain("written as a plain string");
    expect(warnings[0]).toContain("':global(.swatch--red)'");
    expect(warnings[1]).toContain(
      "The class 'is-on' may be defined by '.is-on' in the stylesheet of 'Swatch', a selector inside a @mixin",
    );
  });

  it("names a string literal in a class expression that is a scoped class", () => {
    const template: Template = {
      type: "component",
      name: "Card",
      children: [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: ["card", { $expression: "open ? 'card--open u-x' : tone" }],
            style: { color: "red", "&.card--open": { color: "blue" } },
          },
          conditionalAttributes: [
            { condition: "open", attributes: { class: "card--open" } },
          ],
        },
      ],
    };
    const warnings = collectClassScopeWarnings(
      normalizeTemplate(template, "Component"),
      stylingOf({ classScope: "module" }),
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0].nodePath).toBe("children[0].attributes.class");
    expect(warnings[0].message).toContain(
      "A class expression here yields 'card--open' as plain text",
    );
    expect(warnings[0].message).toContain("':global(.card--open)'");
    expect(warnings[0].message).toContain("conditionalAttributes");
  });

  it("reaches the processing result", () => {
    const target = fakeTarget("one", { module: ["separate-file"] });
    const result = process(template, {
      extensions: [target],
      styling: { classScope: "module", placement: "separate-file" },
    });
    expect(result.warnings.map((warning) => warning.message)).toEqual(
      warningsOf(template, { classScope: "module" }),
    );
  });
});

describe("naming tokens under the module scope", () => {
  const naming = createNamingExtension(
    {
      key: "naming",
      component: "component",
      part: "part",
      modifiers: "modifiers",
      states: "states",
    },
    {
      component: (name) => name,
      part: (componentClass, part) => `${componentClass}-${part}`,
      modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
      state: (_baseClass, state) => `is-${state}`,
      separators: { part: "-", modifier: "--" },
    },
  );
  const tabs: Template = {
    type: "component",
    name: "Tabs",
    props: { open: { type: "boolean" } },
    children: [
      {
        type: "element",
        tag: "div",
        naming: { modifiers: ["solid"] },
        variants: [{ condition: "open", state: "open" }],
        attributes: {
          style: {
            display: "flex",
            "&:--modifier(solid)": { gap: "0" },
            "&:--state(open) > :--part(tab)": { color: "red" },
            ":--part(tab)": { margin: "0" },
          },
        },
        children: [{ type: "element", tag: "button", naming: { part: "tab" } }],
      },
    ],
  };

  const built = () => {
    const { component } = applyStylingExtensions(
      normalizeTemplate(tabs, "Tabs"),
      [naming],
    );
    const resolved = stylingOf({ classScope: "module" });
    const plan = planTargets(
      component.children,
      resolved.placement,
      undefined,
      component.selectorClasses,
      component.name,
    );
    return { component, plan, resolved };
  };

  it("writes the tokens as classes in the module's stylesheet", () => {
    const { component, plan, resolved } = built();
    expect(collectCss(component, plan, resolved.placement, resolved)).toBe(
      [
        ".Tabs {\n  display: flex;\n}",
        ".Tabs--solid {\n  gap: 0;\n}",
        ":where(.Tabs).is-open > .Tabs-tab {\n  color: red;\n}",
        ".Tabs-tab {\n  margin: 0;\n}",
      ].join("\n\n"),
    );
  });

  it("makes every class a token names one of the module's", () => {
    const { component, plan, resolved } = built();
    expect(
      [...resolveClassScope(component, plan, resolved).scopedClasses].sort(),
    ).toEqual(["Tabs", "Tabs--solid", "Tabs-tab", "is-open"]);
  });

  it("builds under the module scope", () => {
    expect(() =>
      process(tabs, {
        extensions: [fakeTarget("one", { module: ["separate-file"] }), naming],
        styling: { classScope: "module", placement: "separate-file" },
      }),
    ).not.toThrow();
  });
});
