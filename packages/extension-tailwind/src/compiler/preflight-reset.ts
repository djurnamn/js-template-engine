import type {
  NestedSelectorBlock,
  NestedStyleObject,
} from "@js-template-engine/types";

import { toStyleKey } from "./candidate-styles";
import { topLevelStatements } from "./css-text";

/**
 * Tailwind's preflight, read from the installed package and sorted by what
 * each rule can be attached to: the rules of one element, the rules of
 * every element, and the rules of the document.
 */
export interface PreflightReset {
  /**
   * The reset of one element as a style object: the declarations preflight
   * gives every element and the ones it gives the element's tag, `&`
   * standing for the element, all of them in the cascade layer
   * {@link RESET_LAYER}.
   *
   * @param element - What is known of the element.
   * @returns The style object; a new one on every call.
   */
  stylesFor(element: ResetElement): NestedStyleObject;
  /**
   * The rules no element of a component can carry, as CSS text without a
   * layer around them: the `html` and `:host` rule, what preflight gives
   * every element for the two elements of the page itself (`html`,
   * `body`), and the rules of a pseudo-element whose element is not known.
   */
  readonly documentRules: string;
}

/** What a reset is fitted to. */
export interface ResetElement {
  /**
   * The element's tag. Left out for one decided when the component runs:
   * every rule of a tag is then written with the tag in its key
   * (`&:is(button, input)`).
   */
  tag?: string;
  /**
   * Every attribute the element can carry, when they are all known, each
   * with its value where the value is written in the template and
   * `undefined` where it is decided when the component runs: a rule that
   * needs an attribute the element never has (`[hidden]`,
   * `abbr:where([title])`) or a value it never takes
   * (`input:where([type='button'])` on a text input) is then left out. Left
   * out for an element that takes attributes decided when the component
   * runs, which keeps every such rule.
   */
  attributes?: Readonly<Record<string, string | undefined>>;
  /**
   * For an element without a `tag`, the tags it cannot have, whose rules
   * are left out: the void elements, for an element with children.
   */
  excludedTags?: ReadonlySet<string>;
}

/**
 * The cascade layer the reset is written in: a sublayer of `base`, the
 * layer Tailwind puts preflight in. A sublayer comes before its layer's own
 * rules, so wherever the stylesheets load the reset is weaker than a
 * theme's base rules, than real preflight, and than every rule outside a
 * layer, whatever the specificity of either. Against another layer of the
 * page (`components`, `utilities`, a layer of the page's own) the order is
 * the page's, fixed by which layer is named first: the reset is below it
 * when `base` is declared before it, as the compiled theme stylesheet
 * declares it. Inside the layer the rules keep the order and the relative
 * weight preflight gives them.
 */
export const RESET_LAYER = "base.reset";

/** One preflight rule's declarations, under the at-rules around it. */
interface ResetRule {
  /** What the rule's selectors select. */
  subjects: ResetSubject[];
  declarations: Array<[property: string, value: string]>;
  /** The preludes of the at-rules around the rule, outermost first. */
  atRules: string[];
}

/** One selector of a preflight rule, taken apart around its subject. */
interface ResetSubject {
  /**
   * The tags the selector selects: one for a type selector, the elements
   * that have the pseudo-element for a bare pseudo-element, and `'every'`
   * for a selector that names no element.
   */
  tags: readonly string[] | "every";
  /** Attributes an element of another tag may carry to be selected. */
  attributes?: readonly string[];
  /**
   * For an `input`, the values of `type` the rule can apply to; every
   * type when left out.
   */
  inputTypes?: readonly string[];
  /** An attribute that selects an `input` of any other type as well. */
  inputAttribute?: string;
  /** What precedes the subject, with its combinator: an ancestor. */
  prefix: string;
  /** The subject's conditions: its pseudo-classes and attributes. */
  conditions: string;
  /**
   * The attributes the conditions ask for, one of which the element has to
   * carry for the rule to match, with the value asked for where it is one
   * exact value; none for conditions that ask for none.
   */
  requires: Array<{ name: string; value?: string }>;
  /** The subject's pseudo-element, `::before`. */
  pseudoElement: string;
}

/** What a selector that names no element can select. */
interface Host {
  pattern: RegExp;
  tags: readonly string[] | "every";
  attributes?: readonly string[];
  inputTypes?: readonly string[];
  inputAttribute?: string;
}

/** The `type` values of an `input` that show a date or a time. */
const DATE_INPUT_TYPES = ["date", "datetime-local", "month", "week", "time"];

/** Every `type` value of an `input`; any other value is a text input. */
const INPUT_TYPES = [
  "button",
  "checkbox",
  "color",
  "email",
  "file",
  "hidden",
  "image",
  "number",
  "password",
  "radio",
  "range",
  "reset",
  "search",
  "submit",
  "tel",
  "text",
  "url",
  ...DATE_INPUT_TYPES,
];

/**
 * The elements each pseudo-element preflight resets exists on, and for an
 * `input` the types that have it. A pseudo-element missing here has no
 * element a component's node could be told to be, so its rule stays a rule
 * of the document.
 */
const PSEUDO_ELEMENT_HOSTS: readonly Host[] = [
  { pattern: /^::(before|after)$/, tags: "every" },
  { pattern: /^::backdrop$/, tags: ["dialog"], attributes: ["popover"] },
  {
    pattern: /^::placeholder$/,
    tags: ["input", "textarea"],
    inputTypes: ["text", "search", "url", "tel", "email", "password", "number"],
  },
  {
    pattern: /^::file-selector-button$/,
    tags: ["input"],
    inputTypes: ["file"],
  },
  {
    pattern: /^::-webkit-search-/,
    tags: ["input"],
    inputTypes: ["search"],
  },
  {
    pattern: /^::-webkit-(date-and-time-value|datetime-edit)/,
    tags: ["input"],
    inputTypes: DATE_INPUT_TYPES,
  },
  {
    // The marker of a date input, and of any input paired with a datalist.
    pattern: /^::-webkit-calendar-picker-indicator$/,
    tags: ["input"],
    inputTypes: DATE_INPUT_TYPES,
    inputAttribute: "list",
  },
  {
    pattern: /^::-webkit-(inner|outer)-spin-button$/,
    tags: ["input"],
    inputTypes: ["number"],
  },
  { pattern: /^::-webkit-/, tags: ["input"] },
];

/**
 * The elements a pseudo-class of preflight that names no element can hold
 * for: a form control can be invalid, and an element takes the focus when
 * it is focusable by itself or carries `tabindex` or `contenteditable`.
 */
const PSEUDO_CLASS_HOSTS: readonly Host[] = [
  {
    pattern: /^:-moz-ui-invalid\b/,
    tags: [
      "input",
      "select",
      "textarea",
      "button",
      "fieldset",
      "form",
      "output",
      "object",
    ],
  },
  {
    pattern: /^:-moz-focusring\b/,
    tags: [
      "a",
      "area",
      "audio",
      "button",
      "details",
      "embed",
      "iframe",
      "input",
      "object",
      "select",
      "summary",
      "textarea",
      "video",
    ],
    attributes: ["tabindex", "contenteditable"],
  },
];

/** The selectors that select the document, not an element of a component. */
const DOCUMENT_SUBJECT = /^(html|body|:root|:host)\b/;

/**
 * Reads the preflight rules out of a stylesheet the installed tailwindcss
 * compiled with preflight in a layer of its own.
 *
 * @param css - The compiled stylesheet.
 * @param layer - The name of the layer preflight was imported into.
 * @returns The reset, or `undefined` when the stylesheet has no such layer.
 * @example
 * readPreflightReset(compiled, 'preflight-reset')?.stylesFor({ tag: 'button' });
 * // { '@layer base.reset': { boxSizing: 'border-box', ..., appearance: 'button', '&::after, &::before': { ... } } }
 */
export function readPreflightReset(
  css: string,
  layer: string,
): PreflightReset | undefined {
  const block = topLevelStatements(css).find((statement) =>
    isLayerBlock(statement, layer),
  );
  if (block === undefined) {
    return undefined;
  }
  const rules: ResetRule[] = [];
  const documentRules: string[] = [];
  readRules(bodyOf(block), [], rules, documentRules);
  return {
    stylesFor: (element) => stylesFor(rules, element),
    documentRules: documentRules.join("\n"),
  };
}

/**
 * Whether a statement of a compiled stylesheet is the layer preflight was
 * imported into.
 *
 * @param statement - A top-level statement.
 * @param layer - The layer's name.
 */
export function isLayerBlock(statement: string, layer: string): boolean {
  return new RegExp(`^@layer\\s+${layer}\\s*\\{`).test(statement);
}

/** The text between a block statement's outermost braces. */
function bodyOf(statement: string): string {
  return statement.slice(
    statement.indexOf("{") + 1,
    statement.lastIndexOf("}"),
  );
}

/** A block statement's prelude, on one line. */
function preludeOf(statement: string): string {
  return statement
    .slice(0, statement.indexOf("{"))
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sorts the rules of a block: a rule a node can carry is read into
 * `rules`, and the selectors of a rule that select the document or
 * nothing known are written to `documentRules` as CSS text.
 */
function readRules(
  body: string,
  atRules: readonly string[],
  rules: ResetRule[],
  documentRules: string[],
): void {
  for (const statement of topLevelStatements(body)) {
    if (statement.startsWith("/*") || !statement.endsWith("}")) {
      continue;
    }
    const prelude = preludeOf(statement);
    if (prelude.startsWith("@")) {
      readRules(bodyOf(statement), [...atRules, prelude], rules, documentRules);
      continue;
    }
    const declarations = topLevelStatements(bodyOf(statement))
      .filter((declaration) => !declaration.startsWith("/*"))
      .map((declaration): [string, string] => {
        const text = declaration.replace(/;$/, "");
        const colon = text.indexOf(":");
        return [
          text.slice(0, colon).trim(),
          text
            .slice(colon + 1)
            .replace(/\s*\n\s*/g, " ")
            .trim(),
        ];
      });
    const subjects: ResetSubject[] = [];
    const ofDocument: string[] = [];
    for (const selector of splitSelectorList(prelude)) {
      const subject = subjectOf(selector);
      if (subject === undefined) {
        ofDocument.push(selector);
      } else {
        subjects.push(subject);
      }
    }
    if (subjects.length > 0) {
      rules.push({ subjects, declarations, atRules: [...atRules] });
    }
    // What every element is given, the page's own two elements included.
    if (
      subjects.some(
        (subject) =>
          subject.tags === "every" &&
          subject.prefix === "" &&
          subject.conditions === "" &&
          subject.pseudoElement === "",
      )
    ) {
      ofDocument.push("html", "body");
    }
    if (ofDocument.length > 0) {
      const rule = [
        `${ofDocument.join(", ")} {`,
        ...declarations.map(([property, value]) => `  ${property}: ${value};`),
        "}",
      ];
      documentRules.push(
        atRules
          .reduceRight(
            (inner, atRule) => [
              `${atRule} {`,
              ...inner.map((line) => `  ${line}`),
              "}",
            ],
            rule,
          )
          .join("\n"),
      );
    }
  }
}

/** The members of a selector list, split at its top-level commas. */
function splitSelectorList(list: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < list.length; index += 1) {
    const character = list[index];
    if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (character === "," && depth === 0) {
      selectors.push(list.slice(start, index).trim());
      start = index + 1;
    }
  }
  selectors.push(list.slice(start).trim());
  return selectors.filter((selector) => selector !== "");
}

/**
 * Takes a selector apart around its subject, the last compound. Returns
 * `undefined` for a selector of the document and for a bare pseudo-element
 * no element is known to have.
 */
function subjectOf(selector: string): ResetSubject | undefined {
  if (DOCUMENT_SUBJECT.test(selector)) {
    return undefined;
  }
  // The subject starts after the last combinator outside parentheses.
  let depth = 0;
  let subjectStart = 0;
  for (let index = 0; index < selector.length; index += 1) {
    const character = selector[index];
    if (character === "(" || character === "[") {
      depth += 1;
    } else if (character === ")" || character === "]") {
      depth -= 1;
    } else if (depth === 0 && /[\s>+~]/.test(character)) {
      subjectStart = index + 1;
    }
  }
  const prefix = selector.slice(0, subjectStart);
  const compound = selector.slice(subjectStart);
  const type = /^(\*|[a-zA-Z][\w-]*)/.exec(compound)?.[0] ?? "";
  const rest = compound.slice(type.length);
  const pseudoElementStart = rest.indexOf("::");
  const conditions =
    pseudoElementStart === -1 ? rest : rest.slice(0, pseudoElementStart);
  const pseudoElement =
    pseudoElementStart === -1 ? "" : rest.slice(pseudoElementStart);
  const requires = attributesAskedFor(conditions);
  if (type !== "" && type !== "*") {
    return { tags: [type], prefix, conditions, requires, pseudoElement };
  }
  const host: Omit<Host, "pattern"> | undefined =
    pseudoElement === ""
      ? (PSEUDO_CLASS_HOSTS.find(({ pattern }) => pattern.test(conditions)) ?? {
          tags: "every",
        })
      : PSEUDO_ELEMENT_HOSTS.find(({ pattern }) => pattern.test(pseudoElement));
  if (host === undefined) {
    return undefined;
  }
  return {
    tags: host.tags,
    ...(host.attributes === undefined ? {} : { attributes: host.attributes }),
    ...(host.inputTypes === undefined ? {} : { inputTypes: host.inputTypes }),
    ...(host.inputAttribute === undefined
      ? {}
      : { inputAttribute: host.inputAttribute }),
    prefix,
    conditions,
    requires,
    pseudoElement,
  };
}

/**
 * The attributes a compound's conditions ask the element to carry, outside
 * any `:not()`: `[hidden]:where(:not([hidden='until-found']))` asks for
 * `hidden`, `:where([type='button'], [type='reset'])` for `type` with one
 * of the two values.
 */
function attributesAskedFor(
  conditions: string,
): Array<{ name: string; value?: string }> {
  let positive = "";
  let index = 0;
  while (index < conditions.length) {
    if (conditions.startsWith(":not(", index)) {
      let depth = 1;
      index += 5;
      while (index < conditions.length && depth > 0) {
        depth +=
          conditions[index] === "(" ? 1 : conditions[index] === ")" ? -1 : 0;
        index += 1;
      }
      continue;
    }
    positive += conditions[index];
    index += 1;
  }
  return [
    ...positive.matchAll(/\[([\w-]+)(?:(=)(?:'([^']*)'|"([^"]*)"|([\w-]+)))?/g),
  ].map(([, name, equals, single, double, bare]) => ({
    name,
    ...(equals === undefined ? {} : { value: single ?? double ?? bare }),
  }));
}

/**
 * What precedes a subject, marked as outside the component's own scope
 * (`:global(...)`), with its combinator after it.
 */
function outsideComponent(prefix: string): string {
  const [, ancestor, combinator] = /^(.*?)\s*([>+~]?)\s*$/.exec(prefix) ?? [];
  return ancestor === undefined || ancestor === ""
    ? ""
    : `:global(${ancestor}) ${combinator === "" ? "" : `${combinator} `}`;
}

/** The style object of one element's reset. */
function stylesFor(
  rules: readonly ResetRule[],
  { tag, attributes, excludedTags }: ResetElement,
): NestedStyleObject {
  const style: Record<string, unknown> = {};
  const carries = (name: string, value?: string): boolean =>
    attributes === undefined ||
    (name in attributes &&
      (value === undefined ||
        attributes[name] === undefined ||
        attributes[name] === value));
  // Whether a rule for some types of input can apply to this one: a type
  // written in the template decides, and one left out is a text input.
  const holdsForInput = (subject: ResetSubject): boolean => {
    if (subject.inputTypes === undefined || attributes === undefined) {
      return true;
    }
    const written = "type" in attributes ? attributes.type : "text";
    if (written === undefined) {
      return true;
    }
    const type = INPUT_TYPES.includes(written.toLowerCase())
      ? written.toLowerCase()
      : "text";
    return (
      subject.inputTypes.includes(type) ||
      (subject.inputAttribute !== undefined && carries(subject.inputAttribute))
    );
  };
  for (const rule of rules) {
    // The subjects of one rule that differ only in their tag share a key.
    const keys = new Map<string, Set<string> | "every">();
    for (const subject of rule.subjects) {
      if (
        subject.requires.length > 0 &&
        !subject.requires.some(({ name, value }) => carries(name, value))
      ) {
        continue;
      }
      // An ancestor is outside the component, so it is no class or
      // element of the component's own scope.
      const shape = JSON.stringify([
        outsideComponent(subject.prefix),
        subject.conditions,
        subject.pseudoElement,
      ]);
      if (subject.tags === "every") {
        keys.set(shape, "every");
        continue;
      }
      const byAttribute =
        subject.attributes?.some((name) => carries(name)) === true;
      if (tag !== undefined) {
        if (
          subject.tags.includes(tag)
            ? tag !== "input" || holdsForInput(subject)
            : byAttribute
        ) {
          keys.set(shape, "every");
        }
        continue;
      }
      // Without a tag, an attribute the element may carry selects it
      // whatever it is.
      if (byAttribute) {
        keys.set(shape, "every");
        continue;
      }
      const known = keys.get(shape);
      if (known !== "every") {
        const tags = known ?? new Set<string>();
        subject.tags
          .filter((one) => excludedTags?.has(one) !== true)
          .forEach((one) => tags.add(one));
        keys.set(shape, tags);
      }
    }
    for (const [shape, tags] of keys) {
      if (tags !== "every" && tags.size === 0) {
        continue;
      }
      const [prefix, conditions, pseudoElement] = JSON.parse(shape) as [
        string,
        string,
        string,
      ];
      const element = tags === "every" ? "" : `:is(${[...tags].join(", ")})`;
      const key = `${prefix}&${element}${conditions}${pseudoElement}`;
      // Inside the at-rules around the rule, outermost first.
      let block = style;
      for (const atRule of rule.atRules) {
        block[atRule] ??= {};
        block = block[atRule] as Record<string, unknown>;
      }
      // The element's own rule is the block itself.
      const declarations = (key === "&" ? block : (block[key] ?? {})) as Record<
        string,
        string
      >;
      for (const [property, value] of rule.declarations) {
        const styleKey = toStyleKey(property);
        // A later declaration takes the later place, as in a stylesheet.
        delete declarations[styleKey];
        declarations[styleKey] = value;
      }
      if (key !== "&") {
        block[key] = declarations as NestedSelectorBlock;
      }
    }
  }
  return {
    [`@layer ${RESET_LAYER}`]: joinEqualBlocks(style),
  } as NestedStyleObject;
}

/**
 * The kind of pseudo-element a key ends in, for the keys that may share a
 * selector list: a browser drops a whole list for one pseudo-element it
 * does not know, so only pseudo-elements preflight itself lists together
 * are joined.
 */
function joinsWith(key: string): string | undefined {
  const pseudoElement = /::[\w-]+$/.exec(key.split(", ").at(-1) ?? "")?.[0];
  return pseudoElement === undefined
    ? undefined
    : /^::(before|after|backdrop)$/.test(pseudoElement)
      ? "generated"
      : pseudoElement.startsWith("::-webkit-datetime-edit-")
        ? "date-field"
        : undefined;
}

/**
 * Writes neighboring keys that hold the same declarations as one key, a
 * selector list (`&::after, &::before`), at every depth,
 * for the pseudo-elements preflight lists together.
 */
function joinEqualBlocks(
  block: Record<string, unknown>,
): Record<string, unknown> {
  const joined: Array<[string, unknown]> = [];
  for (const [key, value] of Object.entries(block)) {
    if (typeof value !== "object" || value === null) {
      joined.push([key, value]);
      continue;
    }
    if (key.startsWith("@")) {
      joined.push([key, joinEqualBlocks(value as Record<string, unknown>)]);
      continue;
    }
    const previous = joined.at(-1);
    if (
      previous !== undefined &&
      joinsWith(key) !== undefined &&
      joinsWith(key) === joinsWith(previous[0]) &&
      typeof previous[1] === "object" &&
      JSON.stringify(previous[1]) === JSON.stringify(value)
    ) {
      previous[0] = `${previous[0]}, ${key}`;
      continue;
    }
    joined.push([key, value]);
  }
  return Object.fromEntries(joined);
}
