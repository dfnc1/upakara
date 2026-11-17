export interface SkillManifest {
  name: string;
  description: string;
  version?: string;
  author?: string;
  repository?: string;
  sourceUrl: string;
  rawContent?: string;
}

export interface SkillSearchResult {
  skills: SkillManifest[];
  source: "github" | "curated";
}
