import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { importHtml } from "../src/import-html";
import { conventionCall, formatReport, summarizeReport } from "../src/report";

const html = `<!doctype html>
<html>
  <head>
    <style>
      .profile-card { display: grid; }
      .profile-card--compact { gap: 0; }
      .profile-card__name { font-weight: 600; }
      .profile-card__badge { color: gold; }
    </style>
  </head>
  <body>
    <section class="profile-card promo">
      <img class="profile-card__avatar" src="/a.png" alt="">
      <label for="note">Note</label>
      <input id="note" value="Hi" onchange="save(this)">
      <b class="profile-card__name">Ada</b>
      <i style="color: gray">Lovelace</i>
      <script>track()</script>
    </section>
  </body>
</html>`;

const result = importHtml(html, { fileName: "profile-card.html" });

describe("the report", () => {
  it("reads as the golden text", () => {
    expect(formatReport(result.report)).toBe(
      readFileSync(join(__dirname, "golden", "profile-card.import.md"), "utf8"),
    );
  });

  it("gives every entry a kind, a topic and the path of its node", () => {
    for (const entry of result.report.entries) {
      expect(["inferred", "guessed", "left"]).toContain(entry.kind);
      expect(entry.topic).not.toBe("");
      expect(entry.path).toMatch(/^(|children\[\d+\].*)$/);
    }
  });

  it("prints as a few lines: counts, then what is left and what is guessed", () => {
    const lines = summarizeReport(result.report);
    expect(lines[0]).toBe(
      "ProfileCard: 6 left for a person (1 required before it validates), 5 guessed, 5 inferred",
    );
    expect(lines[1]).toBe("  naming: bem() explains 3 of 4 class tokens");
    expect(lines.filter((line) => line.startsWith("  required "))).toHaveLength(
      1,
    );
    expect(lines.some((line) => line.startsWith("  inferred "))).toBe(false);
  });
});

describe("a convention as a call", () => {
  it("writes the options the extension needs", () => {
    expect(
      conventionCall({
        name: "bem",
        options: {},
        required: {},
        explained: 1,
        total: 1,
        chosen: false,
      }),
    ).toBe("bem()");
    expect(
      conventionCall({
        name: "bem",
        options: { state: "class", casing: { block: "pascal" } },
        required: {},
        explained: 1,
        total: 1,
        chosen: false,
      }),
    ).toBe("bem({ state: 'class', casing: { block: 'pascal' } })");
  });
});
