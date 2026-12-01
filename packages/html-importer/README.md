# @js-template-engine/html-importer

Reads static HTML and, optionally, its stylesheet into a component template
for a person to finish. It is a start on a port, not a converter: static HTML
holds no props, events, conditions, iteration or slots, so the importer
writes none and lists what is left in a report.

```sh
npm install --save-dev @js-template-engine/html-importer
```

Most people reach it through a command: `js-template-engine import` writes a
template anywhere, and `scaffold-ui-kit import` writes one into a kit with
the kit's own naming convention.

## Example

```html
<!-- card.html -->
<article class="card card--raised">
  <h2 class="card__title">Title</h2>
  <button class="card__action" type="button" onclick="open()">Open</button>
</article>
```

```css
/* card.css */
.card {
  padding: 1rem;
}
.card--raised {
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.2);
}
.card--large {
  padding: 3rem;
}
.card__title {
  margin: 0;
}
```

```ts
import { readFileSync } from "node:fs";
import {
  formatReport,
  importHtml,
  writeTemplateModule,
} from "@js-template-engine/html-importer";

const result = importHtml(readFileSync("card.html", "utf8"), {
  fileName: "card.html",
  stylesheet: readFileSync("card.css", "utf8"),
});

console.log(writeTemplateModule(result.template, { report: result.report }));
console.log(formatReport(result.report));
```

The template it writes carries names, not classes:

```ts
import { defineTemplate } from "@js-template-engine/types";

export default defineTemplate({
  type: "component",
  name: "Card",
  children: [
    {
      type: "element",
      tag: "article",
      naming: {
        modifiers: ["raised"],
      },
      variants: [
        // TODO: set the condition that turns on '.card--large', and declare the prop it reads
        {
          condition: "",
          modifier: "large",
        },
      ],
      children: [
        {
          type: "element",
          tag: "h2",
          naming: {
            part: "title",
          },
          children: [
            {
              type: "text",
              content: "Title",
            },
          ],
        },
        {
          type: "element",
          tag: "button",
          naming: {
            part: "action",
          },
          attributes: {
            type: "button",
          },
          children: [
            {
              type: "text",
              content: "Open",
            },
          ],
        },
      ],
    },
  ],
});
```

`result.stylesheet` is `card.css` exactly as written, to keep beside the
template as `card.styles.css`. `result.extensions` is `[bem()]`, the styling the template
builds with to get the HTML's classes back. The report says that the
`onclick` handler was dropped, and that `.card--large` is a modifier with a
rule and no element: the variant waits for the condition that turns it on.

## What it reads

- **A fragment or a whole document.** A document's body is taken. `select`
  takes the one element a selector names, for a page that holds more than the
  component: tags, ids, classes and attributes, joined by descendant and
  child combinators.
- **Elements, text and comments**, with the template format's attribute
  rules: a boolean attribute is `true`, `class` is a string or a list, a
  `style` attribute is a style object, a void element has no children. SVG
  and MathML keep the casing of their tags and attributes.
- **Whitespace as a browser renders it.** Whitespace that holds a line break
  is indentation: it is removed where a browser renders none, at the edge of
  a block's content and beside a block element or a `<br>`, and is one space
  anywhere else. An element is a block by its tag; an unknown or a custom
  element is read as inline, the side that keeps a space. Whitespace without
  a line break stays as written, a non-breaking space is never touched, and
  `pre` and `textarea` keep everything. A `white-space` declaration that
  makes whitespace significant is reported, since the import cannot know
  which text it reaches.
- **A `style` attribute, as the node's style where that renders the same.**
  A node's style is written into the stylesheet as a rule, which no longer
  outranks other rules the way an inline style does. So the import builds
  the result with the attribute's declarations as the node's style, in
  plain values, and compares it with the HTML, the attribute counted with
  the priority an inline style has. Where every property comes out the
  same, the node keeps the style. With `styles: 'inline'`, on a node the
  stylesheet styles too, the declarations come after the node's rules, in
  a nested `&` block where a property repeats, and are compared the same
  way. Where a rule would now win, or with `styles: 'sibling'` the
  stylesheet styles the same node, the attribute is left out of the
  template and listed with its exact text and the rule in its way. A
  declaration that does not read as CSS is left out; an empty custom
  property (`--gap: ;`) is CSS and is kept. With `engineAnnotations`, the
  declarations the engine's html output binds (`color: {{ tone }}`, or a
  placeholder that is the whole style) stay the node's bound style, which
  renders inline wherever it is built, and the plain ones are placed as
  above; a plain one the bound style could override, such as one after a
  bound declaration of the same or an overlapping property, is left out.
  Each element's attribute has one entry in the report, naming every part
  of it that is left out, and counts as left out when any part is; the
  commands print the counts. A standard property's name is written in
  lower case; a custom property's name is kept exactly.
- **A stylesheet, as CSS.** `importHtmlFile` and the commands compile SCSS,
  Sass and Less first, with the compilers passed to them. With no stylesheet
  given, the HTML's `<style>` elements are read as the stylesheet, and the
  report says so: one with a `media` attribute inside that media query, and
  one whose `type` is not CSS not at all.
- **The engine's own html output, when asked.** With
  `engineAnnotations: true` (`--engine-annotations`), the comments that
  output writes in place of behavior (`<!-- if: ... -->`,
  `<!-- for: ... -->`, `<!-- slot -->`, `<!-- component: ... -->`, and the
  comments before an element for a dynamic tag, passthrough, spreads,
  conditional attributes, properties and events), the ids and derived
  values it names at the head, and `{{ expression }}` placeholders become
  the nodes, keys and expressions they stand for. Each one read is listed
  in the report, a comment that only partly matches stays a comment and is
  listed, and so is what that output does not carry: a two-way value's
  setter, a bound default, the type of a slot's exposed value. Without the
  option every comment stays a comment and every brace stays text, exactly:
  hand-written HTML can hold a comment or text of the same form.
- **The engine's generated markers, with the same option.** With
  `styles: 'inline'`, an element without a class that is marked
  `data-jte-node="Badge-0"` takes the rules keyed on that mark as its own
  style, whether a rule tests the whole value (`[data-jte-node="Badge-0"]`)
  or one name in a space-separated list (`[data-jte-node~="Badge-0"]`).
  Where a rule tests the attribute in a way no one element's mark answers,
  such as a name two elements share or the attribute's presence alone,
  every element keeps its mark as written and the stylesheet stays whole,
  so each rule matches what it did; the report names the rule. A
  conditional attribute `data-jte-badge-0="Badge"`, which that output sets
  for an entry whose style no class of it carries, is read back with
  `styles: 'inline'`: the rules keyed on it become the entry's `style`,
  and the attribute is left out, since a build of an entry with a style
  and no class sets it again under the same condition. That holds only
  where nothing is in doubt, and the check of the result below confirms
  it. A marker that another entry sets too, or that a rule tests in
  another way, such as by its presence alone, stays a literal attribute
  of its entry with its rules; where the check finds that a build would
  style the markup otherwise, such as one that numbers the markers
  differently, every marker stays as written and the stylesheet is kept
  whole. Each marker is listed, read back or kept. With `styles: 'sibling'` the marker stays a
  literal attribute of its entry, so the sibling stylesheet's rule keyed
  on it applies under the same condition, and the `style="..."` its
  comment shows is not written again. Without the option a marker is an
  ordinary attribute.

## Names

Class names are read back into `naming` through a naming convention, run in
reverse: the root's class is the component, `card__title` or `Card-title` a
part, `--raised` a modifier, `is-open` a state. Static modifiers and states
go into `naming.modifiers` and `naming.states`. A class the convention
cannot explain stays a literal class, and no name is invented: a root
without a class gives a template without `naming`.

| `convention`                     | What happens                                                                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| left out                         | `bem` and `suit` are both tried, and the one that explains the most class tokens is used. The report gives the choice and the score. |
| `'bem'`, `'suit'`                | That convention, with any casing, namespace or state option the classes need found and reported.                                     |
| `{ convention: 'bem', options }` | That convention with exactly the options given, as a kit configures it.                                                              |
| `'none'`                         | Every class is kept as written.                                                                                                      |

The reading is checked by rendering the named template with the real
extension and comparing each element's classes with the input's. A node
whose classes would differ keeps its literal classes. Where the classes need
an option (`bem({ casing: { block: 'pascal' } })`, a namespace, a state
class), `result.convention.options` holds it and the report lists it as the
option the build must set.

## Styles

| `styles`                  | What is written                                                                                                                                                                          |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `'sibling'` (the default) | The template carries names alone. `result.stylesheet` is the stylesheet to keep beside it as `<name>.styles.css`, which a kit build and `js-template-engine render --stylesheet` attach. |
| `'inline'`                | Each rule is written onto its node as a style object, through the stylesheet loader.                                                                                                     |

The promise for styles is that the result builds to CSS equivalent to the
stylesheet for that markup. The stylesheet is attached only whole: when the
stylesheet loader refuses any rule (a rule for a class no element carries, a
rule the build would not write back equivalently), nothing is attached and
nothing is rewritten. The stylesheet is then kept whole, as written and in
its order, in the component-level `style`, which every build writes as the
component's own CSS; there is no `result.stylesheet`, since a sibling
stylesheet is one a build attaches. The report says so and lists each
refusal with the loader's message.

Whichever way it went, the result is checked before it is returned: the
import builds it and compares the stylesheet the build writes with the
input, by what decides each property on each element at rest and in the
states the stylesheets name: each pseudo-class, attribute test and at-rule
condition alone, in pairs and all together, and each class the markup adds
under a condition, alone and in pairs on one element. The build is the one
the template is for: with `layer`, in that cascade layer. A result that
fails the check after attaching falls back to the whole stylesheet, and so
does one for a component with more states than the check looks at, which
the report says with the counts. An import that cannot keep the
stylesheet's effect throws instead of returning.

With `layer`, a stylesheet whose rules sit in one `@layer` block of that
name is read without the block, which the build writes around them again,
and the report says so. A stylesheet with any other layers of its own is
refused with both names, since they would become layers inside the
build's.

A modifier or state class that has a rule and sits on no element is written
as a variant with an empty condition, `{ condition: '', modifier: 'large' }`.
The template then fails validation at that condition until a person writes
the test that turns the variant on, and the report lists each as required.
`variants: false` leaves them out.

## The report

`result.report.entries` lists what the importer did, each with the path of
its node as a validation error names it (`children[0].children[1]`; empty
for the component as a whole):

| `kind`     | Meaning                                                                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------- |
| `inferred` | Read from the input by a rule with one answer.                                                                         |
| `guessed`  | The likeliest of several readings, such as a convention chosen by score. Check it.                                     |
| `left`     | Not in the input, or not safe to decide. With `required: true`, the template does not validate until the edit is made. |

Listed, never guessed: `<script>` elements and inline event handlers
(dropped); a `style` attribute the format cannot keep inline (left out); ids that a `for` or an ARIA attribute refers to (kept, with the
advice to declare them under the component's `ids`); custom elements,
`<template>` and `<slot>` elements (kept as elements); names the expressions
read that the component does not declare.

`formatReport(report)` writes it as Markdown, and `summarizeReport(report)`
as the lines a command prints.

## API

| Function                                          | Purpose                                                                                                                                            |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `importHtml(html, options?)`                      | Reads HTML text. Returns `{ name, template, stylesheet?, convention?, extensions, report }`.                                                       |
| `importHtmlFile(filePath, options?)`              | Reads an HTML file, compiling `stylesheetPath` to CSS first.                                                                                       |
| `importedFiles(result, templatePath, options?)`   | The files an import writes: the template (`.ts`, or `.json` for a `.json` path), `<stem>.styles.css` and, with `report: true`, `<stem>.import.md`. |
| `writeTemplateModule(template, options?)`         | The template as a TypeScript module or as JSON, formatted as Prettier formats it with its default options.                                         |
| `formatReport(report)`, `summarizeReport(report)` | The report as Markdown, or as a few lines.                                                                                                         |

`importHtml` options: `name` (an identifier), `fileName`, `select`,
`stylesheet`, `styles`, `convention`, `namespace` (the word a convention
named alone puts in front of the component's name), `layer` (the cascade
layer the build wraps rules in, `{ name, order? }`), `engineAnnotations` (`true` reads the
input as the engine's own html output), `whitespace` (`'preserve'` keeps
every character of text, for that output) and `variants`.
`importHtmlFile` also takes `stylesheetPath`, `loadPaths` and `compilers`,
the compilers of the stylesheet's language as `compileStylesheetSource`
takes them.

## Limits

- One HTML input gives one component in one state. Several inputs for one
  component are not compared.
- A nested component's markup is imported as elements. Its classes stay
  literal, and the report suggests a component reference.
- From the engine's html output, a two-way value's head comment and a
  routed passthrough's comment stay comments, since they do not carry
  everything their keys need. Both are listed.
- The equivalence check compares values as text, takes the engine's answer
  on which properties decide one another, and builds in the `css` language.
  It does not look at three states at once, at two added classes on
  different elements, or at markup the component does not render itself.
- The stylesheet's `display` decides what is a block only where a rule of
  classes and a tag alone names the element; any other `display` rule that
  names it is listed as a guess.
- A table's `tbody` that the HTML parser adds, a `body`'s attributes and a
  `noscript`'s content read as text are listed, not undone.
- A preprocessor's variables and mixins arrive as the CSS they compile to.

## License

MIT
