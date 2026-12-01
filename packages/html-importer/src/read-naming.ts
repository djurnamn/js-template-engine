import {
  applyCasing,
  process,
  resolveCasing,
  splitWords,
  type CaseName,
} from "@js-template-engine/core";
import { bem, type BemOptions } from "@js-template-engine/extension-bem";
import { suit, type SuitOptions } from "@js-template-engine/extension-suit";
import type {
  ClassEntry,
  ComponentNode,
  ElementNode,
  Extension,
  NodeNaming,
  TemplateNode,
} from "@js-template-engine/types";

import { parseHtml, type HtmlNode } from "./html-tree";
import { readClassValue } from "./placeholders";
import type { PendingEntry } from "./read-nodes";
import type { ReportedConvention } from "./report";

/** A naming convention to read classes with, with the options it is built with. */
export type ConventionChoice =
  | { convention: "bem"; options?: BemOptions }
  | { convention: "suit"; options?: SuitOptions };

/** A convention named alone, or with its options. */
export type ConventionOption = "bem" | "suit" | ConventionChoice;

/** What reading the names of a component gives. */
export interface NamingResult {
  /** The convention the classes were read with; absent when none explains any. */
  convention?: ReportedConvention;
  /** The extension that writes the names back as the input's classes. */
  extension?: Extension;
  /** Each element's base class, for the elements the convention names. */
  baseClasses: Map<ElementNode, string>;
}

type PartKind = "component" | "part" | "modifier" | "state";

/** The option key each convention cases a kind of name under. */
const CASING_KEYS: Record<"bem" | "suit", Record<PartKind, string>> = {
  bem: {
    component: "block",
    part: "element",
    modifier: "modifier",
    state: "state",
  },
  suit: {
    component: "componentName",
    part: "descendantName",
    modifier: "modifier",
    state: "state",
  },
};

const DEFAULT_CASES: Record<"bem" | "suit", Record<PartKind, CaseName>> = {
  bem: { component: "kebab", part: "kebab", modifier: "kebab", state: "kebab" },
  suit: {
    component: "pascal",
    part: "camel",
    modifier: "camel",
    state: "camel",
  },
};

const CASES_TO_TRY: CaseName[] = ["kebab", "camel", "pascal", "snake"];

const cased = (name: string, caseName: CaseName): string =>
  applyCasing(name, resolveCasing(caseName, "casing"));

/** What a candidate convention decides for one element. */
interface ElementPlan {
  naming?: NodeNaming | false;
  /** The class tokens the naming replaces. */
  explained: string[];
  /** The element's base class under the convention. */
  baseClass?: string;
  /**
   * The conditional attribute entries that add one modifier or state class
   * and nothing else, by index: each is a variant arm naming it.
   */
  arms?: Array<{ index: number; modifier?: string; state?: string }>;
}

/** One convention's reading of the whole component. */
interface Reading {
  name: "bem" | "suit";
  /** The options given, and the ones the reading needs beside them. */
  options: Record<string, unknown>;
  /** Only the options the reading needs beyond the defaults and the given. */
  required: Record<string, unknown>;
  plans: Map<ElementNode, ElementPlan>;
  namespaceInferred?: string;
}

/** Every element node of a tree, in document order, with whether it is a root. */
function elementsOf(
  nodes: TemplateNode[],
): Array<{ node: ElementNode; root: boolean }> {
  const found: Array<{ node: ElementNode; root: boolean }> = [];
  const visit = (children: TemplateNode[], root: boolean): void => {
    for (const child of children) {
      switch (child.type) {
        case "element":
          found.push({ node: child, root });
          visit(child.children ?? [], false);
          for (const projected of Object.values(child.slots ?? {})) {
            visit(
              Array.isArray(projected) ? projected : projected.content,
              false,
            );
          }
          break;
        case "conditional":
          child.conditions.forEach((branch) => visit(branch.children, root));
          break;
        case "iteration":
        case "fragment":
          visit(child.children, root);
          break;
        case "slot":
          visit(child.fallback ?? [], root);
          break;
        default:
          break;
      }
    }
  };
  visit(nodes, true);
  return found;
}

const isRendered = (node: ElementNode): boolean =>
  typeof node.tag !== "string" || /^[a-z]/.test(node.tag);

/** The static class names of an element, in order. */
export function staticClassesOf(node: ElementNode): string[] {
  const value = node.attributes?.class;
  if (typeof value === "string") {
    return value.split(/\s+/).filter(Boolean);
  }
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function withoutClasses(node: ElementNode, removed: string[]): void {
  const value = node.attributes?.class;
  if (node.attributes === undefined || value === undefined) {
    return;
  }
  const entries: ClassEntry[] = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/\s+/).filter(Boolean)
      : [value];
  const kept = entries.filter(
    (entry) => typeof entry !== "string" || !removed.includes(entry),
  );
  if (kept.length === 0) {
    delete node.attributes.class;
    if (Object.keys(node.attributes).length === 0) {
      delete node.attributes;
    }
  } else {
    node.attributes.class =
      kept.length === 1 && typeof kept[0] === "string" ? kept[0] : kept;
  }
}

/**
 * The abstract name a written name stands for under a case: the name in
 * camel case when the case writes that back exactly.
 */
function abstractName(written: string, caseName: CaseName): string | undefined {
  const camel = cased(written, "camel");
  if (camel !== "" && cased(camel, caseName) === written) {
    return camel;
  }
  return undefined;
}

/** The case that reads the most of a kind's written names back. */
function bestCase(
  names: string[],
  preferred: CaseName,
  fixed: boolean,
): CaseName {
  if (fixed) {
    return preferred;
  }
  let best = preferred;
  let bestCount = -1;
  for (const caseName of [
    preferred,
    ...CASES_TO_TRY.filter((entry) => entry !== preferred),
  ]) {
    const count = names.filter(
      (name) => abstractName(name, caseName) !== undefined,
    ).length;
    if (count > bestCount) {
      best = caseName;
      bestCount = count;
    }
  }
  return best;
}

interface ReadOptions {
  /** The component's name. */
  name: string;
  /** Whether the name was given, not derived from the root's class. */
  nameGiven: boolean;
}

function readWith(
  nodes: TemplateNode[],
  choice: ConventionChoice,
  fixed: boolean,
  { name, nameGiven }: ReadOptions,
): Reading | undefined {
  const convention = choice.convention;
  const given = (choice.options ?? {}) as Record<string, unknown>;
  const givenCasing = (given.casing ?? {}) as Record<string, unknown>;
  const partSeparator =
    convention === "bem" ? ((given.elementSeparator as string) ?? "__") : "-";
  const modifierSeparator =
    convention === "bem" ? ((given.modifierSeparator as string) ?? "--") : "--";
  const elements = elementsOf(nodes).filter(({ node }) => isRendered(node));
  const primary = elements.find(
    ({ node, root }) => root && staticClassesOf(node).length > 0,
  );
  if (primary === undefined) {
    return undefined;
  }
  const caseOf = (kind: PartKind): CaseName => {
    const configured = givenCasing[CASING_KEYS[convention][kind]];
    const caseName =
      typeof configured === "object" && configured !== null
        ? (configured as { case: CaseName }).case
        : (configured as CaseName | undefined);
    return caseName ?? DEFAULT_CASES[convention][kind];
  };
  const casingGiven = (kind: PartKind): boolean =>
    fixed || givenCasing[CASING_KEYS[convention][kind]] !== undefined;
  const allTokens = elements.flatMap(({ node }) => staticClassesOf(node));
  const isPartOf = (token: string, block: string): boolean => {
    if (!token.startsWith(`${block}${partSeparator}`)) {
      return false;
    }
    const rest = token.slice(block.length + partSeparator.length);
    return (
      rest !== "" &&
      !rest.includes(modifierSeparator) &&
      !rest.includes(partSeparator) &&
      // Under SUIT, `Button--large` continues the component with a hyphen too.
      !token.startsWith(`${block}${modifierSeparator}`)
    );
  };
  const isModifierOf = (token: string, base: string): boolean =>
    token.startsWith(`${base}${modifierSeparator}`) &&
    token.length > base.length + modifierSeparator.length;

  // The root's class that the most of the component's classes continue.
  let block: string | undefined;
  let blockScore = -1;
  for (const token of staticClassesOf(primary.node)) {
    if (token.includes(modifierSeparator)) {
      continue;
    }
    const score = allTokens.filter(
      (other) =>
        other === token ||
        isModifierOf(other, token) ||
        other.startsWith(`${token}${partSeparator}`),
    ).length;
    if (score > blockScore) {
      block = token;
      blockScore = score;
    }
  }
  if (block === undefined) {
    return undefined;
  }

  // How the component's name gives the block class.
  const required: Record<string, unknown> = {};
  const requiredCasing: Record<string, CaseName> = {};
  let namespace = given.namespace as string | undefined;
  let namespaceInferred: string | undefined;
  let componentNaming: string | undefined;
  const componentClass = (
    component: string,
    caseName: CaseName,
    space: string | undefined,
  ): string => {
    if (convention === "suit") {
      return `${space === undefined ? "" : `${cased(space, "camel")}-`}${cased(component, caseName)}`;
    }
    return space === undefined
      ? cased(component, caseName)
      : cased(`${space} ${component}`, caseName);
  };
  const componentCases = casingGiven("component")
    ? [caseOf("component")]
    : [
        caseOf("component"),
        ...CASES_TO_TRY.filter((entry) => entry !== caseOf("component")),
      ];
  let componentCase: CaseName | undefined;
  const tryComponent = (
    component: string,
    space: string | undefined,
  ): boolean => {
    for (const caseName of componentCases) {
      if (componentClass(component, caseName, space) === block) {
        componentCase = caseName;
        return true;
      }
    }
    return false;
  };
  if (!tryComponent(name, namespace)) {
    // A namespace in front of the name, when the name is known.
    let found = false;
    if (nameGiven && namespace === undefined && !fixed) {
      const blockWords = splitWords(block).map((word) => word.toLowerCase());
      const nameWords = splitWords(name).map((word) => word.toLowerCase());
      const lead = blockWords.length - nameWords.length;
      if (
        lead > 0 &&
        nameWords.every((word, index) => blockWords[lead + index] === word)
      ) {
        const candidate = blockWords.slice(0, lead).join("-");
        if (tryComponent(name, candidate)) {
          namespace = candidate;
          namespaceInferred = candidate;
          required.namespace = candidate;
          found = true;
        }
      }
    }
    if (!found) {
      // The block is a name of its own, set on the root.
      const words = splitWords(block);
      const spaceWords = namespace === undefined ? [] : splitWords(namespace);
      const own =
        spaceWords.length > 0 &&
        spaceWords.every(
          (word, index) => words[index]?.toLowerCase() === word.toLowerCase(),
        )
          ? words.slice(spaceWords.length)
          : words;
      const component = cased(own.join(" "), "pascal");
      if (component === "" || !tryComponent(component, namespace)) {
        return undefined;
      }
      componentNaming = component;
    }
  }
  if (componentCase !== undefined && componentCase !== caseOf("component")) {
    requiredCasing[CASING_KEYS[convention].component] = componentCase;
  }

  // States as classes of their own: SUIT's form, and BEM's by option.
  const statePrefix =
    convention === "suit"
      ? "is-"
      : given.state === "class"
        ? ((given.statePrefix as string) ?? "is-")
        : given.state === undefined && !fixed
          ? "is-"
          : undefined;

  // The written names of each kind, to find the case they are written in.
  const written: Record<Exclude<PartKind, "component">, string[]> = {
    part: [],
    modifier: [],
    state: [],
  };
  const baseOf = (
    node: ElementNode,
    root: boolean,
  ): { base: string; part?: string } | undefined => {
    const tokens = staticClassesOf(node);
    if (root && tokens.includes(block!)) {
      return { base: block! };
    }
    const part = tokens.find((token) => isPartOf(token, block!));
    return part === undefined
      ? undefined
      : {
          base: part,
          part: part.slice(block!.length + partSeparator.length),
        };
  };
  for (const { node, root } of elements) {
    const base = baseOf(node, root);
    if (base === undefined) {
      continue;
    }
    if (base.part !== undefined) {
      written.part.push(base.part);
    }
    for (const token of staticClassesOf(node)) {
      if (isModifierOf(token, base.base)) {
        written.modifier.push(
          token.slice(base.base.length + modifierSeparator.length),
        );
      } else if (statePrefix !== undefined && token.startsWith(statePrefix)) {
        written.state.push(token.slice(statePrefix.length));
      }
    }
  }
  const cases = {
    part: bestCase(written.part, caseOf("part"), casingGiven("part")),
    modifier: bestCase(
      written.modifier,
      caseOf("modifier"),
      casingGiven("modifier"),
    ),
    state: bestCase(written.state, caseOf("state"), casingGiven("state")),
  };
  for (const kind of ["part", "modifier", "state"] as const) {
    if (cases[kind] !== caseOf(kind) && written[kind].length > 0) {
      requiredCasing[CASING_KEYS[convention][kind]] = cases[kind];
    }
  }

  const plans = new Map<ElementNode, ElementPlan>();
  let usesStateClass = false;
  for (const { node, root } of elements) {
    const base = baseOf(node, root);
    if (base === undefined) {
      continue;
    }
    const naming: NodeNaming = {};
    const explained: string[] = [base.base];
    if (base.part !== undefined) {
      const part = abstractName(base.part, cases.part);
      if (part === undefined) {
        continue;
      }
      naming.part = part;
    } else if (componentNaming !== undefined) {
      naming.component = componentNaming;
    }
    for (const token of staticClassesOf(node)) {
      if (token === base.base) {
        continue;
      }
      if (isModifierOf(token, base.base)) {
        const modifier = abstractName(
          token.slice(base.base.length + modifierSeparator.length),
          cases.modifier,
        );
        if (modifier !== undefined) {
          (naming.modifiers ??= []).push(modifier);
          explained.push(token);
        }
      } else if (statePrefix !== undefined && token.startsWith(statePrefix)) {
        const state = abstractName(
          token.slice(statePrefix.length),
          cases.state,
        );
        if (state !== undefined) {
          (naming.states ??= []).push(state);
          explained.push(token);
          usesStateClass = true;
        }
      }
    }
    // A conditional class that is a modifier or a state of the node is a
    // variant arm naming it.
    const arms: NonNullable<ElementPlan["arms"]> = [];
    (node.conditionalAttributes ?? []).forEach((entry, index) => {
      const keys = Object.keys(entry.attributes).filter(
        (key) => entry.attributes[key] !== undefined,
      );
      const value = entry.attributes.class;
      if (
        typeof value !== "string" ||
        /\s/.test(value.trim()) ||
        keys.some((key) => key !== "class" && key !== "style")
      ) {
        return;
      }
      const token = value.trim();
      if (isModifierOf(token, base.base)) {
        const modifier = abstractName(
          token.slice(base.base.length + modifierSeparator.length),
          cases.modifier,
        );
        if (modifier !== undefined) {
          arms.push({ index, modifier });
        }
      } else if (statePrefix !== undefined && token.startsWith(statePrefix)) {
        const state = abstractName(
          token.slice(statePrefix.length),
          cases.state,
        );
        if (state !== undefined) {
          arms.push({ index, state });
          usesStateClass = true;
        }
      }
    });
    plans.set(node, {
      naming,
      explained,
      baseClass: base.base,
      ...(arms.length === 0 ? {} : { arms }),
    });
  }
  if (plans.size === 0) {
    return undefined;
  }
  if (convention === "bem" && usesStateClass && given.state !== "class") {
    required.state = "class";
  }
  if (Object.keys(requiredCasing).length > 0) {
    required.casing = requiredCasing;
  }
  // A root the convention does not name would be named as the component
  // by the root rule; it says it has no name.
  for (const { node, root } of elements) {
    if (root && !plans.has(node)) {
      plans.set(node, { naming: false, explained: [] });
    }
  }
  return {
    name: convention,
    options: {
      ...given,
      ...required,
      ...(required.casing === undefined
        ? {}
        : { casing: { ...givenCasing, ...requiredCasing } }),
    },
    required,
    plans,
    namespaceInferred,
  };
}

function extensionOf(reading: Reading): Extension {
  return reading.name === "bem"
    ? bem(reading.options as BemOptions)
    : suit(reading.options as SuitOptions);
}

/** Applies a reading's plans to a tree, changing it. */
function applyPlans(
  plans: Map<ElementNode, ElementPlan>,
  counterpart?: Map<ElementNode, ElementNode>,
): void {
  const named = [...plans.values()].filter(
    (plan) => plan.naming !== false && plan.naming !== undefined,
  );
  const partNamed = named.some(
    (plan) => (plan.naming as NodeNaming).part !== undefined,
  );
  for (const [original, plan] of plans) {
    const node = counterpart?.get(original) ?? original;
    if (plan.naming === undefined) {
      continue;
    }
    if (plan.naming === false) {
      // Nothing is named, so no root is named by the root rule.
      if (named.length > 0) {
        node.naming = false;
      }
      continue;
    }
    withoutClasses(node, plan.explained);
    if (plan.arms !== undefined && plan.arms.length > 0) {
      const entries = node.conditionalAttributes ?? [];
      const converted = new Set(plan.arms.map((arm) => arm.index));
      node.variants = [
        ...(node.variants ?? []),
        ...plan.arms.map((arm) => ({
          condition: entries[arm.index].condition,
          ...(arm.modifier === undefined ? {} : { modifier: arm.modifier }),
          ...(arm.state === undefined ? {} : { state: arm.state }),
          ...(entries[arm.index].attributes.style === undefined
            ? {}
            : { style: entries[arm.index].attributes.style }),
        })),
      ] as ElementNode["variants"];
      const kept = entries.filter((_, index) => !converted.has(index));
      if (kept.length === 0) {
        delete node.conditionalAttributes;
      } else {
        node.conditionalAttributes = kept;
      }
    }
    // The root is the component without saying so once a part is named.
    if (Object.keys(plan.naming).length > 0 || !partNamed) {
      node.naming = plan.naming;
    }
  }
}

/** The class tokens of each element of rendered HTML, in document order. */
function renderedClasses(nodes: HtmlNode[]): string[][] {
  const found: string[][] = [];
  const visit = (children: HtmlNode[]): void => {
    for (const child of children) {
      if (child.kind !== "element") {
        continue;
      }
      if (child.tag === "style" || child.tag === "link") {
        continue;
      }
      const value =
        child.attributes.find((attribute) => attribute.name === "class")
          ?.value ?? "";
      found.push(
        readClassValue(value, true).filter(
          (entry): entry is string => typeof entry === "string",
        ),
      );
      visit(child.children);
    }
  };
  visit(nodes);
  return found;
}

/**
 * Renders a reading with the real extension and takes back every plan
 * whose element does not come out with the input's classes.
 *
 * @returns Whether the reading could be rendered at all.
 */
function verify(
  component: ComponentNode,
  reading: Reading,
  entries: PendingEntry[],
): boolean {
  const originals = elementsOf(component.children).filter(({ node }) =>
    isRendered(node),
  );
  const expected = originals.map(({ node }) => staticClassesOf(node));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const copy = structuredClone(component);
    const copies = elementsOf(copy.children).filter(({ node }) =>
      isRendered(node),
    );
    const counterpart = new Map(
      originals.map(({ node }, index) => [node, copies[index].node]),
    );
    applyPlans(reading.plans, counterpart);
    let rendered: string[][];
    let renderedHtml: string;
    try {
      const { files } = process(copy, { extensions: [extensionOf(reading)] });
      renderedHtml = files[0].content;
      rendered = renderedClasses(parseHtml(renderedHtml).nodes);
    } catch (error) {
      entries.push({
        kind: "left",
        topic: "naming",
        message: `The names read with ${reading.name} could not be checked by rendering (${error instanceof Error ? error.message.split("\n")[0] : String(error)}), so every class is kept as written`,
      });
      return false;
    }
    if (rendered.length !== expected.length) {
      return false;
    }
    let mismatched = false;
    originals.forEach(({ node, root }, index) => {
      const same =
        rendered[index].length === expected[index].length &&
        expected[index].every((token) => rendered[index].includes(token));
      const plan = reading.plans.get(node);
      if (same || plan === undefined) {
        return;
      }
      mismatched = true;
      if (plan.naming === false || !root) {
        reading.plans.delete(node);
      } else {
        reading.plans.set(node, { naming: false, explained: [] });
      }
    });
    if (mismatched) {
      continue;
    }
    // Beyond the classes of each element, the named template renders the
    // markup the classes as written do, class order aside.
    let literal: string;
    try {
      literal = process(structuredClone(component)).files[0].content;
    } catch {
      return true;
    }
    if (comparableMarkup(literal) === comparableMarkup(renderedHtml)) {
      return true;
    }
    const withArms = [...reading.plans.values()].filter(
      (plan) => plan.arms !== undefined,
    );
    if (withArms.length === 0) {
      return false;
    }
    for (const plan of withArms) {
      delete plan.arms;
    }
  }
  return false;
}

/** Markup with the class names of every `class` attribute in one order. */
function comparableMarkup(html: string): string {
  return html
    .replace(/^<style>[\s\S]*?<\/style>\n\n/, "")
    .replace(/class="([^"]*)"/g, (_, value: string) =>
      /\{\{/.test(value)
        ? `class="${value}"`
        : `class="${value.split(/\s+/).sort().join(" ")}"`,
    );
}

const explainedCount = (reading: Reading): number =>
  [...reading.plans.values()].reduce(
    (count, plan) => count + plan.explained.length,
    0,
  );

/**
 * Reads a component's class names back into `naming`: the root's class as
 * the component, a class continuing it as a part, a modifier or a state.
 * Each convention offered is tried, checked by rendering the named
 * template with the real extension, and the one explaining the most class
 * tokens is written onto the nodes. A class no convention explains stays a
 * literal class.
 *
 * @param component - The component, whose nodes are changed in place.
 * @param choices - The conventions to try, in order.
 * @param options - The component's name and whether it was given.
 * @param entries - The report entries, which gain what was read.
 * @returns The convention used and the extension that writes the names
 *   back; no convention when none explains a class.
 */
export function readNaming(
  component: ComponentNode,
  choices: ConventionOption[],
  options: ReadOptions & { fixed: boolean },
  entries: PendingEntry[],
): NamingResult {
  const elements = elementsOf(component.children).filter(({ node }) =>
    isRendered(node),
  );
  const total = elements.reduce(
    (count, { node }) => count + staticClassesOf(node).length,
    0,
  );
  const readings: Reading[] = [];
  for (const choice of choices) {
    const reading = readWith(
      component.children,
      typeof choice === "string" ? { convention: choice } : choice,
      options.fixed,
      options,
    );
    if (reading !== undefined && verify(component, reading, entries)) {
      readings.push(reading);
    }
  }
  const best = readings
    .filter((reading) => explainedCount(reading) > 0)
    .sort(
      (left, right) =>
        explainedCount(right) - explainedCount(left) ||
        Object.keys(left.required).length - Object.keys(right.required).length,
    )[0];
  if (best === undefined) {
    if (total > 0) {
      entries.push({
        kind: "inferred",
        topic: "naming",
        message:
          "No naming convention explains the classes, so each is kept as a literal class and no node is named",
      });
    }
    return { baseClasses: new Map() };
  }
  const explained = explainedCount(best);
  const convention: ReportedConvention = {
    name: best.name,
    options: Object.fromEntries(
      Object.entries(best.options).filter(
        ([key, value]) => value !== undefined && key !== "sources",
      ),
    ),
    required: best.required,
    explained,
    total,
    chosen: choices.length > 1,
  };
  const baseClasses = new Map<ElementNode, string>();
  // What stays literal is reported before the classes are taken off.
  const blockLike = new Set(
    elements
      .flatMap(({ node }) => staticClassesOf(node))
      .flatMap((token) => {
        const cut = Math.min(
          ...["__", "--"]
            .map((separator) => token.indexOf(separator))
            .filter((index) => index > 0),
        );
        return Number.isFinite(cut) ? [token.slice(0, cut)] : [];
      }),
  );
  for (const { node } of elements) {
    const plan = best.plans.get(node);
    if (plan?.baseClass !== undefined) {
      baseClasses.set(node, plan.baseClass);
    }
    for (const token of staticClassesOf(node)) {
      if (plan?.explained.includes(token)) {
        continue;
      }
      const ownBase = plan?.baseClass;
      const foreign =
        blockLike.has(token) ||
        [...blockLike].some(
          (name) =>
            name !== ownBase &&
            (token.startsWith(`${name}__`) || token.startsWith(`${name}--`)),
        );
      entries.push(
        foreign && !(ownBase !== undefined && token.startsWith(ownBase))
          ? {
              kind: "left",
              topic: "naming",
              node,
              message: `The class '${token}' looks like another component's and is kept as a literal class. If that component is in the kit, replace the element with a reference to it`,
            }
          : {
              kind: "inferred",
              topic: "naming",
              node,
              message: `The class '${token}' is not a name the convention writes and is kept as a literal class`,
            },
      );
    }
  }
  applyPlans(best.plans);
  if (best.namespaceInferred !== undefined) {
    entries.push({
      kind: "guessed",
      topic: "naming",
      message: `The root's class is the component's name behind '${best.namespaceInferred}', read as the namespace of the kit`,
    });
  }
  if (Object.keys(best.required).length > 0) {
    entries.push({
      kind: "left",
      topic: "naming",
      message: `The classes are written back only with these options: ${JSON.stringify(best.required)}. Set them where the build creates the ${best.name} extension`,
    });
  }
  return { convention, extension: extensionOf(best), baseClasses };
}
