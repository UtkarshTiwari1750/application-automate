import { Page, Locator } from "playwright";
import * as fs from "fs";
import * as path from "path";
import chalk from "chalk";

// ─────────────────────────────────────────────
// Logging
// ─────────────────────────────────────────────

let _debugMode = false;

export function setDebugMode(enabled: boolean): void {
  _debugMode = enabled;
}

export const log = {
  info: (msg: string) => console.log(chalk.cyan(`[INFO]  ${msg}`)),
  success: (msg: string) => console.log(chalk.green(`[OK]    ${msg}`)),
  warn: (msg: string) => console.log(chalk.yellow(`[WARN]  ${msg}`)),
  error: (msg: string) => console.log(chalk.red(`[ERROR] ${msg}`)),
  debug: (msg: string) => {
    if (_debugMode) console.log(chalk.gray(`[DEBUG] ${msg}`));
  },
  skip: (msg: string) => console.log(chalk.magenta(`[SKIP]  ${msg}`)),
};

// ─────────────────────────────────────────────
// Timing helpers
// ─────────────────────────────────────────────

/** Sleep for a random duration between [min, max] ms */
export async function randomDelay(
  minMs: number = 2000,
  maxMs: number = 5000
): Promise<void> {
  const ms = Math.floor(Math.random() * (maxMs - minMs + 1)) + minMs;
  log.debug(`Waiting ${ms}ms`);
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/** Fixed sleep in milliseconds */
export async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

// ─────────────────────────────────────────────
// Human-like typing
// ─────────────────────────────────────────────

/**
 * Types text character-by-character with jitter to mimic human input.
 * Clears existing content first.
 */
export async function humanType(
  page: Page,
  locator: Locator,
  text: string,
  charDelayMs: number = 80
): Promise<void> {
  await locator.click();
  // Select all and clear
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");

  for (const char of text) {
    await page.keyboard.type(char);
    // Jitter: ±30ms around base delay
    const jitter = Math.floor(Math.random() * 60) - 30;
    await sleep(Math.max(20, charDelayMs + jitter));
  }
}

// ─────────────────────────────────────────────
// Mouse simulation
// ─────────────────────────────────────────────

/**
 * Moves mouse to element with slight randomised offset before clicking.
 * Simulates human cursor not landing perfectly on center.
 */
export async function humanClick(
  page: Page,
  locator: Locator
): Promise<void> {
  const box = await locator.boundingBox();
  if (!box) {
    await locator.click();
    return;
  }

  const offsetX = (Math.random() - 0.5) * box.width * 0.4;
  const offsetY = (Math.random() - 0.5) * box.height * 0.4;

  await page.mouse.move(
    box.x + box.width / 2 + offsetX,
    box.y + box.height / 2 + offsetY,
    { steps: Math.floor(Math.random() * 10) + 5 }
  );
  await sleep(Math.floor(Math.random() * 200) + 50);
  await locator.click();
}

// ─────────────────────────────────────────────
// Scroll helpers
// ─────────────────────────────────────────────

/** Scrolls element into viewport before interacting */
export async function scrollIntoView(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await sleep(300);
}

/** Smoothly scrolls a container by `pixels` */
export async function smoothScroll(
  page: Page,
  selector: string,
  pixels: number
): Promise<void> {
  await page.evaluate(
    ({ sel, px }: { sel: string; px: number }) => {
      const el = document.querySelector(sel);
      if (el) el.scrollBy({ top: px, behavior: "smooth" });
    },
    { sel: selector, px: pixels }
  );
  await sleep(800);
}

// ─────────────────────────────────────────────
// Application log (persistent JSON)
// ─────────────────────────────────────────────

export interface ApplicationRecord {
  jobId: string;
  title: string;
  company: string;
  url: string;
  appliedAt: string; // ISO timestamp
  status: "applied" | "skipped" | "failed";
  skipReason?: string;
}

export class ApplicationLog {
  private filePath: string;
  private records: ApplicationRecord[] = [];

  constructor(logsDir: string) {
    this.filePath = path.join(logsDir, "applications.json");
    this.load();
  }

  private load(): void {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = fs.readFileSync(this.filePath, "utf-8");
        this.records = JSON.parse(raw) as ApplicationRecord[];
        log.debug(`Loaded ${this.records.length} previous records`);
      }
    } catch {
      log.warn("Could not load existing log — starting fresh");
      this.records = [];
    }
  }

  private persist(): void {
    fs.writeFileSync(this.filePath, JSON.stringify(this.records, null, 2));
  }

  hasApplied(jobId: string): boolean {
    return this.records.some(
      (r) => r.jobId === jobId && r.status === "applied"
    );
  }

  countApplied(): number {
    return this.records.filter((r) => r.status === "applied").length;
  }

  add(record: ApplicationRecord): void {
    // Replace existing record for same jobId if present
    const idx = this.records.findIndex((r) => r.jobId === record.jobId);
    if (idx !== -1) {
      this.records[idx] = record;
    } else {
      this.records.push(record);
    }
    this.persist();
  }
}

// ─────────────────────────────────────────────
// Keyword matching
// ─────────────────────────────────────────────

/** Returns true if text contains any of the keywords (case-insensitive) */
export function matchesKeywords(text: string, keywords: string[]): boolean {
  const lower = text.toLowerCase();
  return keywords.some((kw) => lower.includes(kw.toLowerCase()));
}

// ─────────────────────────────────────────────
// Retry helper
// ─────────────────────────────────────────────

/**
 * Retries an async operation up to `maxAttempts` times,
 * waiting `delayMs` between attempts.
 */
export async function retry<T>(
  fn: () => Promise<T>,
  maxAttempts: number = 3,
  delayMs: number = 1000
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      log.debug(`Attempt ${attempt}/${maxAttempts} failed: ${err}`);
      if (attempt < maxAttempts) await sleep(delayMs);
    }
  }
  throw lastError;
}

// ─────────────────────────────────────────────
// Safe element existence check
// ─────────────────────────────────────────────

/** Returns true if locator matches at least one element (non-throwing) */
export async function exists(
  locator: Locator,
  timeoutMs: number = 2000
): Promise<boolean> {
  try {
    await locator.waitFor({ state: "attached", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

/** Returns true if locator is visible (non-throwing) */
export async function isVisible(
  locator: Locator,
  timeoutMs: number = 2000
): Promise<boolean> {
  try {
    await locator.waitFor({ state: "visible", timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}
