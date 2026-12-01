import type { ElementNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  classRuntimeHelperOf,
  classRuntimeOf,
  setByCore,
  withoutRemovedBemRuntimeCalls,
  withoutRemovedClassRuntimeCalls,
} from "../src/class-runtime";
import type { ClassRuntimeCall, NormalizedComponent } from "../src/normalize";

function element(name: string): ElementNode {
  return { type: "element", tag: "span", attributes: { id: name } };
}

function call(elementName: string | undefined): ClassRuntimeCall {
  return {
    block: "Badge",
    declaresBlock: elementName === undefined,
    elementName,
    staticModifiers: [],
    conditionalModifiers: [],
    contributedClasses: [],
    foldedConditionalClasses: [],
  };
}

const root = element("root");
const label = element("label");

const component: NormalizedComponent = {
  name: "Badge",
  props: {},
  imports: [],
  children: [root, label],
  extensions: {},
  classRuntime: {
    block: "Badge",
    elementSeparator: "__",
    modifierSeparator: "--",
    importSource: "use-bem",
  },
  classRuntimeCalls: new Map([
    [root, call(undefined)],
    [label, call("label")],
  ]),
};

describe("withoutRemovedClassRuntimeCalls", () => {
  it("returns the component itself when the target removes no class", () => {
    expect(withoutRemovedClassRuntimeCalls(component, () => false)).toBe(
      component,
    );
  });

  it("drops the calls of the elements whose class the target removes", () => {
    const result = withoutRemovedClassRuntimeCalls(
      component,
      (candidate) => candidate === root,
    );
    expect(result.classRuntime).toEqual(component.classRuntime);
    expect([...(result.classRuntimeCalls?.keys() ?? [])]).toEqual([label]);
  });

  it("drops the binding once no call remains", () => {
    const result = withoutRemovedClassRuntimeCalls(component, () => true);
    expect(result.classRuntime).toBeUndefined();
    expect(result.classRuntimeCalls).toBeUndefined();
    expect(result.children).toBe(component.children);
  });

  it("leaves a component outside runtime mode as it is", () => {
    const {
      classRuntime: _binding,
      classRuntimeCalls: _calls,
      ...plain
    } = component;
    expect(withoutRemovedClassRuntimeCalls(plain, () => true)).toBe(plain);
  });
});

describe("the deprecated runtime names", () => {
  it("keeps withoutRemovedBemRuntimeCalls as the same function", () => {
    expect(withoutRemovedBemRuntimeCalls).toBe(withoutRemovedClassRuntimeCalls);
  });

  it("reads a component carrying only the deprecated properties", () => {
    const {
      classRuntime: binding,
      classRuntimeCalls: calls,
      ...plain
    } = component;
    const deprecated: NormalizedComponent = {
      ...plain,
      bemRuntime: binding,
      bemRuntimeCalls: calls,
    };
    const kept = withoutRemovedBemRuntimeCalls(
      deprecated,
      (candidate) => candidate === root,
    );
    expect([...(kept.bemRuntimeCalls?.keys() ?? [])]).toEqual([label]);
    expect(kept.bemRuntimeCalls).toBe(kept.classRuntimeCalls);
    const removed = withoutRemovedBemRuntimeCalls(deprecated, () => true);
    expect(removed.bemRuntime).toBeUndefined();
    expect(removed.bemRuntimeCalls).toBeUndefined();
  });
});

describe("classRuntimeOf", () => {
  // A component as core leaves it: each value under both names, marked as
  // core's own.
  const binding = setByCore({ ...component.classRuntime! });
  const calls = setByCore(new Map(component.classRuntimeCalls));
  const applied: NormalizedComponent = {
    ...component,
    classRuntime: setByCore({
      ...binding,
      helper: { hook: "useBem", factory: "createBem", local: "bem" },
    }),
    bemRuntime: binding,
    classRuntimeCalls: calls,
    bemRuntimeCalls: calls,
  };

  it("reads the current properties of a component as core leaves it", () => {
    expect(classRuntimeOf(applied)).toEqual({
      binding: applied.classRuntime,
      calls,
    });
  });

  it("reads calls replaced under the deprecated name", () => {
    const filtered = new Map([[label, call("label")]]);
    const changed = { ...applied, bemRuntimeCalls: filtered };
    expect(classRuntimeOf(changed).calls).toBe(filtered);
    const rendered = withoutRemovedClassRuntimeCalls(changed, () => false);
    expect(rendered.classRuntimeCalls).toBe(filtered);
    expect(rendered.bemRuntimeCalls).toBe(filtered);
    expect(rendered.classRuntime).toBe(applied.classRuntime);
  });

  it("reads a binding replaced under the deprecated name", () => {
    const replaced = { ...binding, importSource: "@scope/bem" };
    expect(classRuntimeOf({ ...applied, bemRuntime: replaced }).binding).toBe(
      replaced,
    );
  });

  it("reads nothing where the deprecated properties were removed", () => {
    const {
      bemRuntime: _binding,
      bemRuntimeCalls: _calls,
      ...removed
    } = applied;
    expect(classRuntimeOf(removed)).toEqual({});
    const rendered = withoutRemovedClassRuntimeCalls(removed, () => false);
    expect(rendered.classRuntime).toBeUndefined();
    expect(rendered.classRuntimeCalls).toBeUndefined();
  });

  it("reads values replaced under the current names", () => {
    const filtered = new Map([[root, call(undefined)]]);
    expect(
      classRuntimeOf({ ...applied, classRuntimeCalls: filtered }).calls,
    ).toBe(filtered);
  });

  it("reads a component carrying only one pair of names", () => {
    expect(classRuntimeOf(component)).toEqual({
      binding: component.classRuntime,
      calls: component.classRuntimeCalls,
    });
    expect(
      classRuntimeOf({
        ...component,
        classRuntime: undefined,
        classRuntimeCalls: undefined,
        bemRuntime: binding,
        bemRuntimeCalls: calls,
      }),
    ).toEqual({ binding, calls });
  });
});

describe("classRuntimeHelperOf", () => {
  it("names the helper the binding declares", () => {
    expect(
      classRuntimeHelperOf({
        ...component.classRuntime!,
        helper: { hook: "useNames", factory: "createNames", local: "names" },
      }),
    ).toEqual({ hook: "useNames", factory: "createNames", local: "names" });
  });

  it("falls back to the use-bem names", () => {
    expect(classRuntimeHelperOf(component.classRuntime!)).toEqual({
      hook: "useBem",
      factory: "createBem",
      local: "bem",
    });
  });
});
