import { Page, BrowserContext, Locator } from "playwright";
import * as fs from "fs";
import {
  log,
  randomDelay,
  sleep,
  humanType,
  humanClick,
  scrollIntoView,
  smoothScroll,
  exists,
  isVisible,
  matchesKeywords,
  retry,
  ApplicationLog,
  ApplicationRecord,
} from "./utils";
import { UserConfig } from "./config";

// ─────────────────────────────────────────────
// Selectors — centralised, resilient
// ─────────────────────────────────────────────
//
// LinkedIn frequently changes class names, so we use aria / text / role
// selectors wherever possible.  CSS fallbacks are stored here so they
// can be updated in one place without touching the logic.

// ─────────────────────────────────────────────
// Selector registry
// ─────────────────────────────────────────────
//
// Rules:
//   1. Prefer aria-label / data-* over class names  (stable across deploys)
//   2. When CSS is needed, use partial-match `*=`   (survives hashed suffixes)
//   3. Comma-join alternatives so Playwright picks first match
//   4. jobListCandidates is an ordered list tried at runtime
//
const SELECTORS = {
  // Job list container — tried in order in waitForJobList()
  jobListCandidates: [
    // Current (2025+): scaffold layout
    "div.scaffold-layout__list-container",
    "ul.scaffold-layout__list-container",
    // Alternate current layout
    "div[class*='jobs-search-results-list']",
    ".jobs-search-results-list",
    // Two-pane results wrapper
    "div.jobs-search-two-pane__results",
    // Last-resort: any ul containing job cards
    "ul:has(li[data-occludable-job-id])",
  ],

  // Job cards — data attribute is the most stable signal LinkedIn has
  jobCard: "li[data-occludable-job-id]",

  // Title link inside a card
  jobCardTitle: [
    "a.job-card-list__title--link",          // current class name
    "a[class*='job-card-list__title']",       // partial match fallback
    "a[data-control-name='job_card_title']",  // older data attribute
  ].join(", "),

  // Company name inside a card
  jobCardCompany: [
    "span[class*='primary-description']",
    ".job-card-container__primary-description",
    ".artdeco-entity-lockup__subtitle span",
  ].join(", "),

  // ── Job detail panel ──────────────────────

  // Easy Apply button (aria-label is definitive)
  easyApplyButton: 'button[aria-label*="Easy Apply"]',

  // ── Easy Apply modal ──────────────────────
  // role="dialog" is the most reliable — LinkedIn always uses it
  modal: 'div[role="dialog"]',

  // Navigation buttons — matched by aria-label (locale-independent for EN)
  nextButton: [
    'button[aria-label="Continue to next step"]',
    'button[aria-label*="next step"]',
    // text fallback via Playwright CSS extension
    'button:has-text("Next")',
  ].join(", "),

  reviewButton: [
    'button[aria-label="Review your application"]',
    'button[aria-label*="Review"]',
    'button:has-text("Review")',
  ].join(", "),

  submitButton: [
    'button[aria-label="Submit application"]',
    'button[aria-label*="Submit"]',
    'button:has-text("Submit application")',
  ].join(", "),

  dismissButton: [
    'button[aria-label="Dismiss"]',
    'button[aria-label*="Dismiss"]',
    'button[data-test-modal-close-btn]',
    // LinkedIn also uses an X icon button at top-right of dialogs
    'button[class*="modal__dismiss"]',
    'button[class*="artdeco-modal__dismiss"]',
  ].join(", "),

  discardButton: [
    'button[data-test-dialog-primary-btn]',
    'button:has-text("Discard")',
  ].join(", "),

  saveProgressButton: [
    'button[data-test-dialog-secondary-btn]',
    'button:has-text("Save")',
  ].join(", "),

  // ── Form fields ───────────────────────────

  phoneInput: [
    'input[id*="phoneNumber"]',
    'input[name*="phone"]',
    'input[id*="phone"]',
  ].join(", "),

  coverLetterTextarea: [
    'textarea[id*="cover-letter"]',
    'textarea[id*="coverLetter"]',
    'textarea[name*="coverLetter"]',
    'textarea[name*="cover"]',
  ].join(", "),

  fileUploadInput: 'input[type="file"]',
  dropdownSelect: "select",
  radioInput: 'input[type="radio"]',
  checkboxInput: 'input[type="checkbox"]',

  textInput: [
    'input[type="text"]',
    'input[type="number"]',
    'input[type="email"]',
    'input[type="tel"]',
  ].join(", "),

  errorMessage: [
    ".artdeco-inline-feedback--error",
    '[class*="inline-feedback--error"]',
    '[data-test-form-element-error]',
  ].join(", "),

  // Pagination
  nextPageButton: [
    'button[aria-label="View next page"]',
    'button[aria-label*="next page"]',
    'li[data-test-pagination-page-btn] button',
  ].join(", "),
};

// ─────────────────────────────────────────────
// Skip reasons (typed enum)
// ─────────────────────────────────────────────

type SkipReason =
  | "no_easy_apply"
  | "external_redirect"
  | "cover_letter_required"
  | "too_many_steps"
  | "unknown_field"
  | "duplicate"
  | "keyword_mismatch"
  | "validation_error"
  | "apply_error";

// ─────────────────────────────────────────────
// Main LinkedIn automation class
// ─────────────────────────────────────────────

export class LinkedInAutomation {
  private page: Page;
  private config: UserConfig;
  private appLog: ApplicationLog;
  private appliedCount = 0;

  constructor(page: Page, config: UserConfig, appLog: ApplicationLog) {
    this.page = page;
    this.config = config;
    this.appLog = appLog;
  }

  // ─── Entry point ────────────────────────────

  async run(): Promise<void> {
    log.info("Navigating to LinkedIn Jobs…");
    await this.page.goto(this.config.jobSearchUrl, {
      waitUntil: "domcontentloaded",
      timeout: 30_000,
    });
    await randomDelay(this.config.minDelayMs, this.config.maxDelayMs);

    // Verify we're logged in
    await this.assertLoggedIn();

    log.info("Starting job scan…");
    let pageNumber = 1;

    while (this.appliedCount < this.config.maxApplications) {
      log.info(`─── Page ${pageNumber} ───`);
      const processedOnThisPage = await this.processJobsOnCurrentPage();

      if (processedOnThisPage === 0) {
        log.warn("No processable jobs found on this page — stopping.");
        break;
      }

      if (this.appliedCount >= this.config.maxApplications) {
        log.success(
          `Reached application cap (${this.config.maxApplications}). Done.`
        );
        break;
      }

      const hasNext = await this.goToNextPage();
      if (!hasNext) {
        log.info("No more pages.");
        break;
      }
      pageNumber++;
      await randomDelay(this.config.minDelayMs, this.config.maxDelayMs);
    }

    log.success(
      `Run complete. Applied to ${this.appliedCount} job(s) this session.`
    );
  }

  // ─── Session guard ───────────────────────────

  private async assertLoggedIn(): Promise<void> {
    const isLoggedOut =
      (await exists(
        this.page.locator('a[href*="/login"]').first(),
        3000
      )) ||
      this.page.url().includes("/login") ||
      this.page.url().includes("/authwall");

    if (isLoggedOut) {
      throw new Error(
        "Not logged in to LinkedIn. " +
          "Run `npm run save-session` first to save your session."
      );
    }
    log.success("Session verified — logged in.");
  }

  // ─── Page iteration ──────────────────────────

  private async processJobsOnCurrentPage(): Promise<number> {
    await this.waitForJobList();

    // Give the virtual list a moment to render cards after container is visible
    await sleep(1500);

    const jobCards = await this.page
      .locator(SELECTORS.jobCard)
      .all();

    log.info(`Found ${jobCards.length} job card(s) on page`);

    let processed = 0;

    for (const card of jobCards) {
      if (this.appliedCount >= this.config.maxApplications) break;

      try {
        const result = await this.processJobCard(card);
        if (result !== "skip_silent") processed++;
      } catch (err) {
        log.error(`Unhandled error on job card: ${err}`);
        await this.safeCloseModal(true); // save draft rather than discard on unexpected error
      }

      await randomDelay(this.config.minDelayMs, this.config.maxDelayMs);
    }

    return processed;
  }

  private async waitForJobList(): Promise<void> {
    const TIMEOUT_PER_CANDIDATE = 5_000;

    for (const selector of SELECTORS.jobListCandidates) {
      try {
        await this.page
          .locator(selector)
          .first()
          .waitFor({ state: "visible", timeout: TIMEOUT_PER_CANDIDATE });
        log.debug(`Job list matched with selector: "${selector}"`);
        return; // found — done
      } catch {
        log.debug(`Selector not found: "${selector}"`);
      }
    }

    // Nothing matched — dump the page structure to help with debugging
    await this.debugPageStructure();
    throw new Error(
      "Could not locate the job list container. " +
        "LinkedIn may have updated their DOM — check debug output above."
    );
  }

  /**
   * Dumps top-level element classes and IDs to stderr so selectors
   * can be updated without opening DevTools manually.
   */
  private async debugPageStructure(): Promise<void> {
    log.warn("=== PAGE STRUCTURE DEBUG ===");
    try {
      const info = await this.page.evaluate(() => {
        const hints: string[] = [];

        // Anything that looks like a results / scaffold container
        const candidates = document.querySelectorAll(
          '[class*="results"], [class*="scaffold"], [class*="jobs-search"], [id*="jobs"]'
        );
        candidates.forEach((el) => {
          hints.push(
            `<${el.tagName.toLowerCase()} class="${el.className.toString().slice(0, 120)}" id="${el.id}">`
          );
        });
        return hints.slice(0, 30);
      });
      info.forEach((line) => log.warn(line));
    } catch (err) {
      log.warn(`Could not evaluate page: ${err}`);
    }
    log.warn("=== END DEBUG ===");
  }

  // ─── Job card processing ─────────────────────

  private async processJobCard(
    card: Locator
  ): Promise<"applied" | "skipped" | "skip_silent"> {
    await scrollIntoView(card);

    // Job ID lives directly on the <li> data attribute — most stable source
    const jobId =
      (await card.getAttribute("data-occludable-job-id")) ?? "";

    // Extract basic info from card
    const titleLocator = card.locator(SELECTORS.jobCardTitle).first();
    const companyLocator = card.locator(SELECTORS.jobCardCompany).first();

    const titleText = (await titleLocator.textContent().catch(() => "")) ?? "";
    const companyText = (await companyLocator.textContent().catch(() => "")) ?? "";
    const jobUrl = (await titleLocator.getAttribute("href").catch(() => "")) ?? "";

    const title = titleText.trim();
    const company = companyText.trim();

    // If we can't even read the title the card probably isn't rendered yet
    if (!title && !jobId) {
      log.debug("Card has no title or job ID — skipping (not rendered)");
      return "skip_silent";
    }

    log.debug(`Inspecting: "${title}" at "${company}" (${jobId})`);

    // Dedup check
    if (jobId && this.appLog.hasApplied(jobId)) {
      log.skip(`Already applied — ${title} @ ${company}`);
      return "skip_silent";
    }

    // Keyword filter
    if (this.config.keywords.length > 0) {
      if (!matchesKeywords(title, this.config.keywords)) {
        log.skip(`Keyword mismatch — "${title}"`);
        this.recordSkip(jobId, title, company, jobUrl, "keyword_mismatch");
        return "skipped";
      }
    }

    // Click job card to load detail panel
    await humanClick(this.page, titleLocator);
    await randomDelay(1500, 3000);

    // Check for Easy Apply button in detail panel
    const easyApplyBtn = this.page
      .locator(SELECTORS.easyApplyButton)
      .first();

    if (!(await isVisible(easyApplyBtn, 5000))) {
      log.skip(`No Easy Apply button — "${title}"`);
      this.recordSkip(jobId, title, company, jobUrl, "no_easy_apply");
      return "skipped";
    }

    // Attempt application
    const outcome = await this.applyToJob(
      easyApplyBtn,
      jobId,
      title,
      company,
      jobUrl
    );

    if (outcome === "applied") {
      this.appliedCount++;
      log.success(
        `Applied [${this.appliedCount}/${this.config.maxApplications}] — "${title}" @ "${company}"`
      );
    }

    return outcome;
  }

  // ─── Easy Apply flow ─────────────────────────

  private async applyToJob(
    easyApplyBtn: Locator,
    jobId: string,
    title: string,
    company: string,
    jobUrl: string
  ): Promise<"applied" | "skipped"> {
    log.info(`Starting Easy Apply for "${title}"`);

    try {
      await humanClick(this.page, easyApplyBtn);
      await randomDelay(1500, 2500);

      // Confirm modal opened (not an external redirect).
      // We do NOT filter by text — "Easy Apply" appears in the button's
      // aria-label but not in the modal body itself.
      const modal = this.page.locator(SELECTORS.modal).first();
      if (!(await isVisible(modal, 6000))) {
        log.skip(`Modal did not open — possible external redirect`);
        this.recordSkip(jobId, title, company, jobUrl, "external_redirect");
        return "skipped";
      }

      // Secondary check: verify this is an application form, not an unrelated
      // dialog (e.g. cookie banner, profile prompt).
      const isAppForm = await exists(
        modal
          .locator(
            'input, select, textarea,' +
            ' button[aria-label*="Submit"], button[aria-label*="Continue"],' +
            ' button[aria-label*="Review"]'
          )
          .first(),
        3000
      );
      if (!isAppForm) {
        log.debug("Dialog opened but is not an application form — closing");
        await this.safeCloseModal();
        this.recordSkip(jobId, title, company, jobUrl, "external_redirect");
        return "skipped";
      }

      const skipReason = await this.fillApplicationModal(modal);

      if (skipReason) {
        log.skip(`Skipping "${title}": ${skipReason}`);
        await this.safeCloseModal();
        this.recordSkip(jobId, title, company, jobUrl, skipReason);
        return "skipped";
      }

      // Successfully submitted
      this.appLog.add({
        jobId,
        title,
        company,
        url: jobUrl,
        appliedAt: new Date().toISOString(),
        status: "applied",
      });
      return "applied";
    } catch (err) {
      log.error(`Error applying to "${title}": ${err}`);
      await this.safeCloseModal(true); // save draft rather than discard on unexpected error
      this.appLog.add({
        jobId,
        title,
        company,
        url: jobUrl,
        appliedAt: new Date().toISOString(),
        status: "failed",
        skipReason: String(err),
      });
      return "skipped";
    }
  }

  // ─── Modal step walker ───────────────────────

  private async fillApplicationModal(
    modal: Locator
  ): Promise<SkipReason | null> {
    let stepCount = 0;
    const MAX_STEP_LOOPS = 20; // safety valve

    for (let loop = 0; loop < MAX_STEP_LOOPS; loop++) {
      await randomDelay(this.config.minDelayMs, this.config.maxDelayMs);

      // Check step count vs allowed maximum
      if (stepCount > this.config.maxStepsPerApplication) {
        return "too_many_steps";
      }

      // Cover letter check (bail immediately)
      const hasCoverLetter = await exists(
        modal.locator(SELECTORS.coverLetterTextarea).first(),
        1500
      );
      if (hasCoverLetter) {
        return "cover_letter_required";
      }

      // Fill visible form fields on this step
      const unknownField = await this.fillFormFields(modal);
      if (unknownField) return "unknown_field";

      // Check for persistent validation errors
      const hasErrors = await this.hasValidationErrors(modal);
      if (hasErrors) {
        log.warn("Validation errors detected — skipping");
        return "validation_error";
      }

      // Determine which navigation button to click
      const submitBtn = modal
        .locator(SELECTORS.submitButton)
        .first();
      const reviewBtn = modal
        .locator(SELECTORS.reviewButton)
        .first();
      const nextBtn = modal.locator(SELECTORS.nextButton).first();

      if (await isVisible(submitBtn, 1500)) {
        log.debug("Clicking Submit…");
        await humanClick(this.page, submitBtn);
        await randomDelay(2000, 4000);
        // If the submit button is still visible the form didn't advance — likely a validation error
        if (await isVisible(modal.locator(SELECTORS.submitButton).first(), 2000)) {
          if (await this.hasValidationErrors(modal)) {
            return "validation_error";
          }
        }
        // Dismiss post-submission confirmation dialog ("Your application was sent")
        const confirmDismiss = this.page.locator(SELECTORS.dismissButton).first();
        if (await isVisible(confirmDismiss, 3000)) {
          await humanClick(this.page, confirmDismiss);
          await sleep(500);
        }
        return null; // applied
      } else if (await isVisible(reviewBtn, 1500)) {
        log.debug("Clicking Review…");
        await humanClick(this.page, reviewBtn);
        stepCount++;
      } else if (await isVisible(nextBtn, 1500)) {
        log.debug("Clicking Next…");
        await humanClick(this.page, nextBtn);
        stepCount++;
      } else {
        // No recognisable navigation button
        log.warn("Could not find a navigation button in modal");
        return "apply_error";
      }
    }

    log.warn("Exceeded modal loop limit — aborting");
    return "apply_error";
  }

  // ─── Form field handler ──────────────────────

  /**
   * Fills all visible, fillable fields in the modal for the current step.
   * Returns a SkipReason if an unhandled field is found, otherwise null.
   */
  private async fillFormFields(modal: Locator): Promise<SkipReason | null> {
    // Phone number
    const phoneInputs = await modal
      .locator(SELECTORS.phoneInput)
      .all();
    for (const input of phoneInputs) {
      if (await isVisible(input, 1000)) {
        const current = await input.inputValue();
        if (!current.trim()) {
          log.debug("Filling phone number");
          await scrollIntoView(input);
          await humanType(
            this.page,
            input,
            this.config.phone,
            this.config.typingDelayMs
          );
          await randomDelay(500, 1000);
        }
      }
    }

    // File upload (resume)
    const fileInputs = await modal
      .locator(SELECTORS.fileUploadInput)
      .all();
    for (const input of fileInputs) {
      if (await exists(input, 1000)) {
        if (this.config.resumePath && fs.existsSync(this.config.resumePath)) {
          log.debug(`Uploading resume: ${this.config.resumePath}`);
          await input.setInputFiles(this.config.resumePath);
          await randomDelay(1000, 2000);
        } else {
          log.warn(
            `Resume not found at ${this.config.resumePath} — skipping upload`
          );
        }
      }
    }

    // Dropdowns
    const selects = await modal.locator(SELECTORS.dropdownSelect).all();
    for (const sel of selects) {
      if (await isVisible(sel, 1000)) {
        const options = await sel.locator("option").all();
        // Skip if only one option or first is a placeholder
        if (options.length > 1) {
          log.debug("Selecting first dropdown option");
          await scrollIntoView(sel);
          // Try index 1 to skip placeholder
          await sel.selectOption({ index: 1 });
          await randomDelay(300, 600);
        }
      }
    }

    // Radio buttons — select the first one in each group
    const radios = await modal.locator(SELECTORS.radioInput).all();
    const radioGroups = new Set<string>();
    for (const radio of radios) {
      if (await isVisible(radio, 1000)) {
        const name = (await radio.getAttribute("name")) ?? "";
        if (!radioGroups.has(name)) {
          radioGroups.add(name);
          log.debug(`Selecting first radio in group "${name}"`);
          await scrollIntoView(radio);
          // force:true bypasses pointer-event interception (e.g. download button overlaying resume card)
          await radio.click({ force: true });
          await randomDelay(200, 500);
        }
      }
    }

    // Text inputs that are empty — try to fill with sensible defaults
    const textInputs = await modal.locator(SELECTORS.textInput).all();
    for (const input of textInputs) {
      if (!(await isVisible(input, 1000))) continue;

      const current = (await input.inputValue()).trim();
      if (current !== "") continue; // already filled

      const label = await this.getLabelForInput(modal, input);
      const value = this.inferDefaultValue(label);

      if (value !== null) {
        log.debug(`Filling field "${label}" with "${value}"`);
        await scrollIntoView(input);
        await humanType(
          this.page,
          input,
          value,
          this.config.typingDelayMs
        );
        await randomDelay(300, 700);
      } else {
        log.warn(`Unknown required field: "${label}" — skipping job`);
        return "unknown_field";
      }
    }

    return null;
  }

  // ─── Label inference ─────────────────────────

  private async getLabelForInput(
    modal: Locator,
    input: Locator
  ): Promise<string> {
    try {
      const id = await input.getAttribute("id");
      if (id) {
        const label = modal.locator(`label[for="${id}"]`).first();
        if (await exists(label, 500)) {
          return (await label.textContent()) ?? "";
        }
      }
      // Fallback: aria-label or placeholder
      const ariaLabel = await input.getAttribute("aria-label");
      if (ariaLabel) return ariaLabel;
      const placeholder = await input.getAttribute("placeholder");
      if (placeholder) return placeholder;
    } catch {
      // non-fatal
    }
    return "";
  }

  /**
   * Maps common field labels to safe default values.
   * Returns null if the field is unrecognised (triggers skip).
   */
  private inferDefaultValue(label: string): string | null {
    const lower = label.toLowerCase();

    if (lower.includes("phone") || lower.includes("mobile"))
      return this.config.phone;
    if (lower.includes("first") && lower.includes("name"))
      return this.config.fullName.split(" ")[0];
    if (lower.includes("last") && lower.includes("name"))
      return this.config.fullName.split(" ").slice(1).join(" ");
    if (lower.includes("name") && !lower.includes("company"))
      return this.config.fullName;
    if (lower.includes("email")) return this.config.email;
    if (lower.includes("city") || lower.includes("location"))
      return this.config.location;
    if (lower.includes("years") || lower.includes("experience"))
      return "3"; // safe default
    if (lower.includes("salary") || lower.includes("compensation"))
      return ""; // leave blank — don't skip for this

    return null; // unrecognised → skip
  }

  // ─── Validation error detection ──────────────

  private async hasValidationErrors(modal: Locator): Promise<boolean> {
    const errors = await modal
      .locator(SELECTORS.errorMessage)
      .all();
    for (const err of errors) {
      if (await isVisible(err, 500)) return true;
    }
    return false;
  }

  // ─── Modal cleanup ────────────────────────────

  async safeCloseModal(saveProgress: boolean = false): Promise<void> {
    try {
      const dismissBtn = this.page
        .locator(SELECTORS.dismissButton)
        .first();
      if (await isVisible(dismissBtn, 3000)) {
        await humanClick(this.page, dismissBtn);
        await sleep(800);
      }

      if (saveProgress) {
        // Prefer saving draft over discarding when closing due to an error
        const saveBtn = this.page.locator(SELECTORS.saveProgressButton).first();
        if (await isVisible(saveBtn, 2000)) {
          log.info("Saving application as draft…");
          await humanClick(this.page, saveBtn);
          await sleep(800);
          return;
        }
      }

      // Confirm discard dialog if it appears
      const discardBtn = this.page
        .locator(SELECTORS.discardButton)
        .first();
      if (await isVisible(discardBtn, 2000)) {
        await humanClick(this.page, discardBtn);
        await sleep(800);
      }
    } catch (err) {
      log.debug(`safeCloseModal non-fatal error: ${err}`);
    }
  }

  // ─── Pagination ───────────────────────────────

  private async goToNextPage(): Promise<boolean> {
    const nextPageBtn = this.page
      .locator(SELECTORS.nextPageButton)
      .first();

    if (!(await isVisible(nextPageBtn, 3000))) return false;

    log.info("Navigating to next page…");
    await scrollIntoView(nextPageBtn);
    await humanClick(this.page, nextPageBtn);
    await randomDelay(2000, 4000);
    await this.waitForJobList();
    return true;
  }

  // ─── Helpers ──────────────────────────────────

  private recordSkip(
    jobId: string,
    title: string,
    company: string,
    url: string,
    reason: SkipReason
  ): void {
    const record: ApplicationRecord = {
      jobId,
      title,
      company,
      url,
      appliedAt: new Date().toISOString(),
      status: "skipped",
      skipReason: reason,
    };
    this.appLog.add(record);
  }
}

// ─────────────────────────────────────────────
// Browser context factory
// ─────────────────────────────────────────────

/**
 * Creates (or reopens) a persistent Playwright browser context.
 * The session directory is used to persist cookies / local storage
 * between runs so the user stays logged in to LinkedIn.
 */
export async function createBrowserContext(
  sessionDir: string,
  viewport: { width: number; height: number },
  headless: boolean = false
): Promise<{ context: BrowserContext; page: Page }> {
  const { chromium } = await import("playwright");

  const context = await chromium.launchPersistentContext(sessionDir, {
    headless,
    viewport,
    userAgent:
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
    locale: "en-US",
    timezoneId: "America/New_York",
    args: [
      "--no-sandbox",
      "--disable-blink-features=AutomationControlled",
      "--disable-infobars",
      "--disable-extensions",
    ],
    ignoreDefaultArgs: ["--enable-automation"],
  });

  // Inject stealth overrides on every page
  await context.addInitScript(() => {
    // Mask WebDriver presence
    Object.defineProperty(navigator, "webdriver", { get: () => false });

    // Spoof plugins list
    Object.defineProperty(navigator, "plugins", {
      get: () => [1, 2, 3, 4, 5],
    });

    // Spoof languages
    Object.defineProperty(navigator, "languages", {
      get: () => ["en-US", "en"],
    });

    // Prevent headless fingerprinting via chrome object
    (window as unknown as Record<string, unknown>).chrome = {
      runtime: {},
    };
  });

  const page = await context.newPage();

  // Intercept and log console errors in debug mode
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      // Use a synchronous flag check via closure
    }
  });

  return { context, page };
}
