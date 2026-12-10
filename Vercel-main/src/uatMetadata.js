const uatMetadataFields = [
  'requirementId',
  'requirementDescription',
  'testCaseType',
  'features',
  'roles',
  'testPlatform',
  'tags',
  'functional1',
  'functional2',
  'functionalTest3',
  'testScenario',
  'preConditions',
  'testInputData',
  'testSteps',
  'expectedResult',
]

export const getUatMetadata = (testCase) => (
  testCase?.uatMetadata && typeof testCase.uatMetadata === 'object'
    ? testCase.uatMetadata
    : {}
)

export const applyUatMetadata = (testCase) => {
  const metadata = getUatMetadata(testCase)
  const overrides = Object.fromEntries(
    uatMetadataFields
      .filter((field) => Object.hasOwn(metadata, field))
      .map((field) => [field, metadata[field]]),
  )

  return { ...testCase, ...overrides }
}

const normalizeId = (value) => String(value ?? '').trim().toUpperCase()
const getModuleSubModules = (module) => module.subModules?.length
  ? module.subModules
  : [{ id: `submodule-${module.id}-general`, requirements: module.requirements ?? [] }]

const getLegacyUatCaseEntries = (project) => (project?.modules ?? []).flatMap((module) =>
  getModuleSubModules(module).flatMap((subModule) => (subModule.requirements ?? []).flatMap((requirement) =>
    (requirement.testCases ?? [])
      .filter((testCase) => testCase.isUatTestCase === true)
      .map((testCase) => ({
        module,
        subModule,
        requirement,
        testCase: applyUatMetadata(testCase),
        sourceModuleId: module.id,
        sourceSubModuleId: subModule.id,
        sourceRequirementId: requirement.id,
        sourceTestCaseId: testCase.id,
      })),
  )),
)

export const getUatCaseEntries = (project) => {
  if (!Array.isArray(project?.uatTestCases)) return getLegacyUatCaseEntries(project)

  const modules = new Map((project.modules ?? []).map((module) => [module.id, module]))
  return project.uatTestCases.flatMap((entry) => {
    const module = modules.get(entry.moduleId)
    if (!module) return []
    const subModule = getModuleSubModules(module).find((item) => item.id === entry.subModuleId)
    if (!subModule) return []
    return [{
      module,
      subModule,
      requirement: entry.requirement,
      testCase: entry.testCase,
      sourceModuleId: entry.sourceModuleId ?? module.id,
      sourceSubModuleId: entry.sourceSubModuleId ?? subModule.id,
      sourceRequirementId: entry.sourceRequirementId ?? entry.requirement.id,
      sourceTestCaseId: entry.sourceTestCaseId ?? entry.testCase.id,
    }]
  })
}

export const getUatTestCaseRecords = (project) => getUatCaseEntries(project).map((entry) => ({
  moduleId: entry.module.id,
  subModuleId: entry.subModule.id,
  sourceModuleId: entry.sourceModuleId ?? entry.module.id,
  sourceSubModuleId: entry.sourceSubModuleId ?? entry.subModule.id,
  sourceRequirementId: entry.sourceRequirementId ?? entry.requirement.id,
  sourceTestCaseId: entry.sourceTestCaseId ?? entry.testCase.id,
  requirement: entry.requirement,
  testCase: entry.testCase,
}))

const getUatCaseIdentity = (entry) => [
  normalizeId(entry.sourceModuleId ?? entry.module.id),
  normalizeId(entry.sourceSubModuleId ?? entry.subModule.id),
  normalizeId(entry.sourceRequirementId ?? entry.requirement.id),
  normalizeId(entry.sourceTestCaseId ?? entry.testCase.id),
].join(':')

const getTestCaseFromRow = (existing, row) => ({
  ...existing,
  id: String(row.testCaseId ?? existing.id ?? '').trim(),
  isUatTestCase: true,
  isUatOnly: Boolean(existing.isUatOnly),
  requirementId: String(row.requirementId ?? '').trim(),
  requirementDescription: String(row.requirementDescription ?? '').trim(),
  testCaseType: row.testCaseType,
  features: String(row.features ?? '').trim(),
  roles: String(row.roles ?? '').trim(),
  testPlatform: String(row.testPlatform ?? '').trim(),
  tags: String(row.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
  functional1: String(row.functional1 ?? '').trim(),
  functional2: String(row.functional2 ?? '').trim(),
  functionalTest3: String(row.functionalTest3 ?? '').trim(),
  testScenario: String(row.testScenario ?? '').trim(),
  preConditions: String(row.preConditions ?? '').trim(),
  testInputData: String(row.testInputData ?? '').trim(),
  testSteps: String(row.testSteps ?? '').trim(),
  expectedResult: String(row.expectedResult ?? '').trim(),
  testPhase: row.testPhase || '',
  executionEnvironment: String(row.executionEnvironment ?? '').trim(),
  bugIdLink: String(row.bugIdLink ?? '').trim(),
  boardStatus: row.boardStatus || 'backlog',
})

export const applyUatBulkEdits = (project, rows, removedRows = []) => {
  const entries = getUatCaseEntries(project)
  const rowsByIdentity = new Map(rows.map((row) => [[
    normalizeId(row.sourceModuleId),
    normalizeId(row.sourceSubModuleId),
    normalizeId(row.sourceRequirementId),
    normalizeId(row.sourceTestCaseId),
  ].join(':'), row]))
  const removedIdentities = new Set(removedRows.map((row) => [
    normalizeId(row.sourceModuleId),
    normalizeId(row.sourceSubModuleId),
    normalizeId(row.sourceRequirementId),
    normalizeId(row.sourceTestCaseId),
  ].join(':')))
  const updatedEntries = entries.flatMap((entry) => {
    const identity = getUatCaseIdentity(entry)
    if (removedIdentities.has(identity)) return []
    const row = rowsByIdentity.get(identity)
    if (!row) return [{
      sourceModuleId: entry.sourceModuleId ?? entry.module.id,
      sourceSubModuleId: entry.sourceSubModuleId ?? entry.subModule.id,
      sourceRequirementId: entry.sourceRequirementId ?? entry.requirement.id,
      sourceTestCaseId: entry.sourceTestCaseId ?? entry.testCase.id,
      moduleId: entry.module.id,
      subModuleId: entry.subModule.id,
      requirement: entry.requirement,
      testCase: entry.testCase,
    }]
    if (!row.isUatTestCase) return []
    return [{
      sourceModuleId: entry.sourceModuleId ?? entry.module.id,
      sourceSubModuleId: entry.sourceSubModuleId ?? entry.subModule.id,
      sourceRequirementId: entry.sourceRequirementId ?? entry.requirement.id,
      sourceTestCaseId: entry.sourceTestCaseId ?? entry.testCase.id,
      moduleId: entry.module.id,
      subModuleId: entry.subModule.id,
      requirement: {
        ...entry.requirement,
        id: String(row.requirementId ?? entry.requirement.id).trim(),
        title: String(row.requirementDescription ?? entry.requirement.title ?? '').trim(),
        description: String(row.requirementDescription ?? entry.requirement.description ?? '').trim(),
      },
      testCase: getTestCaseFromRow(entry.testCase, row),
    }]
  })
  const updatedEntriesByIdentity = new Map(
    updatedEntries.map((entry) => [getUatCaseIdentity(entry), entry]),
  )
  const orderedEntries = rows.flatMap((row) => {
    const identity = [
      normalizeId(row.sourceModuleId),
      normalizeId(row.sourceSubModuleId),
      normalizeId(row.sourceRequirementId),
      normalizeId(row.sourceTestCaseId),
    ].join(':')
    const entry = updatedEntriesByIdentity.get(identity)
    if (!entry) return []
    updatedEntriesByIdentity.delete(identity)
    return [entry]
  })

  return {
    ...project,
    uatTestCases: [...orderedEntries, ...updatedEntriesByIdentity.values()],
  }
}
