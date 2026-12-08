# GridFlow — Google Apps Script Backend Setup

Turn any Google Sheet into the live database & permission-enforced backend for **GridFlow** in under 3 minutes.

---

## Step 1: Create a Google Sheet
1. Go to [sheets.new](https://sheets.new) (or create a new Spreadsheet in Google Drive).
2. Name it **`GridFlow Database`**.

---

## Step 2: Open Apps Script & Add the Files
1. In your Google Sheet, click **Extensions → Apps Script**.
2. In the Apps Script editor, replace the contents of `Code.gs` with the full contents of [`apps-script/Code.gs`](./Code.gs).
3. Enable the manifest file so you can paste `appsscript.json`:
   - Click the **Project Settings** (gear icon) on the left sidebar.
   - Check **"Show 'appsscript.json' manifest file in editor"**.
   - Return to the **Editor** (`</>` icon), open `appsscript.json`, and replace its contents with [`apps-script/appsscript.json`](./appsscript.json).
4. Click **Save** (`Ctrl+S` / `Cmd+S`).

---

## Step 3: Initialize & Seed the Sheet (Optional — Auto-runs on first request)
The backend automatically creates and seeds all 11 tabs (`Users`, `Workspaces`, `Spaces`, `Folders`, `Lists`, `Tasks`, `Subtasks`, `Checklists`, `Comments`, `Permissions`, `ActivityLog`) on the first API call.

To preview the seeded data immediately inside Google Sheets:
1. In the Apps Script editor toolbar, select **`initSheet`** from the function dropdown.
2. Click **Run**.
3. Grant permissions when prompted (*Review Permissions → Choose your Google account → Advanced → Go to ... (unsafe) → Allow*).

---

## Step 4: Deploy as a Web App
1. Click **Deploy → New deployment** (top-right).
2. Click the gear icon next to **Select type** and choose **Web app**.
3. Configure the deployment:
   - **Description**: `GridFlow Backend v1`
   - **Execute as**: **Me** (`your-email@gmail.com`)
   - **Who has access**: **Anyone**
4. Click **Deploy**.
5. Copy the **Web app URL** (it looks like `https://script.google.com/macros/s/AKfycb.../exec`).

> **Security & Domain SSO Note**:
> - Because the Web App runs with **Execute as: Me (`USER_DEPLOYING`)**, keep the underlying Google Sheet **private** to Owners/Admins only. Do **not** grant regular Members or Guests direct Editor access to the Sheet, or they can bypass app-level `Private`, `View Only`, and `Guest` permissions.
> - `Session.getActiveUser().getEmail()` automatically maps signed-in users on internal Google Workspace **`DOMAIN`** deployments; external `ANYONE_ANONYMOUS` deployments return an empty email.

> **Note on re-deploying**: Whenever you edit `Code.gs`, click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** so your live URL serves the latest code.

---

## Step 5: Connect GridFlow
1. Open the **GridFlow** web app.
2. Click the **Settings / Google Sheets** pill in the top header.
3. Switch mode to **Google Apps Script**, paste your **Web app URL**, and click **Test Connection**.
4. Save to start reading and writing directly to your Google Sheet!

---

## API Reference (for testing or custom integrations)

### `GET` Endpoints
- `?action=health` — Returns `{ ok: true, mode: "apps_script", spreadsheetName, spreadsheetId, timestamp }`.
- `?action=bootstrap&userId=user-owner` — Returns `BootstrapPayload` filtered by the user's workspace role & item permissions, plus `effectivePermissions`.

### `POST` Endpoints
Send `Content-Type: text/plain` (recommended to avoid CORS preflight) or `application/json` with body:
```json
{
  "action": "createTask",
  "userId": "user-owner",
  "payload": {
    "listId": "list-api",
    "title": "New Task",
    "priority": "high"
  }
}
```
Supported actions:
`initSheet`, `createUser`, `updateUserRole`, `createSpace`, `updateSpace`, `deleteSpace`, `createFolder`, `updateFolder`, `deleteFolder`, `createList`, `updateList`, `deleteList`, `createTask`, `updateTask`, `deleteTask`, `createSubtask`, `updateSubtask`, `deleteSubtask`, `createChecklist`, `updateChecklist`, `deleteChecklist`, `createComment`, `deleteComment`, `upsertPermission`, `deletePermission`.
