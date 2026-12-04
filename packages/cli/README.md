# js-template-engine

The command-line interface for the JS Template Engine. Renders UI components
defined as plain, typed data to React, Vue, and Svelte components or to
annotated HTML and CSS - with styling methodologies (BEM, SUIT CSS, Tailwind) applied
as extensions.

```bash
npx js-template-engine render button.json --target react
```

## Installation

```bash
npm install --save-dev js-template-engine
# or globally:
npm install --global js-template-engine
```

## Commands

### `render <source>`

Renders a template file - or every template in a directory - and writes the
generated files.

```bash
# Annotated HTML and CSS (the default):
js-template-engine render button.json

# A React component with BEM classes:
js-template-engine render button.json --target react --styling bem

# Every template in src/components, as Svelte components, into dist/svelte:
js-template-engine render src/components --target svelte --output-directory dist/svelte
```

| Option | Default | |
|---|---|---|
| `--target <name>` | `html` | `react`, `vue`, `svelte`, or `html` for annotated HTML and CSS |
| `--styling <names>` | - | comma-separated styling extensions (`bem`, `suit`, `tailwind`), applied in order |
| `-o, --output-directory <path>` | `./output` | directory generated files are written to |
| `-n, --component-name <name>` | filename | component name for templates that declare none |
| `--stylesheet-placement <placement>` | `in-file` | where the styles go: `inline` style attributes, `in-file` in the component, or `separate-file` in a stylesheet of their own. The default is `in-file` for every target; a scaffold-ui-kit kit's defaults differ by target (React and html `separate-file`) |
| `--styling-language <language>` | `css` | `css`, or `scss` or `less` for nested output in a `.scss` or `.less` file; the react and html targets require `--stylesheet-placement separate-file` under either. `vanilla-extract` passes the vanilla-extract extension, which writes a `<Name>.css.ts` module with an exported `style()` per class that the component imports and reads its classes from: React, Vue and Svelte only, with `--stylesheet-placement separate-file`; `--styling-class-scope module`, `--styling-nesting native` and `--stylesheet-link none` are errors beside it |
| `--styling-nesting <nesting>` | `flat` | how `--styling-language css` writes nested styles: `flat` rules, or `native` CSS nesting, which a browser reads with no compile step; `native` beside another language is an error |
| `--styling-class-scope <scope>` | `global` | whether the stylesheet's classes are `global` names or local to a CSS Modules stylesheet: `module` writes `<Name>.module.css` (or `.module.scss`, `.module.less`) and reads each class the stylesheet defines from it. React and Svelte need `--stylesheet-placement separate-file`, Vue takes `in-file` too; the html target, `inline` and `--stylesheet-link none` are errors beside it |
| `--stylesheet-link <mode>` | `component` | `component`, or `none` to emit the `separate-file` stylesheet and link it from nowhere - no import, no `<style src>` block, no `<link>`; requires `--stylesheet-placement separate-file` |
| `--styling-layer <name>` | - | cascade layer emitted stylesheet rules are wrapped in; omitted emits them unlayered |
| `--styling-layer-order <names>` | - | comma-separated layer order declared ahead of the wrapper, e.g. `kit.reset,kit.components` |
| `--stylesheet <path>` | - | a CSS, SCSS or Less stylesheet holding the template's styles, attached to its nodes by their classes before rendering; takes one template file |
| `--stylesheet-styling <names>` | `--styling` | the comma-separated styling extensions whose classes the `--stylesheet` names, when they are not `--styling`'s: the stylesheet is read in their classes and written in the render's; takes `--stylesheet` |
| `--load-path <path>` | - | sass load-path directory for resolving `@use`/`@include` in component styles under `--styling-language css`, `less` or `vanilla-extract`, and the imports of a `--stylesheet`; repeatable |
| `--scripting-strategy <strategy>` | - | deprecated and has no effect: no output contains a script; prints a warning, removed in 3.0.0 |
| `--scripting-language <language>` | - | deprecated and has no effect, like `--scripting-strategy` |
| `--bem-element-separator <separator>` | `__` | separator between BEM block and element |
| `--bem-modifier-separator <separator>` | `--` | separator before a BEM modifier |
| `--bem-mode <mode>` | `literal` | `literal` emits BEM class strings; `runtime` emits `use-bem` `bem(...)` calls for the react, vue and svelte targets (the html target keeps the literal classes) |
| `--bem-import-source <package>` | `use-bem` | package the `use-bem` helper is imported from under `--bem-mode runtime` |
| `--naming-namespace <word>` | - | word the naming conventions (`bem`, `suit`) put in front of every component's name: `djui` gives `djui-button` under BEM and `djui-Button` under SUIT CSS |
| `--naming-root <root>` | `named-components` | when a naming convention names a component's root element without a name of its own: `named-components` in a component where some element has a `naming` object (or, in a component with none, where one of the root's variant arms has a `modifier`, a `state` or a `style`), `always` in every component; a root that refers to another component is never named this way |
| `--tailwind-output <output>` | `classes` | `classes` passes utilities through for Tailwind's build; `styles` converts them into the generated CSS; `apply` writes them as `@apply` statements in the rules of the component's own classes, for a Tailwind build of the stylesheet to resolve |
| `--tailwind-reference <specifier>` | `tailwindcss` | with `--tailwind-output apply` or `--tailwind-unconvertible apply`, the stylesheet the `@apply` statements resolve against, written as `@reference` at the end of the component's stylesheet: a package, or a path as the stylesheet reads it (`../app.css`) |
| `--no-tailwind-reference` | - | write no `@reference`, for stylesheets a project imports into its Tailwind entry stylesheet |
| `--tailwind-unconvertible <fallback>` | `error` | with `--tailwind-output styles`, what happens to a utility that cannot be converted: `error` fails the render, `keep-class` leaves it a class, `apply` writes it as an `@apply` statement; each one taken is listed in a warning |
| `--tailwind-dark-selector <selector>` | - | with `--tailwind-output styles`, the selector `dark:` utilities follow instead of `prefers-color-scheme` (`':root[data-mode="dark"] &'`, `'.dark'`) |
| `--tailwind-compiler` | off | with `--tailwind-output styles`, convert utilities through the installed `tailwindcss` (version 4) in place of the built-in table; with `--tailwind-convert-styles`, check a style's default theme variables against the theme before writing them as their utilities |
| `--tailwind-theme <path>` | - | with `--tailwind-output styles`, the theme stylesheet the installed `tailwindcss` compiles utilities against (`@theme` tokens, `@custom-variant`, `@utility`), and with `--tailwind-convert-styles` the theme whose variables become their tokens' utilities (`var(--color-primary)` as `bg-primary`) under `--tailwind-theme-shared`; turns `--tailwind-compiler` on |
| `--tailwind-theme-shared` | off | with `--tailwind-convert-styles` and `--tailwind-theme`, says the theme stylesheet reaches the Tailwind build of the output, so its variables become their tokens' utilities; without it they stay arbitrary values (`bg-[var(--color-primary)]`), since a build that does not load the theme generates no rule for `bg-primary` |
| `--tailwind-preflight-reset` | off | with `--tailwind-output styles` and `--tailwind-compiler` or `--tailwind-theme`, give every element of a converted component the part of Tailwind's preflight that applies to it, in the `base.reset` cascade layer, so the page needs no reset |
| `--tailwind-plain-composition` | off | with `--tailwind-compiler` or `--tailwind-theme`, write shadows, rings, transforms, filters and gradients as plain declarations where the utilities composing them sit in one rule of a node |
| `--tailwind-class-source` | off | with `--tailwind-compiler` or `--tailwind-theme`, read the utilities written in a node's `class` and in the classes of its `conditionalAttributes` entries as if they were written in `extensions.tailwind.classes`; works under every `--tailwind-output` |
| `--tailwind-class-source-except <classes>` | - | with `--tailwind-class-source`, a comma-separated list of the classes that stay the author's although Tailwind has a utility of that name (`container,grid`) |
| `--tailwind-convert-styles` | off | convert each element's authored `style` into Tailwind utility classes |
| `--tailwind-class-merge-import-source <module>` | - | with `--styling tailwind` and `--tailwind-output classes`, the module of a function the react, vue and svelte targets pass a node's utilities through where they meet a class decided at run time, so the later class replaces a utility it collides with (`tailwind-merge`); takes `--tailwind-class-merge-name` |
| `--tailwind-class-merge-name <name>` | - | the name that module exports the function under, an identifier that is no reserved word (`twMerge`); takes `--tailwind-class-merge-import-source` |
| `--tailwind-unconverted-styles <fallback>` | `error` | with `--tailwind-convert-styles`, what happens to a declaration or nested key with no utility form: `error` fails the render, `keep-style` leaves it a rule of the element's class, with a warning |
| `--svelte-mode <mode>` | `legacy` | `legacy` emits classic Svelte components; `runes` emits Svelte 5 runes components (`$props()`, snippets, event attributes) |

`--framework` and `--styling-strategy` are deprecated aliases of `--target`
and `--stylesheet-placement`: they print a warning and are removed in 3.0.0.

With `--tailwind-compiler` or `--tailwind-theme`, utilities of the theme
refer to its variables (`var(--color-primary)`), so the command also writes
`tailwind-theme.css` into the output directory: the theme's variable blocks
and base rules as plain CSS, with the theme variables the rendered
templates use. A page loads it once beside the rendered files. Both flags
are an error without `--styling tailwind --tailwind-output styles`, unless
`--tailwind-convert-styles` or `--tailwind-class-source` is set: the first
reads the theme's variables (as their tokens' utilities with
`--tailwind-theme-shared`),
the second asks the compiler which classes are utilities, both under every
output, and no theme file is written where no utility is converted to
CSS. With `--tailwind-preflight-reset` the theme file also holds
preflight's rules for the page itself, `html` and `body`, and each
rendered stylesheet resets its own elements; the flag takes
`--tailwind-output styles` and is an error under another output. The
three flags `--tailwind-preflight-reset`, `--tailwind-plain-composition`
and `--tailwind-class-source` are an error without the compiler.

`--tailwind-output apply` leaves the utilities for the Tailwind build of
the project the component goes into, so it takes a scripted `--target` and
a stylesheet that build reads: `--stylesheet-placement separate-file`, or
`in-file` for `vue` and `svelte`. The html target, the `inline` placement
and react's `in-file` placement are errors, as they are where
`--tailwind-unconvertible apply` writes a statement.

```sh
js-template-engine render button.ts --target react --styling bem,tailwind \
  --tailwind-output apply --tailwind-reference ../styles/app.css \
  --stylesheet-placement separate-file
```

`--stylesheet` renders a template that keeps its styles in a stylesheet of
its own. Each rule is attached to the node its selector names, by a class
the node has: a literal class, or one `--styling bem` writes for its
`naming`. The other styling flags then apply as they do to styles written
in the template. An SCSS or Less stylesheet is compiled first, except
that under `--styling-language scss` an SCSS one is read as SCSS, so the
SCSS written keeps its `@include`s, `@use` lines and variables (see the
[styling guide](https://github.com/djurnamn/js-template-engine/blob/main/documentation/styling.md#a-stylesheet-beside-the-template)).

```bash
js-template-engine render card.json --styling bem --stylesheet card.styles.scss --target vue
```

A stylesheet written for another styling than the render's names that
styling with `--stylesheet-styling`, which takes the names `--styling`
takes and the same naming flags. Each class is paired with the class the
render gives the same node, modifier or state, and the rules are written
in the render's classes:

```bash
js-template-engine render card.json --styling suit --stylesheet card.styles.css --stylesheet-styling bem
```

`.card--large .card__title` comes out as `.Card--large .Card-title`. A
class the render gives no class for is an error naming the rule, its line,
the class and both stylings, and a key of the template's own styles that
names a class of `--stylesheet-styling` no node carries in the render is a
warning.

A rule naming a class no node carries is an error that lists the
component's classes, and so are a node styled both in the template and in
the stylesheet, and rules the build would write in an order that could
change which one wins. The
[stylesheet loader](https://github.com/djurnamn/js-template-engine/tree/main/packages/stylesheet-loader)
documents the matching rules.

Warnings are printed to stderr; written files are listed on stdout. When a
template in a directory fails, each of its errors is printed on its own
line, the remaining templates still render and the command exits non-zero.

### `validate <source>`

Validates a template file - or every template in a directory - against the
template format, without writing anything. A template is checked for every
target the CLI renders with, so a name the React, Vue or Svelte output
declares itself cannot name a prop, slot or binding.

```bash
js-template-engine validate src/components
```

Each valid template is confirmed on stdout; each invalid one is reported on
stderr, one line per violation with the path of the offending node. The
command exits non-zero when any template is invalid.

### `import <source>`

Writes a template from a static HTML file and, optionally, its stylesheet,
for a person to finish. It is a start on a port: static HTML holds no props,
events, conditions, iteration or slots, so none are written, and what is
left is listed.

```bash
js-template-engine import card.html --stylesheet card.css --report
```

| Flag | Meaning |
|---|---|
| `--stylesheet <path>` | The component's CSS, SCSS, Sass or Less stylesheet. Omitted, the HTML's own `<style>` elements are read. |
| `--name <name>` | The component's name. Defaults to the source filename in PascalCase. |
| `--convention <bem\|suit\|none>` | The naming convention the classes are read with. Omitted, both are tried and the one that explains more classes is used; `none` keeps every class as written. |
| `--naming-namespace <word>` | The word the convention puts in front of every component's name, as `render` takes it, with or without `--convention`. |
| `--styles <sibling\|inline>` | Where the styles are kept: `<name>.styles.css` beside the template (the default), or style objects in the template. |
| `--output <path>` | The template file: a `.ts` module, or a `.json` file. Defaults to `<name>.ts` in the working directory. |
| `--select <selector>` | The one element to import, for HTML that holds more than the component. |
| `--report` | Also writes the report beside the template, as `<name>.import.md`. |
| `--force` | Overwrites existing files. |
| `--styling-layer <name>`, `--styling-layer-order <names>` | The cascade layer the build wraps the component's rules in, as `render` takes them. The import checks its result built in that layer, and reads a stylesheet whose rules sit in one `@layer` block of that name without the block. |
| `--engine-annotations` | Reads the input as the engine's own html output: its marker comments and `{{ expression }}` placeholders become the nodes and expressions they stand for, each listed. Without it every comment stays a comment and every brace stays text. |
| `--load-path <path>` | A directory the imports of an SCSS, Sass or Less stylesheet resolve against (repeatable). |

Written files are listed on stdout, followed by a summary: how much was
left, guessed and inferred, the naming convention with its score, and one
line for each thing left or guessed with the path of its node. The
stylesheet is written beside the template exactly as given when every rule
of it attaches to a node; when one does not, the whole stylesheet is kept
in the template's `style` as written and no file is written for it. A template
with a required edit, such as a variant waiting for its condition, fails
`validate` until the edit is made. The command exits non-zero when the HTML
cannot be imported or a file exists and `--force` is not given. The
[html-importer README](https://github.com/djurnamn/js-template-engine/tree/main/packages/html-importer)
documents what is read, the report and the limits.

## Template files

A template is plain serializable data, so the CLI accepts it in several
forms:

- **`.json`** - the transport form.
- **`.ts`, `.js`, `.mjs`, `.cjs`** - a module whose default export is the
  template. TypeScript files are loaded directly; no build step is needed.

<!-- example: cli-button -->
```ts
// button.ts
import { defineTemplate } from '@js-template-engine/types';

export default defineTemplate({
  type: 'component',
  name: 'Button',
  script: "function handleClick() {\n  console.log('clicked');\n}",
  children: [
    {
      type: 'element',
      tag: 'button',
      attributes: { class: ['button'] },
      events: [{ name: 'click', handler: 'handleClick' }],
      children: [{ type: 'text', content: 'Click me' }],
    },
  ],
});
```

```bash
js-template-engine render button.ts --target vue
# wrote output/Button.vue
```

When a directory is given, every template file directly inside it is
rendered; subdirectories are not searched.

## Component names

The name decides the generated file names (`Button.tsx`, `Button.vue`, ...)
and the component identifier inside them. It is resolved in order:

1. the template's own `name`, when it has a `component` root;
2. the `--component-name` flag;
3. the source filename, PascalCased (`icon-badge.json` → `IconBadge`).

## Programmatic use

The CLI is a thin shell over `@js-template-engine/core`. For build scripts
and tooling, use the engine directly - extensions are passed as objects, no
name mapping involved:

<!-- example: cli-process -->
```ts
import { process } from '@js-template-engine/core';
import { react } from '@js-template-engine/extension-react';
import { bem } from '@js-template-engine/extension-bem';

const result = process(template, { extensions: [react(), bem()] });
// result.files → [{ path: 'Button.tsx', content: '...' }]
```

The CLI's `--target` and `--styling` flags cover the published
extensions. A stylesheet language and a class scope are extensions too, and
the CLI passes the one each flag names: `--styling-language scss` is
`sass()` from `@js-template-engine/extension-sass`, `less` is `less()` from
`@js-template-engine/extension-less`, `vanilla-extract` is
`vanillaExtract()` from `@js-template-engine/extension-vanilla-extract`,
and `--styling-class-scope module` is `cssModules()` from
`@js-template-engine/extension-css-modules`. `--load-path` gives the Sass
extension its load paths under every language.
