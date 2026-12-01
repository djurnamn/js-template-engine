/**
 * vanilla-extract extension for the JS Template Engine.
 *
 * Writes a component's stylesheet as a vanilla-extract module, each class an
 * export the component reads:
 * `process(template, { extensions: [react(), vanillaExtract()] })`.
 */
export {
  MINIMUM_VANILLA_EXTRACT_CSS_VERSION,
  vanillaExtract,
  type VanillaExtractExtension,
} from "./vanilla-extract-extension";
export {
  vanillaExtractExportNames,
  writeVanillaExtractModule,
  type VanillaExtractContext,
} from "./write-module";
