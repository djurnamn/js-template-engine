/**
 * HTML importer for the JS Template Engine.
 *
 * Reads static HTML and, optionally, its stylesheet into a component
 * template for a person to finish: elements, text and comments as nodes,
 * class names read back into `naming` through a naming convention, and each
 * stylesheet rule attached to its node. A report lists what was inferred,
 * what was guessed and what is left for a person.
 */
export {
  importHtml,
  type ImportHtmlOptions,
  type ImportResult,
} from "./import-html";
export {
  importedFiles,
  importHtmlFile,
  templateFileStem,
  type ImportedFile,
  type ImportHtmlFileOptions,
} from "./import-html-file";
export type { StylesMode } from "./attach-styles";
export type { ConventionChoice, ConventionOption } from "./read-naming";
export {
  conventionCall,
  formatReport,
  summarizeReport,
  type ImportReport,
  type ReportedConvention,
  type ReportEntry,
  type ReportKind,
} from "./report";
export {
  writeTemplateModule,
  type WriteTemplateModuleOptions,
} from "./write-template-module";
