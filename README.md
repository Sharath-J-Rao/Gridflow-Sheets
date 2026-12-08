<p align="center">
  <img src="assets/gridflow-logo.jpg" alt="GridFlow Logo" width="140" />
</p>

<h1 align="center">GridFlow</h1>

<p align="center">
  <strong>A Lists &amp; Boards Project Workspace powered 100% by Google Sheets &amp; Google Apps Script.</strong>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Backend-Google%20Sheets%20%2B%20Apps%20Script-34A853?style=flat-square&logo=googlesheets&logoColor=white" alt="Google Sheets" />
  <img src="https://img.shields.io/badge/Frontend-React%20%2B%20TypeScript%20%2B%20Vite-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React TypeScript" />
  <img src="https://img.shields.io/badge/Views-List%20%26%20Board-7B68EE?style=flat-square" alt="List and Board Views" />
  <img src="https://img.shields.io/badge/License-MIT-blue?style=flat-square" alt="MIT License" />
</p>

---

## Why GridFlow?

Most project trackers require a dedicated database, auth server, and monthly SaaS seats. **GridFlow** runs directly inside **Google Apps Script (`HtmlService`)** using a **Google Sheet** as its live, relational database—complete with **List & Board views**, **Dark Mode**, and **role-based access control**.

- **Zero external servers** — no Node.js backend, no Postgres/Firebase, no hosting bills.
- **Own your data** — every Workspace, Space, Folder, List, Task, Subtask, Checklist, Comment, and Permission lives in your Google Sheet.
- **2 focused views only** — **List View** for structured triage and **Board View** for drag-and-drop Kanban execution.

---

## Key Features

- **Workspace Hierarchy:** `Workspace → Spaces → Folders → Lists → Tasks & Subtasks` with full Create, Share, and Delete support.
- **Sidebar Smart Views & Quick Filters:** Live Date & Clock card, **Smart Views** (`All Tasks`, `Assigned to Me`, `Due Today`, `Overdue`, `Urgent & High`) with live counts, **Statuses** filter list, and **Team** quick filters.
- **List View:** Collapsible status/priority/assignee groups (`COMPLETE` collapsed by default), drag-to-reorder tasks, inline title rename (double-click), inline status/priority/due date/assignee popover, expandable subtasks, dynamic & custom columns, bulk actions (`Status`, `Priority`, `Assignee`, `Move to list`, `Delete`), and 1-click **CSV Export**.
- **Board View:** Cross-column and same-column drag-and-drop Kanban cards with customizable **Card Fields** toggles (`List Name`, `Tags`, `Priority`, `Due Date`, `Subtasks`, `Comments`, `Time Tracked`, `Assignees`).
- **Task Detail Modal:** Markdown description (Edit/Preview toggle) with debounced auto-save, Move to List, Time Estimate & per-user Time Tracker, Timesheet & Workload Report modal, Google Drive File Attachments, Task Dependencies (`Blocked` badges), `@Mentions` autocomplete + Notification Bell, and **Command Palette (`Ctrl+K` / `Cmd+K`)**.
- **Speed & Reliability:** Stale-While-Revalidate `localStorage` cache with automatic old-cache cleanup, per-tab `CacheService` read caching in Apps Script, `Saving... → Saved` header indicator, and 5-second **Undo** on task deletion.
- **Dark & Light Mode:** Persistent theme toggle in the header.
- **Role-Based Permissions & Domain SSO:**
  - **Workspace Roles:** `Owner`, `Admin`, `Member`, `Guest`
  - **Item Access Levels:** `Full Edit`, `Edit`, `Comment`, `View Only`
  - Private Spaces/Folders/Lists, Guest isolation, `Task → List → Folder → Space` inheritance, and **Domain View-Only** fallback for uninvited SSO users enforced server-side.

---

## Google Sheets Schema (Auto-Provisioned)

On first run, [`apps-script/01_Config.gs`](apps-script/01_Config.gs) automatically creates and seeds **14 tabs** with `LockService` concurrency protection and per-tab `CacheService` caching:

| Tab | Purpose |
| :--- | :--- |
| `Users` | Workspace members and roles (`owner`, `admin`, `member`, `guest`) |
| `Workspaces` | Top-level workspace metadata and custom column definitions |
| `Spaces` | Spaces, custom statuses, and privacy flags |
| `Folders` | Optional folder grouping inside spaces |
| `Lists` | Task lists (inside folders or directly under spaces) |
| `Tasks` | Tasks, status, priority, assignees, dates, tags, estimates, and custom fields |
| `Subtasks` | Subtasks linked to parent tasks |
| `Checklists` | Checklist items per task |
| `Comments` | Discussion comments per task (supports `@Mentions`) |
| `Permissions` | Explicit per-user access overrides (`full_edit`, `edit`, `comment`, `view_only`) |
| `ActivityLog` | Audit trail of task updates |
| `TimeLogs` | Per-user timer sessions and manual time entries |
| `Attachments` | File links and Google Drive uploads per task |
| `Dependencies` | `waiting_on` / `blocking` task relationships |

---

## Project Structure

```text
├── apps-script/          # Modular Google Apps Script backend (01_Config.gs .. 05_EntryPoints.gs, appsscript.json)
├── assets/               # GridFlow branding & logo
├── client/               # React + TypeScript + Vite frontend (single-file HtmlService build + Vitest tests)
└── shared/               # Shared TypeScript domain types
```

---

## Deploy to Your Google Sheet (`clasp`)

1. **Install dependencies:**
   ```bash
   npm --prefix client install
   npm --prefix apps-script install --no-save @google/clasp
   ```
2. **Build the single-file frontend bundle for Apps Script:**
   ```bash
   npm run build:gas
   cp client/dist/index.html apps-script/index.html
   ```
3. **Bind & deploy to your Google Sheet:**
   ```bash
   cd apps-script
   npx clasp login
   npx clasp create --title "GridFlow Backend" --parentId "<YOUR_SPREADSHEET_ID>" --rootDir .
   npx clasp push --force
   npx clasp deploy --description "GridFlow v1"
   ```
4. **Open the deployed Web App URL** in your browser and authorize Google Sheets access on first visit.

For manual setup without `clasp`, see [`apps-script/README.md`](apps-script/README.md).

---

## License

Released under the [MIT License](LICENSE).
