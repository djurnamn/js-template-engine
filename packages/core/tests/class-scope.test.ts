import type {
  ClassScope,
  ClassScopeExtension,
  ProcessResult,
  Template,
  TargetStylesheetLinks,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import type { TargetExtension } from "../src/extension";
import {
  classListExpression,
  classRuns,
  classScopeLinkFor,
  classesCarriedTogether,
  GLOBAL_CLASS_SCOPE,
  referencesClass,
  resolveClassScope,
  resolvedClassScopeOf,
  stylesheetClassNames,
  stylesheetFileName,
  unescapeCssIdentifier,
} from "../src/html/class-scope";
import { collectCss, stylesheetFiles } from "../src/html/styles";
import { CSS_WRITER } from "../src/html/writers/css";
import { planTargets } from "../src/html/targeting";
import { normalizeTemplate } from "../src/normalize";
import { process } from "../src/process";

/** The lookup of a scope that reads each class in bracket form. */
const classLookup = (binding: string, className: string): string =>
  `${binding}['${className}']`;

/**
 * A class scope that renames classes, read through a `local` style block
 * where a target writes one and through a default import otherwise.
 */
const LOCAL: ClassScope = {
  name: "local",
  links: [
    { kind: "scoped-block", block: "local" },
    { kind: "binding", form: "default", name: "classes" },
  ],
  stylesheetFileName: (name, fileExtension) => `${name}.local.${fileExtension}`,
  importSpecifier: (name, fileExtension) => `./${name}.local.${fileExtension}`,
  lookup: classLookup,
  scopedClasses: (stylesheet) => stylesheetClassNames(stylesheet.source),
};

const local: ClassScopeExtension = {
  key: "local",
  kind: "class-scope",
  classScope: LOCAL,
};

function fakeTarget(
  key: string,
  stylesheetLinks?: TargetStylesheetLinks,
): TargetExtension {
  return {
    key,
    kind: "target",
    ...(stylesheetLinks === undefined ? {} : { stylesheetLinks }),
    render: (component): ProcessResult => ({
      files: [{ path: `${component.name}.${key}`, content: key }],
      warnings: [],
    }),
  };
}

const styled: Template = [
  {
    type: "element",
    tag: "div",
    attributes: {
      class: "box",
      style: { color: "red", ":global(.dark) &": { color: "white" } },
    },
  },
];

describe("the global class scope", () => {
  it("names a stylesheet after its component and links it plainly", () => {
    expect(GLOBAL_CLASS_SCOPE.name).toBe("global");
    expect(GLOBAL_CLASS_SCOPE.links).toEqual([]);
    expect(GLOBAL_CLASS_SCOPE.stylesheetFileName("Button", "css")).toBe(
      "Button.css",
    );
    expect(classScopeLinkFor(GLOBAL_CLASS_SCOPE, undefined)).toEqual({
      kind: "stylesheet",
    });
    expect(resolvedClassScopeOf(undefined).scope).toBe(GLOBAL_CLASS_SCOPE);
    expect(stylesheetFileName("Button", {})).toBe("Button.css");
    expect(stylesheetFileName("Button", { language: "scss" })).toBe(
      "Button.scss",
    );
    expect(stylesheetFiles("Button", ".a {}", {})[0].path).toBe("Button.css");
  });

  it("scopes nothing", () => {
    const component = normalizeTemplate(styled, "Box");
    const plan = planTargets(component.children, "separate-file");
    const scope = resolveClassScope(component, plan, {
      placement: "separate-file",
    });
    expect(scope.scopedClasses.size).toBe(0);
    expect(scope.reference("box")).toBeUndefined();
    expect(scope.stylesheetFile).toBe("Box.css");
    expect(scope.link).toBe("stylesheet");
    expect(scope.binding).toBeUndefined();
    expect(scope.importStatement(true)).toBe("import './Box.css';");
  });

  it("unwraps :global() and :local(), which nothing reads", () => {
    const component = normalizeTemplate(
      [
        {
          type: "element",
          tag: "div",
          attributes: {
            class: "box",
            style: {
              ":global(.dark) &": { color: "white" },
              "&:local(.is-on)": { color: "blue" },
              ":global .theme &": { color: "gray" },
              "@media print": { ":global(.print) &": { color: "black" } },
            },
          },
        },
      ],
      "Box",
    );
    const plan = planTargets(component.children, "separate-file");
    expect(collectCss(component, plan, "separate-file")).toBe(
      [
        ".dark .box {\n  color: white;\n}",
        ".box.is-on {\n  color: blue;\n}",
        ".theme .box {\n  color: gray;\n}",
        "@media print {\n  .print .box {\n    color: black;\n  }\n}",
      ].join("\n\n"),
    );
  });

  it("leaves the wrappers under a scope that renames classes", () => {
    const component = normalizeTemplate(styled, "Box");
    const plan = planTargets(component.children, "separate-file");
    expect(
      collectCss(component, plan, "separate-file", {
        writer: CSS_WRITER,
        classScope: {
          scope: LOCAL,
          link: { kind: "binding", form: "default", name: "classes" },
        },
      }),
    ).toContain(":global(.dark) .box {");
  });
});

describe("a class scope extension", () => {
  it("is not a styling option", () => {
    expect(() =>
      process(styled, { styling: { classScope: "module" } as never }),
    ).toThrowError(
      "'styling.classScope' is not a styling option; a class scope is an extension passed in 'extensions', such as cssModules() from '@js-template-engine/extension-css-modules' for CSS Modules. Got the string 'module'",
    );
  });

  it("is passed at most once", () => {
    expect(() =>
      process(styled, { extensions: [local, { ...local, key: "other" }] }),
    ).toThrowError(
      "At most one class scope extension may be passed per process() call; received: local, other",
    );
  });

  it("is rejected on the html target, and on a target that declares none of its links", () => {
    expect(() =>
      process(styled, {
        extensions: [local],
        styling: { placement: "separate-file" },
      }),
    ).toThrowError(
      "The 'html' target does not support the 'local' class scope",
    );
    expect(() =>
      process(styled, {
        extensions: [fakeTarget("plain"), local],
        styling: { placement: "separate-file" },
      }),
    ).toThrowError(
      "The 'plain' target does not support the 'local' class scope",
    );
  });

  it("is read through the first of its links the target declares, under the placements listed for it", () => {
    const blocks = fakeTarget("blocks", {
      binding: ["separate-file"],
      scopedBlocks: {
        local: {
          placements: ["in-file", "separate-file"],
          attribute: "local",
          binding: "$local",
        },
      },
    });
    expect(() =>
      process(styled, {
        extensions: [blocks, local],
        styling: { placement: "inline" },
      }),
    ).toThrowError(
      "The 'blocks' target supports the 'local' class scope only with the 'in-file' and 'separate-file' stylesheet placements; received 'inline'",
    );
    expect(
      process(styled, {
        extensions: [blocks, local],
        styling: { placement: "in-file" },
      }).files[0].path,
    ).toBe("Component.blocks");
    const imports = fakeTarget("imports", { binding: ["separate-file"] });
    expect(() =>
      process(styled, {
        extensions: [imports, local],
        styling: { placement: "in-file" },
      }),
    ).toThrowError(
      "The 'imports' target supports the 'local' class scope only with the 'separate-file' stylesheet placement; received 'in-file'",
    );
  });

  it("reserves its binding and the binding of each scoped block a target writes for it", () => {
    const template = (name: string): Template => ({
      type: "component",
      name: "Box",
      props: { [name]: { type: "string" } },
      children: [{ type: "element", tag: "div" }],
    });
    const blocks = fakeTarget("blocks", {
      scopedBlocks: {
        local: {
          placements: ["separate-file"],
          attribute: "local",
          binding: "$local",
        },
      },
    });
    const options = {
      extensions: [blocks, local],
      styling: { placement: "separate-file" as const },
    };
    expect(() => process(template("classes"), options)).toThrowError(
      "The prop 'classes' takes the name of the binding the component reads its classes from under the 'local' class scope",
    );
    expect(() => process(template("$local"), options)).toThrowError(
      "the binding the component reads its classes from under the 'local' class scope",
    );
    expect(() =>
      process(template("classes"), { extensions: [blocks] }),
    ).not.toThrow();
  });
});

describe("class list expressions", () => {
  const reference = (name: string): string | undefined =>
    name.startsWith("card") ? classLookup("styles", name) : undefined;

  it("splits a list into referenced classes and plain runs", () => {
    expect(classRuns(["card", "p-4", "m-2", "card--large"], reference)).toEqual(
      [
        { kind: "reference", expression: "styles['card']" },
        { kind: "plain", text: "p-4 m-2" },
        { kind: "reference", expression: "styles['card--large']" },
      ],
    );
    expect(referencesClass(["p-4"], reference)).toBe(false);
    expect(referencesClass(["p-4", "card"], reference)).toBe(true);
  });

  it("writes a plain list as the string literal it is", () => {
    expect(classListExpression(["p-4", "m-2"], reference)).toBe("'p-4 m-2'");
    expect(
      classListExpression(["p-4"], reference, { leadingSpace: true }),
    ).toBe("' p-4'");
  });

  it("joins referenced classes to the plain text around them", () => {
    expect(classListExpression(["card"], reference)).toBe("styles['card']");
    expect(classListExpression(["card", "p-4"], reference)).toBe(
      "styles['card'] + ' p-4'",
    );
    expect(classListExpression(["p-4", "card", "m-2"], reference)).toBe(
      "'p-4 ' + styles['card'] + ' m-2'",
    );
    expect(classListExpression(["card", "card--large"], reference)).toBe(
      "styles['card'] + ' ' + styles['card--large']",
    );
    expect(
      classListExpression(["card--large", "p-4"], reference, {
        leadingSpace: true,
      }),
    ).toBe("' ' + styles['card--large'] + ' p-4'");
  });
});

describe("stylesheetClassNames", () => {
  it("reads an escaped class as the name it stands for", () => {
    expect([
      ...stylesheetClassNames(
        ".sm\\:p-4 { padding: 1rem; } .\\31 0 { color: red; } .x\\b2 y { color: blue; } .a\\31 .b { color: green; }",
      ),
    ]).toEqual(["sm:p-4", "10", "x²y", "a1", "b"]);
    expect(unescapeCssIdentifier("\\1D4B3 x")).toBe("𝒳x");
  });
});

describe("classesCarriedTogether", () => {
  it("tells exclusive arms apart only where the conditions prove it", () => {
    const together = classesCarriedTogether(
      normalizeTemplate(
        {
          type: "component",
          name: "Tag",
          children: [
            {
              type: "element",
              tag: "span",
              attributes: { class: "tag" },
              conditionalAttributes: [
                { condition: "tone === 'a'", attributes: { class: "tag--a" } },
                { condition: "tone === 'b'", attributes: { class: "tag--b" } },
                {
                  condition: "force || tone === 'c'",
                  attributes: { class: "tag--c" },
                },
                {
                  condition: "force || tone === 'd'",
                  attributes: { class: "tag--d" },
                },
              ],
              children: [
                {
                  type: "element",
                  tag: "i",
                  attributes: { class: "tag__icon" },
                },
              ],
            },
          ],
        },
        "Tag",
      ),
    );
    expect(together("tag", "tag--a")).toBe(true);
    expect(together("tag--a", "tag--b")).toBe(false);
    expect(together("tag--c", "tag--d")).toBe(true);
    expect(together("tag--a", "tag--c")).toBe(true);
    expect(together("tag", "tag__icon")).toBe(false);
    // A class no node carries is set from outside, and can meet any other.
    expect(together("tag__icon", "is-open")).toBe(true);
  });

  it("reads a negation and a parenthesised comparison, and nothing looser", () => {
    const entry = (condition: string, name: string) => ({
      condition,
      attributes: { class: name },
    });
    const together = classesCarriedTogether(
      normalizeTemplate(
        [
          {
            type: "element",
            tag: "span",
            attributes: { class: "tag" },
            conditionalAttributes: [
              entry("open", "tag--open"),
              entry("!(open)", "tag--closed"),
              entry("!busy", "tag--idle"),
              entry("(tone === 'a')", "tag--a"),
              entry("'b' === tone", "tag--b"),
              entry("tone !== 'a'", "tag--not-a"),
              entry("size === 'a'", "tag--size-a"),
              entry("open || busy", "tag--either"),
              entry("open ? tone === 'a' : true", "tag--ternary"),
            ],
          },
        ],
        "Tag",
      ),
    );
    // Proven exclusive.
    expect(together("tag--open", "tag--closed")).toBe(false);
    expect(together("tag--a", "tag--b")).toBe(false);
    expect(together("tag--a", "tag--not-a")).toBe(false);
    // Not proven, so taken to meet.
    expect(together("tag--closed", "tag--idle")).toBe(true);
    expect(together("tag--b", "tag--not-a")).toBe(true);
    expect(together("tag--a", "tag--size-a")).toBe(true);
    expect(together("tag--either", "tag--open")).toBe(true);
    expect(together("tag--either", "tag--closed")).toBe(true);
    expect(together("tag--ternary", "tag--b")).toBe(true);
  });
});
