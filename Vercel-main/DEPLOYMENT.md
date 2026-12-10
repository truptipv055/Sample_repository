# CAD IT Test Tracker Deployment Guide

This guide is an IT handoff covering application architecture, software prerequisites, network requirements, hardware and disk sizing, installation, production hosting, data protection, and operating procedures. It distinguishes a temporary internal demo from production: the current Vite development server is not a production web server.

## IT handoff summary

- **Application:** browser-based React frontend plus Node.js/Express API.
- **Database:** local SQLite file; no separate database server is installed. The supported deployment shape is one API process on one host with local persistent storage.
- **Production entry point:** IT-approved HTTPS web server/reverse proxy on TCP 443. Serve the built `dist` folder and proxy `/api/*` to the private Node API.
- **Recommended starting host:** 4 vCPU, 8 GB RAM, SSD, and at least 50 GB persistent data capacity for a small shared team, excluding the operating system. This is a pilot starting point, not a measured user-capacity guarantee.
- **Required persistent data:** SQLite database, execution evidence, legacy ticket attachments if retained, and verified backups.
- **Not included:** production service wrapper, IIS/nginx configuration, SSO/LDAP/Entra ID, email/SMTP delivery, object storage, multi-instance support, or a tested high-availability setup. IT must design and approve these before production use.
- **First-run account:** `admin` / `admin123`. Change it immediately before opening access to other users.

## 1. Application components

| Area | Technology in this application | What it does |
| --- | --- | --- |
| Programming language | JavaScript ES modules, JSX, and CSS; no TypeScript compilation | Browser interface and server implementation |
| Frontend | React 19.3.0, Vite 8.3.0 | Single-page browser interface and static production bundle |
| Backend | Node.js, Express 5.2.1 | Authentication, authorization, project APIs, validation, evidence handling, and OpenAPI documentation |
| Database | SQLite via `better-sqlite3` 12.11.1 | Users, projects, test data, automation repository files and approval history, execution history, notifications, and activity records |
| Evidence files | Local persistent file storage | Uploaded screenshots and videos; SQLite stores evidence metadata and execution links |
| Ticket attachments | Local persistent file storage | Uploaded ticket files; SQLite stores attachment metadata |
| Excel files | `xlsx` 0.18.5 npm package | Import and export of test data and reports |
| Package management | npm with `package-lock.json` | Installs the exact dependency tree using `npm ci` |
| Optional AI drafting | Ollama and a locally installed model | Drafts test cases; generated cases must be reviewed before use |

The versions above are the versions currently locked in `package-lock.json`; upgrade them only through a reviewed release. React and Vite run in the build toolchain and browser bundle; Node.js runs the API. Browsers do not connect directly to SQLite. There is no separate SQL Server, PostgreSQL, Redis, or message broker dependency.

The database is a local file, normally `server/testmgmt.db`. It is not a separate database server. Set `TESTMGMT_DB_PATH` to place it on a persistent data volume outside the application checkout. Execution evidence and ticket attachments are stored separately from SQLite. Execution screenshots are limited to 1,000,000 bytes (1 MB decimal) and videos to 10,000,000 bytes (10 MB decimal) per file. Ticket attachments (JPG, PNG, WebP, MP4, MOV, WebM, PDF, TXT, or CSV) are limited to 10,000,000 bytes per file. JSON API request bodies are limited to 25 MB. Set `TESTMGMT_EVIDENCE_DIR` and `TESTMGMT_TICKET_ATTACHMENT_DIR` to persistent folders. The defaults are `server/uploads` and `server/ticket-uploads`; do not use those defaults for shared hosting unless the checkout is on an approved persistent volume.

## 2. Deployment choices

### Internal demo or evaluation

Use the bundled Vite development server on a trusted company LAN or VPN. It is suitable for evaluation, not production or public access. Users share the same server and database.

### Production

The repository does not currently include a production web-server/service configuration or a tested production deployment package. Before production use, have IT review and implement a supported process manager, HTTPS termination, reverse proxy, firewall policy, persistent storage, backup/restore, monitoring, and security configuration. Serve the built `dist` frontend through an approved production web server and route same-origin `/api` requests to the Express API. Do not use `npm run dev`, `npm run preview`, or Vite's development server as the production web server.

SQLite is appropriate for a small, single-host deployment with persistent local storage. It is not a shared network-filesystem database. If the deployment needs multiple API instances, high write concurrency, or high availability, plan a database architecture change and migration before scaling out.

## 3. Software prerequisites

### Required on the application host

- 64-bit Windows 11 for a workstation demo, or an IT-supported Windows Server release for a server host. Confirm OS support and patching policy with IT.
- A 64-bit, organization-supported Node.js LTS release. Vite 8 requires Node.js 20.19+ or 22.12+; for a new deployment, use an IT-approved supported LTS release at or above 22.12 (Node.js 22.x or 24.x) and validate the native SQLite dependency during staging. Do not select an end-of-life runtime just because it satisfies the minimum.
- npm, installed with Node.js. Use the npm version bundled with the approved Node LTS; verify `node --version` and `npm --version`.
- Git to clone/update a private repository, or an approved way to transfer a release package.
- Network access to the approved source and npm package registry during installation/update. After dependencies are installed, the application itself does not require public internet access unless optional integrations are used.
- A persistent local NTFS volume for the SQLite database and backups. Do not put the live SQLite database on a network share or OneDrive-synchronized folder.
- An IT-approved HTTPS-capable web server/reverse proxy for production (for example, the organization's IIS or nginx standard). This repository does not ship a configured production web server.
- An IT-approved Windows service manager or equivalent process supervisor for the Node API. This repository does not install or configure a Windows service.

`npm ci` installs the exact versions in `package-lock.json`: application dependencies plus development/build tools (Vite, the React plugin, and Oxlint). `better-sqlite3` contains a native component; a compatible prebuilt binary is normally installed. If npm attempts to compile it from source, stop and ask IT to provide approved Visual Studio C++ Build Tools or resolve Node/package compatibility before proceeding.

### Required on each user's computer

- A current Microsoft Edge or Google Chrome browser.
- Access to the application host over the approved LAN/VPN.
- No local Node.js, npm, or SQLite installation is needed for browser-only users.

### Integrations and identity

- User accounts and password hashes are stored in the application's database. SSO, Active Directory/LDAP, Microsoft Entra ID, and MFA integration are not included in this repository.
- Application notifications are stored and displayed in the UI; no SMTP server is required by the current notification feature.
- GitLab linking opens a prefilled issue form in the user's browser. No GitLab token, webhook, or server-side issue integration is configured.
- Ollama and its model are optional. No external AI service is required for normal application use.

### Optional AI test-case drafting

Ollama and a supported model are required only when using the AI drafting feature. Install Ollama on a host with sufficient memory, download the approved model, and configure `OLLAMA_BASE_URL` and `OLLAMA_MODEL` for the API process. The default model is `llama3.1:8b`, and the default Ollama URL is `http://127.0.0.1:11434`. Model memory needs depend on quantization and runtime; check the selected model's requirements and monitor actual usage. AI is optional and is not required for sign-in, project management, test execution, or reports.

## 4. Network ports

| Port | Service | Typical use | Firewall guidance |
| --- | --- | --- | --- |
| TCP 5174 | Vite frontend development server | User browser entry point for the internal demo | Allow only from the required company LAN/VPN ranges |
| TCP 4000 | Express API | API used by the Vite `/api` proxy | Keep blocked to user subnets; the Vite proxy connects to the API on the same host |
| TCP 4173 | Vite preview server | Local preview of a frontend build | Local testing only; do not expose as a production service |
| TCP 11434 | Ollama API | Optional local AI model service | Keep local to the API host unless the approved Ollama architecture requires otherwise |
| TCP 443 | HTTPS reverse proxy/web server | Recommended production browser entry point | Production network design is owned and approved by IT |

For the internal demo, users browse to `http://<server-name-or-ip>:5174`. The frontend proxies `/api` to `http://localhost:4000`. Users do not need direct access to port 4000. The API health check is `/api/health`; through the frontend it is `http://<server-name-or-ip>:5174/api/health`.

The application defaults to API port 4000. Set `PORT` to change it. The Vite proxy target is configured in `vite.config.js` and defaults to `http://localhost:4000`; if the API port changes, update the proxy target to match. The frontend defaults to port 5174 and uses `strictPort`, so a conflicting service causes startup to fail rather than silently selecting another port.

For production, expose only the approved HTTPS entry point to users. The reverse proxy should serve the single-page app from `dist`, send `/api/*` to the private API on the same host, support SPA fallback to `index.html`, and not rewrite API errors into the frontend page. Configure an upstream request-body limit of at least 25 MB (the Express JSON limit; raw file uploads themselves are capped at 10 MB) and allow a 130-second or longer upstream response timeout if AI drafting is enabled (the AI request timeout is 120 seconds). The proxy must terminate TLS and preserve the `Host` header; IT owns the concrete IIS/nginx configuration and certificate lifecycle.

### Application configuration

Set these variables in the environment of the process that runs the API or Vite; setting a variable in one terminal does not configure a Windows service or another terminal.

| Variable | Default | When to set it |
| --- | --- | --- |
| `PORT` | `4000` | API listening port. Keep it private from user subnets. |
| `TESTMGMT_DB_PATH` | `server/testmgmt.db` | Absolute path to the persistent SQLite database file. |
| `TESTMGMT_EVIDENCE_DIR` | `server/uploads` | Persistent execution evidence folder. |
| `TESTMGMT_TICKET_ATTACHMENT_DIR` | `server/ticket-uploads` | Persistent legacy ticket attachment folder; keep/back up if old attachments must remain accessible. |
| `API_PROXY_TARGET` | `http://localhost:4000` | Vite development-server API target if the API is on another local port or address. |
| `TESTMGMT_DEV_ALLOWED_HOSTS` | empty | Comma-separated exact hostnames accepted by Vite during an internal demo. Do not include URL schemes or ports; do not use `*`. |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Optional Ollama endpoint for AI drafting. |
| `OLLAMA_MODEL` | `llama3.1:8b` | Optional model name installed on the Ollama host. |

`TESTMGMT_DEV_ALLOWED_HOSTS` only affects the Vite development server; it is not needed when a production web server serves `dist`. The project has one preconfigured ngrok development hostname in `vite.config.js`; add the organization's exact demo DNS name through `TESTMGMT_DEV_ALLOWED_HOSTS` when required. For IP-based internal demos, Vite permits IP addresses by default.

## 5. GitLab issue linking

The internal ticket workspace has been removed. For a failed test execution, the app can open a prefilled GitLab issue form using the project's configured GitLab project URL. The user creates the issue in GitLab and then saves its URL on the test result. This is a browser-based handoff only; it does not create GitLab issues through an API, synchronize issue changes, or require GitLab webhooks.

The Test Tracker UI no longer includes internal ticket workflows, and failed executions no longer call the internal ticket-creation API. Legacy ticket API routes, database tables, and attachment files remain for compatibility; this change does not disable those routes or delete old data. Back up the legacy ticket attachments directory if it contains data that must be retained.

## 6. Hardware and storage planning

The project has no published load test or measured concurrent-user capacity. The following are planning starting points, not performance guarantees. Check actual CPU, memory, response times, and database growth during a pilot with representative data.

| Deployment size | Suggested starting host | Notes |
| --- | --- | --- |
| Local evaluation / very small demo | 2 vCPU, 4 GB RAM, 10 GB free application/data space | One host, a few users, no AI model on the same machine |
| Small shared team | 4 vCPU, 8 GB RAM, 50 GB persistent SSD capacity | Single API process and local SQLite; put verified backups on a separate approved storage target |
| Departmental pilot / evidence-heavy use | 8 vCPU, 16 GB RAM or more, 100 GB or more persistent SSD capacity | Size using measured user concurrency and evidence retention; host optional Ollama separately unless IT has validated combined capacity |

For any shared host, use an SSD-backed persistent volume, automatic OS updates under IT policy, endpoint protection, and an uninterruptible power supply where appropriate. CPU and memory needs depend on user concurrency, import/export sizes, report complexity, and optional AI use.

### Disk allocation

The current production frontend build is approximately 1.8 MB uncompressed (about 0.5 MB gzip) as a reference only; later releases can differ. This is only `dist`, not the source checkout, `node_modules`, database, uploaded files, or backups. `npm ci` installs native and JavaScript dependencies; its exact disk footprint varies by Node version, platform, and npm cache.

Plan at least 10 GB free for a local evaluation, 50 GB persistent SSD capacity for a small shared team, and 100 GB or more for a departmental/evidence-heavy pilot, excluding the operating system. These are conservative starting allocations, not measured capacity guarantees. Measure the installed footprint on the target OS and separate the application release volume from persistent data where practical.

The database begins small but grows with projects, test cases, execution history, tickets, comments, notifications, and audit records. Execution evidence and ticket attachments consume space in their configured directories, not in the SQLite database. Allow extra headroom for retained copies, growth, and temporary files. Database and file-storage needs cannot be predicted without a representative workload; measure both during the pilot.

Estimate persistent data storage as:

```text
required data space =
  live database size
  + live evidence files
  + live ticket attachments
  + retained backup copies
  + growth allowance
```

Use the upload limits to estimate a maximum evidence budget: `screenshots x 1 MB + videos x 10 MB + ticket attachments x 10 MB`. For example, 1,000 maximum-size screenshots require up to 1 GB, 500 maximum-size videos up to 5 GB, and 100 maximum-size ticket attachments up to 1 GB, before backups. Real files may be smaller; do not assume they will be.

For example, retaining 14 daily full copies requires approximately `14 x (current database size + current evidence size + current ticket-attachment size)`, before allowing for growth. Keep backups on an approved separate volume or backup service as well as (or instead of) the application host. Apply the organization's retention policy; do not treat a backup stored only beside the live database as disaster recovery.

Measure actual use from PowerShell after installation and during the pilot:

```powershell
(Get-ChildItem '.\dist' -File -Recurse | Measure-Object -Property Length -Sum).Sum
(Get-ChildItem 'D:\TestTracker\data' -File -Recurse | Measure-Object -Property Length -Sum).Sum
(Get-ChildItem 'D:\TestTracker\evidence' -File -Recurse | Measure-Object -Property Length -Sum).Sum
```

The results are byte counts. Include the ticket-attachment and backup folders in the same measurements. Agree disk monitoring thresholds and alert recipients with IT before onboarding users.

## 7. Install a shared internal demo on Windows

This procedure makes the app available to trusted users on the company LAN/VPN. The host must remain powered on and connected. The commands below use PowerShell.

### A. Prepare the host

1. Obtain IT approval for the host, DNS name or reserved IP address, LAN/VPN access, firewall rule, persistent data location, and backup location.
2. Install the required Node.js version and Git. Open a new PowerShell window and confirm:

   ```powershell
   node --version
   npm --version
   git --version
   ```

3. Use a dedicated, access-controlled folder for application files and a separate persistent data folder, for example `D:\TestTracker\data`. Grant the application account read/write access to the data folder. Restrict access to database and backup files; they contain application data.

### B. Obtain and install the application

Clone the approved private repository (or unpack the approved release), then install dependencies:

```powershell
git clone 'https://github.com/ORG/REPOSITORY.git' 'C:\Apps\TestTracker'
Set-Location 'C:\Apps\TestTracker'
npm ci
```

Replace `ORG/REPOSITORY` with the approved private repository path. If you choose a different checkout path, use that same path in the remaining commands.

Do not copy an active database from a developer's workstation into the shared host unless the data owner has approved the transfer and the migration/backup has been checked.

### C. Configure persistent database storage

Set `TESTMGMT_DB_PATH` before starting the API. This PowerShell example uses the current window and keeps the database outside the source checkout:

```powershell
New-Item -ItemType Directory -Force D:\TestTracker\data | Out-Null
New-Item -ItemType Directory -Force D:\TestTracker\evidence | Out-Null
New-Item -ItemType Directory -Force D:\TestTracker\ticket-attachments | Out-Null
$env:TESTMGMT_DB_PATH = 'D:\TestTracker\data\testmgmt.db'
$env:TESTMGMT_EVIDENCE_DIR = 'D:\TestTracker\evidence'
$env:TESTMGMT_TICKET_ATTACHMENT_DIR = 'D:\TestTracker\ticket-attachments'
$env:PORT = '4000'
```

For optional AI drafting, configure the API process environment only when an approved Ollama service and model are available:

```powershell
$env:OLLAMA_BASE_URL = 'http://127.0.0.1:11434'
$env:OLLAMA_MODEL = 'llama3.1:8b'
```

Start the API in that same PowerShell window after setting the required variables and, if applicable, the optional AI variables:

```powershell
npm run dev:server
```

Leave that PowerShell window open. The API creates the database and required tables on first start. To persist these environment variables for a Windows service or scheduled task, have IT configure them in that service's environment; setting them in one interactive window does not configure other processes. Do not expose Ollama to untrusted networks.

### D. Start the frontend

Open a second PowerShell window, enter the application folder, and start Vite on the network interface:

```powershell
Set-Location 'C:\Apps\TestTracker'
# Optional: replace this example with the exact DNS hostname users will browse to.
$env:TESTMGMT_DEV_ALLOWED_HOSTS = 'testtracker.example.corp'
npm run dev -- --host 0.0.0.0
```

If users will connect by IP address only, omit the `TESTMGMT_DEV_ALLOWED_HOSTS` line. The server should report the local address at port 5174. If that port is already in use, stop and resolve the conflict; do not expose an unreviewed alternate port.

### E. Restrict access and verify

1. Configure Windows Firewall to allow inbound TCP 5174 only from approved LAN/VPN ranges. Do not create a public router port-forwarding rule.
2. Do not open TCP 4000 to client subnets; the Vite frontend proxies API requests locally.
3. From the host, open `http://localhost:5174/api/health`. From an approved client, open `http://<server-name-or-ip>:5174/api/health`; the response should be `{"status":"ok"}`.
4. Open `http://<server-name-or-ip>:5174` in Edge or Chrome and sign in.
5. On a fresh database, the bootstrap account is `admin` / `admin123`. Change the password before sharing access, then create named accounts in **Admin > User Management** and assign only the required roles (`admin`, `qa_engineer`, or `viewer`).
6. Confirm that the database and an uploaded evidence file persist after stopping and restarting the API. Verify they are at the configured `TESTMGMT_DB_PATH` and `TESTMGMT_EVIDENCE_DIR`, not in unexpected folders.

This demo arrangement uses interactive terminal windows and is not configured for automatic restart, HTTPS, or production process supervision. Do not expose it to the public internet or use it for confidential or regulated data without IT's security approval.

## 8. Local installation for one user

For a private local evaluation, install Node.js and run these commands from the application folder:

```powershell
npm ci
npm run dev:all
```

Open `http://localhost:5174`. Stop the application with `Ctrl+C`. Each computer has its own SQLite database; separate local installs do not share data. A fresh database creates the bootstrap admin account. Change its password before adding real project data.

## 9. Production deployment procedure

This is a deployment outline for IT to implement and test in a staging environment. The repository does not include a tested IIS/nginx configuration, a Windows service definition, or a production installer. Do not treat the steps as a ready-made hardened production package.

### A. Provision and approve

1. Assign an IT-supported Windows Server host, DNS name, TLS certificate, service account, patching and endpoint-protection policy, firewall rules, monitoring owner, and an approved persistent data volume.
2. Confirm one API process on one host is sufficient. SQLite is local to that host; multiple API instances, network-share SQLite, and automatic high availability are unsupported.
3. Allocate persistent database, evidence, and ticket-attachment folders; set ACLs so the service account can read/write them and other users cannot access them directly. Keep backups on an independent approved target.
4. Agree capacity thresholds, backup retention, restore testing, target recovery point (RPO), target recovery time (RTO), incident contacts, and an approved maintenance window.

### B. Build and stage the release

On the approved build/release host, use the same supported Windows architecture and Node.js LTS major version as the target API host:

```powershell
git clone 'https://github.com/ORG/REPOSITORY.git' 'C:\Apps\TestTracker'
Set-Location 'C:\Apps\TestTracker'
node --version
npm --version
npm ci
npm run build
```

Replace the repository placeholder with the approved private source. Review build output and stage the release for IT approval. The API runtime needs `server.js`, the `server` directory, `src/accessControlConfig.js`, `package.json`, and production dependencies; the web server needs the generated `dist` directory. Keep the rest of the source/release files needed by the approved update and rollback process. Because `better-sqlite3` is a native dependency, install production dependencies on the target host (or on a compatible build host with the same OS architecture and Node ABI); do not copy `node_modules` across incompatible systems. If building on the target host, after `npm run build` IT may remove development-only dependencies with `npm prune --omit=dev`; run `npm ci` again before the next build.

If the API will run on a separate target host, transfer the runtime files listed above and install dependencies from the approved release directory there:

```powershell
Set-Location 'C:\Apps\TestTracker'
npm ci --omit=dev
```

Keep the `package-lock.json` with `package.json`; do not install dependencies with an unpinned `npm install` in production.

### C. Configure and run the API

1. Set `TESTMGMT_DB_PATH`, `TESTMGMT_EVIDENCE_DIR`, `TESTMGMT_TICKET_ATTACHMENT_DIR`, and `PORT` in the approved Windows service manager's environment. Use absolute paths to the persistent data folders. Configure `OLLAMA_BASE_URL` and `OLLAMA_MODEL` only if AI drafting is approved and deployed.
2. Run `node server.js` under an IT-approved service manager with automatic restart policy, controlled startup/shutdown, log retention, and a dedicated least-privilege account. Do not run `npm run dev:server` in production; it uses Node's development watch mode.
3. Keep the Node API port blocked from user networks. Only the local reverse proxy should be able to reach it. Verify the API directly from the host at `http://localhost:<PORT>/api/health`.
4. On first startup, change the bootstrap `admin` / `admin123` password before opening user access. Add named accounts, verify role assignments, and never distribute the bootstrap credentials.

### D. Configure the web server and network

Have IT configure IIS (typically with the approved reverse-proxy modules) or the organization's supported web server to:

- Serve only the approved release's `dist` directory over HTTPS.
- Return `index.html` for client-side application routes, while preserving static assets and returning actual errors for missing assets.
- Proxy `/api/*` to the private Node API without stripping the `/api` path; forward the original host and HTTPS scheme.
- Accept request bodies of at least 25 MB to match the Express JSON body limit. File uploads themselves are capped at 10 MB each.
- Set an upstream response timeout of at least 130 seconds if optional AI drafting is enabled (the AI request timeout is 120 seconds).
- Redirect HTTP to HTTPS, use the IT-approved TLS configuration, and apply the organization's access, logging, and rate-limiting policy.

Expose only the approved HTTPS endpoint to users. Block direct user access to the API port, database, evidence folders, ticket attachment folders, and backup target. The concrete server modules, proxy rules, certificate setup, and security headers must be reviewed and tested by IT; none are supplied or certified by this repository.

### E. Go-live and rollback checks

Before onboarding users, verify from an approved client that:

1. The HTTPS URL loads and refreshes correctly on a nested application route.
2. `/api/health` returns `{"status":"ok"}` through the HTTPS proxy and API errors are not replaced with the frontend page.
3. Admin, QA Engineer, and Viewer accounts have the expected permissions; denied actions are denied by the API, not only hidden in the UI.
4. Create/read/update a representative test case and execution; test allowed evidence upload and rejected oversized files.
5. Data and uploaded files remain available after a controlled service restart.
6. Monitoring detects service failure and low disk space; a database-and-files backup can be restored in an isolated test location.
7. Admin account bootstrap credentials are changed and the selected retention, RPO/RTO, support, and recovery procedures are documented.

For each release, keep the previous approved code bundle and a verified pre-update backup. Test schema changes on a copy of production data before deployment. Rollback must restore the prior code and, if the new version has changed the schema incompatibly, the matching pre-update database and media snapshot; code rollback alone may not undo a database migration.

The current Vite server and `npm run preview` are for development/preview only. GitHub Pages cannot host the complete application because it cannot run the Express API or persist the SQLite database. Many ephemeral cloud hosts also discard local files; a production host must provide durable storage. Do not run multiple API instances against one SQLite file or place the SQLite file on a network filesystem.

## 10. Database backup, restore, and updates

- The database is runtime data, not source code. Never commit `server/testmgmt.db`, its `-wal`/`-shm` sidecars, backups, `.env` files, `node_modules`, or `dist`.
- Keep backups access-controlled and outside the application checkout. Protect them as carefully as the live database.
- Back up the database, evidence directory, and ticket-attachment directory together. They contain related data; restoring only the database can leave execution evidence or ticket attachments missing. Include all three in retention and restore tests.
- Repository files and reusable automation actions are stored in SQLite. The **Admin > Project backup** export is a project-data interchange file, not a full disaster-recovery backup: it does not preserve user accounts/sessions, automation repository files/review history, database schema/state, or uploaded media. Back up the configured database and both media folders to preserve the complete application state.
- For a consistent filesystem copy, stop the API cleanly before copying the SQLite database and media folders, then restart it. For online backups, use an IT-approved SQLite-aware backup method that correctly handles WAL mode; do not copy only the main `.db` file while the API is writing. Verify the backup and periodically restore it into an isolated location.
- Before updating the application, stop the API, create and verify a database backup, deploy the approved code, run `npm ci`, then restart the API and check `/api/health`.
- Before a schema-changing release, review the release notes and test the migration on a copy of the database.
- Test restoration periodically using a separate test location; a backup that has not been restored is not a verified recovery plan.
- Existing databases are not automatically cleared by an application update. Existing accounts and project data are retained and migrations run when the API starts.
- Use **Admin > Project Timeline** to archive completed projects rather than deleting them. Restore archived projects only when needed.
- `npm run reset:demo` is destructive to current demo data after making a timestamped backup. It is for resetting a demo database, not for routine updates or production recovery.

## 11. Updating an internal demo host

1. Notify users and stop the frontend and API windows.
2. Back up the configured SQLite database and verify the backup file.
3. Update to the approved release:

   ```powershell
   git pull
   npm ci
   ```

4. Restart the API with the same `TESTMGMT_DB_PATH`, `TESTMGMT_EVIDENCE_DIR`, `PORT`, and optional AI settings.
5. Restart the frontend with `npm run dev -- --host 0.0.0.0`.
6. Confirm the health endpoint, sign-in, and a representative project workflow before announcing the update.

## 12. Troubleshooting

| Symptom | Checks |
| --- | --- |
| `npm ci` fails | Check Node/npm versions and network/proxy access to the package registry. For native SQLite compilation errors, use an approved compatible Node version or have IT review required Windows build tools. |
| Port 5174 is already in use | Identify the existing process and resolve the conflict. Vite uses `strictPort`; it will not silently move to another port. |
| Browser cannot connect from another computer | Check host power/network, correct DNS/IP, Windows Firewall scope, and that Vite was started with `--host 0.0.0.0`. |
| Page loads but API calls fail | Confirm the API is running on port 4000, check its console, verify the Vite proxy target in `vite.config.js`, then test `/api/health`. |
| Login/data is missing after restart | Check `TESTMGMT_DB_PATH` in the API process environment and confirm the account is using the intended database file. |
| Database cannot be opened or grows unexpectedly | Check folder permissions, free disk space, SQLite sidecar files, and backup/log retention. Stop the API before copying a database file manually. |
| AI drafting is unavailable | Confirm Ollama is running and reachable from the API host, the model is installed, and `OLLAMA_BASE_URL`/`OLLAMA_MODEL` match the API environment. AI is optional. |

## 13. Related documentation

See [README.md](./README.md) for application commands, demo credentials, and the feature overview. See [USER_GUIDE.md](./USER_GUIDE.md) for role permissions and user workflows.
