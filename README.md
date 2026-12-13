# CampusPulse

**Turn messy campus announcements into a clear list of what to do next.**

Students get deadlines from everywhere — WhatsApp groups, department emails, notice boards photographed into chats. CampusPulse is a single page that takes that pasted text and gives you back the deadlines, the sentences that actually matter, the opportunities worth applying to, and a task list you can tick off.

Built for the **Student Life & Learning** track. No account, no server, no API key — everything happens in your browser.

---

## Table of contents

- [What it does](#what-it-does)
- [Screens](#screens)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [How the analysis works](#how-the-analysis-works)
- [Project structure](#project-structure)
- [Data and privacy](#data-and-privacy)
- [Testing](#testing)
- [Deploying](#deploying)
- [Limitations](#limitations)
- [Roadmap](#roadmap)

---

## What it does

### 1. Dashboard
Total, pending and completed tasks, deadlines inside the next seven days, an upcoming-deadline timeline, your most recent announcements, and a completion ring broken down by category. All of it is live from your own data.

### 2. Notice Analyzer
Paste a notice, press **Analyze notice**, and get:

- a plain-English summary of what the notice is about,
- the sentences that matter, ranked and keyword-highlighted,
- every deadline it could read, with its type and the exact sentence it came from,
- action items ready to become tasks in one click.

`Ctrl`/`Cmd` + `Enter` analyzes without touching the mouse.

### 3. Deadline Extractor
Understands the formats students actually receive:

| Format | Example |
| --- | --- |
| Day Month Year | `15 December 2026`, `21st March 2027`, `15 Dec 2026` |
| Month Day, Year | `December 15, 2026` |
| Numeric | `15/12/2026`, `15-12-2026`, `15.12.2026`, `12/15/2026` |
| ISO | `2026-12-15` |
| Short numeric | `20/12` (only next to a deadline word) |
| Relative | `today`, `tomorrow`, `in 3 days`, `next week`, `this Friday` |
| Time | `10:00 AM`, `11:59 PM`, `17:30` |

Each date is labelled **Exam**, **Assignment**, **Registration**, **Application**, **Event** or **Deadline** using the words around it.

Two rules matter here:

1. **It never invents a date.** If there is no date in the text, the deadline list says so.
2. **It rejects impossible dates.** `31/02/2026` is reported as unreadable rather than quietly turned into 2 or 3 March.

### 4. Opportunity Tracker
Finds internships, placements, scholarships and events, and pulls out whatever the notice actually states:

- organisation,
- role or position,
- eligibility criteria,
- application link,
- deadline,
- stipend / package,
- remote, hybrid, on-site or online.

Anything the notice does not mention is shown as **“Not specified in the notice”** — never filled in with a plausible guess.

### 5. Task Manager
Add tasks with a due date, category and priority. Generate them from a notice's action items, or from any single deadline row. Complete, un-complete, delete, filter, and clear completed work. Overdue tasks are marked, and categories are colour-coded across the app.

### 6. Local persistence
Tasks, saved notices and tracked opportunities are written to `localStorage` and reloaded on every visit. Nothing is uploaded anywhere.

### Also included
- Four realistic sample notices and a **Try Demo** button that analyzes one, saves it, and generates the matching tasks and opportunity in a single click.
- Empty states on every screen that tell you what to do next.
- Toasts for every action, including the ones that are refused.
- A responsive layout: a fixed sidebar on desktop, an off-canvas drawer on mobile.

---

## Screens

| View | What's on it |
| --- | --- |
| **Dashboard** | Stat cards, deadline timeline, recent announcements, progress ring, a short explainer of the engine |
| **Notice Analyzer** | Composer on the left, results on the right: summary → key sentences → deadlines → action items → opportunities |
| **Tasks** | Inline task composer, filters, sorted task list |
| **Opportunities** | Filterable cards, one per organisation and type |
| **Saved Notices** | Your archive with re-analyze and delete |

---

## Tech stack

- **HTML5** — one page, semantic sections, inline SVG icon sprite.
- **CSS3** — custom properties, grid, flexbox, `conic-gradient`, no framework and no external fonts.
- **Vanilla JavaScript (ES5-compatible syntax)** — no build step, no bundler, no runtime dependencies.
- **`localStorage`** — the only persistence layer.
- **Node.js (optional, tests only)** — the test suite uses nothing but `assert` and `fs`.

There are no paid APIs, no API keys, no backend and no tracking.

---
# CampusPulse – Student Life & Learning

**Live Demo:** https://campuspulse-itmz.netlify.app/

A smart, browser-based campus notice analyzer that converts college announcements into actionable tasks, deadlines, and opportunities.

**GitHub Repository:** https://github.com/aswathi-code138/CampusPulse

## Getting started

### Option A — just open it

Open `index.html` in any modern browser. That's it.

### Option B — serve it locally (recommended)

Some browsers restrict `localStorage` on `file://` URLs. Serving the folder avoids that entirely:

```bash
# Python 3 (already installed on most machines)
python -m http.server 5173

# or with Node
npx serve .
```

Then visit <http://localhost:5173>.

### First run

1. Click **Try Demo** in the top bar.
2. The sample exam + internship notice is analyzed, saved, and its tasks and opportunity are added.
3. Open **Dashboard** to see the deadlines appear, then **Tasks** to tick something off.
4. Refresh the page — everything is still there.

---

## How the analysis works

This version is **rule-based**. There is no language model, no API call and no training data. It is a deterministic pipeline you can read end to end in `js/extract.js`:

1. **Sentence splitting** — a hand-written scanner (no regex lookbehind) that keeps abbreviations like `B.Tech`, `Rs. 2,500` and `Dept.` intact.
2. **Date scanning** — eight patterns run over the text, matches are de-duplicated by position, and each one is validated against the real calendar.
3. **Context** — the sentence containing the date decides whether it is an exam, a submission, a registration step, an application or an event.
4. **Sentence scoring** — sentences are scored on deadline, obligation, money, eligibility, venue and link keywords, plus a bonus for containing a date.
5. **Action extraction** — imperative openings (`Submit…`, `Register…`) and obligation phrases (`must`, `should`, `required to`, `have to`) become tasks. A due date is attached **only** when it appears in the same sentence.
6. **Opportunity detection** — each sentence is typed, then organisation, role, eligibility, link, amount and mode are pulled with targeted patterns. Follow-on sentences ("Applications close on…", "Eligible branches are…") attach to the opportunity described above them.

Being deterministic is a feature for a hackathon demo: the same notice always produces the same result, and you can point at the exact line that produced any card.

---

## Project structure

```
CampusPulse/
├── index.html              # App shell: sidebar, five views, inline icon sprite
├── css/
│   └── styles.css          # Design tokens, layout, components, responsive rules
├── js/
│   ├── utils.js            # Escaping, safe date maths, formatting helpers
│   ├── extract.js          # The rule-based engine (dates, sentences, actions, opportunities)
│   ├── data.js             # Four sample notices, dates generated relative to today
│   ├── storage.js          # Defensive localStorage wrapper with validation
│   └── app.js              # State, rendering, routing and all event handling
├── assets/
│   └── favicon.svg
├── tests/
│   ├── run.js              # Test runner: node tests/run.js
│   ├── extract.test.js     # Engine unit tests
│   ├── app.test.js         # Integration tests against the real markup
│   ├── static.test.js      # Wiring checks (ids, icons, handlers, assets)
│   └── harness.js          # Minimal DOM + localStorage shim
└── README.md
```

---

## Data and privacy

- All analysis runs locally in the browser tab.
- Saved notices, tasks and opportunities live in `localStorage` under `campuspulse.*` keys.
- No analytics, no cookies, no third-party requests, no fonts fetched from a CDN.
- Clearing site data, using private browsing, or switching browsers means starting fresh. There is no sync and no export yet.
- Any user text is HTML-escaped before it is rendered, so a notice containing markup cannot inject into the page.

---

## Testing

The suite has no dependencies. Node 18 or newer:

```bash
node tests/run.js
```

It covers three layers:

- **Extraction engine** — every supported date format, impossible dates, missing-year inference, relative dates, times, classification, action extraction, opportunity fields, and malformed input.
- **App integration** — boots the real `app.js` against the real `index.html` ids with a DOM shim, then drives the UI: demo flow, add/complete/delete a task, empty input, invalid due date, analyze, add-all, track opportunity, persistence across a reload, corrupted storage, HTML escaping.
- **Project wiring** — every `id` the app looks up exists, every icon is defined, every `data-action` has a handler, every referenced file is present, no external scripts or fonts, and CSS braces balance.

Expected output ends with `PASSED all N tests`.

---

## Deploying

### Live Application

CampusPulse is deployed on Netlify and connected to GitHub.

**Live Demo:** https://campuspulse-itmz.netlify.app/

Every new push to the `main` branch automatically triggers a new deployment.

### Deploy your own copy using Netlify

1. Fork or clone this repository.
2. Log in to [Netlify](https://app.netlify.com/).
3. Select **Add new project → Import an existing project**.
4. Connect your GitHub account and select the repository.
5. Leave the build command empty.
6. Set the publish directory to `.`.
7. Click **Deploy**.

### GitHub Pages (Alternative)

**Settings → Pages → Source: Deploy from a branch → `main` / root.**

The site will be available at `https://<user>.github.io/<repo>/`.

> The app uses relative paths only, so it works from a subdirectory as well as a domain root.

## Limitations

Written down honestly, because a demo that overclaims is worse than one that is clear about its edges.

**The engine**
- **It is rule-based, not AI.** It does not understand meaning. Unusual phrasing, sarcasm, implied deadlines ("before the holidays") and non-English notices will be missed or misread.
- **Dates are matched by pattern.** If a notice writes a date in a format not listed above, it will not be found.
- **Ambiguous numeric dates default to day-first.** `05/06/2026` is read as 5 June, not 6 May. When the first number is greater than 12 the order is inferred correctly, but genuinely ambiguous dates follow the day-first default used by campus notices in this context.
- **A missing year is inferred** from today's date (and rolled forward if the date has already passed). Those rows are labelled **“year assumed”** in the UI.
- **Relative dates are resolved against the day you analyze**, not the day the notice was written. Re-analyzing an old notice later shifts "tomorrow" accordingly.
- **Classification is keyword-based.** A date near both "exam" and "registration" wording picks whichever keyword scores higher.
- **One task per instruction sentence.** A single sentence asking for three separate actions produces one task.
- **A task's due date is only taken from its own sentence.** If the deadline is written in a following sentence, the task is created without a date rather than borrowing a date that might belong to something else.
- **Opportunity follow-on sentences attach to the most recent opportunity.** In a notice that describes several opportunities at once, a sentence like "Applications close on…" can only be attached to one of them.
- **Links are only recognised as `http(s)` URLs or `www.` addresses.** Other schemes are never rendered as links.

**The product**
- **Single-user, single-browser.** There is no account, no sync and no sharing. Data lives in one browser profile on one device.
- **No import.** You paste text; there is no WhatsApp, Gmail or PDF/OCR integration, and no file upload.
- **No export or backup.** Clearing site data deletes everything permanently.
- **No reminders or notifications.** Deadlines are visible in the app only — no email, push or calendar sync.
- **No recurring deadlines**, no sub-tasks, no task editing (delete and re-add instead).
- **Dates are local, timezone-naive.** Times are displayed as written in the notice and are not converted between zones.
- **Storage limits.** A very large number of long notices can hit the browser's `localStorage` quota; the app then keeps working in memory for that session and tells you it could not save.

---

## Roadmap

- Editable tasks and a proper edit sheet for every extracted field.
- ICS calendar export, so deadlines can reach a real calendar.
- Notice import from a pasted email thread or a photographed notice (OCR).
- Optional on-device model pass to catch phrasing the rules miss — with the rule-based result kept as the explainable baseline.
- Per-semester workspaces and sharing a list with a study group.

---

Built for the **Student Life & Learning** track. Rule-based extraction, no data leaves the device.
