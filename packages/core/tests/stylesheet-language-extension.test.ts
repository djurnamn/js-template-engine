import type {
  ClassScope,
  ClassScopeExtension,
  ProcessResult,
  StylesheetLanguageExtension,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  isStylesheetLanguageExtension,
  type TargetExtension,
} from "../src/extension";
import {
  resolveClassScope,
  resolvedClassScopeOf,
  stylesheetClassNames,
  stylesheetFileName,
} from "../src/html/class-scope";
import { collectCss, stylesheetFiles } from "../src/html/styles";
import { flattenStylesheet } from "../src/html/stylesheet-tools";
import { planTargets } from "../src/html/targeting";
import { stylesheetWriterFor } from "../src/html/writers/stylesheet-writer";
import { process } from "../src/process";

/** A scope whose stylesheet is a script module with an export per class. */
const SCRIPT_SCOPE: ClassScope = {
  name: "records",
  links: [{ kind: "binding", form: "namespace", name: "styles" }],
  stylesheetFileName: (name, fileExtension) => `${name}.${fileExtension}`,
  importSpecifier: (name) => `./${name}.records`,
  lookup: (binding, className, scopedClasses) =>
    `${binding}.class${[...(scopedClasses ?? [])].indexOf(className)}`,
  scopedClasses: (stylesheet) => stylesheetClassNames(stylesheet.source),
};

/**
 * A stylesheet language extension in miniature: the stylesheet is a module
 * listing the flat rules of the rule list it was handed.
 */
function records(key = "records"): StylesheetLanguageExtension {
  return {
    key,
    kind: "stylesheet-language",
    writer: {
      language: "records",
      fileExtension: "records.ts",
      needsCompilation: true,
      write: (stylesheet, tools) =>
        `// ${stylesheet.componentName}: ${[...stylesheet.classNames()].join(" ")} ${stylesheet.carriedTogether("box", "box--large")}\n${tools.textStylesheet(
          stylesheet,
          { rule: (rule) => tools.flatRules(rule) },
        )}`,
    },
    classScope: SCRIPT_SCOPE,
  };
}

function target(
  stylesheetLinks?: TargetExtension["stylesheetLinks"],
): TargetExtension {
  return {
    key: "one",
    kind: "target",
    ...(stylesheetLinks === undefined ? {} : { stylesheetLinks }),
    render: (component, options): ProcessResult => {
      const plan = planTargets(
        component.children,
        options.styling.placement,
        "inline",
        component.selectorClasses,
        component.name,
      );
      const css = collectCss(
        component,
        plan,
        options.styling.placement,
        options.styling,
      );
      const scope = resolveClassScope(component, plan, options.styling);
      return {
        files: [
          {
            path: `${component.name}.one`,
            content: `${scope.importStatement(true)}\n${scope.reference("box--large")}\n${scope.reference("p-4")}`,
          },
          ...stylesheetFiles(component.name, css, options.styling),
        ],
        warnings: [],
      };
    },
  };
}

const box: Template = {
  type: "component",
  name: "Box",
  props: { large: { type: "boolean" } },
  children: [
    {
      type: "element",
      tag: "div",
      attributes: { class: ["box", "p-4"], style: { color: "red" } },
      conditionalAttributes: [
        {
          condition: "large",
          attributes: { class: "box--large", style: { color: "blue" } },
        },
      ],
    },
  ],
};

const SCRIPT = { binding: ["separate-file"] } as const;

describe("a stylesheet language extension", () => {
  it("is told from other extensions by its kind and writer", () => {
    expect(isStylesheetLanguageExtension(records())).toBe(true);
    expect(isStylesheetLanguageExtension(target())).toBe(false);
    expect(
      isStylesheetLanguageExtension({
        key: "x",
        kind: "stylesheet-language",
      } as never),
    ).toBe(false);
  });

  it("selects its language, writes the stylesheet from the rule list and brings its class scope", () => {
    const result = process(box, {
      extensions: [target(SCRIPT), records()],
      styling: { placement: "separate-file" },
    });
    expect(result.files).toEqual([
      {
        path: "Box.one",
        content:
          "import * as styles from './Box.records';\nstyles.class1\nundefined",
      },
      {
        path: "Box.records.ts",
        content:
          "// Box: box box--large true\n.box {\n  color: red;\n}\n\n.box--large {\n  color: blue;\n}\n",
      },
    ]);
    expect(result.warnings).toEqual([]);
  });

  it("resolves through the functions a target calls, by its writer", () => {
    const { writer } = records();
    expect(stylesheetWriterFor(writer)).toBe(writer);
    expect(stylesheetFileName("Box", { writer })).toBe("Box.records.ts");
    expect(resolvedClassScopeOf(records())).toEqual({
      scope: SCRIPT_SCOPE,
      link: { kind: "binding", form: "namespace", name: "styles" },
      language: "records",
    });
  });

  it("is handed the rules as a tree by flattenStylesheet, with each at-rule around its rules", () => {
    let items: unknown;
    const tree: StylesheetLanguageExtension = {
      key: "tree",
      kind: "stylesheet-language",
      writer: {
        language: "tree",
        fileExtension: "tree",
        needsCompilation: true,
        write: (stylesheet) => {
          items = flattenStylesheet(stylesheet);
          return "tree";
        },
      },
    };
    process(
      {
        type: "component",
        name: "Box",
        style: "@layer kit.base;",
        children: [
          {
            type: "element",
            tag: "div",
            attributes: {
              class: "box",
              style: {
                color: "red",
                "@media print": { ":hover": { color: "blue" } },
              },
            },
          },
        ],
      },
      {
        extensions: [tree],
        styling: { placement: "separate-file", layer: { name: "kit" } },
      },
    );
    expect(items).toEqual([
      { type: "at-rule", header: "@layer kit.base" },
      {
        type: "at-rule",
        header: "@layer kit",
        children: [
          {
            type: "rule",
            selector: ".box",
            children: [
              { type: "declaration", property: "color", value: "red" },
            ],
          },
          {
            type: "at-rule",
            header: "@media print",
            children: [
              {
                type: "rule",
                selector: ".box:hover",
                children: [
                  { type: "declaration", property: "color", value: "blue" },
                ],
              },
            ],
          },
        ],
      },
    ]);
  });

  it("takes styling.language unset or as its own name, and nothing else", () => {
    const run = (language?: string): ProcessResult =>
      process(box, {
        extensions: [target(SCRIPT), records()],
        styling: { placement: "separate-file", language },
      });
    expect(run("records").files[1].path).toBe("Box.records.ts");
    expect(() => run("scss")).toThrowError(
      "The 'records' extension writes the 'records' styling language, so 'styling.language' is left unset or set to 'records'; got the string 'scss'. Remove the extension to write another language",
    );
    expect(() =>
      process(box, { styling: { language: "records" } }),
    ).toThrowError(
      "'styling.language' must be one of 'css', 'scss', or the language of a stylesheet language extension passed in 'extensions' (such as less() from '@js-template-engine/extension-less' for 'less'); got the string 'records'",
    );
  });

  it("is passed at most once", () => {
    expect(() =>
      process(box, { extensions: [records(), records("other")] }),
    ).toThrowError(
      "At most one stylesheet language extension may be passed per process() call; received: records, other",
    );
  });

  it("is an error beside a class scope extension, and beside native nesting", () => {
    const run = (styling: object): ProcessResult =>
      process(box, {
        extensions: [target(SCRIPT), records()],
        styling: { placement: "separate-file", ...styling },
      });
    const local: ClassScopeExtension = {
      key: "local",
      kind: "class-scope",
      classScope: { ...SCRIPT_SCOPE, name: "local" },
    };
    expect(() =>
      process(box, {
        extensions: [target(SCRIPT), records(), local],
        styling: { placement: "separate-file" },
      }),
    ).toThrowError(
      "The 'records' styling language brings its own class scope, each class an export of the stylesheet, so it cannot be combined with the 'local' class scope; pass one or the other",
    );
    expect(() => run({ nesting: "native" })).toThrowError(
      "The 'native' styling nesting applies to the 'css' styling language only; received the 'records' language, which writes no CSS text to nest",
    );
    expect(() => run({ stylesheetLink: "none" })).toThrowError(
      "The 'one' target supports the 'records' styling language only with the 'component' stylesheet link; received 'none'",
    );
  });

  it("is supported where the target lists a placement for a binding link", () => {
    const run = (
      extensions: TargetExtension[],
      placement: "separate-file" | "in-file" | "inline" = "separate-file",
    ): ProcessResult =>
      process(box, {
        extensions: [...extensions, records()],
        styling: { placement },
      });
    expect(() => run([])).toThrowError(
      "The 'html' target does not support the 'records' styling language",
    );
    expect(() => run([target()])).toThrowError(
      "The 'one' target does not support the 'records' styling language",
    );
    expect(() =>
      run([
        target({
          scopedBlocks: {
            module: {
              placements: ["separate-file"],
              attribute: "module",
              binding: "$style",
            },
          },
        }),
      ]),
    ).toThrowError(
      "The 'one' target does not support the 'records' styling language",
    );
    expect(() => run([target(SCRIPT)], "in-file")).toThrowError(
      "The 'one' target supports the 'records' styling language only with the 'separate-file' stylesheet placement; received 'in-file'",
    );
  });

  it("reserves the binding the classes are read from", () => {
    expect(() =>
      process({ ...box, props: { styles: { type: "string" } } } as Template, {
        extensions: [target(SCRIPT), records()],
        styling: { placement: "separate-file" },
      }),
    ).toThrowError(/'styles'/);
  });
});
