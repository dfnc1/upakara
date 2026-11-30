import pc from "picocolors";
import { type AuditOptions, runAudit } from "../../core/audit.js";

export interface AuditCommandOptions extends AuditOptions {
  json?: boolean;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function auditCommand(
  target?: string,
  options: AuditCommandOptions = {}
): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  let report;
  try {
    report = await runAudit({
      ...options,
      target: target || options.target,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    errLog(pc.red(`Error: ${msg}`));
    process.exitCode = 1;
    return 1;
  }

  const hasSevere = report.summary.critical > 0 || report.summary.high > 0;

  if (options.json) {
    log(JSON.stringify(report, null, 2));
    if (hasSevere) {
      process.exitCode = 1;
      return 1;
    }
    return 0;
  }

  log("");
  const targetSuffix = report.target ? ` — target: ${report.target}` : "";
  log(pc.bold(`Upakara Security Audit (${report.agent})${targetSuffix}`));
  log(
    pc.dim(
      `Scanned: ${report.summary.scanned.mcpServers} MCP server(s), ${report.summary.scanned.skills} skill(s), ${report.summary.scanned.hooks} hook(s)${report.offline ? " [offline]" : ""}`
    )
  );
  log("");

  if (report.findings.length === 0) {
    log(pc.green("✓ No security findings detected."));
  } else {
    for (const finding of report.findings) {
      const badge =
        finding.severity === "critical"
          ? pc.bgRed(pc.white(" CRITICAL "))
          : finding.severity === "high"
            ? pc.red("[high]")
            : finding.severity === "medium"
              ? pc.yellow("[medium]")
              : pc.cyan("[info]");
      const cat = pc.dim(`[${finding.category}]`);
      log(`  ${badge} ${cat} ${finding.message}`);
      log(`      ${pc.dim(`Target: ${finding.target}`)}`);
      if (finding.hint) {
        log(`      ${pc.dim(`Hint:   ${finding.hint}`)}`);
      }
    }
  }

  log("");
  log(
    `Summary: ${pc.red(`${report.summary.critical} critical`)}, ${pc.red(`${report.summary.high} high`)}, ${pc.yellow(`${report.summary.medium} medium`)}, ${pc.cyan(`${report.summary.info} info`)}`
  );
  log("");

  if (hasSevere) {
    process.exitCode = 1;
    return 1;
  }
  return 0;
}
