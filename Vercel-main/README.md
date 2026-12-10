# CAD IT Test Tracker

CAD IT Test Tracker is an internal test-management application for organizing projects, modules, submodules, requirements, reusable test workflows, test cases, phase executions, and UAT execution.

## Management demo

The current demo database is reset to a single account:

- Username: `admin`
- Password: `admin123`

The default credentials are intentionally simple for a local management demo. Do not expose this setup to an untrusted network. Change the password before any shared or real-data use. A fresh database creates this bootstrap account automatically; starting the app does not clear an existing database.

## Start the application

Requirements: Node.js `22.12+` or `24.x` LTS and npm. Vite's minimum is Node.js `20.19+` or `22.12+`; use an IT-supported LTS release for shared or production hosting.

```cmd
npm ci
npm run dev:all
```

Open `http://localhost:5174`. The command starts the Vite frontend and Express API; Vite proxies `/api` requests to the API on port `4000`. Keep the terminal open while using the app and press `Ctrl+C` to stop it.

## Swagger API reference

With the application running, open `http://localhost:5174/api/docs` (or `http://localhost:4000/api/docs`) for the interactive Swagger UI. The OpenAPI JSON is available at `/api/openapi.json`. For step-by-step instructions and PowerShell/request examples, see the separate [Swagger API Guide](./SWAGGER_API_GUIDE.md).

## Performance testing with JMeter

Open [performance-test.jmx](./performance-test.jmx) in Apache JMeter. The plan checks the web app and exercises sign-in, project/test-board data, legacy ticket APIs, notifications, and admin read-only views. It requires an administrator test account for the user list, activity log, and backup requests. The plan does not create, edit, or delete application data.

Start the app with `npm run dev:all`, then run a small baseline from PowerShell or Command Prompt:

```cmd
jmeter -n -t performance-test.jmx -l reports\jmeter-results.jtl -Jusername=YOUR_ADMIN_USERNAME -Jpassword=YOUR_TEST_PASSWORD -Jthreads=5 -Jrampup=5 -Jloops=5
```

The defaults target the local UI at `127.0.0.1:5174` and API at `127.0.0.1:4000`, with 5 threads, a 5-second ramp-up, and 5 loops. Override `ui_host`, `ui_port`, `api_host`, `api_port`, or `api_protocol` for another approved test environment. Use a non-production environment with a test account. Do not save real credentials in the JMX file or commit result files. This is an HTTP/API load plan, not a real-browser rendering test; browser-side charts, Excel generation, AI drafting, and write workflows need separate targeted tests.

## Quality insights, accessibility, and end-to-end tests

The Test Board includes requirement coverage, aging blocked cases, and failure rates by module/environment. Select an insight to drill into the matching requirements or cases. Execution Report filters can be saved as named views in the current browser, scoped to the signed-in user and project. The test-case detail drawer supports keyboard focus management and Escape-to-close; the layouts adapt for narrow screens.

Run the end-to-end workflows from the repository root:

```cmd
npm ci
npx playwright install chromium
npm run test:e2e
```

The first command restores locked dependencies; install Chromium once per machine. The Playwright suite starts its own API and Vite servers, creates a temporary database and upload directories, and removes that data when it exits. It does not use or modify the normal demo database. It covers Admin sign-in, quality insight calculations/drill-downs and responsive layout, execution report filtering, QA permissions, saving an execution and creating a regression run, and QA automation submission followed by Admin approval. If the default E2E ports (`4417` for the API and `5175` for Vite) are already in use, set `TESTMGMT_E2E_API_PORT` and/or `TESTMGMT_E2E_APP_PORT` to unused ports before running.

Other useful commands:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend only |
| `npm run dev:server` | Start the API with Node watch mode |
| `npm run build` | Create the production frontend bundle in `dist` |
| `npm run test:e2e` | Run isolated Playwright browser workflows |
| `npm run preview` | Preview the built frontend |
| `npm run lint` | Run Oxlint |

To make a timestamped backup and reset the database to the default clean demo, run:

```cmd
npm run reset:demo
```

The command saves a verified SQLite snapshot and backs up uploaded evidence/ticket attachments under `server/backups/`. It clears projects, test cases, tickets, automation scripts, notifications, activity history, saved views, sessions, uploaded files, and ticket settings. Existing `admin`, `qa_engineer`, and `viewer` accounts (including their passwords) are preserved; other roles are removed. If no Admin remains, it creates `admin` / `admin123`. Do not run this command unless you intend to reset application data. Restarting the app alone never resets data.

## Main workflows

1. Sign in, then create and configure a project.
2. Organize work into modules and optional submodules; add requirements and test cases.
3. Execute cases against project phases and record results, notes, GitLab issue links, and history.
4. Select UAT cases and manage UAT results independently from internal execution results.
5. Review project progress and activity, open prefilled GitLab issues for failed tests, and export reports from the application.
6. Archive completed projects from **Admin → Project Timeline**. They leave the active project list but remain in the **Archived projects** sidebar group, where an administrator can restore them. Archived projects are read-only until restored.
7. Admins can add and manage user accounts through **Admin → User Management** and configure per-screen actions for QA Engineers and Viewers through **Access Control**. Admin access stays full and immutable; sensitive administration and review actions remain Admin-only. The built-in roles are `admin`, `qa_engineer`, and `viewer`; the API enforces the same permissions as the UI.

See [USER_GUIDE.md](./USER_GUIDE.md) for the complete user workflows and role permissions, [TestTracker_User_Guide.docx](./TestTracker_User_Guide.docx) or [TestTracker_User_Guide.pdf](./TestTracker_User_Guide.pdf) for client-ready copies, and [TestTracker_Client_Presentation.pptx](./TestTracker_Client_Presentation.pptx) for the screenshot-based overview. Screen captures used in the presentation are in [docs/screenshots](./docs/screenshots). See [DEPLOYMENT.md](./DEPLOYMENT.md) for shared-host guidance and limitations.

## Code map

| Path | Responsibility |
| --- | --- |
| `src/App.jsx` | Main React application, navigation, workflows, and API integration |
| `src/App.css`, `src/index.css` | Application and global styles |
| `src/*.js` | Small shared helpers and supporting logic |
| `src/assets/`, `public/` | Images, icons, and static web-app assets |
| `server.js` | Express server startup |
| `server/app.js` | API routes, authentication, authorization, and validation |
| `server/openapi.js` | OpenAPI 3 specification rendered by Swagger UI |
| `server/db.js` | SQLite schema/migrations, persistence, password hashing, and sessions |
| `vite.config.js` | Frontend development/build configuration and API proxy |
| `package.json`, `package-lock.json` | Scripts and locked dependencies |
| `USER_GUIDE.md`, `SWAGGER_API_GUIDE.md`, `DEPLOYMENT.md` | User, API, and deployment documentation |

The API persists project JSON, users, sessions, legacy ticket records/comments/workflow settings, automation repository files and approval history, activity history, and evidence references in `server/testmgmt.db`. The Test Tracker UI no longer includes internal ticket workflows; legacy ticket API routes and stored data remain for compatibility. Uploaded execution evidence is stored separately in `server/uploads` by default; legacy ticket attachments are stored in `server/ticket-uploads` by default. Set `TESTMGMT_EVIDENCE_DIR` and `TESTMGMT_TICKET_ATTACHMENT_DIR` to use persistent storage outside the checkout. Ticket attachments are limited to 10 MB each. Back up the database, evidence directory, and ticket-attachment directory together. SQLite database files, uploaded files, and backups are runtime data, not source files; `.gitignore` excludes them.

## Optional AI test-case drafting

The **Generate with AI** action uses a local Ollama service. Install Ollama, download a model, and start the app with:

```powershell
ollama pull llama3.1:8b
$env:OLLAMA_MODEL = 'llama3.1:8b'
$env:OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
npm run dev:all
```

The model and URL default to `llama3.1:8b` and `http://127.0.0.1:11434`. Generated cases are drafts and must be reviewed and saved in the app. Do not expose Ollama to untrusted networks.

## Sharing and deployment

For a source ZIP or repository, include application source, documentation, and `package-lock.json`. Do not include `node_modules`, `dist`, local environment files, or SQLite database files. `npm ci` restores dependencies. GitHub Pages cannot host the complete application because the Express API and persistent SQLite database are required.

The Vite server is for local or temporary trusted-network demos only. Do not publish it to the public internet or use it for confidential data. Shared use requires an approved host, HTTPS, persistent storage, backups, and a reviewed network/security configuration. Review [DEPLOYMENT.md](./DEPLOYMENT.md) before sharing access.
