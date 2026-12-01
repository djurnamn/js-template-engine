# Import report: ProfileCard

The template does not validate until one edit is made; it is marked **required** below.
Static HTML holds no props, events, conditions, iteration or slots: add the ones the component needs.

Naming convention: `bem()`, which explains 3 of 4 class tokens (chosen by score).

## Left for a person

- `children[0].children[4]` (script): The inline event handler onchange="save(this)" is dropped: write it as an entry of the element's 'events', with the handler in the component's 'script'
- `component` (script): A <script> element is dropped: a template holds no page script. Behavior goes into the component's 'script', its events and its props
- `children[0].children[4]` (id): The id 'note' is referred to by for and is kept as written, so two instances of the component would share it. Declare it under the component's 'ids' and bind the id and each attribute that refers to it to that name
- **required** `children[0].variants[0]` (variant): The stylesheet styles '.profile-card--compact', a modifier no element carries, so it is written as a variant with an empty condition. Set 'condition' to the test that turns it on, such as "compact" for a boolean prop or "variant === 'compact'", and declare the prop it reads
- `component` (styles): No rule of the stylesheet is attached to a node. The stylesheet is kept whole, as written and in its order, in the component's 'style', which every build writes as the component's own CSS, so it styles the markup as before; it does not take part in what a build does with node styles, such as utility classes. The reason follows
- `component` (styles): Not attached: No node of the component carries a class of the rule '.profile-card__badge' (line 4). The component's classes in this build are .promo, .profile-card, .profile-card--compact, .profile-card__avatar, .profile-card__name. A rule for content the component does not render itself, such as what a slot receives, is written with that class inside :is(), '.card :is(.icon)', which keeps it with the component's own CSS

## Guessed

- `children[0].children[1]` (whitespace): The line break between two inline nodes is written as one space, as a browser renders it; remove the text node if the two should touch
- `children[0].children[3]` (whitespace): The line break between two inline nodes is written as one space, as a browser renders it; remove the text node if the two should touch
- `children[0].children[5]` (whitespace): The line break between two inline nodes is written as one space, as a browser renders it; remove the text node if the two should touch
- `children[0].children[7]` (whitespace): The line break between two inline nodes is written as one space, as a browser renders it; remove the text node if the two should touch
- `component` (naming): The classes are read as BEM names, which explains 3 of 4 class tokens; it was chosen by that score. Build with the bem extension to get the classes back

## Inferred

- `component` (structure): The HTML is a whole document: its body is imported, and its head is read for style elements alone
- `children[0].children[4]` (form): The static 'value' of the <input> is what the control starts with, written as 'defaultValue'. Bind 'value' to a prop where the component controls it
- `children[0]` (naming): The class 'promo' is not a name the convention writes and is kept as a literal class
- `component` (styles): No stylesheet was given, so the <style> element of the HTML is read as the stylesheet
- `children[0].children[8]` (styles): The style attribute (style="color: gray") is written as the node's style, which a build writes as a rule of the stylesheet. Built that way and compared with the HTML, the element takes the same value for every property, so no rule was relying on losing to it
