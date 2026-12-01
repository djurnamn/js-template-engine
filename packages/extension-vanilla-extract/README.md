# @js-template-engine/extension-vanilla-extract

A [vanilla-extract](https://vanilla-extract.style) extension for the
[JS Template Engine](https://github.com/djurnamn/js-template-engine). It writes
a component's stylesheet as a vanilla-extract module, `<Name>.css.ts`, with an
exported `style()` for each class, and the React, Vue or Svelte component
imports that module and reads its classes from it.

## Installation

```sh
pnpm add @js-template-engine/extension-vanilla-extract
```

The project that builds the written components needs a vanilla-extract
bundler integration (its Vite, esbuild, webpack or Next.js plugin) and
`@vanilla-extract/css` 1.21.3 or later. This package does not run
vanilla-extract itself.

## Usage

Pass the extension with a target extension and the `separate-file`
placement:

```ts
import { process } from '@js-template-engine/core';
import { bem } from '@js-template-engine/extension-bem';
import { react } from '@js-template-engine/extension-react';
import { vanillaExtract } from '@js-template-engine/extension-vanilla-extract';

const result = process(template, {
  extensions: [react(), bem(), vanillaExtract()],
  styling: { placement: 'separate-file' },
});
// result.files: Button.tsx, Button.css.ts
```

Passing the extension selects the language. `styling.language` is left
unset, or set to `'vanilla-extract'`; any other value is a processing error,
and so is `'vanilla-extract'` without the extension.

## What is written

The module is written from the component's rules as the engine holds
them, with no CSS text read back. It holds the rules the `css` language
writes for the same template, Sass `@include`s resolved first:

```ts
import { style } from '@vanilla-extract/css';

export const button = style({
  padding: '0.5rem 1rem',
  ':hover': {
    opacity: '0.9',
  },
  '@media': {
    '(min-width: 40rem)': {
      padding: '0.75rem 1.5rem',
    },
  },
});

export const buttonPrimary = style({
  backgroundColor: '#2563eb',
});

export const buttonLabel = style({
  fontWeight: '600',
  selectors: {
    [`.${buttonPrimary} &`]: {
      color: '#fff',
    },
  },
});
```

- **Classes.** Each class a rule names is an exported `style()`, named in
  camel case: `button`, `buttonPrimary` for `button--primary`, `isOpen` for
  `is-open`. A reserved word takes `_` after it and a name already taken a
  number.
- **Nested selectors.** A simple pseudo is a key of the style (`':hover'`),
  any other selector on the class a `selectors` key (`'&:not(:disabled)'`),
  and a rule inside `@media`, `@supports`, `@container`, `@layer`, `@scope`
  or `@starting-style` a key of that at-rule. A media query directly inside
  another is written as one, joined with `and`.
- **Other classes in a selector** are read from their exports,
  `` [`.${buttonPrimary} &`] ``, each declared ahead of the style that reads
  it. A class inside `:global(...)` stays a global class.
- **Everything else.** A rule with no class of the component is a
  `globalStyle()` call, `@keyframes` a `globalKeyframes()` call, `@font-face`
  a `globalFontFace()` call, `@property` a `createGlobalVar()` call and a
  cascade layer a `globalLayer()` call.
- **Values** are strings. A custom property goes under `vars`, a property
  declared twice is an array of its values, and a property or value the
  vanilla-extract types do not cover (one `csstype` does not list, an
  `!important` value) is written in a spread read as no type, so the module
  type-checks whatever it declares.

The component imports the module's exports as a namespace,
`import * as styles from './Button.css'`, and reads each class from it:
`styles.button`, `styles.buttonPrimary`. A class the stylesheet does not
define stays a plain string.

## Rule order

vanilla-extract's build writes the rules of an at-rule after the rules
outside one, and the rules of one at-rule together. A rule that would then
come out ahead of an earlier rule it can override, such as a modifier after
the base's media query setting the same property on the same element, is
written where it keeps its place: inside `'@media': { 'all': { ... } }`,
which is always true and adds no specificity, or as a `globalStyle()` call
after the style. The built CSS gives every element the declarations the
`css` output gives it.

## Unsupported combinations

Each is a processing error:

- the html target, which has no build step to resolve the module;
- the `in-file` and `inline` placements;
- a class scope extension such as CSS Modules (the module's exports are the
  classes) and `styling.nesting: 'native'`;
- `stylesheetLink: 'none'`, and a styling extension that computes classes
  at run time (the BEM extension's `runtime` mode);
- an at-rule the module has no form for (`@import`, `@page`), a rule nested
  in a rule, a media query holding a function (`calc()`, `env()`, `var()`),
  which vanilla-extract's build rejects;
- two rules whose order no arrangement keeps: the later one sits in a media
  query that names a media type, starts with `not` or `only` or uses `or`.

## License

MIT
