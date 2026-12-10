# @js-template-engine/stylesheet-loader

Reads a stylesheet into a template's styles. A component can keep its rules
in a CSS, SCSS or Less file of its own, matched to the template's nodes by
their classes, and still build in every styling the engine supports: the
loader attaches each rule to the node its selector names, as the style object
the engine reads, before the template is processed.

```sh
npm install @js-template-engine/stylesheet-loader
```

## Example

A card whose title is named as a part, with a `size` prop that turns on a
modifier, and no style of its own:

<!-- example: stylesheet-loader-attach -->
```ts
import { process } from '@js-template-engine/core';
import { bem } from '@js-template-engine/extension-bem';
import {
  attachStylesheet,
  compileStylesheetSource,
} from '@js-template-engine/stylesheet-loader';
import { defineTemplate } from '@js-template-engine/types';

const template = defineTemplate({
  type: 'component',
  name: 'Card',
  props: { size: { type: "'small' | 'large'" } },
  children: [
    {
      type: 'element',
      tag: 'article',
      variants: [{ prop: 'size', values: { small: {}, large: {} } }],
      children: [
        {
          type: 'element',
          tag: 'h2',
          naming: { part: 'title' },
          children: [{ type: 'slot' }],
        },
      ],
    },
  ],
});

export async function build(): Promise<void> {
  const extensions = [bem()];
  const stylesheet = await compileStylesheetSource('card.styles.css');
  const styled = attachStylesheet(template, stylesheet, { extensions });
  const result = process(styled, { extensions });
  console.log(result.files);
}
```

```css
/* card.styles.css */
.card {
  padding: 1rem;
}
.card:hover {
  outline: 1px solid;
}
@media (min-width: 40rem) {
  .card {
    padding: 2rem;
  }
}
.card--large {
  padding: 3rem;
}
.card__title {
  margin: 0;
}
.card--large .card__title {
  font-size: 2rem;
}
```

`attachStylesheet` returns a copy of the template in which the block node
has `attributes.style` `{ padding: '1rem', ':hover': { outline: '1px solid' },
'@media (min-width: 40rem)': { padding: '2rem' } }`, the `large` arm of the
variant has `style` `{ padding: '3rem' }`, and the title has `{ margin: '0',
'.card--large &': { 'font-size': '2rem' } }`. Property names stay as the
stylesheet writes them. Processing it writes the stylesheet's rules back,
and the same template builds as SCSS, with native CSS nesting, or as
utility classes where a styling extension converts styles.

## API

### `attachStylesheet(template, stylesheet, options?)`

Returns a new template carrying the stylesheet's rules; the template passed
in is not changed.

| Argument | Type | Meaning |
|---|---|---|
| `template` | `Template` | The template to style. |
| `stylesheet` | `string` | The stylesheet as CSS. Native CSS nesting is read. |
| `options.extensions` | `Extension[]` | The extensions the template is processed with. Its styling extensions say which class each node, modifier, state and variant arm gets. A template with literal classes needs none. |
| `options.componentName` | `string` | The component's name, for a template that is a bare node array. Needed when the stylesheet holds component-level rules, which the returned template keeps in a component node of that name. |
| `options.layered` | `boolean` | Whether the build wraps the component's rules in a cascade layer (`styling.layer`). A stylesheet ordering layers of its own is then refused. |
| `options.writtenFor` | `Extension[]` | The styling extensions whose classes the stylesheet names, when they are not the build's. The stylesheet is read in their classes and attached in the build's; see [A stylesheet written for another styling](#a-stylesheet-written-for-another-styling). Left out, the stylesheet names the build's own classes. |
| `options.otherComponents` | `Record<string, Template>` | With `writtenFor`, the other components whose classes the stylesheet may name, by name: a rule for what a slot receives, `.card :is(.button--small)`, is re-spelled through that component's classes. |

The template is validated first, as processing validates it. A stylesheet
that cannot be attached throws a `StylesheetError`, whose `errors` lists
every problem found, one message each.

### `compileStylesheetSource(source, options?)`

Compiles a stylesheet source to CSS and resolves to the text. `source` is a
file path, whose extension names its language, or `{ text, language }`.
CSS is returned as it is. Any other language goes through the compiler
passed for it in `options.compilers`, an object from language name to a
function that takes `{ text, language, filePath?, loadPaths }` and returns
the CSS or a promise of it. The Sass and Less extension packages export
theirs, `sassSourceCompilers()` of `@js-template-engine/extension-sass`
(`scss` and `sass`) and `lessSourceCompilers()` of
`@js-template-engine/extension-less` (`less`), so reading all four is
`compilers: { ...sassSourceCompilers(), ...lessSourceCompilers() }`.

`options.loadPaths` lists the directories imports resolve against, after
the file's own. A source in a language no compiler was passed for is a
`StylesheetError`. The `js-template-engine` CLI and a scaffold-ui-kit kit
pass both sets of compilers themselves, so `.css`, `.scss`, `.sass` and
`.less` files are read there with no configuration.

### `attachStylesheetSource(template, source, options?)`

Reads a stylesheet source into a template's styles and resolves to the
styled template: `attachStylesheet` for a CSS, SCSS, Sass or Less file or
`{ text, language }`. It takes the options of both functions above, and
`options.stylesheetLanguage`, the language the build writes the
component's stylesheet in. Errors give the line a rule was written on in
the source, and the file, where the source is one, not the line in the
compiled CSS.

Under `stylesheetLanguage: 'scss'` an SCSS source is read as SCSS; see
[An SCSS source in a build that writes SCSS](#an-scss-source-in-a-build-that-writes-scss).
Under any other language a source that is not CSS is compiled first, with
a source map asked of the compiler so errors can name the source's lines.
A source in Sass's indented syntax (`.sass`) is compiled first under
`'scss'` too, with a warning, passed to `options.onWarning` (by default
`console.warn`). The CLI's `--stylesheet` and a scaffold-ui-kit build call
it with their stylesheet language, and the build reports the warning as
its own.

```ts
const styled = await attachStylesheetSource(template, 'src/card.styles.scss', {
  extensions: [bem()],
  stylesheetLanguage: 'scss',
  loadPaths: ['src/styles'],
  compilers: { ...sassSourceCompilers() },
});
```

### `writeStylesheetTokens(text, options)`

Writes the naming tokens of a stylesheet that stands beside a component
rather than in a template, `:--part()`, `:--modifier()` and `:--state()`,
as the classes the build's naming convention gives the component, and
returns `{ holdsTokens, text, problems }`. Everything else of the text is
left as written, so a CSS, SCSS or Less file comes back in its own language;
a text without tokens comes back as it is.

| Option | Type | Meaning |
|---|---|---|
| `component` | `string` | The component the tokens are written for: a bare `:--modifier(x)` is its modifier, `:--part(x)` its part. |
| `templates` | `{ template, componentName }[]` | The templates that may declare the component's names. Those whose root names the component (`naming: { component: 'Select' }`) declare its parts, modifiers and states. |
| `extensions` | `Extension[]` | The build's extensions; its naming extension writes the classes. |

A token is checked as in a template's stylesheet source, and each one that
names nothing is a message in `problems` naming its rule and line. A token
in a Sass mixin or function, or in an at-rule's prelude other than
`@scope`, is a problem too, since nothing says which class it is there. A
token in a comment or a string is no token, and is left as written.

Where several templates name the component, a selector is written by the
first one that declares every name in it. A selector at the top of the
stylesheet is written one compound at a time, so `:--part(trigger),
:--part(row)` and `:--state(open) :--part(row)` can use the names of two
templates, as a nested rule can. A name no template declares is reported
with the names of every template that names the component.

```ts
const { text, problems } = writeStylesheetTokens(
  ':--state(open) > :--part(trigger) { outline: 1px solid; }',
  {
    component: 'Select',
    templates: [{ template: selectVisual, componentName: 'SelectVisual' }],
    extensions: [bem()],
  },
);
// text: '.select--open > .select__trigger { outline: 1px solid; }'
```

## How a rule finds its place

A selector list is read one selector at a time. In each selector the
**subject**, the rightmost compound, picks the node, by a class the build
gives that node.

| In the stylesheet | Where it goes |
|---|---|
| `.card { ... }` | The node whose selector class is `card`: its `attributes.style`. |
| `.card:hover`, `.card::before` | A nested key on that node: `':hover'`, `'::before'`. |
| `& { ... }`, `&:hover`, `& > .card__title`, a rule at the top of the stylesheet whose selector holds `&` | The component's root, the one element at the top of the template: read as the root's class, so `&:hover` is `.card:hover`, in a CSS, SCSS or Less source alike. A component with several elements at its top, or a root with no class in the build, is an error naming the rule. |
| `.card[aria-invalid="true"]` | A nested key: `'&[aria-invalid="true"]'`. |
| `.card.is-open`, a class nothing in the template adds | A nested key: `'&.is-open'`. |
| `.card--large`, the class of a variant arm or of a `conditionalAttributes` entry | That arm's or entry's `style`. `.card--large:hover` is the key `':hover'` in it. |
| `.card--disabled` under `bem()`, `:where(.Card).is-disabled` under `suit()`: the rule of a state a variant arm turns on, as the build writes it | That arm's `style`. |
| `.Card.is-disabled`, a state's class in a compound of two classes | The node, under `'&.is-disabled'`, with the specificity it was written with. |
| `.card:where(:not(.card--large))` | The `otherwise` arm of the variant whose arm adds `card--large`. |
| `.card--raised`, a modifier the node always carries | The node, under `'&.card--raised'`, which a naming extension writes back as the single class. |
| `.button--primary`, another class the node always carries, with no naming extension to write it | The node, under `':where(&).button--primary'`: the same element, the same specificity. |
| `.card--large .card__title`, `.group:hover > .card__title` | A parent key on the subject's node: `'.card--large &'`, `'.group:hover > &'`. |
| `a.card` | `':is(a)'` on the node: the same elements and specificity, in a form every stylesheet language nests. |
| `@media`, `@supports`, `@container`, `@layer`, `@starting-style` around a rule | Nested at-rule keys, outermost first, around the rule's own key. |
| `.card__title, .card__body { ... }` | Each selector on its own node. |
| A class two nodes carry | Each node. The engine writes a rule several nodes share once. |
| A subject without a class, after a compound naming a node's class: `.card > *`, `.card__list > :first-child`, `.card :is(.icon)` | That node, as a nested key, in its order among the node's keys: `'& > *'`, `'& > :first-child'`, `'& :is(.icon)'`. |
| Any other subject without a class: `a`, `:root`, `[data-state] > *` | The component-level `style`, as CSS, in stylesheet order. |
| `@font-face`, `@keyframes`, `@property`, `@import`, any other at-rule | The component-level `style`, as written. |

When several nodes carry a class of the subject, the nodes carrying the most
of the subject's classes take the rule. On one node, the place whose own
selector covers most of the subject wins: `:where(.Card).is-disabled` goes
to the state arm, not to the node under a nested key.

Rules that belong to the component as a whole follow the component's own
`style`, when it has one.

### Naming tokens

A stylesheet can name the component's classes by what they are rather than
how they are spelled, with the naming tokens a template's style keys take:
`:--part(name)`, `:--modifier(name)` and `:--state(name)`. A rule is placed
by the classes its tokens stand for in the build, and its key keeps the
tokens, so one stylesheet holds under every naming convention. The root has
no token of its own: write it as `&`, or by its class. A modifier or state
token with no class before it takes the root's, so a bare
`:--modifier(large)` is the root's modifier.

```css
/* card.styles.css */
& {
  padding: 1rem;
}
:--modifier(large) {
  padding: 3rem;
}
:--part(title) {
  margin: 0;
}
:--modifier(large) > :--part(title) {
  font-size: 2rem;
}
```

For the card above this is `.card`, `.card--large`, `.card__title` and
`.card--large > .card__title` under `bem()`, and `.Card`, `.Card--large`,
`.Card-title` and `.Card--large > .Card-title` under `suit()`. A token
naming a part, modifier or state the component does not declare is an
error naming the rule, as is any token in a build with no naming
extension, or with two.

### Declarations

Declarations keep the order they are written in. A property set twice for
one selector keeps both values: the later one goes into a nested `'&'` block,
which the engine writes as a second rule of the same selector, so a fallback
pair survives.

```css
.card {
  background: #eee;
  background: color-mix(in oklab, white 90%, black);
}
```

becomes `{ background: '#eee', '&': { background: 'color-mix(in oklab, white
90%, black)' } }`. Declarations of a selector that come after the same
selector inside an at-rule go into a `'&'` block too, so they still follow
it, and so do a node's own declarations after a rule of the same
specificity nested on it: `.card__list > * { margin: 1rem }` then
`.card__list { margin: 0 }` becomes `{ '& > *': { margin: '1rem' }, '&':
{ margin: '0' } }`.

### Order

The engine writes the component-level `style` first, then the rules in
document order: a node's own rule, its nested keys in order, then the rules
of its `conditionalAttributes` entries and its variant arms, in the
template's order; then the next node. A stylesheet may order its rules
differently, and for most pairs of rules that changes nothing.

After attaching, the loader writes the styles out as the build does and
compares the result with the whole stylesheet. Two declarations that come
out in the opposite order to the stylesheet's are an error when all of
this holds:

- they are in the same cascade layer, or both in none;
- their selectors have the same specificity, and they have the same
  importance;
- their properties affect one another: the same property, a shorthand and
  a longhand (`border-color` and `border-top-color`), or a logical and a
  physical property (`inset` and `top`);
- their rules could match one element.

Two rules could match one element unless that is ruled out. It is ruled out
when no node of the template carries a class of both subjects, and when the
only such nodes have the two rules on two arms of one variant, which never
apply together. A rule kept in the component-level `style` could match any
element, and so could a rule reaching what a node holds, so each is
checked against every node's rules: `.card > * + *` written after
`.card__title` is refused, since the build writes the card's rules, its
nested keys included, ahead of its title's.

The error names both rules with their lines. Reordering the rules in the
stylesheet, or giving one a selector of another specificity, resolves it.

### Layers and statements

- `@import` and `@namespace` statements lead the component-level `style`,
  in that order, each with its semicolon. `@charset` is left out: it means
  something only as the first bytes of a stylesheet file.
- A stylesheet that names more than one cascade layer, or states a layer
  order (`@layer reset, base;`), gets one order statement ahead of its
  rules, naming its layers in the order the stylesheet first names them,
  so the build's own rule order cannot reorder them. A layer block inside
  another is named with its parents (`base.reset`), and a dotted name is
  one layer: `@layer kit.components { }` is the layer `kit.components`. A
  layer block holding only another layer block names that one layer,
  `@layer kit { @layer components { } }` being `kit.components` too.
- A build that wraps the component's rules in a layer of its own
  (`styling.layer`) cannot hold such an order statement; pass
  `layered: true` and the stylesheet is refused, with the advice to write
  it without layers, since the build puts its rules in its own. One layer,
  without an order statement, nests inside the build's.

## An SCSS source in a build that writes SCSS

A build that writes SCSS delivers SCSS for a consumer to compile against
their own configuration: their breakpoints, tokens and mixins. Compiling
the source first would fix those at build time, so under
`stylesheetLanguage: 'scss'` `attachStylesheetSource` reads an SCSS source
as it is written:

- A nested rule is resolved as Sass resolves it (`&__title`, `> li`) and
  attached as above.
- An `@include` in a rule becomes an `@include` key among the rule's
  declarations, in its place: `'@include typography(title)': true`, or,
  with a content block, the block as a style object
  (`'@include breakpoint(md)': { padding: '2rem' }`). A property or a
  nested rule written twice in the block goes into a nested `'&'` block
  after the first, so a fallback pair keeps both values in order.
- The `@use` and `@forward` lines, and variables set at the top level,
  become the component's Sass preamble, `extensions.sass.preamble`, ahead
  of any the template has. The SCSS the build writes starts with them, so
  what the source loads stays what the stylesheet loads.
- Sass values (`$gap`, `math.div($a, 2)`, `color.get('primary')`) are kept
  as the strings they are written as.
- An `@include` at the top level, as other at-rules there, joins the
  component-level `style` as written.

A construct a template cannot hold is an error naming its line: a mixin or
function definition, control flow (`@if`, `@each`, `@for`, `@while`),
`@extend`, a placeholder selector (`%name`), a variable set inside a rule
or an at-rule, `@at-root`, `@content`, `@return`, `@debug`, `@warn` and
`@error`; keep them in a module the source loads with `@use`. So are
interpolation in a selector (`&__#{$name}`, `#{&}__title`) and nested
properties (`font: { family: serif }`), which are written out in full
instead, and a top-level variable set again after rules: the preamble sets
every variable ahead of the rules, so each rule would read the last value.

The check compiles the source, and the SCSS the build writes from the
template, with the load paths alone, and compares the two as it compares
CSS above. The SCSS the build writes is compiled where it is delivered,
not beside the source file, so a `@use`, `@forward` or `@import` that
resolves only beside the source is an error naming its line: make what it
loads reachable through the load paths. A source written for another
styling (`writtenFor`) is compiled first.

## A stylesheet written for another styling

A stylesheet names the classes of one styling. Built with another, its
classes are other names: `.card--large .card__title` under `bem()` is
`.Card--large .Card-title` under `suit()`. Pass the extensions the
stylesheet is written for as `writtenFor`, and the loader reads it in
their classes:

```ts
const styled = attachStylesheet(template, bemStylesheet, {
  extensions: [suit()],
  writtenFor: [bem()],
});
```

The loader asks the engine for the classes each element, variant arm and
`conditionalAttributes` entry gets under both sets of extensions, and pairs
them place by place. A class both give stays as it is. The classes of a
node's name pair by what they name: its base class with its base class,
and each modifier and state with the one of the same name, so a convention
that lists its own modifiers for the node (`extensions: { suit: {
modifiers: [...] } }`) is still paired right; a class with no counterpart
of its name is an error, never paired by its place. A state's rule takes
the place's rule as each convention writes it: `.card--disabled` under
`bem()` is `:where(.Card).is-disabled` under `suit()`, and the other way
round. Every selector is re-spelled, inside at-rules and inside `:is()`,
`:not()`, `:where()` and `:has()`, and the result is attached as a
stylesheet written for the build. So the rules a convention spells in its
own classes come out right too: a modifier the node always carries
(`.card--raised`), a rule reaching a node from another (`.card--large
.card__title`), a rule reaching a node's children (`.card > * + *`), and a
node class written after a literal one. A rule keeps its specificity.

A class the stylesheet's styling gives no node of the component stays as
written: `.card :is(.icon)` names what a slot receives, and `.Card.is-open`
a state another script may set. With `otherComponents`, a class that names
another component is re-spelled through that component's classes: its
base, part and modifier classes, and a state's where the convention
writes it with the base (`button--disabled`), so `.card :is(.button--small)`
is `.Card :is(.Button--small)` under `suit()`. A class every component may
carry, such as SUIT CSS's `is-open`, names none of them, and stays as
written.

When both sets of extensions give the component the same classes, the
stylesheet is attached as it is.

### A build that names no node

A styling of utility classes alone, such as `tailwind()` with
`convertStyles` or `output: 'styles'`, gives a node no class of its own.
There each rule of a node's own class goes to the node it names in the
stylesheet's styling: `.card:hover` becomes the `':hover'` key of the
card's root, written under the node's first literal class where it has
one (`.surface:hover` for a root with `class: ['surface']`), and so does a
rule reaching its children (`.card > *`). A rule that needs any other
class of the stylesheet's styling, a variant arm's (`.card--large`) or one
on another node (`.card:hover .card__body`), is an error, since the build
has no class to write it with.

## Errors

Every problem found is reported in one `StylesheetError`.

- **A class no node carries.** A rule whose subject names classes that no
  node, arm or entry of the component gets in this build. The message names
  the selector and lists the component's classes. A rule for content the
  component does not render itself, such as what a slot receives, is
  written with that class inside `:is()`: `.card :is(.icon)`. Its subject
  then holds no class, and it sits on the node it reaches from, as
  `'& :is(.icon)'`.
- **Two sources for one node.** A node that the stylesheet styles and that
  has stylesheet styles in the template too: a static declaration or a
  nested block in its `style`, or a `style` on one of its arms or entries.
  A node whose `style` holds only runtime values (`$expression`) has no
  stylesheet styles and takes the rules beside them; a node the stylesheet
  leaves alone keeps its own styles.
- **A class the build cannot write.** The engine writes a node's class
  into a selector as it stands, so a rule for a node class that needs
  escaping in CSS (`md:flex`, `w-1/2`, `1abc`) is refused. Such a class may
  still appear beside a plain one: `.box.md\:flex` becomes the key
  `'&.md\:flex'` on the `box` node.
- **A rule the build does not write back.** Every declaration must come
  back under its selector and at-rules, and nothing else. A selector the
  build spells with another specificity, such as `.card.card--raised`
  where a naming extension writes the modifier as `.card--raised`, is an
  error naming the rule.
- **Two rules in an order that changes the cascade**, as described above.
  The first ten pairs are named and the rest counted.
- **Layers the build would reorder or cannot hold**, and a layer without a
  name.
- **A stylesheet that does not parse**, and an at-rule inside a rule other
  than the five nested at-rules above (and `@include`, in an SCSS source
  read as SCSS).
- **A construct a template cannot hold**, in an SCSS source read as SCSS.
- **A class the build cannot write**, with `writtenFor`: a class of the
  stylesheet's styling that the build gives no class for, or that the
  build names apart at the places it stands, such as a SUIT CSS
  stylesheet's `.is-disabled` on two nodes read for BEM. The message names
  the rule with its line, the class, and both stylings.

A rule is named with its line in the source. For a compiled source, the
line is read back through the compiler's source map, with its file: the
source, or the module a mixin that wrote the rule is in.

## Limits

- A rule's subject is matched by class alone. Elements, ids and attributes
  never pick a node.
- A selector whose subject sits inside `:is()` or `:not()`
  (`:is(.card__title, .card__body)`) has no class in its subject, so it stays
  component-level CSS, which a styling extension cannot convert to utility
  classes, and which the build writes ahead of every node's rules.
- The check is conservative: it refuses a reordering that could change the
  cascade, also where the elements a page really renders would never meet
  both rules.
- The check compares with the stylesheet the engine writes in the `css`
  language, except for an SCSS source read as SCSS, where it compiles both
  sides. The `less` language merges a nested `'&'` block into its parent
  rule, so the two rules of a fallback pair become one there.
- Comments are not kept.
- What a preprocessor resolves is gone after compiling: a mixin or a
  variable arrives as the CSS it produced. Only an SCSS source read as SCSS,
  in a build that writes SCSS, keeps them.

## License

MIT
