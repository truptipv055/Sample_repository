# CAD IT Test Tracker — Client User Guide

## About this guide

This guide describes the current Test Tracker screens, permissions, and end-to-end workflows. Screen controls can vary by role, project workflow, and whether a project is archived. Use the in-app **User guide** for a quick reference; this document is the detailed reference.

Test Tracker organizes project work, requirements, test cases, execution results, UAT, reports, and administrative records. Project and result data are shared only when users connect to the same application/API and database.

## 1. Sign in, account safety, and roles

### Sign in

1. Open the Test Tracker address provided by your administrator.
2. Enter your username and password and select **Sign in**.
3. If you cannot sign in, check your credentials and ask an administrator to verify the account. A user who has forgotten their password must ask an administrator to reset it.

An authenticated session expires after 12 hours. Select **Sign out** when you finish on a shared device.

### Change your password

Use **Change password** beside your signed-in profile. Enter your current password, new password, and confirmation. Passwords must contain 8–128 characters. You cannot change your own password without the current password; ask an administrator for a reset if it is lost. An administrator can set a new password from **Admin → User Management**. Changing an account password invalidates that user's other sessions.

### Role permissions

| Capability | Admin | QA Engineer | Viewer |
|---|---:|---:|---:|
| Open the Test Board and select/view project data | Yes | Assigned boards only | All boards (read-only) |
| Open Internal Test Cases, UAT Test Cases, and Execution Report | Yes | Yes | Yes |
| Export Excel reports for project/test data | Yes | Yes | Yes |
| Export automation repository ZIPs or download/copy files | Yes | Yes | No |
| Create projects, hierarchy, or requirements | Yes | No | No |
| Create test cases, tickets, or automation files | Yes | Yes | No |
| Update ordinary test cases, tickets, and repository files | Yes | Yes | No |
| Record execution results and add execution evidence | Yes | Yes | No |
| Open a prefilled GitLab issue form for a failed execution | Yes | Yes | No |
| Delete existing business records or use bulk removal | Yes | No | No |
| Manage user accounts, roles, project archive, audit history, and backup/restore | Yes | No | No |
| Delete automation files and folders | Yes | No | No |
| Create automation folders | Yes | Yes | No |
| Rename visible automation folders and files | Yes | Yes | No |
| Edit an existing automation file or submit an update for review | Yes | Yes | No |
| Approve/request changes for automation submissions | Yes | No | No |
| Change own password, sign out, and read personal notifications | Yes | Yes | Yes |
| Mark personal notifications read or clear read notifications | Yes | Yes | Yes |
| Generate and save new AI test-case drafts | Yes | No | No |

The table describes the initial defaults. Admins can use **Admin → Access Control** to configure individual screen and action permissions for QA Engineers and Viewers, including Test Board visibility, test-case creation/editing/deletion, execution updates, regression-run management, repository actions, and exports. Test Board visibility is a global role permission; QA Engineers and Viewers must also be assigned to each project board they can access. Viewers remain read-only. Admin access is always full and cannot be changed. Changes are enforced by the API as well as reflected in application controls.

User/role administration, project administration, backup/restore, review approvals, audit history, and access-control settings remain Admin-only.

**Viewer workflow:** Admins assign Viewers to project boards. A Viewer with one assignment opens that board directly; multiple assignments show only their assigned boards. Viewers can open the User Guide, change their own password, mark their personal notifications read, and clear read notifications.

**QA Engineer workflow:** by default, review data; add and update test cases, tickets, and automation files; record execution results/evidence; submit repository changes for Admin review; and export. The Admin can change available screen actions from **Access Control**. Admin-only operations remain restricted.

**Admin workflow:** manage users and projects, establish project structure, administer test cases and execution, configure project GitLab URLs, review/approve automation-code submissions, archive/restore projects, review audit history, and back up/restore project data.

![Viewer read-only project workspace with project tabs and no mutation controls](docs/screenshots/10-viewer-read-only-workspace.png)

## 2. Navigation and common controls

- **Test Board** is the main project-progress workspace. It is the landing workspace for Viewers and is available to every role.
- **Automation Library** contains project-specific automation repositories. Viewers can browse approved files but cannot download/copy code; QA Engineers can create folders and files, rename repository entries, update Drafts, create revisions, and submit changes for Admin review. Admins can create/delete files and folders and can export approved files.
- **Access Control** is available to Admins. Select or clear individual action checkboxes for QA Engineers and Viewers under each screen, then choose **Save permissions**. Admin access is always fully enabled. Certain security-sensitive operations remain Admin-only.
- When multiple board assignments are available, use the expand/collapse button beside **Test Board** to show or hide assigned projects, then choose an assigned project and board. Users with one board assignment open it directly. There are no separate project groups, project count, search, or create controls in the sidebar. Admins create projects and manage archived projects from **Admin**; use **Admin → Create Project** to add one.
- Inside a selected project, the top workspace tabs are **Internal Test Cases**, **UAT Test Cases**, and **Execution Report**. They are available to all roles; editing controls depend on role.
- **User guide** opens the in-app workflow guide. **Notifications** opens the signed-in user's notification list. Select a notification to mark it read; choose **Clear** beside a read notification to remove it from your list.
- The signed-in profile shows the account and role. Use **Change password** or **Sign out** from the profile controls.
- Select the sidebar collapse control to make more room for project data. Tables and work areas may scroll independently from the navigation.
- Navigation is grouped into **Workspace**, **Tools**, **Administration**, and **Help & Support** sections. The selected section remains clearly highlighted, and the company logo and **Test Board** button both return to Test Board home.
- The account footer shows the signed-in name and role. **Change password** and **Sign out** appear as compact icon actions; collapsed navigation keeps them as icon-only controls.
- Confirmation, notice, and warning dialogs are centered in the application. Review the message and use its available action buttons.

### Swagger API reference

The API is intended for integrations and development; use the application UI for ordinary test-management work. Swagger UI is available at `http://localhost:5174/api/docs` or directly at `http://localhost:4000/api/docs`; the raw OpenAPI 3.0 document is at `/api/openapi.json`. For sign-in instructions, request examples, and safe-use guidance, see the separate [Swagger API Guide](./SWAGGER_API_GUIDE.md).

## 3. Test Board

1. Select **Test Board** in the sidebar.
2. Expand **Test Board** using the button beside it, then select a project to open its workspace. Use **Project test tracker** on the board to switch projects without leaving the Board.
3. Review project count and schedule categories (**Yet to Start**, **WIP**, **Delayed**). Select a schedule card to see matching projects.
4. Choose **Results phase** to view all phases or narrow counts and visualizations to Phase 1, Phase 2, or Phase 3.
5. Review the project timeline, phase completion, module/submodule/test-case counts, and result counts for Not Run, Pass, Fail, and Blocked.
6. Select a result count to drill into matching test cases. Open a case to review details. Return to the Board using the sidebar.
7. Review execution outcome mix, results by phase, results by environment, and results by module. These are summaries of the selected project data.
8. Use **Export All Phases Excel** or a phase-specific export for internal execution data. Use **Export UAT Excel** for UAT-selected cases. Downloads include the project name and the relevant export type, such as `internal_test_cases_phase_1` or `uat_test_cases`.

The standard result colors are green **Pass**, red **Fail**, amber **Blocked**, and grey **Not Run**. Positive, Negative, and Edge Case badges also use distinct colors. A missing result is treated as Not Run in summaries and exports. In the Internal Test Cases workspace, the **All phases** selector controls the phase scope of the summary and case results; choose a specific phase to focus the workspace.

![Test Board project progress, phase filter, result tiles, and charts](docs/screenshots/02-test-board.png)

## 4. Select a project and choose a workflow

### Project selection and overview

Admins choose a total of 1–50 boards during project creation and assign QA Engineers and Viewers to each board in the same form. New projects default to one board, **Team A**; additional boards are named Team B, Team C, and so on. Each board has independent modules/epics, test cases, UAT cases, regression runs, test cycles, and execution results. Admins manage the board count and assignments in **Admin → Projects → Edit project**. Reducing the total removes only empty trailing boards; a board with test structure, cases, UAT cases, regression runs, or test cycles must be cleared before it can be removed. Board assignments can only be changed through **Admin → Projects → Edit project** after creation. QA Engineers and Viewers receive only their assigned board data from the API; Viewers remain read-only, and Admins see every board. Users with one board assignment open it directly; users with multiple assignments select from only their assigned boards.

For projects created before board access was configured, QA access defaults to Team A. Existing Viewers retain their previous all-board visibility until an Admin edits that project; the edit form starts with existing effective access selected, and subsequent access is assignment-based.

The selected board name appears with the project name in the workspace summary. Use **All project boards** to switch teams. The Test Board also lets you switch projects and boards without leaving the Board. Project schedule status is based on configured dates and progress; it is an overview aid, not an execution result.

### Project workflow types

An Admin chooses the workflow when creating a project:

- **Structured:** Modules → Submodules → Functional Requirements → Test Cases. Use this when test work should be organized by module and submodule.
- **Flat:** Test Cases without visible module/submodule hierarchy. Use the case workspace, search, tags, filters, and case editor to manage the cases.
- **Agile:** Epics → Stories / Work Items → Test Cases. Use epics and stories to organize work. The optional **Test Runs** workspace supports independent cycles and iterations.

New Structured projects start without sample modules or submodules. Flat and Agile projects open their case workspace directly. Older projects retain their saved workflow structure.

### Project setup (Admin)

1. Select **Create** beside Projects or open **Admin → Create Project**.
2. Enter a project name and valid start/end dates. The end date cannot be earlier than the start date.
3. Select Structured, Flat, or Agile workflow and choose between 1 and 50 team boards. The default is one board; the total can be changed later from **Admin → Projects → Edit project**.
4. Optionally enter the GitLab project home URL, for example `https://gitlab.company.com/group/project`. This enables prefilled issue forms for failed executions. Use the project page URL, not an issue URL, a `.git` clone URL, or a URL with credentials or query parameters.
5. Save and select the new project.
6. During project creation, assign QA Engineers and Viewers to each board. Admins can later change these assignments from **Admin → Projects → Edit project**. A user with one assignment opens that board directly; multiple assignments show only their assigned boards.
7. Choose a board to start work. Each board starts with an independent workflow structure. For Structured, add a module, select it, add a submodule, and then add requirements and test cases. For Agile, add epics and stories/work items before test cases. Flat projects can add cases directly.

Project edits (name, dates, workflow/project settings as supported, and GitLab home URL) are administered from the Admin project controls. An archived project is read-only until an Admin restores it.

## 5. Internal Test Cases: structure and requirements

Open **Internal Test Cases** in a project.

### Structured projects

1. Select or add a module representing a functional area.
2. Select or add a submodule representing a feature or smaller work area.
3. Select a functional requirement to inspect its test cases.
4. Admins manage hierarchy items and functional requirements. Test-case creation, editing, and deletion follow the individual screen permissions configured by an Admin. Viewers can browse and export data by default; other actions depend on those settings.

### Agile and Flat projects

Agile projects use the available Epic → Story / Work Item organization. Flat projects do not require modules or submodules. Follow the project workspace actions and the selected workflow labels.

### Functional requirements

A requirement can include an ID, title, description, risk priority (Low, Medium, High), and availability-to-test setting. Use **Ready for Test** and other available requirement statuses to reflect requirement readiness. Similar requirement titles/descriptions may be flagged as possible duplicates; review the warning before deciding whether the records are intentionally distinct.

## 6. Create, edit, import, and review test cases

### Case fields and single-case entry

Admins and QA Engineers use **Add TC** for a new case and **Edit TC** to update existing case content. Feature, Role, and Platform default to `NA` and are required. Complete the required ID, type (Positive, Negative, Edge Case), scenario, preconditions, test steps, and expected result. Add input data, tags, priority/risk, and other metadata when useful. Keep steps actionable and expected results observable. Validation feedback appears after Save is selected.

### Bulk grid, paste, and previews

Admins and QA Engineers can use the row-based editor to add cases and edit existing cases. It supports adding rows and pasting tab-separated cells from Excel. Match the provided column headers and check the preview/validation messages before saving.

- Use the **UAT** selection in the editor to include a case in UAT.
- Review required-field errors and duplicate-scenario warnings. Duplicate warnings indicate likely matches; they do not prove that records are identical.
- Before applying a bulk edit, inspect the change preview. It lists the affected test cases and changed fields. Return to the editor if the proposed changes are not intended.
- In Edit mode, changed rows are highlighted and the footer shows the number of changed rows. Use **Undo last change** to revert the latest field edit, paste, or reorder before saving; removed rows have a separate **Undo last remove** action.
- Removed editor rows can be restored with **Undo last remove** before saving. In bulk remove or bulk result mode, **Select all filtered** applies to all matching rows, including rows on other pages. Removing selected rows requires confirmation.
- The editor shows whether changes are unsaved, saving, or saved (with a timestamp). After a successful save it stays open, and **Save Test Cases** is disabled until you make another change; close it when finished.
- Bulk result updates require a confirmation step. The editor closes after a successful update and a success notice is shown; a failed update leaves the editor available for correction.
- Test-case Create, Update, and Delete controls follow the configured role actions. Admin-only project hierarchy and project administration remain restricted.
- Avoid changing a test-case ID unless the project requires it; IDs are used to identify cases across views and exports.

### Table, Board, search, and filters

Internal and UAT Test Cases open in **Table** by default. Returning from another screen or switching between the two workspaces resets the view to **Table**. Use **Table** to search and review detailed rows. Column controls can show/hide and reorder supported columns; the **Core details** and **Execution details** presets provide quick starting points. In Internal Test Cases, **ID** and **Test Scenario** stay pinned at the left while scrolling horizontally and can be reordered within that pinned pair. Choose **Discard changes** to abandon pending column adjustments. The case table scrolls independently so its heading remains visible when there are many rows. Use search and the result filters to narrow the visible cases. Use **Board** to scan cases grouped by their status. Selecting a case ID opens the case execution/details panel.

![Internal Test Cases workspace with hierarchy, status tiles, filters, and case table](docs/screenshots/03-internal-test-cases.png)

### AI-assisted test-case drafting

Admins can choose **Generate with AI** when adding cases. Enter a functional requirement and acceptance criteria; optionally provide module/submodule context and source document location. Choose one or more test types and the number of cases per type (1–5). The configured local Ollama model returns drafts.

1. Review every generated scenario, precondition, input, step, and expected result.
2. Select **Review TC** to move acceptable drafts into the editor.
3. Resolve missing required fields, IDs, duplicates, or inaccurate assumptions.
4. Save the reviewed cases through the normal editor.

AI output is a draft, not verified evidence and not automatically saved. Do not paste confidential specifications into an unapproved model/service. Ollama must be configured and available on the API host; see the project README for setup.

## 7. Execute internal test cases

1. Open a test case from the Internal Test Cases table/board.
2. Select **Phase 1**, **Phase 2**, or **Phase 3** and select an environment (Development, QA, UAT, Production, or configured option).
3. Review the scenario, steps, and expected result before execution.
4. Set the result to **Pass**, **Fail**, **Blocked**, or **Not Run**. An unsaved draft is not a recorded execution.
5. For **Fail** or **Blocked**, enter the required remarks describing observed behavior and impact. Evidence can be attached to **Pass**, **Fail**, or **Blocked** results. Screenshots are converted to JPG and compressed to at most 1 MB; videos must be MP4, MOV, or WebM and no larger than 10 MB. You can add multiple screenshots; new screenshots are appended to existing evidence. The earlier saved attempt and its evidence remain in execution history.
6. Select an environment, then add screenshots or videos using the evidence control. Evidence uploads when you select **Update**.
7. Select **Update** and wait for the save status to confirm success. The panel shows **Unsaved changes** while edits are pending and the time of the last successful save afterward. If you close the panel with unsaved changes, choose **Stay and keep editing** or **Discard changes**; discarding removes unsaved result, remarks, and new evidence, and reopening shows the last saved state. Pending evidence stays associated with the phase/environment where it was added. You can switch selections and return to it before saving. Upload errors are shown in the execution panel; resolve them before retrying. If a save conflict appears, compare with the latest saved version before choosing how to resolve it.
8. The **Update** button stays at the bottom of the execution panel below the evidence controls. After saving, the attached files appear in the **Evidence** section with an **Open** action. Evidence is associated with that phase and environment; select the same phase/environment to view it. Repeat for other phases/environments as needed.

Use **←** and **→** to move between cases when the execution panel is open. Press **1** for Pass, **2** for Fail, **3** for Not Run, or **4** for Blocked when focus is outside a form control. These shortcuts change the draft result only; select **Update** to save. To apply one result to multiple cases, choose **Bulk Update Results**, select the cases, choose phase, environment, and result, then confirm the update.

![Test-case execution details showing phase and result controls](docs/screenshots/04-test-case-execution.png)

Do not mark Pass unless the expected behavior was verified. Use Blocked when execution could not proceed due to a dependency. Use Not Run when no execution result has been recorded or a case has not yet been run; do not use it as a substitute for documenting a failure.

### Failure and GitLab linking

Configure GitLab from the project's **GitLab Project Home URL** field in the Admin project controls. Enter the project page URL, such as `https://gitlab.company.com/group/project`—not an issue URL or a `.git` clone URL. When a test result is **Fail**, select **Create GitLab issue** to open the project's prefilled new-issue form. Test Tracker saves any pending execution changes first, and includes the project, requirement, case, phase, environment, preconditions, steps, expected result, and failure remarks. It deliberately excludes the test's raw input data. Review the content in GitLab before submitting it. After creating the issue, paste its full URL into **GitLab issue URL** and select **Save GitLab issue URL**. Only issue URLs belonging to the configured project are accepted. The browser may need company LAN/VPN access and permission to open a new tab. Test Tracker does not automatically create the issue or retrieve its URL.

GitLab linking is outbound only: changing an issue in GitLab does not update Test Tracker. No GitLab webhook setup is required. Existing retest statuses already saved in project data are retained; see [DEPLOYMENT.md](./DEPLOYMENT.md#5-gitlab-issue-linking).

### Targeted regression after a successful retest

Open **Regression Runs** from the project tabs to review saved runs, create or continue a run, and inspect its execution results. Use the **All**, **Planned**, **In progress**, **Completed**, and **Has failures** tabs to filter runs; the status tabs stay visible while scrolling. Search and sort the current results below the tabs. Select a run tile to open its details and update cases. Run creation, editing, deletion, and execution are controlled by their respective Access Control permissions.

When a previously failed case is rerun and saved as **Pass**, Test Tracker opens the **Regression Runs** project tab:

1. The picker starts with other test cases in the same FR group selected. For example, a case under `FR-TG-MK-01-E` can include cases under `FR-TG-MK-01-A` through `FR-TG-MK-01-F`. Choose **Same module** to include cases from other requirements in the source module instead. Review the available test steps and expected result before selecting cases.
2. Enter a run name and, optionally, the build/version. The default name includes the triggering case; its scenario is shown separately in the Scenario field. **Not now** saves the selected cases as a pending run so you can execute it later. **Create run** saves the selection and opens its execution details.
3. Saved runs appear as tiles (four per row on wide screens) with the run name, a compact triggering-scenario preview, creation date/creator, last-saved time, latest result-update date when available, phase/environment/build, and status. Tiles with failures are red; completed runs without failures are green. Users with Delete run permission can delete a tile after confirmation. Use **Search runs** to find a run by name, scenario, case, or build; filter by status and choose a sort order. The top row shows **Showing X of Y runs** and compact lifecycle counts for all runs. The **With failures** count is an overlapping outcome count, so those runs are also included in their lifecycle totals. Completed means every case has a result; it does not mean every case passed. Select **Show failed** for a quick failure review.
4. Select a saved run tile to open its execution details in a popup, where the full triggering scenario is shown. Clicking outside does not close it. Search by case details and filter by result or execution state. Use **Show not run** to focus on cases without a result. Update the result and mark it **Executed** as appropriate; setting a result automatically marks the case executed. The table shows who last updated each result and when. The **[R]** marker is green for Pass and red for Fail (with other outcomes shown in neutral/warning colors).
5. When a prior run exists for the same source case, the popup compares Pass/Fail count changes with the previous run and lists newly failing cases. Use **Add test cases** to add related cases to an existing run. The popup highlights the time of the last successful save; **Save** is disabled when there are no changes and keeps the popup open. Use the top-right **X** to close; if there are unsaved changes, confirm whether to discard them. A case can be removed only before it has been executed or given a result.
6. The successfully rerun original case is labeled **Rerun Pass** in the execution result and report, while its result remains Pass for existing pass counts and filtering. Regression-run results are tracked separately and do not overwrite Phase 1–3 results. The **Executed and passed in this run** list shows cases both marked executed and recorded as Pass.
7. Open **Regression Runs** in the project tabs at any time to review saved runs and continue pending execution.

Regression-run creation, editing, deletion, and result updates are controlled independently in **Access Control**. Runs can be opened read-only when the role has View access but not the relevant change permission.

### Result history and step-level details

Use phase/environment result details or history to review recorded outcomes, execution notes, who updated a result, and when. If step-level execution is available for a case/cycle, record the result and note for each step accurately. History is evidence of recorded actions, not a replacement for test evidence or defect tracking.

## 8. UAT Test Cases

Open the **UAT Test Cases** project tab. This workspace uses independent UAT copies. UAT edits, results, and removals do not change the Internal Test Cases records.

1. An Admin or QA Engineer marks eligible cases for UAT in the case editor and saves. Viewers can inspect the resulting UAT set but cannot change it.
2. Search or filter by result; use Table/Board as available to review the selected cases.
3. Open a UAT case to record the UAT result and execution details. Select **Update** to save; if you close the details panel with unsaved changes, choose whether to keep editing or discard the draft. UAT results do not overwrite internal phase results.
4. Authorized users can add or edit UAT test-case content. Cases created in UAT stay UAT-only and do not appear in Internal Test Cases. A case selected from Internal is copied into UAT; after that, edits in either workspace remain independent.
5. Admin and QA users can select **Export UAT Excel** to download the UAT cases and execution details.

If a UAT case is no longer required, an authorized editor can remove its UAT copy. The Internal Test Cases record remains unchanged.

![UAT Test Cases workspace with result filters and Excel export](docs/screenshots/05-uat-test-cases.png)

## 9. Execution Report

Open **Execution Report** from the project tabs.

1. Use the search field to find requirement or test-case records.
2. Set **Executor**, **Result**, **Phase**, and **Environment** filters. Each filter can be returned to its All option. The **Executed By** column shows users recorded on saved execution results.
3. Use **Failures first** to move cases with a failure result to the top of the table. Click a failed row’s linked test-case ID to open that case’s details.
4. Focused search and filter controls show a blue border/ring to indicate the active control. This is expected. Read the record count to understand how many rows match the active filters.
5. If no rows match, use **Reset filters** in the empty state to clear the search and all report filters at once. **Reset filters** is also available above the table.
6. Select **Export filtered Excel** to export the currently filtered report data. The downloaded filename includes the project name and `execution_report_filtered`. The exported workbook includes report information and the selected scope.

## 10. Test Board drill-downs, insights, and Excel exports

The Test Board summarizes selected project progress. Its phase selector controls the phase scope of phase-based counts/visuals and phase export. Select clickable result cards to see the cases behind a count; use the case details to investigate. **Quality insights** includes requirement coverage, aging blocked cases, and failure rates by module and environment. Select a metric or failure-rate row to review the matching requirements or cases, then open a case to inspect its steps, evidence, and execution history without leaving your current workspace. Failure rates use the latest result per phase/environment and count Fail against Pass, Fail, and Blocked results.

Excel data exports are enabled according to each screen's Export permission; an Admin can configure them in Access Control:

- **All Phases / Phase Excel** from the Test Board: internal case and selected phase-result data.
- **UAT Excel**: UAT-selected cases and UAT execution data.
- **Filtered report Excel**: only the records matching current report search and filters.

Before sharing an export, verify the project and phase/environment scope. Not Run values represent cases without a saved result in the relevant scope. Excel export is a copy of data at export time; later application updates do not change an already downloaded workbook.
Automation repository ZIP export is controlled independently by the Automation Library Export permission.

## 11. Optional Test Runs / test cycles

Agile projects can use **Test Runs** for executions independent of the usual phase/environment results. A cycle groups a selected case set for a build or environment, supports iteration/input data, execution notes, evidence/GitLab issue links, and comparison with a prior cycle.

1. Open **Test Runs** from the Agile project workspace.
2. Create a cycle with a descriptive name and select its test cases.
3. Choose the active cycle and record result, input data, notes, GitLab issue link, and step outcomes where available. Add screenshots or videos using the evidence controls; multiple screenshots can be attached to one execution.
4. Add an input iteration when a case needs another data set.
5. Compare the selected cycle with a prior cycle to review changes.

Cycle execution is distinct from Phase 1–3 and UAT results. Cycle setup and management are Admin-controlled; QA can record execution. Do not use a cycle result as a substitute for recording a required phase result.

## 12. Notifications

Open **Notifications** in the sidebar to review messages associated with the signed-in user. Notifications may be generated for case assignment or result changes, repository review requests, and other supported project events. Select an item to mark it read and open its matching project/case context. Use **Mark all read** to clear the unread state for your own notifications.

Notifications are personal to their recipient; one user cannot mark another user's notification as read. Newly assigned test cases and supported result changes generate an in-app notification. Notifications are not email and do not guarantee that every change has been reviewed. Historical notifications from the retired internal ticket feature may remain, but ticket management now takes place in GitLab.

## 13. Admin: users, roles, and passwords

Only Admin sees the **Admin** workspace.

### Create a user

1. Open **Admin → Create User**.
2. Enter display name, a unique username (3–32 letters/numbers/period/underscore/hyphen), password (8–128 characters), and role.
3. Confirm the role is least-privilege for the work required, then save.

### Edit or reset a user

Open **User Management**, search for the user, and select **Edit**. Update the display name, username, role, or enter a new password to reset it. Leave password blank to retain the current password. A reset changes the user's password and invalidates their other sessions. Avoid changing the last Admin's role; at least one Admin must remain.

Delete an account only when access should be revoked and retention requirements have been considered. Notification records for a deleted user are removed with that account.

## 14. Admin: projects and project timeline

The Admin overview has summary cards, quick actions, user/project management, project timeline, activity history, and backup/restore functions.

![Admin overview with Create User, Create Project, and History & Activity Log](docs/screenshots/09-admin-overview.png)

- Use **Project Timeline** to find projects, review dates and schedule state, and open the project on Test Board.
- Sort the project list by **None** to restore its default order, or by name, status, or end date in ascending/descending order. The default is **None**.
- When creating a project, the GitLab project home URL is optional. Canceling project creation clears the form; saving a project keeps you in the current Admin workspace.
- Edit project information from its edit action.
- Archive a completed project to remove it from active project selection while retaining data; confirm the action when prompted. Restore it from the Archived projects group when work resumes.
- Permanent deletion is only for archived projects and requires entering the exact project name. The confirmation stays open until you cancel or confirm. Deletion removes the project, cases, results, history, and associated uploaded evidence files and cannot be undone. Confirm retention/backup needs before proceeding.
- Keep project start/end dates and optional GitLab home URLs current.

Archived projects are read-only until restored. Archiving retains their uploaded evidence. Admins can restore archived projects without deleting their saved data.

## 15. Admin: audit history and backups

### History & Activity Log

Open **History & Activity Log** to search/review recorded actions. The log includes user-account changes, project/test-case actions, test-case assignments, sign-ins, and password changes; test-case updates can also record which fields changed. Use date filters to narrow the entries; timestamps use the browser’s local date format to match the date picker and include the time. Use the history to support review and audit; it is not a replacement for approval procedures.

### Project backup and restore

- **Backup** downloads project data as JSON. It does not include user accounts, passwords, or sessions.
- Store backups in the approved protected location and follow the organization's retention policy.
- To restore, select a valid backup file and review the centered confirmation. Existing projects with matching IDs are replaced; projects not in the file remain unchanged. User accounts and sessions are not restored from the project backup.
- Confirm that the backup is from the intended environment and keep a separate recovery copy before restoration. Do not treat backup/restore as a substitute for the API host's database backup plan.

### Reset application data

From the repository root, stop the API server and run `npm run reset:demo`. The command saves a verified SQLite backup and copies stored evidence/ticket attachments under the database's `backups` folder before clearing application data and uploads. Existing Admin, QA Engineer, and Viewer accounts and passwords are preserved; users with other roles are removed. If there is no Admin account, the command creates `admin` / `admin123`. This reset is destructive; keep the backups in a protected location.

## 16. Data quality, safe workflow, and troubleshooting

### Do

- Use a unique, stable project, requirement, and test-case ID.
- Keep requirements, test steps, expected results, and UAT selection current.
- Review validation messages, duplicate warnings, bulk-edit previews, and confirmation dialogs before saving.
- Add clear remarks and evidence for failed or blocked executions.
- Check phase, environment, project, and active filters before exporting.
- Ask an Admin to reset a forgotten password or grant a role change.
- Sign out from shared devices and protect downloaded reports and backup files.

### Do not

- Do not share an account or provide your password to another user.
- Do not mark an unexecuted case as Pass.
- Do not use a bulk action without checking selected cases and its preview.
- Do not assume AI-generated cases are correct or automatically saved.
- Do not clear UAT selection if the case is still required for UAT.
- Do not permanently delete an archived project before confirming retention/backup needs.
- Do not expose the development server, database, or local AI endpoint to an untrusted network.

### Common issues

| Issue | What to check |
|---|---|
| Project list or data does not load | Confirm the application/API is running and ask the administrator to check the shared host/database. |
| A role cannot see an edit/delete action | This is expected when the role does not include that permission. Ask an Admin if access should change. |
| Result appears unsaved | Check phase/environment, complete required Fail/Blocked remarks, select Update, and wait for the saved status. |
| Save conflict appears | Another user changed the case after it was opened. Review/reload the latest version before overwriting. |
| No cases appear in UAT | Confirm that cases are marked for UAT and changes were saved. |
| Export has fewer rows than expected | Check search, result, phase, environment, and project selection. Clear filters or select All as needed. |
| AI drafting is unavailable | Confirm that Ollama is installed/running on the API host and that the configured model is available. |
| Ticket creation or updates fail | Confirm the project is active, the selected workflow values are current, and your role allows the requested action. |
| Need to restore project data | Ask an Admin to validate the backup and confirm replacement behavior before restoring. |

## 17. Deployment and support notes

The application requires a running API and persistent database. A local installation has its own database; users see shared data only when they use the same hosted instance. Follow the project's [README](./README.md) for local setup and [DEPLOYMENT](./DEPLOYMENT.md) for hosting limitations and deployment guidance. The development server is intended for local/trusted demonstrations, not direct public internet exposure. Shared/production use requires an approved host, HTTPS, protected persistent storage, backups, and security/network review.

## 18. Project Automation Repository

Use **Automation Library** in the sidebar and select a project. The repository provides project-scoped folders and files in an internal editor. Keep common actions such as login, navigation, search, filters, and sorting in well-named folders and files in this same repository.

Use the rename and delete icons beside a folder or file in the left tree when those actions are permitted.

### Create, describe, and review files

1. Select the project whose automation code you want to maintain. Create, rename, delete, submit, and export actions follow their individual Automation Library permissions configured by an Admin.
2. Admins and QA Engineers can select **New folder** or **New file**. When creating a file, provide its purpose, target module/screen, prerequisites, and supported environments. Use **None** when there are no prerequisites.
3. Admins and QA Engineers can select **Edit** on a Draft to update its purpose, target module/screen, prerequisites, supported environments, and code. QA Engineers can edit any Draft; versions In Review are visible but locked until Admin review. The editor indicates unsaved changes and the time of the last successful save. Select **Save draft** when finished; it stays open and is disabled until another change is made. Submit the draft for review when complete.
4. An Admin must leave a review comment for either approval or a request for changes. Admins are notified when a submission is sent for review; the author is notified after approval or a request for changes. Admins may approve their own submissions; QA Engineers and Viewers cannot approve.
5. After changes are requested, an Admin or QA Engineer can edit and resubmit the Draft. To revise an approved file, select **Edit**; Test Tracker automatically starts a new Draft from the latest approved version. The approved version remains unchanged until the new version is approved.
6. Use **Version history → Compare with previous approved** to compare the latest version with its immediately preceding approved version during review.

Users with Delete permission can delete files or folders. File deletion removes the file and its version history. Folder deletion recursively and permanently deletes nested files, versions, and review history; the confirmation dialog describes this impact.

### Reuse approved code and run it locally

- Admins and QA Engineers can select **Use approved template** to copy an approved file or folder from another active project. Every copied file becomes a Draft in the destination project, and the source remains unchanged. Review the copied files in the destination project before use.
- Users with Automation Library Export permission can select **Export approved ZIP** to download the latest approved version of each file. Draft, In Review, and Deprecated versions are excluded. The archive is a source-code export; it is not run by Test Tracker.
- To run exported code, inspect it and open the extracted project in VS Code. Configure dependencies and environment-specific settings according to your team's approved workflow. Never execute untrusted or unreviewed code.
- Never store passwords, access tokens, or real client data in repository files. Use environment variables or an approved secret store when configuring local runs.

Repository files and review history are stored in the application's SQLite database. The Admin project JSON export does **not** include repository files; include the configured database in the host's normal backup and recovery plan. See [Deployment](./DEPLOYMENT.md) for database storage and backup guidance. Test Tracker does not execute submitted scripts.

---

**Document owner:** CAD IT Test Tracker project team  
**Audience:** Administrators, QA Engineers, and Viewers  
**Use:** Client and end-user workflow reference
