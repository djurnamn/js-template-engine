# @js-template-engine/extension-suit

The SUIT CSS styling extension. Writes each node's name - its component,
part, modifiers and states - as
[SUIT CSS](https://github.com/suitcss/suit/blob/master/doc/naming-conventions.md)
classes on components defined as plain, typed data, alongside any target
extension, or on the html target the engine renders itself.

<!-- example: suit-process -->
```ts
import { process } from '@js-template-engine/core';
import { suit } from '@js-template-engine/extension-suit';
import { defineTemplate } from '@js-template-engine/types';

const template = defineTemplate({
  type: 'component',
  name: 'Button',
  children: [
    {
      type: 'element',
      tag: 'button',
      naming: { modifiers: ['primary'], states: ['disabled'] },
      children: [
        {
          type: 'element',
          tag: 'span',
          naming: { part: 'iconLabel' },
          children: [{ type: 'text', content: 'Save' }],
        },
      ],
    },
  ],
});

const result = process(template, { extensions: [suit()] });
// <button class="Button Button--primary is-disabled">
//   <span class="Button-iconLabel">Save</span>
// </button>
```

## Naming a node

A node says what it is under its `naming` key, in parts that belong to no
one convention, and `suit()` writes them as SUIT CSS classes:

| Key | Type | SUIT CSS | Class |
|---|---|---|---|
| `component` | `string` | The component name. | `ComponentName` |
| `part` | `string` | A descendant of the component. | `ComponentName-descendantName` |
| `modifiers` | `string[]` | One class per modifier, on the node's base class. | `ComponentName--modifierName`, `ComponentName-descendantName--modifierName` |
| `states` | `string[]` | One class per state, carried beside the node's class. | `is-stateName` |

- **The component is the template's name.** A component named `MediaCard`
  is the class `MediaCard` without writing it anywhere. `naming.component`
  on a node sets another component for that node and everything inside it,
  through fragments, conditional branches, iteration bodies and slot
  fallbacks; the nearest one wins.
- **The root names itself.** In a component where some element has a
  `naming` object, an element with no element above it is the component,
  with no `naming` of its own. `naming: false` on such an element leaves
  it without a class, and `naming: {}` names any node as the component
  itself. A root that refers to another component (a capitalized tag) is
  never named by itself, since its class would be passed into that
  component; give it a `naming` of its own to name it. A component with
  no `naming` object gets no class from this rule, unless the extension is
  built with `root: 'always'` - or one of the root's variant arms has a
  `modifier`, a `state` or a `style`, whose rule needs a class: that root
  is the component, as `naming: {}` would make it. A root or arm written in
  `extensions.suit` keys, or in another convention's keys the build reads
  (one whose extension is in the build or whose key map is in `sources`),
  keeps exactly what its keys say, and an arm with only classes leaves the
  root unnamed. An arm with only a style names it only where no element
  or arm of the component is written in such keys, so a template written
  in keys alone renders as it always did.
- **A node without `part` is the component**, and a node with one is that
  descendant of it.

The contributed classes - the base class, then the modifiers, then the
states - are appended after the node's static `attributes.class` list, with
duplicates dropped (the first occurrence wins). The classes are semantic:
generated CSS targets a node through its first one. Each name is a
non-empty string; an empty one, or a key `naming` does not take, is a
validation error.

A conditional modifier or state goes in the node's `variants`: an arm's
modifier renders as `Button--large` and its state as `is-disabled`, each
while the arm's condition holds.

### States

A state's class does not repeat the node's class, so `is-open` reads alike
on every component. The rule of a variant's state is therefore the compound
of the node's class and the state class, written with the node's class
inside `:where()` so that it weighs one class, as a modifier's rule does:

```css
:where(.Button).is-disabled {
  opacity: 0.5;
}
```

The rule is a rule of its own in CSS, SCSS, Less and native CSS nesting
alike, and stands among the other arms' rules in the order the variants
are written, after the node's own rule. Of a modifier arm and a state arm
that both hold, the later one applies, as it does under BEM.

## Options

```text
suit({
  casing: { componentName: 'pascal', descendantName: 'camel', modifier: 'camel', state: 'camel' },
  namespace: 'djui',
  root: 'named-components',
  sources: [],
})
```

| Option | Default | |
|---|---|---|
| `casing` | pascal case for `componentName`, camel case for `descendantName`, `modifier` and `state` | The casing of each part; see [Casing](#casing). |
| `namespace` | none | A word in front of every component name, in camel case and joined with a hyphen: `djui-Button`. |
| `root` | `'named-components'` | When a component's root is named as the component by itself: in a component where some element has a `naming` object (or, in a component with none, where one of the root's variant arms has a `modifier`, a `state` or a `style`), or `'always'`. |
| `sources` | none | Key maps of other conventions whose names are read; see [Reading another convention's names](#reading-another-conventions-names). |

`suit()` throws for a value that `casing`, `namespace` or `root` does not
take: the namespace is a word of letters, digits, hyphens and underscores.
An option it does not have is not read. Its classes are always literal
strings, spelled by the SUIT CSS convention of
[`use-suit`](https://www.npmjs.com/package/use-suit).

### Casing

Names are written the SUIT CSS way, whichever way the template spells them:
`icon-label`, `iconLabel` and `IconLabel` are all the descendant
`iconLabel`, and `media-card` is the component `MediaCard`. A name is split
into words at hyphens, underscores, spaces and case boundaries (a run of
capitals is one word, so `HTMLParser` is "HTML parser"; a digit never
starts a word, so `h2` stays whole) and joined in the case of its part. A
name already in the case stays as it is, except that in camel and pascal
case one-letter words that follow each other join into capitals alone
(`a-b` is `AB`), which read back as one word (`Ab`).

| Case | `icon-label` becomes | Option |
|---|---|---|
| `'kebab'` | `icon-label` | `letters: 'upper'` gives `ICON-LABEL` |
| `'snake'` | `icon_label` | `letters: 'upper'` gives `ICON_LABEL` |
| `'camel'` | `iconLabel` | `acronyms: 'upper'` keeps a word given in capitals (`parseHTML`) |
| `'pascal'` | `IconLabel` | `acronyms: 'upper'` keeps a word given in capitals (`HTMLParser`) |
| `'verbatim'` | `icon-label`, as given | |

A casing is a case by name or an object `{ case, acronyms?, letters? }`.
`suit()` throws for a case outside the five, for `acronyms` on a case other
than `'camel'` and `'pascal'`, for `letters` on a case other than `'kebab'`
and `'snake'`, and for a part other than `componentName`, `descendantName`,
`modifier` and `state`.

## The `extensions.suit` keys

A name in SUIT CSS's own words goes under the node's `extensions.suit`
block, which takes `componentName`, `descendantName`, `modifiers` and
`states`. `suit()` writes these exactly as given, with no casing and no
namespace:

```text
extensions: { suit: { componentName: 'Btn', descendantName: 'icon', states: ['open'] } }
// → class="Btn-icon is-open"
```

Each key stands for its own part, and wins over the same part of `naming`.
A `componentName` holds for the node's descendants, as `naming.component`
does. A variant arm takes the same kind of block, with a `modifier` or a
`state`: `extensions: { suit: { state: 'off' } }` is the class `is-off`.

## Reading another convention's names

`suit()` reads a name written in another convention's keys where that
convention's extension is in the same build, or where its key map is given
in `sources`:

```text
import { bemNamingKeys } from '@js-template-engine/extension-bem';

suit({ sources: [bemNamingKeys] })
// extensions: { bem: { block: 'media-card', element: 'title' } }
// → class="MediaCard-title"
```

A template written only with `extensions.bem` then builds as SUIT CSS as
it is. Such a name is read where a node has neither a SUIT CSS key nor a
`naming` value for that part, is written in SUIT CSS casing, and takes no
namespace, since it may carry one already. With neither the extension nor
the key map, another convention's block is not read: a bare `suit()` gives
a template written with `extensions.bem` no class. `suitNamingKeys`,
exported here, is SUIT CSS's own key map, for a convention that reads
names written for it: `bem({ sources: [suitNamingKeys] })`. The CLI and
`scaffold-ui-kit` pass both to every naming convention they build, so no
kit needs to configure this.

## Modifier specificity

A self-compound key naming a modifier of the node itself collapses to the
single class, as a hand-written modifier rule is: `'&.Button--primary'` on
the `Button` node emits `.Button--primary` under `css` and `&--primary`
under `scss` and `less`. A descendant's class is never taken for a
modifier: `'&.Button-icon'` on the `Button` node stays the compound
`.Button.Button-icon`, and `'&.Button-label--large'` on the `Button-icon`
node, a modifier of another descendant, is dropped.

A [naming token](https://github.com/djurnamn/js-template-engine/blob/main/documentation/styling.md#naming-tokens)
names a class of the component without spelling it, so one style object
holds under SUIT CSS and BEM alike: `'&:--modifier(primary)'` is
`.Button--primary`, `':--part(iconLabel)'` the rule of
`.Button-iconLabel`, and `'&:--state(disabled)'`
`:where(.Button).is-disabled`, weighing one class as a state arm's rule
does. A name the component does not declare is a validation error.

## Writing a convention of your own

BEM and SUIT CSS are two ways to write a name. `createNamingExtension`,
from `@js-template-engine/core`, builds a styling extension from any other.
A convention is a key map and four functions, one per part. The key map
(`NamingKeys`) holds the extension's key - the name a build lists it
under, and the key of its block under `extensions` - and says which key of
that block spells which part. The extension it gives resolves each node's
component, names roots, writes variant arms' modifiers and states, and
contributes semantic classes as `suit()` does.

<!-- example: bem-naming-convention -->
```ts
import {
  createNamingExtension,
  type NamingConvention,
  type NamingKeys,
} from '@js-template-engine/core';

const dashedNamingKeys = {
  key: 'dashed',
  component: 'name',
  part: 'piece',
  modifiers: 'modifiers',
} as const satisfies NamingKeys;

const dashed: NamingConvention = {
  component: (name, source) =>
    source === 'own-key' ? name : name.toLowerCase(),
  part: (componentClass, part) => `${componentClass}-${part}`,
  modifier: (baseClass, modifier) => `${baseClass}-${modifier}`,
  state: (baseClass, state) => `${baseClass}-${state}`,
  stateIncludesBase: true,
};

const extension = createNamingExtension(dashedNamingKeys, dashed);

process(template, { extensions: [extension] });
// in a component named Button, naming: { modifiers: ['primary'], states: ['active'] }
// → class="button button-primary button-active"
```

| Function | Receives | Returns |
|---|---|---|
| `component` | The component name. | The component's class. |
| `part` | The component's class and the part name. | The part's class. |
| `modifier` | The node's base class (its component's class, or its part's) and the modifier name. | The modifier's class. |
| `state` | The node's base class and the state name. | The state's class. |

Each function also receives where the name was written, as its last
argument: `'own-key'` for a name under the convention's own block, to be
written exactly as given; `'naming'` for one under `naming` or taken from
the template's name, to be written in the convention's casing and behind
its namespace; `'other-key'` for one read from another convention's block,
to be cased and given no namespace. `splitWords`, `resolveCasing` and
`applyCasing`, also from core, split and case a name the way `bem()` and
`suit()` do.

Two optional members tell the engine more:

- `stateIncludesBase: true` says a state's class holds the node's base
  class, as a modifier's does, so a state's rule is that class alone.
  Without it a state's class is one other nodes share, and its rule is
  written `:where(<node>).<state>`.
- `separators: { part, modifier }` says a part's class is always the
  component's class, the part separator and the part, and a modifier's the
  base class, the modifier separator and the modifier. Hand-written
  modifier classes are then recognized by their prefix, which is what the
  collapse under [Modifier specificity](#modifier-specificity) relies on;
  a convention without separators leaves such selectors as written.

Naming tokens in a style key are written through the same four functions,
so they work under a convention of your own as under `bem()` and `suit()`.

The third argument takes `{ root: 'always' }` to name every component's
root, and `{ sources: [bemNamingKeys] }` to read names written in another
convention's keys. A convention of your own has the standing of the
first-party ones: export its key map, and `bem({ sources:
[dashedNamingKeys] })` reads the names written under `extensions.dashed`;
without that, or the extension in the same build, they are not read.

## Combining with a target

Pass `suit()` together with a target extension to get the same classes in
every target:

```text
process(template, { extensions: [react(), suit()] });
```

With more than one styling extension, classes are contributed in the order
the extensions appear in `extensions`. With two naming extensions in one
build, each contributes its classes and the first one's class is the node's
selector.

## License

MIT
