const IDENTIFIER = "[A-Za-z_$][\\w$]*";

/** One attribute as an annotation comment writes it. */
export interface WrittenAttribute {
  name: string;
  /** The value between the quotes, entities still encoded; absent for a bare name. */
  value?: string;
}

/**
 * A comment of the engine's html output, read: what the html target writes
 * where markup cannot carry a concept.
 */
export type EngineAnnotation =
  | { kind: "if"; condition: string }
  | { kind: "else-if"; condition: string }
  | { kind: "else" }
  | { kind: "end-if" }
  | { kind: "for"; item: string; index?: string; items: string; key?: string }
  | { kind: "end-for" }
  | {
      kind: "slot";
      name?: string;
      exposes?: Record<string, string>;
      scope?: string[];
    }
  | { kind: "end-slot" }
  | {
      kind: "component";
      tag: string;
      attributes: WrittenAttribute[];
      scope?: string[];
    }
  | { kind: "end-component" }
  | { kind: "tag"; expression: string; default: string }
  | { kind: "passthrough"; description: string }
  | { kind: "spread"; expression: string }
  | {
      kind: "conditional-attributes";
      condition: string;
      attributes: WrittenAttribute[];
    }
  | { kind: "property"; name: string; value: string }
  | { kind: "event"; name: string; modifiers?: string[]; handler: string };

/** The annotation kinds written before the element they describe. */
export const ELEMENT_ANNOTATION_KINDS: ReadonlySet<EngineAnnotation["kind"]> =
  new Set([
    "tag",
    "passthrough",
    "spread",
    "conditional-attributes",
    "property",
    "event",
  ]);

/**
 * What a passthrough root's comment says, for a component that routes no
 * attributes.
 */
export const PASSTHROUGH_ROOT_DESCRIPTION =
  "the consumer's other attributes, class and style apply here";

const ATTRIBUTE_LIST = /^(?:[^\s"=]+(?:="[^"]*")?)(?: [^\s"=]+(?:="[^"]*")?)*$/;

/**
 * Reads a list of attributes as an annotation writes it: `name="value"`
 * parts and bare names, separated by single spaces.
 *
 * @param text - The list.
 * @returns The attributes, or `undefined` when the text is no such list.
 */
export function readWrittenAttributes(
  text: string,
): WrittenAttribute[] | undefined {
  if (text === "") {
    return [];
  }
  if (!ATTRIBUTE_LIST.test(text)) {
    return undefined;
  }
  const attributes: WrittenAttribute[] = [];
  const part = /([^\s"=]+)(?:="([^"]*)")?/g;
  let match = part.exec(text);
  while (match !== null) {
    attributes.push(
      match[2] === undefined
        ? { name: match[1] }
        : { name: match[1], value: match[2] },
    );
    match = part.exec(text);
  }
  return attributes;
}

function readNames(list: string): string[] | undefined {
  const names = list.split(", ");
  return names.every((name) => new RegExp(`^${IDENTIFIER}$`).test(name))
    ? names
    : undefined;
}

function readExposes(list: string): Record<string, string> | undefined {
  const exposes: Record<string, string> = {};
  const entries = list.split(new RegExp(`, (?=${IDENTIFIER} = )`));
  for (const entry of entries) {
    const match = new RegExp(`^(${IDENTIFIER}) = (.+)$`, "s").exec(entry);
    if (match === null) {
      return undefined;
    }
    exposes[match[1]] = match[2];
  }
  return exposes;
}

function readConditionalAttributes(text: string): EngineAnnotation | undefined {
  // The condition may hold `: ` itself (a ternary), and so may a quoted
  // value. A split inside a quoted value leaves a quote behind, so the
  // rightmost split whose remainder is an attribute list is the real one.
  let split = text.lastIndexOf(": ");
  while (split > 0) {
    const attributes = readWrittenAttributes(text.slice(split + 2));
    if (attributes !== undefined && attributes.length > 0) {
      return {
        kind: "conditional-attributes",
        condition: text.slice(0, split),
        attributes,
      };
    }
    split = text.lastIndexOf(": ", split - 1);
  }
  if (text.endsWith(": ")) {
    return {
      kind: "conditional-attributes",
      condition: text.slice(0, -2),
      attributes: [],
    };
  }
  return undefined;
}

/**
 * Reads a comment as one of the annotations the engine's html output
 * writes.
 *
 * @param text - The comment's text, without the space the engine puts at
 *   each end and with its escapes undone.
 * @returns The annotation, or `undefined` for any other comment.
 *
 * @example
 * readEngineAnnotation('for: user, i in users (key: user.id)');
 * // { kind: 'for', item: 'user', index: 'i', items: 'users', key: 'user.id' }
 */
export function readEngineAnnotation(
  text: string,
): EngineAnnotation | undefined {
  if (text === "else") return { kind: "else" };
  if (text === "/if") return { kind: "end-if" };
  if (text === "/for") return { kind: "end-for" };
  if (text === "/slot") return { kind: "end-slot" };
  if (text === "/component") return { kind: "end-component" };
  if (text.startsWith("if: ")) {
    return { kind: "if", condition: text.slice(4) };
  }
  if (text.startsWith("else if: ")) {
    return { kind: "else-if", condition: text.slice(9) };
  }
  if (text.startsWith("for: ")) {
    const match = new RegExp(
      `^for: (${IDENTIFIER})(?:, (${IDENTIFIER}))? in (.+)$`,
      "s",
    ).exec(text);
    if (match === null) {
      return undefined;
    }
    const keyed = /^(.+) \(key: (.+)\)$/s.exec(match[3]);
    return {
      kind: "for",
      item: match[1],
      ...(match[2] === undefined ? {} : { index: match[2] }),
      items: keyed === null ? match[3] : keyed[1],
      ...(keyed === null ? {} : { key: keyed[2] }),
    };
  }
  if (
    text === "slot" ||
    text.startsWith("slot: ") ||
    text.startsWith("slot (")
  ) {
    const match = /^slot(?:: ([^\s(]+))?(?: \((exposes|scope:) (.+)\))?$/s.exec(
      text,
    );
    if (match === null) {
      return undefined;
    }
    const exposes = match[2] === "exposes" ? readExposes(match[3]) : undefined;
    const scope = match[2] === "scope:" ? readNames(match[3]) : undefined;
    if (
      match[2] !== undefined &&
      exposes === undefined &&
      scope === undefined
    ) {
      return undefined;
    }
    return {
      kind: "slot",
      ...(match[1] === undefined ? {} : { name: match[1] }),
      ...(exposes === undefined ? {} : { exposes }),
      ...(scope === undefined ? {} : { scope }),
    };
  }
  if (text.startsWith("component: ")) {
    const scoped = /^(.+) \(scope: ([^()]+)\)$/s.exec(text.slice(11));
    const scope = scoped === null ? undefined : readNames(scoped[2]);
    const body = scope === undefined ? text.slice(11) : scoped![1];
    const space = body.indexOf(" ");
    const tag = space === -1 ? body : body.slice(0, space);
    const attributes = readWrittenAttributes(
      space === -1 ? "" : body.slice(space + 1),
    );
    if (!/^[A-Z_$][\w$.]*$/.test(tag) || attributes === undefined) {
      return undefined;
    }
    return {
      kind: "component",
      tag,
      attributes,
      ...(scope === undefined ? {} : { scope }),
    };
  }
  if (text.startsWith("tag: ")) {
    const match = /^tag: (.+) \(default: ([^\s()]+)\)$/s.exec(text);
    return match === null
      ? undefined
      : { kind: "tag", expression: match[1], default: match[2] };
  }
  if (text.startsWith("passthrough: ")) {
    return { kind: "passthrough", description: text.slice(13) };
  }
  if (text.startsWith("spread: ")) {
    return { kind: "spread", expression: text.slice(8) };
  }
  if (text.startsWith("property ")) {
    const match = /^property ([^\s:]+): (.+)$/s.exec(text);
    return match === null
      ? undefined
      : { kind: "property", name: match[1], value: match[2] };
  }
  if (text.startsWith("on ")) {
    const match = /^on ([^\s:(]+)(?: \(([^()]*)\))?: (.+)$/s.exec(text);
    return match === null
      ? undefined
      : {
          kind: "event",
          name: match[1],
          ...(match[2] === undefined
            ? {}
            : { modifiers: match[2].split(", ") }),
          handler: match[3],
        };
  }
  if (text.startsWith("if ")) {
    return readConditionalAttributes(text.slice(3));
  }
  return undefined;
}

/** The attribute the engine marks a node with for a generated selector. */
export const GENERATED_NODE_ATTRIBUTE = "data-jte-node";

/**
 * The names a marker value can stand for: the value with each
 * `_<hexadecimal>_` run read as the character it escapes or as written,
 * since a name can hold the run itself.
 */
function markerNames(value: string): string[] {
  const names: string[] = [];
  const visit = (index: number, name: string): void => {
    if (names.length >= 64) {
      return;
    }
    if (index === value.length) {
      names.push(name);
      return;
    }
    const escape = /^_([0-9a-f]+)_/.exec(value.slice(index));
    if (escape !== null) {
      const codePoint = Number.parseInt(escape[1], 16);
      const character =
        codePoint <= 0x10ffff ? String.fromCodePoint(codePoint) : "";
      if (character !== "" && !/^[A-Za-z0-9_-]$/u.test(character)) {
        visit(index + escape[0].length, name + character);
      }
    }
    visit(index + 1, name + value[index]);
  };
  visit(0, "");
  return value === "Component" ? [...names, ""] : names;
}

/** A component's name in the form a conditional marker's attribute writes it. */
function attributeNameForm(name: string): string {
  let form = "";
  let previous = "";
  for (const character of name) {
    if (/^[A-Z]$/u.test(character)) {
      form += `${/^[a-z0-9]$/u.test(previous) ? "-" : ""}${character.toLowerCase()}`;
    } else if (/^[a-z0-9]$/u.test(character)) {
      form += character;
    } else {
      form += `_${(character.codePointAt(0) ?? 0).toString(16)}_`;
    }
    previous = character;
  }
  return form === "" ? "component" : form;
}

/**
 * Whether a conditional attribute is the marker the engine's output sets
 * under a conditional entry's condition to carry a rule no class of the
 * entry can: `data-jte-<component>-<n>="<Name>"`, where `<component>` is
 * the attribute form of the component's name and `<Name>` the name as a
 * node marker writes it. The two must name one component.
 *
 * @param name - The attribute's name.
 * @param value - The attribute's value, decoded.
 * @returns Whether the attribute is such a marker.
 *
 * @example
 * isConditionalMarker('data-jte-card-item-0', 'CardItem'); // true
 * isConditionalMarker('data-jte-card-item-0', 'Badge'); // false
 */
export function isConditionalMarker(name: string, value: string): boolean {
  const match = /^data-jte-([a-z0-9_-]+)-(?:0|[1-9]\d*)$/.exec(name);
  if (match === null || !/^[A-Za-z0-9_-]+$/.test(value)) {
    return false;
  }
  return markerNames(value).some(
    (candidate) => attributeNameForm(candidate) === match[1],
  );
}

/**
 * The tokens of a `data-jte-node` value: a passthrough root's marker joins
 * the consumer's before its own, separated by spaces.
 *
 * @param value - The attribute's value.
 * @returns Its tokens, in order.
 */
export function generatedNodeTokens(value: string): string[] {
  return value.split(/\s+/).filter((token) => token !== "");
}

/**
 * Undoes the escapes the engine writes into a comment so it cannot end
 * early.
 *
 * @param text - The comment's text as written.
 * @returns The text it stands for.
 */
export function unescapeComment(text: string): string {
  return text
    .replace(/--&gt;/g, "-->")
    .replace(/--!&gt;/g, "--!>")
    .replace(/&lt;!--/g, "<!--");
}
