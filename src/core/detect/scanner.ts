import path from "node:path";
import {
  defaultDetectionRules,
  type DetectionRule,
  type DetectionSignal,
  pathExists,
} from "./rules.js";

export interface ScanResult {
  workspaceDir: string;
  signals: DetectionSignal[];
}

export async function scanWorkspace(
  workspaceDir: string = process.cwd(),
  customRules?: DetectionRule[]
): Promise<ScanResult> {
  const resolvedDir = path.resolve(workspaceDir);
  const exists = await pathExists(resolvedDir);
  if (!exists) {
    throw new Error(`Workspace directory does not exist: ${resolvedDir}`);
  }

  const rules = customRules || defaultDetectionRules;
  const rawSignals: DetectionSignal[] = [];

  for (const rule of rules) {
    try {
      const result = await rule.evaluate(resolvedDir);
      rawSignals.push(...result);
    } catch {
      // Non-fatal rule evaluation failure
    }
  }

  // Deduplicate signals by tool identifier
  const seenIdentifiers = new Map<string, DetectionSignal>();
  for (const signal of rawSignals) {
    const existing = seenIdentifiers.get(signal.identifier);
    if (!existing) {
      seenIdentifiers.set(signal.identifier, signal);
    } else {
      // Merge reason if new file matched
      if (!existing.matchedFile.includes(signal.matchedFile)) {
        existing.matchedFile = `${existing.matchedFile}, ${signal.matchedFile}`;
        existing.reason = `${existing.reason}; ${signal.reason}`;
      }
    }
  }

  return {
    workspaceDir: resolvedDir,
    signals: Array.from(seenIdentifiers.values()),
  };
}
