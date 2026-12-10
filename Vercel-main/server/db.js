import path from 'node:path'
import { cp, mkdir, rm, stat } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import Database from 'better-sqlite3'
import {
  accessControlFeatures,
  createDefaultFeaturePermissions,
  featurePermissionRoles,
} from '../src/accessControlConfig.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const dbPath = process.env.TESTMGMT_DB_PATH || path.join(__dirname, 'testmgmt.db')
const defaultTicketSettings = {
  statuses: ['Open', 'WIP', 'Ready to deploy (STAGING)', 'QA Test (Staging)', 'ready to deploy UAT', 'QA Test UAT', 'Closed'],
  priorities: ['Critical', 'High', 'Medium', 'Low'],
  severities: ['Blocker', 'Critical', 'Major', 'Minor', 'Trivial'],
  types: ['Bug', 'Task', 'Improvement', 'Question'],
  labels: ['Regression', 'UI', 'Backend', 'Data', 'Performance', 'Security'],
}

const db = new Database(dbPath)
db.pragma('journal_mode = WAL')
db.pragma('foreign_keys = ON')

const hasControlCharacters = (value) => [...value].some((character) => {
  const codePoint = character.codePointAt(0)
  return codePoint <= 0x1f || codePoint === 0x7f
})

const initializeDatabase = () => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      passwordHash TEXT NOT NULL,
      role TEXT NOT NULL,
      mustChangePassword INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS projects (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      startDate TEXT,
      endDate TEXT,
      payload TEXT NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      retestRevision INTEGER NOT NULL DEFAULT 0,
      archived INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS action_logs (
      id TEXT PRIMARY KEY,
      actorName TEXT NOT NULL,
      actorRole TEXT NOT NULL,
      action TEXT NOT NULL,
      entity TEXT NOT NULL,
      entityId TEXT,
      projectId TEXT NOT NULL DEFAULT '',
      details TEXT,
      changes TEXT NOT NULL DEFAULT '[]',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipientUserId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      projectId TEXT NOT NULL DEFAULT '',
      entityId TEXT NOT NULL DEFAULT '',
      message TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      readAt TEXT
    );

    CREATE TABLE IF NOT EXISTS role_permissions (
      role TEXT NOT NULL CHECK (role IN ('qa_engineer', 'viewer')),
      action TEXT NOT NULL CHECK (action IN ('view', 'create', 'update', 'delete', 'export')),
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      PRIMARY KEY (role, action)
    );

    CREATE TABLE IF NOT EXISTS feature_role_permissions (
      role TEXT NOT NULL CHECK (role IN ('qa_engineer', 'viewer')),
      feature TEXT NOT NULL,
      action TEXT NOT NULL,
      enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
      PRIMARY KEY (role, feature, action)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      tokenHash TEXT PRIMARY KEY,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      createdAt TEXT NOT NULL,
      expiresAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      payload TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tickets (
      ticketNumber INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      ticketType TEXT NOT NULL,
      status TEXT NOT NULL,
      priority TEXT NOT NULL,
      severity TEXT NOT NULL,
      reporterId TEXT NOT NULL REFERENCES users(id),
      assigneeId TEXT REFERENCES users(id) ON DELETE SET NULL,
      projectId TEXT NOT NULL DEFAULT '',
      dueDate TEXT NOT NULL DEFAULT '',
      environment TEXT NOT NULL DEFAULT '',
      release TEXT NOT NULL DEFAULT '',
      reproductionSteps TEXT NOT NULL DEFAULT '',
      expectedResult TEXT NOT NULL DEFAULT '',
      actualResult TEXT NOT NULL DEFAULT '',
      labels TEXT NOT NULL DEFAULT '[]',
      attachmentLinks TEXT NOT NULL DEFAULT '[]',
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      closedAt TEXT
    );

    CREATE TABLE IF NOT EXISTS ticket_test_links (
      id TEXT PRIMARY KEY,
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      projectId TEXT NOT NULL DEFAULT '',
      requirementId TEXT NOT NULL DEFAULT '',
      testCaseId TEXT NOT NULL DEFAULT '',
      phase TEXT NOT NULL DEFAULT '',
      environment TEXT NOT NULL DEFAULT '',
      executionStatus TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL,
      UNIQUE(ticketNumber, projectId, requirementId, testCaseId, phase, environment)
    );

    CREATE TABLE IF NOT EXISTS ticket_comments (
      id TEXT PRIMARY KEY,
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      authorId TEXT NOT NULL REFERENCES users(id),
      body TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_watchers (
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      createdAt TEXT NOT NULL,
      PRIMARY KEY(ticketNumber, userId)
    );

    CREATE TABLE IF NOT EXISTS ticket_attachments (
      id TEXT PRIMARY KEY,
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      fileName TEXT NOT NULL,
      mimeType TEXT NOT NULL,
      byteSize INTEGER NOT NULL,
      createdBy TEXT REFERENCES users(id) ON DELETE SET NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_due_notifications (
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      dueDate TEXT NOT NULL,
      userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      createdAt TEXT NOT NULL,
      PRIMARY KEY(ticketNumber, dueDate, userId)
    );

    CREATE TABLE IF NOT EXISTS ticket_activity (
      id TEXT PRIMARY KEY,
      ticketNumber INTEGER NOT NULL REFERENCES tickets(ticketNumber) ON DELETE CASCADE,
      actorId TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      details TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ticket_saved_views (
      id TEXT PRIMARY KEY,
      ownerId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      filters TEXT NOT NULL DEFAULT '{}',
      createdAt TEXT NOT NULL,
      UNIQUE(ownerId, name)
    );

    CREATE TABLE IF NOT EXISTS automation_scripts (
      id TEXT PRIMARY KEY,
      createdById TEXT REFERENCES users(id) ON DELETE SET NULL,
      createdByName TEXT NOT NULL,
      createdAt TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS automation_script_versions (
      id TEXT PRIMARY KEY,
      scriptId TEXT NOT NULL REFERENCES automation_scripts(id) ON DELETE CASCADE,
      versionNumber INTEGER NOT NULL,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      language TEXT NOT NULL,
      code TEXT NOT NULL,
      usageExample TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('Draft', 'In Review', 'Approved', 'Deprecated')),
      createdById TEXT REFERENCES users(id) ON DELETE SET NULL,
      createdByName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      submittedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      submittedByName TEXT,
      submittedAt TEXT,
      reviewedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewedByName TEXT,
      reviewedAt TEXT,
      reviewComment TEXT NOT NULL DEFAULT '',
      approvedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      approvedByName TEXT,
      approvedAt TEXT,
      deprecatedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      deprecatedByName TEXT,
      deprecatedAt TEXT,
      UNIQUE(scriptId, versionNumber)
    );

    CREATE TABLE IF NOT EXISTS automation_script_events (
      id TEXT PRIMARY KEY,
      versionId TEXT NOT NULL REFERENCES automation_script_versions(id) ON DELETE CASCADE,
      actorId TEXT REFERENCES users(id) ON DELETE SET NULL,
      actorName TEXT NOT NULL,
      actorRole TEXT NOT NULL,
      action TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS automation_script_versions_status_idx
      ON automation_script_versions(status, createdAt DESC);
    CREATE INDEX IF NOT EXISTS automation_script_events_version_idx
      ON automation_script_events(versionId, createdAt DESC);

    CREATE TABLE IF NOT EXISTS automation_repo_entries (
      id TEXT PRIMARY KEY,
      projectId TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
      parentId TEXT REFERENCES automation_repo_entries(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      path TEXT NOT NULL COLLATE NOCASE,
      entryType TEXT NOT NULL CHECK (entryType IN ('folder', 'file')),
      createdById TEXT REFERENCES users(id) ON DELETE SET NULL,
      createdByName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      UNIQUE(projectId, path)
    );

    CREATE TABLE IF NOT EXISTS automation_repo_file_versions (
      id TEXT PRIMARY KEY,
      entryId TEXT NOT NULL REFERENCES automation_repo_entries(id) ON DELETE CASCADE,
      versionNumber INTEGER NOT NULL,
      content TEXT NOT NULL,
      contentHash TEXT NOT NULL,
      language TEXT NOT NULL,
      purpose TEXT NOT NULL DEFAULT '',
      target TEXT NOT NULL DEFAULT '',
      prerequisites TEXT NOT NULL DEFAULT '',
      supportedEnvironments TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL CHECK (status IN ('Draft', 'In Review', 'Approved', 'Deprecated')),
      revision INTEGER NOT NULL DEFAULT 1,
      createdById TEXT REFERENCES users(id) ON DELETE SET NULL,
      createdByName TEXT NOT NULL,
      createdAt TEXT NOT NULL,
      updatedAt TEXT NOT NULL,
      submittedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      submittedByName TEXT,
      submittedAt TEXT,
      reviewedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      reviewedByName TEXT,
      reviewedAt TEXT,
      reviewComment TEXT NOT NULL DEFAULT '',
      approvedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      approvedByName TEXT,
      approvedAt TEXT,
      deprecatedById TEXT REFERENCES users(id) ON DELETE SET NULL,
      deprecatedByName TEXT,
      deprecatedAt TEXT,
      UNIQUE(entryId, versionNumber)
    );

    CREATE TABLE IF NOT EXISTS automation_repo_file_events (
      id TEXT PRIMARY KEY,
      versionId TEXT NOT NULL REFERENCES automation_repo_file_versions(id) ON DELETE CASCADE,
      actorId TEXT REFERENCES users(id) ON DELETE SET NULL,
      actorName TEXT NOT NULL,
      actorRole TEXT NOT NULL,
      action TEXT NOT NULL,
      comment TEXT NOT NULL DEFAULT '',
      createdAt TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS automation_repo_entries_project_idx
      ON automation_repo_entries(projectId, parentId, path);
    CREATE INDEX IF NOT EXISTS automation_repo_versions_entry_idx
      ON automation_repo_file_versions(entryId, versionNumber DESC);
    CREATE INDEX IF NOT EXISTS automation_repo_events_version_idx
      ON automation_repo_file_events(versionId, createdAt DESC);

  `)

  const userColumns = new Set(db.pragma('table_info(users)').map((column) => column.name))
  const projectColumns = new Set(db.pragma('table_info(projects)').map((column) => column.name))
  const ticketColumns = new Set(db.pragma('table_info(tickets)').map((column) => column.name))
  const actionLogColumns = new Set(db.pragma('table_info(action_logs)').map((column) => column.name))
  const automationRepositoryVersionColumns = new Set(
    db.pragma('table_info(automation_repo_file_versions)').map((column) => column.name),
  )
  if (!projectColumns.has('revision')) {
    db.exec('ALTER TABLE projects ADD COLUMN revision INTEGER NOT NULL DEFAULT 1')
  }
  if (!projectColumns.has('archived')) {
    db.exec('ALTER TABLE projects ADD COLUMN archived INTEGER NOT NULL DEFAULT 0')
  }
  if (!projectColumns.has('retestRevision')) {
    db.exec('ALTER TABLE projects ADD COLUMN retestRevision INTEGER NOT NULL DEFAULT 0')
  }
  if (!ticketColumns.has('release')) {
    db.exec("ALTER TABLE tickets ADD COLUMN release TEXT NOT NULL DEFAULT ''")
  }
  if (!actionLogColumns.has('projectId')) {
    db.exec("ALTER TABLE action_logs ADD COLUMN projectId TEXT NOT NULL DEFAULT ''")
  }
  if (!actionLogColumns.has('changes')) {
    db.exec("ALTER TABLE action_logs ADD COLUMN changes TEXT NOT NULL DEFAULT '[]'")
  }
  for (const column of ['purpose', 'target', 'prerequisites', 'supportedEnvironments']) {
    if (!automationRepositoryVersionColumns.has(column)) {
      db.exec(`ALTER TABLE automation_repo_file_versions ADD COLUMN ${column} TEXT NOT NULL DEFAULT ''`)
    }
  }
  if (userColumns.has('password') && !userColumns.has('passwordHash')) {
    db.exec('ALTER TABLE users RENAME COLUMN password TO passwordHash')
    userColumns.delete('password')
    userColumns.add('passwordHash')
  }
  if (!userColumns.has('mustChangePassword')) {
    db.exec('ALTER TABLE users ADD COLUMN mustChangePassword INTEGER NOT NULL DEFAULT 0')
  }

  const legacyUsers = db.prepare('SELECT id, passwordHash FROM users').all()
  const migratePassword = db.prepare(
    'UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ?',
  )
  for (const user of legacyUsers) {
    if (!user.passwordHash.startsWith('scrypt$')) {
      migratePassword.run(hashPassword(user.passwordHash), user.id)
    }
  }
  db.prepare('UPDATE users SET mustChangePassword = 0').run()

  const removeTestCaseLibrary = db.transaction(() => {
    const projects = db.prepare('SELECT id, name, startDate, endDate, payload FROM projects').all()
    const saveProject = db.prepare(
      'UPDATE projects SET name = ?, startDate = ?, endDate = ?, payload = ? WHERE id = ?',
    )
    for (const row of projects) {
      const project = JSON.parse(row.payload)
      let changed = false
      for (const module of project.modules ?? []) {
        const requirements = [
          ...(module.requirements ?? []),
          ...(module.subModules ?? []).flatMap((subModule) => subModule.requirements ?? []),
        ]
        for (const requirement of requirements) {
          for (const testCase of requirement.testCases ?? []) {
            for (const field of ['sourceLibraryTemplateId', 'sourceLibraryVersion', 'sourceLibraryName']) {
              if (!Object.hasOwn(testCase, field)) continue
              delete testCase[field]
              changed = true
            }
          }
        }
      }
      if (changed) {
        saveProject.run(row.name, row.startDate, row.endDate, JSON.stringify(project), row.id)
      }
    }

    db.exec(`
      DELETE FROM action_logs
      WHERE entity = 'test-case-library'
        OR details LIKE '%from the reusable library%'
        OR details LIKE 'Applied reusable test case %';
      DROP TABLE IF EXISTS test_case_library_versions;
      DROP TABLE IF EXISTS test_case_library;
    `)
  })
  removeTestCaseLibrary()

  const createBootstrapAdmin = db.transaction(() => {
    if (db.prepare('SELECT COUNT(*) AS count FROM users').get().count > 0) return
    db.prepare(
      'INSERT INTO users (id, name, username, passwordHash, role, mustChangePassword) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(
      'user-admin-bootstrap',
      'Administrator',
      'admin',
      hashPassword('admin123'),
      'admin',
      0,
    )
  })
  createBootstrapAdmin()
  db.prepare(`
    INSERT OR IGNORE INTO ticket_settings (id, payload) VALUES (1, ?)
  `).run(JSON.stringify(defaultTicketSettings))
}

export const hashPassword = (password) => {
  const salt = randomBytes(16)
  const key = scryptSync(password, salt, 64, { maxmem: 128 * 1024 * 1024 })
  return `scrypt$16384$8$1$${salt.toString('hex')}$${key.toString('hex')}`
}

export const verifyPassword = (password, encodedHash) => {
  if (typeof password !== 'string' || typeof encodedHash !== 'string') return false
  const [scheme, cost, blockSize, parallelization, saltHex, keyHex] = encodedHash.split('$')
  if (scheme !== 'scrypt' || !saltHex || !keyHex) return false

  try {
    const salt = Buffer.from(saltHex, 'hex')
    const expectedKey = Buffer.from(keyHex, 'hex')
    const actualKey = scryptSync(password, salt, expectedKey.length, {
      N: Number(cost),
      r: Number(blockSize),
      p: Number(parallelization),
      maxmem: 128 * 1024 * 1024,
    })
    return actualKey.length === expectedKey.length && timingSafeEqual(actualKey, expectedKey)
  } catch {
    return false
  }
}

initializeDatabase()

const permissionActions = ['view', 'create', 'update', 'delete', 'export']
const defaultRolePermissions = {
  admin: Object.fromEntries(permissionActions.map((action) => [action, true])),
  qa_engineer: { view: true, create: true, update: true, delete: false, export: true },
  viewer: { view: true, create: false, update: false, delete: false, export: true },
}

for (const [role, permissions] of Object.entries(defaultRolePermissions)) {
  if (role === 'admin') continue
  for (const action of permissionActions) {
    db.prepare(`
      INSERT OR IGNORE INTO role_permissions (role, action, enabled)
      VALUES (?, ?, ?)
    `).run(role, action, Number(permissions[action]))
  }
}

const initialGlobalPermissions = {
  ...defaultRolePermissions,
  ...Object.fromEntries(featurePermissionRoles.map((role) => [
    role,
    {
      ...defaultRolePermissions[role],
      ...Object.fromEntries(db.prepare('SELECT action, enabled FROM role_permissions WHERE role = ?').all(role)
        .map(({ action, enabled }) => [action, Boolean(enabled)])),
    },
  ])),
}
const initialFeaturePermissions = createDefaultFeaturePermissions(initialGlobalPermissions)
for (const role of featurePermissionRoles) {
  for (const feature of accessControlFeatures) {
    for (const action of feature.actions) {
      db.prepare(`
        INSERT OR IGNORE INTO feature_role_permissions (role, feature, action, enabled)
        VALUES (?, ?, ?, ?)
      `).run(role, feature.key, action.key, Number(initialFeaturePermissions[role][feature.key][action.key]))
    }
  }
}

const toPublicUser = (user) => ({
  id: user.id,
  name: user.name,
  username: user.username,
  role: user.role,
})

const getTokenHash = (token) => createHash('sha256').update(token).digest('hex')

export const getDb = () => ({
  users: db.prepare('SELECT * FROM users ORDER BY username ASC').all().map(toPublicUser),
  projects: db
    .prepare('SELECT * FROM projects ORDER BY rowid DESC')
    .all()
    .map((project) => ({
      ...JSON.parse(project.payload),
      id: project.id,
      name: project.name,
      startDate: project.startDate,
      endDate: project.endDate,
      _revision: project.revision,
      archived: Boolean(project.archived),
      _retestRevision: project.retestRevision,
    })),
})

export const getUserByUsername = (username) => db.prepare(
  'SELECT * FROM users WHERE username = ? COLLATE NOCASE',
).get(username)

export const getUserById = (userId) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId)
  return user ? toPublicUser(user) : null
}

export const getUserForSession = (token) => {
  const session = db.prepare(`
    SELECT sessions.expiresAt, users.*
    FROM sessions
    JOIN users ON users.id = sessions.userId
    WHERE sessions.tokenHash = ?
  `).get(getTokenHash(token))
  if (!session) return null
  if (Date.parse(session.expiresAt) <= Date.now()) {
    db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(getTokenHash(token))
    return null
  }
  return toPublicUser(session)
}

export const createSession = (userId, token, expiresAt) => {
  const createdAt = new Date().toISOString()
  db.prepare(
    'INSERT INTO sessions (tokenHash, userId, createdAt, expiresAt) VALUES (?, ?, ?, ?)',
  ).run(getTokenHash(token), userId, createdAt, expiresAt)
}

export const deleteSession = (token) => {
  db.prepare('DELETE FROM sessions WHERE tokenHash = ?').run(getTokenHash(token))
}

export const getActionLogs = () => {
  return db.prepare('SELECT * FROM action_logs ORDER BY createdAt DESC').all()
    .map((entry) => ({ ...entry, changes: JSON.parse(entry.changes || '[]') }))
}

export const insertActionLog = ({ id, actorName, actorRole, action, entity, entityId, projectId, details, changes }) => {
  db.prepare(
    'INSERT INTO action_logs (id, actorName, actorRole, action, entity, entityId, projectId, details, changes, createdAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(
    id,
    actorName,
    actorRole,
    action,
    entity,
    entityId ?? '',
    projectId ?? '',
    details ?? '',
    JSON.stringify(Array.isArray(changes) ? changes : []),
    new Date().toISOString(),
  )
}

export const getNotificationsForUser = (userId) => db.prepare(
  'SELECT * FROM notifications WHERE recipientUserId = ? ORDER BY createdAt DESC LIMIT 100',
).all(userId)

export const clearReadNotification = (notificationId, userId) => {
  const result = db.prepare(
    'DELETE FROM notifications WHERE id = ? AND recipientUserId = ? AND readAt IS NOT NULL',
  ).run(notificationId, userId)
  if (result.changes) return 'deleted'
  return db.prepare(
    'SELECT readAt FROM notifications WHERE id = ? AND recipientUserId = ?',
  ).get(notificationId, userId) ? 'unread' : 'not_found'
}

export const getRolePermissions = () => {
  const permissions = {
    admin: { ...defaultRolePermissions.admin },
    qa_engineer: { ...defaultRolePermissions.qa_engineer },
    viewer: { ...defaultRolePermissions.viewer },
  }
  for (const row of db.prepare('SELECT role, action, enabled FROM role_permissions').all()) {
    permissions[row.role][row.action] = Boolean(row.enabled)
  }
  return permissions
}

export const updateRolePermissions = (permissions) => {
  const roles = ['qa_engineer', 'viewer']
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
    throw new TypeError('Permissions must be an object.')
  }
  for (const role of roles) {
    for (const action of permissionActions) {
      if (typeof permissions[role]?.[action] !== 'boolean') {
        throw new TypeError(`The ${role} ${action} permission must be a boolean.`)
      }
    }
  }
  const update = db.transaction(() => {
    const statement = db.prepare(
      'UPDATE role_permissions SET enabled = ? WHERE role = ? AND action = ?',
    )
    for (const role of roles) {
      for (const action of permissionActions) {
        statement.run(Number(permissions[role][action]), role, action)
      }
    }
  })
  update()
  return getRolePermissions()
}

export const getFeaturePermissions = () => {
  const permissions = createDefaultFeaturePermissions(getRolePermissions())
  for (const row of db.prepare('SELECT role, feature, action, enabled FROM feature_role_permissions').all()) {
    if (permissions[row.role]?.[row.feature] && !(row.role === 'viewer' && row.action !== 'view')) {
      permissions[row.role][row.feature][row.action] = Boolean(row.enabled)
    }
  }
  return permissions
}

export const roleHasFeaturePermission = (role, feature, action) => {
  if (role === 'admin') return true
  if (!featurePermissionRoles.includes(role)) return false
  if (role === 'viewer' && action !== 'view') return false
  if (accessControlFeatures.find((item) => item.key === feature)?.adminOnly) return false
  if (accessControlFeatures.find((item) => item.key === feature)?.actions.find((item) => item.key === action)?.adminOnly) return false
  return Boolean(db.prepare(`
    SELECT enabled FROM feature_role_permissions
    WHERE role = ? AND feature = ? AND action = ?
  `).get(role, feature, action)?.enabled)
}

export const roleHasAnyFeaturePermission = (role, checks) => (
  role === 'admin'
  || checks.some(({ feature, action }) => roleHasFeaturePermission(role, feature, action))
)

export const updateFeaturePermissions = (permissions) => {
  if (!permissions || typeof permissions !== 'object' || Array.isArray(permissions)) {
    throw new TypeError('Feature permissions must be an object.')
  }
  for (const role of featurePermissionRoles) {
    for (const feature of accessControlFeatures) {
      for (const action of feature.actions) {
        const enabled = permissions[role]?.[feature.key]?.[action.key]
        if (typeof enabled !== 'boolean') {
          throw new TypeError(`The ${role} ${feature.key} ${action.key} permission must be a boolean.`)
        }
        if ((feature.adminOnly || action.adminOnly) && enabled) {
          throw new TypeError(`${feature.label} ${action.label} is Admin-only.`)
        }
        if (role === 'viewer' && action.key !== 'view' && enabled) {
          throw new TypeError('Viewers may only be granted view permission.')
        }
      }
    }
  }
  const update = db.transaction(() => {
    const statement = db.prepare(`
      INSERT INTO feature_role_permissions (role, feature, action, enabled)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(role, feature, action) DO UPDATE SET enabled = excluded.enabled
    `)
    for (const role of featurePermissionRoles) {
      for (const feature of accessControlFeatures) {
        for (const action of feature.actions) {
          statement.run(role, feature.key, action.key, Number(permissions[role][feature.key][action.key]))
        }
      }
    }
  })
  update()
  return getFeaturePermissions()
}

export const insertNotification = ({ id, recipientUserId, projectId, entityId, message }) => {
  db.prepare(
    'INSERT INTO notifications (id, recipientUserId, projectId, entityId, message, createdAt) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(id, recipientUserId, projectId ?? '', entityId ?? '', message, new Date().toISOString())
}

const getAutomationVersionById = (versionId) => db.prepare(`
  SELECT
    v.*,
    s.createdByName AS scriptCreatedByName,
    s.createdAt AS scriptCreatedAt
  FROM automation_script_versions v
  JOIN automation_scripts s ON s.id = v.scriptId
  WHERE v.id = ?
`).get(versionId)

const insertAutomationScriptEvent = (versionId, actor, action, comment = '') => {
  db.prepare(`
    INSERT INTO automation_script_events
      (id, versionId, actorId, actorName, actorRole, action, comment, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomBytes(16).toString('hex'),
    versionId,
    actor.id,
    actor.name,
    actor.role,
    action,
    comment,
    new Date().toISOString(),
  )
  const version = getAutomationVersionById(versionId)
  insertActionLog({
    id: randomBytes(16).toString('hex'),
    actorName: actor.name,
    actorRole: actor.role,
    action: action.toLowerCase().replaceAll(' ', '_'),
    entity: 'automation-library',
    entityId: version.scriptId,
    details: `${action}: ${version.title} v${version.versionNumber}${comment ? ` · ${comment}` : ''}`,
  })
}

export const getAutomationScripts = (role, userId) => db.prepare(`
  SELECT
    v.*,
    s.createdByName AS scriptCreatedByName,
    s.createdAt AS scriptCreatedAt
  FROM automation_script_versions v
  JOIN automation_scripts s ON s.id = v.scriptId
  WHERE (
    ? = 'admin'
    OR v.status = 'Approved'
    OR (? = 'qa_engineer' AND v.status = 'Deprecated')
    OR (? = 'qa_engineer' AND v.createdById = ?)
  )
  ORDER BY lower(v.title), v.versionNumber DESC
`).all(role, role, role, userId)

export const createAutomationScript = ({ scriptId, versionId, actor, fields }) => {
  const createdAt = new Date().toISOString()
  const create = db.transaction(() => {
    db.prepare(`
      INSERT INTO automation_scripts (id, createdById, createdByName, createdAt)
      VALUES (?, ?, ?, ?)
    `).run(scriptId, actor.id, actor.name, createdAt)
    db.prepare(`
      INSERT INTO automation_script_versions
        (id, scriptId, versionNumber, title, category, description, language, code, usageExample,
         status, createdById, createdByName, createdAt)
      VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?)
    `).run(
      versionId,
      scriptId,
      fields.title,
      fields.category,
      fields.description,
      fields.language,
      fields.code,
      fields.usageExample,
      actor.id,
      actor.name,
      createdAt,
    )
    insertAutomationScriptEvent(versionId, actor, 'Created draft')
  })
  create()
  return getAutomationVersionById(versionId)
}

export const createAutomationScriptVersion = ({ scriptId, versionId, actor }) => {
  const create = db.transaction(() => {
    const latest = db.prepare(`
      SELECT * FROM automation_script_versions
      WHERE scriptId = ?
      ORDER BY versionNumber DESC
      LIMIT 1
    `).get(scriptId)
    if (!latest) return { status: 'not_found' }
    if (['Draft', 'In Review'].includes(latest.status)) return { status: 'draft_exists' }

    const createdAt = new Date().toISOString()
    db.prepare(`
      INSERT INTO automation_script_versions
        (id, scriptId, versionNumber, title, category, description, language, code, usageExample,
         status, createdById, createdByName, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', ?, ?, ?)
    `).run(
      versionId,
      scriptId,
      latest.versionNumber + 1,
      latest.title,
      latest.category,
      latest.description,
      latest.language,
      latest.code,
      latest.usageExample,
      actor.id,
      actor.name,
      createdAt,
    )
    insertAutomationScriptEvent(versionId, actor, 'Created new draft version')
    return { status: 'created' }
  })
  const result = create()
  return result.status === 'created'
    ? { status: result.status, version: getAutomationVersionById(versionId) }
    : result
}

export const updateAutomationScriptDraft = ({ versionId, actor, fields }) => {
  const version = getAutomationVersionById(versionId)
  if (!version) return { status: 'not_found' }
  if (version.status !== 'Draft') return { status: 'locked' }
  if (version.createdById !== actor.id && actor.role !== 'admin') return { status: 'forbidden' }

  db.prepare(`
    UPDATE automation_script_versions
    SET title = ?, category = ?, description = ?, language = ?, code = ?, usageExample = ?
    WHERE id = ? AND status = 'Draft'
  `).run(
    fields.title,
    fields.category,
    fields.description,
    fields.language,
    fields.code,
    fields.usageExample,
    versionId,
  )
  insertAutomationScriptEvent(versionId, actor, 'Updated draft')
  return { status: 'updated', version: getAutomationVersionById(versionId) }
}

export const submitAutomationScriptForReview = ({ versionId, actor }) => {
  const version = getAutomationVersionById(versionId)
  if (!version) return { status: 'not_found' }
  if (version.status !== 'Draft') return { status: 'locked' }
  if (version.createdById !== actor.id && actor.role !== 'admin') return { status: 'forbidden' }

  const submittedAt = new Date().toISOString()
  db.prepare(`
    UPDATE automation_script_versions
    SET status = 'In Review', submittedById = ?, submittedByName = ?, submittedAt = ?,
        reviewedById = NULL, reviewedByName = NULL, reviewedAt = NULL,
        approvedById = NULL, approvedByName = NULL, approvedAt = NULL,
        reviewComment = ''
    WHERE id = ? AND status = 'Draft'
  `).run(actor.id, actor.name, submittedAt, versionId)
  insertAutomationScriptEvent(versionId, actor, 'Submitted for review')
  return { status: 'submitted', version: getAutomationVersionById(versionId) }
}

export const reviewAutomationScript = ({ versionId, actor, decision, comment }) => {
  const version = getAutomationVersionById(versionId)
  if (!version) return { status: 'not_found' }
  if (version.status !== 'In Review') return { status: 'locked' }
  if (decision === 'approve' && actor.role !== 'admin' && version.createdById === actor.id) {
    return { status: 'self_approval' }
  }

  const reviewedAt = new Date().toISOString()
  const approve = decision === 'approve'
  db.prepare(`
    UPDATE automation_script_versions
    SET status = ?, reviewedById = ?, reviewedByName = ?, reviewedAt = ?, reviewComment = ?,
        approvedById = ?, approvedByName = ?, approvedAt = ?
    WHERE id = ? AND status = 'In Review'
  `).run(
    approve ? 'Approved' : 'Draft',
    actor.id,
    actor.name,
    reviewedAt,
    comment,
    approve ? actor.id : null,
    approve ? actor.name : null,
    approve ? reviewedAt : null,
    versionId,
  )
  insertAutomationScriptEvent(
    versionId,
    actor,
    approve ? 'Approved' : 'Changes requested',
    comment,
  )
  return { status: approve ? 'approved' : 'changes_requested', version: getAutomationVersionById(versionId) }
}

export const deprecateAutomationScript = ({ versionId, actor, comment }) => {
  const version = getAutomationVersionById(versionId)
  if (!version) return { status: 'not_found' }
  if (version.status !== 'Approved') return { status: 'locked' }

  const deprecatedAt = new Date().toISOString()
  db.prepare(`
    UPDATE automation_script_versions
    SET status = 'Deprecated', deprecatedById = ?, deprecatedByName = ?, deprecatedAt = ?
    WHERE id = ? AND status = 'Approved'
  `).run(actor.id, actor.name, deprecatedAt, versionId)
  insertAutomationScriptEvent(versionId, actor, 'Deprecated', comment)
  return { status: 'deprecated', version: getAutomationVersionById(versionId) }
}

export const getAutomationScriptEvents = (versionId) => db.prepare(`
  SELECT id, versionId, actorName, actorRole, action, comment, createdAt
  FROM automation_script_events
  WHERE versionId = ?
  ORDER BY createdAt DESC, rowid DESC
`).all(versionId)

const getAutomationRepositoryEntryById = (projectId, entryId) => db.prepare(`
  SELECT * FROM automation_repo_entries WHERE projectId = ? AND id = ?
`).get(projectId, entryId)

const getAutomationRepositoryVersionById = (versionId) => db.prepare(`
  SELECT v.*, e.projectId, e.path, e.name AS fileName
  FROM automation_repo_file_versions v
  JOIN automation_repo_entries e ON e.id = v.entryId
  WHERE v.id = ?
`).get(versionId)

const isAutomationRepositoryProjectArchived = (projectId) => Boolean(
  db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId)?.archived,
)

const insertAutomationRepositoryEvent = (versionId, actor, action, comment = '') => {
  db.prepare(`
    INSERT INTO automation_repo_file_events
      (id, versionId, actorId, actorName, actorRole, action, comment, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    randomBytes(16).toString('hex'),
    versionId,
    actor.id,
    actor.name,
    actor.role,
    action,
    comment,
    new Date().toISOString(),
  )
  const version = getAutomationRepositoryVersionById(versionId)
  insertActionLog({
    id: randomBytes(16).toString('hex'),
    actorName: actor.name,
    actorRole: actor.role,
    action: action.toLowerCase().replaceAll(' ', '_'),
    entity: 'automation-repository',
    entityId: version.entryId,
    projectId: version.projectId,
    details: `${action}: ${version.path} v${version.versionNumber}${comment ? ` · ${comment}` : ''}`,
  })
}

const mapAutomationRepositoryVersion = (version) => {
  if (!version) return null
  const {
    content,
    contentHash,
    projectId,
    path: filePath,
    fileName,
    ...metadata
  } = version
  return { ...metadata, content, contentHash, projectId, path: filePath, fileName }
}

export const getAutomationRepositoryEntries = (projectId, role, userId) => {
  const entries = db.prepare(`
    WITH visible_versions AS (
      SELECT
        v.*,
        ROW_NUMBER() OVER (PARTITION BY v.entryId ORDER BY v.versionNumber DESC) AS versionRank
      FROM automation_repo_file_versions v
      WHERE (
        ? = 'admin'
        OR v.status = 'Approved'
        OR (? = 'qa_engineer' AND v.status = 'Deprecated')
        OR (? = 'qa_engineer' AND v.status = 'Draft')
        OR (? = 'qa_engineer' AND v.status = 'In Review')
        OR (? = 'viewer' AND v.status = 'Draft' AND v.createdById = ?)
      )
    )
    SELECT
      e.id, e.projectId, e.parentId, e.name, e.path, e.entryType,
      e.createdById, e.createdByName, e.createdAt, e.updatedAt,
      EXISTS (SELECT 1 FROM automation_repo_entries child WHERE child.parentId = e.id) AS hasChildren,
      EXISTS (SELECT 1 FROM automation_repo_file_versions ownVersion WHERE ownVersion.entryId = e.id) AS hasVersions,
      EXISTS (
        SELECT 1 FROM automation_repo_file_versions protectedVersion
        WHERE protectedVersion.entryId = e.id AND protectedVersion.status != 'Draft'
      ) AS hasProtectedVersions,
      v.id AS latestVersionId,
      v.versionNumber AS latestVersionNumber,
      v.status AS latestVersionStatus,
      v.language AS latestVersionLanguage,
      v.createdById AS latestVersionCreatedById,
      v.createdByName AS latestVersionCreatedByName,
      v.createdAt AS latestVersionCreatedAt,
      v.submittedByName AS latestVersionSubmittedByName,
      v.submittedAt AS latestVersionSubmittedAt,
      v.reviewComment AS latestVersionReviewComment
    FROM automation_repo_entries e
    LEFT JOIN visible_versions v ON v.entryId = e.id AND v.versionRank = 1
    WHERE e.projectId = ?
    ORDER BY lower(e.path), e.entryType DESC
  `).all(role, role, role, role, role, userId, projectId)

  const entriesById = new Map(entries.map((entry) => [entry.id, entry]))
  const visibleFolderIds = new Set()
  for (const entry of entries) {
    if (entry.entryType !== 'file' || !entry.latestVersionId) continue
    let parentId = entry.parentId
    while (parentId) {
      visibleFolderIds.add(parentId)
      parentId = entriesById.get(parentId)?.parentId || null
    }
  }
  return entries.filter((entry) => {
    if (entry.entryType === 'file') return Boolean(entry.latestVersionId)
    return role === 'admin'
      || role === 'qa_engineer'
      || visibleFolderIds.has(entry.id)
  }).map((entry) => ({
    id: entry.id,
    projectId: entry.projectId,
    parentId: entry.parentId,
    name: entry.name,
    path: entry.path,
    type: entry.entryType,
    createdById: entry.createdById,
    createdByName: entry.createdByName,
    createdAt: entry.createdAt,
    updatedAt: entry.updatedAt,
    canRename: roleHasFeaturePermission(
      role,
      'automation_library',
      entry.entryType === 'folder' ? 'rename_folder' : 'edit_file',
    ),
    canDelete: roleHasFeaturePermission(
      role,
      'automation_library',
      entry.entryType === 'folder' ? 'delete_folder' : 'delete_file',
    ),
    latestVersion: entry.latestVersionId ? {
      id: entry.latestVersionId,
      versionNumber: entry.latestVersionNumber,
      status: entry.latestVersionStatus,
      language: entry.latestVersionLanguage,
      createdById: entry.latestVersionCreatedById,
      createdByName: entry.latestVersionCreatedByName,
      createdAt: entry.latestVersionCreatedAt,
      submittedByName: entry.latestVersionSubmittedByName,
      submittedAt: entry.latestVersionSubmittedAt,
      reviewComment: entry.latestVersionReviewComment,
    } : null,
  }))
}

export const getAutomationRepositoryEntry = (projectId, entryId) => getAutomationRepositoryEntryById(projectId, entryId)

export const deleteAutomationRepositoryEntry = ({ projectId, entryId, actor }) => {
  const remove = db.transaction(() => {
    const project = db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId)
    if (!project) return { status: 'project_not_found' }
    if (project.archived) return { status: 'archived' }

    const entry = getAutomationRepositoryEntryById(projectId, entryId)
    if (!entry) return { status: 'not_found' }
    if (!roleHasFeaturePermission(
      actor.role,
      'automation_library',
      entry.entryType === 'folder' ? 'delete_folder' : 'delete_file',
    )) return { status: 'forbidden' }

    const subtree = db.prepare(`
      WITH RECURSIVE descendants(id, parentId, entryType) AS (
        SELECT id, parentId, entryType
        FROM automation_repo_entries
        WHERE projectId = ? AND id = ?
        UNION ALL
        SELECT child.id, child.parentId, child.entryType
        FROM automation_repo_entries child
        JOIN descendants parent ON child.parentId = parent.id
        WHERE child.projectId = ?
      )
      SELECT id, parentId, entryType FROM descendants
    `).all(projectId, entryId, projectId)
    const deletedVersions = db.prepare(`
      WITH RECURSIVE descendants(id, parentId) AS (
        SELECT id, parentId
        FROM automation_repo_entries
        WHERE projectId = ? AND id = ?
        UNION ALL
        SELECT child.id, child.parentId
        FROM automation_repo_entries child
        JOIN descendants parent ON child.parentId = parent.id
        WHERE child.projectId = ?
      )
      SELECT COUNT(*) AS count
      FROM automation_repo_file_versions version
      JOIN descendants ON descendants.id = version.entryId
    `).get(projectId, entryId, projectId).count
    db.prepare('DELETE FROM automation_repo_entries WHERE projectId = ? AND id = ?').run(projectId, entryId)
    return {
      status: 'deleted',
      name: entry.name,
      path: entry.path,
      type: entry.entryType,
      deletedEntries: subtree.length,
      deletedFiles: subtree.filter((item) => item.entryType === 'file').length,
      deletedVersions,
    }
  })

  return remove()
}

export const renameAutomationRepositoryEntry = ({ projectId, entryId, name, actor }) => {
  const rename = db.transaction(() => {
    const project = db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId)
    if (!project) return { status: 'project_not_found' }
    if (project.archived) return { status: 'archived' }

    const entry = getAutomationRepositoryEntryById(projectId, entryId)
    if (!entry) return { status: 'not_found' }
    if (!roleHasFeaturePermission(
      actor.role,
      'automation_library',
      entry.entryType === 'folder' ? 'rename_folder' : 'edit_file',
    )) return { status: 'forbidden' }
    if (typeof name !== 'string' || !name.trim() || name.trim().length > 120 || name !== name.trim()
      || name === '.' || name === '..' || name.includes('/') || name.includes('\\') || hasControlCharacters(name)) {
      return { status: 'invalid_name' }
    }

    const parentPath = entry.parentId
      ? getAutomationRepositoryEntryById(projectId, entry.parentId)?.path || ''
      : ''
    const rootPath = parentPath ? `${parentPath}/${name}` : name
    const rows = entry.entryType === 'folder'
      ? db.prepare(`
        WITH RECURSIVE descendants(id, parentId, name, path) AS (
          SELECT id, parentId, name, path FROM automation_repo_entries WHERE id = ?
          UNION ALL
          SELECT child.id, child.parentId, child.name, child.path
          FROM automation_repo_entries child
          JOIN descendants parent ON child.parentId = parent.id
        )
        SELECT id, parentId, name, path FROM descendants
      `).all(entryId)
      : [{ id: entry.id, parentId: entry.parentId, name: entry.name, path: entry.path }]
    const affectedIds = new Set(rows.map((row) => row.id))
    const pathsById = new Map()
    const targets = rows
      .sort((left, right) => left.path.length - right.path.length)
      .map((row) => {
        const path = row.id === entryId
          ? rootPath
          : `${pathsById.get(row.parentId)}/${row.name}`
        pathsById.set(row.id, path)
        return { ...row, nextPath: path }
      })

    for (const target of targets) {
      const duplicate = db.prepare(`
        SELECT id FROM automation_repo_entries
        WHERE projectId = ? AND path = ? AND id != ?
      `).get(projectId, target.nextPath, target.id)
      if (duplicate && !affectedIds.has(duplicate.id)) return { status: 'duplicate' }
      if (duplicate) return { status: 'duplicate' }
    }

    const updatedAt = new Date().toISOString()
    for (const target of targets) {
      db.prepare(`
        UPDATE automation_repo_entries
        SET name = ?, path = ?, updatedAt = ?
        WHERE projectId = ? AND id = ?
      `).run(target.id === entryId ? name : target.name, target.nextPath, updatedAt, projectId, target.id)
    }
    return { status: 'renamed', name, path: rootPath, type: entry.entryType }
  })

  return rename()
}

export const createAutomationRepositoryEntry = ({
  projectId,
  entryId,
  versionId,
  parentId,
  name,
  type,
  content,
  language,
  purpose,
  target,
  prerequisites,
  supportedEnvironments,
  actor,
}) => {
  const create = db.transaction(() => {
    const project = db.prepare('SELECT archived FROM projects WHERE id = ?').get(projectId)
    if (!project) return { status: 'project_not_found' }
    if (project.archived) return { status: 'archived' }
    if (!roleHasFeaturePermission(
      actor.role,
      'automation_library',
      type === 'folder' ? 'create_folder' : 'create_file',
    )) return { status: 'forbidden' }

    let parent = null
    if (parentId) {
      parent = getAutomationRepositoryEntryById(projectId, parentId)
      if (!parent) return { status: 'parent_not_found' }
      if (parent.entryType !== 'folder') return { status: 'parent_not_folder' }
    }

    const filePath = parent ? `${parent.path}/${name}` : name
    if (db.prepare('SELECT id FROM automation_repo_entries WHERE projectId = ? AND path = ?').get(projectId, filePath)) {
      return { status: 'duplicate' }
    }

    const createdAt = new Date().toISOString()
    db.prepare(`
      INSERT INTO automation_repo_entries
        (id, projectId, parentId, name, path, entryType, createdById, createdByName, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(entryId, projectId, parentId || null, name, filePath, type, actor.id, actor.name, createdAt, createdAt)

    if (type === 'file') {
      const contentHash = createHash('sha256').update(content).digest('hex')
      db.prepare(`
        INSERT INTO automation_repo_file_versions
          (id, entryId, versionNumber, content, contentHash, language, purpose, target, prerequisites,
           supportedEnvironments, status, revision, createdById, createdByName, createdAt, updatedAt)
        VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'Draft', 1, ?, ?, ?, ?)
      `).run(
        versionId,
        entryId,
        content,
        contentHash,
        language,
        purpose,
        target,
        prerequisites,
        supportedEnvironments,
        actor.id,
        actor.name,
        createdAt,
        createdAt,
      )
      insertAutomationRepositoryEvent(versionId, actor, 'Created draft')
    }

    return {
      status: 'created',
      entry: getAutomationRepositoryEntryById(projectId, entryId),
      version: type === 'file' ? getAutomationRepositoryVersionById(versionId) : null,
    }
  })

  return create()
}

export const getAutomationRepositoryTemplates = (projectId) => {
  const entries = db.prepare(`
    SELECT e.id, e.projectId, e.parentId, e.name, e.path, e.entryType,
           e.createdById, e.createdByName, e.createdAt, e.updatedAt,
           v.id AS latestApprovedVersionId, v.versionNumber, v.language,
           v.purpose, v.target, v.prerequisites, v.supportedEnvironments
    FROM automation_repo_entries e
    LEFT JOIN automation_repo_file_versions v
      ON v.entryId = e.id
      AND v.status = 'Approved'
      AND NOT EXISTS (
        SELECT 1 FROM automation_repo_file_versions newer
        WHERE newer.entryId = v.entryId
          AND newer.versionNumber > v.versionNumber
          AND newer.status IN ('Approved', 'Deprecated')
      )
    WHERE e.projectId = ?
    ORDER BY lower(e.path), e.entryType DESC
  `).all(projectId)
  const entriesById = new Map(entries.map((entry) => [entry.id, entry]))
  const visibleFolderIds = new Set()
  for (const entry of entries) {
    if (entry.entryType !== 'file' || !entry.latestApprovedVersionId) continue
    let parentId = entry.parentId
    while (parentId) {
      visibleFolderIds.add(parentId)
      parentId = entriesById.get(parentId)?.parentId || null
    }
  }
  return entries.filter((entry) => (
    (entry.entryType === 'file' && entry.latestApprovedVersionId)
    || (entry.entryType === 'folder' && visibleFolderIds.has(entry.id))
  )).map((entry) => ({
    id: entry.id,
    projectId: entry.projectId,
    parentId: entry.parentId,
    name: entry.name,
    path: entry.path,
    type: entry.entryType,
    latestApprovedVersionId: entry.latestApprovedVersionId || null,
    versionNumber: entry.versionNumber || null,
    language: entry.language || null,
    purpose: entry.purpose || '',
    target: entry.target || '',
    prerequisites: entry.prerequisites || '',
    supportedEnvironments: entry.supportedEnvironments || '',
  }))
}

export const getAutomationRepositoryApprovedFiles = (projectId) => db.prepare(`
  SELECT e.path, v.content, v.language, v.versionNumber,
         v.purpose, v.target, v.prerequisites, v.supportedEnvironments
  FROM automation_repo_entries e
  JOIN automation_repo_file_versions v
    ON v.entryId = e.id
    AND v.status = 'Approved'
    AND NOT EXISTS (
      SELECT 1 FROM automation_repo_file_versions newer
      WHERE newer.entryId = v.entryId
        AND newer.versionNumber > v.versionNumber
        AND newer.status IN ('Approved', 'Deprecated')
    )
  WHERE e.projectId = ? AND e.entryType = 'file'
  ORDER BY lower(e.path)
`).all(projectId)

export const copyAutomationRepositoryTemplate = ({
  sourceProjectId,
  sourceEntryId,
  targetProjectId,
  targetParentId,
  actor,
}) => {
  const copy = db.transaction(() => {
    const targetProject = db.prepare('SELECT archived FROM projects WHERE id = ?').get(targetProjectId)
    if (!targetProject) return { status: 'target_not_found' }
    if (targetProject.archived) return { status: 'archived' }
    const sourceProject = db.prepare('SELECT archived FROM projects WHERE id = ?').get(sourceProjectId)
    if (!sourceProject) return { status: 'source_not_found' }
    if (sourceProject.archived) return { status: 'source_archived' }

    const selected = db.prepare(`
      SELECT * FROM automation_repo_entries
      WHERE projectId = ? AND id = ?
    `).get(sourceProjectId, sourceEntryId)
    if (!selected) return { status: 'template_not_found' }
    let targetParent = null
    if (targetParentId) {
      targetParent = db.prepare(`
        SELECT * FROM automation_repo_entries
        WHERE projectId = ? AND id = ? AND entryType = 'folder'
      `).get(targetProjectId, targetParentId)
      if (!targetParent) return { status: 'target_parent_not_found' }
    }

    const sourceEntries = db.prepare(`
      SELECT e.*
      FROM automation_repo_entries e
      WHERE e.projectId = ?
        AND (
          e.id = ?
          OR EXISTS (
            WITH RECURSIVE descendants(id) AS (
              SELECT id FROM automation_repo_entries WHERE id = ?
              UNION ALL
              SELECT child.id FROM automation_repo_entries child
              JOIN descendants parent ON child.parentId = parent.id
              WHERE child.projectId = ?
            )
            SELECT 1 FROM descendants WHERE id = e.id
          )
        )
      ORDER BY length(e.path), lower(e.path)
    `).all(sourceProjectId, sourceEntryId, sourceEntryId, sourceProjectId)
    const approvedVersions = db.prepare(`
      SELECT v.*
      FROM automation_repo_file_versions v
      JOIN automation_repo_entries e ON e.id = v.entryId
      WHERE e.projectId = ? AND v.status = 'Approved'
        AND NOT EXISTS (
          SELECT 1 FROM automation_repo_file_versions newer
          WHERE newer.entryId = v.entryId
            AND newer.versionNumber > v.versionNumber
            AND newer.status IN ('Approved', 'Deprecated')
        )
    `).all(sourceProjectId)
    const versionsByEntryId = new Map(approvedVersions.map((version) => [version.entryId, version]))
    const selectedHasApprovedFiles = sourceEntries.some((entry) => (
      entry.entryType === 'file' && versionsByEntryId.has(entry.id)
    ))
    if (!selectedHasApprovedFiles) return { status: 'no_approved_files' }

    const copiedSourceEntries = sourceEntries.filter((entry) => (
      entry.entryType === 'folder' || versionsByEntryId.has(entry.id)
    ))
    const sourceIds = new Set(copiedSourceEntries.map((entry) => entry.id))
    const targetPathsBySourceId = new Map()
    const targetParentIdsBySourceId = new Map()
    const imported = []
    for (const entry of copiedSourceEntries) {
      const isRoot = entry.id === selected.id
      const parentId = isRoot
        ? (targetParent?.id || null)
        : targetParentIdsBySourceId.get(entry.parentId)
      if (!isRoot && entry.parentId && !sourceIds.has(entry.parentId)) continue
      const parentPath = isRoot
        ? (targetParent?.path || '')
        : (targetPathsBySourceId.get(entry.parentId) || '')
      const targetPath = parentPath ? `${parentPath}/${entry.name}` : entry.name
      if (db.prepare('SELECT 1 FROM automation_repo_entries WHERE projectId = ? AND path = ?').get(targetProjectId, targetPath)) {
        return { status: 'duplicate', path: targetPath }
      }
      const copiedEntry = {
        id: randomBytes(16).toString('hex'),
        sourceId: entry.id,
        parentId,
        name: entry.name,
        path: targetPath,
        entryType: entry.entryType,
        version: versionsByEntryId.get(entry.id) || null,
      }
      targetPathsBySourceId.set(entry.id, targetPath)
      targetParentIdsBySourceId.set(entry.id, copiedEntry.id)
      imported.push(copiedEntry)
    }

    const createdAt = new Date().toISOString()
    for (const entry of imported) {
      db.prepare(`
        INSERT INTO automation_repo_entries
          (id, projectId, parentId, name, path, entryType, createdById, createdByName, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        entry.id,
        targetProjectId,
        entry.parentId,
        entry.name,
        entry.path,
        entry.entryType,
        actor.id,
        actor.name,
        createdAt,
        createdAt,
      )
      if (entry.entryType !== 'file') continue
      const version = entry.version
      const versionId = randomBytes(16).toString('hex')
      const contentHash = createHash('sha256').update(version.content).digest('hex')
      db.prepare(`
        INSERT INTO automation_repo_file_versions
          (id, entryId, versionNumber, content, contentHash, language, purpose, target,
           prerequisites, supportedEnvironments, status, revision, createdById, createdByName,
           createdAt, updatedAt)
        VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, ?, 'Draft', 1, ?, ?, ?, ?)
      `).run(
        versionId,
        entry.id,
        version.content,
        contentHash,
        version.language,
        version.purpose,
        version.target,
        version.prerequisites,
        version.supportedEnvironments,
        actor.id,
        actor.name,
        createdAt,
        createdAt,
      )
      insertAutomationRepositoryEvent(versionId, actor, `Copied from approved ${entry.path} (v${version.versionNumber})`)
    }
    return {
      status: 'copied',
      folderCount: imported.filter((entry) => entry.entryType === 'folder').length,
      fileCount: imported.filter((entry) => entry.entryType === 'file').length,
    }
  })
  return copy()
}

export const getAutomationRepositoryEntryVersions = (entryId, role, userId) => db.prepare(`
  SELECT
    id, entryId, versionNumber, contentHash, language, purpose, target,
    prerequisites, supportedEnvironments, status, revision,
    createdById, createdByName, createdAt, updatedAt,
    submittedByName, submittedAt, reviewedByName, reviewedAt, reviewComment,
    approvedByName, approvedAt, deprecatedByName, deprecatedAt
  FROM automation_repo_file_versions
  WHERE entryId = ?
    AND (
      ? = 'admin'
      OR status = 'Approved'
      OR (? = 'qa_engineer' AND status = 'Deprecated')
      OR (? = 'qa_engineer' AND status = 'Draft')
      OR (? = 'qa_engineer' AND status = 'In Review')
      OR (? = 'viewer' AND status = 'Draft' AND createdById = ?)
    )
  ORDER BY versionNumber DESC
`).all(entryId, role, role, role, role, role, userId)

export const getAutomationRepositoryVersion = (versionId, role, userId) => {
  const version = getAutomationRepositoryVersionById(versionId)
  if (!version) return null
  const visible = role === 'admin'
    || version.status === 'Approved'
    || (role === 'qa_engineer' && version.status === 'Deprecated')
    || (role === 'qa_engineer' && version.status === 'Draft')
    || (role === 'qa_engineer' && version.status === 'In Review')
    || (role === 'viewer' && version.status === 'Draft' && version.createdById === userId)
  return visible ? mapAutomationRepositoryVersion(version) : null
}

export const createAutomationRepositoryVersion = ({ entryId, versionId, actor, baseVersionId = '' }) => {
  const create = db.transaction(() => {
    const entry = db.prepare(`
      SELECT e.*, p.archived
      FROM automation_repo_entries e
      JOIN projects p ON p.id = e.projectId
      WHERE e.id = ? AND e.entryType = 'file'
    `).get(entryId)
    if (!entry) return { status: 'not_found' }
    if (entry.archived) return { status: 'archived' }
    if (!roleHasFeaturePermission(actor.role, 'automation_library', 'edit_file')) return { status: 'forbidden' }

    const latest = db.prepare(`
      SELECT * FROM automation_repo_file_versions
      WHERE entryId = ?
      ORDER BY versionNumber DESC
      LIMIT 1
    `).get(entryId)
    if (!latest) return { status: 'not_found' }
    if (['Draft', 'In Review'].includes(latest.status)) return { status: 'draft_exists' }
    const source = baseVersionId
      ? db.prepare('SELECT * FROM automation_repo_file_versions WHERE id = ? AND entryId = ?').get(baseVersionId, entryId)
      : latest
    if (!source || !['Approved', 'Deprecated'].includes(source.status)) return { status: 'invalid_base' }

    const createdAt = new Date().toISOString()
    const contentHash = createHash('sha256').update(source.content).digest('hex')
    db.prepare(`
      INSERT INTO automation_repo_file_versions
        (id, entryId, versionNumber, content, contentHash, language, purpose, target, prerequisites,
         supportedEnvironments, status, revision, createdById, createdByName, createdAt, updatedAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Draft', 1, ?, ?, ?, ?)
    `).run(
      versionId,
      entryId,
      latest.versionNumber + 1,
      source.content,
      contentHash,
      source.language,
      source.purpose,
      source.target,
      source.prerequisites,
      source.supportedEnvironments,
      actor.id,
      actor.name,
      createdAt,
      createdAt,
    )
    insertAutomationRepositoryEvent(versionId, actor, `Created draft from v${source.versionNumber}`)
    return { status: 'created', version: mapAutomationRepositoryVersion(getAutomationRepositoryVersionById(versionId)) }
  })

  return create()
}

export const updateAutomationRepositoryDraft = ({
  versionId,
  actor,
  content,
  language,
  purpose,
  target,
  prerequisites,
  supportedEnvironments,
  expectedRevision,
}) => {
  const update = db.transaction(() => {
    const version = getAutomationRepositoryVersionById(versionId)
    if (!version) return { status: 'not_found' }
    if (isAutomationRepositoryProjectArchived(version.projectId)) return { status: 'archived' }
    if (version.status !== 'Draft') return { status: 'locked' }
    if (!roleHasFeaturePermission(actor.role, 'automation_library', 'edit_file')) return { status: 'forbidden' }
    if (actor.role === 'viewer' && version.createdById !== actor.id) return { status: 'forbidden' }
    if (version.revision !== expectedRevision) return { status: 'conflict' }

    const updatedAt = new Date().toISOString()
    const contentHash = createHash('sha256').update(content).digest('hex')
    const result = db.prepare(`
      UPDATE automation_repo_file_versions
      SET content = ?, contentHash = ?, language = ?, purpose = ?, target = ?,
          prerequisites = ?, supportedEnvironments = ?, revision = revision + 1, updatedAt = ?
      WHERE id = ? AND status = 'Draft' AND revision = ?
    `).run(
      content,
      contentHash,
      language,
      purpose,
      target,
      prerequisites,
      supportedEnvironments,
      updatedAt,
      versionId,
      expectedRevision,
    )
    if (!result.changes) return { status: 'conflict' }
    db.prepare('UPDATE automation_repo_entries SET updatedAt = ? WHERE id = ?').run(updatedAt, version.entryId)
    insertAutomationRepositoryEvent(versionId, actor, 'Updated draft')
    return { status: 'updated', version: mapAutomationRepositoryVersion(getAutomationRepositoryVersionById(versionId)) }
  })
  return update()
}

export const submitAutomationRepositoryVersion = ({ versionId, actor }) => {
  const submit = db.transaction(() => {
    const version = getAutomationRepositoryVersionById(versionId)
    if (!version) return { status: 'not_found' }
    if (isAutomationRepositoryProjectArchived(version.projectId)) return { status: 'archived' }
    if (version.status !== 'Draft') return { status: 'locked' }
    if (!roleHasFeaturePermission(actor.role, 'automation_library', 'submit_for_review')) return { status: 'forbidden' }
    if (actor.role === 'viewer' && version.createdById !== actor.id) return { status: 'forbidden' }
    if (!version.content.trim()) return { status: 'empty' }
    if (
      !version.purpose.trim()
      || !version.target.trim()
      || !version.prerequisites.trim()
      || !version.supportedEnvironments.trim()
    ) return { status: 'metadata_incomplete' }

    const submittedAt = new Date().toISOString()
    db.prepare(`
      UPDATE automation_repo_file_versions
      SET status = 'In Review', submittedById = ?, submittedByName = ?, submittedAt = ?,
          reviewedById = NULL, reviewedByName = NULL, reviewedAt = NULL,
          approvedById = NULL, approvedByName = NULL, approvedAt = NULL,
          reviewComment = ''
      WHERE id = ? AND status = 'Draft'
    `).run(actor.id, actor.name, submittedAt, versionId)
    insertAutomationRepositoryEvent(versionId, actor, 'Submitted for review')
    return { status: 'submitted', version: mapAutomationRepositoryVersion(getAutomationRepositoryVersionById(versionId)) }
  })
  return submit()
}

export const reviewAutomationRepositoryVersion = ({ versionId, actor, decision, comment }) => {
  const review = db.transaction(() => {
    const version = getAutomationRepositoryVersionById(versionId)
    if (!version) return { status: 'not_found' }
    if (isAutomationRepositoryProjectArchived(version.projectId)) return { status: 'archived' }
    if (actor.role !== 'admin') return { status: 'forbidden' }
    if (version.status !== 'In Review') return { status: 'locked' }
    if (!comment.trim()) return { status: 'comment_required' }

    const reviewedAt = new Date().toISOString()
    const approve = decision === 'approve'
    db.prepare(`
      UPDATE automation_repo_file_versions
      SET status = ?, reviewedById = ?, reviewedByName = ?, reviewedAt = ?, reviewComment = ?,
          approvedById = ?, approvedByName = ?, approvedAt = ?
      WHERE id = ? AND status = 'In Review'
    `).run(
      approve ? 'Approved' : 'Draft',
      actor.id,
      actor.name,
      reviewedAt,
      comment,
      approve ? actor.id : null,
      approve ? actor.name : null,
      approve ? reviewedAt : null,
      versionId,
    )
    insertAutomationRepositoryEvent(versionId, actor, approve ? 'Approved' : 'Changes requested', comment)
    return {
      status: approve ? 'approved' : 'changes_requested',
      version: mapAutomationRepositoryVersion(getAutomationRepositoryVersionById(versionId)),
    }
  })
  return review()
}

export const deprecateAutomationRepositoryVersion = ({ versionId, actor, comment }) => {
  const version = getAutomationRepositoryVersionById(versionId)
  if (!version) return { status: 'not_found' }
  if (isAutomationRepositoryProjectArchived(version.projectId)) return { status: 'archived' }
  if (actor.role !== 'admin') return { status: 'forbidden' }
  if (version.status !== 'Approved') return { status: 'locked' }

  const deprecatedAt = new Date().toISOString()
  db.prepare(`
    UPDATE automation_repo_file_versions
    SET status = 'Deprecated', deprecatedById = ?, deprecatedByName = ?, deprecatedAt = ?
    WHERE id = ? AND status = 'Approved'
  `).run(actor.id, actor.name, deprecatedAt, versionId)
  insertAutomationRepositoryEvent(versionId, actor, 'Deprecated', comment)
  return {
    status: 'deprecated',
    version: mapAutomationRepositoryVersion(getAutomationRepositoryVersionById(versionId)),
  }
}

export const getAutomationRepositoryFileEvents = (versionId) => db.prepare(`
  SELECT id, versionId, actorName, actorRole, action, comment, createdAt
  FROM automation_repo_file_events
  WHERE versionId = ?
  ORDER BY createdAt DESC, rowid DESC
`).all(versionId)

export const markNotificationRead = (notificationId, userId) => {
  const result = db.prepare(
    'UPDATE notifications SET readAt = COALESCE(readAt, ?) WHERE id = ? AND recipientUserId = ?',
  ).run(new Date().toISOString(), notificationId, userId)
  return result.changes > 0
}

export const markAllNotificationsRead = (userId) => db.prepare(
  'UPDATE notifications SET readAt = ? WHERE recipientUserId = ? AND readAt IS NULL',
).run(new Date().toISOString(), userId).changes

const ticketKey = (ticketNumber) => `BUG-${ticketNumber}`

const mapTicket = (row) => {
  if (!row) return null
  const links = db.prepare(`
    SELECT id, projectId, requirementId, testCaseId, phase, environment, executionStatus, createdAt
    FROM ticket_test_links WHERE ticketNumber = ? ORDER BY createdAt ASC
  `).all(row.ticketNumber)
  const comments = db.prepare(`
    SELECT ticket_comments.id, ticket_comments.body, ticket_comments.createdAt,
           users.id AS authorId, users.name AS authorName
    FROM ticket_comments JOIN users ON users.id = ticket_comments.authorId
    WHERE ticketNumber = ? ORDER BY ticket_comments.createdAt ASC
  `).all(row.ticketNumber)
  const attachments = db.prepare(`
    SELECT id, fileName, mimeType, byteSize, createdAt
    FROM ticket_attachments WHERE ticketNumber = ? ORDER BY createdAt ASC
  `).all(row.ticketNumber).map((attachment) => ({
    ...attachment,
    url: `/api/tickets/${ticketKey(row.ticketNumber)}/attachments/${attachment.id}`,
  }))
  const watchers = db.prepare(`
    SELECT users.id, users.name, users.username FROM ticket_watchers
    JOIN users ON users.id = ticket_watchers.userId
    WHERE ticketNumber = ? ORDER BY users.name COLLATE NOCASE
  `).all(row.ticketNumber)
  const activity = db.prepare(`
    SELECT ticket_activity.id, ticket_activity.action, ticket_activity.details, ticket_activity.createdAt,
           users.name AS actorName
    FROM ticket_activity LEFT JOIN users ON users.id = ticket_activity.actorId
    WHERE ticketNumber = ? ORDER BY ticket_activity.createdAt DESC
  `).all(row.ticketNumber)
  return {
    ...row,
    id: ticketKey(row.ticketNumber),
    labels: JSON.parse(row.labels || '[]'),
    attachmentLinks: JSON.parse(row.attachmentLinks || '[]'),
    links,
    comments,
    attachments,
    watchers,
    activity,
  }
}

export const getTicketSettings = () => {
  const row = db.prepare('SELECT payload FROM ticket_settings WHERE id = 1').get()
  return JSON.parse(row.payload)
}

export const updateTicketSettings = (settings) => {
  db.prepare('UPDATE ticket_settings SET payload = ? WHERE id = 1').run(JSON.stringify(settings))
  return getTicketSettings()
}

export const getTickets = () => db.prepare(`
  SELECT tickets.*, reporter.name AS reporterName, assignee.name AS assigneeName,
         projects.name AS projectName, projects.archived AS projectArchived
  FROM tickets
  JOIN users AS reporter ON reporter.id = tickets.reporterId
  LEFT JOIN users AS assignee ON assignee.id = tickets.assigneeId
  LEFT JOIN projects ON projects.id = tickets.projectId
  ORDER BY tickets.updatedAt DESC, tickets.ticketNumber DESC
`).all().map(mapTicket)

export const getTicket = (ticketKeyValue) => {
  const match = /^BUG-(\d+)$/i.exec(String(ticketKeyValue ?? ''))
  if (!match) return null
  const row = db.prepare(`
    SELECT tickets.*, reporter.name AS reporterName, assignee.name AS assigneeName,
           projects.name AS projectName, projects.archived AS projectArchived
    FROM tickets
    JOIN users AS reporter ON reporter.id = tickets.reporterId
    LEFT JOIN users AS assignee ON assignee.id = tickets.assigneeId
    LEFT JOIN projects ON projects.id = tickets.projectId
    WHERE tickets.ticketNumber = ?
  `).get(Number(match[1]))
  return mapTicket(row)
}

export const createTicket = (ticket, links, actorId) => {
  const now = new Date().toISOString()
  const create = db.transaction(() => {
    const result = db.prepare(`
      INSERT INTO tickets (
        title, description, ticketType, status, priority, severity, reporterId, assigneeId,
        projectId, dueDate, environment, release, reproductionSteps, expectedResult, actualResult,
        labels, attachmentLinks, createdAt, updatedAt
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      ticket.title, ticket.description, ticket.ticketType, ticket.status, ticket.priority, ticket.severity,
      ticket.reporterId, ticket.assigneeId || null, ticket.projectId, ticket.dueDate, ticket.environment, ticket.release,
      ticket.reproductionSteps, ticket.expectedResult, ticket.actualResult, JSON.stringify(ticket.labels),
      JSON.stringify(ticket.attachmentLinks), now, now,
    )
    const number = Number(result.lastInsertRowid)
    for (const link of links) {
      db.prepare(`
        INSERT OR IGNORE INTO ticket_test_links
          (id, ticketNumber, projectId, requirementId, testCaseId, phase, environment, executionStatus, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(randomBytes(16).toString('hex'), number, link.projectId, link.requirementId, link.testCaseId, link.phase, link.environment, link.executionStatus, now)
    }
    db.prepare(`
      INSERT INTO ticket_activity (id, ticketNumber, actorId, action, details, createdAt)
      VALUES (?, ?, ?, 'created', ?, ?)
    `).run(randomBytes(16).toString('hex'), number, actorId, `Created ${ticketKey(number)}: ${ticket.title}`, now)
    return number
  })
  return getTicket(ticketKey(create()))
}

export const updateTicket = (ticketKeyValue, ticket, actorId, action, details) => {
  const existing = getTicket(ticketKeyValue)
  if (!existing) return null
  const now = new Date().toISOString()
  const number = existing.ticketNumber
  const update = db.transaction(() => {
    db.prepare(`
      UPDATE tickets SET title = ?, description = ?, ticketType = ?, status = ?, priority = ?, severity = ?,
        assigneeId = ?, projectId = ?, dueDate = ?, environment = ?, release = ?, reproductionSteps = ?,
        expectedResult = ?, actualResult = ?, labels = ?, attachmentLinks = ?, updatedAt = ?,
        closedAt = CASE WHEN ? = 'Closed' THEN COALESCE(closedAt, ?) ELSE NULL END
      WHERE ticketNumber = ?
    `).run(
      ticket.title, ticket.description, ticket.ticketType, ticket.status, ticket.priority, ticket.severity,
      ticket.assigneeId || null, ticket.projectId, ticket.dueDate, ticket.environment,
      ticket.release,
      ticket.reproductionSteps, ticket.expectedResult, ticket.actualResult, JSON.stringify(ticket.labels),
      JSON.stringify(ticket.attachmentLinks), now, ticket.status, now, number,
    )
    db.prepare('DELETE FROM ticket_test_links WHERE ticketNumber = ?').run(number)
    for (const link of ticket.links) {
      db.prepare(`
        INSERT OR IGNORE INTO ticket_test_links
          (id, ticketNumber, projectId, requirementId, testCaseId, phase, environment, executionStatus, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(randomBytes(16).toString('hex'), number, link.projectId, link.requirementId, link.testCaseId, link.phase, link.environment, link.executionStatus, now)
    }
    db.prepare(`
      INSERT INTO ticket_activity (id, ticketNumber, actorId, action, details, createdAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(randomBytes(16).toString('hex'), number, actorId, action, details, now)
  })
  update()
  return getTicket(ticketKeyValue)
}

export const deleteTicket = (ticketKeyValue) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return false
  return db.prepare('DELETE FROM tickets WHERE ticketNumber = ?').run(ticket.ticketNumber).changes > 0
}

export const addTicketComment = (ticketKeyValue, authorId, body) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return null
  const now = new Date().toISOString()
  db.prepare('INSERT INTO ticket_comments (id, ticketNumber, authorId, body, createdAt) VALUES (?, ?, ?, ?, ?)').run(
    randomBytes(16).toString('hex'), ticket.ticketNumber, authorId, body, now,
  )
  db.prepare('UPDATE tickets SET updatedAt = ? WHERE ticketNumber = ?').run(now, ticket.ticketNumber)
  db.prepare(`
    INSERT INTO ticket_activity (id, ticketNumber, actorId, action, details, createdAt)
    VALUES (?, ?, ?, 'commented', 'Added a comment', ?)
  `).run(randomBytes(16).toString('hex'), ticket.ticketNumber, authorId, now)
  return getTicket(ticketKeyValue)
}

export const setTicketWatcher = (ticketKeyValue, userId, watching) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return false
  if (watching) {
    db.prepare('INSERT OR IGNORE INTO ticket_watchers (ticketNumber, userId, createdAt) VALUES (?, ?, ?)').run(
      ticket.ticketNumber, userId, new Date().toISOString(),
    )
  } else {
    db.prepare('DELETE FROM ticket_watchers WHERE ticketNumber = ? AND userId = ?').run(ticket.ticketNumber, userId)
  }
  return true
}

export const addTicketAttachment = (ticketKeyValue, { id, fileName, mimeType, byteSize, createdBy }) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return null
  const createdAt = new Date().toISOString()
  db.prepare(`
    INSERT INTO ticket_attachments (id, ticketNumber, fileName, mimeType, byteSize, createdBy, createdAt)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(id, ticket.ticketNumber, fileName, mimeType, byteSize, createdBy, createdAt)
  db.prepare(`
    INSERT INTO ticket_activity (id, ticketNumber, actorId, action, details, createdAt)
    VALUES (?, ?, ?, 'attachment', ?, ?)
  `).run(randomBytes(16).toString('hex'), ticket.ticketNumber, createdBy, `Attached file: ${fileName}`, createdAt)
  db.prepare('UPDATE tickets SET updatedAt = ? WHERE ticketNumber = ?').run(createdAt, ticket.ticketNumber)
  return getTicket(ticketKeyValue)
}

export const getTicketAttachment = (ticketKeyValue, attachmentId) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return null
  const attachment = db.prepare(`
    SELECT id, fileName, mimeType, byteSize, createdAt
    FROM ticket_attachments WHERE ticketNumber = ? AND id = ?
  `).get(ticket.ticketNumber, attachmentId)
  return attachment ? { ...attachment, ticket } : null
}

export const removeTicketAttachment = (ticketKeyValue, attachmentId, actorId) => {
  const attachment = getTicketAttachment(ticketKeyValue, attachmentId)
  if (!attachment) return null
  db.prepare('DELETE FROM ticket_attachments WHERE id = ?').run(attachmentId)
  db.prepare(`
    INSERT INTO ticket_activity (id, ticketNumber, actorId, action, details, createdAt)
    VALUES (?, ?, ?, 'attachment removed', ?, ?)
  `).run(randomBytes(16).toString('hex'), attachment.ticket.ticketNumber, actorId, `Removed attachment: ${attachment.fileName}`, new Date().toISOString())
  return attachment
}

export const claimTicketDueNotification = (ticketKeyValue, dueDate, userId) => {
  const ticket = getTicket(ticketKeyValue)
  if (!ticket) return false
  return db.prepare(`
    INSERT OR IGNORE INTO ticket_due_notifications (ticketNumber, dueDate, userId, createdAt)
    VALUES (?, ?, ?, ?)
  `).run(ticket.ticketNumber, dueDate, userId, new Date().toISOString()).changes > 0
}

export const getTicketSavedViews = (ownerId) => db.prepare(
  'SELECT id, name, filters, createdAt FROM ticket_saved_views WHERE ownerId = ? ORDER BY name COLLATE NOCASE',
).all(ownerId).map((view) => ({ ...view, filters: JSON.parse(view.filters) }))

export const saveTicketSavedView = (view) => {
  db.prepare(`
    INSERT INTO ticket_saved_views (id, ownerId, name, filters, createdAt)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(ownerId, name) DO UPDATE SET filters = excluded.filters
  `).run(view.id, view.ownerId, view.name, JSON.stringify(view.filters), new Date().toISOString())
  return getTicketSavedViews(view.ownerId)
}

export const deleteTicketSavedView = (viewId, ownerId) => db.prepare(
  'DELETE FROM ticket_saved_views WHERE id = ? AND ownerId = ?',
).run(viewId, ownerId).changes > 0

export const restoreProjectBackup = (projects) => {
  const restore = db.transaction((projectList) => {
    const getExisting = db.prepare('SELECT revision FROM projects WHERE id = ?')
    const update = db.prepare(`
      UPDATE projects
      SET name = ?, startDate = ?, endDate = ?, payload = ?, archived = ?, revision = revision + 1
      WHERE id = ?
    `)
    const insert = db.prepare(`
      INSERT INTO projects (id, name, startDate, endDate, payload, revision, archived)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `)
    for (const project of projectList) {
      const storedProject = { ...project }
      delete storedProject._revision
      delete storedProject._retestRevision
      delete storedProject.archived
      if (getExisting.get(project.id)) {
        update.run(
          project.name,
          project.startDate ?? '',
          project.endDate ?? '',
          JSON.stringify(storedProject),
          project.archived ? 1 : 0,
          project.id,
        )
      } else {
        insert.run(
          project.id,
          project.name,
          project.startDate ?? '',
          project.endDate ?? '',
          JSON.stringify(storedProject),
          project.archived ? 1 : 0,
        )
      }
    }
    return projectList.length
  })
  return restore(projects)
}

export const insertUser = (user) => {
  const result = db.prepare(
    'INSERT INTO users (id, name, username, passwordHash, role, mustChangePassword) VALUES (?, ?, ?, ?, ?, ?)',
  ).run(
    user.id,
    user.name.trim(),
    user.username.trim(),
    hashPassword(user.password),
    user.role,
    0,
  )

  return {
    ...toPublicUser(user),
    rowid: result.lastInsertRowid,
  }
}

export const updateUser = ({ id, name, username, role, password, currentToken }) => {
  const update = db.transaction(() => {
    const result = db.prepare(
      'UPDATE users SET name = ?, username = ?, role = ? WHERE id = ?',
    ).run(name.trim(), username.trim(), role, id)
    if (result.changes === 0) return false

    if (password !== undefined) {
      db.prepare(
        'UPDATE users SET passwordHash = ?, mustChangePassword = 0 WHERE id = ?',
      ).run(hashPassword(password), id)
      const tokenHash = currentToken ? getTokenHash(currentToken) : ''
      db.prepare('DELETE FROM sessions WHERE userId = ? AND tokenHash != ?').run(id, tokenHash)
    }
    return true
  })
  return update()
}

export const insertProject = (project) => {
  const storedProject = { ...project }
  delete storedProject._revision
  delete storedProject._retestRevision
  delete storedProject.archived
  const result = db.prepare(
    'INSERT INTO projects (id, name, startDate, endDate, payload) VALUES (?, ?, ?, ?, ?)',
  ).run(project.id, project.name, project.startDate, project.endDate, JSON.stringify(storedProject))

  return {
    ...storedProject,
    _revision: 1,
    _retestRevision: 0,
    archived: false,
    rowid: result.lastInsertRowid,
  }
}

export const deleteArchivedProject = (projectId, projectName, actor) => {
  const deleteProjectAndLog = db.transaction(() => {
    const project = db.prepare('SELECT name, archived FROM projects WHERE id = ?').get(projectId)
    if (!project) return { status: 'not_found' }
    if (!project.archived) return { status: 'not_archived' }
    if (project.name !== projectName) return { status: 'name_mismatch' }

    db.prepare(`
      INSERT INTO action_logs (id, actorName, actorRole, action, entity, entityId, projectId, details, createdAt)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      `log-${Date.now()}-${randomBytes(6).toString('hex')}`,
      actor.name,
      actor.role,
      'permanent_delete',
      'project',
      projectId,
      projectId,
      `Permanently deleted archived project: ${project.name}`,
      new Date().toISOString(),
    )
    db.prepare('DELETE FROM projects WHERE id = ?').run(projectId)
    return { status: 'deleted', name: project.name }
  })
  return deleteProjectAndLog()
}

export const updateProject = (projectId, nextProject) => {
  const expectedRevision = nextProject._revision
  const storedProject = { ...nextProject }
  delete storedProject._revision
  delete storedProject._retestRevision
  delete storedProject.archived
  // Revision-matched writes prevent stale whole-project saves from replacing newer case updates.
  const result = expectedRevision === undefined
    ? db.prepare(
      'UPDATE projects SET name = ?, startDate = ?, endDate = ?, payload = ?, revision = revision + 1 WHERE id = ?',
    ).run(storedProject.name, storedProject.startDate, storedProject.endDate, JSON.stringify(storedProject), projectId)
    : db.prepare(
      'UPDATE projects SET name = ?, startDate = ?, endDate = ?, payload = ?, revision = revision + 1 WHERE id = ? AND revision = ?',
    ).run(storedProject.name, storedProject.startDate, storedProject.endDate, JSON.stringify(storedProject), projectId, expectedRevision)

  if (!result.changes) return null
  const metadata = db.prepare('SELECT revision, archived, retestRevision FROM projects WHERE id = ?').get(projectId)
  return {
    ...storedProject,
    _revision: metadata.revision,
    _retestRevision: metadata.retestRevision,
    archived: Boolean(metadata.archived),
  }
}

export const setProjectArchived = (projectId, archived, expectedRevision) => {
  const result = db.prepare(
    'UPDATE projects SET archived = ?, revision = revision + 1 WHERE id = ? AND revision = ?',
  ).run(archived ? 1 : 0, projectId, expectedRevision)
  if (!result.changes) return null
  return getDb().projects.find((project) => project.id === projectId) ?? null
}

export const resetDemoDatabase = async () => {
  const currentAdminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count
  const bootstrapUsernameTaken = db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get('admin')
  if (!currentAdminCount && bootstrapUsernameTaken) {
    throw new Error('No Admin account exists, and the username "admin" belongs to a preserved account. Change that account username before resetting.')
  }

  const backupDirectory = path.join(path.dirname(dbPath), 'backups')
  await mkdir(backupDirectory, { recursive: true })
  const timestamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomBytes(3).toString('hex')}`
  const backupPath = path.join(backupDirectory, `testmgmt-before-reset-${timestamp}.db`)
  const mediaBackupDirectory = path.join(backupDirectory, `testmgmt-before-reset-${timestamp}`)
  await db.backup(backupPath)
  const backupDatabase = new Database(backupPath, { readonly: true, fileMustExist: true })
  try {
    if (backupDatabase.pragma('integrity_check')[0].integrity_check !== 'ok') {
      throw new Error('The database backup did not pass SQLite integrity verification. The database was not reset.')
    }
  } finally {
    backupDatabase.close()
    await rm(`${backupPath}-wal`, { force: true })
    await rm(`${backupPath}-shm`, { force: true })
  }

  const storageDirectories = [
    {
      name: 'uploads',
      source: process.env.TESTMGMT_EVIDENCE_DIR || path.join(__dirname, 'uploads'),
    },
    {
      name: 'ticket-uploads',
      source: process.env.TESTMGMT_TICKET_ATTACHMENT_DIR || path.join(__dirname, 'ticket-uploads'),
    },
  ]
  const backedUpStorage = []
  for (const storage of storageDirectories) {
    const target = path.join(mediaBackupDirectory, storage.name)
    try {
      await stat(storage.source)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      continue
    }
    await mkdir(mediaBackupDirectory, { recursive: true })
    await cp(storage.source, target, { recursive: true, errorOnExist: true, force: false })
    backedUpStorage.push(storage.source)
  }

  for (const storageDirectory of backedUpStorage) {
    await rm(storageDirectory, { recursive: true, force: true })
  }

  let createdBootstrapAdmin = false
  const reset = db.transaction(() => {
    db.prepare('DELETE FROM sessions').run()
    db.prepare('DELETE FROM action_logs').run()
    db.prepare('DELETE FROM notifications').run()
    db.prepare('DELETE FROM ticket_saved_views').run()
    db.prepare('DELETE FROM tickets').run()
    db.prepare('DELETE FROM automation_scripts').run()
    db.prepare('DELETE FROM projects').run()
    db.prepare("DELETE FROM users WHERE role NOT IN ('admin', 'qa_engineer', 'viewer')").run()
    db.prepare('DELETE FROM ticket_settings').run()
    db.prepare('DELETE FROM sqlite_sequence WHERE name = ?').run('tickets')
    db.prepare('INSERT INTO ticket_settings (id, payload) VALUES (1, ?)').run(JSON.stringify(defaultTicketSettings))

    const adminCount = db.prepare("SELECT COUNT(*) AS count FROM users WHERE role = 'admin'").get().count
    if (!adminCount) {
      db.prepare(
        'INSERT INTO users (id, name, username, passwordHash, role, mustChangePassword) VALUES (?, ?, ?, ?, ?, 0)',
      ).run('user-admin-bootstrap', 'Administrator', 'admin', hashPassword('admin123'), 'admin')
      createdBootstrapAdmin = true
    }
  })
  reset()
  const retainedUsers = db.prepare(`
    SELECT role, COUNT(*) AS count
    FROM users
    GROUP BY role
  `).all().reduce((counts, row) => ({ ...counts, [row.role]: row.count }), {})
  return {
    backupPath,
    mediaBackupDirectory: backedUpStorage.length ? mediaBackupDirectory : null,
    retainedUsers,
    createdBootstrapAdmin,
  }
}

export const deleteUser = (userId) => {
  const result = db.prepare('DELETE FROM users WHERE id = ?').run(userId)
  return result.changes > 0
}

export const closeDatabase = () => db.close()
