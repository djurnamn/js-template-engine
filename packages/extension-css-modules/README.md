# @js-template-engine/extension-css-modules

A [CSS Modules](https://github.com/css-modules/css-modules) extension for
the [JS Template Engine](https://github.com/djurnamn/js-template-engine). It
names each component stylesheet `<Name>.module.<extension>` and has the
React, Vue or Svelte component read the classes that stylesheet defines from
its exported names.

## Installation

```sh
pnpm add @js-template-engine/extension-css-modules
```

The project that builds the written components resolves the module: Vite,
webpack and the other bundlers do so for a file named `*.module.css`. This
package renames no class itself.

## Usage

Pass the extension beside a target extension:

```ts
import { process } from '@js-template-engine/core';
import { bem } from '@js-template-engine/extension-bem';
import { cssModules } from '@js-template-engine/extension-css-modules';
import { react } from '@js-template-engine/extension-react';

const result = process(template, {
  extensions: [react(), bem(), cssModules()],
  styling: { placement: 'separate-file' },
});
// result.files: Button.tsx, Button.module.css
```

It is a class scope, passed on its own beside whichever stylesheet language
the build writes: with the Sass extension the stylesheet is
`Button.module.scss`, with the Less extension `Button.module.less`.

## What is written

```tsx
import styles from './Button.module.css';

export function Button({ size, children }: ButtonProps) {
  return (
    <button
      className={
        styles['button'] + (size === 'large' ? ' ' + styles['button--large'] : '')
      }
    >
      {children}
    </button>
  );
}
```

- **Scoped classes.** Each class the component's own stylesheet defines is
  read from the stylesheet's exports, in bracket form: `styles['button']`.
  The classes are read from the rules the stylesheet holds, nested keys and
  conditional styles included.
- **Every other class** stays a plain string: a utility class, a class with
  no rule, a consumer's class, the value of a class expression.
- **Global classes.** A class inside `:global(...)` in a style key stays a
  global name: `':global(.theme-dark) &'` styles the component under a
  class the page sets.

## Targets and placements

| Target | Link | Placements |
|---|---|---|
| React | `import styles from './Button.module.css'` | `separate-file` |
| Svelte | `import styles from './Button.module.css'` in the script | `separate-file` |
| Vue | `<style module>`, classes read from `$style` | `in-file`, `separate-file` |

Each is a processing error:

- the html output, which has no build step to resolve the module;
- a placement outside the target's list, and `stylesheetLink: 'none'`,
  which leaves the component no stylesheet to read its classes from;
- a styling extension that computes classes at run time (the BEM
  extension's `runtime` mode);
- a stylesheet language that brings a class scope of its own
  (vanilla-extract).

## Warnings

The build warns about what a module's renaming breaks:

- a class a selector names that none of the component's nodes carries, such
  as an ancestor class (`.theme-dark &`): it is renamed with the
  component's own, and `:global(.theme-dark)` keeps it global;
- an id in a selector, renamed while the element's `id` keeps its value;
- an animation name with no `@keyframes` in the same stylesheet;
- a string literal in a class expression that names a scoped class;
- a class only a selector the stylesheet's language cannot promise is
  built could define, whose built name cannot be read ahead of the
  stylesheet's build.

## License

MIT
