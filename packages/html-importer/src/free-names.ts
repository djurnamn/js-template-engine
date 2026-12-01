import type { ComponentNode, TemplateNode } from "@js-template-engine/types";

/** Words an expression reads that are the language's or the platform's. */
const KNOWN_NAMES = new Set(
  (
    "true false null undefined NaN Infinity this typeof instanceof new in of " +
    "void delete await async function return if else const let var as " +
    "Array Boolean Date JSON Math Number Object String Symbol Map Set " +
    "Promise RegExp Error Intl BigInt parseInt parseFloat isNaN isFinite " +
    "globalThis window document console navigator event " +
    "HTMLElement HTMLInputElement HTMLButtonElement HTMLSelectElement " +
    "HTMLTextAreaElement Event KeyboardEvent MouseEvent"
  ).split(" "),
);

/** An expression with the content of its string literals taken out. */
function withoutStrings(expression: string): string {
  let result = "";
  let index = 0;
  while (index < expression.length) {
    const character = expression[index];
    if (character === '"' || character === "'") {
      index += 1;
      while (index < expression.length && expression[index] !== character) {
        index += expression[index] === "\\" ? 2 : 1;
      }
      index += 1;
      result += '""';
    } else if (character === "`") {
      // A template literal's placeholders are code; its text is not.
      index += 1;
      while (index < expression.length && expression[index] !== "`") {
        if (expression[index] === "\\") {
          index += 2;
        } else if (expression[index] === "$" && expression[index + 1] === "{") {
          let depth = 1;
          let end = index + 2;
          while (end < expression.length && depth > 0) {
            if (expression[end] === "{") depth += 1;
            if (expression[end] === "}") depth -= 1;
            end += 1;
          }
          result += ` (${withoutStrings(expression.slice(index + 2, end - 1))}) `;
          index = end;
        } else {
          index += 1;
        }
      }
      index += 1;
    } else {
      result += character;
      index += 1;
    }
  }
  return result;
}

/**
 * The names an expression reads from outside itself, as far as a scan
 * without a parser can tell: identifiers that are no member, no object key,
 * no arrow function's parameter and no word of the language.
 *
 * @param expression - The expression, as written.
 * @returns The names, each once, in order.
 *
 * @example
 * freeNamesOf("size === 'lg' ? styles.large : fallback"); // ['size', 'styles', 'fallback']
 */
export function freeNamesOf(expression: string): string[] {
  const code = withoutStrings(expression);
  const parameters = new Set<string>();
  for (const match of code.matchAll(
    /(?:\(([^()]*)\)|([A-Za-z_$][\w$]*))\s*=>/g,
  )) {
    for (const name of (match[1] ?? match[2] ?? "").matchAll(
      /[A-Za-z_$][\w$]*/g,
    )) {
      parameters.add(name[0]);
    }
  }
  const names: string[] = [];
  for (const match of code.matchAll(/[A-Za-z_$][\w$]*/g)) {
    const name = match[0];
    const before = code.slice(0, match.index).trimEnd();
    const after = code.slice((match.index ?? 0) + name.length).trimStart();
    const member = before.endsWith(".") && !before.endsWith("...");
    const key =
      after.startsWith(":") && (before.endsWith("{") || before.endsWith(","));
    if (
      member ||
      key ||
      /[\d.]$/.test(before.slice(-1)) ||
      KNOWN_NAMES.has(name) ||
      parameters.has(name) ||
      names.includes(name)
    ) {
      continue;
    }
    names.push(name);
  }
  return names;
}

/**
 * The names a component's expressions read that it does not declare: no
 * prop, declared id, derived value, loop variable or slot scope binding of
 * that name exists. Each is something a person declares, most often as a
 * prop.
 *
 * @param component - The component.
 * @returns The names, each once, in the order they are first read.
 */
export function undeclaredNamesOf(component: ComponentNode): string[] {
  const declared = new Set<string>([
    ...Object.keys(component.props ?? {}),
    ...Object.keys(component.ids ?? {}),
    ...Object.keys(component.derived ?? {}),
  ]);
  const read: string[] = [];
  const slots = new Set<string>();
  const add = (expression: unknown): void => {
    if (typeof expression !== "string") {
      return;
    }
    for (const name of freeNamesOf(expression)) {
      if (!read.includes(name)) {
        read.push(name);
      }
    }
  };
  const addBindings = (value: unknown): void => {
    if (Array.isArray(value)) {
      value.forEach(addBindings);
    } else if (typeof value === "object" && value !== null) {
      for (const [key, entry] of Object.entries(value)) {
        if (key === "$expression") {
          add(entry);
        } else {
          addBindings(entry);
        }
      }
    }
  };
  const visit = (nodes: TemplateNode[]): void => {
    for (const node of nodes) {
      switch (node.type) {
        case "text":
          add(node.expression);
          break;
        case "element":
          addBindings(node.tag);
          addBindings(node.attributes);
          for (const entry of node.conditionalAttributes ?? []) {
            add(entry.condition);
            addBindings(entry.attributes);
          }
          for (const variant of node.variants ?? []) {
            add("condition" in variant ? variant.condition : variant.prop);
          }
          for (const event of node.events ?? []) {
            add(event.handler);
          }
          for (const name of node.slotScope ?? []) {
            declared.add(name);
          }
          visit(node.children ?? []);
          for (const projected of Object.values(node.slots ?? {})) {
            if (Array.isArray(projected)) {
              visit(projected);
            } else {
              for (const name of projected.slotScope ?? []) {
                declared.add(name);
              }
              visit(projected.content);
            }
          }
          break;
        case "conditional":
          for (const branch of node.conditions) {
            add(branch.condition);
            visit(branch.children);
          }
          break;
        case "iteration":
          add(node.items);
          add(node.key);
          declared.add(node.item);
          if (node.index !== undefined) {
            declared.add(node.index);
          }
          visit(node.children);
          break;
        case "slot":
          if (node.name !== undefined) {
            slots.add(node.name);
          }
          for (const exposed of Object.values(node.exposes ?? {})) {
            add(typeof exposed === "string" ? exposed : exposed.value);
          }
          visit(node.fallback ?? []);
          break;
        case "fragment":
          visit(node.children);
          break;
        default:
          break;
      }
    }
  };
  for (const expression of Object.values(component.derived ?? {})) {
    add(expression);
  }
  visit(component.children);
  // A named slot is read by its name where a condition tests its presence.
  return read.filter((name) => !declared.has(name) && !slots.has(name));
}
