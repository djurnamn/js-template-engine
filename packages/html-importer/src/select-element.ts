import selectorParser from "postcss-selector-parser";

import type { HtmlElement, HtmlNode } from "./html-tree";

/** One compound of a selector with the combinator that leads to it. */
interface Step {
  combinator: " " | ">";
  matches(element: HtmlElement): boolean;
}

function attributeOf(element: HtmlElement, name: string): string | undefined {
  return element.attributes.find((attribute) => attribute.name === name)?.value;
}

function compileSelector(selector: string): Step[] {
  const unsupported = (what: string): Error =>
    new Error(
      `The selector '${selector}' uses ${what}, which the importer does not read: it takes tags, ids, classes and attributes, joined by descendant and child combinators`,
    );
  const root = selectorParser().astSync(selector);
  if (root.nodes.length !== 1) {
    throw unsupported("a selector list");
  }
  const steps: Step[] = [];
  let tests: Array<(element: HtmlElement) => boolean> = [];
  let combinator: " " | ">" = " ";
  const close = (): void => {
    const compound = tests;
    steps.push({
      combinator,
      matches: (element) => compound.every((test) => test(element)),
    });
    tests = [];
  };
  for (const node of root.nodes[0].nodes) {
    switch (node.type) {
      case "tag": {
        const tag = node.value.toLowerCase();
        tests.push((element) => element.tag.toLowerCase() === tag);
        break;
      }
      case "universal":
        tests.push(() => true);
        break;
      case "id": {
        const id = node.value;
        tests.push((element) => attributeOf(element, "id") === id);
        break;
      }
      case "class": {
        const name = node.value;
        tests.push((element) =>
          (attributeOf(element, "class") ?? "").split(/\s+/).includes(name),
        );
        break;
      }
      case "attribute": {
        const { attribute, operator, value } = node;
        if (operator !== undefined && operator !== "=") {
          throw unsupported(`the attribute operator '${operator}'`);
        }
        tests.push((element) => {
          const found = attributeOf(element, attribute);
          return operator === undefined ? found !== undefined : found === value;
        });
        break;
      }
      case "combinator": {
        if (node.value !== " " && node.value !== ">") {
          throw unsupported(`the combinator '${node.value.trim()}'`);
        }
        close();
        combinator = node.value;
        break;
      }
      default:
        throw unsupported(`'${String(node)}'`);
    }
  }
  close();
  return steps;
}

function matchesAt(
  steps: Step[],
  index: number,
  element: HtmlElement,
  ancestors: HtmlElement[],
): boolean {
  if (!steps[index].matches(element)) {
    return false;
  }
  if (index === 0) {
    return true;
  }
  if (steps[index].combinator === ">") {
    const parent = ancestors[ancestors.length - 1];
    return (
      parent !== undefined &&
      matchesAt(steps, index - 1, parent, ancestors.slice(0, -1))
    );
  }
  return ancestors.some((ancestor, position) =>
    matchesAt(steps, index - 1, ancestor, ancestors.slice(0, position)),
  );
}

/**
 * Finds the elements a selector names, in document order.
 *
 * @param nodes - The nodes to search.
 * @param selector - A selector of tags, ids, classes and attributes, joined
 *   by descendant and child combinators.
 * @returns Every element the selector matches.
 * @throws When the selector uses anything else.
 *
 * @example
 * selectElements(parseHtml('<main><p class="note"></p></main>').nodes, 'main > .note');
 */
export function selectElements(
  nodes: HtmlNode[],
  selector: string,
): HtmlElement[] {
  const steps = compileSelector(selector);
  const found: HtmlElement[] = [];
  const visit = (children: HtmlNode[], ancestors: HtmlElement[]): void => {
    for (const child of children) {
      if (child.kind !== "element") {
        continue;
      }
      if (matchesAt(steps, steps.length - 1, child, ancestors)) {
        found.push(child);
      }
      visit(child.children, [...ancestors, child]);
    }
  };
  visit(nodes, []);
  return found;
}
