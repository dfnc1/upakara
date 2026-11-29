import { describe, expect, it } from "vitest";
import { PayloadSizeLimitError } from "../../../src/core/install/security.js";
import {
  fetchSkillManifest,
  githubHtmlUrlToRawUrl,
  searchSkills,
} from "../../../src/core/sources/github.js";

describe("github skill source", () => {
  it("converts GitHub blob HTML URLs into raw URLs preserving ref/SHA", () => {
    expect(
      githubHtmlUrlToRawUrl(
        "https://github.com/anthropics/skills/blob/a1b2c3d/skills/pdf/SKILL.md",
        "anthropics/skills",
        "skills/pdf/SKILL.md"
      )
    ).toBe("https://raw.githubusercontent.com/anthropics/skills/a1b2c3d/skills/pdf/SKILL.md");

    expect(githubHtmlUrlToRawUrl(undefined, "org/repo", "skills/test/SKILL.md")).toBe(
      "https://raw.githubusercontent.com/org/repo/HEAD/skills/test/SKILL.md"
    );
  });

  it("uses html_url ref when mapping GitHub search results", async () => {
    const mockFetch = async () =>
      new Response(
        JSON.stringify({
          total_count: 1,
          items: [
            {
              name: "SKILL.md",
              path: "skills/custom/SKILL.md",
              html_url: "https://github.com/acme/tools/blob/release-v2/skills/custom/SKILL.md",
              repository: {
                full_name: "acme/tools",
                owner: { login: "acme" },
                description: "Custom tools",
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );

    const result = await searchSkills("custom", {
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    expect(result.source).toBe("github");
    expect(result.skills[0].sourceUrl).toBe(
      "https://raw.githubusercontent.com/acme/tools/release-v2/skills/custom/SKILL.md"
    );
  });

  it("enforces payload size limits when fetching raw SKILL.md", async () => {
    const oversized = new Response("ok", {
      status: 200,
      headers: { "content-length": String(5 * 1024 * 1024) },
    });

    await expect(
      fetchSkillManifest("https://example.com/SKILL.md", {
        fetchFn: (async () => oversized) as unknown as typeof fetch,
      })
    ).rejects.toThrow(PayloadSizeLimitError);
  });
});
