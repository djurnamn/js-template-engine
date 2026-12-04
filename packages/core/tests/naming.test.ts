import type {
  ElementNode,
  Template,
  TemplateNode,
} from "@js-template-engine/types";
import { describe, expect, it } from "vitest";

import {
  isNamed,
  namesAnyNode,
  namesItself,
  namingKeyMapsOf,
  namingScopeOf,
  resolveArmNaming,
  resolveNaming,
  type NamingKeys,
  type NamingScope,
} from "../src/naming";
import {
  createNamingExtension,
  type NamingConvention,
} from "../src/naming-extension";
import { process } from "../src/process";
import { reactTarget } from "./support/targets";
import { TemplateError } from "../src/TemplateError";
import { validateTemplate } from "../src/validate";
import type { VariantArm } from "../src/variants";

const elementNode = (rest: Partial<ElementNode> = {}): ElementNode => ({
  type: "element",
  tag: "div",
  ...rest,
});

const bemKeys: NamingKeys = {
  key: "bem",
  component: "block",
  part: "element",
  modifiers: "modifiers",
};
const suitKeys: NamingKeys = {
  key: "suit",
  component: "componentName",
  part: "descendantName",
  modifiers: "modifiers",
  states: "states",
};
const thirdKeys = {
  key: "third",
  component: "root",
  part: "piece",
  modifiers: "flags",
  states: "conditions",
} as const;
/** The key maps a build with both first-party conventions as sources reads. */
const KEY_MAPS = { bem: bemKeys, suit: suitKeys };
const named = (
  element: ElementNode,
  keyMaps: Record<string, NamingKeys> = KEY_MAPS,
): boolean => namesItself(element, keyMaps);

const scope = (rest: Partial<NamingScope> = {}): NamingScope => ({
  componentName: "Button",
  namesNodes: true,
  keyMaps: KEY_MAPS,
  ...rest,
});

/** A convention marking each name with the source it was read from. */
const marking: NamingConvention = {
  component: (name, source) => `${name}@${source}`,
  part: (componentClass, part, source) => `${componentClass}/${part}@${source}`,
  modifier: (baseClass, modifier, source) =>
    `${baseClass}+${modifier}@${source}`,
  state: (_baseClass, state, source) => `is-${state}@${source}`,
};
const third = createNamingExtension(thirdKeys, marking, {
  sources: [bemKeys, suitKeys],
});

const classesOf = (
  children: TemplateNode[],
  extensions = [third],
  name = "Button",
): string => {
  const template: Template = { type: "component", name, children };
  // The markup on one line, whatever the line breaks between tags.
  return process(template, { extensions }).files[0].content.replace(
    /\n\s*>/g,
    ">",
  );
};

function validationErrors(template: unknown): Array<[string, string]> {
  try {
    validateTemplate(template as Template);
  } catch (error) {
    const caught = error as TemplateError;
    return (caught.errors ?? [caught]).map((detail) => [
      detail.nodePath ?? "",
      detail.message,
    ]);
  }
  return [];
}

describe("the key maps a build reads", () => {
  it("holds nothing of its own: no convention is known without being passed", () => {
    expect(namingKeyMapsOf()).toEqual({});
    expect(namingKeyMapsOf([{ key: "react" }, { key: "utilities" }])).toEqual(
      {},
    );
  });

  it("holds the map of each naming extension in the build", () => {
    const alone = createNamingExtension(thirdKeys, marking);
    expect(namingKeyMapsOf([alone])).toEqual({ third: thirdKeys });
  });

  it("adds the key maps a naming extension is given as sources", () => {
    const keyMaps = namingKeyMapsOf([third]);
    expect(Object.keys(keyMaps)).toEqual(["bem", "suit", "third"]);
    expect(keyMaps.bem).toBe(bemKeys);
    expect(keyMaps.third.component).toBe("root");
  });

  it("lets a convention in the build speak for its own block over another's source", () => {
    const stale: NamingKeys = { ...thirdKeys, component: "stale" };
    const other = createNamingExtension(
      { key: "other", component: "c", part: "p", modifiers: "m" },
      marking,
      { sources: [stale] },
    );
    expect(namingKeyMapsOf([other, third]).third.component).toBe("root");
  });

  it("leaves the block of a convention that is neither passed nor a source unread", () => {
    const alone = createNamingExtension(thirdKeys, marking);
    const output = process(
      {
        type: "component",
        name: "Button",
        children: [elementNode({ extensions: { bem: { block: "card" } } })],
      },
      { extensions: [alone] },
    );
    expect(output.files[0].content).toBe("<div></div>\n");
    expect(output.warnings).toEqual([]);
  });
});

describe("namesItself", () => {
  it("holds for a naming object, an empty one included", () => {
    expect(named(elementNode({ naming: {} }))).toBe(true);
    expect(named(elementNode({ naming: { part: "icon" } }))).toBe(true);
  });

  it("holds for a convention block with one of its naming keys", () => {
    expect(named(elementNode({ extensions: { bem: { block: "card" } } }))).toBe(
      true,
    );
    expect(
      named(elementNode({ extensions: { suit: { states: ["open"] } } })),
    ).toBe(true);
  });

  it("does not hold without a name, with naming: false, or for other blocks", () => {
    expect(named(elementNode())).toBe(false);
    expect(named(elementNode({ naming: false }))).toBe(false);
    expect(named(elementNode({ extensions: { bem: {} } }))).toBe(false);
    expect(named(elementNode({ extensions: { react: { tag: "a" } } }))).toBe(
      false,
    );
    // A convention outside the key maps is not read.
    expect(named(elementNode({ extensions: { third: { root: "x" } } }))).toBe(
      false,
    );
    expect(
      named(
        elementNode({ extensions: { third: { root: "x" } } }),
        namingKeyMapsOf([third]),
      ),
    ).toBe(true);
  });
});

describe("namesAnyNode and namingScopeOf", () => {
  it("finds a named element at any depth, through every container", () => {
    const named = elementNode({ naming: { part: "icon" } });
    const containers: TemplateNode[][] = [
      [elementNode({ children: [named] })],
      [{ type: "fragment", children: [named] }],
      [{ type: "slot", fallback: [named] }],
      [
        {
          type: "conditional",
          conditions: [{ statement: "if", condition: "a", children: [named] }],
        },
      ],
      [{ type: "iteration", items: "items", item: "item", children: [named] }],
    ];
    for (const children of containers) {
      expect(namesAnyNode(children)).toBe(true);
    }
    expect(
      namesAnyNode([
        elementNode({ children: [elementNode({ naming: false })] }),
      ]),
    ).toBe(false);
  });

  it("builds a component's scope", () => {
    expect(
      namingScopeOf({ name: "Card", children: [elementNode({ naming: {} })] }, [
        third,
      ]),
    ).toEqual({
      componentName: "Card",
      namesNodes: true,
      namesNodesByConventionKeys: false,
      keyMaps: namingKeyMapsOf([third]),
    });
    expect(namingScopeOf({ children: [elementNode()] })).toEqual({
      namesNodes: false,
      namesNodesByConventionKeys: false,
      keyMaps: {},
    });
  });

  it("records whether an element or arm is written in a convention block the build reads", () => {
    const keyed = elementNode({
      children: [elementNode({ extensions: { bem: { element: "icon" } } })],
    });
    expect(
      namingScopeOf({ children: [keyed] }, [third]).namesNodesByConventionKeys,
    ).toBe(true);
    // A block of a convention the build does not read names nothing.
    expect(
      namingScopeOf({ children: [keyed] }).namesNodesByConventionKeys,
    ).toBe(false);
    const arm = (block: Record<string, unknown>): ElementNode =>
      elementNode({
        variants: [{ condition: "open", extensions: { bem: block } }],
      });
    expect(
      namingScopeOf({ children: [arm({ modifier: "open" })] }, [third])
        .namesNodesByConventionKeys,
    ).toBe(true);
    // An empty arm block holds nothing a convention reads.
    expect(
      namingScopeOf({ children: [arm({})] }, [third])
        .namesNodesByConventionKeys,
    ).toBe(false);
  });
});

describe("isNamed: the automatic root", () => {
  it("names an element with no element above it in a component that names a node", () => {
    expect(isNamed(elementNode(), false, scope())).toBe(true);
    expect(isNamed(elementNode(), true, scope())).toBe(false);
  });

  it("leaves a component that names nothing untouched", () => {
    expect(isNamed(elementNode(), false, scope({ namesNodes: false }))).toBe(
      false,
    );
  });

  it("names every component's root under root: 'always'", () => {
    expect(
      isNamed(elementNode(), false, scope({ namesNodes: false }), "always"),
    ).toBe(true);
    expect(
      isNamed(elementNode(), true, scope({ namesNodes: false }), "always"),
    ).toBe(false);
  });

  it("opts a root out with naming: false, under either root option", () => {
    const optedOut = elementNode({ naming: false });
    expect(isNamed(optedOut, false, scope())).toBe(false);
    expect(isNamed(optedOut, false, scope(), "always")).toBe(false);
  });

  it("names a node that names itself wherever it is", () => {
    expect(isNamed(elementNode({ naming: {} }), true, scope())).toBe(true);
  });
});

describe("isNamed: a root whose variants need a class", () => {
  const withVariants = (
    variants: ElementNode["variants"],
    rest: Partial<ElementNode> = {},
  ): ElementNode => elementNode({ variants, ...rest });
  const namesNothing = scope({ namesNodes: false });
  const stated = withVariants([{ condition: "disabled", state: "disabled" }]);

  it("is named as the component for an arm with a modifier, a state or a style", () => {
    expect(isNamed(stated, false, namesNothing)).toBe(true);
    expect(
      isNamed(
        withVariants([{ condition: "wide", modifier: "wide" }]),
        false,
        namesNothing,
      ),
    ).toBe(true);
    expect(
      isNamed(
        withVariants([
          { prop: "size", values: { small: { style: { padding: "2px" } } } },
        ]),
        false,
        namesNothing,
      ),
    ).toBe(true);
    expect(isNamed(elementNode(), false, namesNothing)).toBe(false);
  });

  it("is left unnamed when its arms carry only classes", () => {
    expect(
      isNamed(
        withVariants([
          { condition: "disabled", class: "opacity-50" },
          { prop: "size", values: { default: { class: "h-9" }, sm: {} } },
        ]),
        false,
        namesNothing,
      ),
    ).toBe(false);
  });

  it("leaves an element with an element above it unnamed", () => {
    expect(isNamed(stated, true, namesNothing)).toBe(false);
  });

  it("keeps naming: false and a reference to another component unnamed", () => {
    expect(isNamed({ ...stated, naming: false }, false, namesNothing)).toBe(
      false,
    );
    expect(isNamed({ ...stated, tag: "ActionMenu" }, false, namesNothing)).toBe(
      false,
    );
  });

  it("leaves a root or arm written in a convention block the build reads as its keys say", () => {
    const keyedArm = withVariants([
      {
        condition: "disabled",
        modifier: "off",
        extensions: { bem: { modifier: "off" } },
      },
    ]);
    expect(isNamed(keyedArm, false, namesNothing)).toBe(false);
    // A block the build does not read is inert.
    expect(
      isNamed(keyedArm, false, scope({ namesNodes: false, keyMaps: {} })),
    ).toBe(true);
  });

  it("does not count an empty convention block on an arm", () => {
    const withEmptyBlock = withVariants([
      { condition: "disabled", state: "disabled" },
      { condition: "open", extensions: { bem: {} } },
    ]);
    expect(isNamed(withEmptyBlock, false, namesNothing)).toBe(true);
  });

  it("names a root with abstract modifier or state keys beside convention keys elsewhere", () => {
    const keyedElsewhere = scope({
      namesNodes: false,
      namesNodesByConventionKeys: true,
    });
    expect(isNamed(stated, false, keyedElsewhere)).toBe(true);
  });

  it("leaves a root whose arms carry only styles as before where convention keys are written elsewhere", () => {
    const styled = withVariants([
      { condition: "danger", style: { color: "red" } },
    ]);
    expect(isNamed(styled, false, namesNothing)).toBe(true);
    expect(
      isNamed(
        styled,
        false,
        scope({ namesNodes: false, namesNodesByConventionKeys: true }),
      ),
    ).toBe(false);
  });
});

describe("resolveNaming: the scope", () => {
  it("defaults the component to the template's declared name", () => {
    expect(
      resolveNaming(
        elementNode({ naming: { part: "icon" } }),
        [elementNode()],
        scope(),
        {
          key: "bem",
        },
      ),
    ).toEqual({
      component: "Button",
      scope: "template",
      part: "icon",
      modifiers: [],
      states: [],
      sources: {
        component: "naming",
        part: "naming",
        modifiers: "naming",
        states: "naming",
      },
    });
  });

  it("names a node with an empty naming as the component itself", () => {
    const naming = resolveNaming(
      elementNode({ naming: {} }),
      [elementNode()],
      scope(),
      {
        key: "bem",
      },
    );
    expect(naming?.component).toBe("Button");
    expect(naming?.part).toBeUndefined();
  });

  it("resolves the automatic root as the component", () => {
    expect(
      resolveNaming(elementNode(), [], scope(), { key: "bem" }),
    ).toMatchObject({
      component: "Button",
      scope: "template",
    });
    expect(
      resolveNaming(elementNode(), [elementNode()], scope(), { key: "bem" }),
    ).toBeUndefined();
    expect(
      resolveNaming(elementNode(), [], scope({ namesNodes: false }), {
        key: "bem",
      }),
    ).toBeUndefined();
    expect(
      resolveNaming(elementNode(), [], scope({ namesNodes: false }), {
        key: "bem",
        root: "always",
      }),
    ).toMatchObject({ component: "Button" });
    expect(
      resolveNaming(elementNode({ naming: false }), [], scope(), {
        key: "bem",
      }),
    ).toBeUndefined();
  });

  it("lets a root name itself otherwise", () => {
    expect(
      resolveNaming(elementNode({ naming: { part: "wrapper" } }), [], scope(), {
        key: "bem",
      }),
    ).toMatchObject({ component: "Button", part: "wrapper" });
  });

  it("redeclares the component for the node and its descendants, nearest first", () => {
    const outer = elementNode({ naming: { component: "Menu" } });
    const inner = elementNode({ naming: { component: "MenuItem" } });
    const leaf = elementNode({ naming: { part: "label" } });
    expect(resolveNaming(outer, [], scope(), { key: "bem" })).toMatchObject({
      component: "Menu",
      scope: "node",
    });
    expect(resolveNaming(leaf, [outer], scope(), { key: "bem" })).toMatchObject(
      { component: "Menu", scope: "ancestor", part: "label" },
    );
    expect(
      resolveNaming(leaf, [outer, inner], scope(), { key: "bem" }),
    ).toMatchObject({ component: "MenuItem", scope: "ancestor" });
  });

  it("does not take a part as a scope", () => {
    const part = elementNode({ naming: { part: "body" } });
    expect(
      resolveNaming(
        elementNode({ naming: { part: "title" } }),
        [part],
        scope(),
        {
          key: "bem",
        },
      ),
    ).toMatchObject({ component: "Button", scope: "template" });
  });

  it("starts a scope from a convention's component key, for it and for the others", () => {
    const keyed = elementNode({ extensions: { bem: { block: "DjuiBadge" } } });
    const leaf = elementNode({ naming: { part: "dot" } });
    const forBem = resolveNaming(leaf, [keyed], scope(), { key: "bem" });
    expect(forBem).toMatchObject({ component: "DjuiBadge", scope: "ancestor" });
    expect(forBem?.sources.component).toBe("own-key");
    const forSuit = resolveNaming(leaf, [keyed], scope(), { key: "suit" });
    expect(forSuit).toMatchObject({ component: "DjuiBadge" });
    expect(forSuit?.sources.component).toBe("other-key");
  });

  it("is undefined for a named node with no component to belong to", () => {
    expect(
      resolveNaming(
        elementNode({ naming: { part: "icon" } }),
        [],
        scope({ componentName: undefined }),
        { key: "bem" },
      ),
    ).toBeUndefined();
  });
});

describe("resolveNaming: the precedence of each part", () => {
  const everything = elementNode({
    naming: {
      component: "Abstract",
      part: "abstractPart",
      modifiers: ["abstractModifier"],
      states: ["abstractState"],
    },
    extensions: {
      bem: { block: "own", element: "ownPart", modifiers: ["ownModifier"] },
    },
  });

  it("takes the convention's own key first, written as given", () => {
    const naming = resolveNaming(everything, [], scope(), { key: "bem" });
    expect(naming).toMatchObject({
      component: "own",
      part: "ownPart",
      modifiers: ["ownModifier"],
      // BEM's block has no states key, so the states are the abstract ones.
      states: ["abstractState"],
    });
    expect(naming?.sources).toEqual({
      component: "own-key",
      part: "own-key",
      modifiers: "own-key",
      states: "naming",
    });
  });

  it("takes the abstract naming before another convention key", () => {
    const naming = resolveNaming(everything, [], scope(), { key: "suit" });
    expect(naming).toMatchObject({
      component: "Abstract",
      part: "abstractPart",
      modifiers: ["abstractModifier"],
    });
    expect(naming?.sources.component).toBe("naming");
  });

  it("reads another convention's key where nothing else gives the part", () => {
    const naming = resolveNaming(
      elementNode({
        extensions: {
          bem: { block: "mk-alert", element: "icon", modifiers: ["raised"] },
        },
      }),
      [],
      scope(),
      { key: "suit" },
    );
    expect(naming).toMatchObject({
      component: "mk-alert",
      part: "icon",
      modifiers: ["raised"],
    });
    expect(naming?.sources).toMatchObject({
      component: "other-key",
      part: "other-key",
      modifiers: "other-key",
    });
  });

  it("lets each key stand for its own part", () => {
    const naming = resolveNaming(
      elementNode({
        naming: { modifiers: ["large"] },
        extensions: { bem: { element: "icon" } },
      }),
      [elementNode()],
      scope(),
      { key: "bem" },
    );
    expect(naming).toMatchObject({
      component: "Button",
      scope: "template",
      part: "icon",
      modifiers: ["large"],
    });
    expect(naming?.sources).toMatchObject({
      component: "naming",
      part: "own-key",
      modifiers: "naming",
    });
  });

  it("names a node by a convention key alone, in every convention", () => {
    const keyed = elementNode({
      extensions: { suit: { descendantName: "label" } },
    });
    for (const key of ["bem", "suit"]) {
      expect(
        resolveNaming(keyed, [elementNode()], scope(), { key }),
      ).toMatchObject({
        component: "Button",
        part: "label",
      });
    }
  });

  it("drops empty names, and reads an empty own list as the list", () => {
    const naming = resolveNaming(
      elementNode({
        naming: { part: " ", modifiers: ["", "large"] },
        extensions: { bem: { block: "", modifiers: [] } },
      }),
      [],
      scope(),
      { key: "bem" },
    );
    expect(naming).toMatchObject({ component: "Button", modifiers: [] });
    expect(naming?.part).toBeUndefined();
  });

  describe("keys of two other conventions and no naming", () => {
    const keyMaps = namingKeyMapsOf([third]);
    const both = elementNode({
      extensions: {
        bem: { block: "card", element: "title", modifiers: ["a"] },
        suit: {
          componentName: "Card",
          descendantName: "title",
          modifiers: ["a"],
        },
      },
    });

    it("report each part the convention cannot tell which to read", () => {
      const conflicts: string[] = [];
      resolveNaming(both, [], scope({ keyMaps }), {
        key: "third",
        onConflict: (message) => conflicts.push(message),
      });
      expect(conflicts).toEqual([
        "The node's component is written under 'extensions.bem.block' and 'extensions.suit.componentName' and not under 'naming', so the third extension cannot tell which to read; give the node's 'naming' a 'component'",
        "The node's part is written under 'extensions.bem.element' and 'extensions.suit.descendantName' and not under 'naming', so the third extension cannot tell which to read; give the node's 'naming' a 'part'",
        "The node's modifiers is written under 'extensions.bem.modifiers' and 'extensions.suit.modifiers' and not under 'naming', so the third extension cannot tell which to read; give the node's 'naming' its 'modifiers'",
      ]);
    });

    it("are no conflict for either of the two, which reads its own", () => {
      const conflicts: string[] = [];
      for (const key of ["bem", "suit"]) {
        resolveNaming(both, [], scope({ keyMaps }), {
          key,
          onConflict: (message) => conflicts.push(message),
        });
      }
      expect(conflicts).toEqual([]);
    });

    it("are settled by naming, or by the convention own key", () => {
      const conflicts: string[] = [];
      const reader = {
        key: "third",
        onConflict: (message: string) => conflicts.push(message),
      };
      resolveNaming(
        {
          ...both,
          naming: { component: "Card", part: "title", modifiers: ["a"] },
        },
        [],
        scope({ keyMaps }),
        reader,
      );
      resolveNaming(
        {
          ...both,
          extensions: {
            ...both.extensions,
            third: { root: "c", piece: "t", flags: [] },
          },
        },
        [],
        scope({ keyMaps }),
        reader,
      );
      expect(conflicts).toEqual([]);
    });

    it("fail processing, once per part, with the node path", () => {
      let caught: TemplateError | undefined;
      try {
        classesOf([elementNode({ children: [both] })]);
      } catch (error) {
        caught = error as TemplateError;
      }
      const details = caught?.errors ?? (caught ? [caught] : []);
      expect(details.map((detail) => detail.nodePath)).toEqual([
        "children[0].children[0]",
        "children[0].children[0]",
        "children[0].children[0]",
      ]);
    });
  });
});

describe("resolveArmNaming", () => {
  const arm = (rest: Partial<VariantArm>): VariantArm => ({
    condition: "x",
    classes: [],
    ...rest,
  });
  const keyMaps = namingKeyMapsOf([third]);

  it("reads the arm's own modifier or state", () => {
    expect(
      resolveArmNaming(arm({ modifier: "large" }), { keyMaps }, { key: "bem" }),
    ).toEqual({ kind: "modifier", name: "large", source: "naming" });
    expect(
      resolveArmNaming(arm({ state: "open" }), { keyMaps }, { key: "bem" }),
    ).toEqual({ kind: "state", name: "open", source: "naming" });
    expect(
      resolveArmNaming(arm({}), { keyMaps }, { key: "bem" }),
    ).toBeUndefined();
  });

  it("takes the convention's own block first", () => {
    const overridden = arm({
      modifier: "large",
      extensions: { bem: { modifier: "lg" }, suit: { state: "big" } },
    });
    expect(resolveArmNaming(overridden, { keyMaps }, { key: "bem" })).toEqual({
      kind: "modifier",
      name: "lg",
      source: "own-key",
    });
    expect(resolveArmNaming(overridden, { keyMaps }, { key: "suit" })).toEqual({
      kind: "state",
      name: "big",
      source: "own-key",
    });
    // Another convention reads the arm's own name before either block.
    expect(resolveArmNaming(overridden, { keyMaps }, { key: "third" })).toEqual(
      { kind: "modifier", name: "large", source: "naming" },
    );
  });

  it("takes no state from a convention without a states key", () => {
    expect(
      resolveArmNaming(
        arm({ state: "open", extensions: { bem: { state: "opened" } } }),
        { keyMaps },
        { key: "bem" },
      ),
    ).toEqual({ kind: "state", name: "open", source: "naming" });
  });

  it("reads another convention's block for an arm naming neither itself", () => {
    expect(
      resolveArmNaming(
        arm({ extensions: { bem: { modifier: "lg" } } }),
        { keyMaps },
        { key: "suit" },
      ),
    ).toEqual({ kind: "modifier", name: "lg", source: "other-key" });
  });

  it("reports the blocks of two other conventions and no name of its own", () => {
    const conflicts: string[] = [];
    resolveArmNaming(
      arm({
        extensions: { bem: { modifier: "lg" }, suit: { modifier: "large" } },
      }),
      { keyMaps },
      { key: "third", onConflict: (message) => conflicts.push(message) },
    );
    expect(conflicts).toEqual([
      "The variant arm's modifier or state is written under 'extensions.bem' and 'extensions.suit' and not as the arm's own 'modifier' or 'state', so the third extension cannot tell which to read; give the arm a 'modifier' or a 'state'",
    ]);
  });
});

describe("createNamingExtension", () => {
  it("describes itself: its key map, its root option and the keys it reads", () => {
    expect(third.naming).toEqual({
      keys: thirdKeys,
      root: "named-components",
      sources: [bemKeys, suitKeys],
    });
    expect(third.overrideKeys).toEqual({
      node: ["root", "piece", "flags", "conditions"],
      variant: ["modifier", "state"],
    });
    const stateless = createNamingExtension(
      { key: "plain", component: "c", part: "p", modifiers: "m" },
      marking,
    );
    expect(stateless.overrideKeys).toEqual({
      node: ["c", "p", "m"],
      variant: ["modifier"],
    });
  });

  it("rejects a root outside its values", () => {
    expect(() =>
      createNamingExtension(thirdKeys, marking, { root: "never" as never }),
    ).toThrow("'root' must be 'named-components' or 'always'; got 'never'");
  });

  it("tells the convention where each name was written", () => {
    const output = classesOf([
      elementNode({
        children: [
          elementNode({
            naming: { part: "abstract", modifiers: ["m"], states: ["s"] },
          }),
          elementNode({
            extensions: { third: { piece: "own", flags: ["f"] } },
          }),
          elementNode({ extensions: { bem: { element: "other" } } }),
        ],
      }),
    ]);
    expect(output).toContain('<div class="Button@naming">');
    expect(output).toContain(
      'class="Button@naming/abstract@naming Button@naming/abstract@naming+m@naming is-s@naming"',
    );
    expect(output).toContain(
      'class="Button@naming/own@own-key Button@naming/own@own-key+f@own-key"',
    );
    expect(output).toContain('class="Button@naming/other@other-key"');
  });

  it("names the root automatically only in a component that names a node", () => {
    expect(classesOf([elementNode({ children: [elementNode()] })])).toBe(
      "<div><div></div></div>\n",
    );
    expect(
      classesOf([
        elementNode({ naming: false, children: [elementNode({ naming: {} })] }),
      ]),
    ).toBe('<div><div class="Button@naming"></div></div>\n');
  });

  it("names a root that carries variants in a component that names nothing, as naming: {} would", () => {
    const root = (rest: Partial<ElementNode> = {}): ElementNode =>
      elementNode({
        variants: [
          { condition: "large", modifier: "large" },
          { condition: "disabled", state: "disabled" },
        ],
        children: [elementNode()],
        ...rest,
      });
    const output = classesOf([root()]);
    expect(output).toBe(classesOf([root({ naming: {} })]));
    expect(output).toContain('<div class="Button@naming"><div></div></div>');
    expect(output).toContain('if large: class="Button@naming+large@naming"');
    expect(output).toContain('if disabled: class="is-disabled@naming"');
    expect(output).not.toContain("data-jte");
  });

  it("names such a root beside a descendant written in convention keys, which keeps its keys", () => {
    const output = classesOf([
      elementNode({
        variants: [{ condition: "large", modifier: "large" }],
        children: [elementNode({ extensions: { third: { root: "Card" } } })],
      }),
    ]);
    expect(output).toContain('<div class="Button@naming">');
    expect(output).toContain('if large: class="Button@naming+large@naming"');
    expect(output).toContain('<div class="Card@own-key">');
  });

  it("leaves a root whose arms are written in the convention's keys as its keys say", () => {
    const output = classesOf([
      elementNode({
        variants: [
          {
            condition: "large",
            modifier: "large",
            extensions: { third: { modifier: "lg" } },
          },
        ],
      }),
    ]);
    expect(output).not.toContain("class=");
  });

  it("names several elements with no element above them, through every container", () => {
    const output = classesOf([
      {
        type: "fragment",
        children: [
          elementNode({ tag: "header" }),
          {
            type: "conditional",
            conditions: [
              {
                statement: "if",
                condition: "open",
                children: [
                  elementNode({ tag: "main", naming: { part: "body" } }),
                ],
              },
            ],
          },
          { type: "slot", fallback: [elementNode({ tag: "footer" })] },
        ],
      },
    ]);
    expect(output).toContain('<header class="Button@naming">');
    expect(output).toContain('<main class="Button@naming/body@naming">');
    expect(output).toContain('<footer class="Button@naming">');
  });

  it("names every root under root: 'always'", () => {
    const always = createNamingExtension(thirdKeys, marking, {
      root: "always",
      sources: [bemKeys, suitKeys],
    });
    expect(
      classesOf([elementNode({ children: [elementNode()] })], [always]),
    ).toBe('<div class="Button@naming"><div></div></div>\n');
    expect(classesOf([elementNode({ naming: false })], [always])).toBe(
      "<div></div>\n",
    );
  });

  it("uses the processing component name for a node array", () => {
    const result = process([elementNode({ naming: {} })], {
      extensions: [third],
      componentName: "Chip",
    });
    expect(result.files[0].content).toContain('class="Chip@naming"');
  });

  it("writes an arm's modifier and state, with its own block as an override", () => {
    const output = classesOf([
      elementNode({
        naming: {},
        variants: [
          { condition: "a", modifier: "large" },
          { condition: "b", state: "open" },
          {
            condition: "c",
            modifier: "wide",
            extensions: { third: { modifier: "w" } },
          },
          { condition: "d", extensions: { suit: { state: "busy" } } },
        ],
      }),
    ]);
    expect(output).toContain('if a: class="Button@naming+large@naming"');
    expect(output).toContain('if b: class="is-open@naming"');
    expect(output).toContain('if c: class="Button@naming+w@own-key"');
    expect(output).toContain('if d: class="is-busy@other-key"');
  });
});

describe("a state's rule", () => {
  const plain = (stateIncludesBase: boolean) =>
    createNamingExtension(
      { key: "plain", component: "c", part: "p", modifiers: "m", states: "s" },
      {
        component: (name) => name,
        part: (componentClass, part) => `${componentClass}-${part}`,
        modifier: (baseClass, modifier) => `${baseClass}--${modifier}`,
        state: (baseClass, state) =>
          stateIncludesBase ? `${baseClass}--${state}` : `is-${state}`,
        stateIncludesBase,
      },
    );
  const template: Template = {
    type: "component",
    name: "Button",
    props: { disabled: { type: "boolean", default: false } },
    children: [
      elementNode({
        naming: {},
        attributes: { style: { color: "red" } },
        variants: [
          { condition: "disabled", state: "disabled", style: { opacity: 0.5 } },
        ],
      }),
    ],
  };
  const stylesheet = (
    extension: ReturnType<typeof plain>,
    styling: Record<string, unknown> = {},
  ): string =>
    process(structuredClone(template), {
      extensions: [extension, reactTarget],
      styling: { placement: "separate-file", ...styling } as never,
    }).files.find((file) => /\.(css|scss|less)$/.test(file.path))?.content ??
    "";

  it("is the compound with the node inside :where() for a shared state class", () => {
    expect(stylesheet(plain(false))).toContain(
      ":where(.Button).is-disabled {\n  opacity: 0.5;\n}",
    );
  });

  it("is a rule of its own after the node rule in scss and native nesting", () => {
    for (const styling of [{ language: "scss" }, { nesting: "native" }]) {
      expect(stylesheet(plain(false), styling)).toMatch(
        /\.Button \{\n {2}color: red;\n\}\n+:where\(\.Button\)\.is-disabled \{\n {2}opacity: 0\.5;\n\}/,
      );
    }
  });

  it("is the class alone for a state class that holds the base", () => {
    const output = stylesheet(plain(true));
    expect(output).toContain(".Button--disabled {\n  opacity: 0.5;\n}");
    expect(output).not.toContain(":where(");
  });

  it("is an override's too: an own state key on an arm naming a modifier", () => {
    const overridden: Template = {
      type: "component",
      name: "Button",
      children: [
        elementNode({
          naming: {},
          variants: [
            {
              condition: "busy",
              modifier: "busy",
              style: { opacity: 0.5 },
              extensions: { plain: { state: "loading" } },
            },
          ],
        }),
      ],
    };
    expect(
      process(overridden, { extensions: [plain(false)] }).files[0].content,
    ).toContain(":where(.Button).is-loading {");
  });
});

describe("naming validation", () => {
  const templateOf = (naming: unknown): unknown => ({
    type: "component",
    name: "Card",
    children: [{ type: "element", tag: "div", naming }],
  });

  it("accepts every part, an empty naming and false", () => {
    for (const naming of [
      {},
      false,
      { component: "Card", part: "title", modifiers: ["a"], states: ["b"] },
    ]) {
      expect(validationErrors(templateOf(naming))).toEqual([]);
    }
  });

  it("rejects the keys block and element, naming their replacement", () => {
    const errors = validationErrors(
      templateOf({ block: "card", element: "title" }),
    );
    expect(errors.map(([path]) => path)).toEqual([
      "children[0].naming.block",
      "children[0].naming.element",
    ]);
    expect(errors[0][1]).toBe(
      "Unknown key 'block' on an element's naming, which takes component, part, modifiers, states, setElsewhere; the component a node belongs to goes in 'component', and is the template's name when left out; a name written exactly as given goes in a naming convention's own extensions block",
    );
    expect(errors[1][1]).toBe(
      "Unknown key 'element' on an element's naming, which takes component, part, modifiers, states, setElsewhere; the part of the component a node is goes in 'part'; a name written exactly as given goes in a naming convention's own extensions block",
    );
  });

  it("rejects an unknown key, with a hint for the singular spellings", () => {
    const errors = validationErrors(templateOf({ modifier: "a", state: "b" }));
    expect(errors[0][1]).toContain("a node's modifiers go in 'modifiers'");
    expect(errors[1][1]).toContain("a node's states go in 'states'");
  });

  it("rejects true, and a value of another kind", () => {
    expect(validationErrors(templateOf(true))[0][1]).toContain(
      "An element's 'naming' is an object of the node's name, or false",
    );
    expect(validationErrors(templateOf("card"))).toHaveLength(1);
  });

  it("rejects parts of the wrong kind", () => {
    expect(
      validationErrors(
        templateOf({ component: "", part: " ", modifiers: ["", 1] }),
      ).map(([path]) => path),
    ).toEqual([
      "children[0].naming.component",
      "children[0].naming.part",
      "children[0].naming.modifiers[0]",
      "children[0].naming.modifiers[1]",
    ]);
  });

  describe("a variant style on a node named by a rule", () => {
    const style = { opacity: 0.5 };
    const withRoot = (root: Partial<ElementNode>, child?: ElementNode) => ({
      type: "component",
      name: "Card",
      props: { disabled: { type: "boolean" } },
      children: [
        elementNode({
          variants: [{ condition: "disabled", state: "disabled", style }],
          ...root,
          ...(child === undefined ? {} : { children: [child] }),
        }),
      ],
    });

    it("is accepted on the automatic root of a component that names a node", () => {
      expect(
        validationErrors(
          withRoot({}, elementNode({ naming: { part: "title" } })),
        ),
      ).toEqual([]);
    });

    it("is accepted on the root of a component that names nothing, or opts out, its rule carried by a marker", () => {
      expect(validationErrors(withRoot({}))).toEqual([]);
      expect(
        validationErrors(
          withRoot(
            { naming: false },
            elementNode({ naming: { part: "title" } }),
          ),
        ),
      ).toEqual([]);
    });

    it("is accepted on any root in a build whose convention names every root", () => {
      const always = createNamingExtension(thirdKeys, marking, {
        root: "always",
        sources: [bemKeys, suitKeys],
      });
      expect(() =>
        validateTemplate(withRoot({}) as Template, { extensions: [always] }),
      ).not.toThrow();
    });
  });
});

describe("a component written with convention keys alone", () => {
  const keyed = (rest: Partial<ElementNode> = {}): ElementNode =>
    elementNode({ extensions: { bem: { element: "icon" } }, ...rest });
  const keysOnly = scope({ namesNodes: false });

  it("does not count as naming a node: only a naming object does", () => {
    expect(
      namesAnyNode([
        elementNode({ extensions: { bem: { block: "card" } } }),
        elementNode({ naming: false }),
      ]),
    ).toBe(false);
    expect(
      namesAnyNode([elementNode({ children: [keyed({ naming: {} })] })]),
    ).toBe(true);
  });

  it("leaves its keyless root unnamed", () => {
    expect(
      resolveNaming(elementNode(), [], keysOnly, { key: "bem" }),
    ).toBeUndefined();
  });

  it("gives a node read from the convention's own keys no default component", () => {
    expect(
      resolveNaming(keyed(), [elementNode()], keysOnly, { key: "bem" }),
    ).toBeUndefined();
    // The same keys, read as a source by another convention, belong to the
    // template's declared name.
    expect(
      resolveNaming(keyed(), [elementNode()], keysOnly, { key: "suit" }),
    ).toMatchObject({ component: "Button", scope: "template", part: "icon" });
  });

  it("gives that node the template name once the component has a naming object, or under root: always", () => {
    expect(
      resolveNaming(keyed(), [elementNode()], scope(), { key: "bem" }),
    ).toMatchObject({ component: "Button", part: "icon" });
    expect(
      resolveNaming(keyed(), [elementNode()], keysOnly, {
        key: "bem",
        root: "always",
      }),
    ).toMatchObject({ component: "Button", part: "icon" });
  });

  it("still inherits a component a key sets above it", () => {
    expect(
      resolveNaming(
        keyed(),
        [elementNode({ extensions: { bem: { block: "DjuiPicker" } } })],
        keysOnly,
        { key: "bem" },
      ),
    ).toMatchObject({ component: "DjuiPicker", scope: "ancestor" });
  });
});

describe("a root that refers to another component", () => {
  const reference = (rest: Partial<ElementNode> = {}): ElementNode =>
    elementNode({ tag: "ActionMenu", ...rest });

  it("is never named automatically, under either root option", () => {
    expect(isNamed(reference(), false, scope())).toBe(false);
    expect(isNamed(reference(), false, scope(), "always")).toBe(false);
    expect(
      isNamed(
        elementNode({ tag: { $expression: "as", default: "Link" } }),
        false,
        scope(),
        "always",
      ),
    ).toBe(false);
  });

  it("is named by a naming object of its own", () => {
    expect(
      resolveNaming(reference({ naming: {} }), [], scope(), { key: "bem" }),
    ).toMatchObject({ component: "Button" });
  });

  it("leaves the elements below it unnamed too, having an element above them", () => {
    const output = classesOf([
      reference({
        children: [
          elementNode({ children: [elementNode({ naming: { part: "x" } })] }),
        ],
      }),
    ]);
    expect(output).toContain('<div><div class="Button@naming/x@naming">');
    expect(output.match(/class=/g)).toHaveLength(1);
  });
});

describe("a variant arm named only by a convention's own key", () => {
  const template = (extensions: Record<string, unknown>): Template => ({
    type: "component",
    name: "Button",
    props: { large: { type: "boolean" } },
    children: [
      elementNode({
        naming: {},
        variants: [
          { condition: "large", style: { fontSize: "2rem" }, extensions },
        ],
      }),
    ],
  });

  it("passes validation with a style, whichever convention the key belongs to", () => {
    expect(validationErrors(template({ bem: { modifier: "lg" } }))).toEqual([]);
    expect(validationErrors(template({ other: { state: "big" } }))).toEqual([]);
    expect(validationErrors(template({ other: { classes: "x" } }))).toEqual([]);
  });

  it("is checked in processing for the conventions of the build", () => {
    expect(
      process(template({ third: { modifier: "lg" } }), { extensions: [third] })
        .files[0].content,
    ).toContain(".Button@naming+lg@own-key {");
    // A key of a convention outside the build names nothing: the arm's
    // rule is carried by a marker.
    expect(
      process(template({ other: { modifier: "lg" } }), { extensions: [third] })
        .files[0].content,
    ).toContain('[data-jte-button-0="Button"] {');
  });
});
