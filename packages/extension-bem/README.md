# @js-template-engine/extension-bem

The BEM styling extension. Writes each node's name - its component, part,
modifiers and states - as `block__element--modifier` classes on components
defined as plain, typed data, alongside any target extension, or on the html
target the engine renders itself.

<!-- example: bem-process -->
```ts
import { process } from '@js-template-engine/core';
import { bem } from '@js-template-engine/extension-bem';
import { defineTemplate } from '@js-template-engine/types';

const template = defineTemplate({
  type: 'component',
  name: 'Card',
  children: [
    {
      type: 'element',
      tag: 'article',
      children: [
        {
          type: 'element',
          tag: 'h2',
          naming: { part: 'title', modifiers: ['centered'] },
          children: [{ type: 'text', content: 'Hello' }],
        },
      ],
    },
  ],
});

const result = process(template, { extensions: [bem()] });
// <article class="card">
//   <h2 class="card__title card__title--centered">Hello</h2>
// </article>
```

## Naming a node

A node says what it is under its `naming` key, in parts that belong to no
one convention, and `bem()` writes them as BEM classes:

| Key | Type | BEM | Class |
|---|---|---|---|
| `component` | `string` | The block. | `block` |
| `part` | `string` | An element of the block. | `block__element` |
| `modifiers` | `string[]` | One class per modifier, on the node's base class. | `base--modifier` |
| `states` | `string[]` | One class per state, written as a modifier unless `state: 'class'`. | `base--state` |

- **The block is the template's name.** A component named `MediaCard` has
  the block `media-card` without writing it anywhere. `naming.component`
  on a node sets another block for that node and everything inside it,
  through fragments, conditional branches, iteration bodies and slot
  fallbacks; the nearest one wins.
- **The root names itself.** In a component where some element has a
  `naming` object, an element with no element above it is the block, with
  no `naming` of its own. `naming: false` on such an element leaves it
  without a class, and `naming: {}` names any node as the block itself. A
  root that refers to another component (a capitalized tag) is never named
  by itself, since its class would be passed into that component; give it
  a `naming` of its own to name it. A component with no `naming` object
  gets no class from this rule, unless the extension is built with
  `root: 'always'` - or one of the root's variant arms has a `modifier`, a
  `state` or a `style`, whose rule needs a class: that root is the block,
  as `naming: {}` would make it. A root or arm written in `extensions.bem`
  keys, or in another convention's keys the build reads (one whose
  extension is in the build or whose key map is in `sources`), keeps
  exactly what its keys say, and an arm with only classes leaves the root
  unnamed. An arm with only a style names it only where no element or
  arm of the component is written in such keys, so a template written in
  keys alone renders as it always did.
- **A node without `part` is the block**, and a node with one is that
  element of it.

The contributed classes - the base class, then the modifiers, then the
states - are appended after the node's static `attributes.class` list, with
duplicates dropped (the first occurrence wins). Each name is a non-empty
string; an empty one, or a key `naming` does not take, is a validation
error.

### Casing

Names are written in kebab case, whichever way the template spells them:
`iconLabel`, `icon-label` and `IconLabel` are all `icon-label`. A name is
split into words at hyphens, underscores, spaces and case boundaries (a run
of capitals is one word, so `HTMLParser` is "HTML parser"; a digit never
starts a word, so `h2` stays whole) and joined in the case of its part. A
name already in the case stays as it is, except that in camel and pascal
case one-letter words that follow each other join into capitals alone
(`a-b` is `AB`), which read back as one word (`Ab`).
Each part has its own casing, set under the `casing` option:

```text
bem({
  casing: {
    block: 'pascal',                                  // MediaCard
    element: { case: 'pascal', acronyms: 'upper' },   // HTMLParser, not HtmlParser
    modifier: { case: 'snake', letters: 'upper' },    // IS_LARGE
    state: 'kebab',
  },
})
```

| Case | `iconLabel` becomes | Option |
|---|---|---|
| `'kebab'` | `icon-label` | `letters: 'upper'` gives `ICON-LABEL` |
| `'snake'` | `icon_label` | `letters: 'upper'` gives `ICON_LABEL` |
| `'camel'` | `iconLabel` | `acronyms: 'upper'` keeps a word given in capitals (`parseHTML`) |
| `'pascal'` | `IconLabel` | `acronyms: 'upper'` keeps a word given in capitals (`HTMLParser`) |
| `'verbatim'` | `iconLabel`, as given | |

A casing is a case by name or an object `{ case, acronyms?, letters? }`.
`bem()` throws for a case outside the five, for `acronyms` on a case other
than `'camel'` and `'pascal'`, for `letters` on a case other than `'kebab'`
and `'snake'`, and for a part other than `block`, `element`, `modifier` and
`state`.

### Namespace

`namespace` puts a word in front of every block before it is cased:

```text
bem({ namespace: 'djui' })                                // djui-button
bem({ namespace: 'djui', casing: { block: 'pascal' } })   // DjuiButton
```

It is a word of letters, digits, hyphens and underscores; `bem()` throws
for anything else.

### The `extensions.bem` keys

A name in BEM's own words goes under the node's `extensions.bem` block,
which takes `block`, `element` and `modifiers`. `bem()` writes these
exactly as given, with no casing and no namespace, so
`extensions: { bem: { block: 'DjuiBadge' } }` is the class `DjuiBadge`
under every option.

```text
extensions: { bem: { block: 'btn', element: 'icon', modifiers: ['raised'] } }
// → class="btn__icon btn__icon--raised"
```

Each key stands for its own part, and wins over the same part of `naming`:
a node with `naming: { part: 'iconLabel' }` and
`extensions: { bem: { element: 'icon' } }` is `button__icon` under `bem()`
and `Button-iconLabel` under SUIT CSS. A `block` holds for the node's
descendants, as `naming.component` does. A variant arm takes the same kind
of block, `extensions: { bem: { modifier: 'lg' } }`, for the arm's modifier
in BEM's own spelling.

A component written with these keys alone, with no `naming` object on any
element, is exactly what the keys say. No root is named for it, and a node
belongs to the block a key sets on it or on an element above it: an
`element` or `modifiers` with no such block contributes nothing, and
processing warns that the override has no effective block. Once some
element of the component has a `naming` object, the template's name is the
block of such a node.

### Reading another convention's names

`bem()` reads a name written in another convention's keys where that
convention's extension is in the same build, or where its key map is given
in `sources`:

```text
import { suitNamingKeys } from '@js-template-engine/extension-suit';

bem({ sources: [suitNamingKeys] })
// extensions: { suit: { componentName: 'MediaCard', descendantName: 'titleBar' } }
// → class="media-card__title-bar"
```

Such a name is read where a node has neither a BEM key nor a `naming`
value for that part, and is written in BEM's casing, without the
namespace. With neither the extension nor the key map, another
convention's block is not read. `bemNamingKeys`, exported here, is BEM's
own key map, for a convention that reads names written for BEM:
`suit({ sources: [bemNamingKeys] })`. The CLI and `scaffold-ui-kit` pass
both to every naming convention they build, so a kit written with
`extensions.bem` builds as SUIT CSS with no configuration.

### States

BEM has no state of its own, so a state - one in `naming.states`, or a
variant arm's `state` - is written as a modifier: `button--disabled`.
`state: 'class'` writes a class of its own instead, the `statePrefix` and
the state: `is-disabled`. That class reads alike on every node, so the rule
of a variant's state is the compound of the node's class and the state
class, written `:where(.button).is-disabled` so that it weighs one class,
as a modifier's rule does. Either way the rule stands among the other
arms' rules in the order the variants are written, after the node's own
rule, so of two arms that both hold the later one applies.

## Options

<!-- example: bem-separators -->
```ts
bem({ elementSeparator: '__', modifierSeparator: '--' })
```

| Option | Default | |
|---|---|---|
| `elementSeparator` | `'__'` | Joins block and element. A word of letters, digits, hyphens and underscores. |
| `modifierSeparator` | `'--'` | Joins base class and modifier. A word as above. |
| `state` | `'modifier'` | How a state is written: `'modifier'` as `base--state`, `'class'` as a class of its own. |
| `statePrefix` | `'is-'` | Starts a state's class under `state: 'class'`: the state `open` is `is-open`. A word as above. Not read without `state: 'class'`. |
| `casing` | kebab case for every part | The casing of `block`, `element`, `modifier` and `state`; see [Casing](#casing). |
| `namespace` | none | A word in front of every block; see [Namespace](#namespace). |
| `root` | `'named-components'` | When a component's root is named as the block by itself: in a component where some element has a `naming` object (or, in a component with none, where one of the root's variant arms has a `modifier`, a `state` or a `style`), or `'always'`. |
| `sources` | none | Key maps of other conventions whose names are read; see [Reading another convention's names](#reading-another-conventions-names). |
| `mode` | `'literal'` | `'literal'` contributes BEM class strings. `'runtime'` renders them as `bem(...)` calls for the scripted targets (see below). |
| `importSource` | `'use-bem'` | The package the runtime helper is imported from in `'runtime'` mode. |

`bem()` throws for a value that `casing`, `namespace`, `root` or `state`
does not take, and for a separator or `statePrefix` that is not a word of
letters, digits, hyphens and underscores. An option it does not have is
not read. The classes are spelled by the BEM convention of
[`use-bem`](https://www.npmjs.com/package/use-bem), the package the
runtime mode below calls.

## Runtime mode

<!-- example: bem-runtime -->
```ts
bem({ mode: 'runtime' })
```

In `'runtime'` mode the BEM classes render as [`use-bem`](https://www.npmjs.com/package/use-bem)
`bem(...)` calls for the React, Vue, and Svelte targets, instead of literal
class strings. Each component emits one helper setup line - `useBem('block')`
from `use-bem/react` in React, `createBem('block')` from `use-bem` in Vue and
Svelte - and each node renders its classes as `bem('element', modifiers)`. A
condition-gated modifier folds into the call's record argument; an
out-of-vocabulary conditional class stays as ordinary conditional rendering.

The literal classes are unchanged everywhere they are statically determinable:
the generated stylesheet, selector targeting, and the html target all render the same
class strings as `'literal'` mode - only the React, Vue and Svelte markup swaps them for
calls. A state written as a modifier is a modifier of the call; under
`state: 'class'` it is no part of a call, and its class is a literal joined
after it, as `bem('panel') + ' is-open'`. A kit using runtime mode ships
`use-bem` as a peer dependency. A component has one block in this mode, the
template's name or the one a node sets; a second block is an error. In a
component written with `extensions.bem` alone, an element above the node
that sets the block has no name and renders no call.

## Styling

BEM classes are semantic: when a node has no static class, generated CSS
(nested styles such as `':hover'` blocks) targets the node through its
first BEM class instead of a generated `data-jte-node` attribute.

Two nodes may share one BEM element, such as column and row headers that are
both `table__header`. Given the same style, the rule is emitted once. Given
different declarations for the same selector, both nodes carry the class,
so each node's rule styles the other too, and the build warns, naming both nodes:
style the class on one node, or give one of them a modifier. Declarations in
another order count as the same rule.

A rule only one node has warns too when it can also match the other node:
`'&:first-child'` or `'&:hover'` on the row header gives
`.table__header:first-child`, which can style the column header as well. Key
such a rule on a modifier only that node carries
(`'&.table__header--row': { '&:first-child': ... }`), and it matches that
node alone, without a warning. The class styled inside `@media` on one of
two nodes that both style it warns the same way. A warning names each node by its tag,
classes and other attributes, such as `<th class="table__header"
scope="row">`, and by its path in the template.

A conditional modifier or state goes in the node's `variants`: each arm
names the `modifier` or `state` its condition turns on, and the extension
writes the arm's class, `base--modifier` or `base--state`. A prop variant's
arm is named after its value, so `{ prop: 'size', values: { small: {}, large: {} } }`
on the root of a component named `Button` renders `button--small` while
`size === 'small'` and `button--large` while `size === 'large'`. An arm's
`style` becomes the rule of its class (`.button--large`,
`.button--disabled`); under `state: 'class'` a state arm's rule is
`:where(.button).is-disabled`. A condition-gated class may also be spelled
out in the node's `conditionalAttributes`, which carries the condition
explicitly.

Two prop variants of one node with a value in common, such as
`variant: { default, outline }` beside `size: { default, small }`, would
both write `button--default`, which fails the build with an error naming
both arms. Give one arm a modifier of its own:
`size: { default: { modifier: 'size-default' }, small: {} }`. Two names
the casing writes alike, such as `small` and `Small`, meet in one class the
same way. A build with no naming extension writes no modifier class, so the
same template builds there as it is.

## Modifier specificity

When you style a node's own modifier with a self-compound selector
(`&.block--modifier`), `bem()` collapses it to the single-class form on
emission, so the rule keeps a hand-written modifier's specificity (`0,1,0`)
instead of the doubled `0,2,0` compound:

<!-- example: bem-style-collapse -->
```ts
naming: {},
attributes: {
  style: {
    padding: '0.25rem 0.5rem',
    '&.card--featured': { color: '#fff' },
    '&.is-open': { outline: '1px solid' },
  },
}
// .card { padding: 0.25rem 0.5rem; }
// .card--featured { color: #fff; }   ← collapsed (0,1,0)
// .card.is-open { outline: 1px solid; }   ← not the node's vocabulary, left as written
```

The collapse applies in `css`, `scss` and `less` output (in SCSS and Less the
modifier nests as `&--featured`; under native CSS nesting it is a top-level
`.card--featured` rule of its own), and inside `@media` blocks. It fires only for a
selector that matches the node's own block/element vocabulary, as the
extension writes it (`naming: {}` on the root of a component named `Card`
is the class `card`); an
out-of-vocabulary compound (`&.is-open`) is left untouched, and without
`bem()` in the run the compound emits as written - heavier specificity, not
a broken selector. Write the modifier as `&.block--modifier`, which is CSS
in every stylesheet language, never as the Sass-only `&--modifier`.

A [naming token](https://github.com/djurnamn/js-template-engine/blob/main/documentation/styling.md#naming-tokens)
names the same class without spelling it, so the key holds under SUIT CSS
too and a misspelled name is a validation error: `'&:--modifier(featured)'`
is `.card--featured`, `':--part(title)'` the rule of `.card__title`, and
`'&:not(:--modifier(bare)):has(:--part(input):focus-visible)'` on a
`switch` is `.switch:not(.switch--bare):has(.switch__input:focus-visible)`.
A token's class collapses as a spelled one does.

A comma-separated key is a selector list, and each selector in it collapses
on its own. On a node whose class is `table__cell`,
`'&.table__cell--numeric, &.table__header--numeric'` emits
`.table__cell--numeric`: the node's own modifier collapses, and the
modifier of another element of the block is dropped, since a `table__cell`
node never carries it. So one style object can be spread on the cells and
the headers, and each keeps its own modifier's rule. A node that can carry
a class of the other element - one in its `class` or
`conditionalAttributes`, a class expression, or a target's `attributes`
override setting its class - keeps the selector, compound (`.table__cell.table__header--numeric`), as does any
other selector outside the node's own vocabulary (`&.is-open`). An empty
selector from a trailing comma is dropped.

## Other conventions

[`@js-template-engine/extension-suit`](../extension-suit) writes the same
names as SUIT CSS classes, and its README shows how to write a convention
of your own. With two naming extensions in one build, each contributes its
classes, in the order the extensions are listed, and the first one's class
is the node's selector.

## Combining with a target

Pass `bem()` together with a target extension to get the same classes in
every target:

<!-- example: bem-targets -->
```ts
process(template, { extensions: [react(), bem()] });
process(template, { extensions: [vue(), bem()] });
process(template, { extensions: [svelte(), bem()] });
```

With more than one styling extension, classes are contributed in the order
the extensions appear in `extensions`.

## License

MIT
