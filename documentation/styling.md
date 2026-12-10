# Styling

A component's styles are stored in one form and delivered in another, and
the two are independent choices. The author stores them where it suits the
kit: as style objects on the nodes, as Tailwind utilities, or in a stylesheet
beside the template. A build then delivers them under a class naming, a class
kind (semantic classes with a stylesheet, or utility classes), a stylesheet
language, a class scope and a stylesheet placement. Every source is read into
the same style object on each node and every output is written from it, so
any source builds as any output that can express it.

This page goes through each choice: what the options are, a small example,
and what the choice asks of the people who use the components. It is a guide,
not the reference; each section links to the package that documents the
details. The examples call `process()` from `@js-template-engine/core`; the
`js-template-engine` command line and a
[scaffold-ui-kit](https://github.com/djurnamn/scaffold-ui-kit) kit take the
same choices as flags and configuration keys, named in each section.

## Where styles live

### Style objects on the nodes

A node's `style` is a nested object: declarations, with pseudo-classes,
at-rules and other selectors as nested keys.

<!-- example: styling-style-objects -->
```ts
{
  type: 'element',
  tag: 'button',
  attributes: {
    class: ['button'],
    type: 'button',
    style: {
      padding: '0.5rem 1rem',
      borderRadius: '0.375rem',
      ':hover': { opacity: 0.9 },
      '@media (min-width: 48rem)': { padding: '0.75rem 1.5rem' },
    },
  },
  children: [{ type: 'slot' }],
}
```

```css
.button {
  padding: 0.5rem 1rem;
  border-radius: 0.375rem;
}

.button:hover {
  opacity: 0.9;
}

@media (min-width: 48rem) {
  .button {
    padding: 0.75rem 1.5rem;
  }
}
```

This is the form every other source is read into, and the one with nothing
left to convert. It asks nothing of a consumer beyond what the chosen output
asks. The [getting-started guide](getting-started.md#styles-and-stylesheet-placement)
covers selectors, Sass `@include`s and the component-level `style`.

### Tailwind utilities

A node carries utilities under `extensions.tailwind.classes`, written as
Tailwind writes them, variants included.

<!-- example: styling-utilities -->
```ts
{
  type: 'element',
  tag: 'button',
  attributes: { class: ['button'], type: 'button' },
  extensions: {
    tailwind: {
      classes: ['px-4', 'py-2', 'rounded-md', 'hover:opacity-90', 'md:px-6'],
    },
  },
  children: [{ type: 'slot' }],
}
```

With `tailwind()` from `@js-template-engine/extension-tailwind` in the build
(`--styling tailwind`), the utilities are classes on the element:

```text
<button class="button px-4 py-2 rounded-md hover:opacity-90 md:px-6" type="button">
```

Delivered this way, the components need a Tailwind build in the consuming
project that scans the files they are in. The same utilities can be
delivered as plain CSS instead; see
[Class kind and conversion](#class-kind-and-conversion).

### A stylesheet beside the template

A template can leave its styles out and keep them in a CSS, SCSS or Less
file. The [stylesheet loader](../packages/stylesheet-loader) reads each rule
onto the node, variant arm or conditional class whose class the rule's
selector names, before the template is processed:

```css
/* button.styles.css */
.button {
  padding: 0.5rem 1rem;
  font-size: 1rem;
}
.button:hover {
  opacity: 0.9;
}
.button--large {
  font-size: 1.125rem;
}
.button--disabled {
  opacity: 0.5;
}
```

- In code: `process(attachStylesheet(template, css, { extensions }), { extensions })`,
  with `attachStylesheet` from `@js-template-engine/stylesheet-loader`. The
  extensions are the ones the template is processed with, since the naming
  extension decides which class each node and arm gets.
  `compileStylesheetSource` compiles an SCSS or Less file to the CSS it
  takes, with the compilers the Sass and Less extension packages export
  passed in its `compilers` option. A stylesheet written for another
  styling than the build's passes that styling's extensions as
  `writtenFor`, and its selectors are re-spelled into the build's classes.
- On the command line: `--stylesheet button.styles.css`, for one template
  file, with `--stylesheet-styling bem` when the stylesheet names the
  classes of another styling than `--styling`'s.
- In a kit: a file named `button.styles.css`, `.styles.scss`, `.styles.sass`
  or `.styles.less` beside `button.ts` is attached by the build.

A stylesheet can also name the classes with [naming tokens](#naming-tokens)
in place of their spelling, so it holds under every naming convention.
The root has no token of its own: a top-level `&` is the root, and a bare
`:--modifier(large)` the root's modifier.

```css
& {
  padding: 0.5rem 1rem;
}
:--modifier(large) {
  font-size: 1.125rem;
}
:--part(icon) {
  margin-inline-end: 0.5rem;
}
```

After that the template behaves as if the styles had been written on its
nodes, so every choice on this page applies to it. The loader refuses what
it cannot place faithfully and names it: a rule for a class no node carries,
a node styled both in the template and in the stylesheet, and two rules the
build would write in an order that could change which one wins. A rule that
reaches a node's children (`.button > *`, `.list > :first-child`) is
written with that node's rules, as the nested key `'& > *'`. A rule whose
subject names no class of the component and reaches from none (`:root`,
`@keyframes`) becomes the component's own CSS, which a stylesheet output
keeps and a conversion to utilities leaves as CSS.

An SCSS or Less source is compiled first, so what the preprocessor resolved
arrives as the CSS it produced: a mixin or a variable does not come back
out as one. The exception is an SCSS source in a build that writes SCSS,
which is read as SCSS, so the SCSS the build delivers keeps what the
consumer's own Sass build is meant to resolve:

- an `@include`, with or without a content block, stays an `@include` in
  its place among the rule's declarations;
- `@use` and `@forward` lines, and variables set at the top level, open the
  component's stylesheet;
- Sass values (`$gap`, `math.div($a, 2)`) stay as written.

A mixin or function definition, control flow (`@if`, `@each`), `@extend`,
a placeholder selector (`%name`) and a variable set inside a rule have no
place in a template, so each is an error naming its line in the source;
keep them in a module the source loads with `@use`. An SCSS source needs
the `sass` package where the build runs and a Less source the `less`
package; the consumer needs neither, beyond the Sass build an SCSS output
asks for.

## Naming

A node says what it is under `naming`, in parts that belong to no one
convention: the `component` it belongs to, the `part` of that component it
is, and the `modifiers` and `states` it always carries. The component is
the template's name, so a kit rarely writes it; a node without a `part` is
the component itself; and in a component where some element has a `naming`
object, the root element is the component without a `naming` of its own.
In a component with no `naming` object, a root whose variants need a class
is the component too, named as `naming: {}` would name it: one of its arms
has a `modifier`, a `state` or a `style`, whose rule a class carries. Arms
with only classes or utilities leave it unnamed, `naming: false` keeps it
unnamed, and a root or arm written in a convention's own keys keeps
exactly what its keys say. Arms with only a style name it only where
nothing in the component is written in a convention's own keys, so a
template written in those keys alone renders as it always did.

<!-- example: styling-naming -->
```ts
{
  type: 'element',
  tag: 'article',
  naming: { modifiers: ['raised'] },
  children: [
    {
      type: 'element',
      tag: 'h2',
      naming: { part: 'cardTitle' },
      children: [{ type: 'slot' }],
    },
  ],
}
```

A naming extension writes the parts as classes, in its own casing, and the
build picks the extension. In a component named `Card`:

| Build | Classes |
|---|---|
| `bem()` (`--styling bem`) | `card card--raised`, `card__card-title` |
| `suit()` (`--styling suit`) | `Card Card--raised`, `Card-cardTitle` |
| `bem({ namespace: 'acme', casing: { block: 'pascal' } })` | `AcmeCard AcmeCard--raised`, `AcmeCard__card-title` |
| no naming extension | none: the names render nothing |

`bem()` comes from `@js-template-engine/extension-bem` and `suit()` from
`@js-template-engine/extension-suit`. What a convention decides is an
option of it:

- **Casing**, per part: `'kebab'`, `'snake'`, `'camel'`, `'pascal'` or
  `'verbatim'`, or an object adding `acronyms` or `letters`
  (`{ case: 'pascal', acronyms: 'upper' }` keeps `HTMLParser`). A name is
  split into words at hyphens, underscores, spaces and case boundaries, so
  `cardTitle`, `card-title` and `CardTitle` are one name.
- **Namespace**: a word in front of every component, `acme-card` under
  `bem()` and `acme-Card` under `suit()`.
- **Root**: `root: 'always'` names the root of every component, including
  one with no `naming` anywhere. A root that refers to another component (a
  capitalized tag) is never named by itself, since the class would be
  passed into that component; a `naming` of its own names it.
- **States**: `suit()` writes a state as `is-open`. BEM has no state of its
  own, so `bem()` writes it as a modifier, `card--open`, or as a class of
  its own with `state: 'class'`.

A kit sets the namespace and the root once, for every convention it builds
with, and the rest in the convention's own block:

```text
defineKit({
  name: 'acme',
  styling: ['bem'],
  naming: { namespace: 'acme', root: 'always' },
  bem: { casing: { block: 'pascal' }, state: 'class' },
});
```

On the command line the two are `--naming-namespace acme` and
`--naming-root always`.

Other keys of `naming`: `component` sets another component for a node and
everything inside it, `naming: {}` names a node as the component itself,
and `naming: false` on a root leaves it without a class.

### Naming tokens

A style key can name a class of its own component by what the class is
rather than how it is spelled, so the key holds under every naming
convention:

- `:--part(name)` is the class of part `name` of the node's component;
- `:--modifier(name)` is the class of modifier `name`;
- `:--state(name)` is the class of state `name`.

The `--` prefix is CSS's room for author-defined selectors, so no CSS
pseudo-class takes these names, and the tokens pass through Sass, Less and
selector parsers as they are. The build's naming extension writes each one
as a class.

<!-- example: styling-naming-tokens -->
```ts
{
  type: 'element',
  tag: 'div',
  naming: {},
  attributes: {
    style: {
      display: 'flex',
      '&:--modifier(solid)': { gap: 0 },
      '&:hover:--state(open)': { gap: '2px' },
      '&:not(:--modifier(bare)):has(:--part(tab):focus-visible)': {
        outline: '1px solid',
      },
      ':--part(tab)': { border: 0 },
      '& > :--part(tab):--state(selected)': { fontWeight: 700 },
    },
  },
  variants: [
    { condition: 'solid', modifier: 'solid' },
    { condition: 'bare', modifier: 'bare' },
    { condition: 'open', state: 'open' },
  ],
  children: [
    {
      type: 'element',
      tag: 'button',
      naming: { part: 'tab' },
      attributes: { type: 'button' },
      variants: [{ condition: 'selected', state: 'selected' }],
      children: [{ type: 'slot' }],
    },
  ],
}
```

In a component named `Tabs`:

| Key | `bem()` | `suit()` |
|---|---|---|
| `&:--modifier(solid)` | `.tabs--solid` | `.Tabs--solid` |
| `&:hover:--state(open)` | `.tabs--open:hover` | `:where(.Tabs).is-open:hover` |
| `&:not(:--modifier(bare)):has(:--part(tab):focus-visible)` | `.tabs:not(.tabs--bare):has(.tabs__tab:focus-visible)` | `.Tabs:not(.Tabs--bare):has(.Tabs-tab:focus-visible)` |
| `:--part(tab)` | `.tabs__tab` | `.Tabs-tab` |
| `& > :--part(tab):--state(selected)` | `.tabs > .tabs__tab--selected` | `.Tabs > :where(.Tabs-tab).is-selected` |

- **Where a token stands.** In a nested key of any style: a node's, a
  variant arm's, a `conditionalAttributes` entry's and the component's own
  `style`. It may stand in each selector of a list, inside `:not()`,
  `:is()`, `:where()` and `:has()`, and in the prelude of `@scope`. In any
  other at-rule's prelude, or inside another functional pseudo-class
  (`:host()`, `::slotted()`, `:nth-child(... of ...)`), it is a validation
  error. A name is letters, digits, hyphens and underscores.
- **The class it is written from.** A modifier or state token takes the
  nearest class before it in its compound: the node's for `&`, the part's
  after a part token, a literal class's after that class. Its class goes
  next to that class, ahead of any pseudo-class, so `&:hover:--state(open)`
  is `.tabs--open:hover`. Inside `:not()`, `:is()`, `:where()` and `:has()`
  a token with no class of its own takes the enclosing one's
  (`.tabs:not(.tabs--bare)`), and a compound with no class before it at
  all takes the component's root class: `':--modifier(solid) &'` on the
  tab is `.tabs--solid .tabs__tab`. A part token after a modifier or state
  token in one compound, or a second part token there, is a validation
  error.
- **A state weighs one class.** A state whose class leaves the node's
  class out, as `suit()` writes it, is written with that class inside
  `:where()`, as a variant's state rule is: `&:--state(open)` is
  `:where(.Tabs).is-open`, and `.Tabs--solid.is-open` beside a modifier.
- **A modifier writes one class.** `:--part(tab):--modifier(wide)` is
  `.tabs__tab--wide`, as Sass's `&__tab--wide` is, so a rule written the
  long way, `.tabs__tab.tabs__tab--wide`, loses one class of specificity
  when it becomes a token.
- **A part's own rule.** A key that starts with `:--part(tab)` or
  `&:--part(tab)` is the rule of the tab's class, as Sass's `&__tab` is,
  never a compound with the node's selector: `.tabs__tab`, not
  `.tabs .tabs__tab`. Write `& :--part(tab)` for a descendant and
  `& > :--part(tab)` for a child. It stands only at the top of the node's
  own style, or under at-rule keys there; under a nested selector, and in
  a variant arm's or a `conditionalAttributes` entry's style, whose
  condition the rule would lose, it is a validation error. Under SCSS and
  Less it nests as `&__tab` where the part's class starts with the node's.
- **Names must exist.** A part token names a part some node of the
  component has. A modifier or state token names one declared for the
  class it is written from: by a variant arm, by `naming.modifiers` or
  `naming.states`, or by a convention's own keys. Any other name is a
  validation error naming the key and the names declared there, so a
  misspelled `:--modifier(soild)` fails the build instead of writing a
  rule that matches nothing.
- **Names set elsewhere.** Sometimes something other than the template
  puts a name in the markup: a compound whose parts are components of their
  own, each rendering a part of one block that a single template styles, or
  a script that toggles a modifier. `naming.setElsewhere` lists those names
  on the template that styles them (below), and the tokens naming them pass
  the check like any other.
- **Literal classes are left alone.** A key that spells its classes
  (`'&.tabs--solid'`) is unaffected by them, and both forms can stand in
  one style.

A build has one convention to write the tokens with. With two naming
extensions in it, `bem()` beside `suit()`, a token is a validation error,
since nothing says whose class it is. With none, it is an error too, since
it would reach the stylesheet unresolved, with one exception:
`tailwind({ convertStyles: true })` converts a top-level
`&:--modifier(large)` or `&:--state(busy)` key to utilities carried on the
condition of the arm that turns the name on, as it converts
`'&.button--large'`. Under CSS Modules the classes a token gives are the
module's. `js-template-engine validate` and a kit's template check see no
styling, so they check the names and leave the build to say the rest.

`naming.setElsewhere` takes `modifiers` and `states` of the node's own
class and, on the node that is the component itself, `parts` with theirs.
It writes no class. Here the list's rows and its drop marker are components
of their own, and a script sets `dragging` on the list:

<!-- example: styling-naming-set-elsewhere -->
```ts
{
  type: 'element',
  tag: 'ul',
  naming: {
    setElsewhere: {
      modifiers: ['dragging'],
      parts: { row: {}, place: { modifiers: ['target'] } },
    },
  },
  attributes: {
    style: {
      '&:--modifier(dragging) > :--part(row)': { cursor: 'grabbing' },
      ':--part(place):--modifier(target)': { outline: '1px solid' },
    },
  },
  children: [{ type: 'slot' }],
}
```

A name the template itself declares is an error in the list, since it is
not set elsewhere. Each template is checked by itself, so one template
validated alone gets the answer a build gives. Since the classes are in
another component's markup, the rules for them belong in a stylesheet no
component scopes, a separate file (`stylesheetPlacement: 'separate-file'`):
Svelte scopes a component's own `<style>` to its own markup and drops a
rule that matches none of it, as Vue does under `vue({ scoped: true })`.

A mixin in a kit's own Sass files that an SCSS build writes as an
`@include` is expanded by the Sass build that compiles the stylesheet, not
by the engine, so the tokens in it reach that build unresolved. The PostCSS
plugin `use-naming/postcss` writes them after Sass, by the same rules,
reading each token's class from the class before it; `use-bem/postcss` and
`use-suit/postcss` are the same plugin with each convention's options:

```text
import { bemNamingTokens } from 'use-bem/postcss';

postcss([bemNamingTokens({ namespace: 'acme' })]);
// .acme-tabs:--modifier(solid) > :--part(tab)  →  .acme-tabs--solid > .acme-tabs__tab
```

The plugin sees no template, so it checks no names, and a modifier or state
token with no class before it is its error. `postcss` is an optional peer
dependency of these packages, needed only for the plugin. Wherever an SCSS
stylesheet whose mixins hold tokens is compiled, add the plugin after Sass.

### A convention's own keys

Where a class has to be spelled exactly, write it in the convention's own
words under `extensions`:

```text
extensions: {
  bem:  { block: 'AcmeBadge', element: 'icon', modifiers: ['raised'] },
  suit: { componentName: 'Badge', descendantName: 'icon', states: ['open'] },
}
```

A convention writes its own keys exactly as given, with no casing and no
namespace, and they win over the same part of `naming`. A variant arm
takes the same kind of block for its modifier or state,
`extensions: { bem: { modifier: 'lg' } }`.

A component written with one convention's keys alone, with no `naming`
object on any element, is under that convention exactly what its keys say:
no root is named for it, and a node with an `element` and no `block` on it
or above it gets no class and a warning. A template written with
`extensions.bem` renders under `bem()` as its keys spell it.

Another convention reads those keys as the node's name when it is given
their key map. A kit build and the command line do that for BEM and SUIT
CSS with no configuration: a template written only with `extensions.bem`
builds under `--styling suit` as it is, `block: 'media-card'` giving
`MediaCard`. In code the key map is passed as a source:

```text
import { bemNamingKeys } from '@js-template-engine/extension-bem';
import { suit } from '@js-template-engine/extension-suit';

process(template, { extensions: [suit({ sources: [bemNamingKeys] })] });
```

Without the source, and without the other convention's extension in the
same build, its block is not read.

### A convention of your own

A convention is a map of its own keys and four functions, one per part,
passed to `createNamingExtension` from `@js-template-engine/core`:

```text
createNamingExtension(
  { key: 'dashed', component: 'name', part: 'piece', modifiers: 'modifiers' },
  {
    component: (name) => name.toLowerCase(),
    part: (componentClass, part) => `${componentClass}-${part}`,
    modifier: (baseClass, modifier) => `${baseClass}-${modifier}`,
    state: (baseClass, state) => `${baseClass}-${state}`,
    stateIncludesBase: true,
  }
)
```

It stands as the first-party conventions do: another convention reads its
keys when its extension is in the same build or its key map is given as a
source.

The classes are plain strings and ask nothing of a consumer. The exception
is `bem({ mode: 'runtime' })`, which renders the classes as `use-bem` calls
in React, Vue and Svelte, and makes `use-bem` a dependency of the
components. The [BEM extension's README](../packages/extension-bem) and the
[SUIT CSS extension's](../packages/extension-suit) have the options and the
keys, and the second one the convention interface.

## Variants

Styling that depends on a prop or a condition goes under the node's
`variants`. A variant on a `prop` has one arm per value; a variant on a
`condition` has one arm, and may add an `otherwise` for when the condition
does not hold. An arm names what it turns on, a `modifier` or a `state`, and
carries what goes with it: a `style`, literal `class` names, or utilities
under `extensions.tailwind.classes`. A prop variant's arm takes its value as
its modifier.

<!-- example: styling-variants -->
```ts
{
  type: 'element',
  tag: 'button',
  naming: {},
  attributes: {
    type: 'button',
    style: { padding: '0.5rem 1rem', fontSize: '1rem' },
  },
  variants: [
    {
      prop: 'size',
      values: {
        small: { style: { fontSize: '0.875rem' } },
        large: { style: { fontSize: '1.125rem' } },
      },
    },
    { condition: 'disabled', state: 'disabled', style: { opacity: 0.5 } },
    {
      condition: 'interactive',
      modifier: 'interactive',
      extensions: { tailwind: { classes: ['cursor-pointer'] } },
      otherwise: { extensions: { tailwind: { classes: ['cursor-default'] } } },
    },
  ],
  children: [{ type: 'slot' }],
}
```

Each build renders the parts it has a use for. With `[react(), bem()]`, an
arm's name becomes a class on the arm's condition and its style the rule of
that class; the utilities are left out, since no extension in the build
reads them:

```text
className={'button' + (size === 'small' ? ' button--small' : '')
  + (size === 'large' ? ' button--large' : '')
  + (disabled ? ' button--disabled' : '')
  + (interactive ? ' button--interactive' : '')}
```

```css
.button { padding: 0.5rem 1rem; font-size: 1rem; }
.button--small { font-size: 0.875rem; }
.button--large { font-size: 1.125rem; }
.button--disabled { opacity: 0.5; }
```

A convention that writes a state as a class of its own, `is-disabled` under
`suit()`, gets the rule `:where(.Button).is-disabled`, which weighs one
class as the modifier rules do. Every arm's rule follows the node's own
rule, in the order the variants are written, so of two arms that both hold
the later one applies, under every convention.

Vue renders the same arms as a `:class` object and Svelte as `class:`
directives. Adding `tailwind()` puts each arm's utilities on its condition
too (`cursor-pointer` while `interactive` holds, `cursor-default` while it
does not), and `tailwind({ output: 'styles' })` turns them into rules
instead: `.button--interactive { cursor: pointer; }` and, for the
`otherwise` arm, `.button:where(:not(.button--interactive)) { cursor: default; }`.

Two rules to know:

- **An arm's style is the rule of its class where it has one.** A rule
  needs a selector: the class a naming extension writes for the arm's
  modifier or state, or a literal `class` on the arm. Without either the
  arm sets a generated attribute while its condition holds,
  `data-jte-button-0="Button"`, and its style is the rule of
  `[data-jte-button-0="Button"]`. A `conditionalAttributes` entry with a
  style and no class does the same. The attribute only links the element
  to its rule; it is not a hook to style from outside.
- **A boolean prop is a `condition`**, and a prop typed as numbers is
  compared with a number (`level === 2`).

Variants ask nothing of a consumer. The
[types README](../packages/types) describes the key, and the
[Tailwind extension's README](../packages/extension-tailwind) the utilities
on arms.

## Class kind and conversion

A component is delivered with semantic classes and a stylesheet, or with
utility classes and no stylesheet. Which one does not depend on how the
styles were stored: the Tailwind extension converts in both directions.

<!-- example: styling-conversion -->
```ts
// utilities, delivered as utility classes:
process(template, { extensions: [react(), tailwind()] });

// utilities, delivered as CSS through the built-in table:
process(template, { extensions: [react(), tailwind({ output: 'styles' })] });

// utilities, delivered as CSS through the installed tailwindcss and a theme:
const compiler = await loadTailwindCompiler({ theme: 'src/styles/tokens.css' });
process(template, {
  extensions: [react(), tailwind({ output: 'styles', compiler })],
});

// CSS, delivered as utility classes:
process(template, { extensions: [react(), tailwind({ convertStyles: true })] });
```

| Delivery | Option | Command line | Kit configuration |
|---|---|---|---|
| Utilities as classes | `tailwind()` | `--styling tailwind` | `styling: ['tailwind']` |
| Utilities as CSS, built-in table | `tailwind({ output: 'styles' })` | `--tailwind-output styles` | `tailwind: { output: 'styles' }` |
| Utilities as CSS, Tailwind's compiler | `tailwind({ output: 'styles', compiler })` | `--tailwind-compiler`, `--tailwind-theme <path>` | `tailwind: { output: 'styles', compiler: { theme: '<path>' } }` |
| CSS as utilities | `tailwind({ convertStyles: true })` | `--tailwind-convert-styles` | `tailwind: { convertStyles: true }` |
| Utilities as `@apply` statements | `tailwind({ output: 'apply' })` | `--tailwind-output apply` | `tailwind: { output: 'apply' }` |

### Utilities as classes

The utilities pass through as written and nothing is checked or converted.
The consumer runs Tailwind over the components. One thing differs from a
stylesheet: all of an element's utilities are on it together, and Tailwind
orders them by variant and by property, not by condition. Where an arm's
utility is meant to override the node's and Tailwind would apply the other
one, the build warns and names the pair.

The same holds for a class the consumer passes: `class="h-8"` on a
component whose root carries `h-9` leaves both on the element, and
Tailwind's stylesheet decides which applies. `tailwind({ classMerge: {
importSource: 'tailwind-merge', name: 'twMerge' } })` (a kit's
`tailwind.classMerge`) settles both in the React, Vue and Svelte output: a
node whose utilities meet a class decided at run time, a variant arm's
utility or the consumer's class, passes them through the named function,
and the later class wins. Only the Tailwind extension's utilities go
through it; a naming convention's classes and classes written in `class`
stay outside the call. The html output runs no function and keeps both
classes. The generated components import that module, so the consumer
installs it; the
[Tailwind extension's README](../packages/extension-tailwind/README.md#letting-a-consumers-class-win)
has the details.

### Utilities as CSS

Each node's utilities, and each variant arm's, become its style, and from
there any stylesheet output on this page. The components then need no
Tailwind build. The conversion has two paths:

- **The built-in table** needs nothing installed and resolves against
  Tailwind's default theme. It covers the utilities that are plain
  declarations on their own node, with the common variants, `aria-*`,
  `data-*`, `group-*` and `peer-*`.
- **Tailwind's compiler**, `loadTailwindCompiler`, converts every utility
  and variant of the `tailwindcss` installed beside the templates (4.1.18 or
  later), against a theme stylesheet of the kit's own. Use it for a kit with
  theme tokens (`bg-primary`), arbitrary variants or composed utilities.

What this direction cannot express is reported, never dropped:

- A utility the path does not know is a processing error, and one run lists
  every such utility of the template with its node. The table's error says
  whether the utility is outside its subset or unknown to Tailwind.
- Only `extensions.tailwind.classes`, on a node or an arm, are converted. A
  utility written in `class`, in `conditionalAttributes` or in a class
  expression stays a class name with no CSS behind it, and gets a warning.
  With the compiler and `classSource: true`, the utilities written in
  `class` and in a `conditionalAttributes` entry are read too, since the
  compiler tells a utility from a class of the same shape; a class
  expression is a run-time value and is never read. A class of the kit's
  own that is a utility's name stays a class when it is listed:
  `classSource: { except: ['container'] }`.
- An arm's utilities need a class to become the rule of, as an arm's style
  does, and so do the utilities read from a `conditionalAttributes` entry.

Converted CSS is what Tailwind writes for each utility and no more, which
leaves two things to the build's options:

- **A reset.** The converted CSS relies on what Tailwind's preflight sets,
  and without it a native button keeps its border and font. With the
  compiler, one line in the kit's theme stylesheet brings it:
  `@import "tailwindcss/preflight.css" layer(base);` compiles Tailwind's
  own preflight into the compiled theme, once, so a page that loads the
  compiled theme beside the components has the base a Tailwind build
  gives. The alternative makes each component carry its own: a compiler
  loaded with `preflightReset: true` reads the installed Tailwind's
  preflight and gives every element of a component the part that applies
  to it, in the `base.reset` cascade layer; the page then loads only the
  compiled theme, which holds preflight's `html` and `body` rules and is
  loaded ahead of a page's own layered stylesheets, so that its layer
  order puts the reset below them. Without the compiler the consumer
  loads a reset of their own.
- **Composed properties.** By default a shadow, a ring, a transform, a
  filter or a gradient is written as Tailwind composes it: custom
  properties (`--tw-shadow`, `--tw-ring-shadow`) feeding the declaration,
  with the `@property` rules that register them in the component's
  stylesheet. With the compiler and `plainComposition: true`, a
  composition whose utilities all sit in one rule of a node is written as
  the plain declaration (`box-shadow: 0 0 0 2px currentcolor`,
  `translate: 1rem 0`) with no custom property, no layer that draws
  nothing and no arithmetic over constants; one spread over rules of a
  node (a shadow and a
  `focus-visible:` ring) keeps them, since they are what combine the
  rules.

With the compiler, utilities of the kit's theme refer to its variables, and
a page also loads the compiled theme once: `compiler.themeCss()` in code,
`tailwind-theme.css` from the command line and from a kit's build. The two
paths spell the same styles differently, and the
[Tailwind extension's README](../packages/extension-tailwind) lists how,
with the supported subset, a reset to use with the table, and what each of
the three compiler options does and cannot do.

### Utilities as `@apply` statements

`output: 'apply'` is the third delivery of utilities: semantic classes in
the markup, and a stylesheet whose rules hold the utilities as `@apply`
statements, which the Tailwind build of the consumer's project resolves
with that project's theme. Nothing is converted, so every utility and
theme token of that Tailwind works.

<!-- example: styling-apply -->
```ts
process(template, {
  extensions: [react(), bem(), tailwind({ output: 'apply' })],
  styling: { placement: 'separate-file' },
});
```

```css
.button {
  @apply inline-flex px-4 py-2 bg-primary hover:bg-primary/90;
}

.button--large {
  @apply px-6 py-3;
}

@reference "tailwindcss";
```

- Tailwind orders the utilities of a statement itself, as it orders a class
  list. An arm's rule follows the node's, so an arm overrides the node as
  it does in a stylesheet.
- A node's authored `style` is written as a second rule after the
  statement's. It wins over the utilities' base, responsive and
  media-query `dark:` declarations of the same property, and never over a
  pseudo-class variant such as `hover:`.
- `reference` names the stylesheet the statements resolve against, written
  as `@reference` at the end of each stylesheet: `'tailwindcss'` by
  default, a path to the project's Tailwind entry for its theme, or `false`.
- The statements need a Tailwind build that reads the stylesheet: a scripted
  target, the `separate-file` placement (or `in-file` for Vue and Svelte),
  CSS, SCSS or Less, and the global class scope. The html target, the
  `inline` placement, CSS Modules and vanilla-extract are processing
  errors.

### Fallbacks

Both conversions are partial, and by default what does not convert is a
processing error. Two options declare what happens instead, and every
fallback taken is listed in a warning, one per component:

<!-- example: styling-fallbacks -->
```ts
// a utility with no CSS conversion stays a class, or becomes an @apply:
tailwind({ output: 'styles', unconvertible: 'keep-class' });
tailwind({ output: 'styles', unconvertible: 'apply' });

// a style with no utility form stays a rule of the node's class:
tailwind({ convertStyles: true, unconvertedStyles: 'keep-style' });
```

| Option | Command line | What it leaves the consumer |
|---|---|---|
| `unconvertible: 'keep-class'` | `--tailwind-unconvertible keep-class` | A Tailwind build that scans the components, for the kept classes. |
| `unconvertible: 'apply'` | `--tailwind-unconvertible apply` | A Tailwind build that reads the stylesheets, as for `output: 'apply'`. |
| `unconvertedStyles: 'keep-style'` | `--tailwind-unconverted-styles keep-style` | Nothing more: the kept rules are plain CSS in the component's stylesheet. |

A fallback does not decide between two declarations of one value. Where a
kept utility and a converted one of the same element can set the same
property (`m-0 ms-2`), or a kept rule and a converted declaration can, the
build fails and names both, since the component's stylesheet and Tailwind's
have no order between them. A kept class whose properties cannot be read
from its name is named in the warning as not checked.

### CSS as utilities

`convertStyles` turns each element's authored `style`, and each arm's, into
utility classes, and writes no rule for what it converted. A value on
Tailwind's scale becomes the named utility and any other an arbitrary value
or property; a nested key becomes the variant it reads back as. The variants
example above, built with `[react(), tailwind({ convertStyles: true })]`:

```text
className={'p-[0.5rem_1rem]'
  + (size !== 'small' && size !== 'large' ? ' text-[1rem]' : '')
  + (size === 'small' ? ' text-[0.875rem]' : '')
  + (size === 'large' ? ' text-[1.125rem]' : '')
  + (disabled ? ' opacity-[0.5]' : '')
  + (interactive ? ' cursor-pointer' : '')
  + (!(interactive) ? ' cursor-default' : '')}
```

A stylesheet lets a later rule override an earlier one; a class list has no
order, so a declaration that an arm overrides is carried only while that
arm does not hold (`text-[1rem]` above). How that condition is written
depends on what the engine can read of the prop. With `size` declared as a
`string`, which may hold any value, the condition is the negation shown.
Typed `'small' | 'medium' | 'large'` with a default, the prop always holds
one of the three and the utility is carried under the one that remains,
`size === 'medium'`; where that value has an arm, the utility joins the
arm's own. Values off Tailwind's scale are arbitrary values, and a
declaration Tailwind has a utility for takes it (`cursor: pointer` is
`cursor-pointer`). A theme variable takes its token's utility where that
utility declares exactly the declaration: `var(--color-zinc-900)` is
`bg-zinc-900`. With a compiler loaded with the kit's theme, and that theme
reaching the consumer's Tailwind build (`tailwind({ convertStyles: true,
compiler, themeShared: true })`, or a kit whose `tailwind.compiler` theme
is one of the styling's shared modules), `var(--color-primary)` is
`bg-primary`. Otherwise the variable stays an arbitrary value,
`bg-[var(--color-primary)]`, which needs no Tailwind theme to apply. The
result is checked against Tailwind's own order of utilities before it is
returned.

What this direction cannot express is a processing error naming the style
and the node:

- a nested key with no variant to read back as, such as a descendant
  selector (`'& .icon'`), a parent selector (`'.card--large &'`) or a class
  the node never carries. A key that selects the element itself converts,
  `:has()`, `:not()` and a selector list included; the extension's README
  lists them;
- a style whose utilities Tailwind would apply in another order than the
  stylesheet does, such as a shorthand that cannot be told apart beside one
  of its longhands;
- a `conditionalAttributes` entry's own `style` that sets what a converted
  declaration sets: move the entry to `variants`.

A per-property `$expression` value stays on the element's `style`, and the
component-level `style` stays CSS. A kit that offers a utility styling can
leave out the components that do not convert; see
[Several stylings from one kit](#several-stylings-from-one-kit). The
consumer runs Tailwind over the components, as for utilities written by
hand.

## Stylesheet language

A build writes its stylesheets in one language. CSS is the engine's own.
Every other language is an extension you pass, and passing it selects the
language. All of them hold the same rules and give the same cascade.

| Language | In `process()` | Written as | The consumer needs |
|---|---|---|---|
| CSS | nothing (the default) | flat rules in `Button.css` or a `<style>` block | nothing |
| CSS with native nesting | `styling: { nesting: 'native' }` | nested blocks (`&:hover`, nested `@media`) in the same places | a browser that reads CSS nesting; no build step |
| SCSS | `sass()` in `extensions` | nested blocks in `Button.scss`, or `<style lang="scss">` | a Sass build |
| Less | `less()` in `extensions` | nested blocks in `Button.less`, or `<style lang="less">` | a Less build |
| vanilla-extract | `vanillaExtract()` in `extensions` | a module, `Button.css.ts`, with one exported `style()` per class | a vanilla-extract bundler integration and `@vanilla-extract/css` 1.21.3 or later |

<!-- example: styling-language-extension -->
```ts
import { process } from '@js-template-engine/core';
import { react } from '@js-template-engine/extension-react';
import { less } from '@js-template-engine/extension-less';

process(template, {
  extensions: [react(), less()],
  styling: { placement: 'separate-file' },
});
// files: Button.tsx, Button.less
```

Each language is a package of its own:
[`@js-template-engine/extension-sass`](../packages/extension-sass),
[`@js-template-engine/extension-less`](../packages/extension-less) and
[`@js-template-engine/extension-vanilla-extract`](../packages/extension-vanilla-extract).
The command line and a kit pass the extension for you:

```bash
npx js-template-engine render button.ts --target react \
  --styling-language scss --stylesheet-placement separate-file
# wrote output/Button.tsx, output/Button.scss
```

On the command line the flags are `--styling-language` and
`--styling-nesting`; in a kit, `stylingLanguage` and `stylingNesting`.

`styling.nesting` is an option of the built-in CSS language and of no
other. `styling.language` names the language: `'css'`, or the language of
the extension you passed, where it can be left out. `styling.language:
'scss'` also works with no extension passed, with `styling.loadPaths` and
`styling.sassImporters`: the engine hands them to the Sass extension, as
`sass({ loadPaths, importers })` does.

Which target writes which language under which placement:

| Language | html | react | vue | svelte |
|---|---|---|---|---|
| CSS, flat or nested | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` |
| SCSS, Less | `separate-file` | `separate-file` | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` |
| vanilla-extract | not supported | `separate-file` | `separate-file` | `separate-file` |

A combination outside the table is a processing error naming the target,
never a silent fallback, and so is a language no extension of the build
writes. Things to know per language:

- **Sass in a template.** A style may hold Sass `@include`s, and a
  component a Sass preamble in `extensions.sass.preamble`. SCSS output
  passes them through for the consumer's build. Every other language has
  them resolved to CSS first, by the Sass extension, against its load
  paths: pass `sass({ loadPaths, output: false })` beside the other
  language, or set `styling.loadPaths`.
- **Less** writes a value Less would read as its own syntax as an escape, so
  it compiles to the value as written. Less-only syntax in a template is a
  processing error.
- **Native nesting** nests a rule only where the nested form matches what
  the flat rule matches, and writes any other rule at the top level.
- **vanilla-extract** is not combined with `nesting: 'native'`, a class
  scope extension or `stylesheetLink: 'none'`: the component reads its
  classes from the module's exports. Its
  [README](../packages/extension-vanilla-extract) describes the module.

### At-rule keys

An at-rule key of a style object is carried whatever its name. With an
object as its value it is a block around the rules under it (`@media`,
`@supports`). With `true` it is a statement, written where it stands among
the declarations: `'@apply px-4': true` is `@apply px-4;`.

An extension can claim an at-rule's name and give its keys a meaning. The
Sass extension claims `@include`: under SCSS the key is written as it
stands, in its place among the declarations, and under any other language
the extension resolves it to CSS before the stylesheet is written.

## Class scope

A class scope says whether the classes a stylesheet defines are global
names or local to the component. The global scope is the default. Any other
is an extension you pass beside the language.

| Scope | In `process()` | Stylesheet | The component reads a class as |
|---|---|---|---|
| Global | nothing (the default) | `Button.css` | a plain string, `'button'` |
| CSS Modules | `cssModules()` in `extensions` | `Button.module.css` (`.module.scss`, `.module.less`) | `styles['button']` in React and Svelte, `$style['button']` in Vue |

<!-- example: styling-class-scope-extension -->
```ts
import { cssModules } from '@js-template-engine/extension-css-modules';

process(template, {
  extensions: [react(), cssModules()],
  styling: { placement: 'separate-file' },
});
// files: Button.tsx, Button.module.css
```

```bash
npx js-template-engine render button.ts --target react \
  --styling-class-scope module --stylesheet-placement separate-file
# wrote output/Button.tsx, output/Button.module.css
```

Under CSS Modules, every class the component's stylesheet defines is read
from the module, a variant arm's class included. A class the stylesheet
does not define, such as a utility or the class a consumer passes, stays a
plain string. The scope composes with the CSS, SCSS and Less languages.
React and Svelte need the `separate-file` placement for it and Vue takes
`in-file` too, as a `<style module>` block. The html target, the `inline`
placement, `stylesheetLink: 'none'` and the BEM extension's `runtime` mode
are processing errors beside it. The consumer needs a bundler that resolves
CSS Modules, which the common ones do.

A class the page sets, such as a theme class on an ancestor, is kept global
with `:global(...)` in the style key: `':global(.theme-dark) &'`. The same
key works everywhere else. Where nothing reads the wrapper it is written as
its content, `.theme-dark .button`: under the global scope in the html and
React outputs, in a separate stylesheet, and in a Vue style block that is
not `scoped`. Where a framework scopes the component's own styles and reads
`:global()` itself, the wrapper is kept for it: a Svelte component's style
block, and a Vue style block marked `scoped`.

In a kit the key is `stylingClassScope: 'module'`. A kit built this way is
copied whole, each component with its stylesheet, and its `html` target is
built under the global scope. vanilla-extract brings a scope of its own,
the module's exports (`styles.button`), and is not combined with CSS
Modules. [`@js-template-engine/extension-css-modules`](../packages/extension-css-modules)
describes what is written.

## Placement and linking

Where the styles are written, and whether the component links its
stylesheet, are output choices too: `styling.placement` (`inline`, `in-file`
or `separate-file`), `styling.stylesheetLink`, `styling.precedingStylesheets`
(the sheets it links ahead of its own) and `styling.layer`. A kit links its
`baseStylesheet` first in every component, unless its `stylesheetLink` is
`'none'`, then the sheets of the components
a component depends on - those an html page renders, and those a template
names in `stylesheetDependencies` - and the component's own last, so the
cascade reads them in that order.

A kit sets the placement once for every target with `stylesheetPlacement`,
or per target with an entry of `targets`. Left unset, each target takes its
convention: React a stylesheet beside each component, since an in-file React
component renders its `<style>` element with every instance; html a
stylesheet beside each page, which links it; Vue and Svelte the component's
own style block.

<!-- example: styling-target-placement -->
```ts
import { defineKit } from 'scaffold-ui-kit';

export default defineKit({
  name: 'my-ui-kit',
  targets: ['react', { target: 'vue', stylesheetPlacement: 'separate-file' }],
  styling: ['bem'],
});
```

The most specific setting wins: a target's entry, then a styling's
`stylesheetPlacement`, then the kit's, then the target's convention. Each
rule that depends on the placement applies to each target by its own, and
the kit's `stylesheetLink` applies to the targets whose stylesheets sit
beside their components: a target that keeps its styles in its components'
files builds as under `'component'`. The
getting-started guide covers them under
[Styles and stylesheet placement](getting-started.md#styles-and-stylesheet-placement)
and [Cascade layers](getting-started.md#cascade-layers), and the
[scaffold-ui-kit README](https://github.com/djurnamn/scaffold-ui-kit#readme)
covers a kit's linked and unlinked components.

## Several stylings from one kit

A kit can deliver its components in more than one styling, built from the
same templates, and let each consumer choose. Name each styling under
`stylings` in the kit configuration, in place of the top-level `styling`:

<!-- example: styling-stylings-configuration -->
```ts
import { defineKit } from 'scaffold-ui-kit';

export default defineKit({
  name: 'my-ui-kit',
  targets: ['react', 'vue', 'svelte'],
  stylesheetPlacement: 'separate-file',
  stylings: {
    semantic: { styling: ['bem'] },
    utility: {
      styling: ['bem', 'tailwind'],
      tailwind: { convertStyles: true },
      exclude: ['DataGrid'],
      notes: [
        'These components carry Tailwind utility classes: make sure your Tailwind build scans the directory you copied them into.',
      ],
    },
  },
});
```

- Each entry takes `styling` and the styling keys a kit otherwise sets at
  the top level (`bem`, `tailwind`, `stylesheetPlacement`, `stylesheetLink`,
  `compiledStylesheetDirectory`, `stylingLayer`, `stylingLanguage`,
  `stylingNesting`, `stylingClassScope`), plus `exclude`, for the components that styling leaves out, and `notes`,
  which the kit's `add` command prints for that styling.
- The default styling is the one `defaultStyling` names, or the first
  listed.
- The build writes each styling to `dist/<styling>/<target>/`, and the kit
  exports each under its name (`my-ui-kit/semantic/react`).
- A stylesheet beside a template is written for one styling's classes,
  the one `stylesheetStyling` names, the default styling when it names
  none. Each other styling reads it in those classes and writes it in its
  own: `.button--large` under BEM is `.Button--large` under SUIT CSS. A
  styling of utility classes alone takes the rules of each node's own
  class, and refuses, by name, a rule that needs a class it does not give.
- `stylings` is not combined with `packages`, the layout of one package per
  target.

The consumer picks once: the kit's `initialize` command asks which styling
to copy in and records it in their settings, and `add --styling <name>`
copies in another for one run. Each copy remembers its styling, so `update`
keeps it there whatever the kit's default becomes. What a styling needs from
the consumer is what its choices on this page need: a Tailwind build for a
utility styling, a Sass build for an SCSS one. The
[scaffold-ui-kit README](https://github.com/djurnamn/scaffold-ui-kit#readme)
and the [`@scaffold-ui-kit/add` README](https://www.npmjs.com/package/@scaffold-ui-kit/add)
have the details.

## Combinations at a glance

The placements each target supports, by stylesheet language and class scope.

| Target | CSS, global | SCSS or Less, global | CSS, SCSS or Less as CSS Modules | vanilla-extract |
|---|---|---|---|---|
| html | `inline`, `in-file`, `separate-file` | `separate-file` | not supported | not supported |
| react | `inline`, `in-file`, `separate-file` | `separate-file` | `separate-file` | `separate-file` |
| vue | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` | `in-file`, `separate-file` | `separate-file` |
| svelte | `inline`, `in-file`, `separate-file` | `inline`, `in-file`, `separate-file` | `separate-file` | `separate-file` |

- Native nesting belongs to the CSS columns and to no other language.
- Class naming, variants and class kind combine with every cell. The one
  exception is the BEM extension's `runtime` mode, which needs the global
  scope and a CSS, SCSS or Less stylesheet.
- `stylesheetLink: 'none'` needs `separate-file`, the global scope and a
  CSS, SCSS or Less stylesheet.
- Tailwind's `output: 'apply'` needs a stylesheet a Tailwind build reads:
  the global-scope CSS, SCSS and Less columns, under `separate-file`, or
  `in-file` for vue and svelte, and never the html target.
- Every combination outside the table is a processing error that names the
  target and what it supports.
