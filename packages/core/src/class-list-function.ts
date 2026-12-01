import type {
  ConditionalAttributes,
  ElementNode,
} from "@js-template-engine/types";

import {
  groupConditionalClasses,
  type ConditionalClassGroup,
} from "./class-list";
import type { NormalizedComponent } from "./normalize";

/**
 * A function a styling extension has the scripted targets pass its classes
 * on a node through, together with the node's run-time class sources, such
 * as one that lets a later utility class replace an earlier one it collides
 * with. It is called with those sources in their rendered order, each a
 * string or a falsy value, and returns a class string. Core names no
 * function of its own: a styling extension declares one
 * (`StylingExtension.classListFunction`).
 */
export interface ClassListFunction {
  /**
   * The module the function is imported from, written into the generated
   * code as given: a package (`'class-merge'`), or a path or alias the
   * build of the generated code resolves (`'@/lib/class-names'`).
   */
  readonly importSource: string;
  /**
   * The name the module exports the function under, and its local name in
   * the component: an identifier that is no reserved word. The name is
   * reserved in the component's scope, so a prop, a slot or an authored
   * declaration of that name is an error.
   */
  readonly name: string;
  /**
   * What declares the function, completing an error message such as "The
   * prop 'merge' takes the name of ..." (`"the function of the example
   * extension's merge option"`). Without one the message names the
   * extension by its key.
   */
  readonly description?: string;
}

/**
 * An element's class list function with the classes that are its
 * arguments: the ones the declaring styling extension gives the element,
 * under a condition or not, and nothing else gives it.
 */
export interface ClassListFunctionBinding extends ClassListFunction {
  /** The element's classes that pass through the function. */
  readonly classes: ReadonlySet<string>;
}

/**
 * A component's class list functions as one target render reads them: the
 * binding of each element, and the functions an element has been written
 * with a call of, which the component imports.
 */
export interface ClassListFunctionUse {
  /** Each element's binding. */
  readonly bindings: ReadonlyMap<ElementNode, ClassListFunctionBinding>;
  /** The functions called so far, each once, in the order first called. */
  readonly used: ClassListFunction[];
}

/**
 * One element's class written through its class list function: the
 * function's name, and the element's literal classes split into the ones
 * that are arguments of the call and the ones joined outside it.
 */
export interface ClassListFunctionCall {
  /** The function's local name. */
  readonly name: string;
  /** The unconditional classes joined outside the call. */
  readonly outsideClasses: string[];
  /** The unconditional classes that are the call's first argument. */
  readonly argumentClasses: string[];
  /** The condition-gated classes joined outside the call. */
  readonly outsideGroups: ConditionalClassGroup[];
  /** The condition-gated classes that are arguments, one group each. */
  readonly argumentGroups: ConditionalClassGroup[];
}

/**
 * Starts one target render's use of a component's class list functions.
 *
 * @param component - The component, styling extensions applied.
 * @returns The use, or `undefined` when no element has a function.
 *
 * @example
 * const use = classListFunctionUseOf(component);
 * // render, then: imports.push(...classListFunctionImports(use));
 */
export function classListFunctionUseOf(
  component: NormalizedComponent,
): ClassListFunctionUse | undefined {
  return component.classListFunctions === undefined
    ? undefined
    : { bindings: component.classListFunctions, used: [] };
}

/**
 * Decides whether an element's class is written through its class list
 * function, and splits its literal classes for the call. The arguments are
 * the classes of the declaring extension - the unconditional ones as one
 * argument, then one per condition-gated group - followed by the element's
 * run-time sources. The element takes the call when the arguments hold a
 * class of the extension, at least one argument is decided at run time (a
 * condition-gated group, an expression class, the consumer's class) and
 * there are at least two: a single argument has nothing to meet. Every
 * other literal class - the author's, another extension's - stays outside
 * the call, where the function cannot drop it. Marks the function as used.
 *
 * @param use - The render's use of the component's functions, if any.
 * @param element - The element being written.
 * @param staticClasses - The element's unconditional literal classes, in
 *   rendered order.
 * @param conditionals - The element's condition-gated attributes.
 * @param runtimeSources - How many sources the build cannot read follow:
 *   the expression classes and the consumer's class.
 * @returns The call, or `undefined` for a class written as without it.
 *
 * @example
 * classListFunctionCallFor(use, element, ['card', 'px-4'], [], 1);
 * // => { name: 'mergeClasses', outsideClasses: ['card'], argumentClasses: ['px-4'], ... }
 */
export function classListFunctionCallFor(
  use: ClassListFunctionUse | undefined,
  element: ElementNode,
  staticClasses: readonly string[],
  conditionals: readonly ConditionalAttributes[],
  runtimeSources: number,
): ClassListFunctionCall | undefined {
  const binding = use?.bindings.get(element);
  if (use === undefined || binding === undefined) {
    return undefined;
  }
  const isArgument = (className: string): boolean =>
    binding.classes.has(className);
  const argumentClasses = staticClasses.filter(isArgument);
  const outsideGroups: ConditionalClassGroup[] = [];
  const argumentGroups: ConditionalClassGroup[] = [];
  for (const group of groupConditionalClasses(conditionals, staticClasses)) {
    const inside = group.classes.filter(isArgument);
    const outside = group.classes.filter((className) => !isArgument(className));
    if (outside.length > 0) {
      outsideGroups.push({ conditions: group.conditions, classes: outside });
    }
    if (inside.length > 0) {
      argumentGroups.push({ conditions: group.conditions, classes: inside });
    }
  }
  const literalArguments =
    (argumentClasses.length > 0 ? 1 : 0) + argumentGroups.length;
  if (
    literalArguments === 0 ||
    argumentGroups.length + runtimeSources === 0 ||
    literalArguments + runtimeSources < 2
  ) {
    return undefined;
  }
  if (
    !use.used.some(
      (known) =>
        known.name === binding.name &&
        known.importSource === binding.importSource,
    )
  ) {
    use.used.push({ importSource: binding.importSource, name: binding.name });
  }
  return {
    name: binding.name,
    outsideClasses: staticClasses.filter((className) => !isArgument(className)),
    argumentClasses,
    outsideGroups,
    argumentGroups,
  };
}

/**
 * Formats the call that produces a class from its sources.
 *
 * @param name - The function's local name.
 * @param sources - The class sources as expression text, in rendered order.
 * @returns The call expression text.
 *
 * @example
 * formatClassListFunctionCall('mergeClasses', ["'px-4 py-2'", 'extraClass']);
 * // => "mergeClasses('px-4 py-2', extraClass)"
 */
export function formatClassListFunctionCall(
  name: string,
  sources: readonly string[],
): string {
  return `${name}(${sources.join(", ")})`;
}

/**
 * The import statements of the class list functions a render called.
 *
 * @param use - The render's use of the component's functions, if any.
 * @returns One statement per function, e.g.
 *   `import { mergeClasses } from 'class-merge';`; none when no element was
 *   written with a call.
 *
 * @example
 * imports.push(...classListFunctionImports(context.classListFunction));
 */
export function classListFunctionImports(
  use: ClassListFunctionUse | undefined,
): string[] {
  return (use?.used ?? []).map(
    ({ name, importSource }) => `import { ${name} } from '${importSource}';`,
  );
}
