export const reportResultDefinitions = [
  ['Pass', 'The test case passed in the selected phase.'],
  ['Fail', 'The test case failed in the selected phase.'],
  ['Blocked', 'Execution is blocked by a dependency or environment issue.'],
  ['Not Run', 'No result is recorded for the selected phase.'],
]

export const buildReportInfoRows = ({ projectName, scope, environment = 'All environments', exportedAt = new Date() }) => [
  ['Report information', ''],
  ['Project', projectName],
  ['Scope', scope],
  ['Environment', environment],
  ['Exported at', exportedAt.toISOString()],
  ['Result definitions', ''],
  ...reportResultDefinitions,
]
