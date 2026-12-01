import type { ElementNode } from "@js-template-engine/types";

import type {
  ClassRuntimeBinding,
  ClassRuntimeCall,
  ClassRuntimeHelper,
  NormalizedComponent,
} from "./normalize";

/** The helper names a runtime binding that declares none is rendered with. */
const DEFAULT_CLASS_RUNTIME_HELPER: ClassRuntimeHelper = {
  hook: "useBem",
  factory: "createBem",
  local: "bem",
};

/**
 * The names a scripted target spells a component's runtime class helper
 * with: the ones the binding declares, else `useBem`, `createBem` and `bem`.
 *
 * @param binding - The component's runtime binding.
 * @returns The hook, the factory and the local name.
 *
 * @example
 * classRuntimeHelperOf(binding).local; // 'bem'
 */
export function classRuntimeHelperOf(
  binding: ClassRuntimeBinding,
): ClassRuntimeHelper {
  return binding.helper ?? DEFAULT_CLASS_RUNTIME_HELPER;
}

/**
 * The bindings and call maps core itself set on a component, under both the
 * current and the deprecated property names. A value outside the set was
 * put there by other code.
 */
const SET_BY_CORE = new WeakSet<object>();

/**
 * Marks a runtime binding or call map as the one core set on a component.
 *
 * @param value - The binding or the call map.
 * @returns The value.
 */
export function setByCore<Value extends object>(value: Value): Value {
  SET_BY_CORE.add(value);
  return value;
}

/**
 * One of a component's two runtime values, read from its current property
 * and its deprecated one. The deprecated property wins where code changed it
 * and left the current one as core set it: replaced there, or removed.
 */
function current<Value extends object>(
  value: Value | undefined,
  deprecated: Value | undefined,
): Value | undefined {
  if (value === undefined || !SET_BY_CORE.has(value)) {
    return value ?? deprecated;
  }
  return deprecated === undefined || !SET_BY_CORE.has(deprecated)
    ? deprecated
    : value;
}

/** A component's runtime class binding and its per-element calls. */
export interface ClassRuntime {
  /** The component-level binding, when the component has one. */
  binding?: ClassRuntimeBinding;
  /** The per-element calls, when the component has any. */
  calls?: ReadonlyMap<ElementNode, ClassRuntimeCall>;
}

/**
 * Reads a component's runtime class binding and calls: from `classRuntime`
 * and `classRuntimeCalls`, or from the deprecated `bemRuntime` and
 * `bemRuntimeCalls` where code set those and left the current properties as
 * core set them, so a component changed under either pair of names renders
 * as changed.
 *
 * @param component - The component, styling extensions applied.
 * @returns The binding and the calls, each absent when the component has
 *   none.
 *
 * @example
 * classRuntimeOf({ ...component, bemRuntimeCalls: remaining }).calls; // remaining
 */
export function classRuntimeOf(component: NormalizedComponent): ClassRuntime {
  const binding = current(component.classRuntime, component.bemRuntime);
  const calls = current(component.classRuntimeCalls, component.bemRuntimeCalls);
  return {
    ...(binding === undefined ? {} : { binding }),
    ...(calls === undefined ? {} : { calls }),
  };
}

/** The component with the given binding and calls under both pairs of names. */
function withClassRuntime(
  component: NormalizedComponent,
  { binding, calls }: ClassRuntime,
): NormalizedComponent {
  const {
    classRuntime: _binding,
    classRuntimeCalls: _calls,
    bemRuntime: _deprecatedBinding,
    bemRuntimeCalls: _deprecatedCalls,
    ...rest
  } = component;
  return {
    ...rest,
    ...(binding === undefined
      ? {}
      : { classRuntime: binding, bemRuntime: binding }),
    ...(calls === undefined
      ? {}
      : { classRuntimeCalls: calls, bemRuntimeCalls: calls }),
  };
}

/**
 * The component a scripted target renders in runtime class mode, without the
 * helper calls of the elements whose class it removes (a `null` class in
 * the target's attributes override). When that leaves no call, the
 * component-level binding goes too, so the target emits no helper import or
 * setup line that nothing would use. The decision is the target's own: the
 * caller says which elements lose their class there.
 *
 * The binding and the calls are read through {@link classRuntimeOf}, and the
 * returned component carries them under `classRuntime` and
 * `classRuntimeCalls`, which a target then reads.
 *
 * @param component - The component, styling extensions applied.
 * @param removesClass - Whether the target renders the element with no class.
 * @returns The component itself when nothing is removed and its current
 *   properties already hold what is read, otherwise a copy with the
 *   remaining calls, and with no binding when none remain.
 *
 * @example
 * withoutRemovedClassRuntimeCalls(
 *   component,
 *   (element) =>
 *     (element.extensions?.example as { attributes?: { class?: unknown } })
 *       ?.attributes?.class === null
 * );
 */
export function withoutRemovedClassRuntimeCalls(
  component: NormalizedComponent,
  removesClass: (element: ElementNode) => boolean,
): NormalizedComponent {
  const { binding, calls } = classRuntimeOf(component);
  const unchanged =
    binding === component.classRuntime && calls === component.classRuntimeCalls;
  if (calls === undefined) {
    return unchanged ? component : withClassRuntime(component, { binding });
  }
  const kept = new Map<ElementNode, ClassRuntimeCall>();
  for (const [element, call] of calls) {
    if (!removesClass(element)) {
      kept.set(element, call);
    }
  }
  if (kept.size === calls.size) {
    return unchanged
      ? component
      : withClassRuntime(component, { binding, calls });
  }
  return withClassRuntime(
    component,
    kept.size > 0 ? { binding, calls: kept } : {},
  );
}

/**
 * @deprecated Use {@link withoutRemovedClassRuntimeCalls} instead; removed in 3.0.0.
 */
export const withoutRemovedBemRuntimeCalls = withoutRemovedClassRuntimeCalls;
