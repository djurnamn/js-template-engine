# Converting CSS to utilities

Part of the [@js-template-engine/extension-tailwind](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md) documentation.


`tailwind({ convertStyles: true })` is the inverse of `output: 'styles'`:
each element's authored `style` object becomes Tailwind utility classes,
and no longer emits as CSS. An author can write plain CSS and ship a kit of
utility-class components - the storage format and the output format are
independent choices.

<!-- example: tailwind-convert-styles -->
```ts
const result = process(template, {
  extensions: [react(), tailwind({ convertStyles: true })],
});
// style: { paddingInline: '1rem', borderRadius: '0.375rem', display: 'flex' }
// → className="px-4 rounded-md flex"
```

Each declaration resolves against the **same bundled v4 default theme** to
its canonical named utility when the value is on the theme's scale or is
one of its variables (`var(--color-zinc-900)` → `bg-zinc-900`), an
arbitrary value (`padding: 3px` → `p-[3px]`) when it is not, or an
arbitrary property (`mask-type: luminance` → `[mask-type:luminance]`) when
the property has no utility family. A
declaration's `!important` becomes the trailing `!`; an opacity expressed as
`color-mix()` returns to a `/` opacity modifier where recognizable.

A per-property `$expression` value cannot become a static utility, so it
stays on the element's `style` and renders through the target's dynamic
mechanism; only its static siblings convert. `convertStyles` is independent
of `output` and reads the authored `style` only. It defaults to `false`.

## Named utilities

A declaration takes the utility Tailwind itself has for it, whether or not
`output: 'styles'` converts that utility. The names come from two tables
generated from tailwindcss 4.3.5 and committed with the package: its
static utilities, and its functional roots that write one property
whatever the type of their value, with the values the default theme names.
A test holds both to the installed package.

```text
cursor: pointer              → cursor-pointer
flex: 1                      → flex-1
place-items: center          → place-items-center
float: left                  → float-left
opacity: 0                   → opacity-0
margin-inline-start: 0.25rem → ms-1
inset-inline-end: 1px        → inset-e-px
letter-spacing: 0.03em       → tracking-[0.03em]
background-color: var(--color-zinc-900) → bg-zinc-900
border-radius: var(--radius-md)         → rounded-md
padding: calc(var(--spacing) * 4)       → p-4
```

- A utility is used only when it converts back to the declaration it came
  from: through the conversion table, or for a utility the table does not
  map (`ms-1`, `float-left`) through the generated tables.
- A zero is the same in every unit, so `padding: 0px` is `p-0` and
  `opacity: 0` is `opacity-0`. No other value is rewritten: `opacity: 0.6`
  stays `opacity-[0.6]`, not `opacity-60`.
- Declarations of one block that together are one static utility become it:
  `overflow: hidden`, `text-overflow: ellipsis` and `white-space: nowrap`
  are `truncate`, and `width: 100%` with `height: 100%` is `size-full`.
  Tailwind places such a utility by the first of its properties, so the
  declarations stay separate utilities where that would let another
  declaration of the element win or lose differently.
- A `background` shorthand stays an arbitrary property,
  `[background:var(--surface)]`. `bg-[var(--surface)]` sets
  `background-color` alone and would leave in place an image the shorthand
  resets. Write `backgroundColor` to get `bg-[...]`.
- A `box-shadow` whose value is one of Tailwind's named shadows becomes
  that utility (`shadow-md`). Any other stays an arbitrary property,
  `[box-shadow:0_4px_12px_rgba(0,_0,_0,_0.15)]`: `shadow-[...]` would be
  composed with Tailwind's ring and inset shadow layers, and compute to
  five layers where the authored style has one.
- `mask-type` stays an arbitrary property.

### Theme variables

A declaration whose value is a theme variable takes the variable's own
utility where that utility declares exactly the declaration. A Tailwind
build writes `bg-zinc-900` as `background-color: var(--color-zinc-900)`,
so that declaration becomes `bg-zinc-900`. From the default theme this
covers:

| Variables | Utilities |
|---|---|
| `--color-*` | `bg-`, `text-`, `border-` and its sides, `outline-`, `decoration-`, `accent-`, `caret-`, `fill-`, `stroke-` |
| `--radius-*` | `rounded-` and its single corners (`rounded-tl-`, `rounded-ss-`) |
| `--font-*`, `--font-weight-*` | `font-` (`font-mono`, `font-bold`) |
| `--tracking-*`, `--leading-*` | `tracking-`, `leading-` |
| `--container-*` | `w-`, `min-w-`, `max-w-`, `inline-`, `min-inline-`, `max-inline-`, `basis-`, `columns-` |
| `--breakpoint-*` | `max-w-screen-` |
| `--ease-*`, `--animate-*`, `--aspect-*`, `--perspective-*` | `ease-`, `animate-`, `aspect-`, `perspective-` |
| `--spacing` | the spacing utilities: `var(--spacing)` is `p-1`, `calc(var(--spacing) * 4)` is `p-4`, `calc(var(--spacing) * -2)` on a margin is `-mt-2` |

The rest stay arbitrary values, since their utility declares something
else: `text-sm` sets a line height beside `font-size: var(--text-sm)`,
`shadow-md` and `blur-sm` compose their value through Tailwind's custom
properties, `rounded-t-lg` sets two corners, and `p-0` writes `0px`, not
a multiple of `--spacing`. So do a variable with a fallback
(`var(--color-zinc-900, #000)` → `bg-[var(--color-zinc-900,_#000)]`) and a
variable the theme does not declare (`var(--color-primary)` →
`bg-[var(--color-primary)]`): the consumer's Tailwind build would not
generate a utility for it.

**A kit's own theme.** A utility of the kit's theme exists only in a
Tailwind build that loads that theme. A consumer whose entry stylesheet
does not declare `--color-primary` in `@theme` gets no rule for
`bg-primary`, and the style would be lost without an error, where
`bg-[var(--color-primary)]` needs only the variable at run time. So the
theme's variables convert only when the build says the theme reaches the
consumer: given a compiler loaded with the kit's theme stylesheet (see
[Converting through the Tailwind compiler](converting-through-the-tailwind-compiler.md))
and `themeShared: true`, `convertStyles` resolves them the same way, under
every `output`:

<!-- example: tailwind-convert-styles-theme -->
```ts
const compiler = await loadTailwindCompiler({
  theme: 'src/styles/theme.css', // @theme { --color-primary: #123456; }
});
const result = process(template, {
  extensions: [
    react(),
    tailwind({ convertStyles: true, compiler, themeShared: true }),
  ],
});
// style: { backgroundColor: 'var(--color-primary)', borderRadius: 'var(--radius-md)' }
// → className="bg-primary rounded-md"
```

`themeShared` defaults to `false`: the theme's own variables then stay
arbitrary values (`bg-[var(--color-primary)]`), and only the default
theme's convert. Ship the theme stylesheet with the components and tell
consumers to import it from their Tailwind entry, after
`@import "tailwindcss"`, before setting it. A kit built with
`scaffold-ui-kit` sets it itself, for a styling whose shared modules hold
the theme stylesheet and the stylesheets it imports.

Each utility is checked against what the compiler generates for it, with
or without `themeShared`. A variable declared with `@theme inline` is
written by its utility as its value: with `--color-primary:
var(--primary)`, `bg-primary` declares `background-color: var(--primary)`,
so `var(--primary)` becomes `bg-primary` and `var(--color-primary)` stays
an arbitrary value. A variable of the default theme stays an arbitrary
value where the kit's theme removes it (`--color-*: initial`), declares it
again inline, or gives its utility another variable to read
(`--spacing-md` makes `max-w-md` declare `var(--spacing-md)`).

## Nested keys that convert

A nested block becomes the variant its key reads back as. Stacked nesting
gives stacked variants, the outermost first.

| Key | Variant |
|---|---|
| `:hover`, `:focus`, `:focus-visible`, `:focus-within`, `:active`, `:visited`, `:target` | `hover:`, `focus:`, ... |
| `:first-child`, `:last-child`, `:only-child`, `:nth-child(odd)`, `:nth-child(even)`, `:first-of-type`, `:last-of-type`, `:only-of-type`, `:empty` | `first:`, `last:`, `only:`, `odd:`, `even:`, ... |
| `:disabled`, `:enabled`, `:checked`, `:indeterminate`, `:required`, `:optional`, `:valid`, `:invalid`, `:user-valid`, `:user-invalid`, `:read-only`, `:placeholder-shown` | `disabled:`, `checked:`, ... |
| `:is([open], :popover-open, :open)` | `open:` |
| `::placeholder`, `::selection`, `::marker`, `::backdrop`, `::first-line`, `::first-letter` | `placeholder:`, `selection:`, ... |
| `@media (hover: hover)` holding `:hover` | `hover:` |
| `@media (min-width: 48rem)` and the other default breakpoints | `md:`, ... |
| `@media (prefers-color-scheme: dark)`, or the `darkSelector` key | `dark:` |
| `@media (prefers-reduced-motion: no-preference)`, `(prefers-reduced-motion: reduce)` | `motion-safe:`, `motion-reduce:` |
| `@media print` | `print:` |
| `&[aria-invalid="true"]`, `&[data-active]` | `aria-invalid:`, `data-active:` |
| `&[data-state="open"]`, `&[data-lang\|="en" i]` | `data-[state=open]:`, `data-[lang\|=en_i]:` |
| `&:is(:where(.group):hover *)` inside `@media (hover: hover)` | `group-hover:` |
| `&:is(:where(.peer):checked ~ *)`, `&:is(:where(.group\/card)[data-state="open"] *)` | `peer-checked:`, `group-data-[state=open]/card:` |
| `&:has(> input:checked)`, `&:has(.icon)` | `has-[>_input:checked]:`, `has-[.icon]:` |
| `&:has(:checked)`, `&:not(:disabled)` | `has-checked:`, `not-disabled:` |
| `&:not(.plain, .ghost)`, `&:not([data-state="open"])` | `not-[.plain,_.ghost]:`, `not-[[data-state=open]]:` |
| `&:is(.a, .b)`, `&:where(.a)`, `&:not(.a):not(.b)` | `[&:is(.a,_.b)]:`, `[&:where(.a)]:`, `[&:not(.a):not(.b)]:` |
| `:indeterminate, &[data-indeterminate]` | `indeterminate:` and `data-indeterminate:` |
| `&`, `:is(&)` | none: the element itself |

- **Attribute, group and peer keys** read back when they are spelled as
  `output: 'styles'` writes them (see [Attribute variants](converting-utilities-to-css.md#attribute-variants)
  and [Group and peer variants](converting-utilities-to-css.md#group-and-peer-variants)). The `group` or
  `peer` marker is a literal class of the marked element, and with
  `tailwind()` in the build a marker is never the selector of a node's own
  rule: a node with `class: 'peer'` and a `naming` hangs its rule on the
  naming class.
- **`:has()`, `:not()`, `:is()` and `:where()`** convert where they select
  the element itself: `&` followed by one or several of the four. One
  `:has()` or `:not()` is the `has-[...]` or `not-[...]` variant, or the
  named form for a pseudo-class that has a variant; anything else is an
  arbitrary variant holding the key. Tailwind compiles each to the same
  selector, or for `has-[...]` and `not-[...]` to that selector wrapped in
  `:is()`, which selects the same elements with the same specificity. The
  `&` may be left out. A quoted attribute value that is an identifier is
  written unquoted; any other quote has no place in a class name and leaves
  the key unconverted.
- **A selector list** converts once for each member, so its block becomes
  one set of utilities per member. Every member needs a variant.
- The order of the blocks matters as it does in the stylesheet. Tailwind
  sorts utilities by their variants, not by the class list, so two blocks
  that set one property to different values convert only when the authored
  order is the order Tailwind applies them in: `:focus` before `:active`,
  an `aria-*` key before a `data-*` key, `:hover` before `:has()`. Any
  other order is a processing error that names both declarations, their
  keys, the two utilities and the order Tailwind sorts the variants in.

A nested block with no variant - a descendant, sibling or parent selector
(`'& .icon'`, `':checked + &'`, `'.card--large &'`), a self-compound class
the node never carries, an attribute or `group-*`/`peer-*` key spelled
another way - is a **processing error** naming the selector and the node.
Every key and declaration of a component that does not convert is reported
in one error, one line each, so a build lists all of them at once.

## Rules that stay CSS

A rule that cannot be a utility belongs in the component-level `style`
string. It is CSS in every build of the template, with or without
`convertStyles`, and is written to the component's stylesheet as it stands:

<!-- example: tailwind-component-style -->
```ts
defineTemplate({
  type: 'component',
  name: 'Checkbox',
  style:
    '.checkbox__icon { opacity: 0; }\n' +
    ':checked + .checkbox__icon { opacity: 1; }',
  children: [
    {
      type: 'element',
      tag: 'input',
      naming: { part: 'input' },
      attributes: { type: 'checkbox', style: { margin: 0 } },
    },
    {
      type: 'element',
      tag: 'span',
      naming: { part: 'icon' },
      attributes: { style: { position: 'absolute', inset: 0 } },
    },
  ],
});
```

```text
<input class="checkbox__input m-0">
<span class="checkbox__icon absolute inset-0">
and the two rules, as written, in the stylesheet
```

Put every value of the property in that rule set, the base value too
(`opacity: 0` above), so that no utility and no rule set the same property
of one element. [`unconvertedStyles: 'keep-style'`](fallbacks.md#styles-with-no-utility-form-unconvertedstyles)
keeps single keys of a node's style as rules instead, and fails where a
kept rule and a utility would meet.

**A kit's cascade layer and Tailwind's.** Tailwind writes its utilities in
the cascade layer `utilities`. Between two layers the one the page names
first loses, whatever the specificity of the rules, and a rule in no layer
wins over every layered one. So where a rule of a kit and a utility set the
same property of one element, the winner is decided by the order of the
stylesheets, not by either rule:

| The kit's rules are | Which applies |
|---|---|
| in a layer named before `@import "tailwindcss"` | the utility |
| in a layer first named after `@import "tailwindcss"` | the kit's rule |
| in no layer | the kit's rule |

A kit that ships utility-class components should therefore keep its rules
in a layer (`styling.layer`), tell its consumers to name that layer ahead
of Tailwind's, and never rely on a rule of its own overriding a utility:

```css
@layer kit.components;
@import "tailwindcss";
```

With that order a class the consumer passes (`className="p-8"`) overrides
the kit's rules as it overrides the kit's utilities.

## Styles through variants

The `style` of a variant arm converts too, to utilities carried on the
arm's condition:

<!-- example: tailwind-variants-styles -->
```ts
defineTemplate({
  type: 'component',
  name: 'Button',
  props: {
    size: { type: "'small' | 'large'", default: 'small' },
    disabled: { type: 'boolean', default: false },
  },
  children: [
    {
      type: 'element',
      tag: 'button',
      naming: {},
      attributes: {
        type: 'button',
        disabled: { $expression: 'disabled' },
        style: { display: 'inline-flex', height: '2.25rem', cursor: 'pointer' },
      },
      variants: [
        {
          prop: 'size',
          values: {
            small: { style: { paddingInline: '0.75rem' } },
            large: { style: { paddingInline: '1.5rem', height: '2.75rem' } },
          },
        },
        {
          condition: 'disabled',
          state: 'disabled',
          style: { opacity: '0.5', cursor: 'not-allowed' },
        },
      ],
      children: [{ type: 'slot' }],
    },
  ],
});
```

```text
className={'inline-flex'
  + (!(disabled) ? ' cursor-pointer' : '')
  + (size === 'small' ? ' h-9 px-3' : '')
  + (size === 'large' ? ' px-6 h-11' : '')
  + (disabled ? ' opacity-[0.5] cursor-not-allowed' : '')}
```

No stylesheet is written, and no naming extension is needed: the arms'
names render nothing in this build.

**The gating rule.** In a stylesheet the `large` rule's `height` overrides
the node's, because it comes later. A class list has no such order: with
`h-9` and `h-11` both on the element, Tailwind's own stylesheet decides,
by variant and then by property. So a declaration that an arm overrides is
carried only while that arm's condition does not hold: `cursor-pointer`
under `!(disabled)`, and `h-9` while `size` is not `large`. An arm that a
later arm overrides is gated the same way (`(open) && !(busy)`).

**How a gate is written.** Unconditional utilities come first, then the
gated ones, then each arm's in one condition.

- Where the gate is on a prop whose type is a union of string literals, and
  the prop is required or has a default, the prop always holds one of those
  values. The utility is then carried under the values that remain, when
  they are no more than the excluded ones: with `size` typed
  `'small' | 'large'`, "not `large`" is `size === 'small'`, and `h-9` joins
  the utilities of the `small` arm, as above. Several remaining values give
  one condition (`(variant === 'filled') || (variant === 'light')`), a
  remaining value without an arm a condition of its own, and a utility
  every value overrides is left out.
- Otherwise the negation stays, a comparison written with `!==`:
  `variant !== 'filled' && variant !== 'outline'`. That is the case for a
  prop typed `string`, an optional prop without a default, a type admitting
  `undefined`, and a condition comparing the prop with a value outside its
  type.
- A condition that is not a comparison is negated as `!(condition)`.
- A utility that several arms would each carry is written once, under
  those arms' conditions and ahead of the arms
  (`(variant === 'outline') || (variant === 'subtle')`), so each arm's own
  utilities stay together.

Two conditions are known not to hold together when one negates the other
(an arm and its `otherwise`) or when both compare one name with different
values (the arms of one prop). They are read by what they compare, so
`size === 'sm'`, `size === "sm"` and `'sm' === size` are one condition and
`size !== 'sm'` its negation. Any other two conditions are taken to be able
to hold together.

Which declaration overrides which follows the stylesheet a CSS build of the
same template writes: the node's rule, then an `otherwise` rule, then each
arm's rule in order, a modifier's and a state's alike, the more specific rule
winning before the later one. Where Tailwind's own order already gives that
result nothing is gated: a `hover:` utility of the node stays above an
arm's plain one, and `p-4` on the node sits before an arm's `pl-0`, because
Tailwind writes `padding` before `padding-left`.

A shorthand is written as its longhands where only that works. Tailwind
writes `[border:1px_solid_red]` after `border-blue-500`, so
`border: '1px solid red'` on the node with `borderColor` on an arm becomes
`border border-solid`, `border-[red]` while the arm does not hold, and the
arm's color while it does. `padding`, `margin`, `inset`, `gap` and their
`-inline` and `-block` forms are dealt out to their edges the same way. A
flow-relative pair is read as in a horizontal writing mode: `padding-inline`
is the left and right padding.

The same order holds inside one style: `{ paddingLeft: '3px', padding:
'5px' }` converts to `p-[5px]` alone, since the later shorthand replaces
the earlier longhand and Tailwind would write them the other way round.

Where no class list gives the authored result, the conversion is a
**processing error** naming both declarations, never a silent difference:

- a shorthand that cannot be told apart (`border: var(--border)`) beside a
  longhand of it;
- an overriding declaration that applies only under variants the other
  lacks (a state arm's `:hover` over the node's `:focus`);
- a utility authored beside the styles that a converted declaration would
  have to override (`h-8` in `extensions.tailwind.classes` with `height` in
  an arm's `style`): write both as utilities or both as styles. The other
  way round converts: a converted declaration gives way to an arm's
  authored utility.

The result is also checked before it is returned. For every combination of
the conditions, up to 4096 combinations, the utilities on the element must
be the authored declarations that apply, and must apply in the authored
order in Tailwind's stylesheet. A component with more combinations is
checked for every combination in which at most three conditions hold.

**Modifier classes in the node's style.** A key of the node's own style
naming a class the node carries under a condition converts on that
condition. That covers the class a naming extension writes for an arm's
modifier or state (`'&.button--large'`, `'&.button--disabled'`, with `bem()` in
the build), an arm's literal class, and a class hand-spelled in
`conditionalAttributes`, so a kit written with BEM modifier selectors
converts as it stands:

```text
style: { height: '2.25rem', '&.input--md': { height: '2.625rem' } }
conditionalAttributes: [{ condition: "size === 'md'", attributes: { class: ['input--md'] } }]
→ 'input' + (size === 'md' ? ' input--md' : '')
          + (size !== 'md' ? ' h-9' : '') + (size === 'md' ? ' h-10.5' : '')
```

A [naming token](https://github.com/djurnamn/js-template-engine/blob/main/documentation/styling.md#naming-tokens)
names such a class without spelling it, and converts the same way with or
without a naming extension in the build: a top-level `'&:--modifier(large)'`
or `'&:--state(busy)'` key converts on the condition of the arm that turns
the modifier or state on, its nested keys included
(`'&:--modifier(large)': { ':hover': { ... } }` gives `hover:` utilities on
that condition). Any other key holding a token (`'& > :--part(icon)'`,
`'&:--modifier(large):hover'`) is the processing error any selector without
a variant equivalent is, unless a naming extension in the build writes it
as a class and [`unconvertedStyles: 'keep-style'`](fallbacks.md#styles-with-no-utility-form-unconvertedstyles)
keeps it as a rule.

A `conditionalAttributes` entry's own `style` is not converted: it stays
the rule of the entry's class. A rule and a utility have no order between
them, so an entry whose style sets what a converted declaration of the same
node sets is a processing error naming both. Move the entry to `variants`
to convert it.
A key naming a class the node never carries is the processing error it is
for any selector without a variant equivalent.
