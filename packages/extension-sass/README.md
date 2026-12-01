# @js-template-engine/extension-sass

A [Sass](https://sass-lang.com) extension for the
[JS Template Engine](https://github.com/djurnamn/js-template-engine). It
writes a component's stylesheet as SCSS, resolves the Sass source in a
template to plain CSS for every other stylesheet language, and gives
`@include` style keys their meaning.

## Installation

```sh
pnpm add @js-template-engine/extension-sass
```

The package brings Dart Sass (`sass`), which it compiles with when it
resolves Sass source to CSS.

## Usage

Pass the extension to write SCSS:

```ts
import { process } from '@js-template-engine/core';
import { react } from '@js-template-engine/extension-react';
import { sass } from '@js-template-engine/extension-sass';

const result = process(template, {
  extensions: [react(), sass({ loadPaths: ['styles'] })],
  styling: { placement: 'separate-file' },
});
// result.files: Button.tsx, Button.scss
```

Passing it selects the `scss` language: each stylesheet is written as nested
SCSS blocks in a `.scss` file, for your own Sass build to compile.

Pass it with `output: false` beside another language. The build writes that
language, and the extension resolves the Sass source of the template to
plain CSS first:

```ts
process(template, {
  extensions: [react(), sass({ loadPaths: ['styles'], output: false })],
});
// result.files: Button.tsx, its styles resolved to CSS
```

## Options

| Option | |
|---|---|
| `loadPaths` | Directories `@use`, `@forward`, `@import` and `@include` resolve against, as in Sass's own load-path model. |
| `importers` | Dart Sass importer objects tried beside the load paths, such as one that resolves a package's `pkg:` URLs. |
| `output` | `true` (default) writes SCSS. `false` leaves the language to the build and resolves Sass source to CSS for it. |

## What a template can hold

- **`@include` keys.** A style key that starts with `@include` is a mixin
  include. `'@include focus-ring': true` is `@include focus-ring;`, and an
  object value is the include's content block. An include is written where
  it stands among the declarations of its rule, so a declaration after it
  overrides it.
- **A preamble.** The component's `extensions.sass.preamble` is its Sass at
  file scope: `@use` lines, variables and mixins. The component's `style`
  string is written at file scope too, after the preamble.
- **Sass in values and selectors.** `$variables`, functions and `#{...}`
  interpolation.

```ts
const template = {
  type: 'component',
  name: 'Button',
  extensions: { sass: { preamble: "@use 'mixins' as *;" } },
  children: [
    {
      type: 'element',
      tag: 'button',
      attributes: {
        class: 'button',
        style: {
          '@include focus-ring': true,
          padding: '$button-padding',
          ':hover': { '@include elevation(2)': true },
        },
      },
    },
  ],
};
```

## SCSS output

```scss
@use 'mixins' as *;

.button {
  @include focus-ring;
  padding: $button-padding;

  &:hover {
    @include elevation(2);
  }
}
```

A pseudo-selector key nests as `&:hover`, a parent selector (`.ancestor &`)
and an at-rule (`@media`) nest as written, and a modifier of the node's own
class is written `&--large`. Includes, the preamble and Sass values are
written as they stand.

SCSS needs a compile step. Vue and Svelte compile a `<style lang="scss">`
block, so they take it under every placement. React and the html output
take it with the `separate-file` placement.

### The cascade layer order

Sass allows nothing ahead of a stylesheet's `@use` lines and writes each
loaded module's CSS ahead of the stylesheet's own. Under `styling.layer`
with an `order`, each stylesheet therefore loads a generated module first,
`_layer-order.scss`, which holds the `@layer` order statement, so the
statement is first in the compiled CSS. The module is written beside the
stylesheets that load it. `SASS_LAYER_ORDER_FILE` is its file name.

## Resolving to CSS

Under any language other than SCSS, and under the `inline` placement, the
extension compiles each style with Dart Sass and hands the build plain CSS:
mixins expanded, functions and variables evaluated, the preamble's own rules
(`@keyframes`) kept as the component's style. Nothing is compiled for a
component with no include, no load paths and no `pkg:` load.

A mixin, a variable or a function does not come back out as one: what a
language other than SCSS receives is the CSS they resolve to.

A selector that still holds `#{...}` in a build no Sass compile reads is
written as it stands and matches nothing, and the build warns about it.

## Compiling a Sass source

`sassSourceCompilers(options?)` returns the compilers of Sass's two
syntaxes, `{ scss, sass }`, each a function from
`{ text, language, filePath?, loadPaths }` to CSS. It is what a reader of
stylesheet sources takes to read `.scss` and `.sass` files, such as
`compileStylesheetSource` of `@js-template-engine/stylesheet-loader`, which
accepts them in its `compilers` option. `options.importers` lists Dart Sass
importers tried beside the load paths.

## Without the extension

`@js-template-engine/core` takes `styling.language: 'scss'`,
`styling.loadPaths` and `styling.sassImporters` with no extension passed,
and resolves `@include` keys the same way, by handing them to this package.
Passing `sass()` is the same thing said in `extensions`.

## License

MIT
