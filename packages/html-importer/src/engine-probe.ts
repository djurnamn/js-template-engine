import { process } from "@js-template-engine/core";

/** How the html target writes one attribute bound to an expression. */
export type BoundAttributeForm = "attribute" | "boolean" | "property";

const forms = new Map<string, BoundAttributeForm>();

/**
 * How the engine's html output writes an attribute of an element when it is
 * bound to an expression: as the attribute with a placeholder, as an `if`
 * comment (a boolean attribute on that element), or as a `property` comment
 * (a DOM property with no attribute). The answer is the engine's own: a
 * one-node template is rendered and its output read.
 *
 * @param name - The attribute's name.
 * @param tag - The element's tag.
 * @returns The form the binding takes.
 *
 * @example
 * boundAttributeForm('disabled', 'button'); // 'boolean'
 * boundAttributeForm('disabled', 'div'); // 'attribute'
 */
export function boundAttributeForm(
  name: string,
  tag: string,
): BoundAttributeForm {
  const key = `${tag} ${name}`;
  const known = forms.get(key);
  if (known !== undefined) {
    return known;
  }
  let form: BoundAttributeForm = "attribute";
  try {
    const { files } = process([
      {
        type: "element",
        tag,
        attributes: { [name]: { $expression: "probe" } },
      },
    ]);
    const html = files[0]?.content ?? "";
    if (html.includes(`<!-- if probe: ${name} -->`)) {
      form = "boolean";
    } else if (html.includes(`<!-- property ${name}: probe -->`)) {
      form = "property";
    }
  } catch {
    form = "attribute";
  }
  forms.set(key, form);
  return form;
}
