import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createProgram } from "../src/program";

let directory: string;
let exitCodeBefore: number | string | undefined;
let logged: string[];
let errors: string[];

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), "cli-import-"));
  // The command resolves every path against the working directory.
  vi.spyOn(process, "cwd").mockReturnValue(directory);
  exitCodeBefore = process.exitCode;
  logged = [];
  errors = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    logged.push(line);
  });
  vi.spyOn(console, "error").mockImplementation((line: string) => {
    errors.push(line);
  });
  writeFileSync(
    at("media-card.html"),
    '<article class="media-card">\n  <h2 class="media-card__title">Title</h2>\n</article>\n',
  );
  writeFileSync(
    at("media-card.css"),
    ".media-card { padding: 1rem; }\n.media-card--large { padding: 3rem; }\n",
  );
});

afterEach(() => {
  rmSync(directory, { recursive: true, force: true });
  process.exitCode = exitCodeBefore;
  vi.restoreAllMocks();
});

const at = (name: string): string => join(directory, name);

function run(...commandArguments: string[]): Promise<unknown> {
  return createProgram().parseAsync([
    "node",
    "js-template-engine",
    "import",
    ...commandArguments,
  ]);
}

describe("import", () => {
  it("writes a TypeScript template named after the file, and prints the report", async () => {
    await run("media-card.html");

    expect(process.exitCode).toBe(exitCodeBefore);
    const module = readFileSync(at("media-card.ts"), "utf8");
    expect(module).toContain('name: "MediaCard",');
    expect(module).toContain('part: "title",');
    expect(existsSync(at("media-card.styles.css"))).toBe(false);
    expect(logged[0]).toBe("wrote media-card.ts");
    expect(logged[1]).toMatch(/^MediaCard: 0 left for a person, 1 guessed, /);
    expect(logged[2]).toBe("  naming: bem() explains 2 of 2 class tokens");
  });

  it("keeps the stylesheet beside the template, and lists the required edits", async () => {
    await run("media-card.html", "--stylesheet", "media-card.css", "--report");

    expect(readFileSync(at("media-card.styles.css"), "utf8")).toBe(
      ".media-card { padding: 1rem; }\n.media-card--large { padding: 3rem; }\n",
    );
    expect(readFileSync(at("media-card.ts"), "utf8")).toContain(
      "// TODO: set the condition that turns on '.media-card--large'",
    );
    expect(readFileSync(at("media-card.import.md"), "utf8")).toContain(
      "**required** `children[0].variants[0]` (variant)",
    );
    expect(logged.slice(0, 3)).toEqual([
      "wrote media-card.ts",
      "wrote media-card.styles.css",
      "wrote media-card.import.md",
    ]);
    expect(logged[3]).toContain("(1 required before it validates)");
  });

  it("writes the styles into the template with --styles inline", async () => {
    await run(
      "media-card.html",
      "--stylesheet",
      "media-card.css",
      "--styles",
      "inline",
      "--convention",
      "none",
    );

    expect(existsSync(at("media-card.styles.css"))).toBe(false);
    const module = readFileSync(at("media-card.ts"), "utf8");
    expect(module).toContain('padding: "1rem",');
    expect(module).toContain('class: "media-card__title",');
  });

  it("writes JSON to a .json --output, under the name given", async () => {
    await run("media-card.html", "--name", "Tile", "--output", "out/tile.json");

    const template = JSON.parse(readFileSync(at("out/tile.json"), "utf8"));
    expect(template.name).toBe("Tile");
    // The block is not the name's, so the root names its component.
    expect(template.children[0].naming).toEqual({ component: "MediaCard" });
  });

  it("takes the element --select names", async () => {
    writeFileSync(
      at("page.html"),
      '<!doctype html><html><body><header>h</header><main><div class="chip">c</div></main></body></html>',
    );
    await run("page.html", "--select", "main > .chip", "--name", "Chip");

    expect(readFileSync(at("chip.ts"), "utf8")).toContain('tag: "div",');
    expect(readFileSync(at("chip.ts"), "utf8")).not.toContain("header");
  });

  it("does not overwrite an existing file without --force", async () => {
    writeFileSync(at("media-card.ts"), "mine");

    await run("media-card.html");
    expect(process.exitCode).toBe(1);
    expect(errors).toEqual([
      "media-card.html: error: media-card.ts already exists; pass --force to overwrite, or --output to write elsewhere",
    ]);
    expect(readFileSync(at("media-card.ts"), "utf8")).toBe("mine");

    process.exitCode = exitCodeBefore;
    await run("media-card.html", "--force");
    expect(process.exitCode).toBe(exitCodeBefore);
    expect(readFileSync(at("media-card.ts"), "utf8")).toContain(
      "defineTemplate",
    );
  });

  it("fails for a missing file, HTML with nothing to import and a stylesheet that does not compile", async () => {
    await run("missing.html");
    expect(process.exitCode).toBe(1);
    expect(errors[0]).toBe(
      "missing.html: error: No HTML file found at 'missing.html'",
    );

    writeFileSync(at("empty.html"), "<!-- nothing -->");
    await run("empty.html");
    expect(errors[1]).toBe(
      "empty.html: error: The HTML holds no element to import",
    );

    await run("media-card.html", "--stylesheet", "media-card.txt");
    expect(errors[2]).toContain("is not a stylesheet this loader reads");
    expect(existsSync(at("media-card.ts"))).toBe(false);
  });

  it("honors --naming-namespace without --convention, and prints the options the build must set", async () => {
    writeFileSync(
      at("alert.html"),
      '<div class="mk-alert"><p class="mk-alert__title">x</p></div>',
    );
    await run("alert.html", "--naming-namespace", "mk");

    expect(readFileSync(at("alert.ts"), "utf8")).not.toContain("mk");
    expect(logged).toContain(
      "  naming: bem({ namespace: 'mk' }) explains 2 of 2 class tokens",
    );
  });

  it("refuses a name that is no identifier", async () => {
    await run("media-card.html", "--name", "../../evil");

    expect(process.exitCode).toBe(1);
    expect(errors).toEqual([
      "media-card.html: error: A component's name is an identifier, such as MediaCard; got '../../evil'",
    ]);
  });

  it("reads the engine's annotations only with --engine-annotations", async () => {
    writeFileSync(
      at("chip.html"),
      '<!-- on click: opens the modal --><span class="chip">{{ label }}</span>',
    );
    await run("chip.html");
    const plain = readFileSync(at("chip.ts"), "utf8");
    expect(plain).toContain('content: "on click: opens the modal",');
    expect(plain).toContain('content: "{{ label }}",');
    expect(plain).not.toContain("events");

    await run("chip.html", "--engine-annotations", "--force");
    const read = readFileSync(at("chip.ts"), "utf8");
    expect(read).toContain('handler: "opens the modal",');
    expect(read).toContain('expression: "label",');
  });

  it("reads a stylesheet in the layer of --styling-layer without its block, and refuses another layer", async () => {
    writeFileSync(
      at("layered.css"),
      "@layer kit.components {\n  .media-card {\n    padding: 1rem;\n  }\n}\n",
    );
    await run(
      "media-card.html",
      "--stylesheet",
      "layered.css",
      "--styling-layer",
      "kit.components",
    );
    expect(readFileSync(at("media-card.styles.css"), "utf8")).toBe(
      ".media-card {\n  padding: 1rem;\n}\n",
    );

    await run(
      "media-card.html",
      "--stylesheet",
      "layered.css",
      "--styling-layer",
      "other",
      "--force",
    );
    expect(process.exitCode).toBe(1);
    expect(errors[0]).toContain(
      "The stylesheet has cascade layers of its own (kit.components), and the build wraps the component's rules in the layer 'other'",
    );
  });

  it("rejects an unknown convention", async () => {
    const program = createProgram();
    program.exitOverride();
    program.commands.forEach((command) => command.exitOverride());
    const write = vi
      .spyOn(process.stderr, "write")
      .mockImplementation(() => true);
    await expect(
      program.parseAsync([
        "node",
        "js-template-engine",
        "import",
        "media-card.html",
        "--convention",
        "oocss",
      ]),
    ).rejects.toThrow("Allowed choices are bem, suit, none");
    write.mockRestore();
  });
});
