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

- **Workspace Hierarchy:** `Workspace → Spaces → Folders → Lists → Tasks & Subtasks`
- **List View:** Collapsible status/priority/assignee groups, inline status & priority updates, expandable subtasks, and quick task creation.
- **Board View:** Drag-and-drop Kanban columns with priority flags, due dates, subtask progress, comment counts, and assignee avatars.
- **Task Detail Drawer:** Editable metadata, subtasks, checklists with progress bar, comments, activity log, and per-item sharing.
- **Dark & Light Mode:** Persistent theme toggle in the header.
- **Role-Based Permissions:**
  - **Workspace Roles:** `Owner`, `Admin`, `Member`, `Guest`
  - **Item Access Levels:** `Full Edit`, `Edit`, `Comment`, `View Only`
  - Private Spaces/Folders/Lists, Guest isolation, and `Task → List → Folder → Space` inheritance enforced server-side in `Code.gs`.

---

## Google Sheets Schema (Auto-Provisioned)

On first run, [`apps-script/Code.gs`](apps-script/Code.gs) automatically creates and seeds **11 tabs** with `LockService` concurrency protection:

| Tab | Purpose |
| :--- | :--- |
| `Users` | Workspace members and roles (`owner`, `admin`, `member`, `guest`) |
| `Workspaces` | Top-level workspace metadata |
| `Spaces` | Spaces, custom statuses, and privacy flags |
| `Folders` | Optional folder grouping inside spaces |
| `Lists` | Task lists (inside folders or directly under spaces) |
| `Tasks` | Tasks, status, priority, assignees, dates, and tags |
| `Subtasks` | Subtasks linked to parent tasks |
| `Checklists` | Checklist items per task |
| `Comments` | Discussion comments per task |
| `Permissions` | Explicit per-user access overrides (`full_edit`, `edit`, `comment`, `view_only`) |
| `ActivityLog` | Audit trail of task updates |

---

## Project Structure

```text
├── apps-script/          # Google Apps Script backend (Code.gs, appsscript.json, setup guide)
├── assets/               # GridFlow branding & logo
├── client/               # React + TypeScript + Vite frontend (single-file HtmlService build)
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
