import type { ElementNode } from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import * as emitter from "../src/emitter";
import * as core from "../src/index";
import type {
  BemConditionalModifier,
  BemRuntimeBinding,
  BemRuntimeCall,
  ClassRuntimeBinding,
  ClassRuntimeCall,
  CollapseVocabulary,
  ConditionalModifier,
  NormalizedComponent,
  StylingExtension,
} from "../src/index";

const badge: NormalizedComponent = {
  name: "Badge",
  props: {},
  imports: [],
  children: [
    {
      type: "element",
      tag: "span",
      attributes: {
        class: "Badge",
        style: { "&.Badge--solid": { color: "red" } },
      },
    },
  ],
  extensions: {},
};

const vocabulary: CollapseVocabulary = {
  baseClass: "Badge",
  modifierSeparator: "--",
};

const call: ClassRuntimeCall = {
  block: "Badge",
  declaresBlock: true,
  staticModifiers: [],
  conditionalModifiers: [],
  contributedClasses: ["Badge"],
  foldedConditionalClasses: [],
};

describe("the deprecated names", () => {
  it("exports each function under its earlier name", () => {
    expect(core.formatBemCall).toBe(core.formatClassRuntimeCall);
    expect(emitter.withoutRemovedBemRuntimeCalls).toBe(
      emitter.withoutRemovedClassRuntimeCalls,
    );
  });

  it("keeps each type assignable both ways", () => {
    const earlierCall: BemRuntimeCall = call;
    const laterCall: ClassRuntimeCall = earlierCall;
    const earlierModifier: BemConditionalModifier = {
      modifier: "solid",
      condition: "solid",
    };
    const laterModifier: ConditionalModifier = earlierModifier;
    const earlierBinding: BemRuntimeBinding = {
      block: "Badge",
      elementSeparator: "__",
      modifierSeparator: "--",
      importSource: "use-bem",
    };
    const laterBinding: ClassRuntimeBinding = earlierBinding;
    expect([laterCall, laterModifier, laterBinding]).toEqual([
      call,
      earlierModifier,
      earlierBinding,
    ]);
  });

  it("formats a call under the helper name it is given, bem by default", () => {
    expect(core.formatBemCall("icon", ["large"], [])).toBe(
      "bem('icon', 'large')",
    );
    expect(core.formatClassRuntimeCall("icon", ["large"], [], "names")).toBe(
      "names('icon', 'large')",
    );
    expect(core.formatClassRuntimeCall(undefined, [], [], "names")).toBe(
      "names()",
    );
  });

  it("joins trailing classes after the call", () => {
    expect(
      core.formatClassRuntimeCall("panel", ["wide"], [], "bem", [
        "is-open",
        "is-busy",
      ]),
    ).toBe("bem('panel', 'wide') + ' is-open is-busy'");
  });

  it("reads an extension that declares only collapseVocabulary", () => {
    const earlier: StylingExtension = {
      key: "earlier",
      kind: "styling",
      classKind: "semantic",
      contributeClasses: () => [],
      collapseVocabulary: () => vocabulary,
    };
    const { component } = core.applyStylingExtensions(badge, [earlier]);
    const [element] = component.children as ElementNode[];
    expect(component.collapseVocabulary?.get(element)).toEqual([vocabulary]);
    expect(
      component.selfCompoundClasses?.get(element)?.[0]("Badge--solid"),
    ).toEqual({
      form: "single-class",
      ownerClass: "Badge",
      className: "Badge--solid",
    });
    expect(
      core.process(
        { type: "component", name: "Badge", children: badge.children },
        { extensions: [earlier] },
      ).files[0].content,
    ).toContain(".Badge--solid {");
  });

  it("prefers selfCompoundClassReader where an extension declares both", () => {
    const both: StylingExtension = {
      key: "both",
      kind: "styling",
      classKind: "semantic",
      contributeClasses: () => [],
      selfCompoundClassReader: () => () => ({ form: "as-written" }),
      collapseVocabulary: () => ({
        baseClass: "Other",
        modifierSeparator: "--",
      }),
    };
    const { component } = core.applyStylingExtensions(badge, [both]);
    const [element] = component.children as ElementNode[];
    expect(component.collapseVocabulary?.get(element)).toEqual([
      { baseClass: "Other", modifierSeparator: "--" },
    ]);
    expect(
      component.selfCompoundClasses
        ?.get(element)
        ?.map((reader) => reader("Other--solid")),
    ).toEqual([{ form: "as-written" }]);
  });

  it("fills the collapseVocabulary map under a naming extension, for code written against it", () => {
    const naming = core.createNamingExtension(
      {
        key: "joined",
        component: "component",
        part: "part",
        modifiers: "modifiers",
      },
      {
        separators: { part: "__", modifier: "--" },
        component: (name) => name.toLowerCase(),
        part: (component, part) => `${component}__${part}`,
        modifier: (base, modifier) => `${base}--${modifier}`,
        state: (base, state) => `${base}--${state}`,
      },
    );
    const card: NormalizedComponent = {
      name: "Card",
      props: {},
      imports: [],
      children: [{ type: "element", tag: "div", naming: {} }],
      extensions: {},
    };
    const { component } = core.applyStylingExtensions(card, [naming]);
    const [element] = component.children as ElementNode[];
    const style = { "&.card--large": { padding: "2rem" } };
    const vocabulary = component.collapseVocabulary?.get(element);
    expect(vocabulary).toEqual([
      {
        baseClass: "card",
        modifierSeparator: "--",
        block: "card",
        elementSeparator: "__",
      },
    ]);
    expect(core.serializeRules(".card", style, vocabulary)).toEqual([
      ".card--large {\n  padding: 2rem;\n}",
    ]);
    expect(core.serializeRulesScss(".card", style, vocabulary)).toBe(
      ".card {\n  &--large {\n    padding: 2rem;\n  }\n}",
    );
  });

  it("sets the runtime binding and calls under both names", () => {
    const runtime = (helper: boolean): StylingExtension => ({
      key: "runtime",
      kind: "styling",
      classKind: "semantic",
      contributeClasses: () => ["Badge"],
      runtime: {
        importSource: "use-bem",
        elementSeparator: "__",
        modifierSeparator: "--",
        ...(helper
          ? { helper: { hook: "useBem", factory: "createBem", local: "bem" } }
          : {}),
        call: () => call,
      },
    });
    const earlierBinding = {
      block: "Badge",
      elementSeparator: "__",
      modifierSeparator: "--",
      importSource: "use-bem",
    };
    const plain = core.applyStylingExtensions(badge, [
      runtime(false),
    ]).component;
    expect(plain.classRuntime).toEqual(earlierBinding);
    expect(plain.bemRuntime).toEqual(earlierBinding);
    expect(plain.bemRuntimeCalls).toBe(plain.classRuntimeCalls);
    expect(plain.classRuntimeCalls?.size).toBe(1);

    const named = core.applyStylingExtensions(badge, [runtime(true)]).component;
    expect(named.bemRuntime).toEqual(earlierBinding);
    expect(named.classRuntime).toEqual({
      ...earlierBinding,
      helper: { hook: "useBem", factory: "createBem", local: "bem" },
    });
  });
});
