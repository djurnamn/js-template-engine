# Fallbacks

Part of the [@js-template-engine/extension-tailwind](https://github.com/djurnamn/js-template-engine/blob/main/packages/extension-tailwind/README.md) documentation.


Converting utilities to CSS, and CSS to utilities, is partial in both
directions. By default, whatever does not convert is a processing error.
Two options declare a fallback instead. Each one taken is reported in a
warning, and none drops a style.

## Utilities that do not convert: `unconvertible`

Under `output: 'styles'`, `unconvertible` says what happens to a utility
the built-in table does not convert, or with a compiler a class the
installed Tailwind does not know:

| `unconvertible` | The utility | The component needs |
|---|---|---|
| `'error'` (default) | is a processing error | nothing |
| `'keep-class'` | stays a class of the node, or of the variant arm it is written on | a Tailwind build that scans it, for the kept classes |
| `'apply'` | is written in an `@apply` statement, the first line of the rule its converted siblings go to | a Tailwind build that processes its stylesheet, as under [`output: 'apply'`](writing-apply-statements.md#what-apply-builds-with) |

<!-- example: tailwind-unconvertible -->
```ts
tailwind({ output: 'styles', unconvertible: 'keep-class' });
// classes: 'px-4 text-xs float-left'
// → class="tag float-left"   .tag { padding-inline: 1rem; font-size: 0.75rem; ... }
// warning: Tailwind utilities with no CSS conversion stay classes
//          (unconvertible: 'keep-class'): 'float-left'. ...
```

Every other utility converts as before, and a component whose utilities
all convert is built exactly as without the option. The warning comes once
per component and lists every utility the fallback took.

A fallback never decides between two declarations of one value. A kept
class is styled by Tailwind's stylesheet and the converted utilities by
the component's, and nothing orders the two stylesheets; a statement is
resolved in place, where the conversion cannot put it in Tailwind's order
with the converted declarations. So where a fallback utility and a
converted utility of the same element can set the same value, the build
fails and names both:

```text
classes: 'bg-white has-[:checked]:bg-blue-500'
error: Cannot keep Tailwind utility 'has-[:checked]:bg-blue-500' of the
       node as a class: it sets 'background-color', and 'bg-white' of the
       node converts to a declaration of 'background-color', ...
```

The check covers the node's converted utilities and those of every variant
arm that can hold with it, and reads a fallback utility in one of two ways.
One whose variant is what does not convert (`has-[:checked]:bg-blue-500`,
`nth-3:pl-2`) is read through its own utility, exactly. One the table knows
as Tailwind's but does not convert (`ms-2`, `float-left`, `origin-top`) is
read by the property its name sets, and compared by property family: `m-0
ms-2` fails, since `margin` would override the kept `ms-2`. A class that is
neither (`app-shell`, or with a compiler a class the installed Tailwind
does not define) cannot be compared, and the warning names it as not
checked. A
[compiler](converting-through-the-tailwind-compiler.md) converts nearly all
of these, which leaves the fallback for the classes that are not Tailwind's
at all.

## Styles with no utility form: `unconvertedStyles`

Under `convertStyles`, `unconvertedStyles: 'keep-style'` keeps a
declaration or nested key that has no utility form as CSS, a rule of the
node's own class, and converts the rest:

<!-- example: tailwind-unconverted-styles -->
```ts
tailwind({ convertStyles: true, unconvertedStyles: 'keep-style' });
// style: { padding: '1.5rem',
//          ':hover': { backgroundColor: '#f8fafc', '& > .card__icon': { opacity: '1' } },
//          '& + &': { marginTop: '1rem' } }
// → class="card p-6 hover:bg-[#f8fafc]"
//   .card:hover > .card__icon { opacity: 1; }
//   .card + .card { margin-top: 1rem; }
```

A nested block converts entry by entry, so only the part of a `:hover`
block that has no utility is kept. The same holds for the style of a
variant arm, whose kept part is the rule of the arm's class. The component
gets one warning listing what was kept.

A kept rule sits in the component's stylesheet and a utility in Tailwind's,
with no order between them. Where a kept declaration that styles the
element itself (`& + &`, `.theme &`) can set the same value as a
declaration that converts, or as a utility authored on the node, the build
fails and names both. A kept rule for another element (`& > .card__icon`)
is not compared.

A kept rule can only match a class that something writes. Where a kept
key names a class of the component's own - one its template writes as a
literal class, or one spelled from the names it declares, such as
`.card--large` for a Card with a `large` modifier - and no element of the
utility output carries it, the component gets a second warning naming the
key and the class: the rule matches nothing. A class from outside the
component, such as a theme's `.dark`, passes without one. So does a class
that can be written when the component runs: any class, where an element
of the component writes a class expression
(`class: [{ $expression: "open ? 'is-open' : ''" }]`), and a class spelled
from a name `naming.setElsewhere` lists, which a script or another
template writes. A key holding a naming token (`& :--part(icon)`, or `:--modifier(large) &` on a part) is
not kept at all in a build with no naming extension: the utility styling
writes no class for the token, so it stays a processing error that points
at the style's place on the element it styles, as a variant of that node.
