/**
 * The index just past the string that opens at `start`: its closing quote,
 * or the end of its line where it has none.
 *
 * @param text - The text the string stands in.
 * @param start - The index of the string's opening quote.
 * @returns The index after the string.
 */
export function endOfString(text: string, start: number): number {
  const quote = text[start];
  let i = start + 1;
  while (i < text.length) {
    if (text[i] === "\\") {
      i += 2;
      continue;
    }
    if (text[i] === quote || text[i] === "\n") {
      return i + 1;
    }
    i += 1;
  }
  return text.length;
}

/**
 * A stylesheet's text with each comment (`/* *\/`, and `//` to the end of
 * its line outside parentheses, where it is no `url(//...)`) and each
 * string written as spaces, its line breaks kept, so what is found in it
 * stands where it does in the text.
 *
 * @param text - A CSS, SCSS or Less stylesheet.
 * @returns The text with its comments and strings blank.
 *
 * @example
 * blankCommentsAndStrings('/* a *\/ .b { content: "c" }');
 * // '        .b { content:     }'
 */
export function blankCommentsAndStrings(text: string): string {
  let blank = "";
  let parentheses = 0;
  let i = 0;
  const spaces = (from: number, to: number): string =>
    text.slice(from, to).replace(/[^\n]/g, " ");
  while (i < text.length) {
    const character = text[i];
    const next = text[i + 1];
    if (character === "\\") {
      blank += text.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (character === "/" && next === "*") {
      const close = text.indexOf("*/", i + 2);
      const end = close === -1 ? text.length : close + 2;
      blank += spaces(i, end);
      i = end;
      continue;
    }
    if (character === "/" && next === "/" && parentheses === 0) {
      const close = text.indexOf("\n", i);
      const end = close === -1 ? text.length : close;
      blank += spaces(i, end);
      i = end;
      continue;
    }
    if (character === '"' || character === "'") {
      const end = endOfString(text, i);
      blank += spaces(i, end);
      i = end;
      continue;
    }
    if (character === "(") {
      parentheses += 1;
    } else if (character === ")" && parentheses > 0) {
      parentheses -= 1;
    } else if (character === "{" || character === "}" || character === ";") {
      parentheses = 0;
    }
    blank += character;
    i += 1;
  }
  return blank;
}
