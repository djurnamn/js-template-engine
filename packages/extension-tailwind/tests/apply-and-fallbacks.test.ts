import { createRequire } from "node:module";

import {
  collectCss,
  createNamingExtension,
  planTargets,
  process,
  type StylingExtension,
  type TargetExtension,
} from "@js-template-engine/core";
import type {
  ElementNode,
  NestedSelectorBlock,
  NestedStyleObject,
  ProcessingOptions,
  Template,
} from "@js-template-engine/types";
import { cssModules } from "@js-template-engine/extension-css-modules";
import { less as lessExtension } from "@js-template-engine/extension-less";
import { beforeAll, describe, expect, it } from "vitest";

import {
  loadTailwindCompiler,
  type TailwindCompiler,
} from "../src/compiler/load-tailwind-compiler";
import {
  selectsElementItself,
  splitUnconvertedStyle,
} from "../src/conversion/fallbacks";
import { tailwind, type TailwindOptions } from "../src/tailwind-extension";
import {
  plausibleProperties,
  UNSUPPORTED_ROOTS_WITH_PROPERTIES,
} from "../src/conversion/unsupported-utilities";
import {
  compareStylesheets,
  compileWithTailwind,
  winningValues,
} from "./support/real-tailwind";

/** The Sass core compiles with, which this package does not depend on. */
const coreRequire = createRequire(
  createRequire(import.meta.url).resolve("@js-template-engine/core"),
);
const compileScss = (source: string): string =>
  (
    coreRequire("sass") as { compileString(source: string): { css: string } }
  ).compileString(source).css;

/*
 * The outputs that leave work to a Tailwind build - `output: 'apply'` and
 * the fallbacks of `output: 'styles'` and `convertStyles` - with their
 * errors, and the `@apply` stylesheets compiled by the installed
 * tailwindcss against what `output: 'styles'` converts the same utilities
 * to.
 */

/** A naming extension in miniature: `btn`, `btn--modifier`, `is-state`. */
const naming: StylingExtension = createNamingExtension(
  {
    key: "naming",
    component: "component",
    part: "part",
    modifiers: "modifiers",
  },
  {
    component: (name) => name,
    part: (componentClass, part) => `${componentClass}__${part}`,
    modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
    state: (_baseClass, state) => `is-${state}`,
    separators: { part: "__", modifier: "--" },
  },
);

/**
 * A scripted target in miniature: the markup's classes on one line, and the
 * component's stylesheet as a file of its own or, for a target that
 * compiles its documents' style blocks, in the document.
 */
function target(compilesInDocumentStyles = false): TargetExtension {
  return {
    key: compilesInDocumentStyles ? "documents" : "scripted",
    kind: "target",
    compilesInDocumentStyles,
    render(component, options) {
      const { placement } = options.styling;
      const plan = planTargets(
        component.children,
        placement,
        undefined,
        component.selectorClasses,
        component.name,
      );
      const root = component.children[0] as ElementNode;
      const classes = [
        JSON.stringify(root.attributes?.class ?? []),
        ...(root.conditionalAttributes ?? []).map(
          (entry) =>
            `${entry.condition} ? ${JSON.stringify(entry.attributes.class)}`,
        ),
      ].join("\n");
      return {
        files: [
          { path: "markup", content: classes },
          {
            path: "stylesheet",
            content: collectCss(component, plan, placement, options.styling),
          },
        ],
        warnings: [],
      };
    },
  };
}

function button(
  classes: string,
  arms: { large?: string; open?: string } = {},
  style?: ElementNode["attributes"],
): Template {
  return {
    type: "component",
    name: "Button",
    props: { size: { type: "string" }, open: { type: "boolean" } },
    children: [
      {
        type: "element",
        tag: "button",
        naming: { component: "btn" },
        ...(style === undefined ? {} : { attributes: style }),
        extensions: { tailwind: { classes } },
        variants: [
          ...(arms.large === undefined
            ? []
            : [
                {
                  prop: "size",
                  values: {
                    large: {
                      extensions: { tailwind: { classes: arms.large } },
                    },
                  },
                },
              ]),
          ...(arms.open === undefined
            ? []
            : [
                {
                  condition: "open",
                  state: "open",
                  extensions: { tailwind: { classes: arms.open } },
                },
              ]),
        ],
      },
    ],
  };
}

function build(
  template: Template,
  options: TailwindOptions,
  named: ProcessingOptions["styling"] & {
    classScope?: "global" | "module";
  } = { placement: "separate-file" },
  scripted: TargetExtension | "html" = target(),
) {
  // A language or a class scope an extension brings is named here as a
  // kit's configuration names it, and passed as that extension.
  const { classScope, language, ...styling } = named;
  const result = process(template, {
    extensions: [
      naming,
      tailwind(options),
      ...(scripted === "html" ? [] : [scripted]),
      ...(language === "less" ? [lessExtension()] : []),
      ...(classScope === "module" ? [cssModules()] : []),
    ],
    styling: {
      ...styling,
      ...(language === undefined || language === "less" ? {} : { language }),
    },
  });
  const file = (path: string): string =>
    result.files.find((entry) => entry.path === path)?.content ?? "";
  return {
    markup: file("markup"),
    stylesheet: file("stylesheet"),
    html: result.files[0].content,
    warnings: result.warnings.map((warning) => warning.message),
  };
}

describe("output: 'apply'", () => {
  it("writes a node's utilities as one @apply statement in the rule of its class", () => {
    const { markup, stylesheet, warnings } = build(
      button("group px-4 py-2 hover:bg-blue-700 md:p-6 px-4"),
      { output: "apply" },
    );
    expect(stylesheet).toBe(
      '.btn {\n  @apply px-4 py-2 hover:bg-blue-700 md:p-6;\n}\n\n@reference "tailwindcss";',
    );
    expect(markup).toBe('["btn","group"]');
    expect(warnings).toEqual([]);
  });

  it("keeps variants, the important modifier and arbitrary values inside the statement", () => {
    expect(
      build(
        button(
          "p-[3px]! !m-0 [&>svg]:size-4 data-[state=open]:bg-(--tone) w-[calc(100%-2rem)] content-['a;b'] not-a-utility",
        ),
        { output: "apply" },
      ).stylesheet,
    ).toContain(
      "  @apply p-[3px]! !m-0 [&>svg]:size-4 data-[state=open]:bg-(--tone) w-[calc(100%-2rem)] content-['a;b'] not-a-utility;\n",
    );
  });

  it("writes the authored declarations as a second rule, after the rule holding the statement", () => {
    expect(
      build(
        button(
          "px-4",
          {},
          {
            style: { color: "red", ":hover": { color: "blue" } },
          },
        ),
        { output: "apply" },
      ).stylesheet,
    ).toBe(
      '.btn {\n  @apply px-4;\n}\n\n:is(.btn, .btn) {\n  color: red;\n}\n\n.btn:hover {\n  color: blue;\n}\n\n@reference "tailwindcss";',
    );
  });

  it("warns where Tailwind orders two utilities of one statement against their declared order", () => {
    const { warnings, stylesheet } = build(button("px-4 p-2 hover:m-1 m-2"), {
      output: "apply",
    });
    expect(stylesheet).toContain("@apply px-4 p-2 hover:m-1 m-2;");
    expect(warnings).toEqual([
      "Tailwind orders the utilities of an @apply statement by property, as it orders a class list, not as they are declared: 'p-2' is declared after 'px-4' (padding), and Tailwind writes 'px-4' after it, so 'px-4' applies. Remove the utility that is meant to be overridden; output: 'styles' without a compiler applies the later one instead",
    ]);
    expect(build(button("p-2 px-4"), { output: "apply" }).warnings).toEqual([]);
  });

  it("writes an arm's utilities in the rule of the arm's class, and its markers as classes", () => {
    const { markup, stylesheet } = build(
      button("px-4", { large: "px-8 text-lg", open: "peer ring-2" }),
      { output: "apply" },
    );
    expect(stylesheet).toBe(
      [
        ".btn {\n  @apply px-4;\n}",
        ".btn--large {\n  @apply px-8 text-lg;\n}",
        ":where(.btn).is-open {\n  @apply ring-2;\n}",
        '@reference "tailwindcss";',
      ].join("\n\n"),
    );
    expect(markup).toBe(
      '["btn"]\nsize === \'large\' ? ["btn--large"]\nopen ? ["is-open","peer"]',
    );
  });

  it("marks a node without a class, and an arm without one, as under styles", () => {
    const classless: Template = [
      {
        type: "element",
        tag: "p",
        extensions: { tailwind: { classes: "p-2" } },
      },
    ];
    expect(build(classless, { output: "apply" }).stylesheet).toContain(
      '[data-jte-node~="Component-0"] {\n  @apply p-2;\n}',
    );
    const arm: Template = {
      type: "component",
      name: "Probe",
      props: { open: { type: "boolean" } },
      children: [
        {
          type: "element",
          tag: "p",
          variants: [
            {
              condition: "open",
              extensions: { tailwind: { classes: "p-2" } },
            },
          ],
        },
      ],
    };
    expect(build(arm, { output: "apply" }).stylesheet).toContain(
      '[data-jte-probe-0="Probe"] {\n  @apply p-2;\n}',
    );
    expect(build(arm, { output: "styles" }).stylesheet).toContain(
      '[data-jte-probe-0="Probe"] {\n  padding: 0.5rem;\n}',
    );
  });

  it("names the stylesheet the statements resolve against, once, or none", () => {
    const template = button("px-4", { large: "px-8" });
    expect(
      build(template, { output: "apply", reference: "../styles/app.css" })
        .stylesheet,
    ).toMatch(/\n\n@reference "\.\.\/styles\/app\.css";$/);
    expect(
      build(template, { output: "apply", reference: false }).stylesheet,
    ).not.toContain("@reference");
    expect(build(button(""), { output: "apply" }).stylesheet).toBe("");
  });

  it("leaves the reference outside a cascade layer and the statements inside", () => {
    expect(
      build(
        button("px-4"),
        { output: "apply" },
        {
          placement: "separate-file",
          layer: { name: "components" },
        },
      ).stylesheet,
    ).toBe(
      '@layer components {\n  .btn {\n    @apply px-4;\n  }\n}\n\n@reference "tailwindcss";',
    );
  });

  it.each([
    [
      "scss",
      ".btn {\n  @apply px-4 @md:p-2;\n}\n\n:where(.btn).is-open {\n  @apply ring-2;\n}",
    ],
    [
      "less",
      '.btn {\n  @apply ~"px-4 @md:p-2";\n}\n\n:where(.btn).is-open {\n  @apply ~"ring-2";\n}',
    ],
  ] as const)("writes the statements under %s", (language, expected) => {
    expect(
      build(
        button("px-4 @md:p-2", { open: "ring-2" }),
        { output: "apply" },
        {
          placement: "separate-file",
          language,
        },
      ).stylesheet,
    ).toBe(`${expected}\n\n@reference "tailwindcss";`);
  });

  it("writes the statements under native nesting", () => {
    expect(
      build(
        button("px-4", { open: "ring-2" }),
        { output: "apply" },
        {
          placement: "separate-file",
          nesting: "native",
        },
      ).stylesheet,
    ).toBe(
      '.btn {\n  @apply px-4;\n}\n\n:where(.btn).is-open {\n  @apply ring-2;\n}\n\n@reference "tailwindcss";',
    );
  });

  it("takes the in-file placement of a target that compiles its style blocks", () => {
    expect(
      build(
        button("px-4"),
        { output: "apply" },
        { placement: "in-file" },
        target(true),
      ).stylesheet,
    ).toContain("@apply px-4;");
  });

  it.each([
    [
      "the html target",
      { placement: "in-file" as const },
      "html" as const,
      /the html target's output passes through no build/,
    ],
    [
      "the inline placement",
      { placement: "inline" as const },
      target(),
      /the 'inline' stylesheet placement has no stylesheet a build reads/,
    ],
    [
      "an in-file stylesheet in a target's script",
      { placement: "in-file" as const },
      target(),
      /the 'scripted' target writes an 'in-file' stylesheet into the component's script/,
    ],
    [
      "the module class scope",
      { placement: "separate-file" as const, classScope: "module" as const },
      {
        ...target(),
        stylesheetLinks: { binding: ["separate-file"] },
      } as TargetExtension,
      /under the 'module' class scope that build would expand the variants that name another class/,
    ],
  ])("fails for %s", (_name, styling, scripted, message) => {
    expect(() =>
      build(button("px-4"), { output: "apply" }, styling, scripted),
    ).toThrow(message);
    // A component with no utilities writes no statement, so nothing fails.
    expect(() =>
      build(button(""), { output: "apply" }, styling, scripted),
    ).not.toThrow();
  });

  it("reports a utility that would end the statement", () => {
    expect(() => build(button("px-4 [--x:a;b]"), { output: "apply" })).toThrow(
      /Cannot write Tailwind utility '\[--x:a;b\]' in an @apply statement/,
    );
  });

  it("rejects options it cannot honor when the extension is created", () => {
    expect(() => tailwind({ output: "apply", convertStyles: true })).toThrow(
      /asks for both directions at once/,
    );
    expect(() => tailwind({ output: "inline" as never })).toThrow(
      "tailwind({ output }) takes 'classes', 'styles', 'apply'; received \"inline\"",
    );
    expect(() => tailwind({ reference: 'a"b' })).toThrow(
      /tailwind\({ reference }\) takes the stylesheet/,
    );
    expect(() => tailwind({ reference: "" })).toThrow(/reference/);
    expect(() => tailwind({ unconvertible: "drop" as never })).toThrow(
      /unconvertible/,
    );
    expect(() => tailwind({ unconvertedStyles: "drop" as never })).toThrow(
      /unconvertedStyles/,
    );
  });
});

describe("unconvertible under output: 'styles'", () => {
  const template = button("group px-4 float-left has-[:checked]:underline", {
    large: "px-8 nth-3:italic",
  });

  it("is an error by default, as without the option", () => {
    const failure = (options: TailwindOptions): string => {
      try {
        build(template, options, undefined, "html");
        return "";
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(failure({ output: "styles" })).toContain(
      "Cannot convert Tailwind utility 'float-left'",
    );
    expect(failure({ output: "styles", unconvertible: "error" })).toBe(
      failure({ output: "styles" }),
    );
  });

  it("keeps the utilities that do not convert as classes, an arm's on its condition, with one warning", () => {
    const { markup, stylesheet, warnings } = build(template, {
      output: "styles",
      unconvertible: "keep-class",
    });
    expect(markup).toBe(
      '["btn","group","float-left","has-[:checked]:underline"]\nsize === \'large\' ? ["btn--large","nth-3:italic"]',
    );
    expect(stylesheet).toBe(
      ".btn {\n  padding-inline: 1rem;\n}\n\n.btn--large {\n  padding-inline: 2rem;\n}",
    );
    expect(warnings).toEqual([
      "Tailwind utilities with no CSS conversion stay classes (unconvertible: 'keep-class'): 'float-left', 'has-[:checked]:underline', 'nth-3:italic'. The component needs a Tailwind build that generates them; every other utility is converted to CSS",
    ]);
  });

  it("keeps them for the html target too, which needs no build for the rest", () => {
    const { html, warnings } = build(
      template,
      { output: "styles", unconvertible: "keep-class" },
      undefined,
      "html",
    );
    expect(html).toContain(
      'class="btn group float-left has-[:checked]:underline"',
    );
    expect(html).toContain('class="btn--large nth-3:italic"');
    expect(warnings).toHaveLength(1);
  });

  it("writes them as an @apply statement ahead of the converted declarations, with one warning", () => {
    const { markup, stylesheet, warnings } = build(template, {
      output: "styles",
      unconvertible: "apply",
    });
    expect(markup).toBe('["btn","group"]\nsize === \'large\' ? ["btn--large"]');
    expect(stylesheet).toBe(
      [
        ".btn {\n  @apply float-left has-[:checked]:underline;\n  padding-inline: 1rem;\n}",
        ".btn--large {\n  @apply nth-3:italic;\n  padding-inline: 2rem;\n}",
        '@reference "tailwindcss";',
      ].join("\n\n"),
    );
    expect(warnings).toEqual([
      "Tailwind utilities with no CSS conversion are written as @apply statements (unconvertible: 'apply'): 'float-left', 'has-[:checked]:underline', 'nth-3:italic'. The component's stylesheet needs a Tailwind build that resolves them; every other utility is converted to CSS",
    ]);
  });

  it("writes no reference, and warns of nothing, when every utility converts", () => {
    for (const unconvertible of ["keep-class", "apply"] as const) {
      const { stylesheet, warnings } = build(button("px-4 shadow-md"), {
        output: "styles",
        unconvertible,
      });
      expect(stylesheet).not.toContain("@reference");
      expect(stylesheet).toContain("@property --tw-shadow");
      expect(warnings).toEqual([]);
      expect(stylesheet).toBe(
        build(button("px-4 shadow-md"), { output: "styles" }).stylesheet,
      );
    }
  });

  it("fails where an @apply fallback is taken and no build resolves it", () => {
    expect(() =>
      build(
        template,
        { output: "styles", unconvertible: "apply" },
        undefined,
        "html",
      ),
    ).toThrow(/the html target's output passes through no build/);
    expect(() =>
      build(
        button("px-4"),
        { output: "styles", unconvertible: "apply" },
        undefined,
        "html",
      ),
    ).not.toThrow();
  });

  it.each(["keep-class", "apply"] as const)(
    "is an error under %s where a fallback utility and a converted one can set the same value",
    (unconvertible) => {
      const message = (classes: string, large?: string): string => {
        try {
          build(button(classes, { large }), {
            output: "styles",
            unconvertible,
          });
          return "";
        } catch (error) {
          return (error as Error).message;
        }
      };
      // The same property, on one node.
      expect(message("bg-white has-[:checked]:bg-blue-500")).toMatch(
        /Tailwind utility 'has-\[:checked\]:bg-blue-500' of the node .* sets 'background-color', and 'bg-white' of the node converts to a declaration of 'background-color'/,
      );
      // A shorthand and its longhand, across a nested key and an arm.
      expect(message("hover:px-4", "nth-3:pl-2")).toMatch(
        /'nth-3:pl-2' of the variant arm for 'size === 'large'' .* sets 'padding-left', and 'hover:px-4' of the node converts to a declaration of 'padding-inline' under/,
      );
      // Different properties do not interact.
      expect(message("bg-white has-[:checked]:underline")).toBe("");
      // A utility outside the subset is read by the property its name
      // plausibly sets, against the converted declarations of that family.
      expect(message("m-0 ms-2")).toMatch(
        /Tailwind utility 'ms-2' of the node .*: by its name it sets 'margin-inline', and 'm-0' of the node converts to a declaration of 'margin'/,
      );
      expect(message("pl-2", "nth-3:pe-4")).toMatch(
        /'nth-3:pe-4' of the variant arm .* by its name it sets 'padding-inline', and 'pl-2' of the node/,
      );
      expect(message("block", "float-left")).toBe("");
      expect(message("p-2 ms-2 origin-top text-shadow-lg")).toBe("");
    },
  );

  it("names in the warning a kept utility whose properties are not known", () => {
    const { warnings } = build(button("p-2 app-shell float-left"), {
      output: "styles",
      unconvertible: "keep-class",
    });
    expect(warnings).toEqual([
      "Tailwind utilities with no CSS conversion stay classes (unconvertible: 'keep-class'): 'app-shell', 'float-left'. The component needs a Tailwind build that generates them; every other utility is converted to CSS. Not checked against the converted declarations, since what they set is not known: 'app-shell'; where one of them sets a property a converted utility of its element sets, which of the two applies is not decided by the template",
    ]);
  });

  it("names a property for every root and static family outside the subset", () => {
    const { roots, staticFamilies, rootProperties, staticFamilyProperties } =
      UNSUPPORTED_ROOTS_WITH_PROPERTIES;
    expect([...rootProperties].sort()).toEqual([...roots].sort());
    expect([...staticFamilyProperties].sort()).toEqual(
      [...staticFamilies].sort(),
    );
    expect(plausibleProperties("ms-2")).toEqual(["margin-inline"]);
    expect(plausibleProperties("-ms-2")).toEqual(["margin-inline"]);
    expect(plausibleProperties("border-collapse")).toEqual(["border-collapse"]);
    expect(plausibleProperties("@container/main")).toEqual(["container"]);
    expect(plausibleProperties("placeholder-red-500")).toEqual([]);
    expect(plausibleProperties("app-shell")).toBeUndefined();
  });

  it("does not compare utilities of arms that cannot hold together", () => {
    const template: Template = {
      type: "component",
      name: "Button",
      props: { size: { type: "string" } },
      children: [
        {
          type: "element",
          tag: "button",
          naming: { component: "btn" },
          variants: [
            {
              prop: "size",
              values: {
                small: { extensions: { tailwind: { classes: "nth-3:p-1" } } },
                large: { extensions: { tailwind: { classes: "p-4" } } },
              },
            },
          ],
        },
      ],
    };
    expect(
      build(template, { output: "styles", unconvertible: "keep-class" }).markup,
    ).toContain('["btn--small","nth-3:p-1"]');
  });

  it("is ignored under the other outputs", () => {
    expect(
      build(template, { output: "classes", unconvertible: "apply" }).stylesheet,
    ).toBe("");
    expect(
      build(template, { output: "apply", unconvertible: "keep-class" }).markup,
    ).toBe('["btn","group"]\nsize === \'large\' ? ["btn--large"]');
  });
});

describe("unconvertible with a compiler", () => {
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({
      themeCss: "@theme { --color-primary: #123456; }",
    });
  });

  it("keeps or applies only what the installed Tailwind does not know", () => {
    const template = button("bg-primary has-[:checked]:underline app-shell", {
      large: "nope:px-8",
    });
    const kept = build(template, {
      output: "styles",
      compiler,
      unconvertible: "keep-class",
    });
    expect(kept.markup).toBe(
      '["btn","app-shell"]\nsize === \'large\' ? ["btn--large","nope:px-8"]',
    );
    expect(kept.stylesheet).toContain(
      "background-color: var(--color-primary);",
    );
    expect(kept.stylesheet).toContain(":has(:is(:checked))");
    expect(kept.warnings).toEqual([
      expect.stringContaining(
        "stay classes (unconvertible: 'keep-class'): 'app-shell', 'nope:px-8'.",
      ),
    ]);
    const applied = build(template, {
      output: "styles",
      compiler,
      unconvertible: "apply",
    });
    expect(applied.stylesheet).toContain(".btn {\n  @apply app-shell;\n");
    expect(applied.stylesheet).toContain(
      ".btn--large {\n  @apply nope:px-8;\n}",
    );
    expect(applied.stylesheet).toContain('@reference "tailwindcss";');
  });

  it("is an error where a class it keeps and a converted utility can set the same value", () => {
    expect(() =>
      build(button("p-2 nope:p-4"), {
        output: "styles",
        compiler,
        unconvertible: "keep-class",
      }),
    ).toThrow(/Cannot keep Tailwind utility 'nope:p-4' of the node as a class/);
  });
});

describe("unconvertedStyles under convertStyles", () => {
  const styled = (
    style: NestedStyleObject,
    large?: NestedSelectorBlock,
    classes = "",
  ): Template => ({
    type: "component",
    name: "Button",
    props: { size: { type: "string" } },
    children: [
      {
        type: "element",
        tag: "button",
        naming: { component: "btn" },
        attributes: { style },
        extensions: { tailwind: { classes } },
        ...(large === undefined
          ? {}
          : {
              variants: [{ prop: "size", values: { large: { style: large } } }],
            }),
      },
    ],
  });
  const keep: TailwindOptions = {
    convertStyles: true,
    unconvertedStyles: "keep-style",
  };

  it("is an error by default, as without the option", () => {
    const failure = (options: TailwindOptions): string => {
      try {
        build(styled({ color: "red", "& .icon": { margin: "0" } }), options);
        return "";
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(failure({ convertStyles: true })).toContain("& .icon");
    expect(failure({ convertStyles: true, unconvertedStyles: "error" })).toBe(
      failure({ convertStyles: true }),
    );
  });

  it("keeps a nested key with no variant as a rule of the class, with a warning", () => {
    const { markup, stylesheet, warnings } = build(
      styled({
        padding: "1rem",
        ":hover": { color: "red" },
        "& .icon": { margin: "0" },
      }),
      keep,
    );
    expect(markup).toBe('["btn","p-4","hover:text-[red]"]');
    expect(stylesheet).toBe(".btn .icon {\n  margin: 0;\n}");
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toMatch(
      /^convertStyles keeps as stylesheet rules what has no utility form \(unconvertedStyles: 'keep-style'\): '& \.icon'\. /,
    );
  });

  it("warns once for a component, listing what every node kept", () => {
    const template: Template = {
      type: "component",
      name: "List",
      children: [
        {
          type: "element",
          tag: "ul",
          naming: { component: "list" },
          attributes: { style: { margin: "0", "& > li": { margin: "0" } } },
          children: [
            {
              type: "element",
              tag: "li",
              naming: { component: "item" },
              attributes: {
                style: { padding: "0", "& + &": { marginTop: "1rem" } },
              },
            },
          ],
        },
      ],
    };
    const { warnings } = build(template, keep);
    expect(warnings).toEqual([expect.any(String)]);
    expect(warnings[0]).toContain(
      "(unconvertedStyles: 'keep-style'): '& > li', '& + &'. They stay rules of their node's own class",
    );
  });

  it("keeps only the entries of a convertible block that have no utility form", () => {
    const { markup, stylesheet, warnings } = build(
      styled({
        ":hover": { color: "red", "& > svg": { opacity: "1" } },
        "@apply app-shell": true,
      }),
      keep,
    );
    expect(markup).toBe('["btn","hover:text-[red]"]');
    expect(stylesheet).toBe(
      ".btn {\n  @apply app-shell;\n}\n\n.btn:hover > svg {\n  opacity: 1;\n}",
    );
    expect(warnings[0]).toContain(
      "'& > svg' under ':hover', '@apply app-shell'",
    );
  });

  it("keeps what an arm's style cannot convert as the rule of the arm's class", () => {
    const { markup, stylesheet } = build(
      styled(
        { padding: "1rem" },
        { fontSize: "1.125rem", "& .icon": { margin: "0" } },
      ),
      keep,
    );
    expect(markup).toBe(
      '["btn","p-4"]\nsize === \'large\' ? ["btn--large","text-[1.125rem]"]',
    );
    expect(stylesheet).toBe(".btn--large .icon {\n  margin: 0;\n}");
  });

  it("is an error where a kept rule and a converted declaration can set the same value", () => {
    expect(() =>
      build(styled({ padding: "1rem", "& + &": { paddingLeft: "0" } }), keep),
    ).toThrow(
      /Cannot keep 'padding-left' under '& \+ &' of the node's style as a stylesheet rule: it has no utility form, and 'padding' of the node's style converts to a utility that can set the same value/,
    );
    // Against an arm's converted style, and against an authored utility.
    expect(() =>
      build(styled({ "& + &": { marginTop: "0" } }, { margin: "1rem" }), keep),
    ).toThrow(
      /'margin' of the style of the variant arm for 'size === 'large''/,
    );
    expect(() =>
      build(
        styled({ "& + &": { marginTop: "0" } }, undefined, "hover:m-2"),
        keep,
      ),
    ).toThrow(/the utility 'hover:m-2' authored on the node sets 'margin'/);
  });

  describe("a kept rule naming a class of the component's own", () => {
    const card = (
      rootStyle: NestedStyleObject,
      icon: Partial<ElementNode> = {},
    ): Template => ({
      type: "component",
      name: "Card",
      props: { size: { type: "'medium' | 'large'", default: "medium" } },
      children: [
        {
          type: "element",
          tag: "div",
          attributes: { style: { padding: "1rem", ...rootStyle } },
          variants: [
            {
              prop: "size",
              values: { large: { style: { padding: "1.5rem" } } },
            },
          ],
          children: [
            {
              type: "element",
              tag: "span",
              naming: { part: "icon" },
              ...icon,
            },
          ],
        },
      ],
    });
    const warningsOf = (template: Template): string[] =>
      process(template, {
        extensions: [tailwind(keep)],
      }).warnings.map((warning) => warning.message);

    it("warns where the utility output writes the class on no element", () => {
      const warnings = warningsOf(
        card(
          { "& .icon": { color: "red" } },
          {
            attributes: {
              style: { width: "1rem", ".card--large &": { height: "2rem" } },
            },
          },
        ),
      );
      expect(warnings).toHaveLength(2);
      expect(warnings[1]).toBe(
        "unconvertedStyles: 'keep-style' kept rules naming a class of the component Card that the utility styling writes on no element, so they match nothing: '& .icon' names '.icon', '.card--large &' names '.card--large'. Write the style on the element it styles, as a variant of that node, or write the class in the node's class attribute",
      );
    });

    it("passes a class from outside the component silently", () => {
      const warnings = warningsOf(card({ ".dark &": { color: "white" } }));
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^convertStyles keeps as stylesheet rules/);
    });

    it("passes a class the output writes silently", () => {
      const warnings = warningsOf(
        card(
          { "& .icon": { color: "red" } },
          { attributes: { class: "icon" } },
        ),
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^convertStyles keeps as stylesheet rules/);
    });

    it("passes a class a naming extension in the build writes", () => {
      const { warnings } = build(
        card({ "& .Card__icon": { color: "red" } }),
        keep,
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^convertStyles keeps as stylesheet rules/);
    });

    it("passes a class a class expression can write when the component runs", () => {
      const template: Template = {
        type: "component",
        name: "Panel",
        props: { open: { type: "boolean" } },
        children: [
          {
            type: "element",
            tag: "div",
            naming: { states: ["open"] },
            attributes: {
              class: [{ $expression: "open ? 'is-open' : ''" }],
              style: {
                padding: "1rem",
                "&.is-open": { scrollSnapStop: "always" },
              },
            },
          },
        ],
      };
      const warnings = warningsOf(template);
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^convertStyles keeps as stylesheet rules/);
    });

    it("passes a class spelled from a name set elsewhere", () => {
      const warnings = warningsOf(
        card(
          { "& .card__icon--dragging": { color: "red" } },
          {
            naming: { part: "icon", setElsewhere: { modifiers: ["dragging"] } },
          },
        ),
      );
      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toMatch(/^convertStyles keeps as stylesheet rules/);
    });
  });

  it("changes nothing for a style that converts whole", () => {
    const template = styled(
      { padding: "1rem", ":hover": { color: "red" } },
      {
        padding: "2rem",
      },
    );
    expect(build(template, keep)).toEqual(
      build(template, { convertStyles: true }),
    );
  });
});

describe("what a kept rule styles", () => {
  it.each([
    [[], true],
    [[":hover"], true],
    [["@media print", "&:nth-child(2)"], true],
    [["& + &"], true],
    [[".theme &"], true],
    [["&[data-state=open]"], true],
    [["& > .icon"], false],
    [["& .icon"], false],
    [[":hover", "& > svg"], false],
    [[".icon"], false],
    [["& .a, &.b"], true],
    [["&:is(.a, .b) > [title='x > y']"], false],
  ] as const)("%j is the element itself: %s", (keyPath, expected) => {
    expect(selectsElementItself(keyPath)).toBe(expected);
  });
});

describe("telling the part of a style with no utility form", () => {
  const failure = (probe: NestedStyleObject): string | undefined =>
    JSON.stringify(probe).includes(".icon") ? "no variant" : undefined;

  it("keeps a declaration, a whole block, or the entries of a block", () => {
    expect(
      splitUnconvertedStyle(
        {
          color: "red",
          "& .icon": { margin: "0" },
          ":hover": { color: "blue", "& > .icon": { opacity: "1" } },
          width: { $expression: "width" },
        },
        failure,
      ),
    ).toEqual({
      convertible: {
        color: "red",
        ":hover": { color: "blue" },
        width: { $expression: "width" },
      },
      kept: {
        "& .icon": { margin: "0" },
        ":hover": { "& > .icon": { opacity: "1" } },
      },
      entries: [
        { keyPath: [], key: "& .icon", reason: "no variant" },
        { keyPath: [":hover"], key: "& > .icon", reason: "no variant" },
      ],
    });
  });

  it("returns a style that converts whole as it is", () => {
    expect(splitUnconvertedStyle({ color: "red" }, () => undefined)).toEqual({
      convertible: { color: "red" },
      kept: undefined,
      entries: [],
    });
  });
});

describe("@apply stylesheets compiled by the installed tailwindcss", () => {
  const THEME = [
    '@import "tailwindcss";',
    "@custom-variant dark (&:where(.dark, .dark *));",
    "@theme {",
    "  --color-primary: oklch(0.5 0.2 250);",
    "  --color-primary-foreground: #fafafa;",
    "}",
  ].join("\n");
  let compiler: TailwindCompiler;
  beforeAll(async () => {
    compiler = await loadTailwindCompiler({ themeCss: THEME });
  });

  const CLASS_LISTS = [
    ["btn"],
    ["btn", "btn--large"],
    ["btn", "is-open"],
    ["btn", "btn--large", "is-open"],
  ].flatMap((classes) => [classes, [...classes, "dark"]]);

  /**
   * The same component built with `output: 'styles'` through the compiler
   * and with `output: 'apply'`, the latter compiled by Tailwind itself.
   */
  async function bothBuilds(
    template: Template,
    styling: ProcessingOptions["styling"] = { placement: "separate-file" },
  ): Promise<{ converted: string; applied: string; compiled: string }> {
    const converted = build(template, { output: "styles", compiler }, styling);
    const applied = build(
      template,
      { output: "apply", reference: "./theme.css" },
      styling,
    );
    return {
      converted: converted.stylesheet,
      applied: applied.stylesheet,
      compiled: await compileWithTailwind(applied.stylesheet, {
        "./theme.css": THEME,
      }),
    };
  }

  it.each([
    [
      "plain utilities, variants, arbitrary values and the important modifier",
      button(
        "inline-flex px-4 py-2 p-[3px]! rounded-md text-sm/6 hover:underline focus-visible:outline-2 md:p-6 lg:hover:px-8 w-[calc(100%-2rem)]",
      ),
    ],
    [
      "theme tokens, and dark under the custom variant of the theme",
      button(
        "bg-primary text-primary-foreground hover:bg-primary/90 dark:bg-black dark:hover:bg-primary border border-primary/20",
      ),
    ],
    [
      "utilities the built-in table does not convert",
      button(
        "has-[:checked]:bg-primary [&>svg]:size-4 space-x-2 transition-colors data-[state=open]:opacity-50 shadow-md ring-1 ring-primary",
      ),
    ],
    [
      "utilities on variant arms, overriding the node",
      button("px-4 py-2 text-sm bg-primary shadow-sm dark:bg-black", {
        large: "px-8 py-3 text-lg hover:shadow-lg",
        open: "bg-black ring-2 dark:ring-primary md:px-10",
      }),
    ],
  ])("declare what the compiler converts: %s", async (_name, template) => {
    const { converted, compiled } = await bothBuilds(template);
    expect(compiled).not.toContain("@apply");
    expect(compiled).not.toContain("@reference");
    expect(compiled.length).toBeGreaterThan(100);
    expect(
      compareStylesheets(converted, compiled, CLASS_LISTS, compiler.themeCss()),
    ).toEqual([]);
  });

  it("are told apart from a stylesheet that declares something else", async () => {
    const { compiled } = await bothBuilds(
      button("px-4 bg-primary dark:bg-black", { large: "px-8" }),
    );
    const other = build(
      button("px-4 bg-primary dark:bg-white", { large: "px-6" }),
      { output: "styles", compiler },
    ).stylesheet;
    const differences = compareStylesheets(
      other,
      compiled,
      CLASS_LISTS,
      compiler.themeCss(),
    );
    expect(differences).toContain(
      ".btn.btn--large [] padding-left: expected 1.5rem, actual 2rem",
    );
    expect(
      differences.some((difference) =>
        difference.startsWith(".btn.dark [] background-color: expected "),
      ),
    ).toBe(true);
    expect(
      differences.filter((difference) => difference.startsWith(".btn []")),
    ).toEqual([]);
  });

  it("let an authored declaration win over the base, responsive and dark utilities of its property, never over a pseudo-class variant", async () => {
    const template = button(
      "p-2 md:p-6 dark:p-8 hover:p-10 bg-primary md:hover:bg-black",
      {},
      { style: { padding: "1px", backgroundColor: "red" } },
    );
    const { applied, converted, compiled } = await bothBuilds(template);
    expect(applied).toBe(
      [
        ".btn {\n  @apply p-2 md:p-6 dark:p-8 hover:p-10 bg-primary md:hover:bg-black;\n}",
        ":is(.btn, .btn) {\n  padding: 1px;\n  background-color: red;\n}",
        '@reference "./theme.css";',
      ].join("\n\n"),
    );
    const MD = "@media (width >= 48rem)";
    const paddingTop = (css: string, classes: string[], world: string[]) =>
      winningValues(css, classes, world, compiler.themeCss())["padding-top"];
    // After Tailwind's expansion the authored rule is the later one.
    expect(paddingTop(compiled, ["btn"], [])).toBe("1px");
    expect(paddingTop(compiled, ["btn"], [MD])).toBe("1px");
    expect(paddingTop(compiled, ["btn", "dark"], [])).toBe("1px");
    expect(paddingTop(compiled, ["btn", "dark"], [MD])).toBe("1px");
    // A pseudo-class variant is the more specific rule.
    expect(paddingTop(compiled, ["btn"], [":hover"])).toBe("2.5rem");
    expect(paddingTop(compiled, ["btn"], [MD, ":hover"])).toBe("2.5rem");
    expect(
      winningValues(compiled, ["btn"], [MD, ":hover"])["background-color"],
    ).toBe("#000000");
    expect(winningValues(compiled, ["btn"], [MD])["background-color"]).toBe(
      "red",
    );
    // Under output: 'styles' the converted blocks follow the authored
    // declaration, so a responsive or dark utility wins there.
    expect(paddingTop(converted, ["btn"], [])).toBe("1px");
    expect(paddingTop(converted, ["btn"], [MD])).toBe("1.5rem");
    expect(paddingTop(converted, ["btn", "dark"], [])).toBe("2rem");
    expect(paddingTop(converted, ["btn"], [":hover"])).toBe("2.5rem");
  });

  it("put the authored declarations after the expansion under native nesting and a layer too", async () => {
    const template = button("p-2 md:p-6", {}, { style: { padding: "1px" } });
    for (const styling of [
      { placement: "separate-file", nesting: "native" },
      { placement: "separate-file", layer: { name: "kit" } },
      { placement: "separate-file", language: "scss" },
    ] as const) {
      const { applied } = await bothBuilds(template, styling);
      const css = styling.language === "scss" ? compileScss(applied) : applied;
      const compiled = await compileWithTailwind(css, { "./theme.css": THEME });
      for (const world of [[], ["@media (width >= 48rem)"]]) {
        expect(winningValues(compiled, ["btn"], world)["padding-top"]).toBe(
          "1px",
        );
      }
    }
  });

  it("declare the same beside authored declarations, which follow the statement", async () => {
    const template = button(
      "px-4 py-2 bg-primary hover:bg-black",
      {},
      {
        style: { paddingBlock: "1px", backgroundColor: "red" },
      },
    );
    const { converted, applied, compiled } = await bothBuilds(template);
    expect(applied).toContain(
      "  @apply px-4 py-2 bg-primary hover:bg-black;\n}\n\n:is(.btn, .btn) {\n  padding-block: 1px;\n  background-color: red;\n}",
    );
    expect(
      compareStylesheets(converted, compiled, CLASS_LISTS, compiler.themeCss()),
    ).toEqual([]);
  });

  it.each([
    ["a cascade layer", { placement: "separate-file", layer: { name: "kit" } }],
    ["native nesting", { placement: "separate-file", nesting: "native" }],
  ] as const)("declare the same under %s", async (_name, styling) => {
    const template = button("px-4 bg-primary hover:underline", {
      large: "px-8",
      open: "ring-2 dark:bg-black",
    });
    const { converted, compiled } = await bothBuilds(template, styling);
    expect(
      compareStylesheets(converted, compiled, CLASS_LISTS, compiler.themeCss()),
    ).toEqual([]);
  });

  it("pass through Sass and Less unchanged for Tailwind to compile after them", async () => {
    const sass = coreRequire("sass") as {
      compileString(source: string): { css: string };
    };
    const less = createRequire(
      createRequire(import.meta.url).resolve(
        "@js-template-engine/extension-less",
      ),
    )("less") as {
      render(source: string): Promise<{ css: string }>;
    };
    const template = button(
      "px-4 bg-primary hover:underline w-[calc(100%-2rem)]",
      {
        open: "ring-2 @md:p-2",
      },
    );
    const css = build(template, { output: "apply", reference: "./theme.css" });
    const expected = await compileWithTailwind(css.stylesheet, {
      "./theme.css": THEME,
    });
    const scss = build(
      template,
      { output: "apply", reference: "./theme.css" },
      { placement: "separate-file", language: "scss" },
    ).stylesheet;
    const lessSource = build(
      template,
      { output: "apply", reference: "./theme.css" },
      { placement: "separate-file", language: "less" },
    ).stylesheet;
    for (const preprocessed of [
      sass.compileString(scss).css,
      (await less.render(lessSource)).css,
    ]) {
      expect(preprocessed).toContain('@reference "./theme.css";');
      expect(preprocessed).toContain("@apply ring-2 @md:p-2;");
      expect(
        compareStylesheets(
          expected,
          await compileWithTailwind(preprocessed, { "./theme.css": THEME }),
          CLASS_LISTS,
          compiler.themeCss(),
        ),
      ).toEqual([]);
    }
  });

  it("resolve an 'apply' fallback beside the table's converted declarations", async () => {
    const template = button("px-4 py-2 has-[:checked]:underline float-left");
    const applied = build(template, {
      output: "styles",
      unconvertible: "apply",
    }).stylesheet;
    const compiled = await compileWithTailwind(applied);
    const whole = await compileWithTailwind(
      build(template, { output: "apply" }).stylesheet,
    );
    expect(compareStylesheets(whole, compiled, [["btn"]])).toEqual([]);
  });

  it("fail in the Tailwind build, not in the engine, for a class Tailwind does not know", async () => {
    const { stylesheet } = build(button("px-4 not-a-utility"), {
      output: "apply",
    });
    await expect(compileWithTailwind(stylesheet)).rejects.toThrow(
      /Cannot apply unknown utility class `not-a-utility`/,
    );
  });
});
