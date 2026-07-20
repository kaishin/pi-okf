import { describe, expect, it } from "vitest";
import { parseFrontmatter } from "../src/frontmatter.js";

describe("parseFrontmatter", () => {
  it("parses valid frontmatter", () => {
    const result = parseFrontmatter(
      "---\ntype: Concept\ntitle: Hello\n---\n\n# Body\n",
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hasFrontmatter).toBe(true);
    expect(result.data.type).toBe("Concept");
    expect(result.content).toMatch(/# Body/);
  });

  it("reports missing frontmatter without error", () => {
    const result = parseFrontmatter("# Just a heading\n");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.hasFrontmatter).toBe(false);
  });

  it("reports invalid YAML with line number", () => {
    const result = parseFrontmatter("---\ntitle: [\n---\n\nbody\n");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toMatch(/YAML|yaml|Invalid/i);
    expect(result.line).toBeTypeOf("number");
  });

  it("rejects non-mapping frontmatter", () => {
    const result = parseFrontmatter("---\n- just\n- a\n- list\n---\n\nx\n");
    expect(result.ok).toBe(false);
  });
});
