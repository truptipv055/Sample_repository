export const reportColumns = [
  { key: 'requirementId', header: 'REQUIREMENT ID' },
  { key: 'requirementDescription', header: 'REQUIREMENT DESCRIPTION' },
  { key: 'workPackage', header: 'WORK PACKAGE' },
  { key: 'executedBy', header: 'EXECUTED BY' },
  { key: 'features', header: 'FEATURES' },
  { key: 'roles', header: 'ROLES' },
  { key: 'testPlatform', header: 'TEST PLATFORM' },
  { key: 'phase1Result', header: 'PHASE 1 RESULT', phase: 'Phase 1' },
  { key: 'phase2Result', header: 'PHASE 2 RESULT', phase: 'Phase 2' },
  { key: 'phase3Result', header: 'PHASE 3 RESULT', phase: 'Phase 3' },
  { key: 'testCaseId', header: 'TEST CASE ID' },
  { key: 'testCaseType', header: 'TEST CASE TYPE' },
  { key: 'testScenario', header: 'TEST SCENARIOS' },
  { key: 'preConditions', header: 'PRE-CONDITIONS' },
  { key: 'testInputData', header: 'TEST INPUT DATA' },
  { key: 'testSteps', header: 'TEST STEPS', html: true },
  { key: 'expectedResult', header: 'EXPECTED RESULT', html: true },
  { key: 'bugIdLink', header: 'BUG ID / LINK', link: true },
]

const reportExportColumnOrder = [
  'requirementId',
  'requirementDescription',
  'workPackage',
  'features',
  'roles',
  'testPlatform',
  'testCaseType',
  'testCaseId',
  'testScenario',
  'preConditions',
  'testInputData',
  'testSteps',
  'expectedResult',
  'phase1Result',
  'phase2Result',
  'phase3Result',
  'bugIdLink',
  'executedBy',
]

export const reportExportColumns = reportExportColumnOrder
  .map((key) => reportColumns.find((column) => column.key === key))
  .filter(Boolean)

export const uatReportColumns = reportColumns.flatMap((column) => (
  column.phase
    ? column.key === 'phase1Result'
      ? [{ key: 'uatResult', header: 'UAT RESULT' }]
      : []
    : [column]
))

export const uatReportExportColumns = reportExportColumns.flatMap((column) => (
  column.phase
    ? column.key === 'phase1Result'
      ? [{ key: 'uatResult', header: 'UAT RESULT' }]
      : []
    : [column]
))

const stripReportHtml = (value) => String(value ?? '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<[^>]*>/g, '')

export const getPhaseResultText = (item, phase) => {
  const saved = item.phaseResults?.[phase]
  let entries = []

  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    if (typeof saved.status === 'string') {
      entries = [{ ...saved, environment: saved.environment || '' }]
    } else {
      entries = Object.entries(saved).flatMap(([environment, result]) => (
        result && typeof result === 'object' && typeof result.status === 'string'
          ? [{ ...result, environment: result.environment || environment }]
          : []
      ))
    }
  }

  if (!entries.length && item.testPhase === phase && item.tester1 && item.tester1 !== 'Not Run') {
    entries = [{
      status: item.tester1,
      environment: item.executionEnvironment || '',
      retestStatus: item.retestStatus,
    }]
  }

  return entries
    .map(({ status, environment, retestStatus }) => {
      const result = String(status ?? '').trim()
      const displayedResult = result === 'Pass' && ['Rerun Pass', 'Retest Passed'].includes(retestStatus)
        ? 'Rerun Pass'
        : result
      const env = String(environment ?? '').trim()
      return displayedResult ? `${displayedResult}${env ? ` (${env})` : ''}` : ''
    })
    .filter(Boolean)
    .join('; ')
}

export const toExcelReportRow = (item) => Object.fromEntries(
  reportExportColumns.map(({ key, header, html, phase }) => [
    header,
    phase
      ? getPhaseResultText(item, phase)
      : html ? stripReportHtml(item[key]) : item[key],
  ]),
)

export const toExcelUatReportRow = (entry) => {
  const { module, requirement, testCase } = entry
  const result = testCase.uatResult && typeof testCase.uatResult === 'object'
    ? testCase.uatResult
    : {}
  const row = {
    requirementId: entry.uatRequirementId || testCase.requirementId || requirement.id,
    requirementDescription: entry.uatRequirementDescription
      || testCase.requirementDescription
      || requirement.description
      || requirement.title
      || '',
    workPackage: module.name,
    executedBy: result.executedBy || result.updatedBy || testCase.executedBy || 'Not executed',
    features: testCase.features || '',
    roles: testCase.roles || '',
    testPlatform: testCase.testPlatform || '',
    uatResult: result.status || 'Not Run',
    testCaseId: testCase.id,
    testCaseType: testCase.testCaseType || '',
    testScenario: testCase.testScenario || '',
    preConditions: testCase.preConditions || '',
    testInputData: testCase.testInputData || '',
    testSteps: testCase.testSteps || '',
    expectedResult: testCase.expectedResult || '',
    bugIdLink: result.bugIdLink || '',
  }

  return Object.fromEntries(
    uatReportExportColumns.map(({ key, header, html }) => [
      header,
      html ? stripReportHtml(row[key]) : row[key] ?? '',
    ]),
  )
}
