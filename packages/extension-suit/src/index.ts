/**
 * SUIT CSS extension for the JS Template Engine.
 *
 * Writes each named element's name as SUIT CSS classes
 * (`ComponentName-descendantName--modifierName`, `is-stateName`):
 * `process(template, { extensions: [suit()] })`.
 */
export {
  suit,
  suitNamingKeys,
  type SuitCasing,
  type SuitExtension,
  type SuitOptions,
} from "./suit-extension";
export type { SuitNodeOverrides, SuitVariantOverrides } from "./overrides";
