export const accessControlFeatures = [
  {
    key: 'test_board',
    label: 'Test Board',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'internal_test_cases',
    label: 'Internal Test Cases',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create_test_case', label: 'Create test case' },
      { key: 'edit_test_case', label: 'Edit test case' },
      { key: 'delete_test_case', label: 'Delete test case' },
      { key: 'execute', label: 'Update execution results' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'uat_test_cases',
    label: 'UAT Test Cases',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create_test_case', label: 'Create test case' },
      { key: 'edit_test_case', label: 'Edit test case' },
      { key: 'delete_test_case', label: 'Delete test case' },
      { key: 'execute', label: 'Update execution results' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'execution_report',
    label: 'Execution Report',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'regression_runs',
    label: 'Regression Runs',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create_run', label: 'Create run' },
      { key: 'edit_run', label: 'Edit run' },
      { key: 'delete_run', label: 'Delete run' },
      { key: 'execute', label: 'Update run results' },
    ],
  },
  {
    key: 'automation_library',
    label: 'Automation Library',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create_folder', label: 'Create folder' },
      { key: 'rename_folder', label: 'Rename folder' },
      { key: 'delete_folder', label: 'Delete folder' },
      { key: 'create_file', label: 'Create file' },
      { key: 'edit_file', label: 'Edit file / revision' },
      { key: 'delete_file', label: 'Delete file' },
      { key: 'submit_for_review', label: 'Submit for review' },
      { key: 'approve', label: 'Approve / request changes', adminOnly: true },
      { key: 'export', label: 'Export approved files' },
    ],
  },
  {
    key: 'tickets',
    label: 'Tickets',
    actions: [
      { key: 'view', label: 'View' },
      { key: 'create', label: 'Create' },
      { key: 'update', label: 'Edit' },
      { key: 'delete', label: 'Delete' },
      { key: 'export', label: 'Export' },
    ],
  },
  {
    key: 'project_admin',
    label: 'Project Administration',
    adminOnly: true,
    actions: [
      { key: 'view', label: 'View projects' },
      { key: 'create', label: 'Create project' },
      { key: 'update', label: 'Edit project settings / hierarchy' },
      { key: 'delete', label: 'Delete / archive project' },
    ],
  },
  {
    key: 'user_admin',
    label: 'User Management',
    adminOnly: true,
    actions: [
      { key: 'view', label: 'View users' },
      { key: 'create', label: 'Create user' },
      { key: 'update', label: 'Edit user' },
      { key: 'delete', label: 'Delete user' },
    ],
  },
  {
    key: 'audit_history',
    label: 'Audit History',
    adminOnly: true,
    actions: [
      { key: 'view', label: 'View history' },
      { key: 'export', label: 'Export history' },
    ],
  },
  {
    key: 'backups',
    label: 'Backups',
    adminOnly: true,
    actions: [
      { key: 'view', label: 'View / download backup' },
      { key: 'restore', label: 'Restore backup' },
    ],
  },
  {
    key: 'access_control',
    label: 'Access Control',
    adminOnly: true,
    actions: [
      { key: 'view', label: 'View permissions' },
      { key: 'update', label: 'Change permissions' },
    ],
  },
]

export const accessControlModules = [
  { key: 'workspace', label: 'Workspace', features: ['test_board'] },
  { key: 'test_management', label: 'Test Management', features: ['internal_test_cases', 'uat_test_cases'] },
  { key: 'execution', label: 'Execution & Reporting', features: ['execution_report', 'regression_runs'] },
  { key: 'automation', label: 'Automation', features: ['automation_library'] },
  {
    key: 'administration',
    label: 'Administration',
    features: ['project_admin', 'user_admin', 'audit_history', 'backups', 'access_control'],
  },
  { key: 'legacy', label: 'Legacy Services', features: ['tickets'] },
]

export const featurePermissionRoles = ['qa_engineer', 'viewer']

const globalActionForFeatureAction = (action) => {
  if (['view', 'export', 'create', 'update', 'delete'].includes(action)) return action
  if (action.startsWith('create_') || action === 'create_run') return 'create'
  if (action.startsWith('delete_') || action === 'delete_run') return 'delete'
  if (action.startsWith('edit_') || action.startsWith('rename_') || action === 'execute' || action === 'submit_for_review') return 'update'
  return null
}

export const createDefaultFeaturePermissions = (rolePermissions) => {
  const permissions = {}
  for (const role of ['admin', ...featurePermissionRoles]) {
    permissions[role] = {}
    for (const feature of accessControlFeatures) {
      permissions[role][feature.key] = {}
      for (const action of feature.actions) {
        const enabled = role === 'admin'
          || (!feature.adminOnly
            && !action.adminOnly
            && (role !== 'viewer' || action.key === 'view')
            && (feature.key !== 'automation_library' || action.key !== 'export' || role !== 'viewer')
            && Boolean(rolePermissions[role]?.[globalActionForFeatureAction(action.key)]))
        permissions[role][feature.key][action.key] = Boolean(enabled)
      }
    }
  }
  return permissions
}

export const featureViewForAppView = {
  board: 'test_board',
  dashboard: 'test_board',
  module: 'internal_test_cases',
  uat: 'uat_test_cases',
  report: 'execution_report',
  regression: 'regression_runs',
  runs: 'regression_runs',
  'automation-library': 'automation_library',
  project: 'test_board',
  fr: 'internal_test_cases',
  'add-fr': 'internal_test_cases',
  testcase: 'internal_test_cases',
  'bulk-testcases': 'internal_test_cases',
  admin: 'project_admin',
  'access-control': 'access_control',
}
