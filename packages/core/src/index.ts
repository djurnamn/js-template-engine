/**
 * Template engine core.
 *
 * Processes data-defined component templates into annotated HTML and CSS,
 * with target and styling extensions plugging in through
 * `ProcessingOptions.extensions`, and renders one instance of a template to
 * static markup for given props.
 */
export { resolveComponentOverrides } from "./component-overrides";
export {
  dynamicRootTagExpressionOf,
  isDynamicTag,
  staticTagOf,
} from "./dynamic-tag";
export { VOID_ELEMENTS } from "./void-elements";
export {
  isExpressionBinding,
  nodeSpreads,
  wholeStyleExpression,
} from "./expression-binding";
export {
  isFrameworkExtension,
  isStylesheetLanguageExtension,
  isTargetExtension,
  type FrameworkExtension,
  type ResolvedClassScope,
  type ResolvedClassScopeLink,
  type StylesheetLanguageExtension,
  type TargetExtension,
  type ResolvedProcessingOptions,
  type ResolvedScriptingOptions,
  type ResolvedStylingOptions,
} from "./extension";
export { derivedValuesOf, type DerivedValue } from "./derived-values";
export { sortExtensionsByKind } from "./extension-order";
export { declaredIdsOf, type DeclaredId } from "./declared-ids";
export { renderHtml } from "./html/render-html";
export {
  isEventType,
  relayedBindingsOf,
  twoWayBindingsOf,
  type RelayedBinding,
  type TwoWayBinding,
} from "./two-way-bindings";
export {
  renderInstance,
  type HandWrittenComponent,
  type InstanceResult,
  type InstanceSlotContent,
  type RenderInstanceOptions,
} from "./html/render-instance";
export {
  collectCss,
  LAYER_ORDER_MODULE_FILE,
  serializeInlineStyle,
  serializeRules,
  serializeRulesScss,
  layerOrderModuleFiles,
  stylesheetFiles,
  toKebabCaseProperty,
} from "./html/styles";
export {
  GENERATED_NODE_ATTRIBUTE,
  hasClaimedKeys,
  hasExpressionProperties,
  hasIncludes,
  hasNestedSelectors,
  hasPlainProperties,
  hasStatements,
  planTargets,
  type ElementTarget,
  type TargetPlan,
} from "./html/targeting";
export {
  isKeyEventModifier,
  KEY_EVENT_MODIFIER_KEYS,
  keyGuardStatement,
} from "./key-event-modifiers";
export {
  formatBemCall,
  formatClassRuntimeCall,
  type BemConditionalModifier,
  type ConditionalModifier,
} from "./class-runtime-call";
export {
  classListFunctionCallFor,
  classListFunctionImports,
  classListFunctionUseOf,
  formatClassListFunctionCall,
  type ClassListFunction,
  type ClassListFunctionBinding,
  type ClassListFunctionCall,
  type ClassListFunctionUse,
} from "./class-list-function";
export { parenthesizeClassExpression } from "./class-expression";
export { mergeStyleObjects } from "./merge-styles";
export {
  classExpressions,
  normalizeClassList,
  normalizeTemplate,
  type BemRuntimeBinding,
  type BemRuntimeCall,
  type ClassRuntimeBinding,
  type ClassRuntimeCall,
  type ClassRuntimeHelper,
  type CollapseVocabulary,
  type NormalizedComponent,
  type NormalizedTypeParameter,
} from "./normalize";
export {
  discriminatedSurfaceOf,
  flattenDiscriminatedProps,
  passthroughNodeOf,
  RESERVED_PASSTHROUGH_PROPS,
  type DiscriminatedSurface,
  type DiscriminatedSurfaceBranch,
} from "./passthrough";
export {
  applyCasing,
  CASE_NAMES,
  resolveCasing,
  resolveCasings,
  splitWords,
  type CaseName,
  type CasingOptions,
  type NameCasing,
  type ResolvedCasing,
} from "./casing";
export {
  isNamed,
  namesAnyNode,
  namesItself,
  namingKeyMapsOf,
  namingScopeOf,
  resolveArmNaming,
  resolveNaming,
  type NameSource,
  type NamingDescription,
  type NamingKeys,
  type NamingReader,
  type NamingRoot,
  type NamingScope,
  type ResolvedArmNaming,
  type ResolvedNaming,
} from "./naming";
export {
  createNamingExtension,
  namingOf,
  writeNaming,
  type NamingConvention,
  type NamingExtension,
  type NamingExtensionOptions,
  type WrittenNaming,
} from "./naming-extension";
export {
  componentClassesOf,
  type ConditionalEntryClasses,
  type ElementClasses,
  type RuleAddress,
  type VariantArmClasses,
} from "./component-classes";
export {
  namedClassesOf,
  type ElementNamedClasses,
  type NamedClass,
} from "./named-classes";
export {
  namingTokensOf,
  resolveCompiledStylesheetTokens,
  resolveStylesheetTokens,
  type CompiledStylesheetTokenProblem,
  type CompiledStylesheetTokens,
  type ComponentNamingTokens,
  type NamingTokenComponent,
} from "./naming-tokens";
export {
  uncarriedStyleClassesOf,
  type UncarriedStyleClass,
} from "./uncarried-style-classes";
export { partitionImports, type PartitionedImports } from "./import-statements";
export {
  answerSelfCompoundClass,
  selfCompoundClassReadersOf,
  separatorJoinedReader,
} from "./self-compound-class";
export { process } from "./process";
export {
  applyStylingExtensions,
  isStylingExtension,
  type StylingApplication,
  type StylingBuild,
  type StylingContext,
  type StylingExtension,
  type StylingRuntime,
  type LiteralClassClaim,
  type StyleToClassesConversion,
} from "./styling-extensions";
export {
  collectNamedSlotNames,
  normalizeExposes,
  normalizeNamedSlots,
  rewriteSlotReferences,
  type NormalizedExposedBinding,
  type NormalizedNamedSlot,
  type SlotReferenceScope,
} from "./slots";
export {
  TemplateError,
  templateErrorDetails,
  type TemplateErrorDetail,
} from "./TemplateError";
export { visitElements, visitNodes } from "./traverse";
export { validateTemplate, type ValidationOptions } from "./validate";
export {
  expandVariantArms,
  variantStylings,
  type AuthoredVariantStyling,
  type VariantArm,
} from "./variants";
