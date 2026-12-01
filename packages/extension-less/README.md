# @js-template-engine/extension-less

A [Less](https://lesscss.org) extension for the
[JS Template Engine](https://github.com/djurnamn/js-template-engine). It
writes a component's stylesheet as nested Less blocks in a `.less` file,
which compile to the CSS the `css` language writes for the same template.

## Installation

```sh
pnpm add @js-template-engine/extension-less
```

The project that builds the written components compiles the `.less` files
with its own Less. This package does not run Less itself.

## Usage

Pass the extension beside a target extension:

```ts
import { process } from '@js-template-engine/core';
import { bem } from '@js-template-engine/extension-bem';
import { react } from '@js-template-engine/extension-react';
import { less } from '@js-template-engine/extension-less';

const result = process(template, {
  extensions: [react(), bem(), less()],
  styling: { placement: 'separate-file' },
});
// result.files: Button.tsx, Button.less
```

Passing the extension selects the language. `styling.language` is left
unset, or set to `'less'`; any other value is a processing error, and so is
`'less'` without the extension.

## What is written

```less
.button {
  padding: 0.5rem 1rem;
  width: ~"calc(100% - 2rem)";

  &:hover {
    opacity: 0.9;
  }

  @media (min-width: 40rem) {
    padding: 0.75rem 1.5rem;
  }
}
```

- **Nesting.** A pseudo-selector key nests as `&:hover`, a parent selector
  (`.ancestor &`) nests as written, and a modifier of the node's own class
  is written `&--large`. `@media`, `@supports`, `@container` and `@layer`
  nest inside the block. Any other at-rule is written at the top level
  around the node's selector, since Less does not lift it out of a rule.
- **Values.** A template's styles are CSS, and Less reads some CSS as its
  own syntax: arithmetic (`2vw + 1rem`), functions it runs itself (`max()`,
  `rgb()`), `@name` as a variable. A value Less would change is written as a
  Less escape, `~"..."`, which Less writes out as it stands under every
  `math` mode. A value made of plain tokens is written as it is.
- **At-rule preludes.** A media query Less could read as arithmetic
  (`(min-aspect-ratio: 16/9)`) takes its prelude from a variable holding it
  as an escape.
- **Statement at-rules.** A statement key (`'@apply px-4': true`) is written
  with its prelude as an escape.
- **The component's `style` string** is written through the same escapes,
  and an `@import` in it stays a plain CSS import (`@import (css) ...`).
- **The cascade layer** wraps the rules, with the `@layer` order statement
  ahead of it.

Less is an output only. A template holds no Less: a key or a value in Less's
own syntax (an `:extend()`, a guard, a mixin call, `@{...}` interpolation, a
Less variable) is a processing error that names it.

Sass source in a template (`@include` keys, a Sass preamble) is resolved to
CSS before the stylesheet is written.

## Placements

Less needs a compile step. Vue and Svelte compile a `<style lang="less">`
block, so they take it under every placement. React and the html output
take it with the `separate-file` placement; `in-file` and `inline` are a
processing error there.

`styling.nesting: 'native'` belongs to the `css` language and is a
processing error beside this extension.

## Compiling a Less source

`lessSourceCompilers()` returns `{ less }`, a function from
`{ text, filePath?, loadPaths }` to a promise of CSS. It is what a reader of
stylesheet sources takes to read `.less` files, such as
`compileStylesheetSource` of `@js-template-engine/stylesheet-loader`, which
accepts it in its `compilers` option. It compiles with the `less` package,
an optional peer dependency needed only for this; writing Less needs none.

## License

MIT
