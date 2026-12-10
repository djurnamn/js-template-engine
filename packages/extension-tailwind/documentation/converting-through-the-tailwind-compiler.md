# Converting through the Tailwind compiler

Part of the [@js-template-engine/extension-tailwind](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md) documentation.


`output: 'styles'` converts with a built-in table and the default theme
unless it is given a compiler. `loadTailwindCompiler` loads the
`tailwindcss` installed beside the templates, with the kit's theme
stylesheet, and `tailwind({ output: 'styles', compiler })` converts through
it:

<!-- example: tailwind-compiler -->
```ts
const compiler = await loadTailwindCompiler({
  theme: 'src/styles/tokens.css',
});
const result = process(template, {
  extensions: [tailwind({ output: 'styles', compiler })],
});
// classes: ['bg-primary', 'hover:bg-primary/90', '[&>svg]:size-4']
// .button { background-color: var(--color-primary); }
// @media (hover: hover) {
//   .button:hover {
//     background-color: color-mix(in oklab, var(--color-primary) 90%, transparent);
//   }
// }
// .button > svg { width: calc(0.25rem * 4); height: calc(0.25rem * 4); }
```

Use it when a kit has a theme of its own (`bg-primary`,
`text-muted-foreground`), or uses utilities the table leaves out: arbitrary
variants (`[&>svg]:size-4`, `[&_p]:leading-relaxed`), `has-[...]`,
`space-x-*` and `divide-*`, transforms, animations, gradients, a
`@utility` or `@custom-variant` the theme declares. Every utility and
variant of the installed Tailwind converts. The table needs nothing
installed and stays the default; the compiler needs `tailwindcss` 4.1.18 or
later (below 5), an optional peer dependency of this package, and says so
when it loads with an older one:

```sh
npm install --save-dev tailwindcss
```

Loading is asynchronous and done once; the compiler it returns converts
synchronously, so one compiler serves every `process()` call of a build.
`loadTailwindCompiler` takes:

| Option | |
|---|---|
| `theme` | the path of the theme stylesheet, relative to `base`: `@theme` blocks, `@custom-variant`, `@utility`, and plain rules such as `:root` and `.dark` variable blocks. Without it, utilities compile against Tailwind's default theme alone |
| `themeCss` | the theme as CSS text, in place of `theme` |
| `base` | the directory `theme` and the `tailwindcss` package resolve from; the working directory by default |
| `darkSelector` | the selector `dark:` utilities follow, as `tailwind({ darkSelector })` takes it |
| `preflightReset` | `true` gives every element of a converted component the part of Tailwind's preflight that applies to it; see [A reset from preflight](#a-reset-from-preflight) |

The theme can be the stylesheet a Tailwind build of the kit starts from.
An `@import` resolves as a file beside the importing stylesheet, else as an
installed package, by its `exports` under the `style` condition, its
`style` field or its `index.css` (`@import "tw-animate-css"`). `@plugin`
and `@config` modules are resolved from the stylesheet naming them and
loaded with `require`; one that cannot be loaded that way is an error
naming the directive. `@import "tailwindcss"` (the whole framework),
`@import "tailwindcss/utilities.css"` and `@tailwind utilities` are read as
empty: the compiler brings the default theme, inline, and emits the
utilities itself, per component, and the preflight that comes with the
whole framework is no part of a theme that did not ask for it. An import
that names one of Tailwind's stylesheets is that stylesheet, by package
subpath or by file path alike:

| The theme imports | and the compiler |
| --- | --- |
| `tailwindcss` | reads it as empty |
| `tailwindcss/utilities.css` | reads it as empty |
| `tailwindcss/preflight.css` | compiles preflight into the theme, in the layer the import names; see [The theme a page loads](#the-theme-a-page-loads) |
| `tailwindcss/theme.css` | takes the default theme with the import's options: without `theme(inline)`, a default value is written as a reference (`calc(var(--spacing) * 4)`) and the compiled theme stylesheet declares the variables in use |

Only `extensions.tailwind.classes` are converted, as with the table, and a
utility in `class`, `conditionalAttributes` or a class expression gets the
same warning; with a compiler the check knows the theme, so `bg-primary`
there is warned about too. [`classSource`](#utilities-written-in-class) reads
the utilities written in `class` and in `conditionalAttributes` as well. A
`compiler` is ignored under `output: 'classes'`, except by `classSource`
and by `convertStyles`, which checks a style's theme variables against the
theme and, with `themeShared`, writes the kit's as their tokens' utilities
(see
[Theme variables](converting-css-to-utilities.md#theme-variables)).

## What converts differently

The compiler writes what Tailwind writes, which differs from the table in
ways a stylesheet shows:

- **Order inside a rule, and the winner between two utilities.** Rules come
  out in the order of Tailwind's stylesheet, between variants as the table
  orders them and inside one rule too, where the table keeps class order.
  So class order never matters: `p-4 p-2` gives `padding: calc(0.25rem * 4)`
  either way round (the table lets the later class win), and `p-0 px-6`
  keeps the inline padding.
- **Spelling.** Values keep Tailwind's form: `calc(0.25rem * 4)` for
  `1rem`, `@media (width >= 48rem)` for `@media (min-width: 48rem)`.
- **Registered properties.** A utility brings the `@property` rules Tailwind
  emits for it, whole groups, once per component. Where a declaration reads
  a registered property its own rule does not set, the `var()` gets the
  registration's initial value as its fallback
  (`var(--tw-inset-shadow, 0 0 #0000)`), so the declaration computes the
  same without the `@property` rules: in a browser without `@property`, and
  under the `inline` placement, which writes no component stylesheet.
- **Animations.** `animate-spin` writes `animation: spin 1s linear infinite`
  and brings `@keyframes spin` into the component's stylesheet. Under the
  `inline` placement there is no stylesheet to hold the keyframes, so an
  animation utility there animates nothing; use `in-file` or
  `separate-file` for a component that animates. An animation of the kit's
  theme is `animation: var(--animate-wiggle)`, and its keyframes are in the
  theme stylesheet (below), beside the variable.
- **`!important`.** `p-2!` wins over `p-4` on the same element and under
  the same variants, whichever is written first, as it does in a Tailwind
  build.
- **Composed properties.** `text-sm` writes its line height as
  `var(--tw-leading, ...)`, so a `leading-*` on the same element wins
  wherever it stands; `font-semibold` also sets `--tw-font-weight`; a
  border width brings `border-style: var(--tw-border-style)`.
- **Group and peer selectors** are spelled as Tailwind spells them,
  `:is(:where(.group):hover .card__title)`. They match the same elements
  with the same specificity, and the `group` and `peer` markers stay
  classes on their elements.
- **Errors.** A class the installed Tailwind and the theme do not know is
  the processing error, every one of a component reported together with
  its node path: `Cannot convert Tailwind utility 'bogus-4': not a utility
  of the installed Tailwind or the kit's theme`. A utility Tailwind knows
  with a value neither theme has, such as a misspelled token, names the
  theme file the compiler was given: `Cannot convert Tailwind utility
  'bg-brnad': its value is in neither the installed Tailwind's default
  theme nor the kit's theme, src/styles/theme.css; check its spelling, or
  add the token to that theme`. An unknown variant names the variant, and
  a malformed attribute variant keeps the table's more specific message.

Converted CSS follows the installed `tailwindcss`: a later version can
spell a value differently or change a default.

A selector that reaches another element (`[&>svg]:size-4`, `space-x-2`,
`group-hover:`) reaches only elements written in the same component where
a target scopes component CSS, as Svelte does for an `in-file` style
block; content passed into a slot is not reached there.

## The theme a page loads

Utilities of Tailwind's default theme carry their values
(`padding: calc(0.25rem * 4)`), so they need nothing beside the component.
A utility of the kit's theme refers to its variable
(`background-color: var(--color-primary)`), and the theme stylesheet itself
cannot be loaded without a Tailwind build, since it holds `@theme` and
`@custom-variant`. `compiler.themeCss()` returns the stylesheet a page
loads beside the converted components, as plain CSS:

- the theme's own rules, compiled: variable blocks such as `:root` and
  `.dark`, and base rules, with any `@apply` resolved;
- the theme variables the converted utilities and those rules refer to,
  under `:root, :host`, including a default-theme variable an arbitrary
  value names itself (`grid-cols-[calc(var(--spacing)*4)_1fr]`);
- the `@keyframes` an animation variable of the theme names, which have to
  be global: a target that scopes a component's keyframes, as Svelte does,
  renames the names its declarations spell and not a name inside a variable.

It never holds utilities, `@property` rules or the keyframes a component's
own declarations name (those are in each component's stylesheet), and it
holds nothing of Tailwind's preflight unless the theme imports it (below)
or the compiler was loaded with `preflightReset`, which adds preflight's
rules for the page itself. Call it once every component has been
converted, since it lists the variables they used; it is empty when they
need none. Tailwind's `@layer` names are kept (`theme`, `base`), so a
component's unlayered rules win over the theme's base rules, as they do in
a Tailwind build. A build writes it to a file after its last `process()`
call; `scaffold-ui-kit build` does so for a kit that sets
`tailwind.compiler`.

A reset is no part of what Tailwind compiles for a utility, so without
one a converted component shows the browser's defaults, such as the border
of a native button. The simple route is one line in the theme stylesheet,
which imports Tailwind's own preflight:

```css
@import 'tailwindcss/preflight.css' layer(base);

@theme {
  --color-primary: #123456;
}
```

The compiler compiles preflight into the theme, with its `--theme()`
references resolved, so the stylesheet `themeCss()` returns holds it once,
in the `base` layer, whichever utilities the components use. A kit built
with `scaffold-ui-kit build` ships it inside `tailwind-theme.css`, and
every consumer of the converted components gets the base a Tailwind build
gives by loading that one file. `@import 'tailwindcss/preflight'` and an
import of the file by path do the same; without `layer(base)` the rules
are outside every layer, so name the layer and a component's unlayered
rules win over the reset, as they do over preflight in a Tailwind build.
Only an import that names preflight brings it: `@import 'tailwindcss'`
does not.

A reset of the kit's own works the same way
(`@import './reset.css' layer(base);`): an imported stylesheet's plain
rules are the theme's own rules. The alternative is
[`preflightReset`](#a-reset-from-preflight), which makes each component
carry its own part of preflight, for a page that loads no reset at all.

## A reset from preflight

Converted CSS is what Tailwind writes for each utility and no more, so a
page without Tailwind's preflight shows what preflight removes: a native
button's border and font, a link's underline, a heading's size.
`loadTailwindCompiler({ preflightReset: true })` reads the preflight
stylesheet of the installed `tailwindcss`, compiled with the kit's theme,
and gives every element of a component the part that applies to it. The
component then renders as it does under a Tailwind build, and the kit
writes no reset:

<!-- example: tailwind-preflight-reset -->
```ts
const compiler = await loadTailwindCompiler({
  theme: 'src/styles/tokens.css',
  preflightReset: true,
});
const result = process(template, {
  extensions: [bem(), tailwind({ output: 'styles', compiler })],
});
// <button class="button">, classes: ['px-4', 'rounded-md', 'bg-primary']
// .button {
//   border-radius: 0.375rem;
//   background-color: var(--color-primary);
//   padding-inline: calc(0.25rem * 4);
// }
// @layer base.reset {
//   .button {
//     box-sizing: border-box;
//     margin: 0;
//     padding: 0;
//     border: 0 solid;
//     font: inherit;
//     ...
//     appearance: button;
//   }
//   .button::after, .button::before { box-sizing: border-box; ... }
//   ...
// }
```

Each preflight rule goes where its selector points:

| A preflight rule for | goes to |
|---|---|
| an element (`button`, `a`, `h1`, `ul`, `img`, `table`, `hr`, `summary`), with its conditions (`abbr:where([title])`) | the nodes of that tag |
| every element (`*`, `[hidden]`) | every node |
| `::before` and `::after` | every node |
| a state only some elements take (the focus ring rule, the invalid-control rule) | the nodes that can: an element that is focusable by itself or carries `tabindex` or `contenteditable`; a form control |
| a pseudo-element only some elements have (`::placeholder`, `::file-selector-button`, `::backdrop`, the date and number field parts) | the nodes of those elements: `input` and `textarea`, `input`, `dialog` and a node with `popover`; for an `input` whose `type` is written, only the parts that type has |
| the page (`html`, `:host`) | `compiler.themeCss()`, with the universal rule for `html` and `body` |

The rules are written under the node's own selector in the cascade layer
`base.reset`, a sublayer of `base`, the layer Tailwind puts preflight in.
A sublayer comes before its layer's own rules, which settles three things
wherever the stylesheets load, whatever the specificity:

- the node's own utilities win over the reset, as they win over preflight;
- the base rules of the kit's theme win over it (`@layer base { * {
  border-color: var(--border) } }`), and so does real preflight on a page
  that also runs Tailwind;
- a rule of the page's own stylesheet outside any layer wins over it.

One thing depends on the page. A cascade layer's place is fixed by where
it is first named, so a rule the page writes in a layer of its own
(`@layer components { .cta { padding: 9px } }`) wins over the reset when
`base` is named before that layer, and loses to it when the page names its
layer first. The compiled theme stylesheet starts with the order
(`@layer theme, base.reset, base, components, utilities;`), so a page
that loads it ahead of its own layered stylesheets has the reset below
them, in whichever order the rest loads. A page that cannot load it first
declares the order itself, ahead of everything: `@layer base, components;`
with its own layer names after `base`. With `styling.layer`, the layer to
name first is the kit's.

A declaration the node's own rule sets is left out of the reset: a
`rounded-md` button gets no `border-radius: 0`.

What the option decides in the cases a build cannot read:

- **An element without utilities** is reset too, since preflight would
  apply to it. It takes the `data-jte-node` attribute a node that needs a
  selector takes when it has no class.
- **A dynamic tag**, such as a polymorphic root (`as`), is not known when
  the component is built. The node takes the rules for every element, and
  each rule of an element names its tag (`.button:is(a)`,
  `.button:is(h1, h2, h3, h4, h5, h6)`), so whichever element is rendered
  gets its own. A node with children renders no void element, so those
  rules are left out. Such a stylesheet is longer, so the build says so in
  a note (a warning of the kind `'note'`), which a kit build prints once
  for the kit and a check does not count.
- **Attributes.** Where every attribute of a node is written in the
  template, a rule that needs another is left out: no `[hidden]` rule on a
  node that never has `hidden`, no focus ring rule on a `div` without
  `tabindex`, no submit-button rule and no file, search, date or number
  field parts on a text input. A node that takes a spread or a consumer's
  attributes keeps them all, and so does an attribute bound to an
  expression.
- **A node rendering another component** takes no reset: that component's
  own nodes carry theirs.
- **Content a slot receives** is the consumer's and is not reset.
- **A node whose `style` is one run-time value** has no rule for a reset;
  the build warns once per component.
- **With `styling.layer`**, the reset nests in the kit's layer
  (`kit.base.reset`): still weaker than the kit's rules, while its order
  against a theme's `base` rules is the page's order of the two layers.

The page still loads the compiled theme stylesheet, `compiler.themeCss()`,
which holds what no node can carry: the `html` rule with preflight's font
stack, line height and tab size, and the reset of `html` and `body`
themselves, in the same `base.reset` layer. A page that sets its own fonts
overrides them with any rule of its own. Where the theme also imports
preflight, the import wins for the page: the theme stylesheet holds the
imported preflight, whole, in the layer the import names, and no second
copy of the page's rules in `base.reset`; the elements still carry their
own part.

A compiler loaded with `preflightReset` is for `output: 'styles'`: under
`'classes'` and `'apply'` the project's own Tailwind build brings
preflight, and passing such a compiler there is an error when the
extension is created.

What it does not do: write a rule once for several nodes. Every node
carries its own reset under its own selector, so a component of many
elements repeats the universal declarations per element. And what it
cannot do: reset an attribute a script sets at run time on a node whose
template names no such attribute (`hidden` or `tabindex` set through the
DOM), and
reach content the component does not render.

## Plain declarations for composed utilities

Tailwind composes `box-shadow`, `transform`, `filter`, `backdrop-filter`
and gradients through custom properties registered with `@property`, so
that a shadow in one rule and a ring in another combine:

```css
.card {
  --tw-shadow: 0 1px 3px 0 var(--tw-shadow-color, rgb(0 0 0 / 0.1)), ...;
  box-shadow: var(--tw-inset-shadow, 0 0 #0000), ..., var(--tw-shadow);
}
@property --tw-shadow { syntax: "*"; inherits: false; initial-value: 0 0 #0000; }
```

That is correct, and more than a node needs when its shadow and its ring
sit in the same rule. `tailwind({ output: 'styles', compiler,
plainComposition: true })` writes such a composition with its value:

<!-- example: tailwind-plain-composition -->
```ts
const result = process(template, {
  extensions: [
    bem(),
    tailwind({ output: 'styles', compiler, plainComposition: true }),
  ],
});
// classes: ['shadow-sm', 'ring-1', 'translate-y-1', 'blur-sm']
// .card {
//   translate: 0 0.25rem;
//   box-shadow: 0 0 0 1px currentcolor, 0 1px 3px 0 rgb(0 0 0 / 0.1),
//     0 1px 2px -1px rgb(0 0 0 / 0.1);
//   filter: blur(8px);
// }
```

No `--tw-` property and no `@property` rule is left for that node. The
values are Tailwind's own declarations with each `var()` replaced by what
a browser resolves it to in that rule: the value the rule sets, else the
property's registered initial value, else the `var()`'s own fallback. The
result is then written as a person would write it, drawing the same:

- a `box-shadow` loses the layers that draw nothing. Tailwind composes
  five layers and fills the ones a node does not use with `0 0 #0000`;
  only the ring and the shadow the node has are written, and
  `shadow-none` alone is `box-shadow: none`;
- constant arithmetic is folded: a ring's `calc(2px + 0px)` is `2px`,
  `calc(0.25rem * 4)` is `1rem`, `calc(calc(1 / 2 * 100%) * -1)` is
  `-50%`. A division without an exact result (`calc(1.25 / 0.875)`) and a
  calculation over a `var()` or two units stay as written;
- a `transform` loses a member that turns or skews by nothing.

The element is drawn the same. The computed `box-shadow`, read by a
script or a transition, lists the layers that draw and no transparent
ones, so it is not the text Tailwind's own build computes.

A composition is resolved only where it sits in one rule:

| The node's utilities | |
|---|---|
| `shadow-sm ring-1` | `box-shadow: 0 0 0 1px currentcolor, 0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)` |
| `ring-2 ring-offset-2` | `box-shadow: 0 0 0 2px #fff, 0 0 0 4px currentcolor` |
| `-translate-y-1/2 translate-x-2 skew-x-6` | `translate: 0.5rem -50%` and `transform: skewX(6deg)` |
| `hover:shadow-lg hover:ring-1` | one `box-shadow`, in the hover rule |
| `bg-linear-to-r from-sky-500 to-indigo-500` | one `background-image`, and Tailwind's `@supports` block with the `oklab` form of it |
| `shadow-sm focus-visible:ring-2` | kept as Tailwind writes it: the two rules combine through the custom properties |
| `shadow-sm`, and `ring-2` on a variant arm | kept, for the same reason |
| `shadow-sm md:shadow-lg` | kept |
| `translate-x-4 shadow-sm hover:ring-2` | the translate is plain, the shadow is kept |

A composition is never resolved in part, and a node that keeps one gets
for it exactly what it gets without the option. It is also kept when
something else in the component can take part in it: an authored style
that names one of its custom properties, or a rule of another node that
styles other elements (`[&>*]:shadow-md` on the parent). A utility that
only sets a property of a composition no utility of the node completes
(`ring-red-500` alone) is left as it is.

What it cannot do: see a rule of another component or a consumer's own
class. A consumer's Tailwind `ring-2` on a node whose shadow is plain
replaces the shadow, where the custom properties would have combined the
two; leave the option off for a kit whose consumers add composed
utilities to its nodes. The option takes a compiler under `output:
'styles'` and is an error there without one; under the other outputs it
is ignored.

## Utilities written in `class`

A utility kit written by hand keeps its utilities in class strings, and a
variant's in a class under a condition. `tailwind({ compiler, classSource:
true })` reads them as a source. The compiler is what tells a utility from
a class of the same shape, so the option takes one under every `output`
and is an error without it.

<!-- example: tailwind-class-source -->
```ts
const template = defineTemplate({
  type: 'component',
  name: 'Button',
  props: { variant: { type: "'solid' | 'outline'", default: 'solid' } },
  children: [
    {
      type: 'element',
      tag: 'button',
      attributes: { class: 'button inline-flex items-center rounded-md' },
      conditionalAttributes: [
        {
          condition: "variant === 'outline'",
          attributes: { class: 'button--outline border text-primary' },
        },
      ],
      children: [{ type: 'slot' }],
    },
  ],
});
const result = process(template, {
  extensions: [tailwind({ output: 'styles', compiler, classSource: true })],
});
// <button class="button">, and class="button--outline" under the condition
// .button { display: inline-flex; align-items: center; border-radius: 0.375rem; }
// .button--outline {
//   border-style: var(--tw-border-style, solid);
//   border-width: 1px;
//   color: var(--color-primary);
// }
```

- A literal class of a node's `class` that the compiler recognizes is
  treated as one written in `extensions.tailwind.classes`, ahead of the
  ones written there.
- A literal class of a `conditionalAttributes` entry that it recognizes is
  a utility carried under the entry's condition, as a
  [variant arm's](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md#variants-with-utilities) is.
- Every other class stays the author's: a class Tailwind does not know
  (`button`, `js-toggle`), a `group` or `peer` marker, and a naming
  extension's class. A class expression is a run-time value and is never
  read; a utility in a string literal of one still gets the warning.

What that means per output:

| `output` | The utilities read from `class` |
|---|---|
| `'classes'` | stay where they are written, so the markup is the same. They pass through the [`classMerge`](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md#letting-a-consumers-class-win) function, an entry's under its condition. A utility is never picked as the node's selector. |
| `'styles'` | leave the class list and convert into the node's rule; an entry's become the rule of the entry's first remaining class. |
| `'apply'` | leave the class list and are written in the `@apply` statement of the same rules. |

Under `'styles'` and `'apply'` an entry's utilities become the rule of the
entry's own class beside them: `'button--outline border text-primary'`.
An entry of only utilities sets a generated `data-jte-<component>-<n>` attribute
while its condition holds, and its utilities are the rule of that
attribute, so a kit written with each variant as an entry of utilities
converts as written; as classes it needs no rule and builds as written.
Two entries with different conditions that keep the same class
(`'on p-8'` and `'on m-2'`) would give that class both rules, so either
condition would apply both: that is an error naming both entries, and
each takes a class of its own. A node whose every class is a utility
takes the `data-jte-node` attribute.

**The two outputs can differ, and the build says where.** As rules, an
entry's rule follows the node's, so the entry's `p-2` wins over the
node's `p-8`. As classes both are on the element and Tailwind's
stylesheet decides, which writes `p-8` after `p-2`. A template that reads
utilities from `class` is one both outputs build, so each build warns
about such a pair, naming the entry or the variant arm as it is written
and which utility applies in each output. Taking the overridden utility
off the node and writing it under the conditions it is meant for gives
one result everywhere.

**A class of the kit's own that is also a utility's name.** `container`,
`grid`, `table`, `hidden`, `static`, `fixed` and `block` are utilities to
Tailwind and common names for a component's own class. List the ones the
kit owns and they stay classes, wherever they are written:

<!-- example: tailwind-class-source-except -->
```ts
tailwind({
  output: 'styles',
  compiler,
  classSource: { except: ['container'] },
});
```

A class read as a utility whose name is one of those common names, on a
node with no other class of its own and no `naming`, gets a warning once
per component that names the option: the class may have been the node's
name.

What cannot be told apart is an error, never a guess:

- a recognized utility that a naming extension also gives the node, such
  as a BEM block named `grid` or `container`;
- a recognized utility that a nested key of the node's style, of a
  variant arm's or of an ancestor's names as a class (`&.container`,
  `& .grid`); listing the class in `except` keeps it a class;
- a recognized utility in a `conditionalAttributes` entry that has a
  `style` of its own, since nothing orders that rule against the
  utilities. Write the entry's style as utilities too, or move the
  condition to a variant arm, which takes both.

A stylesheet loaded onto the template that styles such a class finds no
node carrying it, which the loader reports.

What it cannot do: read classes assembled when the component runs (a
class expression, a helper that picks classes by prop), and name an
entry's rule by itself.

## Dark mode with a compiler

Without a `darkSelector`, `dark:` follows the theme: a
`@custom-variant dark (...)` it declares, else `prefers-color-scheme`. Pass
`darkSelector` to `loadTailwindCompiler` to write `dark:` under a selector
as the table does, `'.dark'` becoming `:where(:root:is(.dark)) &`; it
replaces a dark variant the theme declares. `tailwind()` takes the dark
selector from the compiler, and a `darkSelector` given to both must be the
same one.

A theme's own variant such as `@custom-variant dark (&:is(.dark *))` is not
anchored to the page root. A target that scopes component CSS rewrites it
so that it matches a `.dark` element inside the component only; under
Svelte's `in-file` placement, use `darkSelector`, whose root-anchored
selector Svelte leaves as written.
