import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterAll, describe, expect, it } from "vitest";

import { sassSourceCompilers } from "../src/index";

const directory = mkdtempSync(join(tmpdir(), "sass-source-"));
writeFileSync(join(directory, "_tokens.scss"), "$gap: 2rem;\n");

afterAll(() => {
  rmSync(directory, { recursive: true, force: true });
});

describe("sassSourceCompilers", () => {
  it("compiles SCSS against the load paths", () => {
    expect(
      sassSourceCompilers().scss({
        text: "@use 'tokens' as *;\n.card { &:hover { padding: $gap; } }\n",
        language: "scss",
        loadPaths: [directory],
      }),
    ).toBe(".card:hover {\n  padding: 2rem;\n}");
  });

  it("compiles the indented syntax under its own name", () => {
    expect(
      sassSourceCompilers().sass({
        text: ".card\n  padding: 1rem\n",
        language: "sass",
        loadPaths: [],
      }),
    ).toBe(".card {\n  padding: 1rem;\n}");
  });

  it("tries the importers it is given", () => {
    const importer = {
      canonicalize: (url: string) =>
        url === "kit:tokens" ? new URL("kit:tokens") : null,
      load: () => ({ contents: "$gap: 3rem;", syntax: "scss" as const }),
    };
    expect(
      sassSourceCompilers({ importers: [importer] }).scss({
        text: "@use 'kit:tokens' as *;\n.card { padding: $gap; }\n",
        language: "scss",
        loadPaths: [],
      }),
    ).toContain("padding: 3rem");
  });

  it("resolves a file's imports beside it, whatever characters its path holds", () => {
    const beside = join(directory, "a #1 50%");
    mkdirSync(beside);
    writeFileSync(join(beside, "_local.scss"), "$gap: 4rem;\n");
    expect(
      sassSourceCompilers().scss({
        text: "@use 'local' as *;\n.card { padding: $gap; }\n",
        language: "scss",
        filePath: join(beside, "card.styles.scss"),
        loadPaths: [],
      }),
    ).toContain("padding: 4rem");
  });

  it("throws what Sass reports for a source that does not compile", () => {
    expect(() =>
      sassSourceCompilers().scss({
        text: ".card { padding: $nope; }",
        language: "scss",
        loadPaths: [],
      }),
    ).toThrow("Undefined variable");
  });
});
