import {
  componentClassesOf,
  isStylingExtension,
  namedClassesOf,
  normalizeTemplate,
  type ElementClasses,
  type ElementNamedClasses,
  type RuleAddress,
} from "@js-template-engine/core";
import type { Extension, Template } from "@js-template-engine/types";
import selectorParser from "postcss-selector-parser";

import { lineSuffix, type StylesheetRule } from "./parse-stylesheet";

/**
 * What a class of the stylesheet's styling is in the build's: the selector
 * the build writes at each place the stylesheet's styling gives the class,
 * `undefined` where the build gives that place no class.
 */
interface ClassSpelling {
  /** The component whose node carries the class. */
  component: string;
  targets: (string | undefined)[];
  /**
   * Whether the two builds name some place of the class in ways that
   * cannot be paired, so its counterpart is not known.
   */
  unsure?: boolean;
}

/** A rule address of several parts and what the build writes in its place. */
interface CompoundSpelling {
  component: string;
  /** The simple selectors of the address, `[':where(.Card)', '.is-open']`. */
  parts: readonly string[];
  /** The build's selector for the same place, when it gives one. */
  target: string | undefined;
}

/**
 * How the classes a component's nodes carry in the stylesheet's styling
 * pair with those the build gives the same places.
 */
export interface Spelling {
  classes: Map<string, ClassSpelling>;
  compounds: CompoundSpelling[];
  /**
   * For a build that names nothing: the base class of an element whose
   * first class is a literal one, with that class's selector, which the
   * element's own rules are written under there.
   */
  positional: Map<string, string>;
}

/**
 * Adds a pair: the class and the build's selector for the same place,
 * `undefined` where the build gives that place no class, `null` where the
 * two builds name the place in ways that cannot be told apart.
 */
function addClass(
  spelling: Spelling,
  component: string,
  className: string,
  target: string | undefined | null,
): void {
  let found = spelling.classes.get(className);
  if (found === undefined) {
    found = { component, targets: [] };
    spelling.classes.set(className, found);
  }
  if (target === null) {
    found.unsure = true;
    return;
  }
  if (!found.targets.includes(target)) {
    found.targets.push(target);
  }
}

/**
 * Pairs the classes one element always carries in the two builds: a
 * class both give is itself; the classes of the element's name pair by
 * what they name (its base class, and each modifier and state by its
 * name), never by their place in the list. A class the build gives no
 * counterpart has none, and the classes of a name one of the builds
 * cannot read pair with nothing certain.
 */
function pairElement(
  spelling: Spelling,
  component: string,
  source: ElementClasses,
  target: ElementClasses | undefined,
  sourceName: ElementNamedClasses | null | undefined,
  targetName: ElementNamedClasses | null | undefined,
): void {
  const targetClasses = target?.selectorClasses ?? [];
  const named = new Set(
    (sourceName?.classes ?? []).map(({ className }) => className),
  );
  for (const className of source.selectorClasses) {
    if (targetClasses.includes(className)) {
      addClass(spelling, component, className, classSelector(className));
    } else if (!named.has(className)) {
      addClass(
        spelling,
        component,
        className,
        sourceName === null ? null : undefined,
      );
    }
  }
  for (const { className, role, name } of sourceName?.classes ?? []) {
    if (targetClasses.includes(className)) {
      continue;
    }
    if (targetName === null) {
      addClass(spelling, component, className, null);
      continue;
    }
    const counterpart = targetName?.classes.find(
      (other) => other.role === role && other.name === name,
    );
    addClass(
      spelling,
      component,
      className,
      counterpart === undefined
        ? undefined
        : classSelector(counterpart.className),
    );
  }
  // A build that names nothing gives the element its first literal class,
  // when it has one, as the class its own rules are written under.
  const base = sourceName?.classes.find(({ role }) => role === "base");
  const anchor = source.selectorClasses[0];
  if (
    targetName === undefined &&
    base !== undefined &&
    anchor !== undefined &&
    anchor !== base.className &&
    targetClasses[0] === anchor
  ) {
    spelling.positional.set(base.className, classSelector(anchor));
  }
}

/**
 * Pairs two class lists of one arm or entry beside its rule address: a
 * class both give is itself, and the build gives none for the others.
 */
function pairLiterals(
  spelling: Spelling,
  component: string,
  source: readonly string[],
  target: readonly string[],
): void {
  for (const className of source) {
    addClass(
      spelling,
      component,
      className,
      target.includes(className) ? classSelector(className) : undefined,
    );
  }
}

/**
 * Pairs the rule address of an arm or an entry: the arm is the same in
 * both builds, so an address of one class maps that class to the build's
 * selector, one of several parts is matched as a compound, and a class of
 * such a compound that is not the element's own (a state's `is-open`) maps
 * alone to the build's selector, or to itself where the build gives it too.
 * For another component, only what names that component is paired: a
 * class beginning with the element's base class, and a compound holding
 * one; a state's class shared by every component, such as `is-open`, is
 * left as written.
 */
function pairAddress(
  spelling: Spelling,
  component: string,
  element: ElementClasses,
  source: RuleAddress,
  target: RuleAddress | undefined,
  scope: ((className: string) => boolean) | undefined,
): void {
  const targetSelector =
    target === undefined
      ? undefined
      : target.parts.length === 1
        ? classSelector(target.classes[0])
        : target.selector;
  if (source.parts.length === 1) {
    if (scope === undefined || scope(source.classes[0])) {
      addClass(spelling, component, source.classes[0], targetSelector);
    }
    return;
  }
  if (scope !== undefined) {
    if (source.classes.some(scope)) {
      spelling.compounds.push({
        component,
        parts: source.parts,
        target: targetSelector,
      });
    }
    return;
  }
  spelling.compounds.push({
    component,
    parts: source.parts,
    target: targetSelector,
  });
  for (const className of source.classes) {
    if (element.selectorClasses.includes(className)) {
      continue;
    }
    addClass(
      spelling,
      component,
      className,
      target?.classes.includes(className) === true
        ? classSelector(className)
        : targetSelector,
    );
  }
}

/**
 * Reads how one component's classes in the stylesheet's styling pair with
 * the build's, element by element in document order: the classes are the
 * engine's answer for both extension sets, never worked out from the text.
 *
 * Read for another component than the stylesheet's own (`foreign`), only
 * the classes that name that component are paired: its base, part,
 * modifier and state classes that begin with the element's base class,
 * and the rule addresses holding one. A class every component may carry,
 * such as a state's `is-open`, stays as the stylesheet writes it.
 *
 * @param spelling - Where the pairs are added.
 * @param template - The component's template.
 * @param componentName - The component's name.
 * @param writtenFor - The extensions of the stylesheet's styling.
 * @param extensions - The build's extensions.
 * @param foreign - Whether the component is another than the stylesheet's.
 */
export function addSpelling(
  spelling: Spelling,
  template: Template,
  componentName: string,
  writtenFor: Extension[],
  extensions: Extension[],
  foreign = false,
): void {
  const component = normalizeTemplate(template, componentName);
  const source = componentClassesOf(component, writtenFor);
  const target = componentClassesOf(component, extensions);
  const sourceNames = namedClassesOf(component, writtenFor);
  const targetNames = namedClassesOf(component, extensions);
  source.forEach((element, index) => {
    const other = target[index];
    const sourceName = sourceNames[index];
    const base = sourceName?.classes.find(({ role }) => role === "base");
    const scope = foreign
      ? (className: string): boolean =>
          base !== undefined && className.startsWith(base.className)
      : undefined;
    if (foreign) {
      if (base === undefined) {
        return;
      }
      const scoped = emptySpelling();
      pairElement(
        scoped,
        component.name,
        element,
        other,
        sourceName,
        targetNames[index],
      );
      for (const [className, found] of scoped.classes) {
        if (scope?.(className) === true) {
          for (const pairedWith of found.targets) {
            addClass(spelling, component.name, className, pairedWith);
          }
          if (found.unsure === true) {
            addClass(spelling, component.name, className, null);
          }
        }
      }
    } else {
      pairElement(
        spelling,
        component.name,
        element,
        other,
        sourceName,
        targetNames[index],
      );
    }
    element.arms.forEach((arm, armIndex) => {
      const otherArm = other?.arms[armIndex];
      if (arm.rule !== undefined) {
        pairAddress(
          spelling,
          component.name,
          element,
          arm.rule,
          otherArm?.rule,
          scope,
        );
      }
      if (!foreign) {
        const addressed = new Set(arm.rule?.classes ?? []);
        pairLiterals(
          spelling,
          component.name,
          arm.selectorClasses.filter((name) => !addressed.has(name)),
          otherArm?.selectorClasses ?? [],
        );
      }
    });
    if (foreign) {
      return;
    }
    element.conditional.forEach((entry, entryIndex) => {
      const otherEntry = other?.conditional[entryIndex];
      const addressed = new Set(entry.rule?.classes ?? []);
      if (entry.rule !== undefined) {
        pairAddress(
          spelling,
          component.name,
          element,
          entry.rule,
          otherEntry?.rule,
          undefined,
        );
      }
      pairLiterals(
        spelling,
        component.name,
        entry.classes.filter((name) => !addressed.has(name)),
        otherEntry?.classes ?? [],
      );
    });
  });
}

/** An empty {@link Spelling}. */
export function emptySpelling(): Spelling {
  return { classes: new Map(), compounds: [], positional: new Map() };
}

/** Whether a class is the same in both stylings. */
export function keepsItsName(
  spelling: ClassSpelling,
  className: string,
): boolean {
  return (
    spelling.unsure !== true &&
    spelling.targets.length === 1 &&
    spelling.targets[0] === classSelector(className)
  );
}

/**
 * What a spelling says of the two stylings as a whole: `same` when every
 * class and address is spelled alike, `unnamed` when the build gives no
 * other class for any of them, only none for some (a styling with no
 * naming convention), and `renamed` otherwise.
 */
export function spellingKind(
  spelling: Spelling,
): "same" | "unnamed" | "renamed" {
  let missing = false;
  for (const [className, found] of spelling.classes) {
    if (keepsItsName(found, className)) {
      continue;
    }
    if (
      found.unsure !== true &&
      found.targets.every((target) => target === undefined)
    ) {
      missing = true;
      continue;
    }
    return "renamed";
  }
  for (const compound of spelling.compounds) {
    if (compound.target === undefined) {
      missing = true;
    } else if (compound.target !== compound.parts.join("")) {
      return "renamed";
    }
  }
  return missing ? "unnamed" : "same";
}

/** A class of the stylesheet's styling that cannot be written in the build's. */
export interface SpellingProblem {
  /** The class or the compound, as the stylesheet writes it. */
  written: string;
  component: string;
  /** The build's selectors for it, at the places it gives one. */
  targets: string[];
  /** Whether the build gives some place of the class no class at all. */
  missing: boolean;
  /**
   * Whether the two stylings name some place of the class in ways that
   * cannot be paired.
   */
  unsure?: boolean;
  /**
   * A class of the build's that it cannot write into a selector, which the
   * class would be re-spelled as.
   */
  unwritable?: string;
}

/**
 * What a class of the stylesheet's styling is in the build's, as a
 * problem when it cannot be written there.
 *
 * @param className - The class.
 * @param spelled - Its spelling.
 * @returns The single selector the build writes for it, or the problem.
 */
export function spellingOf(
  className: string,
  spelled: ClassSpelling,
): string | SpellingProblem {
  const targets = spelled.targets.filter(
    (target): target is string => target !== undefined,
  );
  if (
    spelled.unsure !== true &&
    targets.length === 1 &&
    spelled.targets.length === 1
  ) {
    return targets[0];
  }
  return {
    written: `.${className}`,
    component: spelled.component,
    targets,
    missing: targets.length < spelled.targets.length,
    ...(spelled.unsure === true ? { unsure: true } : {}),
  };
}

/** The class names a selector holds, inside pseudo-classes too. */
export function classesOfSelector(selector: string): string[] {
  const names: string[] = [];
  selectorParser((root) => {
    root.walkClasses((node) => {
      names.push(node.value);
    });
  }).processSync(selector);
  return names;
}

/** How a simple selector compares with the part of a rule address. */
function partText(node: selectorParser.Node): string {
  return node.type === "class"
    ? `.${node.value}`
    : String(node).replace(/\s+/g, "");
}

/**
 * The selector of one class, its name escaped where CSS needs it
 * (`.w-1\\/2`), so it parses back to the same class.
 *
 * @param className - The class.
 * @returns The selector.
 */
export function classSelector(className: string): string {
  const node = selectorParser.className({ value: "" });
  // Set after construction, the parser writes the name escaped.
  node.value = className;
  return String(node);
}

/**
 * The simple selectors of a selector the build writes, as nodes to put in
 * a rule's place. `undefined` for a selector that does not parse, such as
 * a compound holding a class the build writes as it stands and that needs
 * escaping.
 */
function nodesOf(selector: string): selectorParser.Node[] | undefined {
  try {
    const first = selectorParser().astSync(selector).first;
    return first.nodes.map((node) => {
      const copy = node.clone();
      copy.spaces = { before: "", after: "" };
      return copy;
    });
  } catch {
    return undefined;
  }
}

/**
 * Re-spells one selector from the stylesheet's styling into the build's:
 * in each compound, a rule address of several parts first, then each class,
 * inside `:is()`, `:not()`, `:where()` and `:has()` too. A class the
 * stylesheet's styling gives no node stays as written.
 *
 * @param selector - One complex selector.
 * @param lookup - The spelling of a class, when the stylesheet's styling
 *   gives some node of the kit that class.
 * @param compounds - The rule addresses of several parts.
 * @returns The selector in the build's classes, and what could not be
 *   re-spelled.
 */
export function respellSelector(
  selector: string,
  lookup: (className: string) => ClassSpelling | undefined,
  compounds: readonly CompoundSpelling[],
): { selector: string; problems: SpellingProblem[] } {
  const problems: SpellingProblem[] = [];
  const longestFirst = [...compounds].sort(
    (first, second) => second.parts.length - first.parts.length,
  );

  const respellCompound = (nodes: selectorParser.Node[]): void => {
    let remaining = [...nodes];
    for (const compound of longestFirst) {
      const found = compound.parts.map((part) =>
        remaining.find((node) => partText(node) === part),
      );
      if (found.some((node) => node === undefined)) {
        continue;
      }
      const matched = found as selectorParser.Node[];
      remaining = remaining.filter((node) => !matched.includes(node));
      if (compound.target === undefined) {
        problems.push({
          written: compound.parts.join(""),
          component: compound.component,
          targets: [],
          missing: true,
        });
        continue;
      }
      const replacement = nodesOf(compound.target);
      if (replacement === undefined) {
        problems.push({
          written: compound.parts.join(""),
          component: compound.component,
          targets: [compound.target],
          missing: false,
          unwritable: compound.target,
        });
        continue;
      }
      matched[0].replaceWith(...replacement);
      for (const node of matched.slice(1)) {
        node.remove();
      }
    }
    for (const node of remaining) {
      if (node.type === "class") {
        const spelled = lookup(node.value);
        if (spelled === undefined) {
          continue;
        }
        const result = spellingOf(node.value, spelled);
        if (typeof result !== "string") {
          problems.push(result);
        } else if (result !== classSelector(node.value)) {
          const replacement = nodesOf(result);
          if (replacement === undefined) {
            problems.push({
              written: `.${node.value}`,
              component: spelled.component,
              targets: [result],
              missing: false,
              unwritable: result,
            });
          } else {
            node.replaceWith(...replacement);
          }
        }
      } else if (node.type === "pseudo" && node.nodes.length > 0) {
        for (const argument of [...node.nodes]) {
          respellComplex(argument);
        }
      }
    }
  };

  const respellComplex = (complex: selectorParser.Selector): void => {
    let compound: selectorParser.Node[] = [];
    for (const node of [...complex.nodes]) {
      if (node.type === "combinator") {
        respellCompound(compound);
        compound = [];
      } else if (node.type !== "comment") {
        compound.push(node);
      }
    }
    respellCompound(compound);
  };

  const respelled = selectorParser((root) => {
    root.each((complex) => {
      respellComplex(complex);
    });
  }).processSync(selector);
  return { selector: respelled, problems };
}

/**
 * Names the styling an extension set builds: its styling extensions'
 * keys, `bem`, `bem and tailwind`, or `no styling extension`.
 *
 * @param extensions - The extensions.
 * @returns The description.
 */
export function describeStyling(extensions: readonly Extension[]): string {
  const keys = extensions.filter(isStylingExtension).map(({ key }) => key);
  return keys.length === 0 ? "no styling extension" : keys.join(" and ");
}

/**
 * Describes a rule for an error: its selector, its at-rules and its line.
 *
 * @param rule - The rule.
 * @returns `'.card' in @media (width > 40rem) (line 3)`.
 */
export function describeRule(rule: StylesheetRule): string {
  const where = lineSuffix(
    rule.line === undefined ? undefined : { line: rule.line, file: rule.file },
  );
  return rule.atRules.length === 0
    ? `'${rule.selector}'${where}`
    : `'${rule.selector}' in ${rule.atRules.join(" ")}${where}`;
}

/**
 * The error for a class of the stylesheet's styling that the build cannot
 * write: one it gives no class, or one it writes differently at the places
 * the stylesheet's styling gives it.
 *
 * @param rule - The rule naming the class.
 * @param problem - The class and the build's selectors for it.
 * @param writtenFor - The stylesheet's styling.
 * @param extensions - The build's.
 * @returns The message.
 */
export function spellingError(
  rule: StylesheetRule,
  problem: SpellingProblem,
  writtenFor: readonly Extension[],
  extensions: readonly Extension[],
): string {
  const source = describeStyling(writtenFor);
  const build = describeStyling(extensions);
  const lead = `The rule ${describeRule(rule)} names '${problem.written}', which the stylesheet's styling (${source}) gives ${problem.component}`;
  if (problem.unwritable !== undefined) {
    return `The rule ${describeRule(rule)} names '${problem.written}', which this build's styling (${build}) writes as '${problem.unwritable}', a selector it cannot write: it writes a class name as it stands, and this one needs escaping there. Give the node a class that is a plain identifier`;
  }
  if (problem.unsure === true) {
    return `${lead}, and this build's styling (${build}) names that node's modifiers or states otherwise, so the loader cannot tell which class it is there. Write the rule for this build's class, or name the node alike in both stylings`;
  }
  return problem.missing
    ? `${lead} and this build's styling (${build}) gives no class for, so the rule cannot be written for it. Write the rule for a class this build gives too, or as a rule of the node itself`
    : `${lead} at places this build's styling (${build}) names apart, ${problem.targets.map((target) => `'${target}'`).join(" and ")}, so the rule cannot say which it means. Write it with the class of one place, or with each`;
}
