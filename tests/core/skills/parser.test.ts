import { describe, expect, it } from "vitest";
import { parseSkillMarkdown } from "../../../src/core/skills/parser.js";

describe("Skill Parser", () => {
  it("parses valid frontmatter correctly", () => {
    const md = `---
name: my-sample-skill
description: Useful agent skill for testing
version: 1.2.0
author: gemini-team
---

# My Sample Skill

Details here.
`;

    const manifest = parseSkillMarkdown(md);
    expect(manifest.name).toBe("my-sample-skill");
    expect(manifest.description).toBe("Useful agent skill for testing");
    expect(manifest.version).toBe("1.2.0");
    expect(manifest.author).toBe("gemini-team");
  });

  it("extracts description from body if missing in frontmatter", () => {
    const md = `---
name: un-described-skill
---

# Heading

This is the first paragraph describing what this skill actually does for the agent.
`;

    const manifest = parseSkillMarkdown(md);
    expect(manifest.name).toBe("un-described-skill");
    expect(manifest.description).toContain("This is the first paragraph");
  });

  it("handles multiline yaml description with > symbol", () => {
    const md = `---
name: multiline-skill
description: >
  Line one of description
  and line two continues
version: 2.0.0
---

Content body
`;

    const manifest = parseSkillMarkdown(md);
    expect(manifest.name).toBe("multiline-skill");
    expect(manifest.description).toBe("Line one of description and line two continues");
    expect(manifest.version).toBe("2.0.0");
  });
});
