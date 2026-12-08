# TaskFlow HQ — ClickUp Clone on Google Sheets & Apps Script

A ClickUp-inspired task management app built with **React + TypeScript + Vite** and powered **100% by Google Sheets + Google Apps Script** (`HtmlService` & `google.script.run`).

## Key Features
- **2 Focused Views Only:** **List View** (collapsible grouped sections, inline status/priority edits, expandable subtasks) and **Board View** (drag-and-drop Kanban columns).
- **Full ClickUp Hierarchy:** `Workspace → Spaces → Folders → Lists → Tasks & Subtasks`.
- **ClickUp-Style Permissions:**
  - Workspace Roles: `Owner`, `Admin`, `Member`, `Guest`
  - Item Access Levels: `Full Edit`, `Edit`, `Comment`, `View Only`
  - Private Spaces/Folders/Lists, Guest isolation, and per-item Share/Permissions management
- **Task Detail Drawer:** Subtasks, Checklists with progress bar, Comments, Activity Log, and Permissions.
- **Dark & Light Mode:** Persistent theme toggle in the header.
- **Google Sheets Backend ([apps-script/Code.gs](apps-script/Code.gs)):** Auto-provisions and seeds 11 Google Sheet tabs (`Users`, `Workspaces`, `Spaces`, `Folders`, `Lists`, `Tasks`, `Subtasks`, `Checklists`, `Comments`, `Permissions`, `ActivityLog`) with `LockService` concurrency protection.

## Project Structure
```text
├── apps-script/          # Google Apps Script backend (Code.gs, appsscript.json)
├── client/               # React + TypeScript + Vite frontend
└── shared/               # Shared TypeScript domain types
```

## Deploy to Your Google Sheet with `clasp`
1. Install dependencies:
   ```bash
   npm --prefix client install
   npm --prefix apps-script install --no-save @google/clasp
   ```
2. Build the single-file frontend bundle for Apps Script:
   ```bash
   npm run build:gas
   cp client/dist/index.html apps-script/index.html
   ```
3. Authenticate and bind to your Google Sheet:
   ```bash
   cd apps-script
   npx clasp login
   npx clasp create --title "TaskFlow ClickUp Backend" --parentId "<YOUR_SPREADSHEET_ID>" --rootDir .
   npx clasp push --force
   npx clasp deploy --description "TaskFlow ClickUp v1"
   ```
4. Open the deployed Web App URL in your browser and authorize Sheets access on first visit.
