# @js-template-engine/extension-tailwind

The Tailwind styling extension. Contributes utility classes to components
defined as plain, typed data - alongside any target extension, or on the
html target the engine renders itself. It also converts between utilities and CSS
in either direction - `tailwind({ output: 'styles' })` turns the utilities
into self-contained CSS, and `tailwind({ convertStyles: true })` turns an
element's authored CSS into utilities - so the authored format and the
shipped format become independent choices. `tailwind({ output: 'apply' })`
keeps the utilities and moves them out of the markup, into `@apply`
statements under each component's own classes.

<!-- example: tailwind-process -->
```ts
import { process } from '@js-template-engine/core';
import { tailwind } from '@js-template-engine/extension-tailwind';
import { defineTemplate } from '@js-template-engine/types';

const template = defineTemplate({
  type: 'component',
  name: 'Button',
  children: [
    {
      type: 'element',
      tag: 'button',
      attributes: { class: ['button'] },
      extensions: {
        tailwind: { classes: ['px-4', 'py-2', 'rounded', 'hover:bg-blue-700'] },
      },
      children: [{ type: 'text', content: 'Save' }],
    },
  ],
});

const result = process(template, { extensions: [tailwind()] });
// <button class="button px-4 py-2 rounded hover:bg-blue-700">Save</button>
```

## Node overrides

Each element node opts in through its `extensions.tailwind` block:

| Key | Type | Effect |
|---|---|---|
| `classes` | `string[]` or `string` | Utility classes, contributed in declared order. |

The array form is canonical; a space-separated string is accepted and
normalized. Contributed classes are appended after the node's static
`attributes.class` list, with duplicates dropped (the first occurrence
wins).

## Choosing an output

`output` decides where a node's utilities end up, and with that what a
project needs in order to use the components:

| `output` | In the markup | In the stylesheet | What the project needs |
|---|---|---|---|
| `'classes'` (default) | the utility classes | nothing from the utilities | A Tailwind build that scans the components and has the theme they name. |
| `'styles'` | the node's own class | plain CSS, converted from the utilities | Nothing. With a `compiler` and a theme, one compiled theme stylesheet on the page. |
| `'apply'` | the node's own class | `@apply` statements under that class | A Tailwind version 4 build that processes the components' stylesheets. |

- **`'classes'`** suits a kit whose users already write Tailwind: the
  components read like theirs, and their build generates the CSS.
- **`'styles'`** suits a kit for projects without Tailwind. The built-in
  table converts [a subset](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-utilities-to-css.md#the-supported-subset) of Tailwind against the
  default theme; a [compiler](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-through-the-tailwind-compiler.md)
  converts everything the installed `tailwindcss` and the kit's theme
  define, and fixes the theme's values at the kit's build.
- **`'apply'`** suits a kit for Tailwind projects that want semantic class
  names in the markup and the project's own theme behind them. Nothing is
  converted, so every utility, variant and theme token of the project's
  Tailwind works, and a change to the project's theme reaches the
  components.

Under `'styles'` and `'apply'` a node needs a selector for its rule: its
first semantic class, such as the one a naming extension writes, or a
generated `data-jte-node` attribute when it has none. A variant arm or a
conditional entry with no class for its rule sets a generated
`data-jte-<component>-<n>` attribute of its own while its condition holds, and
the rule selects that.

Two more options say what happens where a conversion has no answer, in
place of the processing error it is by default; see
[Fallbacks](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/fallbacks.md). With a compiler, three options shape the
converted CSS and what is read into it:
[`preflightReset`](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-through-the-tailwind-compiler.md#a-reset-from-preflight) gives every element its part
of Tailwind's preflight,
[`plainComposition`](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-through-the-tailwind-compiler.md#plain-declarations-for-composed-utilities) writes
shadows, rings and transforms without Tailwind's custom properties where
that changes nothing, and
[`classSource`](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-through-the-tailwind-compiler.md#utilities-written-in-class) reads the utilities an author
wrote in `class`.

## Pass-through by default

Under the default `output: 'classes'`, the classes pass through verbatim.
Responsive and pseudo-class variants are spelled inline (`md:px-6`,
`hover:bg-blue-700`), and the extension parses, validates, and converts
nothing - the generated markup is meant to be processed by Tailwind's own
build, which scans your output files for the classes it should emit.

Because utility classes are shared across nodes by design, generated CSS
(nested styles such as `':hover'` blocks on a node) never uses them as
selectors; nodes without a semantic class are targeted through a generated
`data-jte-node` attribute instead.

Utilities that depend on a prop or a condition go on the node's `variants`
(below). A plain class in the node's `conditionalAttributes` is rendered as
written by every build and is never converted.

## Letting a consumer's class win

A class list has no cascade. When a component whose root carries `h-9`
is given `class="h-12"`, the element has both classes, and the one that
applies is the one Tailwind writes later in its stylesheet: `h-12` over
`h-9`, but `h-9` over `h-8`, and `px-4` over a consumer's `p-2`. The same
holds inside a component, between a node's `px-4` and a variant arm's
`px-2`. Kits written by hand solve this with a merge function around the
class list. `classMerge` names that function, and the React, Vue and
Svelte output calls it where it is needed:

```ts
tailwind({ classMerge: { importSource: 'tailwind-merge', name: 'twMerge' } });
```

```tsx
import { twMerge } from 'tailwind-merge';

<button
  {...rest}
  className={twMerge('inline-flex h-9 px-4', size === 'large' ? 'h-10 px-6' : '', className)}
>
```

With the option, one rule holds for every component of the build: **the
later class wins**. The order is the rendered one: the node's utilities,
then each variant arm's in the order of the arms, then each class
expression, then the consumer's class. With `tailwind-merge` a later
utility replaces an earlier one that sets the same thing, so `px-6`
replaces `px-4`, `h-12` replaces `h-9` or `h-10`, and `mt-4` is simply
added. Each argument is a string or a falsy value, and the result is a
class string.

- **Which nodes call it.** A node calls the function when its class list
  holds utilities of the extension together with a class decided when
  the component runs: a utility under a condition (a variant arm's, one
  converted from a conditional style), a class expression, which is also
  how a node spreading `rest` reads the consumer's class, or the
  consumer's class on a passthrough root. A node with only unconditional
  utilities keeps its literal class, and a component with no calling
  node imports nothing. Without the option no node calls anything.
- **Only the extension's utilities pass through it.** The arguments are
  the classes of `extensions.tailwind.classes`, on the node and on its
  arms, the ones `convertStyles` writes, and the run-time classes. Every
  other class is joined in front of the call's result: a class written
  in `attributes.class` or `conditionalAttributes`, and the classes of a
  naming convention. So beside `bem()`, a component named Grid keeps its
  `grid` class when a consumer passes `flex`, which `tailwind-merge`
  would otherwise read as replacing Tailwind's `grid` utility:

  ```tsx
  className={['grid', dense ? 'grid--dense' : '', twMerge('w-full gap-2', dense ? 'gap-1' : '', className)].filter(Boolean).join(' ')}
  ```

  A utility meant to take part in the merge therefore belongs in
  `extensions.tailwind.classes`, not in `attributes.class`.
- **The html output cannot run a function.** It renders every literal
  class, so where two utilities collide both are on the element and
  Tailwind's stylesheet decides, as without the option. The build's
  warning about a variant arm's utility that Tailwind would not apply
  says so: under `classMerge` the arm's utility applies in React, Vue and
  Svelte, and the html output still carries both. A kit that also
  delivers html keeps colliding utilities out of the node, in the
  variant's other arms.
- **`importSource` is written as given.** It is a package, or a path or
  alias the project the component lands in resolves, so a kit can ship a
  function of its own, such as one built with `extendTailwindMerge` for
  the kit's theme scales:

  ```ts
  tailwind({ classMerge: { importSource: '@/lib/class-names', name: 'cn' } });
  ```

- **`name` is reserved in the component.** It is an identifier that is
  no reserved word, and the component imports the function under it, so
  a prop, a slot or an import of the template's own with that name is an
  error that names the option.
- **The generated code depends on the module.** The extension does not.
  A kit lists the package among its dependencies, and a project that
  copies a component installs it.
- **In Vue** a class expression and the consumer's class may each be a
  string, an array or an object, so the call reads them through Vue's
  `normalizeClass`, and the root binds the consumer's other attributes
  without the class, which the call already holds.
- **In Svelte** the node's condition-gated classes are arguments of the
  call, or entries beside it, in place of `class:` directives, in both
  modes. In runes mode the consumer's class may be a string, an array or
  an object, so the call reads it through a generated `consumerClassText`
  helper that joins it into one string.
- **`output: 'classes'` only.** Under `'styles'` and `'apply'` the option
  is an error when the extension is created: the utilities are rules of
  the component's stylesheet there, so the class list holds none to
  merge, and a consumer's class meets those rules in the cascade.

## Variants with utilities

A node's `variants` state its condition-gated styling once: one arm per
value of a prop, or one arm for a condition with an optional `otherwise`.
An arm carries its utilities under `extensions.tailwind.classes`, in the
same shape as the node's:

<!-- example: tailwind-variants -->
```ts
defineTemplate({
  type: 'component',
  name: 'Badge',
  props: {
    variant: { type: "'default' | 'outline'", default: 'default' },
    interactive: { type: 'boolean', default: false },
  },
  children: [
    {
      type: 'element',
      tag: 'span',
      naming: {},
      extensions: {
        tailwind: { classes: 'inline-flex rounded-md border px-2 text-xs' },
      },
      variants: [
        {
          prop: 'variant',
          values: {
            default: {
              extensions: {
                tailwind: {
                  classes: 'border-transparent bg-slate-900 text-white',
                },
              },
            },
            outline: {
              extensions: {
                tailwind: { classes: 'border-slate-200 text-slate-950' },
              },
            },
          },
        },
        {
          condition: 'interactive',
          modifier: 'interactive',
          extensions: {
            tailwind: { classes: 'cursor-pointer hover:opacity-80' },
          },
          otherwise: {
            extensions: { tailwind: { classes: 'cursor-default' } },
          },
        },
      ],
      children: [{ type: 'slot' }],
    },
  ],
});
```

With `tailwind()` each arm's utilities are classes on the arm's condition,
after the node's own, through the target's conditional mechanism. React:

```text
className={'inline-flex rounded-md border px-2 text-xs'
  + (variant === 'default' ? ' border-transparent bg-slate-900 text-white' : '')
  + (variant === 'outline' ? ' border-slate-200 text-slate-950' : '')
  + (interactive ? ' cursor-pointer hover:opacity-80' : '')
  + (!(interactive) ? ' cursor-default' : '')}
```

The `naming` and the `modifier` render nothing in this build: no naming
extension is in it. They are what lets the same template build as CSS.
With `[bem(), tailwind({ output: 'styles' })]` no utility reaches the
markup; each arm's utilities become the rule of the class `bem()` writes
for the arm's modifier, and the `otherwise` arm, which has no class of its
own, the rule of the node without that class:

```css
.badge { display: inline-flex; border-radius: 0.375rem; /* ... */ }
.badge:where(:not(.badge--interactive)) { cursor: default; }
.badge--default { border-color: transparent; /* ... */ }
.badge--outline { border-color: oklch(92.9% 0.013 255.508); /* ... */ }
.badge--interactive { cursor: pointer; }
@media (hover: hover) { .badge--interactive:hover { opacity: 80%; } }
```

```text
className={'badge' + (variant === 'default' ? ' badge--default' : '')
  + (variant === 'outline' ? ' badge--outline' : '')
  + (interactive ? ' badge--interactive' : '')}
```

An arm's utilities convert as a node's do, through the built-in table or
the compiler, and merge beneath a `style` the arm authors itself. The
component's stylesheet gets the `@property` and `@keyframes` rules the
arms' utilities bring with the node's.

Three things to know:

- **Built as CSS, an arm without a class gets a marker.** A rule needs a
  selector. An arm's class is the first choice: a `modifier` or `state` on
  a node with a `naming`, in a build with a naming extension, or a literal
  `class` on the arm. Without one, the arm sets a generated attribute while
  its condition holds, `data-jte-badge-0="Badge"`, and its utilities are the
  rule of `[data-jte-badge-0="Badge"]`, so a kit with no naming extension
  converts too. A `style` the arm writes itself joins that rule, beneath
  which the utilities sit. The attribute only links the element to its
  rule; it is not a class to style from outside. Under `output: 'classes'`
  no class or attribute is needed.
- **A `group` or `peer` marker on an arm** stays a class of the arm in
  both outputs: the element is the group or the peer while the arm's
  condition holds.
- **Under `output: 'classes'`, an arm's utility may never apply.** Built
  as CSS, an arm's rule overrides the node's and an earlier arm's. As
  classes they are all on the element together, and Tailwind orders
  utilities by variant and by property, not by condition: with `px-4` on
  the node and `p-2` on an arm, Tailwind writes `px-4` later and it wins.
  The extension compares the
  node's utilities with each arm's, and the arms with each other where
  their conditions can hold together, and warns once per node with every
  pair that Tailwind would not apply as the CSS build does, naming the
  utility that applies instead. Move the overridden utility into the
  variant's other arms or an `otherwise`. The comparison reads utilities
  through the built-in table; pass a `compiler` (below) and the order of
  two utilities is the installed Tailwind's.

### From a cva configuration

A component written with [cva](https://cva.style) holds its variants in a
configuration: base classes, the classes of each value of each variant,
the defaults, and the classes of value combinations. `fromCva` takes the
same two arguments as `cva()` and returns that configuration as template
data, so a configuration can be pasted from the component as it is:

<!-- example: tailwind-from-cva -->
```ts
import { fromCva } from '@js-template-engine/extension-tailwind/cva';
import { defineTemplate } from '@js-template-engine/types';

const buttonVariants = fromCva('inline-flex items-center rounded-md text-sm', {
  variants: {
    variant: {
      default: 'bg-slate-900 text-white hover:bg-slate-900/90',
      outline: 'border border-slate-200 bg-white hover:bg-slate-100',
      ghost: '',
    },
    size: {
      default: 'h-9 px-4',
      sm: 'h-8 px-3',
      icon: 'size-9',
    },
  },
  defaultVariants: { variant: 'default', size: 'default' },
  compoundVariants: [{ variant: 'outline', size: 'sm', class: 'border-2' }],
});

export default defineTemplate({
  type: 'component',
  name: 'Button',
  props: { ...buttonVariants.props },
  children: [
    {
      type: 'element',
      tag: 'button',
      naming: {},
      ...buttonVariants.node,
      children: [{ type: 'slot' }],
    },
  ],
});
```

`buttonVariants.node` holds the element's `extensions.tailwind.classes`
(the base classes) and its `variants`; `buttonVariants.props` holds one
prop per variant, typed as the union of its value keys and defaulting to
its `defaultVariants` value:
`variant: { type: "'default' | 'outline' | 'ghost'", default: 'default' }`.
Both are plain template data, the same an author writes by hand, so the
template builds under every target and every styling: as classes with
`tailwind()`, as CSS with `[bem(), tailwind({ output: 'styles' })]`. An
element with a block of another extension writes its `extensions` after
the spread, with the Tailwind block in it:
`extensions: { ...buttonVariants.node.extensions, vue: { ... } }`.

How the configuration becomes variants:

- **Each variant** becomes a prop variant with one arm per value, its
  classes under the arm's `extensions.tailwind.classes`. A string is kept
  as written and a list of strings as a list. A value whose classes are
  empty (`ghost: ''`) still gets an arm, which turns on its modifier and
  adds no utility.
- **Modifiers.** An arm's modifier is its value key. Where a variant has a
  value key an earlier variant already has as a modifier, such as `size`'s
  `default` after `variant`'s, every arm of the later variant is named
  `<variant>-<value>` instead: `size-default`, `size-sm`, `size-icon`. Under
  `bem()` the classes are `button--default` and `button--size-default`,
  each with its own rule. Two modifiers count as one when a naming
  convention's casing writes them alike, under kebab, snake, camel or
  pascal casing, so `Large` after `large` is renamed too. Two arms of one
  variant that would still share a class, such as `iconSm` and `icon-sm`,
  are an error naming both.
- **Boolean variants.** A variant whose value keys are `true`, `false` or
  both is a `boolean` prop. Its `true` arm holds under the prop with the
  modifier `<variant>`, its `false` arm under `<variant> === false` with
  the modifier `not-<variant>`.
- **Number variants.** A variant whose value keys are all numbers, such as
  `columns: { 1: ..., 2: ... }`, is a prop typed `1 | 2` and compared as a
  number, `columns === 1`, as cva compares the number a component is
  given.
- **Compound variants** become condition variants after every variant's
  arms, as cva writes their classes last. The condition joins each
  variant the entry names with `&&`, `variant === 'outline' && size ===
  'sm'`, and a list of values reads as alternatives, `(variant === 'ghost'
  || variant === 'outline')`. The entry's `class` and `className` are its
  utilities, `class` first, and its modifier joins `<variant>-<value>` for
  each variant it names: `variant-outline-size-sm`, with `-or-` between the
  values of a list. Where an arm already has that name, as `size-sm` for
  an entry naming only `size: 'sm'`, the modifier ends in `-compound`.
- **Values as cva compares them.** A default or a compound value is of
  the variant's kind: a string for a variant of strings, a number for a
  variant of numbers, `true` or `false` for a boolean variant. cva
  compares a compound value strictly with the prop, so the string `'true'`
  would never match a boolean prop, and `fromCva` refuses it rather than
  writing an arm that never applies.

`fromCva` checks the configuration and throws, naming the variant and the
value: a variant name that is not an identifier, a JavaScript reserved
word (`class`, `default`), a name every target takes for the element's own
attributes (`className`, `style`, `ref`, `element`) or a name the
generated components declare (`bem`); a value key with no letter or digit,
such as `''`; a variant mixing booleans, numbers and strings; a class
value that is not a string or a list of strings; a default or a compound
value that is not one of the variant's values or not of its kind; a
compound entry naming a variant the configuration does not declare, or
naming none; and two arms that would share a class. A name one target's
output declares, such as React's `props`, is an error of that target's
build, naming the prop. Its types read the value keys from the
configuration, so TypeScript reports a default or a compound value that is
not one of them where it is written.

The configuration is read when the template is built. Classes a component
puts together while it runs, outside a configuration, are not read.

## Converting utilities to CSS

`tailwind({ output: 'styles' })` contributes no utility classes: it converts
each node's utilities into plain CSS against the bundled Tailwind v4 default
theme, and the output needs no Tailwind build behind it.
[Converting utilities to CSS](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-utilities-to-css.md) covers
variant and rule order, attribute, group and peer variants, rings and
shadows, dark mode under a selector, the supported subset and a reset for
converted CSS.

## Converting through the Tailwind compiler

`loadTailwindCompiler` loads the `tailwindcss` installed beside the
templates, with the kit's theme stylesheet, and
`tailwind({ output: 'styles', compiler })` converts through it in place of
the built-in table.
[Converting through the Tailwind compiler](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-through-the-tailwind-compiler.md)
covers what converts differently, the theme a page loads, a reset from
preflight, plain declarations for composed utilities, utilities written in
`class` and dark mode with a compiler.

## Writing `@apply` statements

`tailwind({ output: 'apply' })` writes each node's utilities as one `@apply`
statement, the first line of the rule of the node's own class, for the
Tailwind build of the project that uses the components to resolve.
[Writing `@apply` statements](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/writing-apply-statements.md) covers the
`@reference` and what the statements build with.

## Fallbacks

Converting utilities to CSS, and CSS to utilities, is partial in both
directions, and whatever does not convert is a processing error by default.
`unconvertible` and `unconvertedStyles` declare a fallback instead; see
[Fallbacks](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/fallbacks.md).

## Converting CSS to utilities

`tailwind({ convertStyles: true })` is the inverse of `output: 'styles'`:
each element's authored `style` object becomes Tailwind utility classes,
resolved against the same bundled default theme, and with a `compiler`
against the kit's theme too, with `themeShared` for a theme the
consumer's Tailwind build imports: `var(--color-primary)` becomes
`bg-primary`.
[Converting CSS to utilities](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/documentation/converting-css-to-utilities.md) covers
named utilities, theme variables, nested keys that convert, rules that
stay CSS and styles through variants.

## Combining with a target

Pass `tailwind()` together with a target extension to get the same
classes in every target:

<!-- example: tailwind-targets -->
```ts
process(template, { extensions: [react(), tailwind()] });
process(template, { extensions: [vue(), tailwind()] });
process(template, { extensions: [svelte(), tailwind()] });
```

With more than one styling extension, classes are contributed in the order
the extensions appear in `extensions`.

## License

MIT
