import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import SaveStateIndicator from './SaveStateIndicator'

const getRegressionCaseKey = (moduleId, requirementId, testCaseId) => `${moduleId}::${requirementId}::${testCaseId}`

const getRegressionMarkerTone = (status) => {
  if (status === 'Pass') return 'regression-case-marker-pass'
  if (status === 'Fail') return 'regression-case-marker-fail'
  if (status === 'Blocked') return 'regression-case-marker-blocked'
  return 'regression-case-marker-not-run'
}

const getRequirementFamily = (requirementId) => {
  const normalizedId = String(requirementId ?? '').trim().toUpperCase()
  const familyMatch = normalizedId.match(/^(.*-\d+)-[A-Z]$/)
  return familyMatch ? familyMatch[1] : normalizedId
}

const toReadableTestText = (value) => String(value ?? '')
  .replace(/<br\s*\/?>/gi, '\n')
  .replace(/<\/p\s*>/gi, '\n')
  .replace(/<li[^>]*>/gi, '- ')
  .replace(/<\/li\s*>/gi, '\n')
  .replace(/<[^>]*>/g, '')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&lt;/gi, '<')
  .replace(/&gt;/gi, '>')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/gi, "'")
  .replace(/&amp;/gi, '&')

const getRunSummary = (run) => {
  const cases = getUniqueRunCases(run)
  const resolvedCases = cases.filter((testCase) => (
    testCase.executed && ['Pass', 'Fail', 'Blocked'].includes(testCase.status)
  )).length
  const startedCases = cases.filter((testCase) => (
    testCase.executed || ['Pass', 'Fail', 'Blocked'].includes(testCase.status)
  )).length
  return {
    executed: cases.filter((testCase) => testCase.executed).length,
    passed: cases.filter((testCase) => testCase.executed && testCase.status === 'Pass').length,
    failed: cases.filter((testCase) => testCase.status === 'Fail').length,
    blocked: cases.filter((testCase) => testCase.status === 'Blocked').length,
    resolved: resolvedCases,
    lifecycle: cases.length > 0 && resolvedCases === cases.length
      ? 'Completed'
      : startedCases > 0 ? 'In Progress' : 'Planned',
  }
}

const RegressionRunProgress = ({ run }) => {
  const summary = getRunSummary(run)
  const totalCases = getUniqueRunCases(run).length
  const completionPercent = totalCases ? Math.round((summary.resolved / totalCases) * 100) : 0
  const isComplete = summary.lifecycle === 'Completed'

  return (
    <div className={`regression-run-progress${isComplete ? ' is-complete' : ''}`}>
      <div
        className="regression-run-progress-track"
        role="progressbar"
        aria-label="Regression run completion"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={completionPercent}
        aria-valuetext={`${summary.resolved} of ${totalCases} cases complete`}
      >
        <span style={{ width: `${completionPercent}%` }} />
      </div>
      <span className="regression-run-progress-label">{summary.resolved}/{totalCases} complete</span>
      {isComplete && <span className="regression-run-complete-check" role="img" aria-label="Regression run complete">✓</span>}
    </div>
  )
}

const RegressionRunActionIcon = ({ action }) => (
  <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none">
    {action === 'start' && <path d="M8 5v14l11-7L8 5Z" fill="currentColor" />}
    {action === 'continue' && <path d="M5 12h14m-6-6 6 6-6 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />}
    {action === 'view' && (
      <>
        <path d="M2.5 12s3.2-6 9.5-6 9.5 6 9.5 6-3.2 6-9.5 6-9.5-6-9.5-6Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
        <circle cx="12" cy="12" r="2.5" stroke="currentColor" strokeWidth="1.8" />
      </>
    )}
    {action === 'delete' && (
      <>
        <path d="M4 7h16M10 11v6m4-6v6M6 7l1 14h10l1-14M9 7V4h6v3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      </>
    )}
  </svg>
)

const getRegressionCaseIdentity = (testCase) => (
  testCase.key || `${testCase.moduleId}::${testCase.requirementId}::${testCase.testCaseId}`
)

const formatDelta = (delta) => `${delta > 0 ? '+' : ''}${delta}`

const getUniqueRunCases = (run) => {
  const cases = Array.isArray(run?.cases) ? run.cases : []
  const uniqueCases = new Map()
  cases.forEach((testCase) => {
    const key = getRegressionCaseIdentity(testCase)
    if (!uniqueCases.has(key)) uniqueCases.set(key, testCase)
  })
  return [...uniqueCases.values()]
}

const getLatestRunResultUpdate = (run) => getUniqueRunCases(run).reduce((latest, testCase) => {
  const updatedAt = testCase.resultUpdatedAt ||
    (['Pass', 'Fail', 'Blocked'].includes(testCase.status) ? testCase.updatedAt : '')
  const timestamp = new Date(updatedAt).getTime()
  if (!updatedAt || Number.isNaN(timestamp) || (latest && timestamp <= latest.timestamp)) return latest
  return {
    timestamp,
    updatedAt,
    updatedBy: testCase.resultUpdatedBy || testCase.updatedBy || testCase.executedBy || '',
  }
}, null)

export default function RegressionRuns({
  project,
  caseEntries,
  source,
  canCreateRun,
  canEditRun,
  canDeleteRun,
  canExecute,
  userName,
  onDismissPrompt,
  onCreateRun,
  onUpdateRun,
  onDeleteRun,
}) {
  const runs = Array.isArray(project.regressionRuns) ? project.regressionRuns : []
  const sourceEntry = source
    ? caseEntries.find(({ module, requirement, testCase }) => (
      module.id === source.moduleId && requirement.id === source.requirementId && testCase.id === source.testCaseId
    ))
    : null
  const sourceScenarios = useMemo(() => new Map(caseEntries.map(({ module, requirement, testCase }) => ([
    getRegressionCaseKey(module.id, requirement.id, testCase.id),
    testCase.testScenario || '',
  ]))), [caseEntries])
  const [scope, setScope] = useState('requirement')
  const [isAddingCases, setIsAddingCases] = useState(false)
  const [additionalCaseKeys, setAdditionalCaseKeys] = useState([])
  const [additionalCaseSearch, setAdditionalCaseSearch] = useState('')
  const [runCaseSearch, setRunCaseSearch] = useState('')
  const [runCaseStatusFilter, setRunCaseStatusFilter] = useState('All')
  const [runCaseExecutionFilter, setRunCaseExecutionFilter] = useState('All')
  const [runSearch, setRunSearch] = useState('')
  const [runLifecycleFilter, setRunLifecycleFilter] = useState('Planned')
  const [runSortOrder, setRunSortOrder] = useState('newest')
  const [selectedCaseKeys, setSelectedCaseKeys] = useState(() => source
    ? [...new Set(caseEntries
      .filter(({ module, requirement, testCase }) => (
        getRequirementFamily(requirement.id) === getRequirementFamily(source.requirementId) &&
        !(module.id === source.moduleId &&
          requirement.id === source.requirementId &&
          testCase.id === source.testCaseId)
      ))
      .map(({ module, requirement, testCase }) => getRegressionCaseKey(module.id, requirement.id, testCase.id)))]
    : [])
  const [runName, setRunName] = useState(() => source
    ? `Regression after ${source.testCaseId}`
    : '')
  const [build, setBuild] = useState('')
  const [activeRunId, setActiveRunId] = useState('')
  const [editingRunId, setEditingRunId] = useState('')
  const canChangeRunSelection = editingRunId ? canEditRun : canCreateRun
  const [draftRun, setDraftRun] = useState(null)
  const [viewingHistory, setViewingHistory] = useState(!source)
  const [error, setError] = useState('')
  const [saveMessage, setSaveMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState('')
  const [undoStack, setUndoStack] = useState([])
  const [runToDelete, setRunToDelete] = useState(null)
  const [isDeletingRun, setIsDeletingRun] = useState(false)
  const [runDeleteError, setRunDeleteError] = useState('')

  const activeRun = runs.find((run) => run.id === activeRunId)
  const savedRun = activeRunId ? draftRun ?? activeRun : null
  const runSourceEntry = useMemo(() => (savedRun
    ? caseEntries.find(({ module, requirement, testCase }) => (
      module.id === savedRun.sourceModuleId &&
      requirement.id === savedRun.sourceRequirementId &&
      testCase.id === savedRun.sourceTestCaseId
    ))
    : null), [caseEntries, savedRun])
  const casePickerSource = useMemo(() => source ?? (savedRun ? {
    moduleId: savedRun.sourceModuleId,
    moduleName: runSourceEntry?.module.name || savedRun.sourceModuleId,
    requirementId: savedRun.sourceRequirementId,
    testCaseId: savedRun.sourceTestCaseId,
  } : null), [runSourceEntry, savedRun, source])

  const relatedEntries = useMemo(() => {
    if (!casePickerSource) return []
    const uniqueEntries = new Map()
    caseEntries.forEach((entry) => {
      const { module, requirement, testCase } = entry
      if (
        module.id === casePickerSource.moduleId &&
        requirement.id === casePickerSource.requirementId &&
        testCase.id === casePickerSource.testCaseId
      ) return
      const inScope = scope === 'requirement'
        ? getRequirementFamily(requirement.id) === getRequirementFamily(casePickerSource.requirementId)
        : module.id === casePickerSource.moduleId
      if (inScope) {
        const key = getRegressionCaseKey(module.id, requirement.id, testCase.id)
        if (!uniqueEntries.has(key)) uniqueEntries.set(key, entry)
      }
    })
    return [...uniqueEntries.values()]
  }, [caseEntries, scope, casePickerSource])

  const isDirty = Boolean(activeRun && draftRun && JSON.stringify({
    ...activeRun,
    cases: getUniqueRunCases(activeRun),
  }) !== JSON.stringify(draftRun))
  const selectedCaseCount = relatedEntries.filter(({ module, requirement, testCase }) => (
    selectedCaseKeys.includes(getRegressionCaseKey(module.id, requirement.id, testCase.id))
  )).length

  const getPreviousComparableRun = (run) => {
    if (!run.sourceTestCaseId) return null
    const relatedRuns = runs.filter((item) => (
        item.sourceModuleId === run.sourceModuleId &&
        item.sourceRequirementId === run.sourceRequirementId &&
        item.sourceTestCaseId === run.sourceTestCaseId
    )).sort((left, right) => (
      String(left.createdAt || '').localeCompare(String(right.createdAt || '')) ||
      runs.indexOf(left) - runs.indexOf(right)
    ))
    const runIndex = relatedRuns.findIndex((item) => item.id === run.id)
    return runIndex > 0 ? relatedRuns[runIndex - 1] : null
  }

  const getNewlyFailedCases = (run) => {
    const previousRun = getPreviousComparableRun(run)
    if (!previousRun) return []
    const previousCases = new Map(getUniqueRunCases(previousRun).map((testCase) => [getRegressionCaseIdentity(testCase), testCase]))
    return getUniqueRunCases(run).filter((testCase) => {
      const previousCase = previousCases.get(getRegressionCaseIdentity(testCase))
      return testCase.executed &&
        testCase.status === 'Fail' &&
        previousCase?.executed &&
        previousCase.status === 'Pass'
    })
  }

  const getRunComparison = (run) => {
    const previousRun = getPreviousComparableRun(run)
    if (!previousRun) return null
    const previousSummary = getRunSummary(previousRun)
    const currentSummary = getRunSummary(run)
    return {
      previousRun,
      passDelta: currentSummary.passed - previousSummary.passed,
      failDelta: currentSummary.failed - previousSummary.failed,
      newlyFailedCases: getNewlyFailedCases(run),
    }
  }

  const getRunSourceScenario = (run) => sourceScenarios.get(getRegressionCaseKey(
    run.sourceModuleId,
    run.sourceRequirementId,
    run.sourceTestCaseId,
  )) || ''

  const getRunDisplayName = (run) => {
    const defaultName = `Regression after ${run.sourceTestCaseId}`
    const sourceScenario = getRunSourceScenario(run)
    return sourceScenario && run.name === `${defaultName} · ${sourceScenario}`
      ? defaultName
      : run.name
  }

  const runMatchesFilters = (run) => {
    const summary = getRunSummary(run)
    if (
      runLifecycleFilter !== 'All' &&
      summary.lifecycle !== runLifecycleFilter
    ) return false
    const runCases = Array.isArray(run.cases) ? run.cases : []
    const searchableText = [
      run.name,
      getRunSourceScenario(run),
      run.createdBy,
      run.sourceTestCaseId,
      run.sourceRequirementId,
      run.sourceModuleId,
      run.build,
      run.environment,
      run.sourceIssueUrl,
      summary.lifecycle,
      ...runCases.flatMap((testCase) => [
        testCase.testCaseId,
        testCase.scenario,
        testCase.requirementId,
        testCase.moduleName,
        testCase.subModuleName,
        testCase.status,
      ]),
    ].join(' ').toLowerCase()
    return !runSearch.trim() || searchableText.includes(runSearch.trim().toLowerCase())
  }

  const matchingRuns = runs.filter(runMatchesFilters)
  const visibleRuns = [...matchingRuns]
  visibleRuns.sort((left, right) => {
    if (runSortOrder === 'oldest') return String(left.createdAt || '').localeCompare(String(right.createdAt || ''))
    if (runSortOrder === 'name') return String(left.name || '').localeCompare(String(right.name || ''), undefined, { sensitivity: 'base' })
    if (runSortOrder === 'failures') {
      return getRunSummary(right).failed - getRunSummary(left).failed ||
        String(right.createdAt || '').localeCompare(String(left.createdAt || ''))
    }
    return String(right.createdAt || '').localeCompare(String(left.createdAt || ''))
  })
  const runStatusCounts = useMemo(() => {
    const projectRuns = Array.isArray(project.regressionRuns) ? project.regressionRuns : []
    return projectRuns.reduce((counts, run) => {
      const summary = getRunSummary(run)
      if (summary.lifecycle === 'Planned') counts.planned += 1
      if (summary.lifecycle === 'In Progress') counts.inProgress += 1
      if (summary.lifecycle === 'Completed') counts.completed += 1
      return counts
    }, { planned: 0, inProgress: 0, completed: 0 })
  }, [project.regressionRuns])
  const runLifecycleTabs = [
    { value: 'Planned', label: 'Planned', count: runStatusCounts.planned },
    { value: 'In Progress', label: 'In progress', count: runStatusCounts.inProgress },
    { value: 'Completed', label: 'Completed', count: runStatusCounts.completed },
  ]

  const openRun = async (run) => {
    if (activeRunId === run.id) return
    setActiveRunId(run.id)
    setDraftRun({ ...JSON.parse(JSON.stringify(run)), cases: getUniqueRunCases(run) })
    setLastSavedAt(run.updatedAt || getLatestRunResultUpdate(run)?.updatedAt || run.createdAt || '')
    setUndoStack([])
    setEditingRunId('')
    setViewingHistory(true)
    setError('')
    setSaveMessage('')
  }

  const toggleCase = (entry) => {
    const key = getRegressionCaseKey(entry.module.id, entry.requirement.id, entry.testCase.id)
    setSelectedCaseKeys((current) => current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key])
  }

  const buildSelectedRun = () => {
    if (!source || !sourceEntry || !selectedCaseKeys.length || !runName.trim()) return null
    const now = new Date().toISOString()
    const existingRun = runs.find((run) => run.id === editingRunId)
    const existingCases = new Map(getUniqueRunCases(existingRun).map((testCase) => [testCase.key, testCase]))
    const selectedEntriesByKey = new Map()
    relatedEntries.forEach((entry) => {
      const key = getRegressionCaseKey(entry.module.id, entry.requirement.id, entry.testCase.id)
      if (selectedCaseKeys.includes(key) && !selectedEntriesByKey.has(key)) selectedEntriesByKey.set(key, entry)
    })
    const selectedEntries = [...selectedEntriesByKey.values()]
    if (!selectedEntries.length) return null
    return {
      ...(existingRun ?? {}),
      id: existingRun?.id ?? `regression-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
      name: runName.trim(),
      scope,
      build: build.trim(),
      environment: source.environment,
      phase: source.phase,
      sourceTestCaseId: source.testCaseId,
      sourceRequirementId: source.requirementId,
      sourceModuleId: source.moduleId,
      sourceIssueUrl: source.issueUrl || '',
      createdAt: existingRun?.createdAt ?? now,
      updatedAt: now,
      createdBy: existingRun?.createdBy ?? userName,
      cases: selectedEntries.map(({ module, subModule, requirement, testCase }) => ({
        ...existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id)),
        key: getRegressionCaseKey(module.id, requirement.id, testCase.id),
        testCaseId: testCase.id,
        requirementId: requirement.id,
        moduleId: module.id,
        moduleName: module.name,
        subModuleName: subModule.name,
        scenario: testCase.testScenario || '',
        testSteps: toReadableTestText(testCase.testSteps),
        expectedResult: toReadableTestText(testCase.expectedResult),
        executed: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.executed ?? false,
        status: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.status ?? 'Not Run',
        executedAt: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.executedAt ?? '',
        executedBy: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.executedBy ?? '',
        updatedAt: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.updatedAt ?? '',
        updatedBy: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.updatedBy ?? '',
        resultUpdatedAt: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.resultUpdatedAt ?? '',
        resultUpdatedBy: existingCases.get(getRegressionCaseKey(module.id, requirement.id, testCase.id))?.resultUpdatedBy ?? '',
      })),
    }
  }

  const persistSelectedRun = async (openAfterSave) => {
    if (!canChangeRunSelection) return false
    const run = buildSelectedRun()
    if (!run) return false
    setError('')
    setIsSaving(true)
    try {
      const saved = editingRunId ? await onUpdateRun(run) : await onCreateRun(run)
      if (!saved) {
        setError('The regression run could not be saved. Your selected cases are still shown; please try again.')
        return false
      }
      setEditingRunId(run.id)
      if (openAfterSave) {
        setActiveRunId(run.id)
        setDraftRun(run)
        setLastSavedAt(run.updatedAt || run.createdAt || new Date().toISOString())
        setViewingHistory(false)
        setSaveMessage(editingRunId ? 'Regression case selection updated.' : 'Regression run created. Record each case as you execute it.')
      } else {
        setActiveRunId('')
        setDraftRun(null)
        setViewingHistory(true)
        setSaveMessage('Regression run saved for later.')
        onDismissPrompt()
      }
      return true
    } finally {
      setIsSaving(false)
    }
  }

  const createRun = async (event) => {
    event.preventDefault()
    await persistSelectedRun(true)
  }

  const saveForLater = async () => {
    await persistSelectedRun(false)
  }

  const updateCase = (caseKey, changes) => {
    if (!canExecute) return
    if (draftRun) setUndoStack((current) => [...current.slice(-29), draftRun])
    setDraftRun((current) => ({
      ...current,
      cases: current.cases.map((testCase) => {
        if (testCase.key !== caseKey) return testCase
        const updatedAt = new Date().toISOString()
        const resultWasUpdated = Object.prototype.hasOwnProperty.call(changes, 'status') || changes.executed === false
        const nextCase = {
          ...testCase,
          ...changes,
          updatedAt,
          updatedBy: userName,
          ...(resultWasUpdated ? { resultUpdatedAt: updatedAt, resultUpdatedBy: userName } : {}),
        }
        if (changes.executed === true && !testCase.executedAt) {
          nextCase.executedAt = updatedAt
          nextCase.executedBy = userName
        } else if (changes.executed === false) {
          nextCase.executedAt = ''
          nextCase.executedBy = ''
          nextCase.status = 'Not Run'
        }
        if (changes.status && changes.status !== 'Not Run' && !testCase.executed) {
          nextCase.executed = true
          nextCase.executedAt = updatedAt
          nextCase.executedBy = userName
        }
        return nextCase
      }),
    }))
    setSaveMessage('')
  }

  const startAddingCases = () => {
    if (!canEditRun) return
    setScope(savedRun?.scope === 'module' ? 'module' : 'requirement')
    setAdditionalCaseKeys([])
    setAdditionalCaseSearch('')
    setError('')
    setIsAddingCases(true)
  }

  const toggleAdditionalCase = (entry) => {
    const key = getRegressionCaseKey(entry.module.id, entry.requirement.id, entry.testCase.id)
    setAdditionalCaseKeys((current) => current.includes(key)
      ? current.filter((item) => item !== key)
      : [...current, key])
  }

  const addSelectedCases = () => {
    if (!canEditRun || !savedRun || !additionalCaseKeys.length) return
    const newEntries = relatedEntries.filter(({ module, requirement, testCase }) => (
      additionalCaseKeys.includes(getRegressionCaseKey(module.id, requirement.id, testCase.id)) &&
      !savedRun.cases.some((savedCase) => (
        savedCase.key === getRegressionCaseKey(module.id, requirement.id, testCase.id)
      ))
    ))
    if (!newEntries.length) return
    setUndoStack((current) => [...current.slice(-29), savedRun])
    setDraftRun((current) => ({
      ...current,
      scope,
      cases: [
        ...current.cases,
        ...newEntries.map(({ module, subModule, requirement, testCase }) => ({
          key: getRegressionCaseKey(module.id, requirement.id, testCase.id),
          testCaseId: testCase.id,
          requirementId: requirement.id,
          moduleId: module.id,
          moduleName: module.name,
          subModuleName: subModule.name,
          scenario: testCase.testScenario || '',
          testSteps: toReadableTestText(testCase.testSteps),
          expectedResult: toReadableTestText(testCase.expectedResult),
          executed: false,
          status: 'Not Run',
          executedAt: '',
          executedBy: '',
          updatedAt: '',
          updatedBy: '',
          resultUpdatedAt: '',
          resultUpdatedBy: '',
        })),
      ],
    }))
    setIsAddingCases(false)
    setAdditionalCaseKeys([])
    setSaveMessage('')
  }

  const removeCase = (caseKey) => {
    if (savedRun) setUndoStack((current) => [...current.slice(-29), savedRun])
    setDraftRun((current) => ({
      ...current,
      cases: current.cases.filter((testCase) => testCase.key !== caseKey),
    }))
    setSaveMessage('')
  }

  const filteredRunCases = (run) => {
    const query = runCaseSearch.trim().toLowerCase()
    return run.cases.filter((testCase) => {
      const status = testCase.status || 'Not Run'
      const matchesStatus = runCaseStatusFilter === 'All' || status === runCaseStatusFilter
      const matchesExecution = runCaseExecutionFilter === 'All' ||
        (runCaseExecutionFilter === 'Executed' ? testCase.executed : !testCase.executed)
      const searchableText = [
        testCase.testCaseId,
        testCase.scenario,
        testCase.moduleName,
        testCase.subModuleName,
        testCase.requirementId,
        testCase.testSteps,
        testCase.expectedResult,
      ].join(' ').toLowerCase()
      return matchesStatus && matchesExecution && (!query || searchableText.includes(query))
    })
  }

  const saveRun = async () => {
    if (!draftRun || (!canEditRun && !canExecute)) return false
    if (!isDirty) return true
    setError('')
    setSaveMessage('')
    setIsSaving(true)
    try {
      const updatedAt = new Date().toISOString()
      const updatedRun = { ...draftRun, updatedAt }
      const saved = await onUpdateRun(updatedRun)
      if (!saved) {
        setError('Regression results could not be saved. Your changes are still shown here; try again.')
        return false
      }
      setDraftRun(updatedRun)
      setLastSavedAt(updatedAt)
      setSaveMessage('Regression results saved.')
      setUndoStack([])
      return true
    } finally {
      setIsSaving(false)
    }
  }

  const backFromRun = async () => {
    if (!activeRunId) return
    if (source) {
      setSelectedCaseKeys((activeRun?.cases ?? []).map((testCase) => testCase.key))
      setEditingRunId(activeRunId)
      setActiveRunId('')
      setDraftRun(null)
      setUndoStack([])
      setViewingHistory(false)
      setError('')
      setSaveMessage('')
      return
    }
    setActiveRunId('')
    setDraftRun(null)
    setUndoStack([])
    setEditingRunId('')
    setViewingHistory(true)
    setError('')
    setSaveMessage('')
  }

  const finishRun = async () => {
    setActiveRunId('')
    setDraftRun(null)
    setUndoStack([])
    if (viewingHistory) {
      setError('')
      return
    }
    setEditingRunId('')
    setViewingHistory(true)
    onDismissPrompt()
  }

  const closeRunPopup = () => {
    if (isDirty && !window.confirm('Discard unsaved regression-run changes and close?')) return
    void finishRun()
  }

  const confirmRunDeletion = async () => {
    if (!runToDelete || isDeletingRun) return
    setIsDeletingRun(true)
    setRunDeleteError('')
    try {
      const deleted = await onDeleteRun(runToDelete.id)
      if (deleted) {
        setRunToDelete(null)
      } else {
        setRunDeleteError('The regression run could not be deleted. Try again.')
      }
    } catch (deleteError) {
      setRunDeleteError(deleteError instanceof Error ? deleteError.message : 'The regression run could not be deleted. Try again.')
    } finally {
      setIsDeletingRun(false)
    }
  }

  const renderRunDetails = (run) => {
    const visibleCases = filteredRunCases(run)
    const savedCaseKeys = new Set(run.cases.map((testCase) => testCase.key))
    const additionalEntries = relatedEntries.filter(({ module, subModule, requirement, testCase }) => {
      const key = getRegressionCaseKey(module.id, requirement.id, testCase.id)
      const text = `${testCase.id} ${testCase.testScenario || ''} ${module.name} ${subModule.name} ${requirement.id}`.toLowerCase()
      return !savedCaseKeys.has(key) && (!additionalCaseSearch.trim() || text.includes(additionalCaseSearch.trim().toLowerCase()))
    })
    const additionalScopeEntries = relatedEntries.filter(({ module, requirement, testCase }) => (
      !savedCaseKeys.has(getRegressionCaseKey(module.id, requirement.id, testCase.id))
    ))
    const summary = getRunSummary(run)
    const runComparison = getRunComparison(run)
    const newlyFailedCases = runComparison?.newlyFailedCases ?? []
    const notRunCount = getUniqueRunCases(run).filter((testCase) => (testCase.status || 'Not Run') === 'Not Run').length
    const newlyFailedKeys = new Set(newlyFailedCases.map(getRegressionCaseIdentity))

    return (
      <>
        <div className="regression-run-source">
          <span><strong>Triggered by</strong> {run.sourceTestCaseId} · {run.sourceRequirementId}</span>
          {runSourceEntry?.testCase.testScenario && (
            <span className="regression-run-source-scenario-full">
              <strong>Scenario</strong>
              <span>{runSourceEntry.testCase.testScenario}</span>
            </span>
          )}
          <span><strong>Scope</strong> {run.scope === 'requirement' ? 'Related FR group' : 'Same module'}</span>
        </div>
        <div className="regression-run-overview">
          <span className={`regression-lifecycle regression-lifecycle-${summary.lifecycle.toLowerCase().replace(/\s+/g, '-')}`}>
            {summary.lifecycle}
          </span>
          <span>{summary.executed}/{run.cases.length} executed · {summary.passed} Pass · {summary.blocked} Blocked</span>
          <strong className={summary.failed ? 'regression-failed-summary has-failures' : 'regression-failed-summary'}>
            {summary.failed} failed
          </strong>
          {lastSavedAt && <span className="regression-run-last-saved">
            <strong>Last saved</strong>
            <time dateTime={lastSavedAt}>{new Date(lastSavedAt).toLocaleString()}</time>
          </span>}
        </div>
        {runComparison && <section className="regression-run-comparison" aria-label="Run comparison">
          <div className="regression-run-comparison-heading">
            <span>Compared with previous run</span>
            <strong>{getRunDisplayName(runComparison.previousRun) || 'Previous run'}</strong>
          </div>
          <div className="regression-run-comparison-stats">
            <span className={`regression-run-comparison-stat${runComparison.passDelta > 0 ? ' is-positive' : runComparison.passDelta < 0 ? ' is-negative' : ''}`}>
              <strong>{formatDelta(runComparison.passDelta)}</strong> Pass
            </span>
            <span className={`regression-run-comparison-stat${runComparison.failDelta > 0 ? ' is-negative' : runComparison.failDelta < 0 ? ' is-positive' : ''}`}>
              <strong>{formatDelta(runComparison.failDelta)}</strong> Fail
            </span>
          </div>
          <p className="regression-run-comparison-new-failures">
            <strong>Newly failing:</strong>
            <span>{newlyFailedCases.length ? newlyFailedCases.map((testCase) => testCase.testCaseId).join(', ') : 'None'}</span>
          </p>
        </section>}
        <RegressionRunProgress run={run} />
        <div className="regression-run-table-toolbar">
          <label>
            Search cases
            <input value={runCaseSearch} onChange={(event) => setRunCaseSearch(event.target.value)} placeholder="ID, description, requirement…" />
          </label>
          <label>
            Result
            <select value={runCaseStatusFilter} onChange={(event) => setRunCaseStatusFilter(event.target.value)}>
              {['All', 'Not Run', 'Pass', 'Fail', 'Blocked'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <label>
            Execution
            <select value={runCaseExecutionFilter} onChange={(event) => setRunCaseExecutionFilter(event.target.value)}>
              {['All', 'Executed', 'Not Executed'].map((status) => <option key={status}>{status}</option>)}
            </select>
          </label>
          <button
            type="button"
            className={`secondary-button small${runCaseStatusFilter === 'Fail' ? ' active' : ''}`}
            aria-pressed={runCaseStatusFilter === 'Fail'}
            onClick={() => setRunCaseStatusFilter((current) => current === 'Fail' ? 'All' : 'Fail')}
          >
            {runCaseStatusFilter === 'Fail' ? 'Show all cases' : `Show failed (${summary.failed})`}
          </button>
          <button
            type="button"
            className={`secondary-button small${runCaseStatusFilter === 'Not Run' ? ' active' : ''}`}
            aria-label="Filter regression cases not run"
            aria-pressed={runCaseStatusFilter === 'Not Run'}
            onClick={() => {
              const isShowingNotRun = runCaseStatusFilter === 'Not Run'
              setRunCaseStatusFilter(isShowingNotRun ? 'All' : 'Not Run')
              if (!isShowingNotRun) setRunCaseExecutionFilter('All')
            }}
          >
            Show not run ({notRunCount})
          </button>
          {canEditRun && <button type="button" className="secondary-button small" disabled={isSaving || isAddingCases} onClick={startAddingCases}>Add test cases</button>}
        </div>
        {undoStack.length > 0 && (
          <button
            type="button"
            className="secondary-button small"
            disabled={isSaving || isAddingCases}
            onClick={() => {
              const previousRun = undoStack[undoStack.length - 1]
              setDraftRun(previousRun)
              setUndoStack((current) => current.slice(0, -1))
              setSaveMessage('')
            }}
          >
            Undo last change
          </button>
        )}
        {isAddingCases && (
          <section className="regression-add-cases" aria-label="Add cases to regression run">
            <div className="regression-add-cases-header">
              <strong>Add test cases to this run</strong>
              <label>
                Search
                <input value={additionalCaseSearch} onChange={(event) => setAdditionalCaseSearch(event.target.value)} placeholder="Test case or description…" />
              </label>
            </div>
            <fieldset className="regression-add-scope">
              <legend>Case scope</legend>
              <label>
                <input type="radio" name={`add-scope-${run.id}`} checked={scope === 'requirement'} onChange={() => {
                  setScope('requirement')
                  setAdditionalCaseKeys([])
                }} />
                Related FR group ({getRequirementFamily(casePickerSource?.requirementId)})
              </label>
              <label>
                <input type="radio" name={`add-scope-${run.id}`} checked={scope === 'module'} onChange={() => {
                  setScope('module')
                  setAdditionalCaseKeys([])
                }} />
                Same module ({casePickerSource?.moduleName})
              </label>
            </fieldset>
            <div className="regression-add-case-list">
              {additionalEntries.map(({ module, subModule, requirement, testCase }) => {
                const key = getRegressionCaseKey(module.id, requirement.id, testCase.id)
                return (
                  <label className="regression-add-case-option" key={key}>
                    <input type="checkbox" checked={additionalCaseKeys.includes(key)} disabled={!canEditRun} onChange={() => toggleAdditionalCase({ module, requirement, testCase })} />
                    <span><strong>{testCase.id}</strong><small>{module.name} / {subModule.name} / {requirement.id}</small></span>
                    <span>{testCase.testScenario || 'No description provided'}</span>
                  </label>
                )
              })}
              {!additionalEntries.length && <p className="regression-empty">
                {additionalScopeEntries.length
                  ? 'No additional cases match this search.'
                  : 'There are no more cases available in this scope.'}
              </p>}
            </div>
            <div className="regression-add-case-actions">
              <button type="button" className="secondary-button small" onClick={() => {
                setIsAddingCases(false)
                setAdditionalCaseKeys([])
              }}>Cancel</button>
              <button type="button" className="primary-button small" disabled={!canEditRun || !additionalCaseKeys.length} onClick={addSelectedCases}>
                Add selected ({additionalCaseKeys.length})
              </button>
            </div>
          </section>
        )}
        <div className="regression-run-table-wrap">
          <table className="requirement-table module-case-table regression-run-table">
            <thead>
              <tr>
                <th>Test Case ID</th>
                <th>Description</th>
                <th>Module / Requirement</th>
                <th>Test Steps / Expected Result</th>
                <th>Executed</th>
                <th>Status</th>
                <th>Update Result</th>
                <th>Manage</th>
              </tr>
            </thead>
            <tbody>
              {visibleCases.map((testCase) => {
                const status = testCase.status || 'Not Run'
                const statusClass = status === 'Not Run' ? 'notrun' : status.toLowerCase()
                const hasRecordedResult = testCase.executed ||
                  ['Pass', 'Fail', 'Blocked'].includes(status)
                const resultUpdatedAt = testCase.resultUpdatedAt ||
                  (['Pass', 'Fail', 'Blocked'].includes(status) ? testCase.updatedAt : '')
                const resultUpdatedBy = testCase.resultUpdatedBy || testCase.updatedBy
                const activityAt = resultUpdatedAt || testCase.executedAt
                const activityBy = resultUpdatedAt ? resultUpdatedBy : testCase.executedBy
                return (
                  <tr key={testCase.key}>
                    <td className="regression-table-case-id">
                      <strong>{testCase.testCaseId}</strong>
                      {newlyFailedKeys.has(getRegressionCaseIdentity(testCase)) && (
                        <span className="regression-new-failure-tag">Passed → Failed</span>
                      )}
                      {testCase.executed && (
                        <span
                          className={`regression-case-marker ${getRegressionMarkerTone(status)}`}
                          title={`Regression result: ${status}`}
                          aria-label={`Regression result: ${status}`}
                        >[R]</span>
                      )}
                    </td>
                    <td>{testCase.scenario || 'No description provided'}</td>
                    <td>
                      <strong>{testCase.requirementId}</strong>
                      <small>{testCase.moduleName}{testCase.subModuleName ? ` / ${testCase.subModuleName}` : ''}</small>
                    </td>
                    <td>
                      <details className="regression-test-details">
                        <summary>View steps and expected result</summary>
                        <strong>Steps</strong>
                        <pre>{testCase.testSteps || 'No test steps provided'}</pre>
                        <strong>Expected result</strong>
                        <pre>{testCase.expectedResult || 'No expected result provided'}</pre>
                      </details>
                    </td>
                    <td>
                      <label className="regression-table-checkbox">
                        <input
                          type="checkbox"
                          checked={Boolean(testCase.executed)}
                          disabled={!canExecute || isSaving}
                          onChange={(event) => updateCase(testCase.key, { executed: event.target.checked })}
                        />
                        Yes
                      </label>
                    </td>
                    <td><span className={`status-pill ${statusClass}`}>{status}</span></td>
                    <td>
                      <select
                        className={`regression-table-result status-${statusClass}`}
                        value={status}
                        disabled={!canExecute || isSaving}
                        onChange={(event) => updateCase(testCase.key, { status: event.target.value })}
                      >
                        {['Not Run', 'Pass', 'Fail', 'Blocked'].map((result) => <option key={result}>{result}</option>)}
                      </select>
                      {activityAt && (
                        <small className="regression-execution-meta">
                          {resultUpdatedAt ? 'Result updated' : 'Executed'} by {activityBy || 'Unknown'}
                          {' · '}
                          {new Date(activityAt).toLocaleString()}
                        </small>
                      )}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="secondary-button small regression-remove-case"
                        disabled={!canEditRun || isSaving || hasRecordedResult}
                        title={hasRecordedResult ? 'Clear the execution and result before removing this case.' : 'Remove this unexecuted case from the run.'}
                        aria-label={hasRecordedResult ? `Remove ${testCase.testCaseId}; clear its execution and result first` : `Remove ${testCase.testCaseId} from this run`}
                        onClick={() => removeCase(testCase.key)}
                      >
                        Remove
                      </button>
                      {hasRecordedResult && <small className="regression-remove-hint">Clear result and execution first</small>}
                    </td>
                  </tr>
                )
              })}
              {!visibleCases.length && <tr><td className="regression-table-empty" colSpan={8}>No test cases match these filters.</td></tr>}
            </tbody>
          </table>
        </div>
        {run.cases.some((testCase) => testCase.executed && testCase.status === 'Pass') && (
          <section className="regression-passed-cases" aria-label="Cases passed during this regression run">
            <h3>Executed and passed in this run</h3>
            <ul>
              {run.cases
                .filter((testCase) => testCase.executed && testCase.status === 'Pass')
                .map((testCase) => (
                  <li key={testCase.key}>
                    <strong>{testCase.testCaseId}</strong>
                    <span className={`regression-case-marker ${getRegressionMarkerTone(testCase.status)}`}>[R]</span>
                    <span>{testCase.requirementId} · {testCase.scenario}</span>
                  </li>
                ))}
            </ul>
          </section>
        )}
        <div className="regression-run-summary">
          {`${summary.executed}/${run.cases.length} executed · ${summary.passed} Pass · ${summary.failed} Fail · ${summary.blocked} Blocked`}
        </div>
        {saveMessage && <p className="regression-save-message" role="status">{saveMessage}</p>}
        {error && <p className="regression-error" role="alert">{error}</p>}
        {isSaving && <div className="save-progress-track regression-save-progress" role="progressbar" aria-label="Saving regression results" aria-valuetext="Saving regression results">
          <span />
        </div>}
        <div className="app-modal-actions regression-run-save-actions">
          <SaveStateIndicator
            status={isSaving ? 'saving' : error ? 'error' : isDirty ? 'unsaved' : lastSavedAt ? 'saved' : 'idle'}
            savedAt={lastSavedAt}
          />
          {(canExecute || canEditRun) && <button
            type="button"
            className="primary-button"
            disabled={!isDirty || isSaving || isAddingCases}
            onClick={() => void saveRun()}
          >
            {isSaving ? 'Saving…' : 'Save'}
          </button>}
          {!viewingHistory && <button
            type="button"
            className="secondary-button"
            disabled={isSaving || isAddingCases}
            onClick={() => void finishRun()}
          >
            Done (discard unsaved changes)
          </button>}
        </div>
      </>
    )
  }

  return (
    <section
      className="panel regression-workspace"
      aria-labelledby={!viewingHistory && (savedRun || source) ? 'regression-workspace-title' : undefined}
      aria-label={viewingHistory ? 'Regression runs' : undefined}
    >
        {!viewingHistory && (savedRun || source) && <div className="regression-workspace-header">
          <div>
            <h2 id="regression-workspace-title">
              {savedRun ? getRunDisplayName(savedRun) : 'Choose related test cases'}
            </h2>
            <p>
              {savedRun
                ? `${savedRun.cases.length} case${savedRun.cases.length === 1 ? '' : 's'} · ${savedRun.environment || 'Environment not set'}${savedRun.build ? ` · ${savedRun.build}` : ''}`
                : `Retest passed for ${source.testCaseId}. Choose cases from the related FR group or select the same module.`}
            </p>
          </div>
          {activeRunId && <button type="button" className="secondary-button small" disabled={isSaving} onClick={() => void backFromRun()}>
            {source ? 'Back to selection' : 'Back to runs'}
          </button>}
        </div>}

        {savedRun && !viewingHistory ? renderRunDetails(savedRun) : null}
        {source && !viewingHistory && !activeRunId ? (
          <form onSubmit={createRun}>
            <div className="regression-run-form">
              <label>
                Regression run name
                <input required disabled={!canChangeRunSelection} value={runName} onChange={(event) => setRunName(event.target.value)} />
              </label>
              <label>
                Build / version (optional)
                <input disabled={!canChangeRunSelection} value={build} onChange={(event) => setBuild(event.target.value)} placeholder="e.g. 2.4.0-rc1" />
              </label>
              <fieldset>
                <legend>Related cases</legend>
                <label className="regression-scope-option">
                  <input type="radio" name="regression-scope" checked={scope === 'requirement'} disabled={!canChangeRunSelection} onChange={() => setScope('requirement')} />
                  Related FR group ({getRequirementFamily(source.requirementId)})
                </label>
                <label className="regression-scope-option">
                  <input type="radio" name="regression-scope" checked={scope === 'module'} disabled={!canChangeRunSelection} onChange={() => setScope('module')} />
                  Same module ({source.moduleName})
                </label>
              </fieldset>
            </div>
            <div className="regression-case-picker">
              {relatedEntries.map(({ module, subModule, requirement, testCase }) => {
                const key = getRegressionCaseKey(module.id, requirement.id, testCase.id)
                return (
                  <article className="regression-case-option" key={key}>
                    <label className="regression-case-choice">
                      <input
                        type="checkbox"
                        checked={selectedCaseKeys.includes(key)}
                        disabled={!canChangeRunSelection}
                        onChange={() => toggleCase({ module, requirement, testCase })}
                      />
                      <span><strong>{testCase.id}</strong><small>{module.name} / {subModule.name} / {requirement.id}</small></span>
                    </label>
                    <div className="regression-case-option-details">
                      <span>{testCase.testScenario || 'No scenario provided'}</span>
                      <details className="regression-test-details" open={selectedCaseKeys.includes(key)}>
                        <summary>Test steps and expected result</summary>
                        <strong>Steps</strong>
                        <pre>{toReadableTestText(testCase.testSteps) || 'No test steps provided'}</pre>
                        <strong>Expected result</strong>
                        <pre>{toReadableTestText(testCase.expectedResult) || 'No expected result provided'}</pre>
                      </details>
                    </div>
                  </article>
                )
              })}
              {!relatedEntries.length && <p className="regression-empty">
                {scope === 'requirement'
                  ? 'No other cases were found in this FR group. Expand to the same module.'
                  : 'No other cases were found in this module.'}
              </p>}
            </div>
            {error && <p className="regression-error" role="alert">{error}</p>}
            <div className="app-modal-actions regression-create-actions">
              <button type="button" className="secondary-button" disabled={!canChangeRunSelection || !selectedCaseCount || !runName.trim() || isSaving} onClick={() => void saveForLater()}>
                {isSaving ? 'Saving…' : 'Not now'}
              </button>
              <button type="submit" className="primary-button" disabled={!canChangeRunSelection || !selectedCaseCount || !runName.trim() || isSaving}>
                {isSaving ? 'Saving…' : `${editingRunId ? 'Update run' : 'Create run'} (${selectedCaseCount} selected)`}
              </button>
            </div>
          </form>
        ) : (
          <>
            <div className="regression-runs-sticky-header">
              {runs.length > 0 && (
                <div className="regression-run-tabs" role="group" aria-label="Filter regression runs by status">
                  {runLifecycleTabs.map((tab) => (
                    <button
                      type="button"
                      className="regression-run-tab"
                      key={tab.value}
                      aria-pressed={runLifecycleFilter === tab.value}
                      onClick={() => setRunLifecycleFilter(tab.value)}
                    >
                      <span>{tab.label}</span>
                      <span className="regression-run-tab-count">{tab.count}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {runs.length > 0 && (
              <div className="regression-run-filters" role="search" aria-label="Search and sort regression runs">
                <label>
                  Search runs
                  <input
                    type="search"
                    value={runSearch}
                    onChange={(event) => setRunSearch(event.target.value)}
                    placeholder="Name, scenario, case, build..."
                    aria-label="Search regression runs"
                  />
                </label>
                <div className="regression-run-sort" role="group" aria-label="Sort regression runs">
                  <span>Sort by</span>
                  {[
                    { value: 'newest', label: 'Newest', ariaLabel: 'Sort regression runs by newest' },
                    { value: 'oldest', label: 'Oldest', ariaLabel: 'Sort regression runs by oldest' },
                    { value: 'name', label: 'Name A–Z', ariaLabel: 'Sort regression runs by name' },
                    { value: 'failures', label: 'Most failures', ariaLabel: 'Sort regression runs by failures' },
                  ].map((sortOption) => (
                    <button
                      type="button"
                      className="secondary-button small"
                      key={sortOption.value}
                      aria-label={sortOption.ariaLabel}
                      aria-pressed={runSortOrder === sortOption.value}
                      onClick={() => setRunSortOrder(sortOption.value)}
                    >
                      {sortOption.label}
                    </button>
                  ))}
                </div>
                <p className="regression-run-results-count" role="status" aria-live="polite">
                  Showing <strong>{visibleRuns.length}</strong> of <strong>{runs.length}</strong> runs
                </p>
              </div>
            )}
            <div className="regression-run-list">
              {visibleRuns.map((run) => {
                const summary = getRunSummary(run)
                const newlyFailedCount = getNewlyFailedCases(run).length
                const sourceScenario = getRunSourceScenario(run)
                const latestResultUpdate = getLatestRunResultUpdate(run)
                const runLastSavedAt = run.updatedAt || latestResultUpdate?.updatedAt || run.createdAt
                const tileTone = summary.failed > 0
                  ? ' has-failures'
                  : summary.lifecycle === 'Completed'
                    ? ' completed-no-failures'
                    : summary.lifecycle === 'In Progress' ? ' is-in-progress' : ' is-planned'
                const isSelected = activeRunId === run.id
                return (
                  <article className={`regression-run-tile${tileTone}${isSelected ? ' is-selected' : ''}`} key={run.id}>
                    <button
                      type="button"
                      className="regression-saved-run"
                      aria-haspopup="dialog"
                      aria-pressed={isSelected}
                      disabled={isAddingCases || isSaving}
                      onClick={() => void openRun(run)}
                    >
                      <span>
                        <strong>{getRunDisplayName(run)}</strong>
                        {sourceScenario && <small className="regression-run-source-scenario" title={sourceScenario}>
                          <strong>Scenario:</strong> {sourceScenario}
                        </small>}
                        <small className="regression-run-tile-meta">
                          Created: {new Date(run.createdAt).toLocaleString()}{run.createdBy ? ` · By: ${run.createdBy}` : ''}
                        </small>
                        {latestResultUpdate && <small className="regression-run-tile-meta">
                          Last updated: {new Date(latestResultUpdate.updatedAt).toLocaleString()}
                          {latestResultUpdate.updatedBy ? ` · By: ${latestResultUpdate.updatedBy}` : ''}
                        </small>}
                        {runLastSavedAt && <small className="regression-run-tile-meta regression-run-tile-saved-at">
                          Last saved: {new Date(runLastSavedAt).toLocaleString()}
                        </small>}
                        <small className="regression-run-tile-meta">
                          Where: {[run.phase, run.environment, run.build && `Build ${run.build}`].filter(Boolean).join(' · ') || 'Environment not set'}
                        </small>
                      </span>
                      <span className="regression-run-tile-summary">
                        {isSelected && <span className="regression-run-selected-badge">Selected run</span>}
                        <span className={`regression-lifecycle regression-lifecycle-${summary.lifecycle.toLowerCase().replace(/\s+/g, '-')}${summary.lifecycle === 'Completed' ? summary.failed ? ' regression-lifecycle-failed' : ' regression-lifecycle-passed' : ''}`}>
                          {summary.lifecycle === 'Completed'
                            ? `Completed · ${summary.failed ? 'Failed' : 'Passed'}`
                            : summary.lifecycle}
                        </span>
                        <RegressionRunProgress run={run} />
                        <strong className={summary.failed ? 'regression-failed-summary has-failures' : 'regression-failed-summary'}>
                          {summary.failed} failed
                        </strong>
                        <small>{run.cases.length} cases · {summary.executed} executed · {summary.passed} Pass · {summary.blocked} Blocked</small>
                        {newlyFailedCount > 0 && <small className="regression-new-failure-count">{newlyFailedCount} passed before, failed now</small>}
                      </span>
                    </button>
                    {(viewingHistory || canDeleteRun) && <div className="regression-run-tile-actions">
                      {viewingHistory && summary.lifecycle !== 'Completed' && (
                        <button
                          type="button"
                          className={`regression-run-action ${summary.lifecycle === 'In Progress' ? 'regression-run-action-continue' : 'regression-run-action-start'}`}
                          aria-label={`${summary.lifecycle === 'In Progress' ? 'Continue' : 'Start'} regression run ${getRunDisplayName(run)}`}
                          title={`${summary.lifecycle === 'In Progress' ? 'Continue' : 'Start'} ${getRunDisplayName(run)}`}
                          disabled={isAddingCases || isSaving}
                          onClick={() => void openRun(run)}
                        >
                          <RegressionRunActionIcon action={summary.lifecycle === 'In Progress' ? 'continue' : 'start'} />
                          <span>{summary.lifecycle === 'In Progress' ? 'Continue run' : 'Start run'}</span>
                        </button>
                      )}
                      {viewingHistory && (
                        <button
                          type="button"
                          className="regression-run-action regression-run-action-view"
                          aria-label={`View regression run ${getRunDisplayName(run)}`}
                          title={`View ${getRunDisplayName(run)}`}
                          disabled={isAddingCases || isSaving}
                          onClick={() => void openRun(run)}
                        >
                          <RegressionRunActionIcon action="view" />
                          <span>View run</span>
                        </button>
                      )}
                      {canDeleteRun && (
                        <button
                          type="button"
                          className="regression-run-action regression-run-action-delete"
                          disabled={isSaving || isAddingCases || isDeletingRun}
                          aria-label={`Delete regression run ${getRunDisplayName(run)}`}
                          title={`Delete ${getRunDisplayName(run)}`}
                          onClick={() => {
                            setRunDeleteError('')
                            setRunToDelete(run)
                          }}
                        >
                          <RegressionRunActionIcon action="delete" />
                          <span>Delete</span>
                        </button>
                      )}
                    </div>}
                  </article>
                )
              })}
              {!visibleRuns.length && <p className="regression-empty">
                {runs.length ? 'No regression runs match these filters.' : 'No regression runs have been recorded for this project.'}
              </p>}
            </div>
            {saveMessage && <p className="regression-save-message" role="status">{saveMessage}</p>}
          </>
        )}
        {activeRun && viewingHistory && savedRun && createPortal((
          <div className="regression-run-popup-backdrop" role="presentation">
            <section
              className="regression-run-popup"
              role="dialog"
              aria-modal="true"
              aria-label={`Regression run ${getRunDisplayName(savedRun)}`}
              onClick={(event) => event.stopPropagation()}
            >
              <header className="regression-run-popup-header">
                <div>
                  <p className="eyebrow">SELECTED REGRESSION RUN</p>
                  <h2>{getRunDisplayName(savedRun)}</h2>
                  <p>{savedRun.cases.length} cases · {getRunSummary(savedRun).failed} failed</p>
                </div>
                <button
                  type="button"
                  className="regression-run-popup-close"
                  aria-label="Close regression run"
                  title={isDirty ? 'Close and discard unsaved changes.' : 'Close regression run'}
                  disabled={isSaving || isAddingCases}
                  onClick={closeRunPopup}
                >
                  ×
                </button>
              </header>
              <div className="regression-run-popup-content">
                {renderRunDetails(savedRun)}
              </div>
            </section>
          </div>
        ), document.body)}
        {runToDelete && (
          <div className="app-modal-backdrop delete-confirmation-backdrop" role="presentation">
            <section
              className="app-modal confirmation-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="regression-run-delete-title"
              aria-describedby="regression-run-delete-message"
              onClick={(event) => event.stopPropagation()}
            >
              <p className="eyebrow">CONFIRM ACTION</p>
              <h2 id="regression-run-delete-title">Delete regression run?</h2>
              <p id="regression-run-delete-message">
                Permanently delete “{getRunDisplayName(runToDelete)}” and its execution results? This cannot be undone.
              </p>
              {runDeleteError && <p className="regression-error" role="alert">{runDeleteError}</p>}
              <div className="app-modal-actions">
                <button
                  type="button"
                  className="secondary-button"
                  disabled={isDeletingRun}
                  onClick={() => setRunToDelete(null)}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  className="primary-button danger-confirm-button"
                  disabled={isDeletingRun}
                  onClick={() => void confirmRunDeletion()}
                >
                  {isDeletingRun ? 'Deleting…' : 'Delete'}
                </button>
              </div>
            </section>
          </div>
        )}
    </section>
  )
}
