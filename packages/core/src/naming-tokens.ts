import type {
  ElementNode,
  Extension,
  NamesSetElsewhere,
  NamingTokenResolver,
  TemplateNode,
} from "@js-template-engine/types";
import {
  escapeIdentifier,
  resolveNamingTokens,
  scanSelector,
  type NamingConvention as ClassSpelling,
  type SelectorPiece,
} from "use-naming";

import {
  hasAmpersand,
  hasNamingToken,
  mapScopeSelectors,
  maskStrings,
  replaceAmpersands,
  replaceParentReferences,
  splitSelectorList,
} from "./html/writers/style-keys";
import {
  namingScopeOf,
  resolveArmNaming,
  resolveNaming,
  type NamingRoot,
} from "./naming";
import {
  isNamingExtension,
  writeNaming,
  type NamingConvention,
} from "./naming-extension";
import { visitNodes } from "./traverse";
import { expandVariants, type VariantPropSource } from "./variants";

/*
 * Naming tokens: `:--part(name)`, `:--modifier(name)` and `:--state(name)`
 * in a style key stand for the class a naming convention gives that part,
 * modifier or state. This module knows which names a component has and
 * which class each one is; the spelling of a token in a selector is
 * use-naming's `resolveNamingTokens`.
 */

/** What a component's naming tokens are read from. */
export interface NamingTokenComponent extends VariantPropSource {
  /** The component's declared name. */
  name?: string;
  /** The component's nodes. */
  children: TemplateNode[];
}

/** The naming tokens of a component under one naming convention. */
export interface ComponentNamingTokens {
  /**
   * What writes the tokens of a selector as classes.
   *
   * @param element - The element the selector's style belongs to, one of
   *   the component's own. Left out for a selector that stands on no node,
   *   such as one of the component-level style: its tokens are written from
   *   the component's class.
   * @returns The resolver; `undefined` for an element that belongs to no
   *   component, whose tokens nothing can write.
   */
  resolverOf(element?: ElementNode): NamingTokenResolver | undefined;
  /**
   * What is wrong with the tokens of a selector: a name that names nothing,
   * a part the component has not, a modifier or a state that is not
   * declared for the class it is written from.
   *
   * @param selector - One selector, or a selector list.
   * @param element - The element the selector's style belongs to; left out
   *   as for {@link resolverOf}.
   * @param ampersandSelector - The selector `&` stands for where the
   *   selector stands, as the resolver is given it: a modifier or a state
   *   written from `&` is checked against the class that selector names.
   *   Left out at the top of the element's own style.
   * @returns One message per problem; none for a selector whose tokens all
   *   name something.
   */
  problemsOf(
    selector: string,
    element?: ElementNode,
    ampersandSelector?: string,
  ): string[];
  /**
   * What is wrong with the names the template's nodes list as set
   * elsewhere (`naming.setElsewhere`): one the template already declares.
   */
  readonly setElsewhereProblems: readonly SetElsewhereProblem[];
  /**
   * The selector of an element's own class, as the build writes the rule
   * of its style.
   *
   * @param element - One of the component's elements.
   * @returns The selector; `undefined` for an element without a name.
   */
  selectorOf(element: ElementNode): string | undefined;
}

/** A name listed in `naming.setElsewhere` that the template declares itself. */
export interface SetElsewhereProblem {
  /** What is wrong. */
  readonly message: string;
  /** The listed name's path. */
  readonly nodePath: string;
}

/** The convention a component's tokens are written with. */
interface TokenSource {
  /** The convention's extension key. */
  readonly key: string;
  /** When the convention names a root by itself. */
  readonly root?: NamingRoot;
  /** How the convention writes each part of a name. */
  readonly convention: NamingConvention;
  /**
   * Whether the classes are ones a stylesheet holds, and so worth naming in
   * a message. Not so for the names of a build without a naming extension.
   */
  readonly spelled: boolean;
}

/** The classes an element's tokens are written from. */
interface ElementNames {
  /** The class of the component the element belongs to. */
  readonly componentClass: string;
  /** The element's own base class; `undefined` for one without a name. */
  readonly baseClass?: string;
}

/** A base class a token of an element without a name is written from. */
const UNNAMED = "\u0000";

/** What `&` is where a selector stands. */
interface AmpersandContext {
  /** The class a token written from `&` is written from. */
  readonly base: string;
  /** Whether `&` is that class alone, so the classes take its place. */
  readonly node: boolean;
  /**
   * Where `&` is a longer selector whose last compound is that class alone,
   * what stands before the class: the classes take the class's place, and
   * this stays before them (`.list > ` of `.list > .tab`).
   */
  readonly prefix?: string;
}

/** A base class the template does not name, whose names are not checked. */
const FOREIGN = "\u0004";

/**
 * Reads the naming tokens of a component for the build's naming extension:
 * which class each part, modifier and state of the component is, per
 * element, with what writes a selector's tokens and what checks them.
 *
 * @param component - The component; it is not changed.
 * @param extensions - The build's extensions.
 * @returns The component's tokens; `undefined` for a build without a naming
 *   extension, and `null` for one with more than one, where nothing says
 *   which convention a token is written in.
 *
 * @example
 * const tokens = namingTokensOf(component, [bem()]);
 * tokens?.resolverOf(root)?.('&:--modifier(dense) > :--part(icon)', '.badge');
 * // '.badge--dense > .badge__icon'
 */
export function namingTokensOf(
  component: NamingTokenComponent,
  extensions: readonly Extension[],
): ComponentNamingTokens | null | undefined {
  const naming = extensions
    .filter(isNamingExtension)
    .filter((extension) => extension.convention !== undefined);
  if (naming.length === 0) {
    return undefined;
  }
  if (naming.length > 1) {
    return null;
  }
  const [extension] = naming;
  return readNamingTokens(component, extensions, {
    key: extension.key,
    root: extension.naming.root,
    convention: extension.convention as NamingConvention,
    spelled: true,
  });
}

/**
 * Reads the names a component's tokens may use in a build with no naming
 * extension, where nothing writes a class and only the names are checked:
 * each node's `naming`, and each variant arm's own modifier or state.
 *
 * @param component - The component; it is not changed.
 * @returns The component's tokens, for {@link ComponentNamingTokens.problemsOf}.
 */
export function namesOfNamingTokens(
  component: NamingTokenComponent,
): ComponentNamingTokens {
  return readNamingTokens(component, [], {
    key: "",
    root: "always",
    convention: {
      component: (name) => name,
      part: (componentClass, part) => `${componentClass}\u0001${part}`,
      modifier: (baseClass, modifier) => `${baseClass}\u0002${modifier}`,
      state: (baseClass, state) => `${baseClass}\u0003${state}`,
      stateIncludesBase: true,
    },
    spelled: false,
  });
}

function readNamingTokens(
  component: NamingTokenComponent,
  extensions: readonly Extension[],
  source: TokenSource,
): ComponentNamingTokens {
  const { convention } = source;
  const reader = { key: source.key, root: source.root };
  const scope = namingScopeOf(component, extensions);
  // The class of each name, by the class it is written from: a part by its
  // component's class, a modifier and a state by their node's base class.
  const parts = new Map<string, Map<string, string>>();
  const modifiers = new Map<string, Map<string, string>>();
  const states = new Map<string, Map<string, string>>();
  const namesOf = (
    known: Map<string, Map<string, string>>,
    from: string,
  ): Map<string, string> => {
    const names = known.get(from) ?? new Map<string, string>();
    known.set(from, names);
    return names;
  };

  const templateClass =
    scope.componentName === undefined
      ? undefined
      : convention.component(scope.componentName, "naming");
  if (templateClass !== undefined) {
    // The component's class has parts, modifiers and states to check a
    // token against even where no node of the template is named.
    namesOf(parts, templateClass);
    namesOf(modifiers, templateClass);
    namesOf(states, templateClass);
  }
  const elements = new Map<ElementNode, ElementNames>();
  const visited: { path: string; element: ElementNode }[] = [];
  const listedElsewhere: {
    path: string;
    listed: NamesSetElsewhere;
    componentClass: string;
    baseClass: string;
    isComponent: boolean;
  }[] = [];
  visitNodes(component.children, "children", (node, path) => {
    if (node.type !== "element") {
      return;
    }
    const above = visited.filter((other) => path.startsWith(`${other.path}.`));
    visited.push({ path, element: node });
    const resolved = resolveNaming(
      node,
      above.map((other) => other.element),
      scope,
      reader,
    );
    if (resolved === undefined) {
      // A node without a name writes its tokens from the component of the
      // nearest named node above it, else from the template's.
      const componentClass =
        above
          .map((other) => elements.get(other.element)?.componentClass)
          .filter((known) => known !== undefined)
          .pop() ?? templateClass;
      if (componentClass !== undefined) {
        elements.set(node, { componentClass });
      }
      return;
    }
    const written = writeNaming(resolved, convention);
    const { componentClass, baseClass } = written;
    elements.set(node, { componentClass, baseClass });
    namesOf(parts, componentClass);
    if (resolved.part !== undefined) {
      namesOf(parts, componentClass).set(resolved.part, baseClass);
    }
    resolved.modifiers.forEach((modifier, index) => {
      namesOf(modifiers, baseClass).set(
        modifier,
        written.modifierClasses[index],
      );
    });
    resolved.states.forEach((state, index) => {
      namesOf(states, baseClass).set(state, written.stateClasses[index]);
    });
    namesOf(modifiers, baseClass);
    namesOf(states, baseClass);
    for (const { arm } of expandVariants(node, component)) {
      const turnedOn = resolveArmNaming(arm, scope, reader);
      if (turnedOn === undefined) {
        continue;
      }
      if (turnedOn.kind === "modifier") {
        namesOf(modifiers, baseClass).set(
          turnedOn.name,
          convention.modifier(baseClass, turnedOn.name, turnedOn.source),
        );
      } else {
        namesOf(states, baseClass).set(
          turnedOn.name,
          convention.state(baseClass, turnedOn.name, turnedOn.source),
        );
      }
    }
    const listed =
      typeof node.naming === "object" && node.naming !== null
        ? node.naming.setElsewhere
        : undefined;
    if (typeof listed === "object" && listed !== null) {
      listedElsewhere.push({
        path: `${path}.naming.setElsewhere`,
        listed,
        componentClass,
        baseClass,
        isComponent: resolved.part === undefined,
      });
    }
  });

  // The names set elsewhere join the template's own once every node is
  // read, so one a node declares anywhere in the template is found.
  const setElsewhereProblems: SetElsewhereProblem[] = [];
  const listedNames = new Set<string>();
  const addListed = (
    kind: "modifier" | "state",
    baseClass: string,
    names: unknown,
    path: string,
    describeBase: string,
  ): void => {
    if (!Array.isArray(names)) {
      return;
    }
    const known = namesOf(kind === "modifier" ? modifiers : states, baseClass);
    names.forEach((name: unknown, index) => {
      if (typeof name !== "string" || name.trim() === "") {
        return;
      }
      const listedKey = `${kind}\u0000${baseClass}\u0000${name}`;
      if (listedNames.has(listedKey)) {
        setElsewhereProblems.push({
          message: `The ${kind} '${name}' is listed as set elsewhere more than once; list it once`,
          nodePath: `${path}[${index}]`,
        });
        return;
      }
      listedNames.add(listedKey);
      if (known.has(name)) {
        setElsewhereProblems.push({
          message: `The ${kind} '${name}' is listed as set elsewhere, but ${describeBase} of the template declares it; leave it out of 'setElsewhere'`,
          nodePath: `${path}[${index}]`,
        });
        return;
      }
      known.set(
        name,
        kind === "modifier"
          ? convention.modifier(baseClass, name, "naming")
          : convention.state(baseClass, name, "naming"),
      );
    });
  };
  for (const entry of listedElsewhere) {
    const { listed, path } = entry;
    addListed(
      "modifier",
      entry.baseClass,
      listed.modifiers,
      `${path}.modifiers`,
      "the node",
    );
    addListed(
      "state",
      entry.baseClass,
      listed.states,
      `${path}.states`,
      "the node",
    );
    if (
      !entry.isComponent ||
      typeof listed.parts !== "object" ||
      listed.parts === null ||
      Array.isArray(listed.parts)
    ) {
      continue;
    }
    const known = namesOf(parts, entry.componentClass);
    for (const [part, partNames] of Object.entries(listed.parts)) {
      const partPath = `${path}.parts['${part}']`;
      let partClass = known.get(part);
      if (partClass !== undefined) {
        setElsewhereProblems.push({
          message: `The part '${part}' is listed as set elsewhere, but a node of the template is that part; leave it out of 'setElsewhere'`,
          nodePath: partPath,
        });
      } else {
        partClass = convention.part(entry.componentClass, part, "naming");
        known.set(part, partClass);
      }
      // A listed part has modifiers and states to check a token against,
      // none where it lists none.
      namesOf(modifiers, partClass);
      namesOf(states, partClass);
      if (typeof partNames !== "object" || partNames === null) {
        continue;
      }
      addListed(
        "modifier",
        partClass,
        partNames.modifiers,
        `${partPath}.modifiers`,
        "a node",
      );
      addListed(
        "state",
        partClass,
        partNames.states,
        `${partPath}.states`,
        "a node",
      );
    }
  }

  // A name is written as its node writes it; one no node has is written as
  // a name of the node's `naming` would be.
  const spelling: ClassSpelling = {
    component: (name) => convention.component(name, "naming"),
    part: (componentClass, part) =>
      parts.get(componentClass)?.get(part) ??
      convention.part(componentClass, part, "naming"),
    modifier: (baseClass, modifier) =>
      modifiers.get(baseClass)?.get(modifier) ??
      convention.modifier(baseClass, modifier, "naming"),
    state: (baseClass, state) =>
      states.get(baseClass)?.get(state) ??
      convention.state(baseClass, state, "naming"),
    partName: (part) => part,
    modifierName: (modifier) => modifier,
    stateName: (state) => state,
    stateIncludesBase: convention.stateIncludesBase === true,
    separators: convention.separators ?? { part: "", modifier: "" },
    ...(convention.read === undefined ? {} : { read: convention.read }),
  };

  const rootElement = visited.find(
    ({ path }) => !path.slice("children".length).includes("."),
  )?.element;
  const componentNames: ElementNames | undefined =
    (rootElement === undefined ? undefined : elements.get(rootElement)) ??
    (templateClass === undefined
      ? undefined
      : { componentClass: templateClass });
  const quoted = (names: Iterable<string>): string =>
    [...names].map((name) => `'${name}'`).join(", ");
  const describe = (from: string): string =>
    source.spelled ? `'.${from}'` : "its base";
  const namesFor = (element?: ElementNode): ElementNames | undefined =>
    element === undefined
      ? componentNames === undefined
        ? undefined
        : { componentClass: componentNames.componentClass }
      : elements.get(element);

  /**
   * The base a modifier or state class is written from, among a set of
   * bases: `.B__cell--value` is the `B__cell` part's. A class that more than
   * one of them writes (a state class of its own, as `is-open`) names none.
   */
  const baseOfClass = (
    className: string,
    bases: ReadonlySet<string>,
  ): string | undefined => {
    const found = new Set<string>();
    for (const known of [modifiers, states]) {
      for (const [base, names] of known) {
        if (bases.has(base) && [...names.values()].includes(className)) {
          found.add(base);
        }
      }
    }
    return found.size === 1 ? [...found][0] : undefined;
  };

  /*
   * What `&` is where a selector stands, read from the selector it stands
   * for (one context per selector of a list): where that selector is one
   * class of the element's component - the element's own, the component's
   * for the component-level style, or a part's - `&` is that class, and the
   * classes a token writes from it are written in its place. Otherwise the
   * classes are written after `&`, from the class of the component that the
   * last compound of the selector holds, or the class a modifier or state
   * class there is written from, else from the fallback.
   */
  const contextsOf = (
    names: ElementNames,
    element: ElementNode | undefined,
    ampersandSelector: string,
    fallback: string,
  ): AmpersandContext[] => {
    const candidates = new Set([
      ...(names.baseClass === undefined ? [] : [names.baseClass]),
      ...(element === undefined ? [names.componentClass] : []),
      ...(parts.get(names.componentClass)?.values() ?? []),
    ]);
    return splitSelectorList(ampersandSelector).map((member) => {
      const pieces = scanSelector(member.trim());
      if (
        pieces.length === 1 &&
        pieces[0].kind === "class" &&
        candidates.has(pieces[0].name)
      ) {
        return { base: pieces[0].name, node: true };
      }
      const last = lastClassOf(member);
      if (last !== undefined && candidates.has(last.className)) {
        return { base: last.className, node: true, prefix: last.prefix };
      }
      const lastCombinator = pieces
        .map((piece) => piece.kind)
        .lastIndexOf("combinator");
      const classes = pieces
        .slice(lastCombinator + 1)
        .filter((piece) => piece.kind === "class")
        .map((piece) => (piece as { name: string }).name);
      const found =
        classes.find((className) => candidates.has(className)) ??
        classes
          .map((className) => baseOfClass(className, candidates))
          .find((base) => base !== undefined);
      if (found !== undefined) {
        return { base: found, node: false };
      }
      // Without a naming extension a class written by hand cannot be told
      // from the component's own, so what is written from it is not checked.
      return {
        base: !source.spelled && classes.length > 0 ? FOREIGN : fallback,
        node: false,
      };
    });
  };

  /** The one context of a selector, or the message refusing it. */
  const contextFor = (
    selector: string,
    contexts: readonly AmpersandContext[],
  ): AmpersandContext | string => {
    const [first] = contexts;
    const differs = contexts.some(
      (context) =>
        context.base !== first.base ||
        context.node !== first.node ||
        context.prefix !== first.prefix,
    );
    if (differs && writesFromAmpersand(selector)) {
      const bases = [...new Set(contexts.map(({ base }) => base))];
      return bases.length > 1
        ? `The selector '${selector.trim()}' writes a naming token from '&', which here stands for a list of selectors that name different classes (${bases.map(describe).join(", ")}), and one rule cannot write a class from each; nest it under each selector on its own`
        : `The selector '${selector.trim()}' writes a naming token from '&', which here stands for a list of selectors that end in ${describe(first.base)} after different selectors, and one rule cannot write the class in the place of each; nest it under each selector on its own`;
    }
    if (!first.node || first.prefix !== undefined) {
      const token = partAfterAmpersand(selector);
      if (token !== undefined) {
        return `The naming token '${token}' follows '&', which here stands for more than the node, so no part's class can be written from it; write the part as a descendant ('& ${token}') or a child ('& > ${token}'), or write the part's own rule at the top of the node's style`;
      }
    }
    return first;
  };

  return {
    setElsewhereProblems,
    selectorOf(element) {
      const baseClass = elements.get(element)?.baseClass;
      return baseClass === undefined
        ? undefined
        : `.${escapeIdentifier(baseClass)}`;
    },
    resolverOf(element) {
      const names = namesFor(element);
      return names === undefined
        ? undefined
        : (selector, ampersandSelector) => {
            if (!hasNamingToken(selector)) {
              return selector;
            }
            const fallback = names.baseClass ?? names.componentClass;
            const context =
              ampersandSelector === undefined
                ? { base: fallback, node: false }
                : contextFor(
                    selector,
                    contextsOf(names, element, ampersandSelector, fallback),
                  );
            if (typeof context === "string") {
              throw new Error(context);
            }
            if (context.prefix !== undefined) {
              return writeInPlace(
                selector,
                spelling,
                { component: names.componentClass, base: context.base },
                context.prefix,
              );
            }
            return writeTokens(
              selector,
              spelling,
              { component: names.componentClass, base: context.base },
              context.node,
            );
          };
    },
    problemsOf(selector, element, ampersandSelector) {
      const names = namesFor(element);
      if (names === undefined) {
        return hasNamingToken(selector)
          ? [
              "The naming tokens have no component to be written from: the node belongs to none, and the template declares no name",
            ]
          : [];
      }
      const problems: string[] = [];
      const check = (
        kind: "modifier" | "state",
        known: Map<string, Map<string, string>>,
        baseClass: string,
        name: string,
      ): void => {
        if (baseClass === UNNAMED) {
          problems.push(
            `The naming token ':--${kind}(${name})' is written from the node, which has no name, so it has no ${kind}s; give the node a 'naming', or write the token after the part it belongs to`,
          );
          return;
        }
        // A class the template does not name, such as one written by hand,
        // has no list to check against. Names match exactly, whatever class
        // they spell.
        const declared = known.get(baseClass);
        if (declared === undefined || declared.has(name)) {
          return;
        }
        problems.push(
          `The naming token ':--${kind}(${name})' names a ${kind} that is not declared for ${describe(baseClass)}; ` +
            (declared.size === 0
              ? `no ${kind} is declared there`
              : `the ${kind}s declared there are ${quoted(declared.keys())}`),
        );
      };
      const checking: ClassSpelling = {
        ...spelling,
        part: (componentClass, part) => {
          const className = spelling.part(componentClass, part);
          const declared = parts.get(componentClass);
          if (declared !== undefined && !declared.has(part)) {
            problems.push(
              `The naming token ':--part(${part})' names a part that no node of ${source.spelled ? `'.${componentClass}'` : "the component"} has; ` +
                (declared.size === 0
                  ? "it has no parts"
                  : `its parts are ${quoted(declared.keys())}`),
            );
          }
          return className;
        },
        modifier: (baseClass, modifier) => {
          const className =
            baseClass === UNNAMED ? "" : spelling.modifier(baseClass, modifier);
          check("modifier", modifiers, baseClass, modifier);
          return className;
        },
        state: (baseClass, state) => {
          const className =
            baseClass === UNNAMED ? "" : spelling.state(baseClass, state);
          check("state", states, baseClass, state);
          return className;
        },
      };
      const misplaced = misplacedTokens(selector);
      if (misplaced.length > 0) {
        return misplaced;
      }
      const fallback =
        names.baseClass ??
        (element === undefined ? names.componentClass : UNNAMED);
      // Each selector `&` stands for is checked on its own, so a token is
      // checked against each class it is written from.
      const contexts =
        ampersandSelector === undefined
          ? [{ base: fallback, node: element !== undefined }]
          : contextsOf(names, element, ampersandSelector, fallback);
      const refused = contextFor(selector, contexts);
      if (typeof refused === "string") {
        return [refused];
      }
      for (const context of new Map(
        contexts.map((context) => [
          `${context.base}\u0000${context.node}`,
          context,
        ]),
      ).values()) {
        const token =
          context.node && context.prefix === undefined
            ? undefined
            : partAfterAmpersand(selector);
        if (token !== undefined) {
          const message = contextFor(selector, [context]);
          problems.push(typeof message === "string" ? message : "");
          continue;
        }
        try {
          writeTokens(
            selector,
            checking,
            { component: names.componentClass, base: context.base },
            context.node,
          );
        } catch (error) {
          problems.push(
            `The naming tokens of '${selector}' cannot be written as classes: ${(error as Error).message}`,
          );
        }
      }
      return [...new Set(problems)];
    },
  };
}

/**
 * Writes the tokens of a selector, each compound on its own: a modifier or
 * a state in a compound holding `&` is written from the node's base class,
 * one in any other compound from the component's.
 *
 * Where `&` is the node, the convention writes the node's classes in its
 * place (`&:hover:--modifier(a)` is `.b--a:hover`) and leaves an `&` no
 * token is written from. Where `&` is more than the node, as under a nested
 * selector, it stays and the node's classes stand right after it
 * (`&.b--a:hover`): a marker the convention reads as a comment stands
 * before each `&` and becomes the `&` again, so the convention is never
 * handed an `&` the author did not write.
 *
 * @throws Where `&` is more than the node and a part token follows it,
 *   which no part's class can be written from.
 */
function writeTokens(
  selector: string,
  spelling: ClassSpelling,
  names: { component: string; base: string },
  ampersandIsNode: boolean,
): string {
  if (!hasNamingToken(selector)) {
    return selector;
  }
  const token = ampersandIsNode ? undefined : partAfterAmpersand(selector);
  if (token !== undefined) {
    throw new Error(
      `The naming token '${token}' follows '&', which here stands for more than the node, so no part's class can be written from it`,
    );
  }
  let written = "";
  let compound = "";
  const close = (): void => {
    if (!hasNamingToken(compound)) {
      written += compound;
    } else {
      const context = {
        component: names.component,
        base: hasAmpersand(compound) ? names.base : names.component,
      };
      // The `&` after a marker is the node the classes are written in place
      // of; the marker stands for the `&` that stays.
      written += ampersandIsNode
        ? resolveNamingTokens(compound, spelling, context)
        : replaceAmpersands(
            resolveNamingTokens(
              replaceAmpersands(compound, `${AMPERSAND_MARKER}&`),
              spelling,
              context,
            ),
            "",
          )
            .split(AMPERSAND_MARKER)
            .join("&");
    }
    compound = "";
  };
  for (const piece of scanSelector(selector)) {
    if (piece.kind === "combinator" || piece.kind === "comma") {
      close();
      written += piece.text;
    } else {
      compound += piece.text;
    }
  }
  close();
  return written;
}

/**
 * What `writeTokens` puts before an `&` that stays: a comment, which the
 * convention passes through as it stands.
 */
const AMPERSAND_MARKER = "/*\u0005*/";

/**
 * What {@link writeInPlace} puts before each `&`: a comment the convention
 * passes through, which stands before the classes it writes in the `&`'s
 * place.
 */
const PLACE_MARKER = "/*\u0006*/";

/**
 * Writes the tokens of a selector where `&` is a longer selector whose last
 * compound is one class of the component: the classes take that class's
 * place and what stands before it stays, as Sass's `&--x` writes it, so
 * `&:--modifier(selected)` where `&` is `.list > .tab` is
 * `.list > .tab--selected`. An `&` no token is written from stays.
 *
 * @param selector - The selector.
 * @param spelling - How the classes are spelled.
 * @param names - The component's class and the class `&` ends in.
 * @param prefix - What stands before that class in the selector `&` is.
 * @returns The selector with its tokens written.
 */
function writeInPlace(
  selector: string,
  spelling: ClassSpelling,
  names: { component: string; base: string },
  prefix: string,
): string {
  const kept = `${PLACE_MARKER}&`;
  return writeTokens(
    replaceParentReferences(selector, kept),
    spelling,
    names,
    true,
  )
    .split(kept)
    .join("&")
    .split(PLACE_MARKER)
    .join(prefix);
}

/**
 * The last compound of a selector where it is one class after a
 * combinator: the class, its text, and what stands before it.
 *
 * @param selector - One selector.
 * @returns The class and the text before it; `undefined` for a selector of
 *   one compound, or whose last compound is more than one class.
 * @example
 * lastClassOf('.list > .tab');
 * // { prefix: '.list > ', className: 'tab', text: '.tab' }
 */
function lastClassOf(
  selector: string,
): { prefix: string; className: string; text: string } | undefined {
  const text = selector.trim();
  const pieces = scanSelector(text);
  const lastCombinator = pieces
    .map((piece) => piece.kind)
    .lastIndexOf("combinator");
  const last = pieces.slice(lastCombinator + 1);
  if (
    lastCombinator === -1 ||
    pieces.some((piece) => piece.kind === "comma") ||
    last.length !== 1 ||
    last[0].kind !== "class" ||
    !text.endsWith(last[0].text)
  ) {
    return undefined;
  }
  return {
    prefix: text.slice(0, text.length - last[0].text.length),
    className: last[0].name,
    text: last[0].text,
  };
}

/**
 * The first part token that stands right after an `&` in a selector, at any
 * depth, outside strings and attribute selectors.
 *
 * @param selector - The selector.
 * @returns The token as written (`:--part(icon)`); `undefined` for none.
 */
function partAfterAmpersand(selector: string): string | undefined {
  const at = maskStrings(selector).search(/&:--part\(/);
  if (at === -1) {
    return undefined;
  }
  const close = selector.indexOf(")", at);
  return selector.slice(at + 1, close === -1 ? undefined : close + 1);
}

/**
 * Whether a compound of a selector that holds `&` holds a modifier or a
 * state token too, which is then written from what `&` stands for.
 */
function writesFromAmpersand(selector: string): boolean {
  let compound: SelectorPiece[] = [];
  const holds = (): boolean =>
    compound.some((piece) => piece.text === "&") &&
    compound.some((piece) => /:--(?:modifier|state)\(/.test(piece.text));
  for (const piece of scanSelector(selector)) {
    if (piece.kind === "combinator" || piece.kind === "comma") {
      if (holds()) {
        return true;
      }
      compound = [];
      continue;
    }
    if (
      piece.kind === "pseudo" &&
      piece.argument !== undefined &&
      writesFromAmpersand(piece.argument)
    ) {
      return true;
    }
    compound.push(piece);
  }
  return holds();
}

/** The functional pseudo-classes a naming token may stand inside. */
const SELECTOR_FUNCTIONS = ["not", "is", "where", "has"];

/**
 * What is wrong with where the naming tokens of a selector stand: a part
 * token that does not open its compound (alone, right after `&`, or right
 * after one class it is written from), and a token inside a functional
 * pseudo-class other than `:not()`, `:is()`, `:where()` and `:has()`.
 *
 * A part token names the element its compound matches, so anything before
 * it in the compound would change which element that is:
 * `&:hover:--part(icon)` would match the part, not the hovered node.
 *
 * @param selector - One selector, or a selector list.
 * @returns One message per problem.
 *
 * @example
 * misplacedTokens('&:hover:--part(icon)');
 * // ["The naming token ':--part(icon)' follows '&:hover' in its compound; ..."]
 */
export function misplacedTokens(selector: string): string[] {
  const problems: string[] = [];
  let before: SelectorPiece[] = [];
  for (const piece of scanSelector(selector)) {
    if (piece.kind === "combinator" || piece.kind === "comma") {
      before = [];
      continue;
    }
    if (piece.kind === "pseudo" && piece.argument !== undefined) {
      const name = piece.name.toLowerCase();
      if (name === "--part") {
        const opens =
          before.length === 0 ||
          (before.length === 1 &&
            (before[0].kind === "class" || before[0].text === "&"));
        if (!opens) {
          problems.push(
            `The naming token '${piece.text}' follows '${before.map(({ text }) => text).join("")}' in its compound, where it would name the element the compound matches; a part token opens its compound, alone or right after '&', so write what qualifies the part after the token, or put a space before the token for a part inside that element`,
          );
        }
      } else if (SELECTOR_FUNCTIONS.includes(name)) {
        problems.push(...misplacedTokens(piece.argument));
      } else if (!name.startsWith("--") && hasNamingToken(piece.argument)) {
        const opening = piece.text.slice(0, piece.text.indexOf("("));
        problems.push(
          `The pseudo-class '${opening}()' holds a naming token; a naming token stands only inside ':not()', ':is()', ':where()' and ':has()'`,
        );
      }
    }
    before.push(piece);
  }
  return problems;
}

/** Where a prelude of a stylesheet's text stands, and what it is. */
export interface StylesheetPrelude {
  /**
   * A style rule's selector, an `@scope` prelude, or the prelude of any
   * other at-rule.
   */
  readonly kind: "rule" | "scope" | "at-rule";
  /**
   * For a style rule nested in another, the selector its `&` stands for:
   * the written selectors of the style rules around it, nested into one.
   */
  readonly parent?: string;
  /**
   * Whether the prelude stands in the body of a Sass `@mixin` or
   * `@function`, whose `&` is wherever the mixin is included.
   */
  readonly inMixin?: boolean;
}

/**
 * Calls a function with each prelude of a stylesheet's text - what stands
 * before a `{` - and writes what it returns in its place. A declaration, a
 * comment and a string are left as they are.
 *
 * @param css - The stylesheet's text.
 * @param write - Called with each prelude and where it stands; returns the
 *   text written for it.
 * @returns The text with each prelude written.
 *
 * @example
 * mapStylesheetPreludes('.a { &:hover { } }', (prelude) => prelude.toUpperCase());
 * // '.A { &:HOVER { } }'
 */
export function mapStylesheetPreludes(
  css: string,
  write: (prelude: string, place: StylesheetPrelude) => string,
): string {
  // The blocks open around the current position, each with its written
  // selector when it is a style rule.
  const open: { selector?: string; mixin: boolean }[] = [];
  let written = "";
  let start = 0;
  let index = 0;
  while (index < css.length) {
    const character = css[index];
    if (character === "\\") {
      index += 2;
    } else if (character === '"' || character === "'") {
      index += 1;
      while (index < css.length && css[index] !== character) {
        index += css[index] === "\\" ? 2 : 1;
      }
      index += 1;
    } else if (character === "/" && css[index + 1] === "*") {
      const end = css.indexOf("*/", index + 2);
      index = end === -1 ? css.length : end + 2;
    } else if (character === "#" && css[index + 1] === "{") {
      // An interpolation is part of the selector it stands in.
      const end = css.indexOf("}", index + 2);
      index = end === -1 ? css.length : end + 1;
    } else if (character === "{") {
      const prelude = css.slice(start, index);
      const trimmed = prelude.trimStart();
      const kind = /^@scope\b/i.test(trimmed)
        ? "scope"
        : trimmed.startsWith("@")
          ? "at-rule"
          : "rule";
      const parent = open
        .map(({ selector }) => selector)
        .filter((selector) => selector !== undefined)
        .pop();
      const inMixin = open.some(({ mixin }) => mixin);
      const text = write(prelude, {
        kind,
        ...(kind === "rule" && parent !== undefined ? { parent } : {}),
        ...(inMixin ? { inMixin } : {}),
      });
      open.push({
        mixin: kind === "at-rule" && /^@(?:mixin|function)\b/i.test(trimmed),
        ...(kind !== "rule"
          ? {}
          : {
              selector:
                parent === undefined
                  ? text.trim()
                  : nestSelectors(text, parent),
            }),
      });
      written += text + character;
      index += 1;
      start = index;
    } else if (character === "}" || character === ";") {
      if (character === "}") {
        open.pop();
      }
      index += 1;
      written += css.slice(start, index);
      start = index;
    } else {
      index += 1;
    }
  }
  return written + css.slice(start);
}

/**
 * A nested rule's selectors written against its parent rule's, as CSS
 * nesting reads them: each `&` is each parent selector, and a selector with
 * no `&` is the parent's descendant.
 */
function nestSelectors(selector: string, parent: string): string {
  const parents = splitSelectorList(parent);
  return splitSelectorList(selector.trim())
    .flatMap((member) =>
      parents.map((outer) =>
        hasAmpersand(member)
          ? replaceAmpersands(member, outer)
          : `${outer} ${member}`,
      ),
    )
    .join(", ");
}

/**
 * The message for a part token right after `&` in the component-level
 * style, where `&` is the enclosing rule's selector and the part's own
 * class cannot be written from it.
 *
 * @param selector - A selector of the style.
 * @returns The message; `undefined` where no part token follows an `&`.
 */
export function stylesheetPartProblem(selector: string): string | undefined {
  const token = partAfterAmpersand(selector);
  return token === undefined
    ? undefined
    : `The naming token '${token}' follows '&' in the component-level style, where '&' is the selector of the rule around it, so no part's class can be written from it; write the part's own rule at the top level ('${token} { ... }'), or the part inside that rule as a descendant ('& ${token}')`;
}

/**
 * Keeps the `&` of each compound of a nested rule's selector that the
 * classes of the node were written in place of: in a stylesheet's text a
 * nested selector without `&` would match a descendant. The compound is
 * written after `:where(&)`, which adds no weight, so `.badge__icon--hot`
 * under `.badge__icon` is `:where(&).badge__icon--hot`.
 */
function keepAmpersands(
  source: string,
  written: string,
  parent: string,
): string {
  const compoundsOf = (selector: string): string[][] => {
    const compounds: string[][] = [[]];
    for (const piece of scanSelector(selector)) {
      if (piece.kind === "combinator" || piece.kind === "comma") {
        compounds.push([piece.text], []);
      } else {
        compounds[compounds.length - 1].push(piece.text);
      }
    }
    return compounds;
  };
  const sourceCompounds = compoundsOf(source);
  const writtenCompounds = compoundsOf(written);
  if (sourceCompounds.length !== writtenCompounds.length) {
    return written;
  }
  const weightless = `:where(${parent})`;
  return writtenCompounds
    .map((pieces, index) => {
      const text = pieces.join("");
      if (
        index % 2 === 1 ||
        !sourceCompounds[index].includes("&") ||
        pieces.includes("&")
      ) {
        return text;
      }
      return text.startsWith(weightless)
        ? `:where(&)${text.slice(weightless.length)}`
        : `:where(&)${text}`;
    })
    .join("");
}

/** What {@link keepInPlace} puts before each `&` of a compound. */
const COMPOUND_MARKER = "/*\u0007*/";

/**
 * Keeps the `&` of a nested rule's selector where the parent's last
 * compound is one class after a combinator, and the classes were written in
 * that class's place (see {@link writeInPlace}): each such compound is
 * written as what stands before the class, then `:where(&)` and the
 * classes, so `&:--modifier(on)` under `.tabs__list > .tabs__tab` is
 * `.tabs__list > :where(&).tabs__tab--on`, which matches and weighs what
 * `.tabs__list > .tabs__tab--on` does.
 *
 * @param prelude - The nested rule's selector, its tokens unwritten.
 * @param namingTokens - What writes a selector's tokens.
 * @param parent - The selector `&` stands for.
 * @returns The selector; `undefined` where no class was written in place.
 */
function keepInPlace(
  prelude: string,
  namingTokens: NamingTokenResolver,
  parent: string,
): string | undefined {
  const last = lastClassOf(parent);
  if (last === undefined) {
    return undefined;
  }
  const marked = scanSelector(prelude)
    .map((piece) => (piece.text === "&" ? `${COMPOUND_MARKER}&` : piece.text))
    .join("");
  if (marked.split(COMPOUND_MARKER).join("") !== prelude) {
    return undefined;
  }
  const [head, ...compounds] = namingTokens(marked, parent).split(
    COMPOUND_MARKER,
  );
  const weightless = `:where(${last.text})`;
  let placed = false;
  const written = compounds.map((compound) => {
    if (compound.startsWith("&") || !compound.startsWith(last.prefix)) {
      return compound;
    }
    placed = true;
    const classes = compound.slice(last.prefix.length);
    return `${last.prefix}:where(&)${
      classes.startsWith(weightless)
        ? classes.slice(weightless.length)
        : classes
    }`;
  });
  return placed ? [head, ...written].join("") : undefined;
}

/**
 * Writes the naming tokens in the selectors of a stylesheet's text as
 * classes. Only what stands before a `{` is read, and of the at-rules only
 * `@scope`, so a declaration and a comment are left as they are. A rule
 * nested in the rule of a part's class has that part as its `&`.
 *
 * @param css - The stylesheet's text.
 * @param namingTokens - What writes a selector's tokens; without it the
 *   text comes back as it is.
 * @returns The text with the tokens of its selectors written.
 *
 * @example
 * resolveStylesheetTokens('.tabs:--modifier(solid) { color: red }', resolve);
 * // '.tabs--solid { color: red }'
 * resolveStylesheetTokens('.tabs__tab { &:--modifier(on) {} }', resolve);
 * // '.tabs__tab { :where(&).tabs__tab--on {} }'
 */
export function resolveStylesheetTokens(
  css: string,
  namingTokens: NamingTokenResolver | undefined,
): string {
  if (namingTokens === undefined || !hasNamingToken(css)) {
    return css;
  }
  return mapStylesheetPreludes(css, (prelude, { kind, parent, inMixin }) => {
    // A mixin's tokens are written where it is included, from the class
    // `&` stands for there.
    if (!hasNamingToken(prelude) || kind === "at-rule" || inMixin === true) {
      return prelude;
    }
    if (kind === "scope") {
      return mapScopeSelectors(prelude, namingTokens);
    }
    const refused = stylesheetPartProblem(prelude);
    if (refused !== undefined) {
      throw new Error(refused);
    }
    if (parent === undefined) {
      return namingTokens(prelude);
    }
    return (
      keepInPlace(prelude, namingTokens, parent) ??
      keepAmpersands(prelude, namingTokens(prelude, parent), parent)
    );
  });
}

/** A selector of compiled CSS whose naming tokens could not be written. */
export interface CompiledStylesheetTokenProblem {
  /** The selector, or `@scope` prelude, as the compiled CSS holds it. */
  readonly selector: string;
  /** Why its tokens were not written. */
  readonly message: string;
}

/** What {@link resolveCompiledStylesheetTokens} wrote. */
export interface CompiledStylesheetTokens {
  /** The CSS with every token it could write written as a class. */
  readonly css: string;
  /** One entry per selector whose tokens are left unwritten. */
  readonly problems: readonly CompiledStylesheetTokenProblem[];
}

/**
 * A naming convention as use-naming reads it, built from a naming
 * extension's convention: each name written as a name of a node's `naming`
 * is, in the convention's casing and behind its namespace.
 */
function spellingOf(convention: NamingConvention): ClassSpelling {
  return {
    component: (name) => convention.component(name, "naming"),
    part: (componentClass, part) =>
      convention.part(componentClass, part, "naming"),
    modifier: (baseClass, modifier) =>
      convention.modifier(baseClass, modifier, "naming"),
    state: (baseClass, state) => convention.state(baseClass, state, "naming"),
    partName: (part) => part,
    modifierName: (modifier) => modifier,
    stateName: (state) => state,
    stateIncludesBase: convention.stateIncludesBase === true,
    separators: convention.separators ?? { part: "", modifier: "" },
    ...(convention.read === undefined ? {} : { read: convention.read }),
  };
}

/**
 * Writes the naming tokens left in compiled CSS - such as those a shared
 * Sass mixin writes, which stand in no style key - as the classes of the
 * build's naming convention. Each token is written from the class before it
 * in its selector, as use-naming's PostCSS plugin writes it: every style
 * rule's selector and every `@scope` prelude, each on its own.
 *
 * A selector whose tokens cannot be written is left as it is and reported:
 * a token that names nothing or has no class before it, a token in another
 * at-rule's prelude, and every token of a build with no naming extension, or
 * with more than one, where nothing says which convention a token is
 * written in. CSS without a token in a selector comes back unchanged.
 *
 * @param css - The compiled CSS, its rules flat as a Sass compile leaves
 *   them.
 * @param extensions - The build's extensions.
 * @returns The CSS with its tokens written, and the selectors that could
 *   not be.
 *
 * @example
 * resolveCompiledStylesheetTokens('.tabs:--modifier(solid){color:red}', [bem()]).css;
 * // '.tabs--solid{color:red}'
 */
export function resolveCompiledStylesheetTokens(
  css: string,
  extensions: readonly Extension[],
): CompiledStylesheetTokens {
  if (!hasNamingToken(css)) {
    return { css, problems: [] };
  }
  const naming = extensions.filter(isNamingExtension);
  let unwritten: string | undefined;
  if (naming.length > 1) {
    unwritten = `The build has ${naming.length} naming extensions (${naming.map((extension) => `'${extension.key}'`).join(", ")}), and nothing says which convention's class a naming token is; write the class itself, or build with one naming extension`;
  } else if (naming.length === 0) {
    unwritten =
      "The build has no naming extension to write a naming token as a class; add a naming extension, or write the class itself";
  } else if (naming[0].convention === undefined) {
    unwritten = `The '${naming[0].key}' extension writes no naming tokens; write the class itself`;
  }
  const spelling =
    unwritten === undefined
      ? spellingOf(naming[0].convention as NamingConvention)
      : undefined;

  const problems: CompiledStylesheetTokenProblem[] = [];
  const written = mapStylesheetPreludes(css, (prelude, { kind }) => {
    if (!hasNamingToken(prelude)) {
      return prelude;
    }
    const selector = prelude.trim();
    if (spelling === undefined) {
      problems.push({ selector, message: unwritten! });
      return prelude;
    }
    if (kind === "at-rule") {
      problems.push({
        selector,
        message:
          "A naming token is written only in a style rule's selector or an '@scope' prelude",
      });
      return prelude;
    }
    try {
      const keyword = kind === "scope" ? /^\s*@scope/i.exec(prelude)![0] : "";
      const resolved = `${keyword}${resolveNamingTokens(prelude.slice(keyword.length), spelling)}`;
      if (hasNamingToken(resolved)) {
        throw new Error("A naming token is left unwritten");
      }
      return resolved;
    } catch (error) {
      problems.push({
        selector,
        message: error instanceof Error ? error.message : String(error),
      });
      return prelude;
    }
  });
  return { css: written, problems };
}
