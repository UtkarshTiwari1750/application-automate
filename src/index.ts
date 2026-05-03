#!/usr/bin/env ts-node

import { Command } from "commander";
import * as path from "path";
import * as fs from "fs";

import { buildConfig, UserConfig } from "./config";
import {
  log,
  setDebugMode,
  ApplicationLog,
  sleep,
} from "./utils";
import {
  LinkedInAutomation,
  createBrowserContext,
} from "./linkedin";

// ─────────────────────────────────────────────
// CLI definition
// ─────────────────────────────────────────────

const program = new Command();

program
  .name("linkedin-easy-apply")
  .description("Automates LinkedIn Easy Apply job applications")
  .version("1.0.0")
  .option(
    "-m, --max-applications <number>",
    "Maximum applications per run",
    "25"
  )
  .option(
    "-k, --keywords <list>",
    "Comma-separated job title keywords to filter",
    ""
  )
  .option(
    "-l, --location <string>",
    "Target location (overrides config)",
    ""
  )
  .option(
    "-u, --url <string>",
    "LinkedIn Jobs search URL to start from",
    ""
  )
  .option(
    "--max-steps <number>",
    "Skip jobs with more than N steps in the apply form",
    "3"
  )
  .option("--debug", "Enable verbose debug logging", false)
  .option("--headless", "Run browser in headless mode (not recommended)", false)
  .option(
    "--save-session",
    "Open browser for manual login then save session — do NOT apply",
    false
  );

program.parse(process.argv);
const opts = program.opts<{
  maxApplications: string;
  keywords: string;
  location: string;
  url: string;
  maxSteps: string;
  debug: boolean;
  headless: boolean;
  saveSession: boolean;
}>();

// ─────────────────────────────────────────────
// Bootstrap
// ─────────────────────────────────────────────

async function main(): Promise<void> {
  // Build config with CLI overrides
  const overrides: Partial<UserConfig> = {
    debugMode: opts.debug,
    headless: opts.headless,
    maxApplications: parseInt(opts.maxApplications, 10),
    maxStepsPerApplication: parseInt(opts.maxSteps, 10),
  };

  if (opts.keywords) {
    overrides.keywords = opts.keywords.split(",").map((k) => k.trim());
  }
  if (opts.location) overrides.location = opts.location;
  if (opts.url) overrides.jobSearchUrl = opts.url;

  const config = buildConfig(overrides);

  // Enable debug logging
  setDebugMode(config.debugMode);

  // Ensure directories exist
  ensureDir(config.sessionDir);
  ensureDir(config.logsDir);

  log.info("LinkedIn Easy Apply Automation — starting up");
  log.info(`Max applications : ${config.maxApplications}`);
  log.info(`Keywords         : ${config.keywords.join(", ") || "(all)"}`);
  log.info(`Location         : ${config.location}`);
  log.info(`Debug mode       : ${config.debugMode}`);

  // ── Save-session mode ─────────────────────────
  if (opts.saveSession) {
    await runSaveSessionMode(config);
    return;
  }

  // ── Normal apply mode ─────────────────────────
  await runApplyMode(config);
}

// ─────────────────────────────────────────────
// Save-session mode
// ─────────────────────────────────────────────

/**
 * Opens a browser window so the user can log in manually.
 * Playwright saves cookies/localStorage to the session directory
 * automatically when using a persistent context.
 */
async function runSaveSessionMode(config: UserConfig): Promise<void> {
  log.info("=== SAVE SESSION MODE ===");
  log.info(`Opening browser — please log in to LinkedIn manually.`);
  log.info(`Session will be saved to: ${config.sessionDir}`);
  log.info("Press Ctrl+C once you are logged in and the page has loaded.");

  const { context, page } = await createBrowserContext(
    config.sessionDir,
    config.viewport,
    false // always headed for login
  );

  await page.goto("https://www.linkedin.com/login", {
    waitUntil: "domcontentloaded",
  });

  log.info("Waiting for manual login… (press Ctrl+C when done)");

  // Keep alive until interrupted
  await new Promise<void>((resolve) => {
    process.on("SIGINT", () => resolve());
    process.on("SIGTERM", () => resolve());
  });

  log.info("Saving session…");
  await context.storageState({
    path: path.join(config.sessionDir, "state.json"),
  });
  await context.close();
  log.success("Session saved. You can now run without --save-session.");
}

// ─────────────────────────────────────────────
// Apply mode
// ─────────────────────────────────────────────

async function runApplyMode(config: UserConfig): Promise<void> {
  const { context, page } = await createBrowserContext(
    config.sessionDir,
    config.viewport,
    config.headless
  );

  const appLog = new ApplicationLog(config.logsDir);
  const alreadyApplied = appLog.countApplied();

  log.info(`Previous applications logged: ${alreadyApplied}`);

  const automation = new LinkedInAutomation(page, config, appLog);

  // Graceful shutdown handler
  let shuttingDown = false;
  async function shutdown(signal: string): Promise<void> {
    if (shuttingDown) return;
    shuttingDown = true;
    log.warn(`Caught ${signal} — closing browser gracefully…`);
    await automation.safeCloseModal().catch(() => {});
    await context.close().catch(() => {});
    process.exit(0);
  }
  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));

  try {
    await automation.run();
  } finally {
    log.info("Closing browser…");
    await sleep(1000);
    await context.close();
  }
}

// ─────────────────────────────────────────────
// Utility
// ─────────────────────────────────────────────

function ensureDir(dir: string): void {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

// ─────────────────────────────────────────────
// Run
// ─────────────────────────────────────────────

main().catch((err: unknown) => {
  log.error(`Fatal error: ${err}`);
  process.exit(1);
});
