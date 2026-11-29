import pc from "picocolors";
import { type DoctorOptions, runDoctor } from "../../core/doctor.js";

export interface DoctorCommandOptions extends DoctorOptions {
  json?: boolean;
  stdout?: (msg: string) => void;
  stderr?: (msg: string) => void;
}

export async function doctorCommand(options: DoctorCommandOptions = {}): Promise<number> {
  const log = options.stdout || console.log;
  const errLog = options.stderr || console.error;

  let report;
  try {
    report = await runDoctor(options);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    errLog(pc.red(`Error: ${msg}`));
    process.exitCode = 1;
    return 1;
  }

  if (options.json) {
    log(JSON.stringify(report, null, 2));
    if (report.summary.error > 0) {
      process.exitCode = 1;
      return 1;
    }
    return 0;
  }

  log("");
  log(pc.bold(`Upakara Doctor (${report.agent})`));
  log(pc.dim(`Config: ${report.configPath}`));
  log("");

  for (const check of report.checks) {
    const icon =
      check.status === "ok"
        ? pc.green("✓")
        : check.status === "warn"
          ? pc.yellow("⚠")
          : pc.red("✗");
    const cat = pc.dim(`[${check.category}]`);
    log(`  ${icon} ${cat} ${check.message}`);
    if (check.hint) {
      log(`      ${pc.dim(`Hint: ${check.hint}`)}`);
    }
  }

  log("");
  log(
    `Summary: ${pc.green(`${report.summary.ok} ok`)}, ${pc.yellow(`${report.summary.warn} warning${report.summary.warn === 1 ? "" : "s"}`)}, ${pc.red(`${report.summary.error} error${report.summary.error === 1 ? "" : "s"}`)}`
  );
  log("");

  if (report.summary.error > 0) {
    process.exitCode = 1;
    return 1;
  }
  return 0;
}
