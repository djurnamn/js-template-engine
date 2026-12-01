import { TemplateError } from "@js-template-engine/core";
import {
  parseStylesheet,
  propertiesInteract,
  splitSelectorList,
  unescapeCssIdentifier,
  type CssItem,
} from "@js-template-engine/core/emitter";

import { typedFontFaceDescriptors, typedProperties } from "./typed-properties";

/*
 * The vanilla-extract writer. A vanilla-extract stylesheet is a TypeScript
 * module: each class is an exported `style()` call and every other rule a
 * `globalStyle()`, `globalKeyframes()` or `globalFontFace()` call. The
 * module is written from the component's whole stylesheet as a tree of flat
 * rules, so it holds exactly the rules the css writer gives, and the order
 * vanilla-extract extracts them in is computed here the way its own build
 * computes it.
 */

/** The package a vanilla-extract stylesheet imports its functions from. */
const VANILLA_EXTRACT_PACKAGE = "@vanilla-extract/css";

/** The at-rules vanilla-extract nests a rule under, by its style object key. */
type ConditionType =
  | "layer"
  | "scope"
  | "media"
  | "supports"
  | "container"
  | "starting-style";

/**
 * The order vanilla-extract reads the at-rule keys of a style object in, by
 * the at-rule the object sits under (`top` for the style itself). A type is
 * never read directly inside itself.
 */
const CONDITION_ORDER: Record<ConditionType | "top", ConditionType[]> = {
  top: ["layer", "scope", "media", "supports", "container", "starting-style"],
  media: ["layer", "scope", "supports", "container", "starting-style"],
  container: ["layer", "scope", "supports", "media", "starting-style"],
  layer: ["scope", "media", "supports", "container", "starting-style"],
  scope: ["layer", "media", "supports", "container", "starting-style"],
  supports: ["layer", "scope", "media", "container", "starting-style"],
  "starting-style": [],
};

/**
 * The pseudo-classes and pseudo-elements a `style()` object takes as a key
 * of its own (`':hover': { ... }`); any other selector goes under
 * `selectors`.
 */
const SIMPLE_PSEUDOS: ReadonlySet<string> = new Set(
  (
    "::after ::backdrop ::before ::cue ::first-letter ::first-line " +
    "::grammar-error ::marker ::placeholder ::selection ::spelling-error " +
    ":active :any-link :blank :checked :default :defined :disabled :empty " +
    ":enabled :first-child :first-of-type :focus :focus-visible " +
    ":focus-within :fullscreen :hover :in-range :indeterminate :invalid " +
    ":last-child :last-of-type :link :only-child :only-of-type :optional " +
    ":out-of-range :placeholder-shown :read-only :read-write :required " +
    ":target :valid :visited"
  ).split(" "),
);

/** The words an export cannot be named: JavaScript's, and the module's imports. */
const RESERVED_EXPORT_NAMES: ReadonlySet<string> = new Set(
  (
    "arguments await break case catch class const continue debugger default " +
    "delete do else enum eval export extends false finally for function if " +
    "implements import in instanceof interface let new null package private " +
    "protected public return static super switch this throw true try typeof " +
    "undefined var void while with yield " +
    "createGlobalVar globalFontFace globalKeyframes globalLayer globalStyle style"
  ).split(" "),
);

/** A piece of a selector: text written as it is, or a class of the stylesheet. */
type SelectorPart =
  | { readonly kind: "text"; readonly text: string }
  | { readonly kind: "class"; readonly name: string; readonly top: boolean };

/** One selector of a rule's list. */
interface SelectorMember {
  readonly parts: readonly SelectorPart[];
  /**
   * The classes of the selector's subject, the compound after its last
   * combinator, outside any parentheses.
   */
  readonly subjectClasses: readonly string[];
}

/** One at-rule around a rule. */
interface Condition {
  readonly type: ConditionType;
  /** The at-rule's prelude, as text. */
  readonly query: string;
  /** The prelude's pieces; a `@scope` prelude names classes. */
  readonly parts: readonly SelectorPart[];
}

/** One declaration of a rule. */
interface Declaration {
  readonly property: string;
  readonly value: string;
}

/** One rule of a flat stylesheet, inside the at-rules around it. */
export interface FlatRule {
  /** The rule's place among the stylesheet's rules. */
  readonly index: number;
  /** The at-rules around the rule, outermost first. */
  readonly path: readonly Condition[];
  /** The rule's selector, as text. */
  readonly selector: string;
  /** The rule's selector list. */
  readonly members: readonly SelectorMember[];
  /** The rule's declarations, in order. */
  readonly declarations: readonly Declaration[];
}

/** The rules a statement holds at one place: under no at-rule, or one's block. */
interface RuleNode {
  /** The rule of the statement's own selector. */
  main?: number;
  /** The rules of the simple pseudo keys, by key. */
  pseudos: Map<string, number>;
  /** The rules of the `selectors` keys, by the key's expression. */
  selectors: Map<string, { computed: boolean; rule: number }>;
  /** The at-rule blocks nested here, by condition key. */
  conditions: Map<string, { condition: Condition; node: RuleNode }>;
}

/** A `style()` or `globalStyle()` call. */
interface RuleStatement {
  readonly kind: "style" | "global";
  /** For a `style()`, the class it defines. */
  readonly className?: string;
  /** For a `globalStyle()`, its selector as an expression. */
  readonly selector?: string;
  readonly root: RuleNode;
}

/** A call written as it stands: a layer, keyframes, a font face, a property. */
interface RawStatement {
  readonly kind: "raw";
  readonly code: string;
  readonly uses: string;
}

type Statement = RuleStatement | RawStatement;

/** A flat stylesheet planned as a vanilla-extract module. */
interface ModulePlan {
  readonly rules: readonly FlatRule[];
  readonly statements: readonly Statement[];
  /** The export each class is bound to. */
  readonly names: ReadonlyMap<string, string>;
  /** The rules in the order vanilla-extract extracts them in. */
  readonly order: readonly number[];
}

/**
 * The export names of a stylesheet's classes: each class name in camel case
 * (`button--primary` is `buttonPrimary`, `Card-title` is `CardTitle`), with
 * `_` ahead of a first character no identifier starts with and after a
 * reserved word, and a number after a name an earlier class of the list
 * already took. A character no identifier holds separates two words, so
 * every class name gives a valid identifier.
 *
 * @param classNames - The class names, in the stylesheet's order.
 * @returns The export name of each class.
 *
 * @example
 * vanillaExtractExportNames(['button', 'button--primary', 'is-open']);
 * // Map { 'button' => 'button', 'button--primary' => 'buttonPrimary', 'is-open' => 'isOpen' }
 */
export function vanillaExtractExportNames(
  classNames: Iterable<string>,
): Map<string, string> {
  const names = new Map<string, string>();
  const taken = new Set<string>();
  for (const className of classNames) {
    if (names.has(className)) {
      continue;
    }
    // The words between the characters no identifier holds; `_` separates
    // too, so `button__label` reads as two words, and so does a character
    // outside the basic plane, which vanilla-extract's build does not read
    // in an export's name.
    const words = className
      .split(/(?:_|[^\p{ID_Continue}]|[\u{10000}-\u{10FFFF}])+/u)
      .filter(Boolean);
    let base =
      words.length === 0
        ? "class"
        : words
            .map((word, index) => {
              const [first, ...rest] = [...word];
              return index === 0 ? word : first.toUpperCase() + rest.join("");
            })
            .join("");
    if (!/^\p{ID_Start}/u.test(base)) {
      base = `_${base}`;
    }
    if (RESERVED_EXPORT_NAMES.has(base)) {
      base = `${base}_`;
    }
    let name = base;
    for (let count = 2; taken.has(name); count += 1) {
      name = `${base}${count}`;
    }
    taken.add(name);
    names.set(className, name);
  }
  return names;
}

/** A class name as a selector writes it after the dot. */
const CLASS_NAME_PATTERN =
  // eslint-disable-next-line no-control-regex -- the range is the point: any character outside ASCII
  /^(?:\\[0-9a-fA-F]{1,6}\s?|\\[\s\S]|[\w-]|[^\x00-\x7f])+/;

/**
 * Reads a selector into text and the classes it names. A class inside
 * `:global(...)` is text, and the wrapper is dropped; an attribute selector
 * and a string name no class.
 */
function parseSelector(selector: string): SelectorMember {
  const parts: SelectorPart[] = [];
  let text = "";
  let depth = 0;
  let subjectStart = 0;
  const flush = (): void => {
    if (text !== "") {
      parts.push({ kind: "text", text });
      text = "";
    }
  };
  let index = 0;
  while (index < selector.length) {
    const character = selector[index];
    if (character === "\\") {
      text += selector.slice(index, index + 2);
      index += 2;
      continue;
    }
    if (character === '"' || character === "'") {
      let end = index + 1;
      while (end < selector.length && selector[end] !== character) {
        end += selector[end] === "\\" ? 2 : 1;
      }
      text += selector.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (character === "[") {
      const end = closingIndex(selector, index, "[", "]");
      text += selector.slice(index, end + 1);
      index = end + 1;
      continue;
    }
    if (selector.startsWith(":global(", index)) {
      const open = index + ":global".length;
      const end = closingIndex(selector, open, "(", ")");
      text += selector.slice(open + 1, end);
      index = end + 1;
      continue;
    }
    if (character === ".") {
      const name = CLASS_NAME_PATTERN.exec(selector.slice(index + 1))?.[0];
      if (name !== undefined && !/^(?:\d|-\d)/.test(name)) {
        flush();
        parts.push({
          kind: "class",
          name: unescapeCssIdentifier(name),
          top: depth === 0,
        });
        index += 1 + name.length;
        continue;
      }
    }
    if (character === "(") depth += 1;
    else if (character === ")") depth -= 1;
    text += character;
    index += 1;
    if (depth === 0 && /[\s>+~]/.test(character)) {
      flush();
      subjectStart = parts.length;
    }
  }
  flush();
  return {
    parts,
    subjectClasses: parts
      .slice(subjectStart)
      .flatMap((part) =>
        part.kind === "class" && part.top ? [part.name] : [],
      ),
  };
}

/** The index of the bracket closing the one at `open`, strings skipped. */
function closingIndex(
  text: string,
  open: number,
  opening: string,
  closing: string,
): number {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const character = text[index];
    if (character === "\\") {
      index += 1;
    } else if (character === '"' || character === "'") {
      index += 1;
      while (index < text.length && text[index] !== character) {
        index += text[index] === "\\" ? 2 : 1;
      }
    } else if (character === opening) {
      depth += 1;
    } else if (character === closing) {
      depth -= 1;
      if (depth === 0) {
        return index;
      }
    }
  }
  return text.length - 1;
}

/** The at-rules whose block holds rules, by name. */
const CONDITION_AT_RULE =
  /^@(media|supports|container|layer|scope|starting-style)\b\s*([\s\S]*)$/;

/**
 * A stylesheet a module is written from: its top-level rules and at-rules
 * as a tree, or CSS text, which is parsed.
 */
export type StylesheetSource = string | readonly CssItem[];

/** The items of a stylesheet source. */
function itemsOf(
  source: StylesheetSource,
  describe: string,
): readonly CssItem[] {
  return typeof source === "string"
    ? parseStylesheet(source, describe)
    : source;
}

/**
 * Reads a flat stylesheet into its rules and the statements around them:
 * layer order statements, `@keyframes`, `@font-face` and `@property`.
 *
 * @throws TemplateError For what a vanilla-extract module has no form for.
 */
function readStylesheet(
  source: StylesheetSource,
  describe: string,
): {
  rules: FlatRule[];
  others: { at: number; item: CssItem; path: Condition[] }[];
} {
  const rules: FlatRule[] = [];
  const others: { at: number; item: CssItem; path: Condition[] }[] = [];
  const fail = (detail: string): never => {
    throw new TemplateError(
      `${describe} cannot be written as a vanilla-extract stylesheet: ${detail}`,
    );
  };
  const squash = (text: string): string => text.trim().replace(/\s+/g, " ");
  const visit = (items: readonly CssItem[], path: Condition[]): void => {
    for (const item of items) {
      if (item.type === "declaration") {
        fail(`the declaration '${item.property}' is outside a rule`);
      } else if (item.type === "rule") {
        const declarations: Declaration[] = [];
        for (const child of item.children) {
          if (child.type === "at-rule" && child.children === undefined) {
            // A statement at-rule is text for a later build of a CSS
            // stylesheet, which a module is not.
            fail(
              `the rule '${squash(item.selector)}' holds the statement at-rule '${squash(child.header)}', which is written into a CSS stylesheet for a later build to expand and has no vanilla-extract form; use the 'css', 'scss' or 'less' styling language for this style, or write its declarations out`,
            );
          } else if (child.type !== "declaration") {
            fail(
              `the rule '${squash(item.selector)}' nests ${child.type === "rule" ? `'${squash(child.selector)}'` : `'${squash(child.header)}'`}; write the nested rule at the top level`,
            );
          } else {
            declarations.push({
              property: child.property.startsWith("--")
                ? child.property
                : child.property.toLowerCase(),
              value: child.value,
            });
          }
        }
        if (declarations.length > 0) {
          const selector = squash(item.selector);
          rules.push({
            index: rules.length,
            path,
            selector,
            members: splitSelectorList(selector).map(parseSelector),
            declarations,
          });
        }
      } else {
        const header = squash(item.header);
        const condition = CONDITION_AT_RULE.exec(header);
        if (condition !== null && item.children !== undefined) {
          visit(
            item.children,
            extendPath(path, condition[1] as ConditionType, condition[2], fail),
          );
        } else if (/^@layer\b/.test(header) && item.children === undefined) {
          if (path.length > 0) {
            fail(`'${header}' is inside '@${path[0].type} ${path[0].query}'`);
          }
          others.push({ at: rules.length, item, path });
        } else if (
          /^@(?:keyframes|font-face|property)\b/.test(header) &&
          item.children !== undefined
        ) {
          const around = path.find((entry) => entry.type !== "layer");
          if (around !== undefined) {
            fail(
              `'${header}' is inside '@${around.type} ${around.query}', and vanilla-extract writes it at the top level only`,
            );
          }
          others.push({ at: rules.length, item, path });
        } else {
          fail(`it has no form for '${header}'`);
        }
      }
    }
  };
  visit(itemsOf(source, describe), []);
  return { rules, others };
}

/**
 * A path with one more at-rule under it. vanilla-extract reads no at-rule
 * key directly inside its own kind, so a layer inside a layer is the one
 * layer their names join to, a media query inside a media query (or a
 * `@supports` inside one) the two joined with `and`, and any other such
 * pair an error.
 */
function extendPath(
  path: Condition[],
  type: ConditionType,
  prelude: string,
  fail: (detail: string) => never,
): Condition[] {
  const query = prelude.trim();
  const parent = path[path.length - 1];
  if (parent?.type === "starting-style") {
    fail(`'@${type} ${query}' is inside '@starting-style'`);
  }
  if (type === "media" && /[a-zA-Z-]+\(/.test(query)) {
    fail(
      `the media query '${query}' holds a function (calc(), env(), var()), which vanilla-extract's build rejects; write the value out`,
    );
  }
  if (parent?.type === type) {
    const joined =
      type === "layer"
        ? `${parent.query}.${query}`
        : joinQueries(parent.query, query);
    if (joined === undefined) {
      return fail(
        `'@${type} ${query}' is directly inside '@${type} ${parent.query}', and the two cannot be written as one at-rule` +
          (type === "media" || type === "supports"
            ? " (one of them starts with 'not', joins conditions with 'or', or the inner one names a media type)"
            : ""),
      );
    }
    return [
      ...path.slice(0, -1),
      { type, query: joined, parts: [{ kind: "text", text: joined }] },
    ];
  }
  if (type === "layer" && (query === "" || query.includes(","))) {
    fail(`the layer block '@layer ${query}' names no single layer`);
  }
  return [
    ...path,
    {
      type,
      query,
      parts:
        type === "scope"
          ? parseSelector(query).parts
          : [{ kind: "text", text: query }],
    },
  ];
}

/**
 * Two media or `@supports` conditions, one nested in the other, as one:
 * each query of the outer list joined to each of the inner with `and`.
 * `undefined` where `and` does not say the same: a query that starts with
 * `not` or joins conditions with `or`, or an inner query that names a media
 * type.
 */
function joinQueries(outer: string, inner: string): string | undefined {
  const outers = splitSelectorList(outer);
  const inners = splitSelectorList(inner);
  const plain = (query: string): boolean =>
    !/^not\b/i.test(query) && !/\)\s+or\s+\(/i.test(query);
  if (
    ![...outers, ...inners].every(plain) ||
    !inners.every((query) => query.startsWith("("))
  ) {
    return undefined;
  }
  return outers
    .flatMap((first) => inners.map((second) => `${first} and ${second}`))
    .join(", ");
}

/** The key a condition's block goes by among its siblings. */
function conditionKey(condition: Condition): string {
  return `@${condition.type} ${condition.query}`;
}

/** The key of a path: the at-rule blocks a rule sits in. */
function pathKey(path: readonly Condition[]): string {
  return path.map(conditionKey).join(" | ");
}

/** A string as a single-quoted TypeScript literal. */
function stringLiteral(text: string): string {
  return `'${text
    .replace(/\\/g, "\\\\")
    .replace(/'/g, "\\'")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")}'`;
}

/**
 * Selector pieces as a TypeScript expression: a string literal, or a
 * template literal reading each class from its export. The `owner` class is
 * written `&`, the style's own class.
 */
function selectorExpression(
  parts: readonly SelectorPart[],
  names: ReadonlyMap<string, string>,
  owner?: string,
): { expression: string; computed: boolean } {
  const references = parts.some(
    (part) => part.kind === "class" && part.name !== owner,
  );
  if (!references) {
    return {
      expression: stringLiteral(
        parts.map((part) => (part.kind === "text" ? part.text : "&")).join(""),
      ),
      computed: false,
    };
  }
  const body = parts
    .map((part) =>
      part.kind === "text"
        ? part.text
            .replace(/\\/g, "\\\\")
            .replace(/`/g, "\\`")
            .replace(/\$\{/g, "\\${")
        : part.name === owner
          ? "&"
          : `.\${${names.get(part.name)}}`,
    )
    .join("");
  return { expression: `\`${body}\``, computed: true };
}

/** A rule's selector list as pieces, its selectors joined with commas. */
function listParts(members: readonly SelectorMember[]): SelectorPart[] {
  return members.flatMap((member, index) =>
    index === 0
      ? [...member.parts]
      : [{ kind: "text", text: ", " } as const, ...member.parts],
  );
}

/** How a rule is written inside the `style()` of the class that owns it. */
interface StyleForm {
  owner: string;
  slot: "main" | "pseudo" | "selector";
  key: string;
  computed: boolean;
}

/**
 * How a rule is written inside a `style()`: every selector of its list has
 * the same class in its subject, which vanilla-extract requires of a
 * `selectors` key. The class's own rule is the style's declarations, a
 * simple pseudo a key of its own, anything else a `selectors` key.
 */
function styleFormOf(
  rule: FlatRule,
  names: ReadonlyMap<string, string>,
): StyleForm | undefined {
  const owner = rule.members[0]?.subjectClasses[0];
  if (
    owner === undefined ||
    !rule.members.every((member) => member.subjectClasses.includes(owner))
  ) {
    return undefined;
  }
  if (rule.members.length === 1) {
    const parts = rule.members[0].parts;
    if (parts.length === 1) {
      return { owner, slot: "main", key: "", computed: false };
    }
    if (
      parts.length === 2 &&
      parts[0].kind === "class" &&
      parts[1].kind === "text" &&
      SIMPLE_PSEUDOS.has(parts[1].text)
    ) {
      return {
        owner,
        slot: "pseudo",
        key: stringLiteral(parts[1].text),
        computed: false,
      };
    }
  }
  const { expression, computed } = selectorExpression(
    listParts(rule.members),
    names,
    owner,
  );
  return { owner, slot: "selector", key: expression, computed };
}

/** An empty rule node. */
function emptyNode(): RuleNode {
  return { pseudos: new Map(), selectors: new Map(), conditions: new Map() };
}

/**
 * Arranges a flat stylesheet's rules as the statements of a vanilla-extract
 * module.
 *
 * Rules are placed in the stylesheet's order. A rule joins the `style()` of
 * the class in its selector's subject where that keeps every rule in place:
 * no later statement holds a rule of the same at-rule block, the style has
 * room for it in the order vanilla-extract reads a style object (its own
 * declarations, simple pseudos, then `selectors`), and every other class the
 * selector names is declared ahead of the style. Otherwise it is a
 * `globalStyle()` call of its own, after the statements before it. A class a
 * selector names ahead of the class's own rules is declared first as an
 * empty `style({})`, and its rules follow as `globalStyle()` calls.
 *
 * @param rules - The stylesheet's rules, in order.
 * @param others - The statements and blocks around them.
 * @param names - The export each class is bound to.
 * @param describe - What the stylesheet is, for an error message.
 * @param moved - The rules moved into an always-true at-rule, by place.
 * @returns The plan.
 * @throws TemplateError For what a vanilla-extract module has no form for.
 */
function arrange(
  rules: readonly FlatRule[],
  others: readonly { at: number; item: CssItem }[],
  names: ReadonlyMap<string, string>,
  describe: string,
  moved: ReadonlySet<number>,
): ModulePlan {
  const statements: Statement[] = [];
  const declared = new Map<string, RuleStatement>();
  const globals = new Map<string, RuleStatement>();
  const lastAtPath = new Map<string, RuleStatement>();
  const position = (statement: Statement): number =>
    statements.indexOf(statement);

  const declare = (className: string, before?: Statement): void => {
    if (declared.has(className)) {
      return;
    }
    const statement: RuleStatement = {
      kind: "style",
      className,
      root: emptyNode(),
    };
    if (before === undefined) {
      statements.push(statement);
    } else {
      statements.splice(position(before), 0, statement);
    }
    declared.set(className, statement);
  };
  const nodeAt = (
    statement: RuleStatement,
    path: readonly Condition[],
    create: boolean,
  ): RuleNode | undefined => {
    let node: RuleNode | undefined = statement.root;
    for (const condition of path) {
      const key = conditionKey(condition);
      let entry: { condition: Condition; node: RuleNode } | undefined =
        node.conditions.get(key);
      if (entry === undefined) {
        if (!create) {
          return undefined;
        }
        entry = { condition, node: emptyNode() };
        node.conditions.set(key, entry);
      }
      node = entry.node;
    }
    return node;
  };
  const fits = (
    statement: RuleStatement,
    rule: FlatRule,
    form: StyleForm | undefined,
    references: readonly string[],
  ): boolean => {
    const last = lastAtPath.get(pathKey(rule.path));
    if (last !== undefined && position(last) > position(statement)) {
      return false;
    }
    // A rule moved into an always-true at-rule opens its block after the
    // blocks before it only where no later statement has opened one.
    if (
      moved.has(rule.index) &&
      (statements.slice(position(statement) + 1).some(opensBlock) ||
        !opensLast(statement, rule.path))
    ) {
      return false;
    }
    for (const reference of references) {
      const declaration = declared.get(reference);
      if (
        reference !== statement.className &&
        declaration !== undefined &&
        position(declaration) >= position(statement)
      ) {
        return false;
      }
    }
    const node = nodeAt(statement, rule.path, false);
    if (node === undefined) {
      return true;
    }
    const slot = form?.slot ?? "main";
    if (slot === "main") {
      return (
        node.main === undefined &&
        node.pseudos.size === 0 &&
        node.selectors.size === 0
      );
    }
    if (slot === "pseudo") {
      return node.selectors.size === 0 && !node.pseudos.has(form!.key);
    }
    return !node.selectors.has(form!.key);
  };
  const put = (
    statement: RuleStatement,
    rule: FlatRule,
    form: StyleForm | undefined,
  ): void => {
    const node = nodeAt(statement, rule.path, true)!;
    if (form === undefined || form.slot === "main") {
      node.main = rule.index;
    } else if (form.slot === "pseudo") {
      node.pseudos.set(form.key, rule.index);
    } else {
      node.selectors.set(form.key, {
        computed: form.computed,
        rule: rule.index,
      });
    }
    lastAtPath.set(pathKey(rule.path), statement);
  };

  let nextOther = 0;
  const layers: string[] = [];
  const noteLayer = (name: string): void => {
    if (!layers.includes(name)) {
      layers.push(name);
    }
  };
  const placeOthers = (before: number): void => {
    while (nextOther < others.length && others[nextOther].at <= before) {
      const { item } = others[nextOther];
      nextOther += 1;
      if (item.type !== "at-rule") {
        continue;
      }
      const header = item.header.trim().replace(/\s+/g, " ");
      if (item.children === undefined) {
        header
          .slice("@layer".length)
          .split(",")
          .map((name) => name.trim())
          .filter(Boolean)
          .forEach(noteLayer);
      } else {
        statements.push(otherStatement(header, item.children, describe));
      }
    }
  };

  for (const rule of rules) {
    placeOthers(rule.index);
    for (const condition of rule.path) {
      if (condition.type === "layer") {
        noteLayer(condition.query);
      }
    }
    const references = [
      ...new Set(
        [
          ...rule.path.flatMap((condition) => condition.parts),
          ...rule.members.flatMap((member) => member.parts),
        ].flatMap((part) => (part.kind === "class" ? [part.name] : [])),
      ),
    ];
    let form = styleFormOf(rule, names);
    const selector = selectorExpression(listParts(rule.members), names);
    const target =
      form === undefined
        ? globals.get(selector.expression)
        : declared.get(form.owner);
    if (
      form?.slot === "pseudo" &&
      target !== undefined &&
      !fits(target, rule, form, references)
    ) {
      // A simple pseudo is read ahead of the `selectors` keys, so one that
      // follows a `selectors` rule is written as a `selectors` key itself.
      form = {
        ...form,
        slot: "selector",
        key: stringLiteral(`&${JSON.parse(`"${form.key.slice(1, -1)}"`)}`),
      };
    }
    if (target !== undefined && fits(target, rule, form, references)) {
      references.forEach((reference) => declare(reference, target));
      put(target, rule, form);
      continue;
    }
    if (form !== undefined && target === undefined) {
      references
        .filter((reference) => reference !== form.owner)
        .forEach((reference) => declare(reference));
      const statement: RuleStatement = {
        kind: "style",
        className: form.owner,
        root: emptyNode(),
      };
      statements.push(statement);
      declared.set(form.owner, statement);
      put(statement, rule, form);
      continue;
    }
    references.forEach((reference) => declare(reference));
    const statement: RuleStatement = {
      kind: "global",
      selector: selector.expression,
      root: emptyNode(),
    };
    statements.push(statement);
    globals.set(selector.expression, statement);
    put(statement, rule, undefined);
  }
  placeOthers(Infinity);
  for (const className of names.keys()) {
    declare(className);
  }
  // The layers are stated first, in the order the stylesheet first names
  // them, so the order holds wherever a statement's layer block is written.
  statements.unshift(
    ...layers.map(
      (name): RawStatement => ({
        kind: "raw",
        code: `globalLayer(${stringLiteral(name)});`,
        uses: "globalLayer",
      }),
    ),
  );
  return { rules, statements, names, order: extractionOrder(statements) };
}

/**
 * Whether a statement opens a path's new at-rule block after the blocks it
 * already holds beside it. vanilla-extract reads a style object's at-rule
 * keys kind by kind ({@link CONDITION_ORDER}), so an `'@media'` key added to
 * a style that holds an `'@supports'` key opens its block ahead of that one.
 */
function opensLast(
  statement: RuleStatement,
  path: readonly Condition[],
): boolean {
  let node = statement.root;
  let parent: ConditionType | "top" = "top";
  for (const condition of path) {
    const existing = node.conditions.get(conditionKey(condition));
    if (existing === undefined) {
      const order = CONDITION_ORDER[parent];
      return [...node.conditions.values()].every(
        (entry) =>
          order.indexOf(entry.condition.type) <= order.indexOf(condition.type),
      );
    }
    node = existing.node;
    parent = condition.type;
  }
  return true;
}

/** Whether a statement holds a rule inside an at-rule. */
function opensBlock(statement: Statement): boolean {
  return statement.kind !== "raw" && statement.root.conditions.size > 0;
}

/** How many always-true at-rules deep a rule is moved at most. */
const MAXIMUM_DEPTH = 4;

/**
 * The media query that is always true at a depth: `all`, then `all and
 * (min-width: 0)`, each a block of its own after the one before.
 */
function alwaysTrueQuery(depth: number): string {
  return `all${" and (min-width: 0)".repeat(depth - 1)}`;
}

/**
 * A rule moved into the always-true at-rule of a depth, inside its cascade
 * layers: a rule outside every other at-rule sits in `@media all`, a rule
 * in a media query has `all and` ahead of each query of its list, and a
 * rule in another at-rule sits in that at-rule inside `@media all`.
 * `undefined` for a media query that takes no `all and`: one that names a
 * media type, starts with `not` or `only`, or joins conditions with `or`.
 */
function moveRule(rule: FlatRule, depth: number): FlatRule | undefined {
  if (depth === 0) {
    return rule;
  }
  const layers = rule.path.filter((condition) => condition.type === "layer");
  const rest = rule.path.slice(layers.length);
  const always = alwaysTrueQuery(depth);
  const media = (query: string): Condition => ({
    type: "media",
    query,
    parts: [{ kind: "text", text: query }],
  });
  if (rest[0]?.type !== "media") {
    return { ...rule, path: [...layers, media(always), ...rest] };
  }
  const queries = splitSelectorList(rest[0].query);
  if (
    queries.some(
      (query) => !query.startsWith("(") || /\)\s+or\s+\(/i.test(query),
    )
  ) {
    return undefined;
  }
  return {
    ...rule,
    path: [
      ...layers,
      media(queries.map((query) => `${always} and ${query}`).join(", ")),
      ...rest.slice(1),
    ],
  };
}

/** What a vanilla-extract module is written from. */
export interface VanillaExtractContext {
  /** The component's name. */
  componentName: string;
  /** Classes to export beside the ones the rules name. */
  exported?: Iterable<string>;
  /**
   * Whether one element can carry two classes at once. Two rules whose
   * subject classes never meet keep whichever order the build gives them;
   * every pair is taken to meet when omitted.
   */
  carriedTogether?: (first: string, second: string) => boolean;
}

/**
 * Plans a flat stylesheet as a vanilla-extract module whose build keeps the
 * order the stylesheet's rules win in.
 *
 * vanilla-extract writes the rules outside every at-rule first and one
 * block per at-rule after them, so a rule that follows an at-rule's rule in
 * the stylesheet can come out ahead of it. Where the two declare a property
 * that can share a value, sit in the same cascade layer and can style one
 * element, the later rule is moved into an at-rule that is always true
 * (`@media all`), whose block follows the blocks before it and adds no
 * specificity, and the stylesheet is arranged again, until no such pair is
 * out of order.
 *
 * @param source - The component's stylesheet, flat.
 * @param describe - What the stylesheet is, for an error message.
 * @param context - The classes to export and which classes meet.
 * @returns The plan.
 * @throws TemplateError For what a vanilla-extract module has no form for,
 *   and for two rules no always-true at-rule puts in order.
 */
function planModule(
  source: StylesheetSource,
  describe: string,
  context: Omit<VanillaExtractContext, "componentName"> = {},
): ModulePlan {
  const { rules, others } = readStylesheet(source, describe);
  const names = vanillaExtractExportNames([
    ...(context.exported ?? []),
    ...rules
      .flatMap((rule) => [
        ...rule.path.flatMap((condition) => condition.parts),
        ...rule.members.flatMap((member) => member.parts),
      ])
      .flatMap((part) => (part.kind === "class" ? [part.name] : [])),
  ]);
  const layerOf = (rule: FlatRule): string =>
    pathKey(rule.path.filter((condition) => condition.type === "layer"));
  // Two rules can style one element where some selector of one list and
  // some selector of the other can: every class of the one subject can be
  // carried with every class of the other.
  const meet = (first: FlatRule, second: FlatRule): boolean =>
    context.carriedTogether === undefined ||
    first.members.some((one) =>
      second.members.some((other) =>
        one.subjectClasses.every((left) =>
          other.subjectClasses.every((right) =>
            context.carriedTogether!(left, right),
          ),
        ),
      ),
    );
  const describeRule = (rule: FlatRule): string =>
    [...rule.path.map(conditionKey), rule.selector].join(" ");
  const depths = rules.map(() => 0);
  for (;;) {
    const moved = rules.map((rule, index) => moveRule(rule, depths[index])!);
    const plan = arrange(
      moved,
      others,
      names,
      describe,
      new Set(
        rules.flatMap((rule) => (depths[rule.index] > 0 ? [rule.index] : [])),
      ),
    );
    const place = new Map(plan.order.map((rule, index) => [rule, index]));
    // The first rule the build writes ahead of an earlier one it must follow.
    let later: FlatRule | undefined;
    let earlier: FlatRule[] = [];
    for (const rule of rules) {
      earlier = rules
        .slice(0, rule.index)
        .filter(
          (candidate) =>
            place.get(rule.index)! < place.get(candidate.index)! &&
            layerOf(candidate) === layerOf(rule) &&
            sharedProperty(candidate.declarations, rule.declarations) !==
              undefined &&
            meet(candidate, rule),
        );
      if (earlier.length > 0) {
        later = rule;
        break;
      }
    }
    if (later === undefined) {
      return plan;
    }
    // The depth of the rules it follows, where it is not there yet: a block
    // opened later at one depth follows the ones before it. One deeper
    // otherwise.
    const depth = Math.max(
      depths[later.index] + 1,
      ...earlier.map((rule) => depths[rule.index]),
    );
    if (depth > MAXIMUM_DEPTH || moveRule(later, depth) === undefined) {
      const first = earlier[earlier.length - 1];
      throw new TemplateError(
        `${describe} cannot be written as a vanilla-extract stylesheet: '${describeRule(later)}' follows '${describeRule(first)}' and both can set '${sharedProperty(first.declarations, later.declarations)}' on one element, ` +
          "but vanilla-extract writes the rules of an at-rule after the rules outside one and the rules of one at-rule together, " +
          (depth > MAXIMUM_DEPTH
            ? `and no always-true at-rule this writer tries, ${MAXIMUM_DEPTH} deep, puts '${describeRule(later)}' after '${describeRule(first)}' in the built CSS`
            : "and the later rule's media query cannot be kept after it (a query that names a media type, starts with 'not' or 'only', or uses 'or')") +
          `; declare '${sharedProperty(first.declarations, later.declarations)}' in one of the two rules only, or write the two under the same at-rule`,
      );
    }
    depths[later.index] = depth;
  }
}

/** The rules of one at-rule block as vanilla-extract gathers them. */
interface Block {
  rules: number[];
  children: Map<string, Block>;
}

/**
 * The order vanilla-extract extracts the planned rules in, and each style
 * object's at-rule keys put in the order that keeps it so.
 *
 * vanilla-extract writes the rules under no at-rule first, in statement
 * order, and after them one block per at-rule, each holding its rules from
 * every statement and then the blocks nested in it. A block's place among
 * its siblings is where a statement first names it, so each statement's
 * keys are written with the blocks already named first, in their order.
 */
function extractionOrder(statements: readonly Statement[]): number[] {
  const root: Block = { rules: [], children: new Map() };
  const register = (
    node: RuleNode,
    block: Block,
    parent: ConditionType | "top",
  ): void => {
    if (node.main !== undefined) {
      block.rules.push(node.main);
    }
    block.rules.push(...node.pseudos.values());
    block.rules.push(
      ...[...node.selectors.values()].map((selector) => selector.rule),
    );
    const sorted: [string, { condition: Condition; node: RuleNode }][] = [];
    for (const type of CONDITION_ORDER[parent]) {
      const known = [...block.children.keys()];
      const rank = (key: string): number =>
        known.includes(key) ? known.indexOf(key) : known.length;
      const entries = [...node.conditions.entries()]
        .filter(([, entry]) => entry.condition.type === type)
        .sort(([first], [second]) => rank(first) - rank(second));
      for (const [key, entry] of entries) {
        let child = block.children.get(key);
        if (child === undefined) {
          child = { rules: [], children: new Map() };
          block.children.set(key, child);
        }
        register(entry.node, child, type);
        sorted.push([key, entry]);
      }
    }
    node.conditions = new Map(sorted);
  };
  for (const statement of statements) {
    if (statement.kind !== "raw") {
      register(statement.root, root, "top");
    }
  }
  const order: number[] = [];
  const flatten = (block: Block): void => {
    order.push(...block.rules);
    block.children.forEach(flatten);
  };
  flatten(root);
  return order;
}

/** A property's name as a style object key: camel case, vendor prefix kept. */
function camelCaseProperty(property: string): string {
  return property
    .replace(/^-ms-/, "ms-")
    .replace(/-([a-z0-9])/g, (_match, letter: string) => letter.toUpperCase());
}

/**
 * Whether two rules declare properties that can affect the same value, so
 * the order the two are written in can decide which declaration wins.
 *
 * @param first - One rule's declarations.
 * @param second - The other's.
 * @returns The first such property of `second`, or `undefined`.
 */
function sharedProperty(
  first: readonly Declaration[],
  second: readonly Declaration[],
): string | undefined {
  return second.find(({ property }) =>
    first.some((declaration) =>
      propertiesInteract(declaration.property, property),
    ),
  )?.property;
}

/**
 * Declarations as the lines of a style object: custom properties under
 * `vars`, a property declared more than once as an array of its values, and
 * a declaration the vanilla-extract types may not cover (a property outside
 * `typed`, an `!important` value) inside a spread that is read as no type.
 */
function declarationLines(
  declarations: readonly Declaration[],
  indent: string,
  describe: string,
  typed: ReadonlySet<string> = typedProperties(),
): string[] {
  const variables = new Map<string, string>();
  const entries: { property: string; values: string[] }[] = [];
  for (const { property, value } of declarations) {
    if (property.startsWith("--")) {
      variables.set(property, value);
      continue;
    }
    const index = entries.findIndex((entry) => entry.property === property);
    if (index === -1) {
      entries.push({ property, values: [value] });
      continue;
    }
    const between = entries
      .slice(index + 1)
      .find((entry) => propertiesInteract(entry.property, property));
    if (between !== undefined) {
      throw new TemplateError(
        `${describe} cannot be written as a vanilla-extract stylesheet: a rule declares '${property}' twice with '${between.property}' between the two, and a style object holds a property's values together`,
      );
    }
    entries[index].values.push(value);
  }
  const lines: string[] = [];
  if (variables.size > 0) {
    lines.push(`${indent}vars: {`);
    for (const [name, value] of variables) {
      lines.push(`${indent}  ${stringLiteral(name)}: ${stringLiteral(value)},`);
    }
    lines.push(`${indent}},`);
  }
  let untyped = false;
  const close = (): void => {
    if (untyped) {
      lines.push(`${indent}} as object),`);
      untyped = false;
    }
  };
  for (const { property, values } of entries) {
    const name = camelCaseProperty(property);
    const known = typed.has(name);
    const value =
      values.length === 1
        ? stringLiteral(values[0])
        : `[${values.map(stringLiteral).join(", ")}]`;
    if (known && !values.some((item) => /!\s*important\s*$/i.test(item))) {
      close();
      lines.push(`${indent}${name}: ${value},`);
      continue;
    }
    if (!untyped) {
      lines.push(`${indent}...({`);
      untyped = true;
    }
    lines.push(
      `${indent}  ${known ? name : stringLiteral(property)}: ${value},`,
    );
  }
  close();
  return lines;
}

/** A `@keyframes`, `@font-face` or `@property` block as its call. */
function otherStatement(
  header: string,
  children: readonly CssItem[],
  describe: string,
): RawStatement {
  const fail = (detail: string): never => {
    throw new TemplateError(
      `${describe} cannot be written as a vanilla-extract stylesheet: ${detail}`,
    );
  };
  const declarationsOf = (items: readonly CssItem[]): Declaration[] =>
    items.map((item) =>
      item.type === "declaration"
        ? {
            property: item.property.startsWith("--")
              ? item.property
              : item.property.toLowerCase(),
            value: item.value,
          }
        : fail(`'${header}' holds something other than declarations`),
    );
  const keyframes = /^@keyframes\s+(\S+)$/.exec(header);
  if (keyframes !== null) {
    const lines = [`globalKeyframes(${stringLiteral(keyframes[1])}, {`];
    for (const step of children) {
      if (step.type !== "rule") {
        fail(`'${header}' holds something other than keyframes`);
        continue;
      }
      const key = step.selector.trim().replace(/\s+/g, " ");
      lines.push(
        `  ${/^[a-z]+$/.test(key) ? key : stringLiteral(key)}: {`,
        ...declarationLines(declarationsOf(step.children), "    ", describe),
        "  },",
      );
    }
    lines.push("});");
    return { kind: "raw", code: lines.join("\n"), uses: "globalKeyframes" };
  }
  if (header === "@font-face") {
    const declarations = declarationsOf(children);
    const family = declarations.find(
      ({ property }) => property === "font-family",
    );
    if (
      family === undefined ||
      !declarations.some(({ property }) => property === "src")
    ) {
      return fail("an '@font-face' block needs a font-family and a src");
    }
    return {
      kind: "raw",
      code: [
        `globalFontFace(${stringLiteral(family!.value)}, {`,
        ...declarationLines(
          declarations.filter(({ property }) => property !== "font-family"),
          "  ",
          describe,
          typedFontFaceDescriptors(),
        ),
        "});",
      ].join("\n"),
      uses: "globalFontFace",
    };
  }
  const property = /^@property\s+(--\S+)$/.exec(header);
  if (property !== null) {
    const values = new Map(
      declarationsOf(children).map(({ property: name, value }) => [
        name,
        value,
      ]),
    );
    const syntax = values.get("syntax")?.replace(/^(["'])([\s\S]*)\1$/, "$2");
    const inherits = values.get("inherits");
    const initialValue = values.get("initial-value");
    if (
      syntax === undefined ||
      (inherits !== "true" && inherits !== "false") ||
      (initialValue === undefined && syntax !== "*")
    ) {
      return fail(
        `'${header}' needs a syntax, an inherits of true or false, and an initial-value unless its syntax is '*'`,
      );
    }
    return {
      kind: "raw",
      code: [
        `createGlobalVar(${stringLiteral(property[1])}, {`,
        `  syntax: ${stringLiteral(syntax!)},`,
        `  inherits: ${inherits},`,
        ...(initialValue === undefined
          ? []
          : [`  initialValue: ${stringLiteral(initialValue)},`]),
        "});",
      ].join("\n"),
      uses: "createGlobalVar",
    };
  }
  return fail(`it has no form for '${header}'`);
}

/** A rule node as the lines of its style object's body. */
function nodeLines(
  node: RuleNode,
  plan: ModulePlan,
  indent: string,
  describe: string,
): string[] {
  const declarations = (rule: number): string[] =>
    declarationLines(plan.rules[rule].declarations, `${indent}  `, describe);
  const lines =
    node.main === undefined
      ? []
      : declarationLines(plan.rules[node.main].declarations, indent, describe);
  for (const [key, rule] of node.pseudos) {
    lines.push(`${indent}${key}: {`, ...declarations(rule), `${indent}},`);
  }
  if (node.selectors.size > 0) {
    lines.push(`${indent}selectors: {`);
    for (const [key, { computed, rule }] of node.selectors) {
      lines.push(
        `${indent}  ${computed ? `[${key}]` : key}: {`,
        ...declarationLines(
          plan.rules[rule].declarations,
          `${indent}    `,
          describe,
        ),
        `${indent}  },`,
      );
    }
    lines.push(`${indent}},`);
  }
  let open: ConditionType | undefined;
  for (const { condition, node: child } of node.conditions.values()) {
    const body = (inner: string): string[] =>
      nodeLines(child, plan, inner, describe);
    if (condition.type === "starting-style") {
      if (open !== undefined) lines.push(`${indent}},`);
      open = undefined;
      lines.push(
        `${indent}'@starting-style': {`,
        ...body(`${indent}  `),
        `${indent}},`,
      );
      continue;
    }
    if (open !== condition.type) {
      if (open !== undefined) lines.push(`${indent}},`);
      open = condition.type;
      lines.push(`${indent}'@${condition.type}': {`);
    }
    const key = selectorExpression(condition.parts, plan.names);
    lines.push(
      `${indent}  ${key.computed ? `[${key.expression}]` : key.expression}: {`,
      ...body(`${indent}    `),
      `${indent}  },`,
    );
  }
  if (open !== undefined) lines.push(`${indent}},`);
  return lines;
}

/** A planned module as TypeScript source. */
function printModule(plan: ModulePlan, describe: string): string {
  const uses = new Set<string>();
  const blocks: string[] = [];
  for (const statement of plan.statements) {
    if (statement.kind === "raw") {
      uses.add(statement.uses);
      blocks.push(statement.code);
      continue;
    }
    const body = nodeLines(statement.root, plan, "  ", describe);
    const argument = body.length === 0 ? "{}" : `{\n${body.join("\n")}\n}`;
    if (statement.kind === "style") {
      uses.add("style");
      blocks.push(
        `export const ${plan.names.get(statement.className!)} = style(${argument});`,
      );
    } else {
      uses.add("globalStyle");
      blocks.push(`globalStyle(${statement.selector}, ${argument});`);
    }
  }
  // One-line statements in a row (layers, empty styles) sit together.
  let source = "";
  blocks.forEach((block, index) => {
    const previous = blocks[index - 1];
    const together =
      previous !== undefined &&
      !block.includes("\n") &&
      !previous.includes("\n") &&
      block.split("(")[0].replace(/^export const \w+ = /, "") ===
        previous.split("(")[0].replace(/^export const \w+ = /, "");
    source += index === 0 ? block : `${together ? "\n" : "\n\n"}${block}`;
  });
  return `import { ${[...uses].sort().join(", ")} } from '${VANILLA_EXTRACT_PACKAGE}';\n\n${source}`;
}

/**
 * Writes a component's stylesheet as a vanilla-extract module.
 *
 * Each class the stylesheet's rules name is an exported `style()`, named by
 * {@link vanillaExtractExportNames}; a rule whose selector has that class in
 * its subject is a key of the style (`':hover'`, a `selectors` key, an
 * at-rule key), and another class in the selector is read from its export
 * (`.${cardLarge} &`). A rule with no class, or one that would sit out of
 * order inside its style, is a `globalStyle()` call. `@keyframes`,
 * `@font-face` and `@property` blocks become `globalKeyframes()`,
 * `globalFontFace()` and `createGlobalVar()` calls, and each cascade layer
 * a `globalLayer()` call ahead of the styles.
 *
 * vanilla-extract's build writes each at-rule's rules in one block after
 * the rules outside every at-rule. A rule that would then come out ahead of
 * an earlier one it can override is written inside `'@media': { all: ... }`
 * (a rule of a media query under `'all and <query>'`), which is always true
 * and adds no specificity, so the built CSS lets the same declarations win
 * as the flat stylesheet does.
 *
 * @param source - The component's stylesheet, flat: its rules as a tree,
 *   or CSS text.
 * @param context - The component's name, classes to export beside the
 *   ones the rules name, and which classes one element can carry together.
 * @returns The module's source, or `''` for an empty stylesheet.
 * @throws TemplateError For what a vanilla-extract module has no form for:
 *   an at-rule other than `@media`, `@supports`, `@container`, `@layer`,
 *   `@scope`, `@starting-style`, `@keyframes`, `@font-face` and `@property`,
 *   an at-rule directly inside its own kind, a nested rule, or two rules
 *   whose order no always-true at-rule keeps.
 *
 * @example
 * writeVanillaExtractModule('.button { color: red; }\n\n.button:hover { color: blue; }', { componentName: 'Button' });
 * // import { style } from '@vanilla-extract/css';
 * //
 * // export const button = style({
 * //   color: 'red',
 * //   ':hover': {
 * //     color: 'blue',
 * //   },
 * // });
 */
export function writeVanillaExtractModule(
  source: StylesheetSource,
  context: VanillaExtractContext,
): string {
  if (typeof source === "string" ? source.trim() === "" : source.length === 0) {
    return "";
  }
  const describe = `The stylesheet of '${context.componentName}'`;
  return printModule(planModule(source, describe, context), describe);
}

/**
 * The order a vanilla-extract build extracts a stylesheet's rules in: each
 * rule's place among the rules of the flat stylesheet, counting the rules
 * that hold a declaration.
 *
 * @param source - The component's stylesheet, flat: its rules as a tree,
 *   or CSS text.
 * @param describe - What the stylesheet is, for an error message.
 * @returns The places, in extraction order; `[0, 2, 1]` where the second
 *   rule sits inside an at-rule and the third outside one.
 */
export function vanillaExtractExtractionOrder(
  source: StylesheetSource,
  describe: string,
): number[] {
  return [...planModule(source, describe).order];
}
