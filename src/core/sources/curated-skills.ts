import type { SkillManifest } from "../skills/types.js";

export const CURATED_SKILLS: SkillManifest[] = [
  {
    name: "antislop",
    description: "Anti Slop: Rules for AI Coding Agents to avoid generic and repetitive AI patterns.",
    version: "1.0.0",
    author: "google-gemini",
    repository: "gemini/skills",
    sourceUrl: "https://raw.githubusercontent.com/gemini/skills/main/antislop/SKILL.md",
  },
  {
    name: "security-audit",
    description: "Security guidance and vulnerability review for codebases, APIs, CLI tools, and libraries.",
    version: "1.0.0",
    author: "google-gemini",
    repository: "gemini/skills",
    sourceUrl: "https://raw.githubusercontent.com/gemini/skills/main/security-audit/SKILL.md",
  },
  {
    name: "codebase-researcher",
    description: "Systematic codebase exploration, architectural mapping, and dependency analysis for AI agents.",
    version: "1.0.0",
    author: "community",
    repository: "agentskills/catalog",
    sourceUrl: "https://raw.githubusercontent.com/agentskills/catalog/main/skills/codebase-researcher/SKILL.md",
  },
  {
    name: "database-architect",
    description: "Database schema design, query optimization, migration management, and PostgreSQL best practices.",
    version: "1.0.0",
    author: "community",
    repository: "agentskills/catalog",
    sourceUrl: "https://raw.githubusercontent.com/agentskills/catalog/main/skills/database-architect/SKILL.md",
  },
];
