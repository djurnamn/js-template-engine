# @js-template-engine/core

The template engine core. Processes components defined as plain, typed data
into annotated HTML and CSS - no extensions required - and delegates to
target extensions for the other targets.

<!-- example: core-process -->
```ts
import { process } from '@js-template-engine/core';
import { defineTemplate } from '@js-template-engine/types';

const template = defineTemplate({
  type: 'component',
  name: 'Button',
  script: "function handleClick() {\n  console.log('clicked');\n}",
  children: [
    {
      type: 'element',
      tag: 'button',
      attributes: { class: ['button'], type: 'button' },
      events: [{ name: 'click', handler: 'handleClick' }],
      children: [{ type: 'text', content: 'Save' }],
    },
  ],
});

const result = process(template);
// result.files → [{ path: 'Button.html', content: '...' }]
```

## HTML output

HTML output is a reference template: zero-dependency markup to copy into any
framework, server template or static page and adapt from there. It contains
no script. Expressions become `{{ expression }}` placeholders, and everything
plain HTML cannot express is written as a comment where it sits:
conditionals render every branch between `<!-- if -->` comments, iterations
render their children once between `<!-- for -->` comments, slots render
their fallback between `<!-- slot -->` comments, and component references,
events, conditional attributes, spreads and dynamic tags each get a comment
naming them. A boolean attribute bound to an expression, such as `checked`,
is written as a condition, `<!-- if isChecked: checked -->`, since a browser
reads the attribute as on whatever its value, and a DOM property with no
attribute, such as an input's `indeterminate`, as
`<!-- property indeterminate: isMixed -->`:

```html
<!-- on click: handleClick -->
<button class="button" type="button">Save</button>
```

One kind of expression is evaluated here rather than written as a
placeholder: one that reads the component's declared `ids` and nothing
else, such as `` `${listId}-label` ``, whose value the markup knows at
rest (`list-label`). It runs as JavaScript, as every expression does in
`renderInstance`, so a template is code the build runs, not data it only
reads - in every target, a JSON template included. Process templates you
trust, as you would run their script.

## Rendering one instance

`renderInstance` renders the markup one set of props produces, at build time:
for a documentation page that shows a component's HTML beside its framework
source. Expressions are evaluated, only the branch a conditional takes
renders, loops expand, and the components a template references render
inline.

<!-- example: core-render-instance -->
```ts
import { renderInstance } from '@js-template-engine/core';
import { tailwind } from '@js-template-engine/extension-tailwind';

const { markup, warnings, unresolved } = renderInstance(card, {
  props: { title: 'Hello', tone: 'loud' },
  children: '<p>Body</p>',
  slots: { footer: '<a href="/more">More</a>' },
  resolveComponent: (tag) => (tag === 'Badge' ? badge : undefined),
  extensions: [tailwind()],
});
// markup → <article class="card rounded-lg p-4 card--loud"><h2>Hello</h2>...
```

Options, all optional:

| Option | Effect |
|---|---|
| `props` | The instance's prop values; a declared prop left out takes its default. A value that is not a declared prop is an attribute the consumer passes, landing on a passthrough root or in `rest`. |
| `children`, `slots` | Content for the default slot and for named slots: an HTML string, inserted as given, or template nodes. Nodes given as `{ content, slotScope }` read the values a scoped slot exposes. |
| `resolveComponent` | `(tag) => template`, so a component reference renders inline. For a component written by hand per target, return `{ rendersAs: 'content' }` (it renders only the content passed into it) or `{ rendersAs: template, props?, slots? }` (it renders that template); either sits inside one comment saying its behavior is not included. |
| `extensions` | The styling extensions the kit builds with, such as `bem()` or `tailwind()`. Leave them out and the classes they contribute are missing from the markup. |
| `scope` | Values every expression can read by name, such as the helpers a template imports from the kit's own modules. |
| `placement` | The stylesheet placement the kit's stylesheets were built with, which decides where a `data-jte-node` marker is written. Defaults to `'in-file'`. |
| `componentName` | The name used when the template has no `component` node. |

The result is `{ markup, warnings, unresolved }`. `markup` has no script and
assumes the kit's stylesheet: static styles stay there, and only styles
computed from expressions are written inline. An expression that can't be
evaluated without running the component, such as one naming a value its
script defines, is left out with a warning whose `kind` is `'unevaluated'`.
The declarations on the template's own `imports` lines run once before its
expressions, so a derived value or an attribute can call a helper or read a
constant declared there. Their TypeScript types are erased with the
`typescript` package where it is installed; without it, only a declaration
written as plain JavaScript runs. A declaration that can't run at build
time, such as a context made with an imported `createContext`, binds
nothing, and an expression reading it is left out with a warning naming the
reason. A composed component whose prop was given by an expression that
can't be evaluated reads that prop as unset too, so an attribute built from
it, such as `` `${inputId}-description` ``, is left out with a warning
rather than written as `undefined-description`.
A value a scoped slot exposes is evaluated only when the content reads it,
so one the content ignores never warns. A component reference that
`resolveComponent` doesn't resolve is left out and listed in `unresolved`,
with a warning whose `kind` is `'unresolved'`; while that list is not empty,
the markup is not the whole instance. A styling extension's warnings carry
no `kind`.

## Stylesheet placement

`options.styling.placement` decides where styles go:

| Placement | Styles |
|---|---|
| `inline` | `style="..."` attributes |
| `in-file` (default) | a `<style>` block |
| `separate-file` | `Button.css` + link |

`styling.outputStrategy` is a deprecated alias of `styling.placement`: it
takes the same values, adds a warning, and is removed in 3.0.0. Passing both
with different values is an error.

The stylesheet is written in CSS by default.
`options.styling.nesting: 'native'`, an option of the built-in CSS language,
writes it as native CSS nesting (`&:hover`, nested `@media`) instead of flat
rules; it needs no compile step.

Every other stylesheet language is an extension, passed in `extensions`
like every other, and passing it selects its language:

| Language | Extension | Package |
|---|---|---|
| SCSS | `sass()` | [`@js-template-engine/extension-sass`](../extension-sass) |
| Less | `less()` | [`@js-template-engine/extension-less`](../extension-less) |
| vanilla-extract | `vanillaExtract()` | [`@js-template-engine/extension-vanilla-extract`](../extension-vanilla-extract) |

<!-- example: core-language-extension -->
```ts
process(template, {
  extensions: [react(), sass({ loadPaths: ['styles'] })],
  styling: { placement: 'separate-file' },
});
// files: Button.tsx, Button.scss
```

SCSS and Less are nested blocks in a `.scss` or `.less` file for your own
build, so the react and html targets take them only under `separate-file`.
`styling.language` names the language: `'css'`, or the language of the
extension passed, where it can be left unset; any other value is a
processing error, as is more than one such extension in a call.

`styling.language: 'scss'` is also accepted with no extension passed, with
`styling.loadPaths` and `styling.sassImporters`. The engine hands them to
`@js-template-engine/extension-sass`, which this package depends on for
that, and the output is what passing `sass({ loadPaths, importers })`
gives.

An at-rule key of a style object is carried whatever its name: a block when
its value is an object, a statement when it is `true`. An extension can
claim an at-rule's name. The Sass extension claims `@include`: under SCSS
the key is written where it stands, and under every other language the
extension resolves it to CSS before the stylesheet is written.

A class scope is an extension too. `cssModules()` from
[`@js-template-engine/extension-css-modules`](../extension-css-modules)
writes CSS Modules with a target extension: the stylesheet is
`<Name>.module.css` (or `.module.scss`, `.module.less`), and the component
reads each class the stylesheet defines from it (`styles['button']` on
react and svelte, `$style['button']` on vue), while every other class stays
a plain string. React and Svelte take it under `separate-file`, Vue under
`in-file` too; the html target, which has no build step to resolve a
module, the `inline` placement and `stylesheetLink: 'none'` are processing
errors beside it.

The `scripting` option is deprecated and has no effect: no output contains a
script for it to place. Passing it adds a warning, and it is removed in 3.0.0.

Under `separate-file`, `styling.stylesheetLink: 'none'` emits the stylesheet
and links it from nowhere - no import, no `<style src>` block, no `<link>` -
leaving how the styles are loaded to whoever consumes the output:

<!-- example: core-stylesheet-link -->
```ts
process(template, {
  styling: { placement: 'separate-file', stylesheetLink: 'none' },
});
```

`styling.precedingStylesheets` lists stylesheets the component links ahead
of its own, in order, such as a kit's base stylesheet and the sheet of a
component whose classes it carries. Each is linked in the form the target
links its own stylesheet - an import on react and svelte, a `<style src>`
block on vue, a `<link>` in the run opening the html page - with the
component's own link last. The list applies under every placement, so an
`in-file` component links the sheets ahead of its style block, and passing a
non-empty list beside `stylesheetLink: 'none'` is a processing error:

<!-- example: core-preceding-stylesheets -->
```ts
process(template, {
  styling: {
    placement: 'separate-file',
    precedingStylesheets: ['../styles/base.css', './Table.css'],
  },
});
```

A template names the components whose stylesheets its classes come from in
`stylesheetDependencies`, such as a table cell that carries its table's
classes and has no rules of its own. Rendering ignores the list, and
validation rejects an entry that is empty, the component's own name, or
listed twice; a kit build reads it to fill `precedingStylesheets`.

## Cascade layers

`styling.layer` wraps collected stylesheet rules in a cascade layer, so a
component holds the same cascade position however its styles are taken - from
an aggregate stylesheet or from the per-component one beside it:

<!-- example: core-layer -->
```ts
process(template, {
  styling: {
    layer: { name: 'kit.components', order: ['kit.reset', 'kit.components'] },
  },
});
```

`order` declares the full layer order ahead of the wrapper, in every emitted
stylesheet: cascade-layer order is fixed by first declaration, and a
per-component stylesheet may be the first thing a consumer loads. The layer
applies under every stylesheet placement wherever rules reach a stylesheet; inline
`style="..."` declarations carry none. Under the `scss` language the
component-level preamble's `@use` and `@forward` loads stay above the layer
block, where sass requires them, and the order is stated through a
generated module instead of in the styles: `_layer-order.scss`, emitted
beside the stylesheet, or beside the Vue or Svelte component file whose
style block loads it, and holding only the
`@layer` order statement, which the stylesheet loads ahead of its other
loads (`@use './layer-order' as *;`, taking no namespace, so a module of
your own named `layer-order` loads beside it). Sass allows nothing before a
stylesheet's loads and emits each loaded module's CSS ahead of the
stylesheet's own, so an order written in the stylesheet would compile after
what its modules emit, and a module emitting rules inside one of the layers
would declare that layer first; loaded first, the order module puts the
statement first in the compiled CSS. Keep the module beside the file that
loads it wherever that is compiled. A `layer` that is not an object with a `name`, such as a bare string,
is a processing error.

## Validation

`process()` validates the template first and throws a `TemplateError`
carrying a node path (such as `children[2].conditions[0]`) when it breaks a
structural rule. A template that breaks several gets one `TemplateError`
listing every violation, one per line, with each message and path also on
its `errors`. `validateTemplate` is exported for standalone use, and takes
the build's extensions the way `process()` does:
`validateTemplate(template, { extensions: [react()] })`. A node
missing a field its type requires, or carrying a key its type does not take
(`style` beside `tag` rather than inside `attributes`), is one of those
errors, with the field's path and, for a misplaced key, where it goes.

An extension's override block (`extensions.vue` on an element or the
component) is checked against the keys that extension reads: a key it does
not read, such as a misspelled one, is a warning naming its path. Blocks for
extensions not in the build are left alone.

A name the generated component declares itself - a helper, an import, a
local - cannot name a prop, slot, loop variable, id or derived value, since
the output would declare it twice. The engine's own names (`bem`, the
dynamic-tag locals `RootTag` and `Tag`, the surface helpers) are reserved in
every build. A name a target's output generates is reserved in builds that
include that target: each extension declares its names (`reservedNames`),
so a template built only for React may use a name only the Vue output
declares. Validated without extensions, a template is checked against the
template format and the engine's own names. To keep a template buildable
for targets a build does not render, name them in `reserveNamesOf` (on
`process()` and `validateTemplate` alike): their names are reserved too,
and a prop's alias (`use-attrs` read as `useAttrs`) steers clear of them, so
it is the same in every target's build. Each extension's README lists the
names it reserves.

## Extensions

Extensions are passed directly - no registry, no string-key lookup:

<!-- example: core-extensions -->
```ts
process(template, { extensions: [react(), bem()] });
```

Target extensions implement the `TargetExtension` interface exported from
this package (`kind: 'target'`) and take over rendering entirely; the core
stays free of framework knowledge. A target extension that declares a
stylesheet placement it cannot produce lists it in `unsupportedPlacements`.

A stylesheet language extension implements `StylesheetLanguageExtension`
(`kind: 'stylesheet-language'`), and a class scope extension
`ClassScopeExtension` (`kind: 'class-scope'`). Their contracts are types of
`@js-template-engine/types`:

- A `StylesheetWriter` names the language and its file extension, and
  writes a component's stylesheet from the rule list the engine holds: each
  node's selector with its style object, the component-level style and the
  cascade layer. `write(stylesheet, tools)` receives the engine's own
  serializers as `tools`: one rule as flat CSS, one rule as nested blocks
  for a dialect the writer describes, and the assembly of a stylesheet of
  text. A writer whose language is not CSS text reads the same rules as a
  tree with `flattenStylesheet`, exported from the emitter entry beside
  `parseStylesheet`, `splitSelectorList`, `stylesheetClassNames`,
  `stylesheetNames`, `unescapeCssIdentifier`, `propertiesInteract`,
  `classesCarriedTogether`, `conditionsAreExclusive` and `readCondition`.
- A `ClassScope` names its stylesheet file, says how a class is looked up,
  and lists the links it can be read through: an import the script binds a
  name to, or a style block that takes a scope attribute.
- Any extension can claim at-rule keys of a style object with `atRules`:
  the names it owns and a `resolve` that turns the styles holding them into
  CSS for a writer that does not pass the names through.

A target declares the links to a stylesheet it writes beside the plain one,
and the placements it writes each under, in `stylesheetLinks`
(`{ binding: ['separate-file'] }`, and each scoped style block by name
with its attribute and binding). A class scope is read through the first of
its links the target declares; a scope none of whose links it declares, and
a placement outside the link's list, are a processing error naming the
target.
`@js-template-engine/core/emitter` gives a target the scope as a
description it reads without naming a scope: `resolveClassScope` returns the
stylesheet's file name and specifier, the kind of link, the import's form
and binding (`importStatement` writes it), the attribute and binding of a
scoped style block, the classes the component's own stylesheet defines, and
a `reference` that turns a class into its lookup expression, which
`classListExpression` and `classRuns` join with the plain classes. The
build's resolved `options.styling` carries the `writer` and the `classScope`
these functions take. A target whose framework scopes the stylesheet it
writes for a component, and reads `:global(...)` in it, declares
`scopesStylesheet(component, placement)`; everywhere else, under the global
class scope, a `:global(...)` or `:local(...)` wrapper in a style key is
written as its content. One
whose in-document style blocks are compiled in the language their `lang`
attribute names, as Vue's and Svelte's are, declares
`compilesInDocumentStyles`, and takes a language that needs a compile step
under every placement.
`FrameworkExtension`, `isFrameworkExtension`, `kind: 'framework'` and
`unsupportedStrategies.styling` are deprecated aliases, accepted until 3.0.0. Beside the keys it reads (`overrideKeys`), an extension
may declare the names its output generates (`reservedNames`), the override
blocks of the shared shape it nests inside its component override
(`overrideBlocks`), and a check of its own (`validateOverrides`) whose
violations validation reports with its own.

### Naming conventions

A node's `naming` says what it is: its `component`, its `part`, and the
`modifiers` and `states` it carries. A naming extension writes that as
classes, and `createNamingExtension` builds one from a convention: a key
map (`NamingKeys`) saying which key the convention's own block sits under
in `extensions` and which key of that block spells which part, and four
functions, one per part.

```text
createNamingExtension(
  { key: 'dashed', component: 'name', part: 'piece', modifiers: 'modifiers' },
  {
    component: (name) => name.toLowerCase(),
    part: (componentClass, part) => `${componentClass}-${part}`,
    modifier: (baseClass, modifier) => `${baseClass}-${modifier}`,
    state: (baseClass, state) => `${baseClass}-${state}`,
    stateIncludesBase: true,
  },
  { root: 'named-components', sources: [] }
)
```

The engine resolves which component a node belongs to (the template's name,
or the nearest `naming.component` above it), names a component's root
element (in a component where some element has a `naming` object, or,
in a component with none, a root one of whose variant arms has a
`modifier`, a `state` or a `style`, unless the root or its arms are
written in a convention's keys, or, for a style alone, anything in the
component is), and takes each part from the convention's own key, then `naming`,
then another convention's key, telling the convention which as each
function's last argument (`'own-key'`, `'naming'`, `'other-key'`). The
engine itself knows no convention. Another convention's block is read
where that convention's extension is in the same build, or where its key
map is given in `sources`; otherwise it is inert, as any block of an
extension outside the build is. In a component with no `naming` object, a
node written in the convention's own keys reads exactly as those keys say:
no root is named for it, and the template's name is no default. `splitWords`, `resolveCasing`, `resolveCasings`
and `applyCasing` split a name into words and write it in kebab, snake,
camel or pascal case, as the first-party conventions do.
[`@js-template-engine/extension-suit`](../extension-suit#writing-a-convention-of-your-own)
walks through a convention of your own.

A style key names a class of its component by what it is with a naming
token, `:--part(name)`, `:--modifier(name)` or `:--state(name)`. The engine
writes each token through the build's naming extension, after resolving
Sass includes, and validation refuses a name the component does not
declare, a token in a build with two naming extensions or with none (where
Tailwind's style conversion does not take it), and a token where it cannot
stand. The
[styling guide](https://github.com/djurnamn/js-template-engine/blob/main/documentation/styling.md#naming-tokens)
has the rules. For a tool that writes tokens outside `process()`,
`namingTokensOf(component, extensions)` gives a component's tokens under
the build's convention, with a resolver per element and a check per
selector, and `resolveStylesheetTokens(css, resolve)` writes the tokens in
a stylesheet's selectors with that resolver.

### The emitter toolkit

`@js-template-engine/core/emitter` holds the helpers the first-party
target extensions build their output with: prop aliases, two-way value
plumbing (the component's own copy, its setter lines and seed), expression
scanning, passthrough routing and its helper declarations, sibling line
layout, class-list and handler code. It is the toolkit for writing a
target extension; templates, kit tools and `process()` callers need only
the main entry point. Both entry points ship CommonJS with type
declarations and resolve from ESM and CommonJS alike.

The toolkit follows what the first-party extensions need, so it may change
in any minor release; the main entry point is the one covered by semantic
versioning. An extension built on the toolkit pins core's exact version.
