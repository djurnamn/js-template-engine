import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { compileStylesheetSource, StylesheetError } from "../src";
import { sourceCompilers as compilers } from "./support";

const directory = mkdtempSync(join(tmpdir(), "stylesheet-loader-"));
mkdirSync(join(directory, "shared"));
writeFileSync(join(directory, "shared", "_tokens.scss"), "$gap: 2rem;\n");
writeFileSync(join(directory, "shared", "tokens.less"), "@gap: 3rem;\n");
writeFileSync(join(directory, "_local.scss"), "$color: red;\n");
writeFileSync(join(directory, "card.styles.css"), ".card { a: 1 }\n");
writeFileSync(
  join(directory, "card.styles.scss"),
  "@use 'tokens' as *;\n@use 'local' as *;\n.card { padding: $gap; &:hover { color: $color; } }\n",
);
writeFileSync(
  join(directory, "card.styles.less"),
  "@import 'tokens.less';\n.card { padding: @gap; &--large { margin: 0; } }\n",
);
writeFileSync(join(directory, "card.styles.styl"), ".card\n  a 1\n");

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

const loadPaths = [join(directory, "shared")];

describe("compileStylesheetSource", () => {
  it("returns CSS as it is", async () => {
    expect(
      await compileStylesheetSource(join(directory, "card.styles.css")),
    ).toBe(".card { a: 1 }\n");
    expect(
      await compileStylesheetSource({ text: ".a { b: c }", language: "css" }),
    ).toBe(".a { b: c }");
  });

  it("compiles an SCSS file against its own directory and the load paths", async () => {
    const css = await compileStylesheetSource(
      join(directory, "card.styles.scss"),
      { loadPaths, compilers },
    );
    expect(css).toContain("padding: 2rem");
    expect(css).toContain(".card:hover");
  });

  it("compiles indented Sass text", async () => {
    expect(
      await compileStylesheetSource(
        { text: ".card\n  padding: 1rem\n", language: "sass" },
        { compilers },
      ),
    ).toContain(".card {\n  padding: 1rem;\n}");
  });

  it("compiles a Less file against the load paths", async () => {
    const css = await compileStylesheetSource(
      join(directory, "card.styles.less"),
      { loadPaths, compilers },
    );
    expect(css).toContain("padding: 3rem");
    expect(css).toContain(".card--large");
  });

  it("names a source that does not compile", async () => {
    await expect(
      compileStylesheetSource(
        { text: ".card { padding: $nope; }", language: "scss" },
        { compilers },
      ),
    ).rejects.toThrow(
      /the scss source does not compile: .*Undefined variable/s,
    );
    await expect(
      compileStylesheetSource(
        { text: ".card { .nope(); }", language: "less" },
        { compilers },
      ),
    ).rejects.toBeInstanceOf(StylesheetError);
  });

  it("refuses a file of another language, and a missing file", async () => {
    await expect(
      compileStylesheetSource(join(directory, "card.styles.styl"), {
        compilers,
      }),
    ).rejects.toThrow("none of .css, .scss, .sass and .less");
    await expect(
      compileStylesheetSource(join(directory, "card.styles.scss")),
    ).rejects.toThrow(
      /card\.styles\.scss' is read with a compiler for 'scss', and none was passed\. .*sassSourceCompilers\(\) from @js-template-engine\/extension-sass.*lessSourceCompilers\(\) from @js-template-engine\/extension-less/,
    );
    await expect(
      compileStylesheetSource({ text: ".a { b: c }", language: "scss" }),
    ).rejects.toThrow(
      "The scss source is read with a compiler for 'scss', and none was passed. Pass compilers in the 'compilers' option: sassSourceCompilers() from @js-template-engine/extension-sass",
    );
    await expect(
      compileStylesheetSource(join(directory, "missing.css")),
    ).rejects.toThrow("cannot be read");
  });
});
