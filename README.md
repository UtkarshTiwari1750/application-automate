# LinkedIn Easy Apply Automation

Production-grade Playwright (TypeScript) automation for LinkedIn Easy Apply.

---

## Project Structure

```
job-automation/
├── src/
│   ├── index.ts          # CLI entry point & orchestration
│   ├── config.ts         # User config and defaults
│   ├── linkedin.ts       # LinkedIn automation logic
│   └── utils.ts          # Helpers: delay, typing, logging, log
├── logs/
│   └── applications.json # Persistent record of all applications
├── session/              # Playwright browser state (cookies, localStorage)
├── assets/               # Put your resume.pdf here
├── package.json
└── tsconfig.json
```

---

## Setup

### 1. Install dependencies

```bash
npm install
npx playwright install chromium
```

### 2. Edit your config

Open `src/config.ts` and update `DEFAULT_CONFIG`:

```ts
fullName: "Jane Doe",
email:    "jane@example.com",
phone:    "+1-415-555-0123",
resumePath: path.resolve(__dirname, "../assets/resume.pdf"),

keywords: ["Software Engineer", "Backend", "Node.js"],
location: "Remote",

// Paste a pre-filtered LinkedIn Jobs URL here:
jobSearchUrl: "https://www.linkedin.com/jobs/search/?f_AL=true&keywords=...",
```

Place your resume at `assets/resume.pdf` (create the folder).

### 3. Save your LinkedIn session (one-time)

This opens a real browser window. Log in manually, then press **Ctrl+C**.

```bash
npm run apply -- --save-session
```

Your cookies are saved to `session/`. You never need to log in again unless
LinkedIn expires your session.

### 4. Run the automation

```bash
npm run apply
```

---

## CLI Options

| Flag | Default | Description |
|------|---------|-------------|
| `--max-applications <n>` | `25` | Hard cap per run |
| `--keywords <list>` | from config | Comma-separated title keywords |
| `--location <string>` | from config | Override location |
| `--url <string>` | from config | Override search URL |
| `--max-steps <n>` | `3` | Skip jobs with more form steps |
| `--debug` | `false` | Verbose logging |
| `--headless` | `false` | Headless mode (not recommended for LinkedIn) |
| `--save-session` | — | Login & save session only |

### Examples

```bash
# Apply to up to 10 backend jobs, verbose
npm run apply -- --max-applications 10 --keywords "Backend,Node.js" --debug

# Use a specific pre-filtered search URL
npm run apply -- --url "https://www.linkedin.com/jobs/search/?f_AL=true&keywords=typescript&location=Remote"
```

---

## How It Works

1. **Persistent session** — Playwright's `launchPersistentContext` reuses your
   saved cookies so you stay logged in across runs.
2. **Job filtering** — Each card is checked for an Easy Apply button *and*
   keyword match before any click.
3. **Modal step walker** — Detects Next / Review / Submit buttons dynamically;
   does not rely on step counts in the URL.
4. **Smart skipping** — Immediately aborts if:
   - No Easy Apply button
   - External redirect (modal doesn't open)
   - Cover letter textarea detected
   - More than `maxSteps` form steps
   - Unrecognised required field
   - Validation errors persist
5. **Human simulation** — Character-by-character typing with jitter, randomised
   mouse offset before clicks, smooth scrolls, 2–5 s delays between jobs.
6. **Dedup** — `logs/applications.json` tracks every job ID; already-applied
   jobs are silently skipped on re-runs.
7. **Stealth** — `navigator.webdriver` patched out, realistic User-Agent,
   automation flags stripped from Chromium args.

---

## Log Format

`logs/applications.json` grows with entries like:

```json
[
  {
    "jobId": "3912345678",
    "title": "Senior Backend Engineer",
    "company": "Acme Corp",
    "url": "/jobs/view/3912345678/",
    "appliedAt": "2026-05-02T14:32:11.000Z",
    "status": "applied"
  },
  {
    "jobId": "3987654321",
    "title": "Full Stack Developer",
    "company": "Some Startup",
    "url": "/jobs/view/3987654321/",
    "appliedAt": "2026-05-02T14:33:05.000Z",
    "status": "skipped",
    "skipReason": "cover_letter_required"
  }
]
```

Possible `status` values: `applied`, `skipped`, `failed`.
Possible `skipReason` values: `no_easy_apply`, `external_redirect`,
`cover_letter_required`, `too_many_steps`, `unknown_field`, `duplicate`,
`keyword_mismatch`, `validation_error`, `apply_error`.

---

## Safety Notes

- **25 applications/day** is a conservative cap. LinkedIn's unofficial limit
  is ~100–150 Easy Applies/day before flags start appearing. Keep the default.
- Run during business hours to blend with normal traffic.
- Do not run multiple instances simultaneously — they share the same session
  directory and log file.
- If LinkedIn prompts a CAPTCHA or verification, the script will stall. Close
  it, solve the CAPTCHA manually in the open browser, then restart.
