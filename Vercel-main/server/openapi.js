const genericObject = {
  type: 'object',
  additionalProperties: true,
}

const errorSchema = {
  type: 'object',
  properties: {
    message: { type: 'string' },
  },
  required: ['message'],
}

const endpoints = [
  {
    method: 'get',
    path: '/api/health',
    tag: 'System',
    summary: 'Check API health',
    description: 'Public readiness check for the API process.',
    auth: false,
    successExample: { status: 'ok' },
  },
  {
    method: 'post',
    path: '/api/login',
    tag: 'Authentication',
    summary: 'Sign in',
    description: 'Public endpoint. Returns an opaque session token that must be sent in the Authorization bearer header. Sign-in is rate limited after repeated failures.',
    auth: false,
    body: {
      schema: {
        type: 'object',
        properties: {
          username: { type: 'string' },
          password: { type: 'string', format: 'password' },
        },
        required: ['username', 'password'],
      },
      example: { username: 'admin', password: 'change-this-password' },
    },
    successExample: {
      token: 'opaque-session-token',
      user: { id: 'user-id', name: 'Admin', username: 'admin', role: 'admin' },
    },
  },
  {
    method: 'get',
    path: '/api/auth/me',
    tag: 'Authentication',
    summary: 'Get current user and permissions',
  },
  {
    method: 'put',
    path: '/api/auth/password',
    tag: 'Authentication',
    summary: 'Change own password',
    description: 'Requires the current password and a new password of 8–128 characters.',
    body: {
      schema: {
        type: 'object',
        properties: {
          currentPassword: { type: 'string', format: 'password' },
          newPassword: { type: 'string', format: 'password', minLength: 8, maxLength: 128 },
        },
        required: ['currentPassword', 'newPassword'],
      },
    },
  },
  {
    method: 'delete',
    path: '/api/auth/session',
    tag: 'Authentication',
    summary: 'Sign out current session',
    successStatus: '204',
    responseType: 'empty',
  },
  {
    method: 'get',
    path: '/api/projects',
    tag: 'Projects',
    summary: 'List projects',
    description: 'Returns projects with their nested modules, requirements, test cases, and saved results. Archived projects are hidden from non-Admin users.',
    responseType: 'array',
  },
  {
    method: 'post',
    path: '/api/projects',
    tag: 'Projects',
    summary: 'Create project',
    description: 'Admin only. A project requires a name and start/end dates.',
    body: {
      example: {
        name: 'Project name',
        startDate: '2026-01-01',
        endDate: '2026-12-31',
        workflowTemplate: 'structured',
        modules: [],
      },
    },
    successStatus: '201',
  },
  {
    method: 'put',
    path: '/api/projects/{projectId}',
    tag: 'Projects',
    summary: 'Update project data',
    description: 'Updates the project payload. Role and per-screen permissions determine which project changes are allowed.',
    body: { example: { name: 'Updated project name' } },
  },
  {
    method: 'put',
    path: '/api/projects/{projectId}/archive',
    tag: 'Projects',
    summary: 'Archive or restore project',
    description: 'Admin only.',
    body: {
      schema: {
        type: 'object',
        properties: {
          archived: { type: 'boolean' },
          expectedRevision: { type: 'integer', minimum: 1 },
        },
        required: ['archived', 'expectedRevision'],
      },
      example: { archived: true, expectedRevision: 1 },
    },
  },
  {
    method: 'delete',
    path: '/api/projects/{projectId}',
    tag: 'Projects',
    summary: 'Delete project',
    description: 'Admin only. Only archived projects can be permanently deleted. Confirm by sending the exact project name in confirmName.',
    body: { example: { confirmName: 'Project name' } },
  },
  {
    method: 'put',
    path: '/api/projects/{projectId}/requirements/{requirementId}/test-cases/{testCaseId}',
    tag: 'Test cases and evidence',
    summary: 'Update one test case',
    description: 'Send the full current test case as expectedTestCase and its complete edited form as testCase. The current case can be retrieved from GET /api/projects; the expected copy protects against overwriting concurrent edits.',
    body: {
      schema: {
        type: 'object',
        properties: {
          expectedTestCase: genericObject,
          testCase: genericObject,
        },
        required: ['expectedTestCase', 'testCase'],
      },
    },
  },
  {
    method: 'post',
    path: '/api/projects/{projectId}/evidence',
    tag: 'Test cases and evidence',
    summary: 'Upload execution evidence',
    description: 'Upload raw JPG, PNG, WebP, MP4, MOV, or WebM bytes. Provide X-Evidence-Name and X-Evidence-Type headers. Screenshots are limited to 1 MB; videos to 10 MB.',
    contentType: 'application/octet-stream',
    headers: [
      { name: 'X-Evidence-Name', description: 'Original file name, URL-encoded.', schema: { type: 'string' } },
      { name: 'X-Evidence-Type', description: 'Media type matching the file contents, e.g. image/jpeg or video/mp4.', schema: { type: 'string' } },
    ],
    body: {
      schema: { type: 'string', format: 'binary' },
      required: true,
    },
    successStatus: '201',
  },
  {
    method: 'get',
    path: '/api/projects/{projectId}/evidence/{evidenceId}',
    tag: 'Test cases and evidence',
    summary: 'Download evidence',
    description: 'Returns the evidence file bytes inline.',
    responseType: 'binary',
  },
  {
    method: 'delete',
    path: '/api/projects/{projectId}/evidence/{evidenceId}',
    tag: 'Test cases and evidence',
    summary: 'Remove unattached evidence',
    description: 'Removes an uploaded evidence file only when it has not been attached to a saved execution.',
    successStatus: '204',
    responseType: 'empty',
  },
  {
    method: 'post',
    path: '/api/ai/test-cases',
    tag: 'AI drafting',
    summary: 'Generate test-case drafts',
    description: 'Admin and QA Engineer only. Uses the configured local Ollama model and returns drafts without saving them to a project.',
    body: {
      example: {
        requirement: 'User can reset a forgotten password',
        acceptanceCriteria: 'A valid reset link is sent to the registered email.',
        testTypeCounts: { Positive: 1, Negative: 1, 'Edge Case': 1 },
      },
    },
  },
  {
    method: 'get',
    path: '/api/users',
    tag: 'Users and access control',
    summary: 'List users',
    description: 'Admin only. Passwords and password hashes are never returned.',
    responseType: 'array',
  },
  {
    method: 'post',
    path: '/api/users',
    tag: 'Users and access control',
    summary: 'Create user',
    description: 'Admin only. Username must be 3–32 characters; password must be 8–128 characters.',
    body: {
      schema: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          username: { type: 'string', minLength: 3, maxLength: 32 },
          password: { type: 'string', format: 'password', minLength: 8, maxLength: 128 },
          role: { type: 'string', enum: ['admin', 'qa_engineer', 'viewer'] },
        },
        required: ['name', 'username', 'password', 'role'],
      },
      example: { name: 'QA Engineer', username: 'qa.user', password: 'change-this-password', role: 'qa_engineer' },
    },
    successStatus: '201',
  },
  {
    method: 'put',
    path: '/api/users/{userId}',
    tag: 'Users and access control',
    summary: 'Update user',
    description: 'Admin only. Omit password to leave it unchanged.',
    body: { example: { name: 'Updated name', username: 'qa.user', role: 'qa_engineer' } },
  },
  {
    method: 'delete',
    path: '/api/users/{userId}',
    tag: 'Users and access control',
    summary: 'Delete user',
    description: 'Admin only.',
    successStatus: '204',
    responseType: 'empty',
  },
  {
    method: 'get',
    path: '/api/access-control',
    tag: 'Users and access control',
    summary: 'Get role permissions',
    description: 'Admin only.',
  },
  {
    method: 'put',
    path: '/api/access-control',
    tag: 'Users and access control',
    summary: 'Update role permissions',
    description: 'Admin only. Supply permissions and/or featurePermissions using the structure returned by GET /api/access-control.',
    body: {
      schema: {
        type: 'object',
        properties: {
          permissions: genericObject,
          featurePermissions: genericObject,
        },
      },
    },
  },
  {
    method: 'get',
    path: '/api/activity',
    tag: 'Activity',
    summary: 'Get activity history',
    description: 'Admin only.',
    responseType: 'array',
  },
  {
    method: 'post',
    path: '/api/activity',
    tag: 'Activity',
    summary: 'Record activity',
    description: 'Admin and QA Engineer only. Most application activity is logged automatically.',
    body: { example: { action: 'update', entity: 'test_case', entityId: 'TC-001', details: 'Updated test case' } },
    successStatus: '201',
  },
  {
    method: 'get',
    path: '/api/notifications',
    tag: 'Notifications',
    summary: 'List my notifications',
  },
  {
    method: 'put',
    path: '/api/notifications/{notificationId}/read',
    tag: 'Notifications',
    summary: 'Mark notification read',
  },
  {
    method: 'put',
    path: '/api/notifications/read-all',
    tag: 'Notifications',
    summary: 'Mark all my notifications read',
  },
  {
    method: 'delete',
    path: '/api/notifications/{notificationId}',
    tag: 'Notifications',
    summary: 'Clear a read notification',
    description: 'Users can clear their own read notifications. Unread notifications cannot be cleared.',
    successStatus: '204',
    responseType: 'empty',
  },
  {
    method: 'get',
    path: '/api/automation-library',
    tag: 'Automation library',
    summary: 'List automation scripts',
  },
  {
    method: 'post',
    path: '/api/automation-library',
    tag: 'Automation library',
    summary: 'Create automation script',
    description: 'Admin and QA Engineer, subject to Automation Library permissions.',
    body: { example: { title: 'Login check', category: 'Login', description: 'Checks a login scenario', code: 'export const check = () => true', language: 'JavaScript', usageExample: 'check()' } },
    successStatus: '201',
  },
  {
    method: 'post',
    path: '/api/automation-library/{scriptId}/versions',
    tag: 'Automation library',
    summary: 'Create script version',
    body: { required: false },
    successStatus: '201',
  },
  {
    method: 'put',
    path: '/api/automation-library/versions/{versionId}',
    tag: 'Automation library',
    summary: 'Update script draft',
    description: 'The draft author or Admin can edit a Draft version.',
    body: { example: { title: 'Login check', category: 'Login', description: 'Checks a login scenario', code: 'export const check = () => true', language: 'JavaScript', usageExample: 'check()' } },
  },
  {
    method: 'post',
    path: '/api/automation-library/versions/{versionId}/submit',
    tag: 'Automation library',
    summary: 'Submit script for review',
    body: { required: false },
  },
  {
    method: 'post',
    path: '/api/automation-library/versions/{versionId}/review',
    tag: 'Automation library',
    summary: 'Review automation script',
    description: 'Admin only. Decision is approve or request_changes.',
    body: { example: { decision: 'approve', comment: 'Reviewed and approved.' } },
  },
  {
    method: 'post',
    path: '/api/automation-library/versions/{versionId}/deprecate',
    tag: 'Automation library',
    summary: 'Deprecate approved script version',
    description: 'Admin only.',
    body: { example: { comment: 'Superseded by a newer version.' } },
  },
  {
    method: 'get',
    path: '/api/automation-library/versions/{versionId}/events',
    tag: 'Automation library',
    summary: 'Get script version events',
  },
  {
    method: 'get',
    path: '/api/projects/{projectId}/automation-repository',
    tag: 'Automation repository',
    summary: 'List project repository entries',
  },
  {
    method: 'get',
    path: '/api/projects/{projectId}/automation-repository/templates',
    tag: 'Automation repository',
    summary: 'List approved repository templates',
  },
  {
    method: 'get',
    path: '/api/projects/{projectId}/automation-repository/export',
    tag: 'Automation repository',
    summary: 'Export approved repository files',
    description: 'Returns approved files as JSON. Files larger than 20 MB are rejected.',
  },
  {
    method: 'post',
    path: '/api/projects/{projectId}/automation-repository/templates/import',
    tag: 'Automation repository',
    summary: 'Import approved repository template',
    body: { example: { sourceProjectId: 'source-project-id', entryId: 'approved-entry-id', parentId: null } },
    successStatus: '201',
  },
  {
    method: 'post',
    path: '/api/projects/{projectId}/automation-repository/entries',
    tag: 'Automation repository',
    summary: 'Create repository file or folder',
    description: 'Admin and QA Engineer, subject to Automation Library permissions.',
    body: { example: { name: 'login-check.js', type: 'file', content: 'export const check = () => true', language: 'JavaScript', purpose: 'Validate login', target: 'Login screen', prerequisites: 'None', supportedEnvironments: 'QA' } },
    successStatus: '201',
  },
  {
    method: 'delete',
    path: '/api/projects/{projectId}/automation-repository/entries/{entryId}',
    tag: 'Automation repository',
    summary: 'Delete repository file or folder',
    description: 'Requires repository Delete permission; only Admin has it by default.',
  },
  {
    method: 'put',
    path: '/api/projects/{projectId}/automation-repository/entries/{entryId}',
    tag: 'Automation repository',
    summary: 'Rename repository entry',
    body: { example: { name: 'renamed-entry.js' } },
  },
  {
    method: 'get',
    path: '/api/projects/{projectId}/automation-repository/entries/{entryId}/versions',
    tag: 'Automation repository',
    summary: 'List file versions',
    responseType: 'array',
  },
  {
    method: 'post',
    path: '/api/projects/{projectId}/automation-repository/entries/{entryId}/versions',
    tag: 'Automation repository',
    summary: 'Create repository draft version',
    body: { example: { baseVersionId: 'approved-version-id' } },
    successStatus: '201',
  },
  {
    method: 'get',
    path: '/api/automation-repository/versions/{versionId}',
    tag: 'Automation repository',
    summary: 'Get repository version',
  },
  {
    method: 'put',
    path: '/api/automation-repository/versions/{versionId}',
    tag: 'Automation repository',
    summary: 'Update repository draft',
    description: 'The draft author or Admin can update a Draft. Content is limited to 200,000 characters and requires the expected revision.',
    body: { example: { content: 'export const check = () => true', language: 'JavaScript', purpose: 'Validate login', target: 'Login screen', prerequisites: 'None', supportedEnvironments: 'QA', expectedRevision: 1 } },
  },
  {
    method: 'post',
    path: '/api/automation-repository/versions/{versionId}/submit',
    tag: 'Automation repository',
    summary: 'Submit repository version for review',
    body: { required: false },
  },
  {
    method: 'post',
    path: '/api/automation-repository/versions/{versionId}/review',
    tag: 'Automation repository',
    summary: 'Review repository version',
    description: 'Admin only. A review comment is required for approve and request_changes decisions.',
    body: { example: { decision: 'approve', comment: 'Reviewed and approved.' } },
  },
  {
    method: 'post',
    path: '/api/automation-repository/versions/{versionId}/deprecate',
    tag: 'Automation repository',
    summary: 'Deprecate repository version',
    description: 'Admin only.',
    body: { example: { comment: 'Superseded by a newer version.' } },
  },
  {
    method: 'get',
    path: '/api/automation-repository/versions/{versionId}/events',
    tag: 'Automation repository',
    summary: 'Get repository version events',
  },
  {
    method: 'get',
    path: '/api/admin/backup',
    tag: 'Administration',
    summary: 'Download project backup',
    description: 'Admin only. Returns a JSON backup document.',
  },
  {
    method: 'post',
    path: '/api/admin/backup/restore',
    tag: 'Administration',
    summary: 'Restore project backup',
    description: 'Admin only. Restores project data from an exported JSON backup.',
    body: {
      example: {
        backup: { format: 'testtracker-project-backup', version: 1, createdAt: '2026-01-01T00:00:00.000Z', projects: [] },
        confirmed: true,
      },
    },
  },
  {
    method: 'get',
    path: '/api/tickets',
    tag: 'Legacy ticket API',
    summary: 'List legacy tickets',
  },
  {
    method: 'get',
    path: '/api/tickets/settings',
    tag: 'Legacy ticket API',
    summary: 'Get legacy ticket settings',
  },
  {
    method: 'put',
    path: '/api/tickets/settings',
    tag: 'Legacy ticket API',
    summary: 'Update legacy ticket settings',
    description: 'Admin only.',
    body: { example: {} },
  },
  {
    method: 'get',
    path: '/api/tickets/assignees',
    tag: 'Legacy ticket API',
    summary: 'List ticket assignees',
    responseType: 'array',
  },
  {
    method: 'get',
    path: '/api/tickets/saved-views',
    tag: 'Legacy ticket API',
    summary: 'List my ticket saved views',
  },
  {
    method: 'post',
    path: '/api/tickets/saved-views',
    tag: 'Legacy ticket API',
    summary: 'Save ticket view',
    body: { example: { name: 'Open tickets', filters: {} } },
    successStatus: '201',
  },
  {
    method: 'delete',
    path: '/api/tickets/saved-views/{viewId}',
    tag: 'Legacy ticket API',
    summary: 'Delete my ticket saved view',
  },
  {
    method: 'post',
    path: '/api/tickets',
    tag: 'Legacy ticket API',
    summary: 'Create legacy ticket',
    body: { example: { title: 'Ticket title', description: 'Description' } },
    successStatus: '201',
  },
  {
    method: 'get',
    path: '/api/tickets/{ticketId}',
    tag: 'Legacy ticket API',
    summary: 'Get legacy ticket',
  },
  {
    method: 'put',
    path: '/api/tickets/{ticketId}',
    tag: 'Legacy ticket API',
    summary: 'Update legacy ticket',
    body: { example: { title: 'Updated ticket title' } },
  },
  {
    method: 'delete',
    path: '/api/tickets/{ticketId}',
    tag: 'Legacy ticket API',
    summary: 'Delete legacy ticket',
  },
  {
    method: 'post',
    path: '/api/tickets/{ticketId}/comments',
    tag: 'Legacy ticket API',
    summary: 'Add ticket comment',
    body: { example: { comment: 'Comment text' } },
    successStatus: '201',
  },
  {
    method: 'put',
    path: '/api/tickets/{ticketId}/watcher',
    tag: 'Legacy ticket API',
    summary: 'Update ticket watcher state',
    body: { example: { watching: true } },
  },
  {
    method: 'post',
    path: '/api/tickets/{ticketId}/attachments',
    tag: 'Legacy ticket API',
    summary: 'Upload ticket attachment',
    description: 'Upload a supported ticket attachment. Maximum file size is 10 MB.',
    contentType: 'multipart/form-data',
    body: {
      schema: {
        type: 'object',
        properties: {
          file: { type: 'string', format: 'binary' },
        },
        required: ['file'],
      },
    },
    successStatus: '201',
  },
  {
    method: 'get',
    path: '/api/tickets/{ticketId}/attachments/{attachmentId}',
    tag: 'Legacy ticket API',
    summary: 'Download ticket attachment',
    responseType: 'binary',
  },
  {
    method: 'delete',
    path: '/api/tickets/{ticketId}/attachments/{attachmentId}',
    tag: 'Legacy ticket API',
    summary: 'Delete ticket attachment',
  },
]

const parameterDescription = (name) => {
  const descriptions = {
    projectId: 'Project identifier.',
    requirementId: 'Functional requirement identifier.',
    testCaseId: 'Test case identifier.',
    evidenceId: 'Evidence file identifier.',
    userId: 'User identifier.',
    notificationId: 'Notification identifier.',
    scriptId: 'Automation script identifier.',
    versionId: 'Automation version identifier.',
    entryId: 'Repository entry identifier.',
    ticketId: 'Ticket identifier.',
    attachmentId: 'Ticket attachment identifier.',
    viewId: 'Saved view identifier.',
  }
  return descriptions[name] || `${name} value.`
}

const successResponse = (endpoint) => {
  if (endpoint.responseType === 'empty') {
    return { description: 'Operation completed successfully; no response body.' }
  }

  const contentType = endpoint.responseType === 'binary'
    ? 'application/octet-stream'
    : 'application/json'
  const schema = endpoint.responseType === 'binary'
    ? { type: 'string', format: 'binary' }
    : endpoint.responseType === 'array'
      ? { type: 'array', items: genericObject }
      : genericObject
  const content = { schema }
  if (endpoint.successExample !== undefined) content.example = endpoint.successExample

  return {
    description: 'Successful response.',
    content: { [contentType]: content },
  }
}

const buildOperation = (endpoint) => {
  const operationId = `${endpoint.method}_${endpoint.path}`
    .replace(/^\/api\//, '')
    .replace(/[{}]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/_+$/g, '')

  const parameters = [...endpoint.path.matchAll(/\{([^}]+)\}/g)].map(([, name]) => ({
    name,
    in: 'path',
    required: true,
    description: parameterDescription(name),
    schema: { type: 'string' },
  }))
  for (const header of endpoint.headers || []) {
    parameters.push({
      name: header.name,
      in: 'header',
      required: true,
      description: header.description,
      schema: header.schema,
    })
  }

  const responses = {
    [endpoint.successStatus || '200']: successResponse(endpoint),
    '400': { description: 'Invalid request data.', content: { 'application/json': { schema: errorSchema } } },
    '401': { description: 'Authentication is required or the session has expired.', content: { 'application/json': { schema: errorSchema } } },
    '403': { description: 'The role or configured permissions do not allow this action.', content: { 'application/json': { schema: errorSchema } } },
    '404': { description: 'The requested resource was not found.', content: { 'application/json': { schema: errorSchema } } },
    '409': { description: 'The request conflicts with current resource state.', content: { 'application/json': { schema: errorSchema } } },
  }

  const operation = {
    operationId,
    tags: [endpoint.tag],
    summary: endpoint.summary,
    description: endpoint.description,
    parameters,
    responses,
    security: endpoint.auth === false ? [] : [{ bearerAuth: [] }],
  }

  if (endpoint.body) {
    const body = endpoint.body
    const schema = body.schema || genericObject
    const mediaType = body.contentType || endpoint.contentType || 'application/json'
    const mediaSchema = mediaType === 'multipart/form-data'
      ? schema
      : schema
    operation.requestBody = {
      required: body.required !== false,
      content: {
        [mediaType]: {
          schema,
          ...(body.example ? { example: body.example } : {}),
        },
      },
    }
  }

  return operation
}

const paths = {}
for (const endpoint of endpoints) {
  if (!paths[endpoint.path]) paths[endpoint.path] = {}
  paths[endpoint.path][endpoint.method] = buildOperation(endpoint)
}

const apiOpenApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'CAD IT Test Tracker API',
    version: '1.0.0',
    description: [
      'Interactive API reference for the CAD IT Test Tracker Express service.',
      'Most operations require a session token returned by POST /api/login. Select Authorize and enter the token value; Swagger UI adds the Bearer prefix.',
      'Role-based access and per-screen permissions are enforced by the API. Use a non-production database when trying write operations.',
      'The ticket endpoints are retained for legacy compatibility; ticket workflows are not part of the current application UI.',
    ].join('\n\n'),
  },
  servers: [{ url: '/', description: 'Current API host' }],
  tags: [
    { name: 'System', description: 'Health checks.' },
    { name: 'Authentication', description: 'Sign-in, session, and account maintenance.' },
    { name: 'Projects', description: 'Project records and test-case execution data.' },
    { name: 'Test cases and evidence', description: 'Test-case updates and execution evidence.' },
    { name: 'Users and access control', description: 'Admin-managed accounts and role permissions.' },
    { name: 'Activity', description: 'Activity history and event recording.' },
    { name: 'Notifications', description: 'Personal notifications for the signed-in user.' },
    { name: 'Automation library', description: 'Automation scripts and review lifecycle.' },
    { name: 'Automation repository', description: 'Project files, versions, templates, and Admin review.' },
    { name: 'Administration', description: 'Admin-only backup and restore operations.' },
    { name: 'AI drafting', description: 'Optional local Ollama test-case draft generation.' },
    { name: 'Legacy ticket API', description: 'Compatibility APIs for stored ticket data.' },
  ],
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'opaque session token',
        description: 'Paste the token returned by POST /api/login. Do not include the word Bearer.',
      },
    },
    schemas: {
      Error: errorSchema,
      LoginRequest: {
        type: 'object',
        properties: {
          username: { type: 'string' },
          password: { type: 'string', format: 'password' },
        },
        required: ['username', 'password'],
      },
    },
  },
  security: [{ bearerAuth: [] }],
  paths,
}

export { apiOpenApiSpec }
