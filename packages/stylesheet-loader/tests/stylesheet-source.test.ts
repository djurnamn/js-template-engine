import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";

import { process as processTemplate } from "@js-template-engine/core";
import { bem } from "@js-template-engine/extension-bem";
import { sass } from "@js-template-engine/extension-sass";
import type {
  ComponentNode,
  ElementNode,
  Template,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  attachStylesheet,
  attachStylesheetSource,
  StylesheetError,
  type AttachStylesheetSourceOptions,
} from "../src";
import { builtCss, canonicalCss, sourceCompilers } from "./support";

/** A page heading: a root, a title, and an inner wrapper holding a list. */
const pageHeading: ComponentNode = {
  type: "component",
  name: "PageHeading",
  children: [
    {
      type: "element",
      tag: "header",
      naming: {},
      children: [
        { type: "element", tag: "h1", naming: { part: "title" } },
        {
          type: "element",
          tag: "div",
          naming: { part: "inner" },
          children: [{ type: "element", tag: "ul", naming: { part: "list" } }],
        },
      ],
    },
  ],
};

/** A kit's shared Sass modules, beside a component's source. */
function kit(): {
  directory: string;
  source: (text: string, extension?: string) => string;
} {
  const directory = mkdtempSync(join(tmpdir(), "stylesheet-source-"));
  mkdirSync(join(directory, "styles"));
  writeFileSync(
    join(directory, "styles", "_typography.scss"),
    `@mixin typography($role) {
  @if $role == title {
    font-size: 2rem;
    line-height: 1.2;
  } @else {
    font-size: 1rem;
  }
}
`,
  );
  writeFileSync(
    join(directory, "styles", "_helpers.scss"),
    `@use "sass:math";
@mixin breakpoint($size) {
  @media (min-width: 40rem) {
    @content;
  }
}
@mixin surface-corners {
  > :first-child { border-start-start-radius: inherit; }
  > :last-child { border-end-end-radius: inherit; }
}
@function space($steps) {
  @return math.div($steps, 4) * 1rem;
}
`,
  );
  let count = 0;
  return {
    directory,
    source: (text, extension = "scss") => {
      count += 1;
      const path = join(directory, `page-heading-${count}.styles.${extension}`);
      writeFileSync(path, text);
      return path;
    },
  };
}

function options(directory: string): AttachStylesheetSourceOptions {
  return {
    extensions: [bem()],
    stylesheetLanguage: "scss",
    loadPaths: [join(directory, "styles")],
    compilers: sourceCompilers,
  };
}

async function errorsOf(run: () => Promise<unknown>): Promise<string[]> {
  try {
    await run();
  } catch (error) {
    expect(error).toBeInstanceOf(StylesheetError);
    return [...(error as StylesheetError).errors];
  }
  throw new Error("expected a StylesheetError");
}

function root(template: Template): ElementNode {
  return (template as ComponentNode).children[0] as ElementNode;
}

function title(template: Template): ElementNode {
  return root(template).children?.[0] as ElementNode;
}

function inner(template: Template): ElementNode {
  return root(template).children?.[1] as ElementNode;
}

function list(template: Template): ElementNode {
  return inner(template).children?.[0] as ElementNode;
}

/**
 * The SCSS and the CSS a build that writes SCSS gives the template, the
 * SCSS compiled with the load paths alone, as its consumer compiles it.
 */
function build(
  template: Template,
  directory: string,
): { scss: string; css: string } {
  const result = processTemplate(template, {
    componentName: "PageHeading",
    extensions: [bem(), sass({ loadPaths: [join(directory, "styles")] })],
    styling: { placement: "separate-file" },
  });
  const scss =
    result.files.find((file) => file.path.endsWith(".scss"))?.content ?? "";
  const compiled = sourceCompilers.scss({
    text: scss,
    language: "scss",
    loadPaths: [join(directory, "styles")],
  });
  return { scss, css: compiled };
}

describe("an SCSS source under a build that writes SCSS", () => {
  it("keeps includes, functions and @use lines for the consumer's Sass build", async () => {
    const { directory, source } = kit();
    const path = source(`@use "typography" as *;
@use "helpers";

.page-heading {
  padding: helpers.space(4);

  &__title {
    @include typography(title);
    margin: 0;
  }
}
`);
    const styled = await attachStylesheetSource(
      pageHeading,
      path,
      options(directory),
    );
    expect(root(styled).attributes?.style).toEqual({
      padding: "helpers.space(4)",
    });
    expect(title(styled).attributes?.style).toEqual({
      "@include typography(title)": true,
      margin: "0",
    });
    expect((styled as ComponentNode).extensions?.sass).toEqual({
      preamble: '@use "typography" as *;\n@use "helpers";',
    });
    const { scss, css } = build(styled, directory);
    expect(scss).toContain('@use "typography" as *;');
    expect(scss).toContain('@use "helpers";');
    expect(scss).toContain("@include typography(title);");
    expect(scss).toContain("padding: helpers.space(4);");
    expect(canonicalCss(css)).toEqual(
      canonicalCss(
        sourceCompilers.scss({
          text: `@use "typography" as *;\n@use "helpers";\n.page-heading { padding: helpers.space(4); &__title { @include typography(title); margin: 0; } }`,
          language: "scss",
          loadPaths: [join(directory, "styles")],
        }),
      ),
    );
  });

  it("keeps an include's content block as an object", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`@use "helpers" as *;
.page-heading__title {
  font-size: 1rem;
  @include breakpoint(md) {
    font-size: 2rem;
    &:hover { color: red; }
  }
}
`),
      options(directory),
    );
    expect(title(styled).attributes?.style).toEqual({
      "font-size": "1rem",
      "@include breakpoint(md)": {
        "font-size": "2rem",
        "&:hover": { color: "red" },
      },
    });
    expect(build(styled, directory).scss).toContain(
      "@include breakpoint(md) {",
    );
  });

  it("keeps a mixin's rules for a node's children with the include", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`@use "helpers" as *;
.page-heading__list {
  border-radius: 4px;
  @include surface-corners;
}
`),
      options(directory),
    );
    expect(list(styled).attributes?.style).toEqual({
      "border-radius": "4px",
      "@include surface-corners": true,
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("reads nested rules, at-rules and a parent's selector list as Sass does", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`$gap: 1rem;
.page-heading {
  gap: $gap;
  &:hover { color: blue; }
  @media (min-width: 40rem) { gap: $gap * 2; }
  &__inner > * + * { margin-top: $gap; }
}
`),
      options(directory),
    );
    expect(root(styled).attributes?.style).toEqual({
      gap: "$gap",
      ":hover": { color: "blue" },
      "@media (min-width: 40rem)": { gap: "$gap * 2" },
    });
    expect(inner(styled).attributes?.style).toEqual({
      "& > * + *": { "margin-top": "$gap" },
    });
    expect((styled as ComponentNode).extensions?.sass).toEqual({
      preamble: "$gap: 1rem;",
    });
  });

  it("reads a top-level & as the component's root", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`& {
  margin-top: 15px;
  &:hover { color: red; }
}
`),
      options(directory),
    );
    expect(root(styled).attributes?.style).toEqual({
      "margin-top": "15px",
      ":hover": { color: "red" },
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("refuses what a template cannot hold, naming each source line", async () => {
    const { directory, source } = kit();
    const path = source(`@mixin local { color: red; }
@function double($x) { @return $x * 2; }
%quiet { color: gray; }
.page-heading {
  $local: 1px;
  @extend %quiet;
  @if true { color: red; }
  @each $size in a, b { gap: 1px; }
}
`);
    const label = relative(process.cwd(), path);
    const errors = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, options(directory)),
    );
    expect(errors.map((error) => error.split(", which")[0])).toEqual([
      `The SCSS source holds a mixin definition (line 1 of ${label})`,
      `The SCSS source holds a function definition (line 2 of ${label})`,
      `The SCSS source holds the placeholder selector '%quiet' (line 3 of ${label})`,
      `The SCSS source holds a variable set inside a rule (line 5 of ${label})`,
      `The SCSS source holds an @extend (line 6 of ${label})`,
      `The SCSS source holds control flow (line 7 of ${label})`,
      `The SCSS source holds control flow (line 8 of ${label})`,
    ]);
  });

  it("names the source line of a rule for a class no node carries", async () => {
    const { directory, source } = kit();
    const path = source(`@use "typography" as *;
.page-heading {
  &__title { @include typography(title); }
}
.page-heading__subtitle { color: red; }
`);
    const label = relative(process.cwd(), path);
    const [message] = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, options(directory)),
    );
    expect(message).toContain(
      `the rule '.page-heading__subtitle' (line 5 of ${label})`,
    );
  });

  it("refuses an order the build would change, comparing the compiled source", async () => {
    const { directory, source } = kit();
    const errors = await errorsOf(() =>
      attachStylesheetSource(
        pageHeading,
        source(`.page-heading__title { margin: 0; }
.page-heading { margin: 1rem; }
.page-heading__title { color: red; }
.page-heading > * { margin: 2rem; }
`),
        options(directory),
      ),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain("'.page-heading__title' (line 1");
    expect(errors[0]).toContain("'.page-heading > *' (line 4");
  });

  it("refuses a @use that resolves only beside the source, as the build's SCSS is compiled elsewhere", async () => {
    const { directory, source } = kit();
    writeFileSync(join(directory, "_local.scss"), "@mixin m { color: red; }");
    const path = source(`@use "typography" as *;
@use "local";
.page-heading { @include local.m; }
`);
    const label = relative(process.cwd(), path);
    expect(
      await errorsOf(() =>
        attachStylesheetSource(pageHeading, label, options(directory)),
      ),
    ).toEqual([
      `The SCSS source loads a stylesheet with '@use "local";' (line 2 of ${label}) that does not resolve through the load paths. The build writes this line into the component's SCSS, which is compiled with the load paths alone, not beside the source file; make the stylesheet reachable through the load paths`,
    ]);
    // Compiled first, the source's own directory resolves it.
    const compiled = await attachStylesheetSource(pageHeading, label, {
      ...options(directory),
      stylesheetLanguage: "css",
    });
    expect(root(compiled).attributes?.style).toEqual({ color: "red" });
  });

  it("keeps a property written twice in an include's content block, in order", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`@use "helpers" as *;
.page-heading__title {
  @include breakpoint(md) {
    color: red;
    color: var(--title-color);
    &:hover { color: blue; }
    &:hover { outline: 1px solid; }
  }
}
`),
      options(directory),
    );
    expect(title(styled).attributes?.style).toEqual({
      "@include breakpoint(md)": {
        color: "red",
        "&": {
          color: "var(--title-color)",
          "&:hover": { color: "blue" },
          "&": { "&:hover": { outline: "1px solid" } },
        },
      },
    });
  });

  it("reads a % inside an attribute selector as no placeholder", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`.page-heading[data-width="50%"] { color: red; }
`),
      options(directory),
    );
    expect(root(styled).attributes?.style).toEqual({
      '&[data-width="50%"]': { color: "red" },
    });
  });

  it("keeps a variable set more than once ahead of the rules, in order", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`$gap: 1px;
$gap: 2px;
$gap: 1px;
.page-heading { gap: $gap; }
`),
      options(directory),
    );
    expect((styled as ComponentNode).extensions?.sass).toEqual({
      preamble: "$gap: 1px;\n$gap: 2px;\n$gap: 1px;",
    });
  });

  it("keeps a @use over several lines once when attached again", async () => {
    const { directory, source } = kit();
    writeFileSync(
      join(directory, "styles", "_settings.scss"),
      "$gap: 1rem !default;\n",
    );
    const path = source(`@use "settings" as * with (
  $gap: 2rem
);
.page-heading { gap: $gap; }
`);
    const once = await attachStylesheetSource(
      pageHeading,
      path,
      options(directory),
    );
    const again = await attachStylesheetSource(
      { ...(once as ComponentNode), children: pageHeading.children },
      path,
      options(directory),
    );
    expect((again as ComponentNode).extensions?.sass).toEqual({
      preamble: '@use "settings" as * with (\n  $gap: 2rem\n);',
    });
  });

  it("refuses a variable set again after rules, naming its line", async () => {
    const { directory, source } = kit();
    const path = source(`$gap: 1px;
.page-heading { gap: $gap; }
$gap: 2px;
.page-heading__title { gap: $gap; }
`);
    const label = relative(process.cwd(), path);
    const errors = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, options(directory)),
    );
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(
      `The SCSS source holds the variable $gap set again after rules (line 3 of ${label}), which a template cannot hold`,
    );
  });

  it("refuses interpolated selectors and nested properties, naming each line", async () => {
    const { directory, source } = kit();
    const path = source(`$name: title;
.page-heading__#{$name} { color: red; }
.page-heading {
  #{&}__inner { color: red; }
  font: { family: serif; }
  margin: 0 { top: 1px; }
}
@media (min-width: 40rem) { $gap: 1px; }
`);
    const label = relative(process.cwd(), path);
    const errors = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, options(directory)),
    );
    expect(errors.map((error) => error.split(", which")[0])).toEqual([
      `The SCSS source holds interpolation in the selector '.page-heading__#{$name}' (line 2 of ${label})`,
      `The SCSS source holds the parent selector interpolated, '#{&}', in the selector '#{&}__inner' (line 4 of ${label})`,
      `The SCSS source holds the nested properties 'font: { ... }' (line 5 of ${label})`,
      `The SCSS source holds the nested properties 'margin: 0 { ... }' (line 6 of ${label})`,
      `The SCSS source holds a variable set inside @media (min-width: 40rem) (line 8 of ${label})`,
    ]);
  });

  it("gives declarations after a nested rule their own line", async () => {
    const { directory, source } = kit();
    const path = source(`.page-heading__subtitle {
  &:hover { color: blue; }
  color: red;
}
`);
    const label = relative(process.cwd(), path);
    const errors = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, options(directory)),
    );
    expect(
      errors
        .filter((error) => error.startsWith("No node"))
        .map((error) => error.split(". The component")[0]),
    ).toEqual([
      `No node of the component carries a class of the rule '.page-heading__subtitle:hover' (line 2 of ${label})`,
      `No node of the component carries a class of the rule '.page-heading__subtitle' (line 3 of ${label})`,
    ]);
  });

  it("names the source one way in every error of a list", async () => {
    const { directory, source } = kit();
    const path = source(`.page-heading__title { margin: 0; }
.page-heading { margin: 1rem; }
.page-heading__title { color: red; }
.page-heading > * { margin: 2rem; }
.page-heading__subtitle { color: red; }
`);
    const errors = await errorsOf(() =>
      attachStylesheetSource(pageHeading, path, options(directory)),
    );
    expect(errors).toHaveLength(2);
    for (const error of errors) {
      for (const [, file] of error.matchAll(/\(line \d+ of ([^)]+)\)/g)) {
        expect(file).toBe(path);
      }
    }
  });

  it("warns that a source in the indented syntax is compiled first", async () => {
    const { directory, source } = kit();
    const path = source(".page-heading\n  color: red\n", "sass");
    const warnings: string[] = [];
    const styled = await attachStylesheetSource(pageHeading, path, {
      ...options(directory),
      onWarning: (message) => warnings.push(message),
    });
    expect(root(styled).attributes?.style).toEqual({ color: "red" });
    expect(warnings).toEqual([
      `${path} is written in Sass's indented syntax, so it is compiled first: the SCSS the build writes holds its compiled rules, its includes expanded and its @use lines gone. Only a .scss source is read as SCSS, keeping them; write the source as .scss to keep them`,
    ]);
  });

  it("compiles first under a build that writes another language", async () => {
    const { directory, source } = kit();
    const styled = await attachStylesheetSource(
      pageHeading,
      source(`@use "typography" as *;
.page-heading__title { @include typography(title); }
`),
      { ...options(directory), stylesheetLanguage: "css" },
    );
    expect(title(styled).attributes?.style).toEqual({
      "font-size": "2rem",
      "line-height": "1.2",
    });
    expect((styled as ComponentNode).extensions).toBeUndefined();
  });
});

describe("a Less source", () => {
  const attachLess = async (text: string): Promise<Template> => {
    const { directory, source } = kit();
    return attachStylesheetSource(pageHeading, source(text, "less"), {
      ...options(directory),
      stylesheetLanguage: "css",
    });
  };

  it("reads a top-level & as the component's root, which Less would write as nothing", async () => {
    const styled = await attachLess(`@gap: 15px;
& {
  margin-top: @gap;
}
&:hover { color: red; }
& > .page-heading__title { margin: 0; }
@media print {
  & { color: black; }
}
`);
    expect(root(styled).attributes?.style).toEqual({
      "margin-top": "15px",
      ":hover": { color: "red" },
      "@media print": { color: "black" },
    });
    expect(title(styled).attributes?.style).toEqual({
      ".page-heading > &": { margin: "0" },
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("leaves Less its own & in a nested rule, a mixin, a comment and a string", async () => {
    const styled = await attachLess(`.focus() {
  &:focus { color: green; }
}
// & at the top, in a comment
/* & too */
.page-heading {
  .focus();
  &::after { content: "&"; }
}
.page-heading__title {
  &:hover { color: blue; }
}
`);
    expect(root(styled).attributes?.style).toEqual({
      ":focus": { color: "green" },
      "::after": { content: '"&"' },
    });
    expect(title(styled).attributes?.style).toEqual({
      ":hover": { color: "blue" },
    });
  });

  it("names the rule and its source line where the component has several elements at its top", async () => {
    const { directory, source } = kit();
    const path = source("// The root.\n\n&:hover { color: red; }\n", "less");
    const label = relative(process.cwd(), path);
    const [message] = await errorsOf(() =>
      attachStylesheetSource(
        [
          { type: "element", tag: "span" },
          { type: "element", tag: "span" },
        ],
        label,
        { ...options(directory), stylesheetLanguage: "css" },
      ),
    );
    expect(message).toContain(`(line 3 of ${label})`);
    expect(message).toContain("names the component's root with '&'");
  });
});

describe("errors from a compiled source", () => {
  it("give the line in the source, not in the compiled CSS", async () => {
    const { directory, source } = kit();
    const path = source(`@use "typography" as *;
@use "helpers" as *;
.page-heading__title { @include typography(title); margin: 0; }
.page-heading__inner > * { margin: 1rem; }
.page-heading__subtitle { color: red; }
`);
    const label = relative(process.cwd(), path);
    const [message] = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, {
        ...options(directory),
        stylesheetLanguage: "css",
      }),
    );
    expect(message).toContain(
      `the rule '.page-heading__subtitle' (line 5 of ${label})`,
    );
  });

  it("give the source lines of two rules the build would reorder", async () => {
    const { directory, source } = kit();
    const path = source(`@use "typography" as *;
.page-heading { @include typography(title); }
.page-heading__title { margin: 0; }
.page-heading > * { margin: 1rem; }
`);
    const label = relative(process.cwd(), path);
    const [message] = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, {
        ...options(directory),
        stylesheetLanguage: "css",
      }),
    );
    expect(message).toContain(
      `the rule '.page-heading__title' (line 3 of ${label}) before the rule '.page-heading > *' (line 4 of ${label})`,
    );
  });

  it("name a Less source as it was given, not by its file name alone", async () => {
    const { directory, source } = kit();
    writeFileSync(
      join(directory, "styles", "mixins.less"),
      ".m() { color: red; }",
    );
    const path = source(
      `@import "mixins";\n.page-heading {\n  .m();\n}\n.page-heading__subtitle { color: blue; }\n`,
      "less",
    );
    const label = relative(process.cwd(), path);
    const [message] = await errorsOf(() =>
      attachStylesheetSource(pageHeading, label, {
        ...options(directory),
        stylesheetLanguage: "less",
      }),
    );
    expect(message).toContain(
      `the rule '.page-heading__subtitle' (line 5 of ${label})`,
    );
  });

  it("give the file and line of a CSS source, which is read as it is", async () => {
    const directory = mkdtempSync(join(tmpdir(), "stylesheet-source-"));
    const path = join(directory, "page-heading.styles.css");
    writeFileSync(path, ".page-heading { color: red }\n\n.nope { a: 1 }\n");
    const [message] = await errorsOf(() =>
      attachStylesheetSource(pageHeading, path, { extensions: [bem()] }),
    );
    expect(message).toContain(`the rule '.nope' (line 3 of ${path})`);
  });
});

describe("a rule reaching a node's children", () => {
  const attach = (css: string): Template =>
    attachStylesheet(pageHeading, css, { extensions: [bem()] });

  it("sits on the node it reaches from, as a nested key", () => {
    const styled = attach(`.page-heading__list { border-radius: 4px }
.page-heading__list > :first-child { border-start-start-radius: inherit }
.page-heading__list > :last-child { border-end-end-radius: inherit }`);
    expect(list(styled).attributes?.style).toEqual({
      "border-radius": "4px",
      "& > :first-child": { "border-start-start-radius": "inherit" },
      "& > :last-child": { "border-end-end-radius": "inherit" },
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("keeps a selector list of such rules as one rule per selector, on the node", () => {
    const styled = attach(
      ".page-heading__list > :first-child, .page-heading__list > :last-child { border-radius: inherit }",
    );
    expect(list(styled).attributes?.style).toEqual({
      "& > :first-child": { "border-radius": "inherit" },
      "& > :last-child": { "border-radius": "inherit" },
    });
  });

  it("keeps the node's own rule after it, in an '&' block", () => {
    const styled = attach(`.page-heading__list > * { margin: 1rem }
.page-heading__list { margin: 0 }`);
    expect(list(styled).attributes?.style).toEqual({
      "& > *": { margin: "1rem" },
      "&": { margin: "0" },
    });
  });

  it("keeps its order against another node's rule of the same specificity", () => {
    const styled = attach(`.page-heading__title { margin: 0 }
.page-heading__inner > * { margin: 1rem }`);
    expect(inner(styled).attributes?.style).toEqual({
      "& > *": { margin: "1rem" },
    });
  });

  it("keeps a rule with no node class before its subject with the component", () => {
    let message = "";
    try {
      attach(
        ".page-heading__title { margin-top: 0 }\n[data-x] > * { margin-top: 1rem }",
      );
    } catch (error) {
      message = (error as StylesheetError).errors[0];
    }
    expect(message).toContain("component-level style");
  });
});

describe("an @scope holding naming tokens", () => {
  const shapes: Array<[string, string, string]> = [
    [
      "in a rule inside it",
      "@scope (.page-heading) { :--part(title) { color: red; } }",
      "@scope (.page-heading) { .page-heading__title { color: red; } }",
    ],
    [
      "in its prelude",
      "@scope (:--part(title)) { span { color: red; } }",
      "@scope (.page-heading__title) { span { color: red; } }",
    ],
  ];

  it.each(shapes)("attaches from CSS, %s", (_shape, css, written) => {
    const styled = attachStylesheet(pageHeading, css, {
      extensions: [bem()],
    });
    expect((styled as ComponentNode).style).toBe(css);
    expect(builtCss(styled, [bem()]).replace(/\s+/g, " ").trim()).toBe(written);
  });

  it.each(shapes)(
    "attaches from an SCSS source read as SCSS, %s",
    async (_shape, css, written) => {
      const { directory, source } = kit();
      const styled = await attachStylesheetSource(
        pageHeading,
        source(`${css}\n`),
        options(directory),
      );
      expect((styled as ComponentNode).style).toBe(css);
      expect(build(styled, directory).css.replace(/\s+/g, " ").trim()).toBe(
        written,
      );
    },
  );
});

describe("a nested layer name", () => {
  it("is one layer, kept inside the build's styling layer", () => {
    const styled = attachStylesheet(
      pageHeading,
      "@layer djui.components { .page-heading { color: red } }",
      { extensions: [bem()], layered: true },
    );
    expect(root(styled).attributes?.style).toEqual({
      "@layer djui.components": { color: "red" },
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("is one layer when written as a layer inside another", () => {
    const styled = attachStylesheet(
      pageHeading,
      "@layer djui { @layer components { .page-heading { color: red } } }",
      { extensions: [bem()], layered: true },
    );
    expect(root(styled).attributes?.style).toEqual({
      "@layer djui": { "@layer components": { color: "red" } },
    });
    expect((styled as ComponentNode).style).toBeUndefined();
  });

  it("says to leave the layers out where a styling layer refuses them", () => {
    let message = "";
    try {
      attachStylesheet(
        pageHeading,
        "@layer a { .page-heading { color: red } }\n@layer b { .page-heading__title { color: blue } }",
        { extensions: [bem()], layered: true },
      );
    } catch (error) {
      message = (error as StylesheetError).errors[0];
    }
    expect(message).toContain("orders cascade layers (a, b)");
    expect(message).toContain("Write the stylesheet without layers");
  });
});
