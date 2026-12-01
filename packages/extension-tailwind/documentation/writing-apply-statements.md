# Writing `@apply` statements

Part of the [@js-template-engine/extension-tailwind](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md) documentation.


`tailwind({ output: 'apply' })` writes each node's utilities as one
`@apply` statement, the first line of the rule of the node's own class:

<!-- example: tailwind-output-apply -->
```ts
const result = process(template, {
  extensions: [react(), bem(), tailwind({ output: 'apply' })],
  styling: { placement: 'separate-file' },
});
```

```css
.button {
  @apply inline-flex px-4 py-2 bg-primary hover:bg-primary/90 md:px-5 p-[3px]!;
}

:is(.button, .button) {
  letter-spacing: 0.01em;
}

.button--large {
  @apply px-6 py-3 text-base;
}

@reference "tailwindcss";
```

```tsx
<button className={'button' + (size === 'large' ? ' button--large' : '')}>
```

- The utilities are written as authored: variants, arbitrary values and
  the `!` modifier stay inside the statement, and the extension reads
  neither the utilities nor a theme. A class Tailwind does not know is
  reported by the Tailwind build that resolves the statement.
- Tailwind orders the utilities of one statement itself, by variant and by
  property, as it orders a class list; the order they are written in
  decides nothing. `px-4 p-2` gives the padding of `px-4` on the inline
  axis, where the built-in table under `output: 'styles'` lets the later
  `p-2` win. A node whose later utility Tailwind writes before an earlier
  one of the same variants gets a warning naming both.
- The node's authored `style` declarations are written as a second rule,
  after the rule that holds the statement, under `:is(.button, .button)`:
  the same elements and the same specificity, in a rule Tailwind does not
  join with the first. An authored declaration therefore wins over what the
  utilities declare for its property at the same specificity: the base
  utility, its responsive variants (`md:`) and a `dark:` variant that adds
  no specificity (the `prefers-color-scheme` query, or a custom variant
  written with `:where()`). It never wins over a variant that adds a
  pseudo-class or another selector, such as `hover:` or `focus-visible:`,
  whose rule is the more specific one. This differs from `output: 'styles'`
  in one place: there a converted `md:` or `dark:` block follows the
  authored declaration and wins over it.
- The utilities of a [variant arm](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md#variants-with-utilities) are the
  statement of the arm's rule: the class a naming extension writes for the
  arm's modifier, or the compound of the node's class and a state's. An arm
  with no class for the rule sets a generated attribute for it, as under
  `'styles'`.
- The `group` and `peer` markers stay classes, on the node or on the arm's
  condition.
- `darkSelector` and `compiler` are not read: the project's Tailwind
  decides what `dark:` and every token mean. `convertStyles` cannot be
  combined with this output.

## The `@reference`

Tailwind version 4 resolves an `@apply` in a component's stylesheet
against the stylesheet a `@reference` in it names. The extension writes one
at the end of each stylesheet that holds a statement, after the rules and
outside a cascade layer, which is a place Tailwind reads it from:

| `reference` | Written | Resolves against |
|---|---|---|
| left out | `@reference "tailwindcss";` | Tailwind's default theme. |
| `'../styles/app.css'` | `@reference "../styles/app.css";` | That stylesheet, read from the component stylesheet's own location: a project's Tailwind entry, with its theme tokens, custom variants and plugins. |
| `false` | nothing | The stylesheet the component's is imported into, for a project that imports the components' stylesheets from its Tailwind entry. |

A kit whose utilities name theme tokens (`bg-primary`) cannot know where a
project's entry stylesheet is, so its users point the reference at their
own; the default serves utilities of Tailwind's default theme.

## What `'apply'` builds with

The statements are resolved by a Tailwind build of the stylesheet, so the
output takes a scripted target and a stylesheet a build reads:

| | |
|---|---|
| React | The `separate-file` placement. Under `in-file` React holds the stylesheet as a string in the component, which no build reads: a processing error. |
| Vue, Svelte | `separate-file`, and `in-file`, where the statements sit in the component's `<style>` block. Tailwind's Vite plugin processes such a block, with the `@reference` it holds. |
| The html target | A processing error: its output passes through no build. |
| The `inline` placement | A processing error: it writes no stylesheet. |
| `styling.layer` | The rules, statements included, are wrapped in the layer; the `@reference` stays outside it. |
| CSS Modules (`cssModules()`) | A processing error. Tailwind expands a variant that names another class (`group-hover:`, `peer-checked:`, `[&_.icon]:`) to a selector on that class inside the module, where it is renamed while the markup keeps the name, so the variant would never match. |
| `styling.nesting: 'native'` | The statement is the first line of each nested block. |
| SCSS, Less (`sass()`, `less()`) | The statements and the `@reference` compile to themselves, for a build that runs Tailwind on the compiled CSS, as its PostCSS plugin does. Under Less every statement is written as a Less escape (`@apply ~"px-4 py-0.5"`), since Less would otherwise rewrite or reject the utilities. |
| A stylesheet language that writes no CSS text (vanilla-extract) | A processing error. |

A component with no utilities gets no statement, no `@reference` and none
of these errors.
