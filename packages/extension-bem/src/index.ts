/**
 * BEM extension for the JS Template Engine.
 *
 * Writes each named element's name as BEM (block, element, modifier)
 * classes: `process(template, { extensions: [bem()] })`.
 */
export {
  bem,
  bemNamingKeys,
  type BemCasing,
  type BemExtension,
  type BemOptions,
} from "./bem-extension";
export type { BemNodeOverrides, BemVariantOverrides } from "./overrides";
