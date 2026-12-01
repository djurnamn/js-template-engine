/**
 * What stops a stylesheet from being attached to a template. One error
 * carries every problem found, so one run reports them all.
 *
 * @example
 * try {
 *   attachStylesheet(template, css, { extensions: [bem()] });
 * } catch (error) {
 *   if (error instanceof StylesheetError) console.error(error.errors);
 * }
 */
export class StylesheetError extends Error {
  /** Each problem, one message per entry. */
  readonly errors: readonly string[];

  /**
   * @param errors - Each problem, one message per entry.
   */
  constructor(errors: readonly string[]) {
    super(errors.join("\n"));
    this.name = "StylesheetError";
    this.errors = errors;
  }
}
