import type { SkillManifest } from "./types.js";

/**
 * Parses frontmatter from a SKILL.md file and extracts manifest information.
 */
export function parseSkillMarkdown(
  markdownContent: string,
  defaults: Partial<SkillManifest> = {}
): SkillManifest {
  const frontmatterMatch = markdownContent.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*(?:\r?\n|$)/);

  let name = defaults.name || "unnamed-skill";
  let description = defaults.description || "";
  let version = defaults.version;
  let author = defaults.author;

  if (frontmatterMatch) {
    const rawYaml = frontmatterMatch[1];
    const lines = rawYaml.split(/\r?\n/);

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const colonIdx = line.indexOf(":");
      if (colonIdx === -1) continue;

      const key = line.slice(0, colonIdx).trim().toLowerCase();
      let value = line.slice(colonIdx + 1).trim();

      // Handle multiline string indicator `>` or `|`
      if (value === ">" || value === "|") {
        const multiline: string[] = [];
        let j = i + 1;
        while (j < lines.length && (lines[j].startsWith("  ") || lines[j].startsWith("\t"))) {
          multiline.push(lines[j].trim());
          j++;
        }
        value = multiline.join(" ");
        i = j - 1;
      }

      // Strip surrounding quotes
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }

      if (key === "name" && value) {
        name = value;
      } else if (key === "description" && value) {
        description = value;
      } else if (key === "version" && value) {
        version = value;
      } else if (key === "author" && value) {
        author = value;
      }
    }
  }

  // Fallback description from first non-header markdown paragraph if not in frontmatter
  if (!description) {
    const cleanBody = markdownContent.replace(/^---\s*[\s\S]*?---\s*/, "").trim();
    const firstParagraph = cleanBody
      .split(/\r?\n\r?\n/)
      .map((p) => p.trim())
      .find((p) => p && !p.startsWith("#"));
    if (firstParagraph) {
      description = firstParagraph.replace(/\r?\n/g, " ").slice(0, 200);
    }
  }

  return {
    name,
    description,
    version,
    author,
    repository: defaults.repository,
    sourceUrl: defaults.sourceUrl || "",
    rawContent: markdownContent,
  };
}
