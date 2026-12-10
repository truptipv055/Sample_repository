import { createElement, forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import * as XLSX from 'xlsx'
import {
  getPhaseResultText,
  reportColumns,
  reportExportColumns,
  toExcelReportRow,
  toExcelUatReportRow,
} from './reportColumns'
import { parseTsv } from './parseTsv'
import { matchesSearchQuery } from './search'
import { appendTestCaseMetadataOptions } from './testCaseMetadata'
import { applyUatBulkEdits, getUatCaseEntries, getUatTestCaseRecords } from './uatMetadata'
import { buildReportInfoRows } from './reportInfo'
import { getDuplicateRequirementWarnings, getDuplicateScenarioWarnings, getExecutionTrend } from './projectInsights'
import RegressionRuns from './RegressionRuns'
import SaveStateIndicator from './SaveStateIndicator'
import {
  createProjectBoard,
  getProjectBoards,
  getProjectForBoard,
  getTeamBoardName,
  saveActiveBoardToProject,
} from '../projectBoards'
import {
  compressScreenshot,
  isSupportedVideo,
  MAX_VIDEO_BYTES,
} from './executionEvidence'
import './App.css'
import './phase-results.css'
import './admin-board.css'
import AutomationRepository from './AutomationRepository'
import {
  accessControlModules,
  accessControlFeatures,
  createDefaultFeaturePermissions,
  featureViewForAppView,
} from './accessControlConfig'

const accessControlCoreActions = new Set([
  'view',
  'create',
  'create_test_case',
  'create_run',
  'create_folder',
  'create_file',
  'update',
  'edit_test_case',
  'edit_run',
  'rename_folder',
  'edit_file',
  'delete',
  'delete_test_case',
  'delete_run',
  'delete_folder',
  'delete_file',
])

const executionOptions = ['Pass', 'Fail', 'Not Run', 'Blocked']
const executionEnvironmentOptions = ['Development', 'QA', 'UAT', 'Production']
const testPhaseOptions = ['Phase 1', 'Phase 2', 'Phase 3']
const testCaseTypeOptions = ['Positive', 'Negative', 'Edge Case']
const requirementStatusOptions = ['Open', 'In Review', 'Ready for Test', 'Closed']
const minimumPasswordLength = 8
const defaultRolePermissions = {
  admin: { view: true, create: true, update: true, delete: true, export: true },
  qa_engineer: { view: true, create: true, update: true, delete: false, export: true },
  viewer: { view: true, create: false, update: false, delete: false, export: true },
}
const defaultFeaturePermissionMatrix = createDefaultFeaturePermissions(defaultRolePermissions)
const emptyExecutionEvidenceDraft = {
  pendingEvidenceByPhase: {},
  pendingEvidenceRemovalIdsByPhase: {},
}
const getExecutionEvidenceDraftKey = (userKey, projectId, testCaseId, executionMode) => (
  `${userKey}\u0000${projectId}\u0000${testCaseId}\u0000${executionMode}`
)

const inAppUserGuideSections = [
  {
    title: 'Roles and permissions',
    tag: 'Read this first',
    steps: [
      'Admin: full CRUD for users, projects, hierarchy, requirements, test cases, tickets, and repositories; manage execution, archive/restore, audit history, and backups.',
      'QA Engineer starts with the existing screen-specific defaults. Admins can configure individual screen actions in Access Control. QA cannot manage users, projects, backups, or approvals.',
      'Viewer starts with the existing view and export defaults. Admins can configure each available screen action; sensitive administration and approvals remain Admin-only.',
      'QA Engineers can create and rename repository folders/files, update Drafts, create revisions, and submit changes for Admin review. Repository deletion follows the Delete permission configured by an Admin; review and approval remain Admin-only.',
      'All roles can use the User Guide, change their own password, mark their personal notifications read, and clear them. Admins configure per-screen actions from Access Control; sensitive Admin functions remain restricted.',
    ],
  },
  {
    title: 'Navigate the application',
    steps: [
      'Choose Test Board in the sidebar to review project progress. Open any active project listed beneath Test Board; Admins also see archived projects.',
      'Choose Automation Library to browse project automation files. Folder, file, review-submission, deletion, and export actions follow their individual permissions; only Admins can review submissions.',
      'Admins use Admin → Access Control to configure actions for each screen for QA Engineers and Viewers. Admin access stays full; user/role administration, project administration, backups, and approvals remain Admin-only.',
      'Inside a project, use Internal Test Cases, UAT Test Cases, and Execution Report in the top workspace tabs.',
      'Open User Guide for help and Notifications for messages assigned to your account. Use the profile controls to change your password or sign out.',
      'Collapse the sidebar when more table space is needed. Tables and work areas may scroll separately.',
    ],
  },
  {
    title: 'Project automation repository',
    tag: 'Automation Library',
    steps: [
      'Select a project to browse its folders and files. Create, rename, and delete actions follow configured role permissions. QA Engineers can update Drafts and create revisions; only Admins can review submissions.',
      'Edit and save a Draft, then submit it for Admin review. Drafts are editable by Admins and QA Engineers; versions In Review are visible but locked until Admin review. Admins are notified of submissions, and the file author is notified after approval or a request for changes. QA Engineers and Viewers cannot approve.',
      'Select Edit on an approved file to start a new Draft from the latest approved version. Use version history to compare it with the previous approved version; approved code remains unchanged until the Draft is approved.',
      'Admins can copy approved templates from another active project. Copies are new Drafts in the destination project; the source stays unchanged.',
      'Users with Automation Library Export permission can export approved files as a ZIP. Test Tracker does not execute repository code.',
    ],
  },
  {
    title: 'Read the Test Board',
    steps: [
      'Choose a project and select Results phase: All phases or a single phase.',
      'Review schedule health, timeline, execution completion, case counts, and Pass/Fail/Blocked/Not Run totals.',
      'Select a result count to drill into matching test cases. Open a case to inspect its details; Viewers remain read-only.',
      'Use results by phase, environment, and module to identify coverage gaps. Report and automation exports follow their screen-specific Export permissions.',
    ],
  },
  {
    title: 'Choose a project workflow',
    steps: [
      'Structured: Modules → Submodules → Functional Requirements → Test Cases.',
      'Flat: manage test cases without a module/submodule hierarchy.',
      'Agile: Epics → Stories / Work Items → Test Cases; optional Test Runs supports cycles and iterations.',
      'Admins select the workflow when creating a project. New Structured projects start empty; Flat and Agile projects open their case workspace directly.',
    ],
  },
  {
    title: 'Create a project and its structure',
    tag: 'Admin',
    steps: [
      'Open Admin → Create Project. Enter a name, start/end dates, and workflow. End date must not precede start date.',
      'Optionally add the GitLab project home URL (HTTP(S), project page only; no credentials or query string). This is used to prefill a GitLab issue form when a test fails.',
      'For Structured, add a Module, select it, add a Submodule, then add requirements and test cases. For Agile, add Epics and Stories. Flat projects can add cases directly.',
      'Use Admin project controls to edit project information or archive a completed project. Archived projects are read-only until restored.',
    ],
  },
  {
    title: 'Create and maintain test cases',
    tag: 'Admin and QA · creation is Admin-only',
    steps: [
      'In Internal Test Cases, Admins and QA Engineers can use Add TC for new cases and Edit TC for existing cases.',
      'Complete the required ID, type, scenario, preconditions, steps, and expected result. Add input data, tags, and priority when relevant.',
      'The row-based editor supports multiple rows and tab-separated paste from Excel. Review required-field errors, duplicates, and the affected-case preview before saving.',
      'Internal and UAT Test Cases open in Table by default. Use Board to scan cases by workflow status; returning to either workspace resets to Table. Select a case ID to open execution details.',
      'Test-case creation, editing, deletion, and execution updates follow their individual screen permissions configured by an Admin. Project hierarchy changes remain Admin-only.',
    ],
  },
  {
    title: 'Execute internal tests',
    tag: 'Admin and QA',
    steps: [
      'Open a case; choose Phase 1, Phase 2, or Phase 3 and the execution environment.',
      'Record Pass, Fail, Blocked, or Not Run. Do not select Pass unless expected behavior was verified.',
      'Fail and Blocked require remarks. Add evidence and a GitLab issue link when available, then select Update and wait for the saved status.',
      'Each phase/environment result has its own saved state and history. Resolve any save conflict by reviewing the latest version before overwriting.',
      'For a failed execution, use Create GitLab issue to open a prefilled issue form, create the issue in GitLab, then paste and save its URL on the failed execution.',
      'When a previously failed case is rerun and saved as Pass, choose related cases from the same FR or expand to the module. Create a regression run and record each case as executed with its result.',
      'Open Regression Runs from the project tabs to review saved runs. Regression results are separate from Phase 1–3 results.',
    ],
  },
  {
    title: 'Prepare and execute UAT',
    steps: [
      'An Admin or QA selects cases for UAT in the case editor and saves.',
      'Open the UAT Test Cases tab to search/filter, export, and review the UAT-only set. Viewers can export data but cannot change it.',
      'Open a case to record its UAT result. UAT execution is separate from Phase 1–3.',
      'Authorized editors can maintain UAT content. Clearing a case’s UAT selection removes it from the UAT set but does not delete the internal case.',
      'Admin and QA users can choose Export UAT Excel to download UAT cases and execution details.',
    ],
  },
  {
    title: 'Filter and export the Execution Report',
    steps: [
      'Open Execution Report. Search by requirement, test case, or executor; filter by Executor, Result, Phase, and Environment. The report includes users recorded on saved execution results.',
      'Use the report table and record count to review results matching the current search and filters.',
      'Use Failures first to move failed cases to the top. Click a failed test-case ID to open its details. If no rows match, use Reset filters in the empty state.',
      'Select Export filtered Excel to export only rows matching the current search and filters. The workbook filename includes the project and Execution Report.',
      'Choose All in each filter and clear search to return to the full report. Saved-filter controls are not part of the current report screen.',
      'Verify project and scope before sharing an export. Cases without a result appear as Not Run in applicable summaries/exports.',
    ],
  },
  {
    title: 'Use AI-assisted test-case drafting',
    tag: 'Admin-only · optional Ollama',
    steps: [
      'When adding test cases, choose Generate with AI. Enter a functional requirement and acceptance criteria.',
      'Choose Positive, Negative, and/or Edge Case and request 1–5 cases per type.',
      'Treat the response as a draft: verify accuracy, steps, expected results, IDs, and required fields; review duplicates.',
      'Select Review TC to move drafts into the editor and save through the normal workflow. Drafts are not automatically saved.',
      'Ollama must be configured on the API host. Do not send confidential specifications to an unapproved model/service.',
    ],
  },
  {
    title: 'Use Test Runs (Agile)',
    tag: 'Admin and QA',
    steps: [
      'Admins create cycles with a descriptive name and select test cases.',
      'Select the cycle and record result, input data, notes, evidence, bug link, and step outcomes where available.',
      'QA Engineers and Admins can add input iterations and compare the selected cycle with a previous cycle.',
      'Cycle execution is separate from phase and UAT results. Admin controls cycle setup; QA can record execution.',
    ],
  },
  {
    title: 'Notifications and account security',
    steps: [
      'Notifications are personal to the signed-in user and may report assignments or result changes. Select a notification to mark it read, then choose Clear to remove it from your list. Mark all read is also available.',
      'Change password requires the current password. If it is forgotten, ask an Admin to reset it in User Management.',
      'Passwords are 1–128 characters; sessions expire after 12 hours. Sign out on shared devices.',
    ],
  },
  {
    title: 'Admin: users, projects, history, and backups',
    tag: 'Admin',
    steps: [
      'Create users with a unique 3–32 character username, password, and least-privilege role. User Management can edit roles, reset passwords, or remove accounts.',
      'Project Timeline helps search, sort, inspect, and open projects on Test Board. Archive retains data; restore makes a project active again.',
      'Permanent deletion is limited to archived projects and cannot be undone. Confirm retention and backup needs first.',
      'History & Activity Log supports review of recorded actions, dates, and changed test-case fields.',
      'Project backup exports project JSON only—not accounts/passwords/sessions. Restore replaces matching project IDs and adds new IDs; projects absent from the file and user accounts remain unchanged.',
    ],
  },
  {
    title: 'Good practice and troubleshooting',
    steps: [
      'Use stable IDs, clear steps, observable expected results, and accurate UAT metadata. Add remarks/evidence for failures and blockers.',
      'Before a bulk edit, review selected rows and the change preview. Before export, verify project, phase, result, and environment filters.',
      'Do not assume AI drafts are correct, mark an unexecuted case as Pass, or permanently delete a project without checking retention requirements.',
      'If a result is unsaved, verify phase/environment, required remarks, and Update status. For a conflict, review the latest saved case.',
      'If UAT is empty, confirm cases were marked for UAT and saved. If AI is unavailable, check Ollama/model configuration.',
    ],
  },
]

const ClearableField = forwardRef(function ClearableField({ as = 'input', ...props }, forwardedRef) {
  const fieldRef = useRef(null)
  const [uncontrolledValue, setUncontrolledValue] = useState(props.defaultValue ?? '')
  useImperativeHandle(forwardedRef, () => fieldRef.current)

  const {
    'aria-label': ariaLabel,
    defaultValue,
    disabled,
    name,
    onChange,
    placeholder,
    readOnly,
    type = 'text',
    value,
    ...fieldProps
  } = props
  const isTextField = as === 'textarea' || ['text', 'search', 'email', 'url', 'tel'].includes(type)
  const canClear = isTextField && !disabled && !readOnly
  const currentValue = value === undefined ? uncontrolledValue : value

  const handleChange = (event) => {
    if (value === undefined) setUncontrolledValue(event.currentTarget.value)
    onChange?.(event)
  }

  const field = createElement(as, {
    ...fieldProps,
    ...(as === 'input' ? { type } : {}),
    ...(defaultValue !== undefined ? { defaultValue } : {}),
    ...(value !== undefined ? { value } : {}),
    disabled,
    name,
    onChange: canClear ? handleChange : onChange,
    placeholder,
    readOnly,
    ref: canClear ? fieldRef : forwardedRef,
    'aria-label': ariaLabel,
  })
  if (!canClear) return field

  const clearField = () => {
    const element = fieldRef.current
    if (!element) return

    setUncontrolledValue('')
    const prototype = as === 'textarea' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(element, '')
    element.dispatchEvent(new Event('input', { bubbles: true }))
    element.focus()
  }

  return (
    <span className={`clearable-field${as === 'textarea' ? ' clearable-field-textarea' : ''}`}>
      {field}
      {String(currentValue ?? '').length > 0 && (
        <button
          type="button"
          className="clearable-field-button"
          aria-label={`Clear ${ariaLabel || name || placeholder || 'field'}`}
          title="Clear field"
          onMouseDown={(event) => event.preventDefault()}
          onClick={clearField}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </span>
  )
})

const ClearableInput = forwardRef((props, ref) => (
  <ClearableField {...props} ref={ref} />
))

const ClearableTextarea = forwardRef((props, ref) => (
  <ClearableField {...props} as="textarea" ref={ref} />
))

function PasswordField(props) {
  const [visible, setVisible] = useState(false)
  const label = props['aria-label'] || props.placeholder || 'password'

  return (
    <span className="password-input-wrap">
      <ClearableInput {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="password-toggle-button"
        aria-label={`${visible ? 'Hide' : 'Show'} ${label}`}
        title={`${visible ? 'Hide' : 'Show'} ${label}`}
        onClick={() => setVisible((current) => !current)}
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
          {visible ? (
            <>
              <path d="M3 3l18 18M10.6 10.6a2 2 0 002.8 2.8" />
              <path d="M9.9 5.2A10.9 10.9 0 0112 5c5.5 0 9 7 9 7a16 16 0 01-3.1 3.8M6.2 6.2C3.9 7.8 3 12 3 12s3.5 7 9 7a10.7 10.7 0 004.1-.8" />
            </>
          ) : (
            <path d="M2.5 12s3.5-7 9.5-7 9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z" />
          )}
          {!visible && <circle cx="12" cy="12" r="3" />}
        </svg>
      </button>
    </span>
  )
}

const formatAiRequirementDescription = (requirement, acceptanceCriteria) => [
  `Functional Requirement:\n${requirement.trim()}`,
  `Acceptance Criteria:\n${acceptanceCriteria.trim()}`,
].join('\n\n')

const resizeBulkEditorField = (element) => {
  if (!element) return
  element.style.width = '100%'

  if (element.tagName === 'TEXTAREA') {
    const rowTextareas = Array.from(element.closest('tr')?.querySelectorAll('textarea') ?? [element])
    rowTextareas.forEach((textarea) => {
      textarea.style.height = 'auto'
    })
    const rowHeight = Math.max(42, ...rowTextareas.map((textarea) => (
      textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight
    )))
    rowTextareas.forEach((textarea) => {
      textarea.style.height = `${rowHeight}px`
      textarea.style.overflowY = 'hidden'
    })
  }
}

const boardColumns = [
  { id: 'pass', status: 'Pass', label: 'Pass' },
  { id: 'fail', status: 'Fail', label: 'Fail' },
  { id: 'not-run', status: 'Not Run', label: 'Not Run' },
]
const moduleKanbanColumns = [
  ...boardColumns.slice(0, 2),
  { id: 'mixed', status: 'Mixed', label: 'Mixed phases' },
  boardColumns[2],
]
const optionalModuleCaseColumns = [
  { key: 'testCaseType', label: 'Type' },
  { key: 'executedBy', label: 'Executed By' },
  { key: 'executedOn', label: 'Executed On' },
]
const pinnedModuleCaseColumns = ['testCase', 'scenario']
const pinnedModuleCaseColumnWidthVariables = {
  testCase: '--module-case-testcase-width',
  scenario: '--module-case-scenario-width',
}
const moduleCaseColumnDefinitions = [
  { key: 'testCase', label: 'ID' },
  { key: 'scenario', label: 'Test Scenario' },
  { key: 'phase1', label: 'Phase 1 Result', phase: 'Phase 1' },
  { key: 'phase2', label: 'Phase 2 Result', phase: 'Phase 2' },
  { key: 'phase3', label: 'Phase 3 Result', phase: 'Phase 3' },
  { key: 'bug', label: 'Bug' },
  ...optionalModuleCaseColumns,
]
const uatModuleCaseColumnDefinitions = [
  { key: 'testCase', label: 'ID' },
  { key: 'scenario', label: 'Test Scenario' },
  { key: 'uatResult', label: 'UAT Result' },
  { key: 'bug', label: 'Bug' },
]
const uatKanbanColumns = [
  { id: 'pass', status: 'Pass', label: 'Pass' },
  { id: 'fail', status: 'Fail', label: 'Fail' },
  { id: 'blocked', status: 'Blocked', label: 'Blocked' },
  { id: 'not-run', status: 'Not Run', label: 'Not Run' },
]

const getPhaseResultEntries = (testCase, phase) => {
  const saved = testCase.phaseResults?.[phase]
  if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
    if (typeof saved.status === 'string') return [{ ...saved, environment: saved.environment || '' }]
    return Object.entries(saved).flatMap(([environment, result]) => (
      result && typeof result === 'object' && typeof result.status === 'string'
        ? [{ ...result, environment: result.environment || environment }]
        : []
    ))
  }
  if (testCase.testPhase === phase && testCase.tester1 && testCase.tester1 !== 'Not Run') {
    return [{
      status: testCase.tester1,
      executedBy: testCase.executedBy,
      executedOn: testCase.executedOn,
      environment: testCase.executionEnvironment || '',
      retestStatus: testCase.retestStatus,
      retestReadyAt: testCase.retestReadyAt,
      retestIssueUrl: testCase.retestIssueUrl,
      evidenceAttachments: testCase.evidenceAttachments ?? [],
      bugIdLink: testCase.bugIdLink || '',
    }]
  }
  return []
}

const getTestCaseExecutors = (testCase) => {
  const resultExecutors = testPhaseOptions.flatMap((phase) => getPhaseResultEntries(testCase, phase))
    .filter((result) => result.status && result.status !== 'Not Run')
    .map((result) => String(result.executedBy ?? '').trim())
    .filter(Boolean)
  if (resultExecutors.length) return [...new Set(resultExecutors)]

  const historyExecutors = (Array.isArray(testCase.executionHistory) ? testCase.executionHistory : [])
    .filter((entry) => entry.status && entry.status !== 'Not Run')
    .map((entry) => String(entry.executedBy ?? '').trim())
    .filter(Boolean)
  if (historyExecutors.length) return [...new Set(historyExecutors)]

  return String(testCase.executedBy ?? '').trim() ? [String(testCase.executedBy).trim()] : []
}

const getPhaseResult = (testCase, phase, environment) => {
  const entries = getPhaseResultEntries(testCase, phase)
  if (environment !== undefined) {
    return entries.find((entry) => (entry.environment || '') === environment) || null
  }

  return entries.reduce((latest, entry) => {
    const entryTime = Date.parse(entry.updatedOn || entry.executedOn || '') || 0
    const latestTime = Date.parse(latest?.updatedOn || latest?.executedOn || '') || 0
    return !latest || entryTime >= latestTime ? entry : latest
  }, null)
}

const getUatExecutionResult = (testCase) => (
  testCase?.uatResult && typeof testCase.uatResult === 'object' ? testCase.uatResult : null
)

const getTestCaseBugLink = (testCase) => {
  const savedBugLink = String(testCase.bugIdLink ?? '').trim()
  if (savedBugLink) return savedBugLink

  const phaseBugEntries = testPhaseOptions
    .flatMap((phase) => getPhaseResultEntries(testCase, phase))
    .filter((entry) => String(entry.bugIdLink ?? '').trim())

  return phaseBugEntries.reduce((latest, entry) => {
    const entryTime = Date.parse(entry.updatedOn || entry.executedOn || '') || 0
    const latestTime = Date.parse(latest?.updatedOn || latest?.executedOn || '') || 0
    return !latest || entryTime >= latestTime ? entry : latest
  }, null)?.bugIdLink || ''
}

const getPhaseEnvironment = (testCase, phase) => getPhaseResult(testCase, phase)?.environment || ''

const testCaseHasExecutionStatus = (testCase, status) => {
  const phaseResults = testPhaseOptions.map((phase) => getPhaseResultEntries(testCase, phase))
  const hasPhaseResult = phaseResults.some((results) => results.length > 0)

  return hasPhaseResult
    ? phaseResults.some((results) => results.some((result) => result.status === status)) ||
      (status === 'Not Run' && phaseResults.some((results) => results.length === 0))
    : (testCase.tester1 || 'Not Run') === status
}

const getTestCaseSummaryStatus = (testCase) => {
  const statuses = testPhaseOptions.flatMap((phase) => getPhaseResultEntries(testCase, phase).map((entry) => entry.status))
  if (!statuses.length) return testCase.tester1 || 'Not Run'
  if (statuses.includes('Fail')) return 'Fail'
  if (statuses.includes('Blocked')) return 'Blocked'
  if (statuses.includes('Pass')) return 'Pass'
  return 'Not Run'
}

const getPhaseCompletionStats = (testCases) => testPhaseOptions.map((phase) => {
  const completed = testCases.filter((testCase) =>
    getPhaseResultEntries(testCase, phase).some((entry) => entry.status !== 'Not Run'),
  ).length
  const total = testCases.length
  return {
    phase,
    completed,
    total,
    percentage: total ? Math.round((completed / total) * 100) : 0,
  }
})

function PhaseCompletionSummary({ stats }) {
  return (
    <span className="phase-completion-summary" role="group" aria-label="Execution completion by phase">
      {stats.map(({ phase, completed, total, percentage }) => (
        <span className="phase-completion-item" key={phase}>
          <span className="phase-completion-label">
            <span>{phase.replace('Phase ', 'P')}</span>
            <strong>{percentage}%</strong>
          </span>
          <i aria-hidden="true"><b style={{ width: `${percentage}%` }} /></i>
          <small>{completed}/{total} cases</small>
        </span>
      ))}
    </span>
  )
}

const testCaseHasMixedPhaseResults = (testCase) => {
  const phaseStatuses = testPhaseOptions.flatMap((phase) => getPhaseResultEntries(testCase, phase).map((entry) => entry.status))
  return phaseStatuses.includes('Pass') && phaseStatuses.includes('Fail')
}

function TestCasePhaseSummary({ testCase }) {
  return (
    <div className="testcase-phase-summary" role="group" aria-label={`Phase results for ${testCase.id}`}>
      {testPhaseOptions.map((phase, index) => {
        const entries = getPhaseResultEntries(testCase, phase)
        return (
          <div className="testcase-phase-group" key={phase}>
            <strong className="testcase-phase-group-title">P{index + 1}</strong>
            <div className="testcase-phase-group-results">
              {(entries.length ? entries : [{ status: 'Not Run', environment: 'No env' }]).map((entry, entryIndex) => (
                <span
                  key={`${entry.environment || 'no-env'}-${entryIndex}`}
                  className={`testcase-phase-chip status-${entry.status.toLowerCase().replace(/\s+/g, '-')}`}
                  aria-label={`${phase}: ${entry.status}, ${entry.environment || 'No env'}`}
                  title={`${phase} · ${entry.environment || 'No env'}: ${entry.status}`}
                >
                  <span>{entry.status}</span>
                  <small>{entry.environment || 'No env'}</small>
                </span>
              ))}
            </div>
          </div>
        )
      })}
    </div>
  )
}

const bulkTestCaseFields = [
  { key: 'testCaseType', label: 'Test Type' },
  { key: 'tags', label: 'Tags' },
  { key: 'testScenario', label: 'Scenario' },
  { key: 'preConditions', label: 'Preconditions' },
  { key: 'testInputData', label: 'Input Data' },
  { key: 'testSteps', label: 'Test Steps' },
  { key: 'expectedResult', label: 'Expected Result' },
  { key: 'tester1', label: 'Execution Status' },
  { key: 'boardStatus', label: 'Board Status' },
]

const newFrTestCaseFields = [
  { key: 'requirementId', label: 'FR ID' },
  { key: 'requirementDescription', label: 'FR Description' },
  { key: 'testCaseType', label: 'Test Type' },
  { key: 'tags', label: 'Tags' },
  { key: 'testScenario', label: 'Scenario' },
  { key: 'preConditions', label: 'Preconditions' },
  { key: 'testInputData', label: 'Input Data' },
  { key: 'testSteps', label: 'Test Steps' },
  { key: 'expectedResult', label: 'Expected Result' },
]

const createId = (prefix) => `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`

const entityImages = [
  'https://images.unsplash.com/photo-1518770660439-4636190af475?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1451187580459-43490279c0fa?auto=format&fit=crop&w=720&q=80',
  'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=720&q=80',
]
const reportImage = 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=1200&q=82'

const getImageForName = (name = '') => {
  const hash = [...String(name)].reduce((total, character) => total + character.charCodeAt(0), 0)
  return entityImages[hash % entityImages.length]
}

const getEntityImage = (entity) => getImageForName(entity?.name)

const normalizeEntityId = (value) => String(value ?? '').trim().toUpperCase()

const getBugLinkHref = (value) => {
  const text = String(value ?? '').trim()
  if (!/^https?:\/\//i.test(text)) return ''
  return text
}

const formatActivityTimestamp = (value) => {
  const date = new Date(value)
  return `${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
}

const normalizeGitLabProjectUrl = (value) => {
  if (typeof value !== 'string') return null
  if (!value.trim()) return ''

  try {
    const url = new URL(value.trim())
    if (
      !['http:', 'https:'].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !url.pathname.replace(/\/+$/, '') ||
      url.pathname.includes('/-/')
    ) return null

    url.pathname = url.pathname.replace(/\/+$/, '')
    return url.toString().replace(/\/+$/, '')
  } catch {
    return null
  }
}

const BugLink = ({ value }) => {
  const text = String(value ?? '').trim()
  if (!text) return <span>-</span>
  const href = getBugLinkHref(text)
  return href
    ? <a href={href} target="_blank" rel="noreferrer" className="bug-link" title={text}>{text}</a>
    : <span title={text}>{text}</span>
}

const splitMultiValue = (value) => String(value ?? '').split(/[,;\n]/).map((item) => item.trim()).filter(Boolean)

function BatchMetadataField({ label, value, options, onChange, onSaveOption, multiple = false }) {
  const [draft, setDraft] = useState('')
  const [isAddingCustom, setIsAddingCustom] = useState(false)
  const values = multiple ? splitMultiValue(value) : []

  const addValues = (rawValue, saveOptions = false) => {
    const additions = splitMultiValue(rawValue)
    if (!additions.length) return
    const seen = new Set(values.map((item) => item.toLowerCase()))
    const nextValues = [...values]
    additions.forEach((item) => {
      if (!seen.has(item.toLowerCase())) {
        seen.add(item.toLowerCase())
        nextValues.push(item)
      }
    })
    onChange(nextValues.join(', '))
    if (saveOptions) onSaveOption?.(additions)
    setDraft('')
    setIsAddingCustom(false)
  }

  const cancelCustomEntry = () => {
    setDraft('')
    setIsAddingCustom(false)
  }

  const addSingleValue = () => {
    const nextValue = draft.trim()
    if (!nextValue) return
    onChange(nextValue)
    onSaveOption?.(nextValue)
    cancelCustomEntry()
  }

  return (
    <div className={`bulk-batch-metadata-field${multiple ? ' is-multiple' : ''}`} role="group" aria-label={label}>
      <span className="bulk-batch-metadata-label">{label}</span>
      {multiple ? (
        <>
          <span className="bulk-batch-value-list">
            {values.map((item) => (
              <span className="bulk-batch-value-chip" key={item}>
                {item}
                <button type="button" aria-label={`Remove ${item} from ${label}`} onClick={() => {
                  onChange(values.filter((valueItem) => valueItem !== item).join(', '))
                }}>×</button>
              </span>
            ))}
          </span>
          <select
            value=""
            onChange={(event) => {
              const selectedValue = event.target.value
              if (selectedValue === '__add_custom__') {
                setDraft('')
                setIsAddingCustom(true)
              } else if (selectedValue) {
                addValues(selectedValue)
              }
            }}
            aria-label={`Add ${label}`}
          >
            <option value="">Choose a saved {label.toLowerCase()}</option>
            {options.filter((option) => !values.some((item) => item.toLowerCase() === option.toLowerCase())).map((option) => <option key={option} value={option}>{option}</option>)}
            <option value="__add_custom__">+ Add new {label.toLowerCase()}</option>
          </select>
          <span className={`bulk-batch-value-entry${isAddingCustom ? '' : ' is-hidden'}`} aria-hidden={!isAddingCustom}>
            <ClearableInput
              value={draft}
              disabled={!isAddingCustom}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ',') {
                  event.preventDefault()
                  addValues(draft, true)
                } else if (event.key === 'Escape') {
                  cancelCustomEntry()
                }
              }}
              placeholder={`Type a new ${label.toLowerCase()}`}
            />
            <button type="button" className="secondary-button small" onClick={() => addValues(draft, true)} disabled={!isAddingCustom || !draft.trim()}>Add</button>
            <button type="button" className="secondary-button small" aria-label={`Cancel adding ${label.toLowerCase()}`} title="Cancel" onClick={cancelCustomEntry} disabled={!isAddingCustom}>×</button>
          </span>
        </>
      ) : (
        <>
          <span className="bulk-batch-value-list is-empty" aria-hidden="true" />
          <select
            aria-label={label}
            value={!isAddingCustom && options.includes(value) ? value : value ? '__custom__' : ''}
            onChange={(event) => {
              const selectedValue = event.target.value
              if (selectedValue === '__add_custom__') {
                setDraft('')
                setIsAddingCustom(true)
              } else {
                setIsAddingCustom(false)
                onChange(selectedValue === '__custom__' ? value : selectedValue)
              }
            }}
          >
            <option value="">Choose a saved {label.toLowerCase()}</option>
            {options.map((option) => <option key={option} value={option}>{option}</option>)}
            {value && !options.includes(value) && <option value="__custom__">{value}</option>}
            <option value="__add_custom__">+ Add new {label.toLowerCase()}</option>
          </select>
          <span className={`bulk-batch-value-entry${isAddingCustom ? '' : ' is-hidden'}`} aria-hidden={!isAddingCustom}>
            <ClearableInput
              value={draft}
              disabled={!isAddingCustom}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  addSingleValue()
                } else if (event.key === 'Escape') {
                  cancelCustomEntry()
                }
              }}
              placeholder={`Type a new ${label.toLowerCase()}`}
            />
            <button type="button" className="secondary-button small" onClick={addSingleValue} disabled={!isAddingCustom || !draft.trim()}>Add</button>
            <button type="button" className="secondary-button small" aria-label={`Cancel adding ${label.toLowerCase()}`} title="Cancel" onClick={cancelCustomEntry} disabled={!isAddingCustom}>×</button>
          </span>
        </>
      )}
    </div>
  )
}

const getProjectEntityIds = (project) => {
  if (!project) return []

  return project.modules.flatMap((module) => [
    module.id,
    ...getModuleSubModules(module).flatMap((subModule) => [
      subModule.id,
      ...subModule.requirements.flatMap((requirement) => [
        requirement.id,
        ...(requirement.testCases ?? []).map((testCase) => testCase.id),
      ]),
    ]),
  ]).map(normalizeEntityId)
}

const getModuleSubModules = (module) => {
  if (!module) return []
  if (module.subModules?.length) return module.subModules
  return [{
    id: `submodule-${module.id}-general`,
    name: 'General',
    requirements: module.requirements ?? [],
    legacy: true,
  }]
}

const isCustomProject = (project) => project?.projectType === 'custom'
const getWorkflowTemplate = (project) => ['flat', 'agile'].includes(project?.workflowTemplate)
  ? project.workflowTemplate
  : 'structured'

const updateModuleSubModule = (module, subModuleId, updater) => {
  const subModules = getModuleSubModules(module)
  const nextSubModules = subModules.map((subModule) =>
    subModule.id === subModuleId ? updater(subModule) : subModule,
  )

  if (module.subModules?.length) {
    return { ...module, subModules: nextSubModules }
  }

  return { ...module, requirements: nextSubModules[0]?.requirements ?? [] }
}

const mapProjectTestCases = (
  project,
  updater,
  boardId = project.activeBoardId,
) => {
  const scopedProject = boardId ? getProjectForBoard(project, boardId) : project
  const updatedProject = {
    ...scopedProject,
    modules: (scopedProject.modules ?? []).map((module) => {
      const subModules = getModuleSubModules(module).map((subModule) => ({
        ...subModule,
        requirements: (subModule.requirements ?? []).map((requirement) => ({
          ...requirement,
          testCases: (requirement.testCases ?? []).map((testCase) => updater(testCase, requirement)).filter(Boolean),
        })),
      }))
      return module.subModules?.length
        ? { ...module, subModules }
        : { ...module, requirements: subModules[0]?.requirements ?? [] }
    }),
  }
  return boardId ? saveActiveBoardToProject(updatedProject) : updatedProject
}

const removeTestCaseFromProject = (project, testCaseId) => ({
  ...project,
  modules: (project.modules ?? []).map((module) => {
    const subModules = getModuleSubModules(module).map((subModule) => ({
      ...subModule,
      requirements: (subModule.requirements ?? []).map((requirement) => ({
        ...requirement,
        testCases: (requirement.testCases ?? []).filter((testCase) => testCase.id !== testCaseId),
      })),
    }))
    return module.subModules?.length
      ? { ...module, subModules }
      : { ...module, requirements: subModules[0]?.requirements ?? [] }
  }),
  testCycles: (project.testCycles ?? []).map((cycle) => ({
    ...cycle,
    testCaseIds: (cycle.testCaseIds ?? []).filter((id) => id !== testCaseId),
    executions: (cycle.executions ?? []).filter((execution) => execution.testCaseId !== testCaseId),
  })),
})

const getSessionValue = (key, fallback) => {
  try {
    const value = window.sessionStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

const authTokenStorageKey = 'testtracker-auth-token'

const authenticatedFetch = async (input, options = {}) => {
  const headers = new Headers(options.headers)
  const token = getSessionValue(authTokenStorageKey, '')
  if (token) headers.set('Authorization', `Bearer ${token}`)

  const response = await fetch(input, { ...options, headers })
  if (response.status === 401 && token) {
    window.dispatchEvent(new Event('testtracker-session-expired'))
  }
  return response
}

const getApiErrorMessage = async (response, fallback) => {
  const body = await response.text()
  if (!body) {
    return `${fallback} The server returned an empty response (HTTP ${response.status} ${response.statusText}).`
  }
  try {
    const payload = JSON.parse(body)
    return payload.message || fallback
  } catch {
    return body.slice(0, 500) || fallback
  }
}

const readApiResponseJson = async (response, fallback) => {
  const body = await response.text()
  if (!body) {
    throw new Error(`${fallback} The server returned an empty response (HTTP ${response.status} ${response.statusText}).`)
  }
  try {
    return JSON.parse(body)
  } catch {
    throw new Error(
      `${fallback} The server returned an invalid response (HTTP ${response.status} ${response.statusText}): ${body.slice(0, 300)}`,
    )
  }
}

const uploadExecutionEvidence = async (projectId, file) => {
  const inferredType = file.type || ({
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  }[file.name.slice(file.name.lastIndexOf('.')).toLowerCase()])
  const response = await authenticatedFetch(
    `/api/projects/${encodeURIComponent(projectId)}/evidence`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-Evidence-Name': encodeURIComponent(file.name),
        'X-Evidence-Type': inferredType || file.type,
      },
      body: file,
    },
  )
  if (!response.ok) {
    throw new Error(await getApiErrorMessage(response, 'Evidence upload failed.'))
  }
  return response.json()
}

const deleteExecutionEvidence = async (projectId, evidenceId) => {
  const response = await authenticatedFetch(
    `/api/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(evidenceId)}`,
    { method: 'DELETE' },
  )
  if (!response.ok) {
    throw new Error(await getApiErrorMessage(response, 'The uploaded evidence could not be removed.'))
  }
}

const getLocalStorageValue = (key, fallback) => {
  try {
    const value = window.localStorage.getItem(key)
    return value ? JSON.parse(value) : fallback
  } catch {
    return fallback
  }
}

const setLocalStorageValue = (key, value) => {
  try {
    window.localStorage.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be unavailable in restricted browser contexts.
  }
}

const getProjectTestCases = (project) => (project?.modules ?? []).flatMap((module) =>
  getModuleSubModules(module).flatMap((subModule) => (subModule.requirements ?? []).flatMap((requirement) =>
    (requirement.testCases ?? []).map((testCase) => ({
      module,
      subModule,
      requirement,
      testCase,
    })),
  )),
)

const getUatCaseKey = ({ requirement, testCase }) =>
  `${normalizeEntityId(requirement.id)}:${normalizeEntityId(testCase.id)}`

const getTestStepDescriptions = (testSteps) => String(testSteps ?? '')
  .replace(/<\/(p|div)>/gi, '\n')
  .split(/<br\s*\/?>|\r?\n/i)
  .map((step) => step.replace(/<[^>]*>/g, '').trim().replace(/^\d+[.)]\s*/, ''))
  .filter(Boolean)

function TestCycleEvidenceControl({ projectId, execution, canManage, onAttach }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const attachments = execution.evidenceAttachments ?? []
  const previousScreenshots = execution.evidenceHistory ?? []

  const uploadFile = async (inputFile) => {
    setError('')
    setBusy(true)
    let uploaded
    try {
      let file = inputFile
      if (file.type.startsWith('image/')) {
        file = await compressScreenshot(file)
      } else if (file.size > MAX_VIDEO_BYTES) {
        throw new Error(`${file.name} is ${(file.size / 1_000_000).toFixed(2)} MB. Videos must be no larger than 10 MB.`)
      } else if (!isSupportedVideo(file)) {
        throw new Error('Choose a JPG, PNG, or WebP screenshot, or an MP4, MOV, or WebM video.')
      }

      uploaded = await uploadExecutionEvidence(projectId, file)
      const saved = await onAttach(uploaded)
      if (!saved) throw new Error('Evidence uploaded, but the test-cycle update was not saved.')
    } catch (uploadError) {
      if (uploaded) {
        try {
          await deleteExecutionEvidence(projectId, uploaded.id)
        } catch (cleanupError) {
          setError(`${uploadError instanceof Error ? uploadError.message : 'Evidence upload failed.'} Cleanup failed: ${cleanupError.message}`)
          setBusy(false)
          return
        }
      }
      setError(uploadError instanceof Error ? uploadError.message : 'Evidence upload failed.')
    } finally {
      setBusy(false)
    }
  }

  const openEvidence = async (attachment) => {
    const preview = window.open('about:blank', '_blank')
    if (!preview) {
      setError('The evidence preview was blocked. Allow pop-ups for TestTracker and try again.')
      return
    }
    try {
      const response = await authenticatedFetch(
        `/api/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(attachment.id)}`,
      )
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Evidence could not be opened.'))
      const objectUrl = URL.createObjectURL(await response.blob())
      preview.location.href = objectUrl
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } catch (openError) {
      preview.close()
      setError(openError instanceof Error ? openError.message : 'Evidence could not be opened.')
    }
  }

  return (
    <div className="test-cycle-evidence">
      <strong>Evidence</strong>
      {canManage && (
        <div className="execution-evidence-actions">
          <label className="secondary-button small">
            Add screenshot/video
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
              multiple
              disabled={busy}
              onChange={async (event) => {
                const files = Array.from(event.target.files ?? [])
                event.target.value = ''
                for (const file of files) {
                  await uploadFile(file)
                }
              }}
            />
          </label>
          {busy && <span role="status">Saving evidence…</span>}
        </div>
      )}
      {attachments.length > 0 && (
        <ul className="execution-evidence-list">
          {attachments.map((attachment) => (
            <li key={attachment.id}>
              <span>{attachment.name} <small>({(attachment.size / 1_000_000).toFixed(2)} MB)</small></span>
              <button type="button" className="text-button" onClick={() => openEvidence(attachment)}>Open</button>
            </li>
          ))}
        </ul>
      )}
      {previousScreenshots.length > 0 && (
        <details className="test-cycle-evidence-history">
          <summary>Previous screenshots ({previousScreenshots.length})</summary>
          <ul className="execution-evidence-list">
            {previousScreenshots.map((attachment) => (
              <li key={attachment.id}>
                <span>{attachment.name} <small>({(attachment.size / 1_000_000).toFixed(2)} MB)</small></span>
                <button type="button" className="text-button" onClick={() => openEvidence(attachment)}>Open</button>
              </li>
            ))}
          </ul>
        </details>
      )}
      {error && <p className="execution-evidence-error" role="alert">{error}</p>}
      <p className="execution-evidence-hint">Screenshots are compressed to ≤ 1 MB; videos are limited to 10 MB.</p>
    </div>
  )
}

const createTestCycleExecution = (entry, cycle, user, iteration = 1) => ({
  id: `execution-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
  testCaseId: entry.testCase.id,
  iteration,
  status: 'Not Run',
  phase: '',
  build: cycle.build,
  environment: cycle.environment,
  executedBy: '',
  executedAt: '',
  bugIdLink: '',
  notes: '',
  evidenceUrl: '',
  inputData: entry.testCase.testInputData || '',
  stepResults: getTestStepDescriptions(entry.testCase.testSteps).map((description) => ({
    description,
    status: 'Not Run',
    notes: '',
  })),
  createdBy: user.name || user.username,
})

const createBulkTestCaseRow = () => ({
  testCaseId: '',
  testCaseType: 'Positive Type',
  isUatTestCase: false,
  tags: '',
  features: '',
  roles: '',
  testPlatform: '',
  functional1: '',
  functional2: '',
  functionalTest3: '',
  testScenario: '',
  preConditions: '',
  testInputData: '',
  testSteps: '',
  expectedResult: '',
  tester1: 'Not Run',
  executionEnvironment: '',
  testPhase: '',
  bugIdLink: '',
  boardStatus: 'backlog',
  executedOn: '',
  requirementId: '',
  requirementTitle: '',
  requirementDescription: '',
})

const createNewFrBulkTestCaseRow = () => ({
  ...createBulkTestCaseRow(),
  testCaseType: '',
})

const normalizeTestCaseType = (value) => {
  const normalized = String(value ?? '').trim().toLowerCase()
  if (normalized.startsWith('negative')) return 'Negative'
  if (normalized.startsWith('edge')) return 'Edge Case'
  return 'Positive'
}

function TestCaseTypeBadge({ type }) {
  if (!String(type ?? '').trim()) return <span>—</span>
  const label = normalizeTestCaseType(type)
  const typeClass = label.toLowerCase().replace(/\s+/g, '-')
  return <span className={`test-case-type-badge ${typeClass}`}>{label}</span>
}

const normalizeBulkHeader = (header) =>
  String(header ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const bulkHeaderAliases = {
  frid: 'requirementId',
  fr: 'requirementId',
  requirementid: 'requirementId',
  frdescription: 'requirementDescription',
  requirementdescription: 'requirementDescription',
  frtitle: 'requirementTitle',
  requirementtitle: 'requirementTitle',
  testcaseid: 'testCaseId',
  testcase: 'testCaseType',
  testtype: 'testCaseType',
  testcasetype: 'testCaseType',
  feature: 'features',
  features: 'features',
  role: 'roles',
  roles: 'roles',
  platform: 'testPlatform',
  testplatform: 'testPlatform',
  tags: 'tags',
  tag: 'tags',
  functional1: 'functional1',
  functional2: 'functional2',
  functionaltest3: 'functionalTest3',
  scenario: 'testScenario',
  testscenario: 'testScenario',
  preconditions: 'preConditions',
  precondition: 'preConditions',
  inputdata: 'testInputData',
  testinputdata: 'testInputData',
  teststeps: 'testSteps',
  expectedresult: 'expectedResult',
  executionstatus: 'tester1',
  executionenvironment: 'executionEnvironment',
  testphase: 'testPhase',
  bugidlink: 'bugIdLink',
  status: 'tester1',
  boardstatus: 'boardStatus',
  executedon: 'executedOn',
}

const generateNextRequirementId = (module, subModule, existingRequirements = []) => {
  const moduleName = String(module?.name ?? 'MOD').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toUpperCase()
  const subModuleName = String(subModule?.name ?? 'GEN').trim().replace(/[^A-Za-z0-9]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').toUpperCase()
  const base = [moduleName, subModuleName].filter(Boolean).join('-') || 'FR'
  const sequence = (existingRequirements.length + 1).toString().padStart(2, '0')
  return `FR-${base}-${sequence}`
}

const generateNextTestCaseId = (requirementId, existingTestCases = []) => {
  const normalized = String(requirementId ?? '').trim().toUpperCase()

  if (!normalized) {
    return 'TC-0000-01'
  }

  const requirementBase = normalized.startsWith('FR-') ? normalized.slice(3) : normalized
  const baseId = `TC-${requirementBase}`
  if (!existingTestCases.length) return baseId

  const sequence = (existingTestCases.length + 1).toString().padStart(2, '0')
  return `${baseId}-${sequence}`
}

const createProjectExportFilename = (projectName, reportName) => {
  const safeProjectName = String(projectName ?? '')
    .trim()
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'project'
  const safeReportName = String(reportName ?? '')
    .trim()
    .replace(/[^a-z0-9]+/gi, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase()
  return `${safeProjectName}_${safeReportName}.xlsx`
}

const projectBoardHasData = (project, board) => {
  const modules = Array.isArray(board.modules) ? board.modules : []
  const [flatModule] = modules
  const [flatSubModule] = Array.isArray(flatModule?.subModules) ? flatModule.subModules : []
  const [flatRequirement] = Array.isArray(flatSubModule?.requirements) ? flatSubModule.requirements : []
  const isEmptyFlatScaffold = project.workflowTemplate === 'flat'
    && modules.length === 1
    && flatModule?.flatContainer === true
    && flatModule.name === 'All Test Cases'
    && flatSubModule?.name === 'All Test Cases'
    && flatRequirement?.id === 'FR-FLAT-01'
    && (flatRequirement.testCases ?? []).length === 0
  const hasTestCases = modules.some((module) => (
    Array.isArray(module?.subModules) && module.subModules.some((subModule) => (
      Array.isArray(subModule?.requirements) && subModule.requirements.some((requirement) => (
        Array.isArray(requirement?.testCases) && requirement.testCases.length > 0
      ))
    ))
  ))

  return hasTestCases
    || (modules.length > 0 && !isEmptyFlatScaffold)
    || ['uatTestCases', 'regressionRuns', 'testCycles'].some((field) => (
      Array.isArray(board[field]) && board[field].length > 0
    ))
}

const getProjectStats = (project) => {
  const allSubModules = project.modules.flatMap((module) => getModuleSubModules(module))
  const subModules = allSubModules.filter((subModule) => !subModule.legacy)
  const allCases = allSubModules.flatMap((subModule) =>
    (subModule.requirements ?? []).flatMap((requirement) => requirement.testCases ?? []),
  )
  const statuses = allCases.map(getTestCaseSummaryStatus)
  const executed = statuses.filter((status) => status !== 'Not Run').length

  return {
    modules: project.modules.length,
    subModules: subModules.length,
    totalTestCases: allCases.length,
    pass: statuses.filter((status) => status === 'Pass').length,
    fail: statuses.filter((status) => status === 'Fail').length,
    blocked: statuses.filter((status) => status === 'Blocked').length,
    notRun: statuses.filter((status) => status === 'Not Run').length,
    executed,
    phaseCompletion: getPhaseCompletionStats(allCases),
    releaseStatus: statuses.includes('Blocked')
      ? 'Blocked'
      : statuses.includes('Fail')
        ? 'At Risk'
        : allCases.length > 0 && statuses.every((status) => status === 'Pass')
          ? 'Ready'
          : 'In Progress',
  }
}

const getModuleStats = (module) => {
  const subModules = getModuleSubModules(module).filter((subModule) => !subModule.legacy)
  const testCases = subModules.flatMap((subModule) =>
    (subModule.requirements ?? []).flatMap((requirement) => requirement.testCases ?? []),
  )
  const statuses = testCases.map(getTestCaseSummaryStatus)
  const executed = statuses.filter((status) => status !== 'Not Run').length

  return {
    subModules: subModules.length,
    totalTestCases: testCases.length,
    pass: statuses.filter((status) => status === 'Pass').length,
    fail: statuses.filter((status) => status === 'Fail').length,
    blocked: statuses.filter((status) => status === 'Blocked').length,
    notRun: statuses.filter((status) => status === 'Not Run').length,
    executed,
    phaseCompletion: getPhaseCompletionStats(testCases),
  }
}

const getSubModuleStats = (subModule) => {
  const testCases = (subModule?.requirements ?? []).flatMap((requirement) => requirement.testCases ?? [])
  const statuses = testCases.map(getTestCaseSummaryStatus)
  return {
    totalTestCases: testCases.length,
    pass: statuses.filter((status) => status === 'Pass').length,
    fail: statuses.filter((status) => status === 'Fail').length,
    blocked: statuses.filter((status) => status === 'Blocked').length,
    notRun: statuses.filter((status) => status === 'Not Run').length,
  }
}

const getProjectScheduleStatus = (project) => {
  if (!project.startDate || !project.endDate) {
    return 'Yet to Start'
  }

  const now = new Date()
  const start = new Date(project.startDate)
  const end = new Date(project.endDate)

  if (now < start) return 'Yet to Start'
  if (now > end) return 'Delayed'
  return 'WIP'
}

const getProjectDateProgress = (project) => {
  if (!project?.startDate || !project?.endDate) return 0
  const start = new Date(project.startDate).getTime()
  const end = new Date(project.endDate).getTime()
  const now = Date.now()
  if (end <= start) return 100
  return Math.round(Math.min(1, Math.max(0, (now - start) / (end - start))) * 100)
}

function XrayExecutionContext({ project, activeView, onOverview }) {
  if (!project || activeView === 'dashboard' || activeView === 'admin' || activeView === 'access-control' || activeView === 'project' || activeView === 'module' || activeView === 'board' || activeView === 'report' || activeView === 'runs' || activeView === 'uat' || activeView === 'regression' || activeView === 'automation-library') return null

  const customProject = isCustomProject(project)
  const activeArea = activeView === 'project' || activeView === 'board'
    ? 'project'
    : activeView === 'module'
      ? 'module'
      : activeView === 'fr' || activeView === 'add-fr'
        ? 'fr'
        : activeView === 'testcase' || activeView === 'bulk-testcases'
          ? 'testcase'
          : activeView === 'report'
            ? 'report'
            : 'project'
  const steps = [
    { key: 'overview', label: 'Overview' },
    { key: 'module', label: 'Module' },
    ...(!customProject ? [{ key: 'submodule', label: 'Submodule' }] : []),
    ...(!customProject ? [{ key: 'fr', label: 'Functional Requirement' }] : []),
    { key: 'testcase', label: 'Test Case' },
    { key: 'report', label: 'Execution Report' },
  ]

  return (
    <section className="xray-context-bar" aria-label="Testing workflow">
      <div className="xray-context-topline">
        <div className="xray-context-heading">
          <span className="xray-context-mark" aria-hidden="true">◈</span>
          <div>
            <p className="eyebrow">PROJECT WORKSPACE</p>
            <strong>{project.name}</strong>
          </div>
        </div>
      </div>
      <div className="xray-context-steps">
        {steps.map((step, index) => (
          step.key === 'overview' ? (
            <button key={step.key} type="button" className="xray-context-step xray-context-overview" onClick={onOverview}>
              <span className="xray-context-number" aria-hidden="true">⌂</span>
              <span className="xray-context-copy"><strong>{step.label}</strong></span>
            </button>
          ) : <div key={step.key} className={step.key === activeArea ? 'xray-context-step active' : 'xray-context-step'}>
            <span className="xray-context-number">{index + 1}</span>
            <span className="xray-context-copy">
              <strong>{step.label}</strong>
            </span>
            {index < steps.length - 1 && <span className="xray-context-connector" aria-hidden="true">→</span>}
          </div>
        ))}
      </div>
    </section>
  )
}

function ProjectTitleArtwork({ projectName }) {
  const artworkVariant = Array.from(projectName || 'Project').reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) >>> 0,
    0,
  ) % 4

  return (
    <svg
      className={`project-title-artwork palette-${artworkVariant}`}
      viewBox="0 0 100 100"
      role="img"
      aria-label={`${projectName} project artwork`}
    >
      <rect className="artwork-backdrop" width="100" height="100" rx="20" />
      <circle className="artwork-orbit" cx="78" cy="23" r="30" />
      <path className="artwork-ribbon" d="M-8 69 37 26l24 22-45 45H-8z" />
      <path className="artwork-wave" d="M33 100 73 60l35 35v5z" />
      <circle className="artwork-spark" cx="31" cy="29" r="6" />
      <circle className="artwork-spark" cx="70" cy="72" r="4" />
    </svg>
  )
}

function CloseButton({ onClick, label = 'Close', className = '', disabled = false }) {
  return (
    <button
      type="button"
      className={`close-icon-button${className ? ` ${className}` : ''}`}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true">×</span>
    </button>
  )
}

function ExportIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
      <path d="M10 2.5v10" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
      <path d="m6.5 9.5 3.5 3.5 3.5-3.5M4 14.5v3h12v-3" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AppMessageDialog({ dialog, onClose, onConfirm }) {
  const actionButtonRef = useRef(null)
  const cancelButtonRef = useRef(null)

  useEffect(() => {
    if (!dialog) return undefined

    const focusTarget = dialog.type === 'confirm' && dialog.focusCancel
      ? cancelButtonRef.current
      : actionButtonRef.current
    focusTarget?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose()
      }
    }
    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [dialog, onClose])

  if (!dialog) return null

  return createPortal(
    <div
      className="app-message-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="app-modal app-message-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-message-title"
        aria-describedby="app-message-content"
      >
        <div className="app-modal-header">
          <div>
            <p className="eyebrow">{dialog.type === 'confirm' ? 'CONFIRMATION' : 'NOTICE'}</p>
            <h2 id="app-message-title">{dialog.type === 'confirm' ? 'Please confirm' : 'Message'}</h2>
          </div>
        </div>
        <p id="app-message-content" className="app-message-content">{dialog.message}</p>
        <div className="app-modal-actions">
          {dialog.type === 'confirm' && (
            <button ref={cancelButtonRef} type="button" className="secondary-button" onClick={onClose}>
              {dialog.cancelLabel || 'Cancel'}
            </button>
          )}
          <button
            ref={actionButtonRef}
            type="button"
            className="primary-button"
            onClick={dialog.type === 'confirm' ? onConfirm : onClose}
          >
            {dialog.type === 'confirm' ? dialog.confirmLabel || 'Continue' : 'OK'}
          </button>
        </div>
      </section>
    </div>,
    document.body,
  )
}

function BoardAccessAssignments({ boards, users, getAssignedUserIds, onToggle }) {
  const assignedUsers = users.filter((entry) => ['qa_engineer', 'viewer'].includes(entry.role))

  return (
    <div className="project-board-assignment-list">
      {boards.map((board, index) => {
        const assignedUserIds = new Set(getAssignedUserIds(board, index) ?? [])
        const assignedCount = assignedUsers.filter((entry) => assignedUserIds.has(entry.id)).length

        return (
          <fieldset className="project-board-assignment" key={board.id}>
            <legend>
              <span className="project-board-assignment-legend">
                <span>{board.name}</span>
                <small>{assignedCount} assigned</small>
              </span>
            </legend>
            {assignedUsers.length ? (
              <>
                <div className="project-board-access-members">
                  {assignedUsers.map((entry) => (
                    <label className="project-board-assignment-person" key={entry.id}>
                      <input
                        type="checkbox"
                        aria-label={`${entry.name} (${entry.username}) (${entry.role === 'qa_engineer' ? 'QA Engineers' : 'Viewers'}) - ${board.name}`}
                        checked={assignedUserIds.has(entry.id)}
                        onChange={(event) => onToggle(board, index, entry.id, event.target.checked)}
                      />
                      <small className="project-board-assignment-role">
                        {entry.role === 'qa_engineer' ? 'QA Engineer' : 'Viewer'}
                      </small>
                      <span className="project-board-assignment-name" title={`${entry.name} (${entry.username})`}>
                        {entry.name} ({entry.username})
                      </span>
                    </label>
                  ))}
                </div>
                {assignedCount === 0 && (
                  <p className="project-board-assignment-empty">No one assigned yet. Select an account to grant access.</p>
                )}
              </>
            ) : (
              <p className="project-board-assignment-empty">No QA Engineer or Viewer accounts exist.</p>
            )}
          </fieldset>
        )
      })}
    </div>
  )
}

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [authReady, setAuthReady] = useState(false)
  const [isRefreshingAppData, setIsRefreshingAppData] = useState(false)
  const [authError, setAuthError] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const [loginCapsLock, setLoginCapsLock] = useState(false)
  const authRequestInFlightRef = useRef(false)
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null)
  const [installError, setInstallError] = useState('')
  const [user, setUser] = useState({ name: '', role: '', username: '' })
  const [featurePermissions, setFeaturePermissions] = useState(defaultFeaturePermissionMatrix)
  const [featurePermissionMatrix, setFeaturePermissionMatrix] = useState(defaultFeaturePermissionMatrix)
  const [savedFeaturePermissionMatrix, setSavedFeaturePermissionMatrix] = useState(defaultFeaturePermissionMatrix)
  const [accessControlRole, setAccessControlRole] = useState('qa_engineer')
  const [expandedAccessModule, setExpandedAccessModule] = useState('test_management')
  const [selectedAccessFeatureKey, setSelectedAccessFeatureKey] = useState('internal_test_cases')
  const [accessControlStatus, setAccessControlStatus] = useState('')
  const [isSavingAccessControl, setIsSavingAccessControl] = useState(false)
  const [notifications, setNotifications] = useState([])
  const unreadNotifications = notifications.filter((notification) => !notification.readAt)
  const readNotifications = notifications.filter((notification) => Boolean(notification.readAt))
  const [automationRepositoryFocusVersionId, setAutomationRepositoryFocusVersionId] = useState('')
  const [showNotificationCenter, setShowNotificationCenter] = useState(false)
  const [notificationPopoverPosition, setNotificationPopoverPosition] = useState({ top: 16, left: 16 })
  const [notificationError, setNotificationError] = useState('')
  const [backupStatus, setBackupStatus] = useState('')
  const [appDialog, setAppDialog] = useState(null)
  const appDialogResolver = useRef(null)
  const alert = (message) => setAppDialog({ type: 'notice', message: String(message) })
  const confirmAppDialog = (message, labels = {}) => new Promise((resolve) => {
    appDialogResolver.current = resolve
    setAppDialog({ type: 'confirm', message: String(message), ...labels })
  })
  const closeAppDialog = () => {
    const resolve = appDialogResolver.current
    appDialogResolver.current = null
    setAppDialog(null)
    resolve?.(false)
  }
  const acceptAppDialog = () => {
    const resolve = appDialogResolver.current
    appDialogResolver.current = null
    setAppDialog(null)
    resolve?.(true)
  }
  const backupFileInputRef = useRef(null)
  const [users, setUsers] = useState([])
  const [projects, setProjectRecords] = useState([])
  const setProjects = (nextProjects) => {
    if (typeof nextProjects !== 'function') {
      setProjectRecords(nextProjects)
      return
    }

    setProjectRecords((current) => nextProjects(current).map((project) => (
      project.activeBoardId ? saveActiveBoardToProject(project) : project
    )))
  }
  const [selectedProjectId, setSelectedProjectId] = useState(() => getSessionValue('testtracker-project', ''))
  const [selectedBoardId, setSelectedBoardId] = useState(() => getSessionValue('testtracker-board', ''))
  const [selectedModuleId, setSelectedModuleId] = useState(() => getSessionValue('testtracker-module', ''))
  const [selectedSubModuleId, setSelectedSubModuleId] = useState(() => getSessionValue('testtracker-submodule', ''))
  const [selectedRequirementId, setSelectedRequirementId] = useState(() => getSessionValue('testtracker-requirement', ''))
  const [selectedRetestContext, setSelectedRetestContext] = useState(null)
  const [regressionPromptSource, setRegressionPromptSource] = useState(null)
  const [activeView, setActiveViewState] = useState(() => {
    const savedView = getSessionValue('testtracker-view', 'module')
    if (savedView === 'library') return 'module'
    if (savedView === 'access-control') return 'admin'
    return savedView
  })
  const [isProjectWorkspaceOpen, setIsProjectWorkspaceOpen] = useState(() =>
    getSessionValue('testtracker-project-workspace-open', false),
  )
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() =>
    getSessionValue('testtracker-sidebar-collapsed', false),
  )
  const [isSidebarHovered, setIsSidebarHovered] = useState(false)
  const sidebarRef = useRef(null)
  const sidebarExpandTabRef = useRef(null)
  const isSidebarVisuallyCollapsed = isSidebarCollapsed && !isSidebarHovered
  const sidebarToggleLabel = isSidebarCollapsed
    ? isSidebarHovered ? 'Keep navigation expanded' : 'Expand navigation'
    : 'Collapse navigation'
  const isTestWorkspaceActive = ['board', 'module', 'uat'].includes(activeView)
  const handleSidebarPointerEnter = () => {
    if (window.matchMedia('(min-width: 1101px)').matches) setIsSidebarHovered(true)
  }
  const handleSidebarPointerLeave = (event) => {
    const nextTarget = event.relatedTarget
    if (
      nextTarget
      && (sidebarRef.current?.contains(nextTarget) || sidebarExpandTabRef.current?.contains(nextTarget))
    ) return
    setIsSidebarHovered(false)
  }
  const [isProjectListExpanded, setIsProjectListExpanded] = useState(() =>
    getSessionValue('testtracker-project-list-expanded', false),
  )
  const [showUserGuide, setShowUserGuide] = useState(false)
  const [projectSection, setProjectSection] = useState('overview')
  const [newProjectName, setNewProjectName] = useState('')
  const [newProjectGitLabUrl, setNewProjectGitLabUrl] = useState('')
  const [newProjectType, setNewProjectType] = useState('standard')
  const [newProjectWorkflowTemplate, setNewProjectWorkflowTemplate] = useState('structured')
  const [newProjectBoardCount, setNewProjectBoardCount] = useState(1)
  const [newProjectBoardAssignments, setNewProjectBoardAssignments] = useState({})
  const [newProjectStartDate, setNewProjectStartDate] = useState('')
  const [newProjectEndDate, setNewProjectEndDate] = useState('')
  const [showAddProjectForm, setShowAddProjectForm] = useState(false)
  const [editProjectForm, setEditProjectForm] = useState(null)
  const [projectFormSaveStatus, setProjectFormSaveStatus] = useState('idle')
  const [newModuleName, setNewModuleName] = useState('')
  const [showAddModuleForm, setShowAddModuleForm] = useState(false)
  const [draggingModuleId, setDraggingModuleId] = useState('')
  const [newSubModuleName, setNewSubModuleName] = useState('')
  const [showAddSubModuleForm, setShowAddSubModuleForm] = useState(false)
  const [newRequirementId, setNewRequirementId] = useState('FR-CMN-LTAB-01-02')
  const [newTestCaseId, setNewTestCaseId] = useState('')
  const [newRequirementTitle, setNewRequirementTitle] = useState('Dashboard access after sign-in')
  const [newRequirementDescription, setNewRequirementDescription] = useState(
    'Users can access the dashboard after successful sign-in.',
  )
  const [newRequirementPriority, setNewRequirementPriority] = useState('Medium')
  const [newRequirementAvailableToTest, setNewRequirementAvailableToTest] = useState(true)
  const [newTestCaseType, setNewTestCaseType] = useState('Positive')
  const [newIsUatTestCase, setNewIsUatTestCase] = useState(false)
  const [newTestTags, setNewTestTags] = useState('')
  const [newTestScenario, setNewTestScenario] = useState('Validate dashboard access after a successful sign-in.')
  const [newTestPreConditions, setNewTestPreConditions] = useState('User has valid login credentials.')
  const [newTestInputData, setNewTestInputData] = useState('Valid AP account credentials')
  const [newTestSteps, setNewTestSteps] = useState('1. Open the application.<br>2. Enter valid credentials.<br>3. Sign in.')
  const [newTestExpectedResult, setNewTestExpectedResult] = useState('1. The user is signed in successfully.<br>2. The dashboard loads without errors.')
  const [newTestExecutionStatus, setNewTestExecutionStatus] = useState('Not Run')
  const [newTestExecutionEnvironment, setNewTestExecutionEnvironment] = useState('QA')
  const [newTestPhase, setNewTestPhase] = useState('Phase 1')
  const [bulkRows, setBulkRows] = useState([createBulkTestCaseRow()])
  const [bulkRowUndoStack, setBulkRowUndoStack] = useState([])
  const [bulkEditUndoStack, setBulkEditUndoStack] = useState([])
  const [isAiCaseGeneratorOpen, setIsAiCaseGeneratorOpen] = useState(false)
  const [aiGeneratorStep, setAiGeneratorStep] = useState('requirements')
  const [aiRequirement, setAiRequirement] = useState('')
  const [aiAcceptanceCriteria, setAiAcceptanceCriteria] = useState('')
  const [aiSelectedTestTypes, setAiSelectedTestTypes] = useState(testCaseTypeOptions)
  const [aiCaseCounts, setAiCaseCounts] = useState(() => Object.fromEntries(testCaseTypeOptions.map((type) => [type, 1])))
  const [aiGeneratedCases, setAiGeneratedCases] = useState([])
  const [aiGenerationBusy, setAiGenerationBusy] = useState(false)
  const [aiGenerationError, setAiGenerationError] = useState('')
  const [bulkBatchDefaults, setBulkBatchDefaults] = useState({
    features: '',
    roles: '',
    testPlatform: '',
  })
  const [bulkEditorSearch, setBulkEditorSearch] = useState('')
  const [bulkPage, setBulkPage] = useState(1)
  const [bulkImportError, setBulkImportError] = useState('')
  const [bulkImportPreviewVisible, setBulkImportPreviewVisible] = useState(false)
  const [bulkValidationAttempted, setBulkValidationAttempted] = useState(false)
  const [bulkSaveStatus, setBulkSaveStatus] = useState('idle')
  const [bulkSavedAt, setBulkSavedAt] = useState('')
  const [singleCaseErrors, setSingleCaseErrors] = useState({})
  const [showSingleCasePreview, setShowSingleCasePreview] = useState(false)
  const [showNewCaseBulkPreview, setShowNewCaseBulkPreview] = useState(false)
  const [showBulkChangePreview, setShowBulkChangePreview] = useState(false)
  const [isBulkEditing, setIsBulkEditing] = useState(false)
  const [isExecutionExpanded, setIsExecutionExpanded] = useState(false)
  const testcaseDetailPanelRef = useRef(null)
  const testcaseDetailReturnFocusRef = useRef(null)
  const closeTestCaseDetailsRef = useRef(null)
  const [isTestCaseOverviewExpanded, setIsTestCaseOverviewExpanded] = useState(false)
  const [showTestCycleForm, setShowTestCycleForm] = useState(false)
  const [newTestCycleForm, setNewTestCycleForm] = useState({
    name: '',
    build: '',
    environment: 'QA',
    caseSearch: '',
    regressionOnly: false,
  })
  const [selectedCycleCaseIds, setSelectedCycleCaseIds] = useState([])
  const [selectedTestCycleId, setSelectedTestCycleId] = useState('')
  const [comparisonTestCycleId, setComparisonTestCycleId] = useState('')
  const [testCycleSearch, setTestCycleSearch] = useState('')
  const [bulkMode, setBulkMode] = useState('edit')
  const [bulkEditScope, setBulkEditScope] = useState('requirement')
  const [selectedBulkRows, setSelectedBulkRows] = useState([])
  const [draggingBulkRow, setDraggingBulkRow] = useState(null)
  const [selectedTestCaseId, setSelectedTestCaseId] = useState('')
  const [executionPhaseOverride, setExecutionPhaseOverride] = useState(null)
  const [isRowEditMode, setIsRowEditMode] = useState(false)
  const [selectedRowIds, setSelectedRowIds] = useState([])
  const [isBulkRemoveMode, setIsBulkRemoveMode] = useState(false)
  const [isBulkStatusMode, setIsBulkStatusMode] = useState(false)
  const [showBulkStatusConfirm, setShowBulkStatusConfirm] = useState(false)
  const [bulkStatusBusy, setBulkStatusBusy] = useState(false)
  const [bulkStatusFeedback, setBulkStatusFeedback] = useState(null)
  const [bulkStatusConfirmationKeys, setBulkStatusConfirmationKeys] = useState([])
  const [bulkStatusDraft, setBulkStatusDraft] = useState({
    phase: 'Phase 1',
    environment: 'QA',
    status: 'Pass',
    remarks: '',
  })
  const [showRequirementTestCases, setShowRequirementTestCases] = useState(false)
  const [editModal, setEditModal] = useState(null)
  const [deleteConfirmation, setDeleteConfirmation] = useState(null)
  const [projectDeleteConfirmationText, setProjectDeleteConfirmationText] = useState('')
  const [expandedTestCaseId, setExpandedTestCaseId] = useState('')
  const [authForm, setAuthForm] = useState({ username: '', password: '' })
  const [newUser, setNewUser] = useState({ name: '', username: '', password: '', role: 'viewer' })
  const [editUserForm, setEditUserForm] = useState(null)
  const [passwordForm, setPasswordForm] = useState(null)
  const [passwordError, setPasswordError] = useState('')
  const [showAddUserForm, setShowAddUserForm] = useState(false)
  const [adminAction, setAdminAction] = useState(() => (
    getSessionValue('testtracker-view', '') === 'access-control' ? 'access-control' : 'user'
  ))
  const [adminStatus, setAdminStatus] = useState('')
  const [moduleSearch, setModuleSearch] = useState('')
  const [moduleFilter, setModuleFilter] = useState('all')
  const [modulePage, setModulePage] = useState(1)
  const [subModuleSearch, setSubModuleSearch] = useState('')
  const [subModuleFilter, setSubModuleFilter] = useState('all')
  const [subModulePage, setSubModulePage] = useState(1)
  const [requirementSearch, setRequirementSearch] = useState('')
  const [requirementFilter, setRequirementFilter] = useState('all')
  const [requirementPage, setRequirementPage] = useState(1)
  const [testcaseSearch, setTestcaseSearch] = useState('')
  const [testcaseFilter, setTestcaseFilter] = useState('all')
  const [uatSearch, setUatSearch] = useState('')
  const [uatStatusFilter, setUatStatusFilter] = useState('all')
  const [uatHistoryTestCaseId, setUatHistoryTestCaseId] = useState('')
  const [uatExecutionSaveStatus, setUatExecutionSaveStatus] = useState('saved')
  const [executionSaveStatus, setExecutionSaveStatus] = useState('saved')
  const [uatExecutionSavedAtByCase, setUatExecutionSavedAtByCase] = useState({})
  const [executionSavedAtByCase, setExecutionSavedAtByCase] = useState({})
  const [executionEvidenceDrafts, setExecutionEvidenceDrafts] = useState({})
  const [executionFeedback, setExecutionFeedback] = useState(null)
  const executionFeedbackIdRef = useRef(0)
  const reportExecutionFeedback = (feedback) => {
    setExecutionFeedback({ ...feedback, id: ++executionFeedbackIdRef.current })
  }
  const clearExecutionFeedback = () => setExecutionFeedback(null)
  useEffect(() => {
    if (!executionFeedback) return undefined
    const timeout = window.setTimeout(() => setExecutionFeedback(null), executionFeedback.executionMode === 'uat' ? 1800 : 2400)
    return () => window.clearTimeout(timeout)
  }, [executionFeedback])
  const [executionUnsavedByCase, setExecutionUnsavedByCase] = useState({})
  const reportExecutionUnsavedChanges = useCallback((draftKey, hasUnsavedChanges) => {
    setExecutionUnsavedByCase((current) => {
      if (Boolean(current[draftKey]) === hasUnsavedChanges) return current
      const next = { ...current }
      if (hasUnsavedChanges) next[draftKey] = true
      else delete next[draftKey]
      return next
    })
  }, [])
  const [testCaseConflict, setTestCaseConflict] = useState(null)
  const testCaseSaveQueues = useRef(new Map())
  const [showProjectAnalytics, setShowProjectAnalytics] = useState(false)
  const [workspaceView, setWorkspaceView] = useState('table')
  const hasFeaturePermission = (feature, action) => (
    user.role === 'admin' || Boolean(featurePermissions[user.role]?.[feature]?.[action])
  )
  const firstViewWithAccess = () => (
    ['test_board', 'internal_test_cases', 'uat_test_cases', 'execution_report', 'regression_runs', 'automation_library']
      .find((feature) => hasFeaturePermission(feature, 'view'))
  )
  const setActiveView = useCallback((view) => {
    const feature = featureViewForAppView[view]
    if (feature && user.role !== 'admin' && !featurePermissions[user.role]?.[feature]?.view) {
      const fallbackFeature = firstViewWithAccess()
      const fallbackView = Object.entries(featureViewForAppView)
        .find(([, featureKey]) => featureKey === fallbackFeature)?.[0] || 'board'
      setActiveViewState(fallbackFeature ? fallbackView : 'no-access')
      return
    }
    setWorkspaceView('table')
    setActiveViewState(view)
  }, [featurePermissions, user.role])
  const [visibleModuleColumns, setVisibleModuleColumns] = useState(() => {
    const saved = getLocalStorageValue('testtracker-module-case-columns', [])
    const allowedColumns = optionalModuleCaseColumns.map((column) => column.key)
    return Array.isArray(saved) ? saved.filter((column) => allowedColumns.includes(column)) : []
  })
  const [draftVisibleModuleColumns, setDraftVisibleModuleColumns] = useState(visibleModuleColumns)
  const [moduleCaseColumnOrder, setModuleCaseColumnOrder] = useState(() => {
    const defaultOrder = moduleCaseColumnDefinitions.map((column) => column.key)
    const saved = getLocalStorageValue('testtracker-module-case-column-order-v2', defaultOrder)
    const validSaved = Array.isArray(saved)
      ? saved.filter((key, index) => defaultOrder.includes(key) && saved.indexOf(key) === index)
      : []
    const pinnedColumns = [
      ...validSaved.filter((key) => pinnedModuleCaseColumns.includes(key)),
      ...pinnedModuleCaseColumns.filter((key) => !validSaved.includes(key)),
    ]
    return [
      ...pinnedColumns,
      ...validSaved.filter((key) => !pinnedModuleCaseColumns.includes(key)),
      ...defaultOrder.filter((key) => !validSaved.includes(key) && !pinnedModuleCaseColumns.includes(key)),
    ]
  })
  const [draftModuleCaseColumnOrder, setDraftModuleCaseColumnOrder] = useState(moduleCaseColumnOrder)
  const [uatModuleCaseColumnOrder, setUatModuleCaseColumnOrder] = useState(() => {
    const defaultOrder = uatModuleCaseColumnDefinitions.map((column) => column.key)
    const saved = getLocalStorageValue('testtracker-uat-case-column-order-v1', defaultOrder)
    const validSaved = Array.isArray(saved)
      ? saved.filter((key, index) => defaultOrder.includes(key) && saved.indexOf(key) === index)
      : []
    return [...validSaved, ...defaultOrder.filter((key) => !validSaved.includes(key))]
  })
  const [draftUatModuleCaseColumnOrder, setDraftUatModuleCaseColumnOrder] = useState(uatModuleCaseColumnOrder)
  const [phasePopup, setPhasePopup] = useState(null)
  const [showPhaseHistory, setShowPhaseHistory] = useState(false)
  const [phaseHistoryEvidenceError, setPhaseHistoryEvidenceError] = useState('')
  const [columnManagerMode, setColumnManagerMode] = useState('add')
  const [isColumnManagerOpen, setIsColumnManagerOpen] = useState(false)
  const [reportSearch, setReportSearch] = useState('')
  const [reportFilter, setReportFilter] = useState('all')
  const [reportFailuresFirst, setReportFailuresFirst] = useState(false)
  const [reportExecutorFilter, setReportExecutorFilter] = useState('all')
  const [reportPhaseFilter, setReportPhaseFilter] = useState('all')
  const [reportEnvironmentFilter, setReportEnvironmentFilter] = useState('all')
  const [trendPhaseFilter, setTrendPhaseFilter] = useState('all')
  const [dashboardDrilldownStatus, setDashboardDrilldownStatus] = useState('')
  const [boardPhaseFilter, setBoardPhaseFilter] = useState('all')
  const [boardProjectStatusDialog, setBoardProjectStatusDialog] = useState('')
  const [internalSummaryPhase, setInternalSummaryPhase] = useState('all')
  const [phaseStatusDrilldown, setPhaseStatusDrilldown] = useState('')
  const [showReportExportDialog, setShowReportExportDialog] = useState(false)
  const [adminUserSearch, setAdminUserSearch] = useState('')
  const [adminProjectSearch, setAdminProjectSearch] = useState('')
  const [adminProjectSort, setAdminProjectSort] = useState('none')
  const [boardModuleId, setBoardModuleId] = useState('')
  const [boardSubModuleId, setBoardSubModuleId] = useState('')
  const [boardRequirementId, setBoardRequirementId] = useState('')
  const [boardModuleFilter, setBoardModuleFilter] = useState('')
  const [boardSubModuleFilter, setBoardSubModuleFilter] = useState('')
  const [boardRequirementFilter, setBoardRequirementFilter] = useState('')
  const [boardTestCaseFilter, setBoardTestCaseFilter] = useState('')
  const [activityLogs, setActivityLogs] = useState([])
  const [activityFrom, setActivityFrom] = useState('')
  const [activityTo, setActivityTo] = useState('')
  const [activityProjectId, setActivityProjectId] = useState('all')
  const [activityActor, setActivityActor] = useState('all')
  const [showAiBuddyPanel, setShowAiBuddyPanel] = useState(false)
  const projectSaveQueue = useRef(Promise.resolve())
  const initialBulkRowsRef = useRef(null)
  const bulkUndoGroupRef = useRef('')
  const bulkUndoTimeoutRef = useRef(null)
  const initialNewBulkDraftRef = useRef(null)
  const bulkChangePreviewApprovedRef = useRef(false)
  const newCaseBulkPreviewApprovedRef = useRef(false)
  const requirementTabsRef = useRef(null)
  const moduleColumnManagerRef = useRef(null)
  const [openHierarchyMenuId, setOpenHierarchyMenuId] = useState('')

  const getActivityProjectId = useCallback((entry) => {
    if (entry.projectId) return entry.projectId
    if (entry.entity === 'project') return entry.entityId || ''
    const normalizedId = normalizeEntityId(entry.entityId)
    return projects.find((project) => project.id === entry.entityId
      || getProjectEntityIds(project).includes(normalizedId))?.id || ''
  }, [projects])

  const filteredActivityLogs = useMemo(() => {
    if (activityFrom && activityTo && activityTo < activityFrom) return []
    const fromTime = activityFrom ? new Date(`${activityFrom}T00:00:00`).getTime() : null
    const toTime = activityTo ? new Date(`${activityTo}T23:59:59.999`).getTime() : null
    return activityLogs.filter((entry) => {
      const createdTime = new Date(entry.createdAt).getTime()
      const entryProjectId = getActivityProjectId(entry)
      const entryActor = `${entry.actorName || 'Unknown'} (${entry.actorRole || 'unknown'})`
      return (!fromTime || createdTime >= fromTime)
        && (!toTime || createdTime <= toTime)
        && (activityProjectId === 'all' || entryProjectId === activityProjectId)
        && (activityActor === 'all' || entryActor === activityActor)
    })
  }, [activityLogs, activityFrom, activityTo, activityProjectId, activityActor, getActivityProjectId])
  const activityActors = useMemo(() => [...new Set(activityLogs.map((entry) => (
    `${entry.actorName || 'Unknown'} (${entry.actorRole || 'unknown'})`
  )))].sort((left, right) => left.localeCompare(right)), [activityLogs])

  const filteredAdminUsers = useMemo(() => {
    return users.filter((entry) => matchesSearchQuery(
      `${entry.name} ${entry.username} ${entry.role}`,
      adminUserSearch,
    ))
  }, [users, adminUserSearch])
  const projectBoardAssignments = (project) => {
    const qaUserIds = users.filter((entry) => entry.role === 'qa_engineer').map((entry) => entry.id)
    const viewerUserIds = users.filter((entry) => entry.role === 'viewer').map((entry) => entry.id)
    return getProjectBoards(project).map((board, index) => ({
      ...board,
      memberUserIds: project.boardAccessConfigured !== true
        ? index === 0 ? qaUserIds : []
        : Array.isArray(board.memberUserIds) ? board.memberUserIds : [],
      viewerUserIds: project.viewerAccessConfigured !== true
        ? viewerUserIds
        : Array.isArray(board.viewerUserIds) ? board.viewerUserIds : [],
    }))
  }
  const addProjectBoardsUntilCount = (project, boards, count) => {
    const nextBoards = [...boards]
    const boardNames = new Set(nextBoards.map((board) => board.name.toLocaleLowerCase()))
    let index = 0

    while (nextBoards.length < count) {
      const name = getTeamBoardName(index)
      index += 1
      if (boardNames.has(name.toLocaleLowerCase())) continue
      nextBoards.push(createProjectBoard(project, createId('board'), name))
      boardNames.add(name.toLocaleLowerCase())
    }

    return nextBoards
  }
  const originalEditProject = editProjectForm
    ? projects.find((project) => project.id === editProjectForm.id)
    : null
  const hasEditProjectChanges = Boolean(originalEditProject && (
    editProjectForm.name !== (originalEditProject.name || '')
    || editProjectForm.projectType !== (originalEditProject.projectType || 'standard')
    || editProjectForm.startDate !== (originalEditProject.startDate || '')
    || editProjectForm.endDate !== (originalEditProject.endDate || '')
    || editProjectForm.gitLabProjectUrl !== (originalEditProject.gitLabProjectUrl || '')
    || editProjectForm.boardCount !== getProjectBoards(originalEditProject).length
    || editProjectForm.accessAssignmentsChanged
  ))
  const originalEditUser = editUserForm ? users.find((entry) => entry.id === editUserForm.id) : null
  const hasEditUserChanges = Boolean(originalEditUser && (
    editUserForm.name !== originalEditUser.name
    || editUserForm.username !== originalEditUser.username
    || editUserForm.role !== originalEditUser.role
    || Boolean(editUserForm.password)
  ))
  const canCreateUser = Boolean(
    newUser.name.trim()
    && newUser.username.trim()
    && newUser.password.trim(),
  )
  const canCreateProject = Boolean(
    newProjectName.trim()
    && newProjectStartDate
    && newProjectEndDate
    && newProjectEndDate >= newProjectStartDate
    && normalizeGitLabProjectUrl(newProjectGitLabUrl) !== null,
  )
  const projectDateRangeInvalid = Boolean(
    newProjectStartDate && newProjectEndDate && newProjectEndDate < newProjectStartDate,
  )
  const activityDateRangeInvalid = Boolean(activityFrom && activityTo && activityTo < activityFrom)

  const hasViewPermission = user.role === 'admin' || [
    'test_board',
    'internal_test_cases',
    'uat_test_cases',
    'execution_report',
    'regression_runs',
    'automation_library',
  ].some((feature) => hasFeaturePermission(feature, 'view'))
  const canManageProjects = user.role === 'admin'
  const canEditProjectData = canManageProjects
  const activePermissionFeature = featureViewForAppView[activeView] || 'test_board'
  const canExportData = hasFeaturePermission(activePermissionFeature, 'export')
  const canViewProjectWorkspaceTabs = [
    'internal_test_cases',
    'uat_test_cases',
    'execution_report',
    'regression_runs',
  ].some((feature) => hasFeaturePermission(feature, 'view'))

  useEffect(() => {
    if (!isAuthenticated || !authReady) return
    if (activeView === 'no-access') {
      if (user.role === 'admin') {
        setActiveViewState('board')
        return
      }
    }
    if (user.role === 'admin') return
    const activeFeature = featureViewForAppView[activeView]
    if (!activeFeature || featurePermissions[user.role]?.[activeFeature]?.view) return
    const fallbackFeature = [
      'test_board',
      'internal_test_cases',
      'uat_test_cases',
      'execution_report',
      'regression_runs',
      'automation_library',
    ].find((feature) => featurePermissions[user.role]?.[feature]?.view)
    const fallbackView = Object.entries(featureViewForAppView)
      .find(([, feature]) => feature === fallbackFeature)?.[0]
    setActiveViewState(fallbackFeature ? fallbackView || 'board' : 'no-access')
  }, [activeView, authReady, featurePermissions, isAuthenticated, user.role])

  useEffect(() => {
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setDeferredInstallPrompt(event)
    }
    const handleAppInstalled = () => {
      setDeferredInstallPrompt(null)
      setInstallError('')
    }

    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleAppInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleAppInstalled)
    }
  }, [])

  const installApp = async () => {
    if (!deferredInstallPrompt) return

    try {
      await deferredInstallPrompt.prompt()
      await deferredInstallPrompt.userChoice
      setDeferredInstallPrompt(null)
    } catch (error) {
      console.error('The app installation prompt could not be opened.', error)
      setInstallError('Installation could not be started. Use the browser menu to install this app.')
    }
  }

  useEffect(() => {
    let isCurrent = true

    const restoreAuthentication = async () => {
      try {
        const token = getSessionValue(authTokenStorageKey, '')
        if (!token) return

        const response = await authenticatedFetch('/api/auth/me')
        if (!response.ok) {
          window.sessionStorage.removeItem(authTokenStorageKey)
          if (response.status === 401) return
          throw new Error('Your saved sign-in could not be verified.')
        }

        const { user: authenticatedUser, featurePermissions: currentFeaturePermissions } = await response.json()
        if (isCurrent) {
          setUser(authenticatedUser)
          if (currentFeaturePermissions) {
            setFeaturePermissions((current) => ({ ...current, [authenticatedUser.role]: currentFeaturePermissions }))
          }
          setIsAuthenticated(true)
        }
      } catch (error) {
        console.error('Authentication could not be restored:', error)
        if (isCurrent) setAuthError('Authentication could not be checked. Please refresh and try again.')
      } finally {
        if (isCurrent) setAuthReady(true)
      }
    }

    restoreAuthentication()
    return () => {
      isCurrent = false
    }
  }, [])

  useEffect(() => {
    if (!isAuthenticated) return undefined
    let isCurrent = true
    const refreshPermissions = async () => {
      try {
        const response = await authenticatedFetch('/api/auth/me')
        if (!response.ok) throw new Error('Current screen permissions could not be loaded.')
        const payload = await response.json()
        if (isCurrent && payload.featurePermissions) {
          setFeaturePermissions((current) => ({ ...current, [payload.user.role]: payload.featurePermissions }))
        }
      } catch (error) {
        console.error('Failed to load screen permissions:', error)
      }
    }
    void refreshPermissions()
    const timer = window.setInterval(() => void refreshPermissions(), 30000)
    return () => {
      isCurrent = false
      window.clearInterval(timer)
    }
  }, [isAuthenticated, user.id, user.role])

  useEffect(() => {
    const handleExpiredSession = () => {
      window.sessionStorage.removeItem(authTokenStorageKey)
      setIsAuthenticated(false)
      setUser({ name: '', role: '', username: '' })
      setFeaturePermissions(defaultFeaturePermissionMatrix)
      setIsProjectWorkspaceOpen(false)
      setExecutionEvidenceDrafts({})
      setAuthError('Your session has expired. Please sign in again.')
    }
    window.addEventListener('testtracker-session-expired', handleExpiredSession)
    return () => window.removeEventListener('testtracker-session-expired', handleExpiredSession)
  }, [])

  useEffect(() => {
    if (!showNotificationCenter) return undefined

    const closeOnOutsideClick = (event) => {
      if (!(event.target instanceof Element)) return
      if (event.target.closest('.notification-center, #notification-center-popover')) return
      setShowNotificationCenter(false)
    }

    document.addEventListener('pointerdown', closeOnOutsideClick)
    return () => document.removeEventListener('pointerdown', closeOnOutsideClick)
  }, [showNotificationCenter])

  useEffect(() => {
    if (!authReady || !isAuthenticated || !user.username) return
    const seenUsers = getLocalStorageValue('testtracker-user-guide-seen', [])
    if (!Array.isArray(seenUsers) || !seenUsers.includes(user.username)) {
      setShowUserGuide(true)
    }
  }, [authReady, isAuthenticated, user.username])

  useEffect(() => {
    if (!showUserGuide) return undefined
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') closeUserGuide()
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [showUserGuide])

  useEffect(() => {
    if (!phaseStatusDrilldown && !showBulkChangePreview) return undefined
    const closeOnEscape = (event) => {
      if (event.key !== 'Escape') return
      setPhaseStatusDrilldown('')
      setShowBulkChangePreview(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [phaseStatusDrilldown, showBulkChangePreview])

  useEffect(() => {
    window.sessionStorage.setItem('testtracker-project', JSON.stringify(selectedProjectId))
    window.sessionStorage.setItem('testtracker-board', JSON.stringify(selectedBoardId))
    window.sessionStorage.setItem('testtracker-module', JSON.stringify(selectedModuleId))
    window.sessionStorage.setItem('testtracker-submodule', JSON.stringify(selectedSubModuleId))
    window.sessionStorage.setItem('testtracker-requirement', JSON.stringify(selectedRequirementId))
    window.sessionStorage.setItem('testtracker-view', JSON.stringify(activeView))
    window.sessionStorage.setItem('testtracker-project-workspace-open', JSON.stringify(isProjectWorkspaceOpen))
  }, [selectedProjectId, selectedBoardId, selectedModuleId, selectedSubModuleId, selectedRequirementId, activeView, isProjectWorkspaceOpen])

  useEffect(() => {
    window.sessionStorage.setItem('testtracker-sidebar-collapsed', JSON.stringify(isSidebarCollapsed))
  }, [isSidebarCollapsed])

  useEffect(() => {
    window.sessionStorage.setItem('testtracker-project-list-expanded', JSON.stringify(isProjectListExpanded))
  }, [isProjectListExpanded])

  useEffect(() => {
    if (!showProjectAnalytics) return undefined

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setShowProjectAnalytics(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [showProjectAnalytics])

  useEffect(() => {
    if (!showReportExportDialog) return undefined

    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setShowReportExportDialog(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => window.removeEventListener('keydown', closeOnEscape)
  }, [showReportExportDialog])

  useEffect(() => {
    if (!boardProjectStatusDialog) return undefined

    const previousOverflow = document.body.style.overflow
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setBoardProjectStatusDialog('')
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [boardProjectStatusDialog])

  useEffect(() => {
    if (activeView !== 'module') setIsTestCaseOverviewExpanded(false)
  }, [activeView])

  useEffect(() => {
    if (!isTestCaseOverviewExpanded) return undefined

    const previousOverflow = document.body.style.overflow
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setIsTestCaseOverviewExpanded(false)
    }
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [isTestCaseOverviewExpanded])

  useEffect(() => {
    setLocalStorageValue('testtracker-module-case-columns', visibleModuleColumns)
    setLocalStorageValue('testtracker-module-case-column-order-v2', moduleCaseColumnOrder)
  }, [visibleModuleColumns, moduleCaseColumnOrder])

  useEffect(() => {
    setLocalStorageValue('testtracker-uat-case-column-order-v1', uatModuleCaseColumnOrder)
  }, [uatModuleCaseColumnOrder])

  useEffect(() => {
    if (!openHierarchyMenuId) return undefined

    const closeMenuOnOutsideClick = (event) => {
      if (!event.target.closest('.hierarchy-tab-menu, .module-action-menu')) {
        setOpenHierarchyMenuId('')
      }
    }

    document.addEventListener('mousedown', closeMenuOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeMenuOnOutsideClick)
  }, [openHierarchyMenuId])

  useEffect(() => {
    if (!isColumnManagerOpen) return undefined

    const closeColumnManagerOnEscape = (event) => {
      if (event.key === 'Escape') setIsColumnManagerOpen(false)
    }

    document.addEventListener('keydown', closeColumnManagerOnEscape)
    return () => {
      document.removeEventListener('keydown', closeColumnManagerOnEscape)
    }
  }, [isColumnManagerOpen])

  useEffect(() => {
    const viewerViews = ['board', 'project', 'module', 'uat', 'report', 'regression', 'automation-library']
    if (isAuthenticated && (
      (user.role !== 'admin' && ['admin', 'access-control'].includes(activeView))
      || (user.role === 'viewer' && !viewerViews.includes(activeView))
    )) {
      setActiveView('board')
    }
  }, [isAuthenticated, user.role, activeView])

  useEffect(() => {
    if (activeView === 'runs') setActiveView('module')
  }, [activeView])

  const persistProject = async (project, action, details, entity = 'project') => {
    if (!project?.id) return

    const actor = { name: user.name, role: user.role }
    const boardContextId = project.activeBoardId || ''
    const projectPayload = boardContextId ? saveActiveBoardToProject(project) : project
    const requestPayload = {
      ...projectPayload,
      ...(boardContextId ? {
        boardContextId,
        boardRevision: project.activeBoardRevision,
      } : {}),
    }

    const save = async () => {
      let projectSaved = false
      try {
        const projectResponse = await authenticatedFetch(`/api/projects/${project.id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(requestPayload),
        })
        if (!projectResponse.ok) {
          throw new Error(await getApiErrorMessage(projectResponse, 'Project changes could not be saved.'))
        }
        const savedProject = await readApiResponseJson(projectResponse, 'Project changes could not be saved.')
        projectSaved = true
        setProjects((current) => current.map((item) => {
          if (item.id !== project.id) return item
          const savedBoardRevisions = new Map((savedProject.boards ?? []).map((board) => [board.id, board.revision]))
          const currentBoards = Array.isArray(item.boards) ? item.boards : savedProject.boards
          return {
            ...item,
            _revision: Math.max(item._revision ?? 0, savedProject._revision ?? 0),
            ...(Array.isArray(currentBoards) ? {
              boards: currentBoards.map((board) => ({
                ...board,
                revision: savedBoardRevisions.get(board.id) ?? board.revision,
              })),
            } : {}),
          }
        }))

        const activityResponse = await authenticatedFetch('/api/activity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actor,
            action,
            entity,
            entityId: project.id,
            projectId: project.id,
            details,
          }),
        })
        if (!activityResponse.ok) throw new Error('Project saved, but activity history could not be updated.')

        void refreshNotifications()
        const response = await authenticatedFetch('/api/activity')
        if (response.ok) {
          setActivityLogs(await response.json())
        }
        return true
      } catch (error) {
        console.error('Persistence failed:', error)
        if (projectSaved) {
          alert(`Project changes were saved, but activity history could not be updated: ${error.message || 'Unknown error.'}`)
          return true
        }
        alert(`${error.message || 'Project changes could not be saved.'} Refresh the page to reload saved data.`)
        return false
      }
    }

    projectSaveQueue.current = projectSaveQueue.current.catch(() => {}).then(save)
    return projectSaveQueue.current
  }

  const persistTestCaseUpdate = (
    baseProject,
    requirementId,
    testCaseId,
    updatedTestCase,
    details,
    setSaveStatus = () => {},
    setSavedAt = () => {},
  ) => {
    const sourceTestCase = getProjectTestCases(baseProject).find((entry) => (
      entry.requirement.id === requirementId && entry.testCase.id === testCaseId
    ))?.testCase
    if (!sourceTestCase) return Promise.resolve(false)

    const changedFields = Object.fromEntries(
      Object.entries(updatedTestCase).filter(([field, value]) => (
        JSON.stringify(sourceTestCase[field]) !== JSON.stringify(value)
      )),
    )
    if (!Object.keys(changedFields).length) return Promise.resolve(true)

    const boardId = baseProject.activeBoardId || ''
    const queueKey = `${baseProject.id}:${boardId}:${requirementId}:${testCaseId}`
    let queue = testCaseSaveQueues.current.get(queueKey)
    if (!queue) {
      queue = { tail: Promise.resolve(true), expected: sourceTestCase, draft: sourceTestCase }
      testCaseSaveQueues.current.set(queueKey, queue)
    }
    queue.draft = { ...queue.draft, ...changedFields }
    const desiredTestCase = queue.draft
    setProjects((current) => current.map((project) => project.id === baseProject.id
      ? mapProjectTestCases(project, (testCase, requirement) => (
        requirement.id === requirementId && testCase.id === testCaseId ? desiredTestCase : testCase
      ), boardId)
      : project))
    setSaveStatus('saving')

    const save = async (previousSaveSucceeded) => {
      if (!previousSaveSucceeded) return false
      try {
        const response = await authenticatedFetch(
          `/api/projects/${encodeURIComponent(baseProject.id)}/requirements/${encodeURIComponent(requirementId)}/test-cases/${encodeURIComponent(testCaseId)}${boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''}`,
          {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              expectedTestCase: queue.expected,
              testCase: desiredTestCase,
            }),
          },
        )
        const payload = await readApiResponseJson(response, 'Test case changes could not be saved.')
        if (response.status === 409) {
          setTestCaseConflict({
            projectId: baseProject.id,
            boardId,
            requirementId,
            testCaseId,
            details,
            localTestCase: queue.draft,
            latestTestCase: payload.latestTestCase,
            latestProject: payload.latestProject,
            setSaveStatus,
            setSavedAt,
          })
          setSaveStatus('error')
          return false
        }
        if (!response.ok) throw new Error(payload.message || 'Test case changes could not be saved.')

        queue.expected = payload.testCase
        setProjects((current) => current.map((project) => {
          if (project.id !== baseProject.id) return project
          const updatedProject = mapProjectTestCases(project, (testCase, requirement) => (
              requirement.id === requirementId && testCase.id === testCaseId ? queue.draft : testCase
          ), boardId)
          const savedBoardRevision = payload.project?.boards?.find((board) => board.id === boardId)?.revision
          return {
            ...updatedProject,
            _revision: Math.max(project._revision ?? 0, payload.project?._revision ?? 0),
            ...(boardId ? {
              boards: updatedProject.boards.map((board) => board.id === boardId
                ? { ...board, revision: savedBoardRevision ?? board.revision }
                : board),
            } : {}),
          }
        }))

        const activityResponse = await authenticatedFetch('/api/activity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actor: { name: user.name, role: user.role },
            action: 'update',
            entity: 'testcase',
            entityId: testCaseId,
            projectId: baseProject.id,
            details,
            changes: Object.keys(changedFields),
          }),
        })
        if (!activityResponse.ok) throw new Error('Test case saved, but activity history could not be updated.')

        void refreshNotifications()
        if (JSON.stringify(queue.draft) === JSON.stringify(queue.expected)) setSaveStatus('saved')
        setSavedAt(payload.testCase?.updatedAt || new Date().toISOString())
        return true
      } catch (error) {
        console.error('Test case persistence failed:', error)
        alert(`${error.message || 'Test case changes could not be saved.'} Your edits are still visible; retry after resolving the issue.`)
        setSaveStatus('error')
        return false
      }
    }

    const operation = queue.tail.catch(() => false).then(save)
    queue.tail = operation
    operation.finally(() => {
      if (testCaseSaveQueues.current.get(queueKey) !== queue || queue.tail !== operation) return
      if (JSON.stringify(queue.draft) === JSON.stringify(queue.expected) || testCaseConflict) {
        testCaseSaveQueues.current.delete(queueKey)
      }
    })
    return operation
  }

  const resolveTestCaseConflict = async (overwriteLatest) => {
    if (!testCaseConflict) return
    const {
      projectId,
      boardId = '',
      requirementId,
      testCaseId,
      localTestCase,
      latestTestCase,
      setSaveStatus,
      setSavedAt,
    } = testCaseConflict
    const queueKey = `${projectId}:${boardId}:${requirementId}:${testCaseId}`
    if (!overwriteLatest) {
      setProjects((current) => current.map((project) => project.id === projectId
        ? {
          ...mapProjectTestCases(project, (testCase, requirement) => (
            requirement.id === requirementId && testCase.id === testCaseId ? latestTestCase : testCase
          ), boardId),
          _revision: Math.max(project._revision ?? 0, testCaseConflict.latestProject?._revision ?? 0),
        }
        : project))
      testCaseSaveQueues.current.delete(queueKey)
      setSaveStatus('saved')
      if (latestTestCase.updatedAt) setSavedAt(latestTestCase.updatedAt)
      setTestCaseConflict(null)
      return
    }

    if (bulkMode === 'add-new' && !newCaseBulkPreviewApprovedRef.current) {
      setShowNewCaseBulkPreview(true)
      return
    }

    try {
      const response = await authenticatedFetch(
        `/api/projects/${encodeURIComponent(projectId)}/requirements/${encodeURIComponent(requirementId)}/test-cases/${encodeURIComponent(testCaseId)}${boardId ? `?boardId=${encodeURIComponent(boardId)}` : ''}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ expectedTestCase: latestTestCase, testCase: localTestCase }),
        },
      )
      const payload = await response.json()
      if (response.status === 409) {
        setTestCaseConflict((current) => current ? {
          ...current,
          latestTestCase: payload.latestTestCase,
          latestProject: payload.latestProject,
        } : current)
        return
      }
      if (!response.ok) throw new Error(payload.message || 'Your changes could not be saved.')
      setProjects((current) => current.map((project) => {
        if (project.id !== projectId) return project
        const updatedProject = mapProjectTestCases(project, (testCase, requirement) => (
            requirement.id === requirementId && testCase.id === testCaseId ? payload.testCase : testCase
        ), boardId)
        const savedBoardRevision = payload.project?.boards?.find((board) => board.id === boardId)?.revision
        return {
          ...updatedProject,
          _revision: Math.max(project._revision ?? 0, payload.project?._revision ?? 0),
          ...(boardId ? {
            boards: updatedProject.boards.map((board) => board.id === boardId
              ? { ...board, revision: savedBoardRevision ?? board.revision }
              : board),
          } : {}),
        }
      }))
      testCaseSaveQueues.current.delete(queueKey)
      setSaveStatus('saved')
      setSavedAt(payload.testCase?.updatedAt || new Date().toISOString())
      setTestCaseConflict(null)
    } catch (error) {
      console.error('Conflict resolution failed:', error)
      alert(error.message || 'Your changes could not be saved.')
    }
  }

  const saveBatchMetadataOption = (field, value) => {
    if (!canEditTestCases || !selectedProject) return

    const nextProject = appendTestCaseMetadataOptions(selectedProject, field, value)
    if (nextProject === selectedProject) return

    setProjects((current) => current.map((project) => (
      project.id === nextProject.id ? nextProject : project
    )))
    persistProject(nextProject, 'update', `Saved test case ${field} option: ${value}`, 'testcase')
  }

  const persistExecutionProject = (project, details) => {
    const changedEntry = getProjectTestCases(project).find(({ requirement, testCase }) => {
      const previous = getProjectTestCases(selectedProject).find((entry) => (
        entry.requirement.id === requirement.id && entry.testCase.id === testCase.id
      ))?.testCase
      return previous && JSON.stringify(previous) !== JSON.stringify(testCase)
    })
    if (!changedEntry) return Promise.resolve(false)
    const savedAtKey = `${selectedProject.id}:${changedEntry.requirement.id}:${changedEntry.testCase.id}`
    return persistTestCaseUpdate(
      selectedProject,
      changedEntry.requirement.id,
      changedEntry.testCase.id,
      changedEntry.testCase,
      details,
      setExecutionSaveStatus,
      (savedAt) => setExecutionSavedAtByCase((current) => ({ ...current, [savedAtKey]: savedAt })),
    )
  }

  const persistUatExecutionProject = async (project, details) => {
    setUatExecutionSaveStatus('saving')
    const saved = await persistProject(project, 'update', details, 'testcase')
    setUatExecutionSaveStatus(saved ? 'saved' : 'error')
    if (saved) {
      setUatExecutionSavedAtByCase((current) => ({
        ...current,
        [`${selectedProject.id}:${selectedRequirementId}:${selectedTestCaseId}`]: new Date().toISOString(),
      }))
    }
    return saved
  }

  const refreshActivityLogs = async () => {
    if (!user?.username || user.role !== 'admin') return

    try {
      const response = await authenticatedFetch('/api/activity')
      if (response.ok) {
        setActivityLogs(await response.json())
      }
    } catch (error) {
      console.error('Failed to load activity log:', error)
    }
  }

  useEffect(() => {
    if (!isAuthenticated || user.role !== 'admin' || activeView !== 'admin' || adminAction !== 'access-control') return undefined
    let isCurrent = true
    const loadPermissions = async () => {
      setAccessControlStatus('')
      try {
        const response = await authenticatedFetch('/api/access-control')
        const payload = await response.json()
        if (!response.ok) throw new Error(payload.message || 'Access permissions could not be loaded.')
        if (isCurrent) {
          const permissions = payload.featurePermissions || defaultFeaturePermissionMatrix
          setFeaturePermissionMatrix(permissions)
          setSavedFeaturePermissionMatrix(permissions)
        }
      } catch (error) {
        console.error('Failed to load access permissions:', error)
        if (isCurrent) setAccessControlStatus(error.message || 'Access permissions could not be loaded.')
      }
    }
    void loadPermissions()
    return () => {
      isCurrent = false
    }
  }, [isAuthenticated, user.role, activeView, adminAction])

  const saveAccessControl = async () => {
    setIsSavingAccessControl(true)
    setAccessControlStatus('')
    try {
      const response = await authenticatedFetch('/api/access-control', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ featurePermissions: featurePermissionMatrix }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.message || 'Access permissions could not be saved.')
      setFeaturePermissionMatrix(payload.featurePermissions)
      setSavedFeaturePermissionMatrix(payload.featurePermissions)
      setFeaturePermissions(payload.featurePermissions)
      setAccessControlStatus('Access permissions saved.')
    } catch (error) {
      console.error('Failed to save access permissions:', error)
      setAccessControlStatus(error.message || 'Access permissions could not be saved.')
    } finally {
      setIsSavingAccessControl(false)
    }
  }

  const restoreSavedFeaturePermissions = (featureKey) => {
    setFeaturePermissionMatrix((current) => Object.fromEntries(
      Object.entries(savedFeaturePermissionMatrix).map(([role, rolePermissions]) => [
        role,
        {
          ...current[role],
          [featureKey]: rolePermissions[featureKey],
        },
      ]),
    ))
  }

  const refreshNotifications = async () => {
    try {
      const response = await authenticatedFetch('/api/notifications')
      if (!response.ok) throw new Error('Notifications could not be loaded.')
      const payload = await response.json()
      setNotifications(Array.isArray(payload.notifications) ? payload.notifications : [])
      setNotificationError('')
    } catch (error) {
      console.error('Failed to load notifications:', error)
      setNotificationError(error.message || 'Notifications could not be loaded.')
    }
  }

  useEffect(() => {
    if (!isAuthenticated) return undefined
    void refreshNotifications()
    const timer = window.setInterval(() => void refreshNotifications(), 30000)
    return () => window.clearInterval(timer)
  }, [isAuthenticated, user.id, user.role])

  const markNotificationRead = async (notificationId) => {
    const response = await authenticatedFetch(`/api/notifications/${encodeURIComponent(notificationId)}/read`, {
      method: 'PUT',
    })
    if (!response.ok) {
      const payload = await response.json()
      throw new Error(payload.message || 'Notification could not be marked as read.')
    }
    setNotifications((current) => current.map((notification) => (
      notification.id === notificationId
        ? { ...notification, readAt: notification.readAt || new Date().toISOString() }
        : notification
    )))
  }

  const markAllNotificationsRead = async () => {
    const response = await authenticatedFetch('/api/notifications/read-all', { method: 'PUT' })
    if (!response.ok) {
      const payload = await response.json()
      throw new Error(payload.message || 'Notifications could not be marked as read.')
    }
    await refreshNotifications()
  }

  const clearNotification = async (notificationId) => {
    const response = await authenticatedFetch(`/api/notifications/${encodeURIComponent(notificationId)}`, {
      method: 'DELETE',
    })
    if (!response.ok) {
      const payload = await response.json()
      throw new Error(payload.message || 'Notification could not be cleared.')
    }
    setNotifications((current) => current.filter((notification) => notification.id !== notificationId))
  }

  const handleNotificationSelect = async (notification) => {
    setNotificationError('')
    try {
      if (!notification.readAt) await markNotificationRead(notification.id)
      setShowNotificationCenter(false)
      const repositoryNotification = /^automation-repo:(.+)$/.exec(notification.entityId || '')
      if (repositoryNotification) {
        const repositoryProject = projects.find((item) => item.id === notification.projectId)
        if (!repositoryProject) return
        setSelectedProjectId(repositoryProject.id)
        setAutomationRepositoryFocusVersionId(repositoryNotification[1])
        setActiveView('automation-library')
        return
      }
      if (/^BUG-\d+$/i.test(notification.entityId || '')) return
      const project = projects.find((item) => item.id === notification.projectId)
      if (!project) return
      setSelectedProjectId(project.id)
      const targetEntries = project.modules.flatMap((module) => getModuleSubModules(module).flatMap((subModule) =>
        (subModule.requirements ?? []).flatMap((requirement) =>
          (requirement.testCases ?? [])
            .filter((testCase) => testCase.id === notification.entityId)
            .map((testCase) => ({ module, subModule, requirement, testCase })),
        ),
      ))
      const target = targetEntries[0]
      if (target) {
        setSelectedModuleId(target.module.id)
        setSelectedSubModuleId(target.subModule.id)
        setSelectedRequirementId(target.requirement.id)
        setSelectedTestCaseId(target.testCase.id)
        setIsExecutionExpanded(true)
      }
      setActiveView('module')
    } catch (error) {
      console.error('Failed to open notification:', error)
      setNotificationError(error.message || 'Notification could not be opened.')
    }
  }

  const renderNotificationSection = (label, items, emptyMessage) => (
    <section className="notification-group" aria-label={`${label} notifications`}>
      <h3 className="notification-group-heading">
        <span>{label}</span>
        <span className="notification-group-count">{items.length}</span>
      </h3>
      {items.length ? items.map((notification) => (
        <div key={notification.id} className="notification-entry">
          <button
            type="button"
            className={`notification-item${notification.readAt ? '' : ' unread'}`}
            onClick={() => void handleNotificationSelect(notification)}
          >
            <span>{notification.message}</span>
            <time dateTime={notification.createdAt}>{new Date(notification.createdAt).toLocaleString()}</time>
          </button>
          {notification.readAt && (
            <button
              type="button"
              className="notification-clear-button"
              aria-label={`Clear notification: ${notification.message}`}
              onClick={() => void clearNotification(notification.id).catch((error) => {
                console.error('Failed to clear notification:', error)
                setNotificationError(error.message || 'Notification could not be cleared.')
              })}
            >
              Clear
            </button>
          )}
        </div>
      )) : <p className="notification-group-empty">{emptyMessage}</p>}
    </section>
  )

  const downloadProjectBackup = async () => {
    setBackupStatus('')
    try {
      const response = await authenticatedFetch('/api/admin/backup')
      if (!response.ok) throw new Error('Project backup could not be created.')
      const backup = await response.json()
      const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `testtracker-project-backup-${new Date().toISOString().slice(0, 10)}.json`
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
      setBackupStatus(`${backup.projects.length} project(s) exported. User accounts and sessions are not included.`)
    } catch (error) {
      console.error('Project backup failed:', error)
      setBackupStatus(error.message || 'Project backup failed.')
    }
  }

  const restoreProjectBackupFile = async (event) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    setBackupStatus('')
    try {
      const backup = JSON.parse(await file.text())
      if (!Array.isArray(backup?.projects)) throw new Error('The selected file is not a valid project backup.')
      const projectCount = backup.projects.length
      if (!await confirmAppDialog(`Restore ${projectCount} project(s)? Existing projects with matching IDs will be replaced. Other projects and all user accounts will remain unchanged.`)) return
      const response = await authenticatedFetch('/api/admin/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ backup, confirmed: true }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.message || 'The project backup could not be restored.')
      setProjects(payload.projects)
      setBackupStatus(`Restored ${payload.restoredCount} project(s).`)
      await refreshActivityLogs()
    } catch (error) {
      console.error('Project backup restore failed:', error)
      setBackupStatus(error.message || 'The project backup could not be restored.')
    }
  }

  useEffect(() => {
    const loadData = async () => {
      setIsRefreshingAppData(true)
      try {
        const [usersResponse, projectsResponse] = await Promise.all([
          user.role === 'admin' ? authenticatedFetch('/api/users') : Promise.resolve(null),
          authenticatedFetch('/api/projects'),
        ])

        if ((usersResponse && !usersResponse.ok) || !projectsResponse.ok) {
          throw new Error('Unable to load application data.')
        }

        const nextUsers = usersResponse ? await usersResponse.json() : []
        const nextProjects = await projectsResponse.json()

        setUsers(nextUsers)
        setProjects(nextProjects)
        const accessibleBoards = user.role === 'admin'
          ? []
          : nextProjects.flatMap((project) => getProjectBoards(project).map((board) => ({
            projectId: project.id,
            boardId: board.id,
          })))
        const hasSingleBoardAssignment = accessibleBoards.length === 1
        const hasMultipleBoardAssignments = accessibleBoards.length > 1
        setActiveView((currentView) => {
          if (user.role === 'admin') return currentView === 'dashboard' ? 'board' : currentView
          if (hasSingleBoardAssignment) return 'module'
          if (hasMultipleBoardAssignments) return 'project'
          return 'board'
        })
        if (user.role !== 'admin') setIsProjectWorkspaceOpen(false)

        if (nextProjects.length > 0) {
          const assignedProject = hasSingleBoardAssignment
            ? nextProjects.find((project) => project.id === accessibleBoards[0].projectId)
            : null
          const savedProject = assignedProject
            ?? nextProjects.find((project) => project.id === selectedProjectId)
            ?? nextProjects.find((project) => !project.archived)
            ?? nextProjects[0]
          const projectBoards = getProjectBoards(savedProject)
          const savedBoard = hasSingleBoardAssignment
            ? projectBoards.find((board) => board.id === accessibleBoards[0].boardId) ?? null
            : hasMultipleBoardAssignments
              ? null
              : projectBoards.find((board) => board.id === selectedBoardId)
                ?? (activeView === 'project' ? null : projectBoards[0])
          const workspaceProject = savedBoard ? getProjectForBoard(savedProject, savedBoard.id) : savedProject
          const savedModule = workspaceProject.modules.find((module) => module.id === selectedModuleId) ?? workspaceProject.modules[0]
          const savedSubModule = getModuleSubModules(savedModule).find((subModule) => subModule.id === selectedSubModuleId) ?? getModuleSubModules(savedModule)[0]
          const savedRequirement = savedSubModule?.requirements.find((requirement) => requirement.id === selectedRequirementId) ?? savedSubModule?.requirements[0]
          setSelectedProjectId(savedProject.id)
          setSelectedBoardId(savedBoard?.id ?? '')
          setSelectedModuleId(savedModule?.id ?? '')
          setSelectedSubModuleId(savedSubModule?.id ?? '')
          setSelectedRequirementId(savedRequirement?.id ?? '')
        } else {
          setSelectedProjectId('')
          setSelectedBoardId('')
          setSelectedModuleId('')
          setSelectedSubModuleId('')
          setSelectedRequirementId('')
        }
      } catch (error) {
        console.error('Failed to load app data:', error)
        alert('Unable to load data from the backend. Please start the API server.')
      } finally {
        setIsRefreshingAppData(false)
      }
    }

    if (!authReady || !isAuthenticated || !hasViewPermission) return undefined
    loadData()
    return undefined
  }, [authReady, isAuthenticated, user.role, hasViewPermission])

  useEffect(() => {
    if (!isAuthenticated || hasViewPermission) return
    setProjects([])
    setSelectedProjectId('')
    setSelectedModuleId('')
    setSelectedSubModuleId('')
    setSelectedRequirementId('')
    setActiveView('board')
  }, [isAuthenticated, hasViewPermission, setActiveView])

  useEffect(() => {
    refreshActivityLogs()
  }, [user, projects])

  const activeProjects = useMemo(() => projects.filter((project) => !project.archived), [projects])
  const accessibleProjectBoards = useMemo(() => activeProjects.flatMap((project) => (
    getProjectBoards(project).map((board) => ({
      projectId: project.id,
      boardId: board.id,
    }))
  )), [activeProjects])
  const singleAccessibleProjectBoard = accessibleProjectBoards.length === 1
    ? accessibleProjectBoards[0]
    : null
  const isSingleAssignedBoard = user.role !== 'admin' && Boolean(singleAccessibleProjectBoard)
  const selectedProjectRecord = projects.find((project) => project.id === selectedProjectId)
    ?? activeProjects[0]
  const selectedBoard = selectedBoardId
    ? getProjectBoards(selectedProjectRecord).find((board) => board.id === selectedBoardId) ?? null
    : null
  const selectedProject = selectedBoard
    ? getProjectForBoard(selectedProjectRecord, selectedBoard.id)
    : selectedProjectRecord
  const regressionCaseResults = useMemo(() => {
    const latestResults = new Map()
    const regressionRuns = Array.isArray(selectedProject?.regressionRuns) ? selectedProject.regressionRuns : []
    regressionRuns.forEach((run) => {
      const runCases = Array.isArray(run.cases) ? run.cases : []
      runCases.forEach((testCase) => {
        if (!testCase.executed) return
        const key = testCase.key || `${testCase.moduleId}::${testCase.requirementId}::${testCase.testCaseId}`
        const timestamp = Date.parse(testCase.resultUpdatedAt || testCase.updatedAt || testCase.executedAt || run.updatedAt || run.createdAt || '') || 0
        const current = latestResults.get(key)
        if (!current || timestamp >= current.timestamp) {
          latestResults.set(key, { status: testCase.status || 'Not Run', timestamp })
        }
      })
    })
    return latestResults
  }, [selectedProject?.id, selectedProject?.regressionRuns])
  const getRegressionMarkerClass = (status) => {
    if (status === 'Pass') return 'regression-case-marker-pass'
    if (status === 'Fail') return 'regression-case-marker-fail'
    if (status === 'Blocked') return 'regression-case-marker-blocked'
    return 'regression-case-marker-not-run'
  }
  const workflowTemplate = getWorkflowTemplate(selectedProject)
  const isFlatWorkflow = workflowTemplate === 'flat'
  const isAgileWorkflow = workflowTemplate === 'agile'
  const isImplicitRequirementWorkflow = isFlatWorkflow || isAgileWorkflow
  const hierarchyParentLabel = isAgileWorkflow ? 'Epic' : 'Module'
  const hierarchyChildLabel = isAgileWorkflow ? 'Story' : 'Submodule'
  const canManageTestwork = user.role === 'admin' && !selectedProject?.archived
  const activeTestCaseFeature = activeView === 'uat' ? 'uat_test_cases' : 'internal_test_cases'
  const canCreateTestCases = hasFeaturePermission(activeTestCaseFeature, 'create_test_case') && !selectedProject?.archived
  const canEditTestCases = hasFeaturePermission(activeTestCaseFeature, 'edit_test_case') && !selectedProject?.archived
  const canDeleteTestCases = hasFeaturePermission(activeTestCaseFeature, 'delete_test_case') && !selectedProject?.archived
  const canExecuteTests = hasFeaturePermission(activeTestCaseFeature, 'execute') && !selectedProject?.archived
  const canViewActiveTestCases = hasFeaturePermission(activeTestCaseFeature, 'view')
  const isAiBuddyProject = selectedProject?.id === 'project-ai-buddy' || selectedProject?.name === 'AI Buddy'
  const selectedModule =
    selectedProject?.modules.find((module) => module.id === selectedModuleId) ??
    selectedProject?.modules[0]
  const availableSubModules = getModuleSubModules(selectedModule).filter((subModule) => !subModule.legacy)
  const selectedSubModule = availableSubModules.find((subModule) => subModule.id === selectedSubModuleId) ?? availableSubModules[0]
  const isUatWorkspace = activeView === 'uat'
  const uatCaseEntries = useMemo(() => getUatCaseEntries(selectedProject), [selectedProject])
  const uatExecutionCounts = useMemo(() => {
    const counts = { Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0 }
    uatCaseEntries.forEach(({ testCase }) => {
      const resultStatus = getUatExecutionResult(testCase)?.status
      const status = executionOptions.includes(resultStatus) ? resultStatus : 'Not Run'
      counts[status] += 1
    })
    return counts
  }, [uatCaseEntries])
  const selectedUatRequirementEntries = isUatWorkspace
    ? uatCaseEntries.filter((entry) => (
      entry.module.id === selectedModule?.id
      && entry.subModule.id === selectedSubModule?.id
      && entry.requirement.id === selectedRequirementId
    ))
    : []
  const selectedUatRequirement = selectedUatRequirementEntries[0]?.requirement
  const selectedRequirement = isUatWorkspace && selectedUatRequirement
    ? {
        ...selectedUatRequirement,
        testCases: selectedUatRequirementEntries.map((entry) => entry.testCase),
      }
    :
    selectedSubModule?.requirements.find((requirement) => requirement.id === selectedRequirementId) ??
    selectedSubModule?.requirements[0] ??
    selectedModule?.requirements?.find((requirement) => requirement.id === selectedRequirementId) ??
    selectedModule?.requirements?.[0]
  const selectedTestCase = isUatWorkspace
    ? selectedUatRequirementEntries.find((entry) => entry.testCase.id === selectedTestCaseId)?.testCase
    : selectedRequirement?.testCases.find((testCase) => testCase.id === selectedTestCaseId)
  const projectTestCaseEntries = useMemo(() => getProjectTestCases(selectedProject), [selectedProject])
  const projectTestCycles = selectedProject?.testCycles ?? []
  const selectedTestCycle = projectTestCycles.find((cycle) => cycle.id === selectedTestCycleId) ?? projectTestCycles[0] ?? null
  const selectedCycleExecutions = selectedTestCycle?.executions ?? []
  const testingAvailability = useMemo(() => {
    if (!selectedProject) {
      return { totalModules: 0, availableModules: 0, totalRequirements: 0, availableRequirements: 0 }
    }

    const requirements = selectedProject.modules.flatMap((module) => getModuleSubModules(module).flatMap((subModule) => subModule.requirements))
    return {
      totalModules: selectedProject.modules.length,
      availableModules: selectedProject.modules.filter((module) => module.availableToTest !== false).length,
      totalRequirements: requirements.length,
      availableRequirements: requirements.filter(
        (requirement) => requirement.status === 'Ready for Test' || requirement.testCases.length > 0,
      ).length,
    }
  }, [selectedProject])

function TestCaseExecutionPanel({
  testCase,
  projectId,
  projectName,
  gitLabProjectUrl,
  draftUserKey = '',
  requirementId,
  requirementDescription,
  showRequirementContext = true,
  workPackage,
  subModuleName,
  feature,
  role,
  platform,
  testCaseType,
  scenario,
  preconditions,
  inputData,
  executionMode = 'phases',
  initialRetestPhase = '',
  initialRetestEnvironment = '',
  initialPhaseOverride = '',
  initialEnvironmentOverride = '',
  isExpanded,
  canManage,
  canDeleteEvidence,
  executionEvidenceDrafts = {},
  setExecutionEvidenceDrafts,
  onUnsavedChangesChange,
  savedExecutionFeedback,
  onResultDraftChange,
  onResultSaved,
  onUpdatePhase,
  onChangeFailureComment,
  onChangeBugLink,
  saveStatus,
  savedAt = '',
  caseIndex,
  caseCount,
  onPrevious,
  onNext,
}) {
  const [failureComment, setFailureComment] = useState(executionMode === 'uat'
    ? getUatExecutionResult(testCase)?.failureComment || ''
    : testCase.failureComment || '')
  const [bugLinkValue, setBugLinkValue] = useState(executionMode === 'uat'
    ? getUatExecutionResult(testCase)?.bugIdLink || ''
    : testCase.bugIdLink || '')
  const [gitLabIssueStatus, setGitLabIssueStatus] = useState({ status: 'idle', message: '' })
  const stepDescriptions = getTestStepDescriptions(testCase.testSteps)
  const expectedResults = getTestStepDescriptions(testCase.expectedResult)
  const testStepsText = stepDescriptions.map((step, index) => `${index + 1}. ${step}`).join('\n')
  const expectedResultsText = expectedResults.map((result, index) => `${index + 1}. ${result}`).join('\n')
  const phaseOptions = executionMode === 'uat' ? ['UAT'] : testPhaseOptions
  const initialPhase = executionMode === 'uat'
    ? 'UAT'
    : testPhaseOptions.includes(initialPhaseOverride)
      ? initialPhaseOverride
      : testPhaseOptions.includes(initialRetestPhase)
      ? initialRetestPhase
      : testPhaseOptions.includes(testCase.testPhase) ? testCase.testPhase : testPhaseOptions[0]
  const phaseSelectionStorageKey = `testtracker-phase-selection:${projectId}:${testCase.id}:${executionMode}`
  const evidenceDraftKey = getExecutionEvidenceDraftKey(draftUserKey, projectId, testCase.id, executionMode)
  const evidenceDraft = executionEvidenceDrafts[evidenceDraftKey] ?? emptyExecutionEvidenceDraft
  const storedPhaseSelection = useMemo(() => {
    try {
      const saved = window.sessionStorage.getItem(phaseSelectionStorageKey)
      return saved ? JSON.parse(saved) : null
    } catch (error) {
      console.warn('Saved phase selection could not be restored:', error)
      return null
    }
  }, [phaseSelectionStorageKey])
  const [activePhase, setActivePhase] = useState(() => (
    phaseOptions.includes(storedPhaseSelection?.activePhase) ? storedPhaseSelection.activePhase : initialPhase
  ))
  const [phaseEnvironments, setPhaseEnvironments] = useState(() => Object.fromEntries(
    phaseOptions.map((phase) => [
      phase,
      executionMode === 'uat' ? 'UAT' : (
        storedPhaseSelection?.phaseEnvironments?.[phase]
        || (phase === initialPhase && initialRetestEnvironment)
        || getPhaseEnvironment(testCase, phase)
      ),
    ]),
  ))
  useEffect(() => {
    if (!testPhaseOptions.includes(initialPhaseOverride)) return
    setActivePhase(initialPhaseOverride)
    setPhaseEnvironments((current) => ({
      ...current,
      [initialPhaseOverride]: initialEnvironmentOverride,
    }))
  }, [initialEnvironmentOverride, initialPhaseOverride])
  const [phaseDrafts, setPhaseDrafts] = useState(() => (
    executionMode === 'uat' ? {} : storedPhaseSelection?.phaseDrafts || {}
  ))
  const pendingEvidenceByPhase = evidenceDraft.pendingEvidenceByPhase
  const pendingEvidenceRemovalIdsByPhase = evidenceDraft.pendingEvidenceRemovalIdsByPhase
  const [evidenceError, setEvidenceError] = useState('')
  const [evidenceBusy, setEvidenceBusy] = useState(false)
  useEffect(() => {
    try {
      window.sessionStorage.setItem(phaseSelectionStorageKey, JSON.stringify({
        activePhase,
        phaseEnvironments,
        phaseDrafts: executionMode === 'uat' ? {} : phaseDrafts,
      }))
    } catch (error) {
      console.warn('Phase selection could not be saved for this session:', error)
    }
  }, [activePhase, executionMode, phaseDrafts, phaseEnvironments, phaseSelectionStorageKey])
  const activeEnvironment = executionMode === 'uat' ? 'UAT' : phaseEnvironments[activePhase] || ''
  const activePhaseResult = executionMode === 'uat'
    ? getUatExecutionResult(testCase)
    : getPhaseResult(testCase, activePhase, activeEnvironment)
  const activeStatus = activePhaseResult?.status || 'Not Run'
  const activeRetestStatus = activePhaseResult?.retestStatus
    || (executionMode === 'phases' ? testCase.retestStatus : '')
  const isRerunPass = activeStatus === 'Pass' &&
    ['Rerun Pass', 'Retest Passed'].includes(activeRetestStatus)
  const displayedStatus = isRerunPass ? 'Rerun Pass' : activeStatus
  const retestStatusBadge = activeRetestStatus && (
    <span className="execution-retest-status">
      {activeRetestStatus === 'Retest Passed' ? 'Rerun Pass' : activeRetestStatus}
    </span>
  )
  const activePairKey = `${activePhase}\u0000${activeEnvironment}`
  const evidenceScopeLabel = `${activePhase} · ${activeEnvironment || 'Select environment'}`
  const savedEvidence = activePhaseResult?.evidenceAttachments ?? []
  const savedEvidenceElsewhereCount = executionMode === 'phases'
    ? testPhaseOptions.reduce((count, phase) => count + getPhaseResultEntries(testCase, phase)
      .filter((result) => phase !== activePhase || (result.environment || '') !== activeEnvironment)
      .reduce((phaseCount, result) => phaseCount + (
        Array.isArray(result.evidenceAttachments) ? result.evidenceAttachments.length : 0
      ), 0), 0)
    : 0
  const pendingEvidence = pendingEvidenceByPhase[activePairKey] ?? []
  const pendingEvidenceRemovalIds = pendingEvidenceRemovalIdsByPhase[activePairKey] ?? []
  const visibleSavedEvidence = savedEvidence.filter((attachment) => !pendingEvidenceRemovalIds.includes(attachment.id))
  const hasPendingEvidenceRemovals = pendingEvidenceRemovalIds.length > 0
  const hasPendingEvidenceChanges = pendingEvidence.length > 0 || hasPendingEvidenceRemovals
  const pendingEvidenceElsewhere = Object.entries(pendingEvidenceByPhase)
    .filter(([pairKey, files]) => pairKey !== activePairKey && files.length > 0)
    .map(([pairKey, files]) => {
      const [phase, environment] = pairKey.split('\u0000')
      return `${files.length} pending attachment${files.length === 1 ? '' : 's'} for ${phase}${environment ? ` · ${environment}` : ''}`
    })
  const draftStatus = phaseDrafts[activePairKey] ?? activeStatus
  const draftEnvironment = activeEnvironment
  const unrecordedNotRun = !activePhaseResult && draftStatus === 'Not Run'
  const hasFailure = draftStatus === 'Fail' || draftStatus === 'Blocked'
  const savedFailureComment = activePhaseResult && Object.prototype.hasOwnProperty.call(activePhaseResult, 'failureComment')
    ? activePhaseResult.failureComment
    : executionMode === 'uat' || !activePhaseResult ? '' : testCase.failureComment || ''
  const savedPhaseBugLink = activePhaseResult && Object.prototype.hasOwnProperty.call(activePhaseResult, 'bugIdLink')
    ? activePhaseResult.bugIdLink
    : executionMode === 'uat' || !activePhaseResult ? '' : testCase.bugIdLink || ''
  const failureDetailsScopeKey = `${executionMode}\u0000${testCase.id}\u0000${activePairKey}`
  const failureDetailsDraftStorageKey = `testtracker-failure-draft:${encodeURIComponent(draftUserKey)}:${encodeURIComponent(projectId)}:${encodeURIComponent(testCase.id)}:${encodeURIComponent(failureDetailsScopeKey)}`
  const failureDetailsScopeRef = useRef('')
  useEffect(() => {
    if (failureDetailsScopeRef.current === failureDetailsScopeKey) return
    failureDetailsScopeRef.current = failureDetailsScopeKey
    let savedDraft = null
    try {
      const serializedDraft = window.sessionStorage.getItem(failureDetailsDraftStorageKey)
      savedDraft = serializedDraft ? JSON.parse(serializedDraft) : null
    } catch (error) {
      console.warn('Unsaved execution details could not be restored:', error)
    }
    setFailureComment(typeof savedDraft?.failureComment === 'string' ? savedDraft.failureComment : savedFailureComment)
    setBugLinkValue(typeof savedDraft?.bugLinkValue === 'string' ? savedDraft.bugLinkValue : savedPhaseBugLink)
    setGitLabIssueStatus({ status: 'idle', message: '' })
    setEvidenceError('')
  }, [activePairKey, draftUserKey, executionMode, failureDetailsDraftStorageKey, failureDetailsScopeKey, savedFailureComment, savedPhaseBugLink, testCase.id])
  const saveFailureDetailsDraft = (nextFailureComment, nextBugLinkValue) => {
    try {
      window.sessionStorage.setItem(failureDetailsDraftStorageKey, JSON.stringify({
        failureComment: nextFailureComment,
        bugLinkValue: nextBugLinkValue,
      }))
    } catch (error) {
      console.warn('Unsaved execution details could not be saved for this session:', error)
    }
  }
  const failureDetailsDirty = hasFailure &&
    (failureComment.trim() !== String(savedFailureComment).trim() || bugLinkValue.trim() !== String(savedPhaseBugLink).trim())
  const phaseHasUnsavedChanges = Boolean(activeEnvironment) && !unrecordedNotRun &&
    (!activePhaseResult || draftStatus !== activeStatus || failureDetailsDirty || pendingEvidence.length > 0 || hasPendingEvidenceRemovals)
  const [unsavedPairChanges, setUnsavedPairChanges] = useState({})
  useEffect(() => {
    setUnsavedPairChanges((current) => (
      current[activePairKey] === phaseHasUnsavedChanges
        ? current
        : { ...current, [activePairKey]: phaseHasUnsavedChanges }
    ))
  }, [activePairKey, phaseHasUnsavedChanges])
  const hasUnsavedPhaseDrafts = Object.entries(phaseDrafts).some(([pairKey, status]) => {
    const [phase, environment] = pairKey.split('\u0000')
    const savedResult = executionMode === 'uat'
      ? getUatExecutionResult(testCase)
      : getPhaseResult(testCase, phase, environment)
    return status !== (savedResult?.status || 'Not Run')
  })
  const hasPendingEvidenceChangesAnywhere =
    Object.values(pendingEvidenceByPhase).some((files) => files.length > 0) ||
    Object.values(pendingEvidenceRemovalIdsByPhase).some((ids) => ids.length > 0)
  const hasUnsavedExecutionChanges = phaseHasUnsavedChanges ||
    hasUnsavedPhaseDrafts ||
    Object.values(unsavedPairChanges).some(Boolean) ||
    hasPendingEvidenceChangesAnywhere
  useEffect(() => {
    onUnsavedChangesChange?.(evidenceDraftKey, hasUnsavedExecutionChanges)
  }, [evidenceDraftKey, hasUnsavedExecutionChanges, onUnsavedChangesChange])
  const updateActiveDraft = (field, value) => {
    onResultDraftChange?.()
    setPhaseDrafts((current) => ({
      ...current,
      [activePairKey]: field === 'result' ? value : current[activePairKey],
    }))
  }
  useEffect(() => {
    if (!canManage) return undefined

    const handleResultShortcut = (event) => {
      const target = event.target
      const isInteractiveTarget = target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
      const hasOtherDialog = Array.from(document.querySelectorAll('[role="dialog"]'))
        .some((dialog) => !dialog.classList.contains('testcase-detail-panel'))
      if (isInteractiveTarget || hasOtherDialog) return

      const result = {
        1: 'Pass',
        2: 'Fail',
        3: 'Not Run',
        4: 'Blocked',
      }[event.key]
      if (!result || !executionOptions.includes(result) || !draftEnvironment) return

      event.preventDefault()
      updateActiveDraft('result', result)
    }

    window.addEventListener('keydown', handleResultShortcut)
    return () => window.removeEventListener('keydown', handleResultShortcut)
  }, [activePairKey, canManage, draftEnvironment])
  const showExecutionFeedback = (status, message) => {
    onResultSaved?.({ projectId, testCaseId: testCase.id, executionMode, status, message })
  }
  const missingFailureDetails = []
  if (hasFailure && !failureComment.trim()) missingFailureDetails.push('remarks')
  const updateEvidenceDraft = (update) => {
    if (typeof setExecutionEvidenceDrafts !== 'function') return
    setExecutionEvidenceDrafts((current) => {
      const nextDraft = update(current[evidenceDraftKey] ?? emptyExecutionEvidenceDraft)
      const hasPendingChanges = Object.values(nextDraft.pendingEvidenceByPhase).some((files) => files.length > 0)
        || Object.values(nextDraft.pendingEvidenceRemovalIdsByPhase).some((ids) => ids.length > 0)
      const next = { ...current }
      if (hasPendingChanges) next[evidenceDraftKey] = nextDraft
      else delete next[evidenceDraftKey]
      return next
    })
  }
  const queueEvidence = (file) => updateEvidenceDraft((current) => ({
    ...current,
    pendingEvidenceByPhase: {
      ...current.pendingEvidenceByPhase,
      [activePairKey]: [...(current.pendingEvidenceByPhase[activePairKey] ?? []), file],
    },
  }))
  const removeSavedEvidence = (evidenceId) => updateEvidenceDraft((current) => ({
    ...current,
    pendingEvidenceRemovalIdsByPhase: {
      ...current.pendingEvidenceRemovalIdsByPhase,
      [activePairKey]: [...new Set([...(current.pendingEvidenceRemovalIdsByPhase[activePairKey] ?? []), evidenceId])],
    },
  }))
  const undoSavedEvidenceRemoval = (evidenceId) => updateEvidenceDraft((current) => ({
    ...current,
    pendingEvidenceRemovalIdsByPhase: {
      ...current.pendingEvidenceRemovalIdsByPhase,
      [activePairKey]: (current.pendingEvidenceRemovalIdsByPhase[activePairKey] ?? []).filter((id) => id !== evidenceId),
    },
  }))
  const handleScreenshotSelection = async (event) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    setEvidenceError('')
    setEvidenceBusy(true)
    try {
      const screenshots = await Promise.all(files.map(compressScreenshot))
      screenshots.forEach(queueEvidence)
    } catch (error) {
      setEvidenceError(error instanceof Error ? error.message : 'Screenshot compression failed.')
    } finally {
      setEvidenceBusy(false)
    }
  }
  const handleVideoSelection = (event) => {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    setEvidenceError('')
    const oversized = files.find((file) => file.size > MAX_VIDEO_BYTES)
    if (oversized) {
      setEvidenceError(`${oversized.name} is ${(oversized.size / 1_000_000).toFixed(2)} MB. Videos must be no larger than 10 MB.`)
      return
    }
    const unsupported = files.find((file) => !isSupportedVideo(file))
    if (unsupported) {
      setEvidenceError(`${unsupported.name} is not a supported video. Choose MP4, WebM, or MOV.`)
      return
    }
    updateEvidenceDraft((current) => ({
      ...current,
      pendingEvidenceByPhase: {
        ...current.pendingEvidenceByPhase,
        [activePairKey]: [...(current.pendingEvidenceByPhase[activePairKey] ?? []), ...files],
      },
    }))
  }
  const removePendingEvidence = (index) => updateEvidenceDraft((current) => ({
    ...current,
    pendingEvidenceByPhase: {
      ...current.pendingEvidenceByPhase,
      [activePairKey]: (current.pendingEvidenceByPhase[activePairKey] ?? []).filter((_, itemIndex) => itemIndex !== index),
    },
  }))
  const openEvidence = async (attachment) => {
    const preview = window.open('about:blank', '_blank')
    if (!preview) {
      setEvidenceError('The evidence preview was blocked. Allow pop-ups for TestTracker and try again.')
      return
    }
    try {
      const response = await authenticatedFetch(
        `/api/projects/${encodeURIComponent(projectId)}/evidence/${encodeURIComponent(attachment.id)}`,
      )
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Evidence could not be opened.'))
      const objectUrl = URL.createObjectURL(await response.blob())
      preview.location.href = objectUrl
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
    } catch (error) {
      preview.close()
      setEvidenceError(error instanceof Error ? error.message : 'Evidence could not be opened.')
    }
  }
  const previewPendingEvidence = (file) => {
    const preview = window.open('about:blank', '_blank')
    if (!preview) {
      setEvidenceError('The evidence preview was blocked. Allow pop-ups for TestTracker and try again.')
      return
    }
    const objectUrl = URL.createObjectURL(file)
    preview.location.href = objectUrl
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
  }
  const saveFailureExecution = async (phase, environment, status, bugLink = bugLinkValue.trim()) => {
    const uploaded = []
    setEvidenceError('')
    setEvidenceBusy(true)
    try {
      for (const file of pendingEvidence) {
        uploaded.push(await uploadExecutionEvidence(projectId, file))
      }
      const evidenceAttachments = [
        ...savedEvidence.filter((attachment) => !pendingEvidenceRemovalIds.includes(attachment.id)),
        ...uploaded,
      ]
      const saved = await onUpdatePhase(phase, environment, status, saveStatus === 'error', {
        failureComment,
        bugIdLink: bugLink,
        evidenceAttachments,
      })
      if (!saved) {
        const cleanupErrors = []
        for (const attachment of uploaded) {
          try {
            await deleteExecutionEvidence(projectId, attachment.id)
          } catch (error) {
            cleanupErrors.push(error.message)
          }
        }
        if (uploaded.length) {
          setEvidenceError(cleanupErrors.length
            ? `Execution result was not saved. Evidence cleanup failed: ${cleanupErrors.join('; ')}`
            : 'Execution result was not saved. Newly uploaded evidence was removed; review the save error and try again.')
        }
        return false
      }
      try {
        window.sessionStorage.removeItem(failureDetailsDraftStorageKey)
      } catch (error) {
        console.warn('Saved execution details draft could not be cleared:', error)
      }
      updateEvidenceDraft((current) => ({
        ...current,
        pendingEvidenceByPhase: Object.fromEntries(
          Object.entries(current.pendingEvidenceByPhase).filter(([pairKey]) => pairKey !== activePairKey),
        ),
        pendingEvidenceRemovalIdsByPhase: Object.fromEntries(
          Object.entries(current.pendingEvidenceRemovalIdsByPhase).filter(([pairKey]) => pairKey !== activePairKey),
        ),
      }))
      setPhaseDrafts((current) => {
        const next = { ...current }
        delete next[activePairKey]
        return next
      })
      return true
    } catch (error) {
      const cleanupErrors = []
      for (const attachment of uploaded) {
        try {
          await deleteExecutionEvidence(projectId, attachment.id)
        } catch (cleanupError) {
          cleanupErrors.push(cleanupError.message)
        }
      }
      setEvidenceError([
        error instanceof Error ? error.message : 'Evidence upload failed.',
        ...cleanupErrors,
      ].join(' Evidence cleanup: '))
      return false
    } finally {
      setEvidenceBusy(false)
    }
  }
  const evidenceSection = (
    <div className="execution-evidence-section">
      <div className="execution-section-heading">
        <h4>Evidence</h4>
        <span>{activePhase} · {activeEnvironment || 'Select environment'} · Saved per phase/environment</span>
      </div>
      {canManage && (
        <div className="execution-evidence-actions">
          <label className="secondary-button small">
            Add screenshots
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={evidenceBusy || !draftEnvironment} onChange={handleScreenshotSelection} />
          </label>
          <label className="secondary-button small">
            Add video
            <input type="file" accept="video/mp4,video/webm,video/quicktime" disabled={evidenceBusy || !draftEnvironment} onChange={handleVideoSelection} />
          </label>
          {evidenceBusy && <span role="status">Processing or uploading evidence…</span>}
          {!draftEnvironment && <span role="status">Select an environment before adding evidence.</span>}
        </div>
      )}
      {visibleSavedEvidence.length > 0 && (
        <ul className="execution-evidence-list">
          {visibleSavedEvidence.map((attachment) => (
            <li key={attachment.id}>
              <span>{attachment.name} <small>({(attachment.size / 1_000_000).toFixed(2)} MB)</small></span>
              <div className="execution-evidence-item-actions">
                <button type="button" className="text-button" onClick={() => openEvidence(attachment)}>Open</button>
                {canManage && canDeleteEvidence && <button type="button" className="text-button danger" aria-label={`Remove ${attachment.name}`} disabled={evidenceBusy} onClick={() => removeSavedEvidence(attachment.id)}>
                  Remove
                </button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      {!visibleSavedEvidence.length && !pendingEvidence.length && !hasPendingEvidenceRemovals && (
        <p className="execution-evidence-hint" role="status">
          {!activeEnvironment
            ? 'Select an environment to view its saved evidence.'
            : savedEvidenceElsewhereCount > 0
              ? `No evidence is saved for ${evidenceScopeLabel}. ${savedEvidenceElsewhereCount} attachment${savedEvidenceElsewhereCount === 1 ? '' : 's'} remain saved under another phase/environment; switch back to view them.`
              : `No evidence is saved for ${evidenceScopeLabel}.`}
        </p>
      )}
      {hasPendingEvidenceRemovals && (
        <ul className="execution-evidence-list pending-removal" aria-label="Evidence queued for removal">
          {savedEvidence.filter((attachment) => pendingEvidenceRemovalIds.includes(attachment.id)).map((attachment) => (
            <li key={attachment.id}>
              <span>{attachment.name} <small>Will be removed from this result when you update. Execution history is retained.</small></span>
              <button type="button" className="text-button" aria-label={`Undo removal of ${attachment.name}`} disabled={evidenceBusy} onClick={() => undoSavedEvidenceRemoval(attachment.id)}>Undo</button>
            </li>
          ))}
        </ul>
      )}
      {pendingEvidence.length > 0 && (
        <ul className="execution-evidence-list pending">
          {pendingEvidence.map((file, index) => (
            <li key={`${file.name}-${index}`}>
              <span>{file.name} <small>({(file.size / 1_000_000).toFixed(2)} MB · ready to upload)</small></span>
              <div className="execution-evidence-item-actions">
                <button type="button" className="text-button" disabled={evidenceBusy} onClick={() => previewPendingEvidence(file)}>Preview</button>
                <button type="button" className="text-button" disabled={evidenceBusy} onClick={() => removePendingEvidence(index)}>Remove</button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {evidenceError && <p className="execution-evidence-error" role="alert">{evidenceError}</p>}
      {pendingEvidenceElsewhere.length > 0 && (
        <p className="execution-evidence-hint" role="status">{pendingEvidenceElsewhere.join(' · ')}. Switch to that phase/environment to review and save them.</p>
      )}
      {hasPendingEvidenceChanges && !evidenceBusy && (
        <p className="execution-evidence-hint" role="status">
          These pending changes belong to {evidenceScopeLabel}. You can switch phase/environment and return here to save or remove them.
        </p>
      )}
      <p className="execution-evidence-hint">JPG screenshots ≤ 1 MB · MP4/WebM/MOV videos ≤ 10 MB. Evidence uploads when you select Update. Screen capture asks you to choose what to share; nothing is captured without your permission.</p>
    </div>
  )
  const phaseWorkflowHint = executionMode === 'uat'
    ? 'UAT · UAT: choose a result and click Update to record this UAT run. Repeating the same result adds a history entry.'
    : draftEnvironment
    ? `${activePhase} · ${draftEnvironment}: choose a result and click Update to record this run. Repeating the same result adds a history entry.`
    : `Choose an environment for ${activePhase}, then choose a result and click Update.`
  const phaseResultSelects = (
    <label><span>{activePhase} result</span>
      <select
        className={`execution-phase-result-select status-${draftStatus.toLowerCase().replace(/\s+/g, '-')}`}
        aria-label={`${activePhase} result`}
        aria-describedby="execution-phase-workflow-hint"
        disabled={!canManage || !draftEnvironment}
        title={draftEnvironment ? undefined : 'Select an environment first'}
        value={draftStatus}
        onChange={(event) => {
          updateActiveDraft('result', event.target.value)
        }}
      >
        {executionOptions.map((option) => <option key={option}>{option}</option>)}
      </select>
    </label>
  )
  const phaseSelector = (
    executionMode === 'uat' ? null : (
      <label><span>Phase</span>
        <select
          aria-label="Test phase"
          value={activePhase}
          onChange={(event) => {
            onResultDraftChange?.()
            setActivePhase(event.target.value)
          }}
        >
          {phaseOptions.map((phase) => <option key={phase}>{phase}</option>)}
        </select>
      </label>
    )
  )
  const environmentSelect = executionMode === 'uat' ? (
    <label><span>UAT environment</span>
      <select aria-label="UAT environment" value="UAT" disabled><option>UAT</option></select>
    </label>
  ) : (
    <label><span>{activePhase} environment</span>
      <select
        aria-label={`${activePhase} environment`}
        aria-describedby="execution-phase-workflow-hint"
        disabled={!canManage}
        value={draftEnvironment}
        onChange={(event) => {
          onResultDraftChange?.()
          setPhaseEnvironments((current) => ({ ...current, [activePhase]: event.target.value }))
        }}
      >
        <option value="">Select environment</option>
        {draftEnvironment && !executionEnvironmentOptions.includes(draftEnvironment) && <option>{draftEnvironment}</option>}
        {executionEnvironmentOptions.map((environment) => <option key={environment}>{environment}</option>)}
      </select>
    </label>
  )
  const submitPhaseUpdate = async () => {
    const phase = activePhase
    const environment = draftEnvironment
    const status = draftStatus
    if (!environment || unrecordedNotRun) return
    const saved = await saveFailureExecution(phase, environment, status)
    if (saved) {
      const feedbackMessages = {
        Pass: 'Pass saved!',
        Fail: 'Fail saved — needs attention.',
        'Not Run': 'Not Run saved.',
        Blocked: 'Blocked saved — needs attention.',
      }
      showExecutionFeedback(status, feedbackMessages[status])
    }
  }
  const updateButton = (
    <button
      type="button"
      className="execution-update-button"
      disabled={!canManage || !draftEnvironment || unrecordedNotRun || !phaseHasUnsavedChanges || saveStatus === 'saving' || missingFailureDetails.length > 0 || evidenceBusy}
      onClick={submitPhaseUpdate}
    >
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <path d="m6.2 11.5-3-3-1.2 1.2 4.2 4.2 7.8-7.8-1.2-1.2-6.6 6.6Z" />
      </svg>
      <span>Update result</span>
    </button>
  )
  const saveStateLabel = saveStatus === 'saving'
    ? 'Saving…'
    : saveStatus === 'error'
      ? 'Could not save. Check the connection and try again.'
      : !draftEnvironment
        ? 'Select an environment'
        : unrecordedNotRun
          ? 'Choose a result before updating'
        : missingFailureDetails.length > 0
          ? 'Add failure remarks before updating'
        : phaseHasUnsavedChanges
          ? 'Unsaved changes'
          : savedAt ? `Saved at ${new Date(savedAt).toLocaleString()}` : 'Saved'
  const updateFooter = (
    <div className="execution-save-footer">
      <div className="execution-save-context">
        <span>Execution update</span>
        <p>{executionMode === 'uat' ? 'UAT result' : `${activePhase} · ${draftEnvironment || 'Select environment'}`}</p>
        <p className={`execution-save-state save-${saveStatus === 'saved' && phaseHasUnsavedChanges ? 'pending' : saveStatus}`} aria-live="polite">
          {saveStateLabel}
        </p>
      </div>
      {saveStatus === 'saving' && <div className="save-progress-track" role="progressbar" aria-label="Saving execution result" aria-valuetext="Saving execution result">
          <span />
      </div>}
      {updateButton}
    </div>
  )

  useEffect(() => {
    const handleResultShortcut = (event) => {
      const target = event.target
      if (!canManage || !draftEnvironment || (target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName)))) return

      const resultIndex = Number(event.key) - 1
      if (!Number.isInteger(resultIndex) || resultIndex < 0 || resultIndex >= executionOptions.length) return
      event.preventDefault()
      setPhaseDrafts((current) => ({
        ...current,
        [activePairKey]: executionOptions[resultIndex],
      }))
    }

    window.addEventListener('keydown', handleResultShortcut)
    return () => window.removeEventListener('keydown', handleResultShortcut)
  }, [activePairKey, canManage, draftEnvironment])
  const toPlainText = (value = '') => String(value).replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, '')
  const toMarkdownTableCell = (value = '') => toPlainText(value)
    .replace(/\r\n?/g, '\n')
    .replace(/\|/g, '\\|')
    .replace(/\n/g, '<br>')
    .trim() || 'Not provided'
  const functionalRequirementFields = [
    ['FR ID', requirementId || ''],
    ['FR Description', requirementDescription || ''],
  ]
  const overviewFields = [
    ['Work package', workPackage],
    ['Feature', feature],
    ['Role', role],
    ['Platform', platform],
    ['Type', testCaseType],
  ]
  const contextFields = [
    ['Scenario', scenario || ''],
    ['Precondition', preconditions || ''],
    ['Input data', toPlainText(inputData)],
    ['Test steps', toPlainText(testCase.testSteps)],
    ['Expected result', toPlainText(testCase.expectedResult)],
  ]
  const scenarioText = toPlainText(scenario || '').replace(/\s+/g, ' ').trim()
  const actualResultText = toPlainText(failureComment || '').trim()
  const createGitLabIssue = async () => {
    if (!canManage || draftStatus !== 'Fail' || !draftEnvironment || gitLabIssueStatus.status === 'opening') return
    const projectUrl = normalizeGitLabProjectUrl(gitLabProjectUrl)
    if (!projectUrl) {
      setGitLabIssueStatus({ status: 'error', message: 'Configure a valid GitLab project URL in the project settings first.' })
      return
    }
    const issueWindow = window.open('about:blank', '_blank')
    if (!issueWindow) {
      setGitLabIssueStatus({ status: 'error', message: 'The GitLab issue form was blocked. Allow pop-ups for Test Tracker and try again.' })
      return
    }
    issueWindow.opener = null
    setGitLabIssueStatus({ status: 'opening', message: 'Opening GitLab…' })
    try {
      const issueUrl = new URL(`${projectUrl}/-/issues/new`)
      const issueTitle = `[Test Failure] ${testCase.id}: ${scenarioText || 'Test case failure'}`.slice(0, 255)
      const issueDescription = [
        '| Steps to reproduce | Actual result | Expected result |',
        '| --- | --- | --- |',
        `| ${toMarkdownTableCell(testStepsText)} | ${toMarkdownTableCell(actualResultText)} | ${toMarkdownTableCell(expectedResultsText)} |`,
      ].join('\n')
      issueUrl.searchParams.set('issue[title]', issueTitle)
      issueUrl.searchParams.set('issue[description]', issueDescription)
      issueWindow.location.replace(issueUrl.toString())
      setGitLabIssueStatus({ status: 'success', message: 'GitLab issue form opened. Create it there, paste its URL below, and select Update result to save the result and link.' })
    } catch (error) {
      issueWindow.close()
      setGitLabIssueStatus({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not open the GitLab issue form.',
      })
    }
  }
  const savedBugLink = String(savedPhaseBugLink || '').trim()
  const savedGitLabIssueUrl = getBugLinkHref(savedBugLink)
  const unsavedBugLink = bugLinkValue.trim() !== savedBugLink
  const saveGitLabIssueLink = async () => {
    const issueReference = bugLinkValue.trim()
    if (!canManage || issueReference === savedBugLink || gitLabIssueStatus.status === 'saving') return

    setGitLabIssueStatus({ status: 'saving', message: 'Saving GitLab issue URL…' })
    try {
      if (issueReference) {
        const projectUrl = normalizeGitLabProjectUrl(gitLabProjectUrl)
        const issueUrl = new URL(issueReference)
        if (!projectUrl) throw new Error('Configure a valid GitLab project URL before saving an issue URL.')
        const configuredProjectUrl = new URL(projectUrl)
        const issuePrefix = `${configuredProjectUrl.pathname.replace(/\/+$/, '')}/-/issues/`
        const issuePath = issueUrl.pathname.startsWith(issuePrefix)
          ? issueUrl.pathname.slice(issuePrefix.length)
          : ''
        if (
          !['http:', 'https:'].includes(issueUrl.protocol) ||
          issueUrl.origin !== configuredProjectUrl.origin ||
          !/^\d+\/?$/.test(issuePath) ||
          issueUrl.username ||
          issueUrl.password
        ) {
          throw new Error('Enter an issue URL from this project’s configured GitLab repository.')
        }
      }
      const saved = await onChangeBugLink(issueReference, activePhase, draftEnvironment)
      if (saved === false) throw new Error('Test Tracker could not save the GitLab issue URL.')
      setBugLinkValue(issueReference)
      setGitLabIssueStatus({
        status: 'success',
        message: issueReference ? 'GitLab issue URL saved to this test case.' : 'GitLab issue URL removed.',
      })
    } catch (error) {
      setGitLabIssueStatus({
        status: 'error',
        message: error instanceof Error ? error.message : 'Could not save the GitLab issue URL.',
      })
    }
  }
  const gitLabIssueAction = draftStatus === 'Fail' && (
    <div className="execution-gitlab-issue">
      {savedGitLabIssueUrl ? (
        <div className="execution-gitlab-linked">
          <span>GitLab issue</span>
          <BugLink value={savedBugLink} />
        </div>
      ) : (
        <button
          type="button"
          className="primary-button execution-gitlab-button"
          disabled={
            !canManage ||
            !draftEnvironment ||
            missingFailureDetails.length > 0 ||
            !normalizeGitLabProjectUrl(gitLabProjectUrl) ||
            saveStatus === 'saving' ||
            gitLabIssueStatus.status === 'opening'
          }
          onClick={createGitLabIssue}
        >
          {gitLabIssueStatus.status === 'opening' ? 'Opening GitLab…' : 'Create GitLab issue'}
        </button>
      )}
      {savedBugLink && !savedGitLabIssueUrl && (
        <div className="execution-gitlab-linked">
          <span>Previous reference</span>
          <BugLink value={savedBugLink} />
        </div>
      )}
      {!savedGitLabIssueUrl && (
        <div className="execution-gitlab-help">
          <p>Open the prefilled GitLab form, create the issue there, then paste its URL below and save it.</p>
          {!normalizeGitLabProjectUrl(gitLabProjectUrl) && <p>Ask an Admin to configure this project’s GitLab URL before creating an issue.</p>}
        </div>
      )}
      {savedGitLabIssueUrl && <p className="execution-gitlab-help">To change the linked issue, edit the URL above and save it.</p>}
      {unsavedBugLink && (
        <button
          type="button"
          className="secondary-button execution-gitlab-save-button"
          disabled={!canManage || gitLabIssueStatus.status === 'saving'}
          onClick={saveGitLabIssueLink}
        >
          {gitLabIssueStatus.status === 'saving'
            ? 'Saving issue reference…'
            : bugLinkValue.trim()
              ? savedBugLink ? 'Update GitLab issue URL' : 'Save GitLab issue URL'
              : 'Remove GitLab issue URL'}
        </button>
      )}
      {gitLabIssueStatus.message && (
        <p className={`execution-gitlab-status ${gitLabIssueStatus.status}`} role="status">
          {gitLabIssueStatus.message}
        </p>
      )}
    </div>
  )
  const currentExecutionFeedback = savedExecutionFeedback?.projectId === projectId
    && savedExecutionFeedback?.testCaseId === testCase.id
    ? savedExecutionFeedback
    : null

  if (isExpanded) {
    return (
      <section className="case-cycle-panel execution-excel-detail" aria-label="Test case Excel details">
        <div className="execution-detail-scroll-region">
          <div className="case-cycle-panel-heading">
            <div>{retestStatusBadge}</div>
            <div className="execution-case-navigation">
              <span>Case {caseIndex + 1} of {caseCount}</span>
              <button type="button" disabled={caseIndex <= 0} onClick={onPrevious} aria-label="Previous test case">←</button>
              <button type="button" disabled={caseIndex < 0 || caseIndex >= caseCount - 1} onClick={onNext} aria-label="Next test case">→</button>
            </div>
          </div>
          {showRequirementContext && <div className="execution-fr-context-grid">
            {functionalRequirementFields.map(([label, value]) => (
              <div className="execution-detail-field" key={label}>
                <span>{label}</span>
                <p>{value || '—'}</p>
              </div>
            ))}
          </div>}
          <div className="execution-detail-fields">
            {overviewFields.map(([label, value]) => (
              <div className="execution-detail-field execution-detail-compact-field" key={label}>
                <span>{label}</span>
                <p>{value || '—'}</p>
              </div>
            ))}
          </div>
          <div className="execution-detail-context-grid">
            {contextFields.map(([label, value]) => (
              <div className={`execution-detail-field${['Test steps', 'Expected result'].includes(label) ? ' execution-detail-field-long' : ''}`} key={label}>
                <span>{label}</span>
                <p>{value || '—'}</p>
              </div>
            ))}
          </div>
          <div className="execution-run-controls">
            {phaseSelector}
            {environmentSelect}
            {phaseResultSelects}
          </div>
          <p className="execution-phase-workflow-hint" id="execution-phase-workflow-hint" aria-live="polite">{phaseWorkflowHint}</p>
          {hasFailure && (
            <div className="execution-failure-section">
              <div className="execution-section-heading">
                <h4>Failure details</h4>
                <span>Required for Fail and Blocked results</span>
              </div>
              {missingFailureDetails.length > 0 && (
                <p className="execution-failure-prompt" role="status">
                  Add remarks before recording this {draftStatus.toLowerCase()} result.
                </p>
              )}
              <div className="execution-failure-fields">
                <label className="execution-failure-remarks">Remarks{hasFailure && ' *'}
                  <ClearableTextarea disabled={!canManage} required={hasFailure} aria-required={hasFailure} rows="3" value={failureComment} onChange={(event) => { const value = event.target.value; setFailureComment(value); saveFailureDetailsDraft(value, bugLinkValue) }} onBlur={() => { if (!phaseHasUnsavedChanges && failureComment !== savedFailureComment) onChangeFailureComment(failureComment, activePhase, draftEnvironment) }} placeholder="Describe what happened and the impact" />
                </label>
                <label className="execution-failure-bug">GitLab issue URL
                  <ClearableInput disabled={!canManage} type="url" value={bugLinkValue} onChange={(event) => { const value = event.target.value; setBugLinkValue(value); saveFailureDetailsDraft(failureComment, value); setGitLabIssueStatus({ status: 'idle', message: '' }) }} placeholder="https://gitlab.example/group/project/-/issues/123" />
                </label>
                {gitLabIssueAction}
              </div>
            </div>
          )}
          {evidenceSection}
        </div>
        {updateFooter}
      </section>
    )
  }

  return (
    <section className="case-cycle-panel" aria-label="Test case execution">
      <div className="case-cycle-panel-heading">
        <div>
          <p className="eyebrow">SAVED RESULT</p>
          <span
            key={savedExecutionFeedback?.id}
            className={`execution-result-badge status-${activeStatus.toLowerCase().replace(/\s+/g, '-')}${currentExecutionFeedback?.status === 'Pass' ? ' pass-celebration' : ''}${currentExecutionFeedback?.status === 'Fail' ? ' fail-feedback' : ''}`}
            aria-label={currentExecutionFeedback?.status === 'Pass' ? 'Pass saved successfully' : currentExecutionFeedback?.status === 'Fail' ? 'Fail saved; needs attention' : undefined}
          >
            {displayedStatus}
            {currentExecutionFeedback?.status === 'Pass' && <span className="execution-pass-check" aria-hidden="true">✓</span>}
            {currentExecutionFeedback?.status === 'Fail' && <span className="execution-fail-mark" aria-hidden="true">!</span>}
          </span>
          {!isRerunPass && retestStatusBadge}
        </div>
        <div className="execution-case-navigation">
          <span>Case {caseIndex + 1} of {caseCount}</span>
          <button type="button" disabled={caseIndex <= 0} onClick={onPrevious} aria-label="Previous test case">←</button>
          <button type="button" disabled={caseIndex < 0 || caseIndex >= caseCount - 1} onClick={onNext} aria-label="Next test case">→</button>
        </div>
      </div>
      <div className="execution-case-summary">
      <div><span>Type</span><p>{testCaseType}</p></div>
      <div><span>Scenario</span><p>{scenario || 'No scenario provided'}</p></div>
      </div>

      <div className="execution-step-section">
        <div className="execution-case-summary execution-steps-summary">
          <div><span>Test Steps</span><p>{testStepsText || 'No test steps provided'}</p></div>
          <div><span>Expected Result</span><p>{expectedResultsText || 'No expected result provided'}</p></div>
        </div>
      </div>

      <div className="execution-run-controls">
        {phaseSelector}
        {environmentSelect}
        {phaseResultSelects}
      </div>
        <p className="execution-phase-workflow-hint" id="execution-phase-workflow-hint" aria-live="polite">{phaseWorkflowHint}</p>

      {hasFailure && (
        <div className="execution-failure-section">
          <div className="execution-section-heading"><h4>Failure details</h4></div>
          {missingFailureDetails.length > 0 && (
            <p className="execution-failure-prompt" role="status">
              Add remarks before recording this {draftStatus.toLowerCase()} result.
            </p>
          )}
          <label>Remarks{hasFailure && ' *'}
            <ClearableTextarea disabled={!canManage} required={hasFailure} aria-required={hasFailure} rows="3" value={failureComment} onChange={(event) => { const value = event.target.value; setFailureComment(value); saveFailureDetailsDraft(value, bugLinkValue) }} onBlur={() => { if (!phaseHasUnsavedChanges && failureComment !== savedFailureComment) onChangeFailureComment(failureComment, activePhase, draftEnvironment) }} placeholder="Describe what happened and the impact" />
          </label>
          <label>GitLab issue URL
            <ClearableInput disabled={!canManage} type="url" value={bugLinkValue} onChange={(event) => { const value = event.target.value; setBugLinkValue(value); saveFailureDetailsDraft(failureComment, value); setGitLabIssueStatus({ status: 'idle', message: '' }) }} placeholder="https://gitlab.example/group/project/-/issues/123" />
          </label>
          {gitLabIssueAction}
        </div>
      )}
      {evidenceSection}
      {updateFooter}

      <p className="execution-shortcut-hint">Shortcuts: ←/→ navigate cases · 1 Pass · 2 Fail · 3 Not Run · 4 Blocked · click Update to save</p>
    </section>
  )
}

  const filteredModules = useMemo(() => {
    if (!selectedProject) return []

    return selectedProject.modules.filter((module) => {
      const moduleSearchText = [
        module.name,
        ...getModuleSubModules(module).flatMap((subModule) => [
          subModule.name,
          ...(subModule.requirements ?? []).flatMap((requirement) =>
            (requirement.testCases ?? []).flatMap((testCase) => [testCase.id, testCase.testScenario]),
          ),
        ]),
      ].join(' ').toLowerCase()
      const matchesSearch = matchesSearchQuery(moduleSearchText, moduleSearch)

      const matchesFilter =
        moduleFilter === 'all' ||
        (moduleFilter === 'with-test-cases' && getModuleStats(module).totalTestCases > 0) ||
        (moduleFilter === 'without-test-cases' && getModuleStats(module).totalTestCases === 0)

      return matchesSearch && matchesFilter
    })
  }, [selectedProject, moduleFilter, moduleSearch])

  const filteredSubModules = useMemo(() => {
    return availableSubModules.filter((subModule) => {
      const matchesSearch = matchesSearchQuery(subModule.name, subModuleSearch)
      const matchesFilter = subModuleFilter === 'all'
        || (subModuleFilter === 'with-fr' && subModule.requirements.length > 0)
        || (subModuleFilter === 'without-fr' && subModule.requirements.length === 0)
      return matchesSearch && matchesFilter
    })
  }, [availableSubModules, subModuleFilter, subModuleSearch])

  const hierarchyItemsPerPage = 10
  const modulePageCount = Math.max(1, Math.ceil(filteredModules.length / hierarchyItemsPerPage))
  const subModulePageCount = Math.max(1, Math.ceil(filteredSubModules.length / hierarchyItemsPerPage))
  const visibleModules = filteredModules.slice((modulePage - 1) * hierarchyItemsPerPage, modulePage * hierarchyItemsPerPage)
  const visibleSubModules = filteredSubModules.slice((subModulePage - 1) * hierarchyItemsPerPage, subModulePage * hierarchyItemsPerPage)

  const uatCaseEntriesWithDisplayRequirements = uatCaseEntries.map((entry) => ({
    ...entry,
    uatRequirementId: entry.testCase.requirementId || entry.requirement.id,
    uatRequirementDescription: entry.testCase.requirementDescription
      ?? entry.requirement.description
      ?? entry.requirement.title
      ?? '',
  }))
  const filteredUatCaseEntries = useMemo(() => {
    return uatCaseEntriesWithDisplayRequirements.filter(({ module, subModule, requirement, testCase }) => {
      const status = getUatExecutionResult(testCase)?.status || 'Not Run'
      const matchesSearch = matchesSearchQuery([
        testCase.id,
        testCase.testScenario,
        testCase.requirementId || requirement.id,
        testCase.requirementDescription || requirement.description || requirement.title || '',
        module.name,
        subModule.name,
      ].join(' '), uatSearch)
      return matchesSearch && (uatStatusFilter === 'all' || status === uatStatusFilter)
    })
  }, [uatCaseEntriesWithDisplayRequirements, uatSearch, uatStatusFilter])

  const filteredRequirements = useMemo(() => {
    if (!selectedModule) return []

    return (selectedSubModule?.requirements ?? selectedModule?.requirements ?? []).filter((requirement) => {
      const matchesSearch = matchesSearchQuery(
        `${requirement.id} ${requirement.title || requirement.description || ''}`,
        requirementSearch,
      )

      const matchesFilter =
        requirementFilter === 'all' ||
        (requirementFilter === 'open' && (requirement.status || 'Open') === 'Open') ||
        (requirementFilter === 'in-review' && (requirement.status || 'Open') === 'In Review') ||
        (requirementFilter === 'ready' && (requirement.status || 'Open') === 'Ready for Test') ||
        (requirementFilter === 'closed' && (requirement.status || 'Open') === 'Closed')

      return matchesSearch && matchesFilter
    })
  }, [selectedModule, selectedSubModule, requirementFilter, requirementSearch])

  const matchesModuleTestCaseFilter = (testCase, applyTableFilters = true, requirement = null) => {
    if (isUatWorkspace ? !testCase.isUatTestCase : testCase.isUatOnly) return false
    const matchesSearch = matchesSearchQuery(
      `${testCase.id} ${testCase.testScenario || ''} ${testCase.testCaseType || ''} ${testCase.tags || ''} ${requirement?.id || ''}`,
      testcaseSearch,
    )
    if (!applyTableFilters) return matchesSearch
    return matchesSearch && (testcaseFilter === 'all' || testCaseHasExecutionStatus(testCase, testcaseFilter))
  }

  const requirementsPerPage = 10
  const explicitOverviewOrders = filteredRequirements
    .flatMap((requirement) => requirement.testCases ?? [])
    .map((testCase) => testCase.overviewOrder)
    .filter(Number.isFinite)
  let defaultOverviewOrder = explicitOverviewOrders.reduce((max, order) => Math.max(max, order), -1) + 1
  const moduleOverviewTestCases = filteredRequirements.flatMap((requirement) => (requirement.testCases ?? [])
    .filter((testCase) => matchesModuleTestCaseFilter(testCase, workspaceView === 'table', requirement))
    .map((testCase) => ({
      requirement,
      testCase,
      defaultOrder: Number.isFinite(testCase.overviewOrder) ? testCase.overviewOrder : defaultOverviewOrder++,
    })))
    .sort((left, right) => left.defaultOrder - right.defaultOrder)
    .map(({ requirement, testCase }) => ({ requirement, testCase }))
  const overviewTestCases = isUatWorkspace
    ? filteredUatCaseEntries.map(({ module, subModule, requirement, testCase }) => ({
      module,
      subModule,
      requirement,
      testCase,
    }))
    : moduleOverviewTestCases
  const requirementPageCount = Math.max(1, Math.ceil(overviewTestCases.length / requirementsPerPage))
  const visibleOverviewTestCases = overviewTestCases.slice(
    (requirementPage - 1) * requirementsPerPage,
    requirementPage * requirementsPerPage,
  )
  const visibleRequirements = filteredRequirements.filter((requirement) => (requirement.testCases ?? []).some((testCase) => matchesModuleTestCaseFilter(testCase, true, requirement)))
  const executionNavigationCases = overviewTestCases
  const executionCaseIndex = executionNavigationCases.findIndex(({ testCase }) => testCase.id === selectedTestCaseId)

  useEffect(() => {
    setRequirementPage(1)
  }, [selectedSubModuleId, requirementFilter, requirementSearch, testcaseFilter, testcaseSearch, uatSearch, uatStatusFilter])

  useEffect(() => {
    setModulePage(1)
  }, [moduleFilter, moduleSearch, selectedProjectId])

  useEffect(() => {
    setSubModulePage(1)
  }, [subModuleFilter, subModuleSearch, selectedModuleId])

  useEffect(() => {
    if (modulePage > modulePageCount) setModulePage(modulePageCount)
  }, [modulePage, modulePageCount])

  useEffect(() => {
    if (subModulePage > subModulePageCount) setSubModulePage(subModulePageCount)
  }, [subModulePage, subModulePageCount])

  useEffect(() => {
    if (requirementPage > requirementPageCount) {
      setRequirementPage(requirementPageCount)
    }
  }, [requirementPage, requirementPageCount])

  useEffect(() => {
    if (!isBulkEditing || bulkMode !== 'add-new') return

    document.querySelectorAll('.testcase-editor-table.add-new-grid input[data-field], .testcase-editor-table.add-new-grid textarea[data-field]')
      .forEach(resizeBulkEditorField)
  }, [bulkRows, bulkMode, isBulkEditing])

  useEffect(() => {
    if (!isBulkEditing || bulkMode !== 'edit') return

    document.querySelectorAll('.testcase-editor-table.edit-grid input[data-field], .testcase-editor-table.edit-grid textarea[data-field]')
      .forEach(resizeBulkEditorField)
  }, [bulkRows, bulkMode, isBulkEditing])

  useEffect(() => {
    if (!selectedTestCase) return undefined

    const handleExecutionShortcut = (event) => {
      const target = event.target
      const isInteractiveTarget = target instanceof HTMLElement &&
        (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(target.tagName))
      if (isInteractiveTarget) return

      if (event.key === 'ArrowLeft' && executionCaseIndex > 0) {
        event.preventDefault()
        const previousCase = executionNavigationCases[executionCaseIndex - 1]
        openExecutionViewForRequirement(previousCase.requirement.id, previousCase.testCase.id)
      } else if (event.key === 'ArrowRight' && executionCaseIndex >= 0 && executionCaseIndex < executionNavigationCases.length - 1) {
        event.preventDefault()
        const nextCase = executionNavigationCases[executionCaseIndex + 1]
        openExecutionViewForRequirement(nextCase.requirement.id, nextCase.testCase.id)
      }
    }

    window.addEventListener('keydown', handleExecutionShortcut)
    return () => window.removeEventListener('keydown', handleExecutionShortcut)
  }, [selectedTestCase, executionCaseIndex, executionNavigationCases])

  useEffect(() => {
    if (!isExecutionExpanded) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [isExecutionExpanded])

  const filteredTestCases = useMemo(() => {
    if (!selectedRequirement) return []

    return selectedRequirement.testCases.filter((testCase) => {
      if (isUatWorkspace ? !testCase.isUatTestCase : testCase.isUatOnly) return false
      const matchesSearch = matchesSearchQuery(
        `${testCase.id} ${testCase.testScenario || ''} ${testCase.testCaseType || ''}`,
        testcaseSearch,
      )

      const matchesFilter =
        testcaseFilter === 'all' ||
        testCaseHasExecutionStatus(testCase, testcaseFilter)

      return matchesSearch && matchesFilter
    })
  }, [isUatWorkspace, selectedRequirement, testcaseFilter, testcaseSearch])

  const visibleRequirementTestCases = useMemo(() => (
    (selectedRequirement?.testCases ?? []).filter((testCase) => (
      isUatWorkspace ? testCase.isUatTestCase : !testCase.isUatOnly
    ))
  ), [isUatWorkspace, selectedRequirement])
  const selectedCases = useMemo(() => {
    if (!selectedProject) return []

    return selectedProject.modules.flatMap((module) =>
      getModuleSubModules(module).flatMap((subModule) => subModule.requirements.flatMap((requirement) =>
        requirement.testCases.filter((testCase) => !testCase.isUatOnly).map((testCase) => {
          const executors = getTestCaseExecutors(testCase)
          return {
            moduleId: module.id,
            subModuleId: subModule.id,
            requirementId: getWorkflowTemplate(selectedProject) === 'structured' ? requirement.id : '',
            requirementDescription: getWorkflowTemplate(selectedProject) === 'structured' ? requirement.description : '',
            workPackage: getWorkflowTemplate(selectedProject) === 'flat'
              ? ''
              : getWorkflowTemplate(selectedProject) === 'agile'
                ? `${module.name} / ${subModule.name}`
                : module.name,
            features: testCase.features ?? '',
            roles: testCase.roles ?? '',
            testPlatform: testCase.testPlatform ?? '',
            testCaseId: testCase.id,
            testCaseType: testCase.testCaseType,
            functional1: testCase.functional1 ?? '',
            functional2: testCase.functional2 ?? '',
            functionalTest3: testCase.functionalTest3 ?? '',
            testScenario: testCase.testScenario,
            preConditions: testCase.preConditions,
            testInputData: testCase.testInputData,
            testSteps: testCase.testSteps,
            expectedResult: testCase.expectedResult,
            tester1: testCase.tester1,
            executionEnvironment: testCase.executionEnvironment ?? '',
            testPhase: testCase.testPhase ?? '',
            bugIdLink: testCase.bugIdLink ?? '',
            executedOn: testCase.executedOn ?? 'Not executed',
            executedBy: executors.join(', ') || 'Not executed',
            executors,
            boardStatus: testCase.boardStatus ?? 'backlog',
            executionHistory: testCase.executionHistory ?? [],
            phaseResults: testCase.phaseResults ?? {},
            phase1Result: getPhaseResultText(testCase, 'Phase 1'),
            phase2Result: getPhaseResultText(testCase, 'Phase 2'),
            phase3Result: getPhaseResultText(testCase, 'Phase 3'),
          }
        }),
      )),
    )
  }, [selectedProject])

  const projectCaseEntries = useMemo(
    () => getProjectTestCases(selectedProject).filter(({ testCase }) => !testCase.isUatOnly),
    [selectedProject],
  )
  const executionTrend = useMemo(
    () => getExecutionTrend(projectCaseEntries.map(({ testCase }) => testCase), trendPhaseFilter),
    [projectCaseEntries, trendPhaseFilter],
  )
  const phaseComparison = useMemo(() => testPhaseOptions.map((phase) => {
    const counts = { Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0 }
    projectCaseEntries.forEach(({ testCase }) => {
      const results = getPhaseResultEntries(testCase, phase)
      if (!results.length) {
        counts['Not Run'] += 1
        return
      }
      results.forEach((result) => {
        counts[result.status] = (counts[result.status] ?? 0) + 1
      })
    })
    return { phase, counts }
  }), [projectCaseEntries])
  const highRiskCases = useMemo(() => projectCaseEntries
    .filter(({ requirement, testCase }) => (
      String(requirement.priority ?? '').toLowerCase() === 'high'
      && getTestCaseSummaryStatus(testCase) !== 'Pass'
    ))
    .slice(0, 8), [projectCaseEntries])

  const batchMetadataOptions = useMemo(() => {
    const cases = selectedProject?.modules.flatMap((module) =>
      getModuleSubModules(module).flatMap((subModule) =>
        (subModule.requirements ?? []).flatMap((requirement) => requirement.testCases ?? []),
      ),
    ) ?? []
    const getOptions = (field) => {
      const options = [
        ...cases.flatMap((testCase) => splitMultiValue(testCase[field])),
        ...(selectedProject?.testCaseMetadataOptions?.[field] ?? []),
        'NA',
      ]
      const uniqueOptions = new Map()
      options.forEach((option) => {
        const normalized = String(option ?? '').trim()
        if (normalized && !uniqueOptions.has(normalized.toLowerCase())) {
          uniqueOptions.set(normalized.toLowerCase(), normalized)
        }
      })
      uniqueOptions.set('na', 'NA')
      return [...uniqueOptions.values()].sort((left, right) => left.localeCompare(right))
    }

    return {
      features: getOptions('features'),
      roles: getOptions('roles'),
      testPlatform: getOptions('testPlatform'),
    }
  }, [selectedProject])

  const filteredReportData = useMemo(() => {
    if (!selectedProject) return { rows: [] }

    const getContextResults = (item) => {
      const phases = reportPhaseFilter === 'all' ? testPhaseOptions : [reportPhaseFilter]
      return phases.flatMap((phase) => getPhaseResultEntries(item, phase).map((result) => ({ ...result, phase })))
        .filter((result) => reportEnvironmentFilter === 'all' || result.environment === reportEnvironmentFilter)
    }
    const reportRows = selectedCases.map((item) => {
      const contextResults = getContextResults(item)
      const failureResult = contextResults
        .filter((result) => result.status === 'Fail')
        .sort((left, right) => (
          (Date.parse(right.updatedOn || right.executedOn || '') || 0)
          - (Date.parse(left.updatedOn || left.executedOn || '') || 0)
        ))[0] ?? null
      const executors = [...new Set(contextResults
        .map((result) => String(result.executedBy ?? '').trim())
        .filter(Boolean))]
      return {
        ...item,
        executors,
        executedBy: executors.join(', ') || 'Not executed',
        hasFailureResult: Boolean(failureResult),
        failureResult,
      }
    })
    const matchesReportContext = (item) => matchesSearchQuery([
      item.requirementId,
      item.requirementDescription,
      item.workPackage,
      item.testCaseId,
      item.testScenario,
      item.executedBy,
    ].join(' '), reportSearch)

    const matchesReportStatus = (item, status) => {
      if (status === 'all') return true
      const phases = reportPhaseFilter === 'all' ? testPhaseOptions : [reportPhaseFilter]
      const results = getContextResults(item)
      if (status === 'Not Run') {
        return results.some((result) => result.status === 'Not Run') ||
          phases.some((phase) => {
            const phaseResults = getPhaseResultEntries(item, phase)
            return !phaseResults.some((result) => (
              reportEnvironmentFilter === 'all' || result.environment === reportEnvironmentFilter
            ))
          })
      }
      return results.some((result) => result.status === status)
    }

    const contextFilteredRows = reportRows.filter((item) => (
      matchesReportContext(item) &&
      (reportExecutorFilter === 'all' || item.executors.includes(reportExecutorFilter))
    ))
    return { rows: contextFilteredRows.filter((item) => matchesReportStatus(item, reportFilter)) }
  }, [selectedProject, reportFilter, reportExecutorFilter, reportPhaseFilter, reportEnvironmentFilter, reportSearch, selectedCases])
  const filteredReportCases = filteredReportData.rows
  const displayedReportCases = useMemo(() => {
    if (!reportFailuresFirst) return filteredReportCases
    return filteredReportCases
      .map((item, index) => ({ item, index }))
      .sort((left, right) => (
        Number(right.item.hasFailureResult) - Number(left.item.hasFailureResult) ||
        left.index - right.index
      ))
      .map(({ item }) => item)
  }, [filteredReportCases, reportFailuresFirst])
  const visibleReportColumns = reportColumns.filter((column) => (
    !column.phase || reportPhaseFilter === 'all' || column.phase === reportPhaseFilter
  ))

  const reportExecutorOptions = [...new Set(selectedCases.flatMap((item) => item.executors))]
    .sort((left, right) => left.localeCompare(right))
  const hasReportFilters = Boolean(
    reportSearch.trim() ||
    reportFilter !== 'all' ||
    reportExecutorFilter !== 'all' ||
    reportPhaseFilter !== 'all' ||
    reportEnvironmentFilter !== 'all'
  )
  const resetReportFilters = () => {
    setReportSearch('')
    setReportFilter('all')
    setReportExecutorFilter('all')
    setReportPhaseFilter('all')
    setReportEnvironmentFilter('all')
  }

  const boardCards = useMemo(() => {
    if (!selectedProject) return []

    return selectedProject.modules.flatMap((module) =>
      getModuleSubModules(module).flatMap((subModule) => subModule.requirements.flatMap((requirement) =>
        requirement.testCases.filter((testCase) => !testCase.isUatOnly).map((testCase) => ({
          id: testCase.id,
          key: `${module.id}-${requirement.id}-${testCase.id}`,
          title: testCase.testScenario,
          requirementId: requirement.id,
          requirementName: requirement.description,
          moduleName: module.name,
          status: testCase.boardStatus ?? 'backlog',
          tester1: testCase.tester1,
          executedOn: testCase.executedOn ?? 'Not executed',
        })),
      )),
    )
  }, [selectedProject])

  const boardModules = useMemo(() => (selectedProject?.modules ?? []).filter((module) => matchesSearchQuery(module.name, boardModuleFilter)), [selectedProject, boardModuleFilter])
  const activeBoardModule = selectedProject?.modules.find((module) => module.id === boardModuleId) ?? boardModules[0]
  const boardSubModules = useMemo(() => getModuleSubModules(activeBoardModule).filter((subModule) => !subModule.legacy && matchesSearchQuery(subModule.name, boardSubModuleFilter)), [activeBoardModule, boardSubModuleFilter])
  const activeBoardSubModule = boardSubModules.find((subModule) => subModule.id === boardSubModuleId) ?? boardSubModules[0]
  const boardRequirements = useMemo(() => (activeBoardSubModule?.requirements ?? []).filter((requirement) => matchesSearchQuery(`${requirement.id} ${requirement.title || requirement.description || ''}`, boardRequirementFilter)), [activeBoardSubModule, boardRequirementFilter])
  const activeBoardRequirement = boardRequirements.find((requirement) => requirement.id === boardRequirementId) ?? boardRequirements[0]
  const boardTestCases = useMemo(() => (activeBoardRequirement?.testCases ?? []).filter((testCase) => matchesSearchQuery(`${testCase.id} ${testCase.testScenario || ''}`, boardTestCaseFilter)), [activeBoardRequirement, boardTestCaseFilter])

  useEffect(() => {
    setBoardModuleId(boardModules[0]?.id ?? '')
  }, [selectedProjectId, boardModuleFilter])

  useEffect(() => {
    setBoardSubModuleId(boardSubModules[0]?.id ?? '')
  }, [boardModuleId, boardSubModuleFilter])

  useEffect(() => {
    setBoardRequirementId(boardRequirements[0]?.id ?? '')
  }, [boardSubModuleId, boardRequirementFilter])

  const summary = useMemo(() => {
    const total = selectedCases.length
    const pass = selectedCases.filter((item) => item.tester1 === 'Pass').length
    const fail = selectedCases.filter((item) => item.tester1 === 'Fail').length
    const blocked = selectedCases.filter((item) => item.tester1 === 'Blocked').length
    const pending = total - pass - fail - blocked

    return { total, pass, fail, blocked, pending }
  }, [selectedCases])

  const breadcrumbItems = useMemo(() => {
    const items = [{ label: selectedProject?.name ?? 'Project', value: 'project' }]

    if (selectedModule) {
      items.push({ label: selectedModule.name, value: 'project-frs' })
    }

    if (selectedSubModule) {
      items.push({ label: selectedSubModule.name, value: 'project-submodule' })
    }

    if (selectedRequirement) {
      items.push({ label: selectedRequirement.id, value: 'project-testcases' })
    }

    return items
  }, [selectedProject, selectedModule, selectedSubModule, selectedRequirement])

  const executionTimeline = useMemo(() => {
    return projects
      .flatMap((project) =>
        project.modules.flatMap((module) =>
          getModuleSubModules(module).flatMap((subModule) => subModule.requirements.flatMap((requirement) =>
            requirement.testCases
              .filter((testCase) => testCase.executedOn)
              .map((testCase) => ({
                id: `${project.id}-${module.id}-${testCase.id}`,
                projectName: project.name,
                moduleName: module.name,
                testCaseId: testCase.id,
                status: testCase.tester1,
                executedOn: testCase.executedOn,
              })),
          )),
        ),
      )
      .sort((a, b) => new Date(b.executedOn) - new Date(a.executedOn))
      .slice(0, 8)
  }, [projects])

  const projectTimeline = useMemo(
    () =>
      projects.map((project) => ({
        projectId: project.id,
        projectName: project.name,
        scheduleStatus: project.archived ? 'Archived' : getProjectScheduleStatus(project),
        archived: Boolean(project.archived),
        startDate: project.startDate,
        endDate: project.endDate,
        duration: project.startDate && project.endDate
          ? Math.max(
              1,
              Math.ceil(
                (new Date(project.endDate) - new Date(project.startDate)) / (1000 * 60 * 60 * 24) + 1,
              ),
            )
          : 0,
      })),
    [projects],
  )

  const projectStatusGroups = useMemo(
    () => [
      { key: 'WIP', label: 'WIP', colorClass: 'wip' },
      { key: 'Yet to Start', label: 'Yet to Start', colorClass: 'yet-to-start' },
      { key: 'Delayed', label: 'Delayed', colorClass: 'delayed' },
    ].map((group) => ({
      ...group,
      projects: projectTimeline.filter((project) => project.scheduleStatus === group.key),
    })),
    [projectTimeline],
  )

  const perProjectTimeline = useMemo(() => projectTimeline, [projectTimeline])
  const filteredAdminProjects = useMemo(() => {
    return perProjectTimeline
      .filter((entry) => matchesSearchQuery(`${entry.projectName} ${entry.scheduleStatus}`, adminProjectSearch))
      .sort((left, right) => {
        const nameOrder = left.projectName.localeCompare(right.projectName, undefined, { sensitivity: 'base', numeric: true })
        if (adminProjectSort === 'name-desc') return -nameOrder
        if (adminProjectSort === 'status-asc') return left.scheduleStatus.localeCompare(right.scheduleStatus) || nameOrder
        if (adminProjectSort === 'status-desc') return right.scheduleStatus.localeCompare(left.scheduleStatus) || nameOrder
        if (adminProjectSort === 'endDate-asc') return String(left.endDate || '').localeCompare(String(right.endDate || '')) || nameOrder
        if (adminProjectSort === 'endDate-desc') return String(right.endDate || '').localeCompare(String(left.endDate || '')) || nameOrder
        if (adminProjectSort === 'name-asc') return nameOrder
        if (adminProjectSort === 'none') return 0
        return 0
      })
  }, [perProjectTimeline, adminProjectSearch, adminProjectSort])

  const dashboardCalendar = useMemo(() => {
    const today = new Date()
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1)
    const monthEnd = new Date(today.getFullYear(), today.getMonth() + 1, 0)
    const startCalendarDay = new Date(monthStart)
    startCalendarDay.setDate(startCalendarDay.getDate() - monthStart.getDay())

    const days = []
    const dayMap = new Map()

    for (let i = 0; i < 42; i += 1) {
      const date = new Date(startCalendarDay)
      date.setDate(startCalendarDay.getDate() + i)
      days.push(date)
      dayMap.set(date.toDateString(), [])
    }

    projects.forEach((project) => {
      if (!project.startDate || !project.endDate) return

      const start = new Date(project.startDate)
      const end = new Date(project.endDate)
      const status = getProjectScheduleStatus(project)

      for (let current = new Date(start); current <= end; current.setDate(current.getDate() + 1)) {
        const key = new Date(current).toDateString()
        if (dayMap.has(key)) {
          dayMap.get(key).push({ projectName: project.name, status, colorClass: status.toLowerCase().replace(/\s+/g, '-') })
        }
      }
    })

    return { days, dayMap }
  }, [projects])

  const handleOpenProject = (projectId) => {
    const project = projects.find((item) => item.id === projectId)
    if (!project) return

    setIsProjectWorkspaceOpen(true)
    setSelectedProjectId(projectId)
    setSelectedBoardId('')
    setSelectedModuleId(project.modules[0]?.id ?? '')
    const firstSubModule = getModuleSubModules(project.modules[0])[0]
    setSelectedSubModuleId(firstSubModule?.id ?? '')
    setSelectedRequirementId(firstSubModule?.requirements[0]?.id ?? '')
    setProjectSection('overview')
    setActiveView(user.role === 'viewer' ? 'board' : 'project')
  }

  const openUatWorkspace = () => {
    const firstUatEntry = activeView === 'uat' ? null : uatCaseEntries[0]
    if (firstUatEntry) {
      setSelectedModuleId(firstUatEntry.module.id)
      setSelectedSubModuleId(firstUatEntry.subModule.id)
      setSelectedRequirementId(firstUatEntry.requirement.id)
    }
    setActiveView('uat')
  }

  const selectProject = (projectId, destinationView) => {
    const project = projects.find((item) => item.id === projectId)
    if (!project) return

    setSelectedProjectId(projectId)
    const board = destinationView === 'board' ? getProjectBoards(project)[0] : null
    const workspaceProject = board ? getProjectForBoard(project, board.id) : project
    setSelectedBoardId(board?.id ?? '')
    setSelectedModuleId(workspaceProject.modules[0]?.id ?? '')
    const firstSubModule = getModuleSubModules(workspaceProject.modules[0])[0]
    setSelectedSubModuleId(firstSubModule?.id ?? '')
    setSelectedRequirementId(firstSubModule?.requirements[0]?.id ?? '')
    setProjectSection('overview')
    setActiveView(destinationView)
  }

  const chooseProject = (projectId) => {
    setIsProjectWorkspaceOpen(true)
    selectProject(projectId, 'project')
  }
  const chooseBoardProject = (projectId) => {
    setIsProjectWorkspaceOpen(false)
    selectProject(projectId, 'board')
  }
  const openProjectBoard = (projectId, boardId, destinationView = 'module') => {
    const project = projects.find((item) => item.id === projectId)
    if (!project) return
    const boardProject = getProjectForBoard(project, boardId)
    if (!boardProject) return

    setSelectedProjectId(project.id)
    setSelectedBoardId(boardId)
    setIsProjectWorkspaceOpen(true)
    setSelectedModuleId(boardProject.modules[0]?.id ?? '')
    const firstSubModule = getModuleSubModules(boardProject.modules[0])[0]
    setSelectedSubModuleId(firstSubModule?.id ?? '')
    setSelectedRequirementId(firstSubModule?.requirements?.[0]?.id ?? '')
    setProjectSection('overview')
    setActiveView(destinationView)
  }
  const navigateToTestBoardHome = () => {
    if (isSingleAssignedBoard) {
      openProjectBoard(singleAccessibleProjectBoard.projectId, singleAccessibleProjectBoard.boardId)
      return
    }
    if (user.role !== 'admin') {
      setSelectedBoardId('')
      setIsProjectWorkspaceOpen(false)
      setActiveView('project')
      return
    }
    setIsProjectWorkspaceOpen(false)
    setActiveView('board')
  }

  const handleProjectArchive = async (projectId, archived) => {
    const project = projects.find((item) => item.id === projectId)
    if (!project || !Number.isInteger(project._revision)) return
    if (archived && !(await confirmAppDialog(`Archive "${project.name}"? It will be read-only until restored.`))) return

    try {
      const response = await authenticatedFetch(`/api/projects/${encodeURIComponent(projectId)}/archive`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ archived, expectedRevision: project._revision }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.message || 'Project archive status could not be changed.')

      setProjects((current) => current.map((item) => (
        item.id === projectId ? payload.project : item
      )))
      if (archived && selectedProjectId === projectId) {
        const nextProject = activeProjects.find((item) => item.id !== projectId)
        setSelectedProjectId(nextProject?.id ?? '')
        setSelectedModuleId(nextProject?.modules[0]?.id ?? '')
        const nextSubModule = getModuleSubModules(nextProject?.modules[0])[0]
        setSelectedSubModuleId(nextSubModule?.id ?? '')
        setSelectedRequirementId(nextSubModule?.requirements?.[0]?.id ?? '')
      }

      const activityResponse = await authenticatedFetch('/api/activity', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actor: { name: user.name, role: user.role },
          action: archived ? 'archive' : 'restore',
          entity: 'project',
          entityId: projectId,
          projectId,
          details: `${archived ? 'Archived' : 'Restored'} project: ${project.name}`,
        }),
      })
      if (!activityResponse.ok) {
        throw new Error(`Project ${archived ? 'archived' : 'restored'}, but activity history could not be updated.`)
      }
      await refreshActivityLogs()
    } catch (error) {
      console.error('Project archive action failed:', error)
      alert(error.message || 'Project archive status could not be changed.')
    }
  }

  const requestPermanentProjectDelete = (project) => {
    if (!project) return
    setProjectDeleteConfirmationText('')
    setDeleteConfirmation({
      type: 'project-permanent',
      id: project.id,
      projectName: project.name,
      title: 'Permanently delete project?',
      message: `This permanently deletes ${project.name}, all test cases, execution history, and reports. This cannot be undone. Enter the project name to confirm.`,
    })
  }

  const renderSidebarProject = (project) => {
    const projectNameWords = project.name.trim().split(/\s+/).filter(Boolean)
    const projectShortName = projectNameWords.length > 1
      ? projectNameWords.slice(0, 2).map((word) => word[0]).join('').toUpperCase()
      : (projectNameWords[0] || '').slice(0, 2).toUpperCase()

    return (
      <div className="sidebar-project-row" key={project.id}>
        <button
          type="button"
          className={project.id === selectedProject?.id ? 'project-pill active' : 'project-pill'}
          aria-label={project.name}
          title={project.name}
          onClick={() => chooseProject(project.id)}
        >
          <span className="sidebar-project-name">{project.name}</span>
          <span className="sidebar-project-initials" aria-hidden="true">{projectShortName}</span>
          <span
            className={`sidebar-project-status status-${getProjectScheduleStatus(project).toLowerCase().replace(/\s+/g, '-')}`}
            title={getProjectScheduleStatus(project)}
            aria-label={`Project status: ${getProjectScheduleStatus(project)}`}
          />
        </button>
      </div>
    )
  }

  const handleProjectEdit = (projectId) => {
    if (!canManageProjects) return
    const project = projects.find((item) => item.id === projectId)
    if (!project) return

    setProjectFormSaveStatus('idle')
    setEditProjectForm({
      id: project.id,
      name: project.name || '',
      projectType: project.projectType || 'standard',
      startDate: project.startDate || '',
      endDate: project.endDate || '',
      gitLabProjectUrl: project.gitLabProjectUrl || '',
      boardCount: projectBoardAssignments(project).length,
      boardAccessConfigured: true,
      viewerAccessConfigured: true,
      accessAssignmentsChanged: false,
      boards: projectBoardAssignments(project),
    })
  }

  const saveProjectEdit = async (event) => {
    event.preventDefault()
    if (!canManageProjects || projectFormSaveStatus === 'saving') return
    if (!editProjectForm?.name.trim() || !editProjectForm.startDate || !editProjectForm.endDate) {
      alert('Please provide a project name and both project dates.')
      return
    }

    if (editProjectForm.endDate < editProjectForm.startDate) {
      alert('Project end date must be on or after the start date.')
      return
    }

    if (!Number.isInteger(editProjectForm.boardCount) || editProjectForm.boardCount < 1 || editProjectForm.boardCount > 50) {
      alert('Choose between 1 and 50 team boards.')
      return
    }

    const gitLabProjectUrl = normalizeGitLabProjectUrl(editProjectForm.gitLabProjectUrl)
    if (gitLabProjectUrl === null) {
      alert('Enter an HTTP(S) GitLab project home URL without credentials, a query string, or an issue route.')
      return
    }

    const currentProject = projects.find((project) => project.id === editProjectForm.id)
    if (!currentProject) return

    const removedBoards = editProjectForm.boards.slice(editProjectForm.boardCount)
    const populatedBoards = removedBoards.filter((board) => projectBoardHasData(currentProject, board))
    if (populatedBoards.length > 0) {
      const boardNames = populatedBoards.map((board) => board.name).join(', ')
      const boardDescription = populatedBoards.length === 1
        ? `${boardNames} contains data`
        : `${boardNames} contain data`
      alert(`Cannot reduce the board count because ${boardDescription}. Remove their test structure, test cases, UAT cases, regression runs, or test cycles first.`)
      return
    }

    const boards = addProjectBoardsUntilCount(
      currentProject,
      editProjectForm.boards,
      editProjectForm.boardCount,
    ).slice(0, editProjectForm.boardCount)
    const nextProject = {
      ...currentProject,
      ...editProjectForm,
      name: editProjectForm.name.trim(),
      gitLabProjectUrl,
      boardAccessConfigured: true,
      viewerAccessConfigured: true,
      boards: boards.map((board) => ({
        ...board,
        memberUserIds: Array.isArray(board.memberUserIds) ? board.memberUserIds : [],
        viewerUserIds: Array.isArray(board.viewerUserIds) ? board.viewerUserIds : [],
      })),
    }
    delete nextProject.accessAssignmentsChanged
    delete nextProject.boardCount
    delete nextProject.qaMember
    setProjectFormSaveStatus('saving')
    const saved = await persistProject(nextProject, 'update', `Project updated: ${nextProject.name}`)
    if (!saved) {
      setProjectFormSaveStatus('error')
      return
    }
    setProjects((current) => current.map((project) => {
      if (project.id !== nextProject.id) return project
      const currentBoardRevisions = new Map((project.boards ?? []).map((board) => [board.id, board.revision]))
      return {
        ...nextProject,
        _revision: project._revision,
        boards: nextProject.boards.map((board) => ({
          ...board,
          revision: currentBoardRevisions.get(board.id) ?? board.revision,
        })),
      }
    }))
    setProjectFormSaveStatus('saved')
    setAdminStatus(`Project updated successfully: ${nextProject.name}`)
    setEditProjectForm(null)
  }

  const establishAuthenticatedSession = ({ token, user: authenticatedUser, featurePermissions: currentFeaturePermissions }) => {
    window.sessionStorage.setItem(authTokenStorageKey, JSON.stringify(token))
    window.sessionStorage.removeItem('testtracker-authenticated')
    window.sessionStorage.removeItem('testtracker-user')
    setUser(authenticatedUser)
    if (currentFeaturePermissions) {
      setFeaturePermissions((current) => ({ ...current, [authenticatedUser.role]: currentFeaturePermissions }))
    } else {
      setFeaturePermissions(defaultFeaturePermissionMatrix)
    }
    setIsAuthenticated(true)
    setAuthReady(true)
    setAuthError('')
  }

  const handleLogin = async (event) => {
    event.preventDefault()
    if (authRequestInFlightRef.current) return

    authRequestInFlightRef.current = true
    setAuthBusy(true)
    setAuthError('')
    try {
      const response = await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: authForm.username.trim(),
          password: authForm.password,
        }),
      })

      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.message || 'Invalid username or password.')

      establishAuthenticatedSession(payload)
      setAuthForm({ username: '', password: '' })
      setActiveViewState(payload.user.role === 'admin' || payload.user.role === 'viewer' ? 'board' : 'module')
    } catch (error) {
      console.error('Login failed:', error)
      setAuthError(error.message || 'Invalid username or password.')
    } finally {
      authRequestInFlightRef.current = false
      setAuthBusy(false)
    }
  }

  const updateLoginCapsLock = (event) => {
    setLoginCapsLock(event.getModifierState('CapsLock'))
  }

  const handleSignOut = async () => {
    try {
      if (getSessionValue(authTokenStorageKey, '')) {
        await authenticatedFetch('/api/auth/session', { method: 'DELETE' })
      }
    } catch (error) {
      console.error('Failed to revoke sign-in session:', error)
    }
    ;[
      authTokenStorageKey,
      'testtracker-authenticated',
      'testtracker-user',
      'testtracker-project',
      'testtracker-board',
      'testtracker-module',
      'testtracker-submodule',
      'testtracker-requirement',
      'testtracker-view',
      'testtracker-project-workspace-open',
    ].forEach((key) => window.sessionStorage.removeItem(key))
    setIsAuthenticated(false)
    setUser({ name: '', role: '', username: '' })
    setProjects([])
    setSelectedProjectId('')
    setSelectedBoardId('')
    setSelectedModuleId('')
    setSelectedSubModuleId('')
    setSelectedRequirementId('')
    setFeaturePermissions(defaultFeaturePermissionMatrix)
    setIsProjectWorkspaceOpen(false)
    setExecutionEvidenceDrafts({})
    setAuthError('')
    setActiveView('dashboard')
    setSelectedTestCaseId('')
    setIsBulkEditing(false)
    setSelectedBulkRows([])
    setPasswordForm(null)
  }

  const changeOwnPassword = async (event) => {
    event.preventDefault()
    if (Array.from(passwordForm.newPassword).length < minimumPasswordLength) {
      setPasswordError(`New passwords must be at least ${minimumPasswordLength} characters.`)
      return
    }
    if (passwordForm.newPassword !== passwordForm.confirmPassword) {
      setPasswordError('New passwords do not match.')
      return
    }
    try {
      const response = await authenticatedFetch('/api/auth/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: passwordForm.currentPassword,
          newPassword: passwordForm.newPassword,
        }),
      })
      const payload = await response.json()
      if (!response.ok) throw new Error(payload.message || 'Password could not be changed.')
      setPasswordForm(null)
      setPasswordError('')
      alert('Password changed successfully.')
    } catch (error) {
      console.error('Failed to change password:', error)
      setPasswordError(error.message || 'Unable to change password.')
    }
  }

  const handleCreateUser = (event) => {
    event.preventDefault()
    setAdminStatus('')

    if (!newUser.name.trim() || !newUser.username.trim() || !newUser.password.trim()) {
      alert('Please fill in name, username, and password.')
      return
    }
    if (Array.from(newUser.password).length < minimumPasswordLength) {
      alert(`Passwords must be at least ${minimumPasswordLength} characters.`)
      return
    }
    if (newUser.password.length > 128) {
      alert('Passwords must be 128 characters or fewer.')
      return
    }

    const usernameExists = users.some(
      (entry) => entry.username.toLowerCase() === newUser.username.trim().toLowerCase(),
    )

    if (usernameExists) {
      alert('This username already exists. Please choose another one.')
      return
    }

    const nextUser = {
      id: createId('user'),
      name: newUser.name.trim(),
      username: newUser.username.trim(),
      password: newUser.password,
      role: newUser.role,
    }

    authenticatedFetch('/api/users', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(nextUser),
    })
      .then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}))
          throw new Error(payload.message || 'User could not be created.')
        }

        return response.json()
      })
      .then((savedUser) => {
        setUsers((current) => [savedUser, ...current])
        setNewUser({ name: '', username: '', password: '', role: 'viewer' })
        setShowAddUserForm(false)
        setAdminStatus(`User created successfully: ${savedUser.username}`)
      })
      .catch((error) => {
        console.error('Failed to create user:', error)
        alert(error.message || 'Unable to create user.')
      })
  }

  const handleEditUser = (entry) => {
    setEditUserForm({ ...entry, password: '' })
  }

  const saveUserEdit = async (event) => {
    event.preventDefault()
    if (!editUserForm) return

    try {
      const response = await authenticatedFetch(`/api/users/${editUserForm.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: editUserForm.name,
          username: editUserForm.username,
          role: editUserForm.role,
          password: editUserForm.password || undefined,
        }),
      })
      const payload = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(payload.message || 'User could not be updated.')

      setUsers((current) => current.map((entry) => entry.id === payload.id ? payload : entry))
      if (payload.id === user.id) setUser(payload)
      setEditUserForm(null)
      alert(`User updated successfully: ${payload.username}`)
    } catch (error) {
      console.error('Failed to update user:', error)
      alert(error.message || 'Unable to update user.')
    }
  }

  const handleDeleteUser = (userId) => {
    const targetUser = users.find((entry) => entry.id === userId)
    setDeleteConfirmation({
      type: 'admin-user',
      id: userId,
      title: 'Delete user?',
      message: `This will permanently delete ${targetUser?.name || 'this user'} and their account.`,
    })
  }

  const deleteUser = (userId) => {
    const currentUser = users.find((entry) => entry.id === userId)
    setAdminStatus('')

    authenticatedFetch(`/api/users/${userId}`, { method: 'DELETE' })
      .then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}))
          throw new Error(payload.message || 'User could not be deleted.')
        }

        setUsers((current) => current.filter((entry) => entry.id !== userId))

        if (currentUser && currentUser.username === user.username) {
          setIsAuthenticated(false)
          setUser({ name: '', role: '', username: '' })
          setExecutionEvidenceDrafts({})
        }
        setAdminStatus(`User deleted successfully: ${currentUser?.username || 'user'}`)
      })
      .catch((error) => {
        console.error('Failed to delete user:', error)
        alert(error.message || 'Unable to delete user.')
      })
  }

  const resetNewProjectForm = () => {
    setProjectFormSaveStatus('idle')
    setNewProjectName('')
    setNewProjectGitLabUrl('')
    setNewProjectType('standard')
    setNewProjectWorkflowTemplate('structured')
    setNewProjectBoardCount(1)
    setNewProjectBoardAssignments({})
    setNewProjectStartDate('')
    setNewProjectEndDate('')
  }

  const handleAddProject = (event) => {
    event.preventDefault()
    setAdminStatus('')

    if (!canManageProjects) {
      alert('Only admin users can add projects.')
      return
    }
    if (projectFormSaveStatus === 'saving') return

    if (!newProjectName.trim()) {
      alert('Please enter a project name.')
      return
    }

    if (!newProjectStartDate || !newProjectEndDate) {
      alert('Please select both project start and end dates.')
      return
    }

    if (newProjectEndDate < newProjectStartDate) {
      alert('Project end date must be on or after the start date.')
      return
    }

    if (!Number.isInteger(newProjectBoardCount) || newProjectBoardCount < 1 || newProjectBoardCount > 50) {
      alert('Choose between 1 and 50 team boards.')
      return
    }

    const projectNameKey = newProjectName.trim().toLocaleLowerCase()
    const duplicateProject = projects.find((project) => (
      project.name.trim().toLocaleLowerCase() === projectNameKey
    ))
    if (duplicateProject) {
      alert('A project with this name already exists.')
      return
    }

    const gitLabProjectUrl = normalizeGitLabProjectUrl(newProjectGitLabUrl)
    if (gitLabProjectUrl === null) {
      alert('Enter an HTTP(S) GitLab project home URL without credentials, a query string, or an issue route.')
      return
    }

    const workflowTemplate = newProjectWorkflowTemplate
    const flatModuleId = createId('flat-container')
    const flatSubModuleId = createId('flat-collection')
    const flatRequirementId = 'FR-FLAT-01'
    const initialModules = workflowTemplate === 'flat' ? [{
          id: flatModuleId,
          name: 'All Test Cases',
          availableToTest: true,
          flatContainer: true,
          subModules: [{
            id: flatSubModuleId,
            name: 'All Test Cases',
            availableToTest: true,
            requirements: [{
              id: flatRequirementId,
              title: 'Flat test case collection',
              description: 'Test cases in this project',
              testCases: [],
            }],
          }],
        }] : []
    const boards = Array.from({ length: newProjectBoardCount }, (_, index) => {
      const baseBoard = createProjectBoard(
        { workflowTemplate },
        createId('board'),
        getTeamBoardName(index),
      )
      const assignedIds = new Set(newProjectBoardAssignments[index] ?? [])
      const board = {
        ...baseBoard,
        memberUserIds: users
          .filter((entry) => entry.role === 'qa_engineer' && assignedIds.has(entry.id))
          .map((entry) => entry.id),
        viewerUserIds: users
          .filter((entry) => entry.role === 'viewer' && assignedIds.has(entry.id))
          .map((entry) => entry.id),
      }
      return index === 0 ? { ...board, modules: initialModules } : board
    })
    const projectPayload = {
      id: createId('project'),
      name: newProjectName.trim(),
      projectType: newProjectType,
      workflowTemplate,
      startDate: newProjectStartDate,
      endDate: newProjectEndDate,
      gitLabProjectUrl,
      modules: boards[0].modules,
      boardAccessConfigured: true,
      viewerAccessConfigured: true,
      boards,
    }

    setProjectFormSaveStatus('saving')
    authenticatedFetch('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(projectPayload),
    })
      .then(async (response) => {
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}))
          throw new Error(payload.message || 'Project could not be saved.')
        }

        return response.json()
      })
      .then((projectForState) => {
        setProjects((current) => [projectForState, ...current])
        setSelectedProjectId(projectForState.id)
        setSelectedBoardId('')
        const firstModule = projectForState.modules?.[0]
        const firstSubModule = firstModule ? getModuleSubModules(firstModule)[0] : null
        setSelectedModuleId(firstModule?.id ?? '')
        setSelectedSubModuleId(firstSubModule?.id ?? '')
        setSelectedRequirementId(firstSubModule?.requirements?.[0]?.id ?? '')
        setProjectSection('overview')
        setActiveView('project')
        resetNewProjectForm()
        setShowAddProjectForm(false)
        setAdminStatus(`Project created successfully: ${projectForState.name}`)
        return authenticatedFetch('/api/activity', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            actor: { name: user.name, role: user.role },
            action: 'create',
            entity: 'project',
            entityId: projectForState.id,
            details: `Project created: ${projectForState.name}`,
          }),
        })
      })
      .catch((error) => {
        console.error('Failed to create project:', error)
        setProjectFormSaveStatus('error')
        alert(error.message || 'Unable to save the project.')
      })
  }

  const handleAddModule = (event) => {
    event.preventDefault()
    if (!canManageTestwork) return

    if (!selectedProject || !newModuleName.trim()) {
      alert('Please provide a module name.')
      return
    }

    const module = {
      id: createId('module'),
      name: newModuleName.trim(),
      image: getImageForName(newModuleName.trim()),
      availableToTest: true,
      subModules: isCustomProject(selectedProject)
        ? [{
            id: createId('custom-tests'),
            name: 'Custom Test Cases',
            requirements: [{
              id: `CT-${Date.now()}`,
              title: 'Custom Test Cases',
              description: 'Direct test cases for this custom project module.',
              owner: user.name || 'QA Lead',
              priority: 'Medium',
              status: 'Ready for Test',
              testCases: [],
            }],
          }]
        : [],
    }

    const nextProject = {
      ...selectedProject,
      modules: [...selectedProject.modules, module],
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'create', `Module created: ${module.name}`)

    setSelectedModuleId(module.id)
    setSelectedSubModuleId('')
    setSelectedRequirementId('')
    setProjectSection('frs')
    setNewModuleName('')
    setShowAddModuleForm(false)
  }

  const openAddModuleForm = () => {
    if (!canManageTestwork) return
    setNewModuleName('')
    setShowAddModuleForm(true)
  }

  const closeAddModuleForm = () => {
    setNewModuleName('')
    setShowAddModuleForm(false)
  }

  const handleAddSubModule = (event) => {
    event.preventDefault()
    if (!canManageTestwork) return

    if (!selectedProject || !selectedModule || !newSubModuleName.trim()) {
      alert('Please provide a submodule name.')
      return
    }

    const subModule = {
      id: createId('submodule'),
      name: newSubModuleName.trim(),
      image: getImageForName(newSubModuleName.trim()),
      availableToTest: true,
      requirements: isAgileWorkflow ? [{
        id: generateNextRequirementId(
          selectedModule,
          { name: newSubModuleName.trim() },
          getModuleSubModules(selectedModule).flatMap((item) => item.requirements ?? []),
        ),
        title: newSubModuleName.trim(),
        description: `Test cases for story: ${newSubModuleName.trim()}`,
        owner: user.name || 'QA Lead',
        priority: 'Medium',
        status: 'Ready for Test',
        testCases: [],
      }] : [],
    }
    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) =>
        moduleItem.id === selectedModule.id
          ? {
              ...moduleItem,
              subModules: [
                ...getModuleSubModules(moduleItem).filter((item) => !item.legacy),
                {
                  ...subModule,
                  requirements: [
                    ...getModuleSubModules(moduleItem).filter((item) => item.legacy).flatMap((item) => item.requirements),
                    ...subModule.requirements,
                  ],
                },
              ],
            }
          : moduleItem,
      ),
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'create', `Submodule created: ${subModule.name}`, 'submodule')
    setSelectedSubModuleId(subModule.id)
    setSelectedRequirementId('')
    setNewSubModuleName('')
    setShowAddSubModuleForm(false)
    setActiveView('module')
  }

  const openAddSubModuleForm = () => {
    if (!canManageTestwork) return
    setNewSubModuleName('')
    setShowAddSubModuleForm(true)
  }

  const closeAddSubModuleForm = () => {
    setNewSubModuleName('')
    setShowAddSubModuleForm(false)
  }

  const handleModuleEdit = (moduleId) => {
    if (!canEditProjectData) {
      alert('Only Admin and QA Engineer users can edit modules.')
      return
    }

    const module = selectedProject?.modules.find((item) => item.id === moduleId)
    if (!module) return

    setEditModal({ type: 'module', id: moduleId, name: module.name })
  }

  const handleSubModuleEdit = (subModuleId) => {
    if (!canEditProjectData) {
      alert('Only Admin and QA Engineer users can edit submodules.')
      return
    }

    const subModule = getModuleSubModules(selectedModule).find((item) => item.id === subModuleId)
    if (!subModule || subModule.legacy) return

    setEditModal({ type: 'submodule', id: subModuleId, name: subModule.name })
  }

  const handleModuleOpen = (module) => {
    if (module.availableToTest === false && !canManageProjects) {
      alert('This module is not available for testing yet.')
      return
    }

    setSelectedModuleId(module.id)
    const firstSubModule = getModuleSubModules(module)[0]
    setSelectedSubModuleId(firstSubModule?.id ?? '')
    setSelectedRequirementId(firstSubModule?.requirements[0]?.id ?? '')
  }

  const handleModuleDrop = (targetModuleId) => {
    if (!draggingModuleId || draggingModuleId === targetModuleId || !selectedProject) return

    const modules = [...selectedProject.modules]
    const fromIndex = modules.findIndex((module) => module.id === draggingModuleId)
    const toIndex = modules.findIndex((module) => module.id === targetModuleId)
    if (fromIndex < 0 || toIndex < 0) return

    const [movedModule] = modules.splice(fromIndex, 1)
    modules.splice(toIndex, 0, movedModule)
    const nextProject = { ...selectedProject, modules }
    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'update', 'Module order updated', 'module')
    setDraggingModuleId('')
  }

  const duplicateModule = (module) => {
    const copy = {
      ...module,
      id: createId('module'),
      name: `${module.name} Copy`,
      subModules: getModuleSubModules(module).filter((subModule) => !subModule.legacy).map((subModule) => ({
        ...subModule,
        id: createId('submodule'),
        requirements: subModule.requirements.map((requirement) => ({
          ...requirement,
          id: `${requirement.id}-COPY`,
          testCases: requirement.testCases.map((testCase) => ({ ...testCase, id: `${testCase.id}-COPY` })),
        })),
      })),
    }
    const nextProject = { ...selectedProject, modules: [...selectedProject.modules, copy] }
    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'create', `Module duplicated: ${copy.name}`, 'module')
    setModuleMenuId('')
  }

  const archiveModule = (module) => {
    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => moduleItem.id === module.id ? { ...moduleItem, availableToTest: false } : moduleItem),
    }
    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'update', `Module archived: ${module.name}`, 'module')
    setModuleMenuId('')
  }

  const handleModuleDelete = (moduleId) => {
    if (!canManageProjects) {
      alert('Only admin users can delete modules.')
      return
    }

    setDeleteConfirmation({ type: 'module', id: moduleId, title: 'Delete module?', message: 'This will also delete all functional requirements and test cases inside it.' })
  }

  const handleSubModuleDelete = (subModuleId) => {
    if (!canManageProjects) {
      alert('Only admin users can delete submodules.')
      return
    }

    setDeleteConfirmation({ type: 'submodule', id: subModuleId, title: 'Delete submodule?', message: 'This will also delete all functional requirements and test cases inside it.' })
  }

  const handleRequirementEdit = (requirementId) => {
    if (!canEditProjectData) {
      alert('Only Admin and QA Engineer users can edit functional requirements.')
      return
    }

    const requirement = (selectedSubModule?.requirements ?? selectedModule?.requirements ?? []).find((item) => item.id === requirementId)
    if (!requirement) return

    setEditModal({
      type: 'requirement',
      id: requirementId,
      title: requirement.title || requirement.description,
      description: requirement.description,
      availableToTest: requirement.availableToTest !== false,
      priority: requirement.priority || 'Medium',
    })
  }

  const handleRequirementMetaChange = (requirementId, field, value) => {
    if (!canEditProjectData) return
    setProjects((current) =>
      current.map((project) => {
        if (project.id !== selectedProject.id) return project

        return {
          ...project,
          modules: project.modules.map((moduleItem) => ({
            ...updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
              ...subModule,
              requirements: subModule.requirements.map((item) =>
                item.id === requirementId ? { ...item, [field]: value } : item,
              ),
            })),
          })),
        }
      }),
    )
  }

  const handleRequirementDelete = (requirementId) => {
    if (!canManageTestwork) {
      alert('Only admin users can delete functional requirements.')
      return
    }

    setDeleteConfirmation({ type: 'requirement', id: requirementId, title: 'Delete functional requirement?', message: 'This will also delete all test cases linked to it.' })
  }

  const saveEditModal = (event) => {
    event.preventDefault()
    if (!editModal || !selectedProject) return

    let nextProject = selectedProject
    if (editModal.type === 'module') {
      if (!editModal.name.trim()) return
      nextProject = {
        ...selectedProject,
        modules: selectedProject.modules.map((moduleItem) =>
          moduleItem.id === editModal.id
            ? { ...moduleItem, name: editModal.name.trim() }
            : moduleItem,
        ),
      }
      } else if (editModal.type === 'submodule') {
        if (!editModal.name.trim()) return
        nextProject = {
          ...selectedProject,
          modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, editModal.id, (subModule) => ({
            ...subModule,
            name: editModal.name.trim(),
          }))),
        }
    } else {
      if (!editModal.description.trim()) return
      nextProject = {
        ...selectedProject,
        modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
          ...subModule,
          requirements: subModule.requirements.map((requirementItem) =>
            requirementItem.id === editModal.id
              ? {
                  ...requirementItem,
                  title: editModal.title.trim() || editModal.description.trim(),
                  description: editModal.description.trim(),
                  availableToTest: editModal.availableToTest,
                  priority: editModal.priority,
                }
              : requirementItem,
          ),
        }))),
      }
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    const entityLabel = editModal.type === 'module' ? 'Module' : editModal.type === 'submodule' ? 'Submodule' : 'Requirement'
    persistProject(nextProject, 'update', `${entityLabel} updated: ${editModal.id}`, editModal.type)
    setEditModal(null)
  }

  const editModalHasChanges = (() => {
    if (!editModal || !selectedProject) return false
    if (editModal.type === 'module') {
      const module = selectedProject.modules.find((item) => item.id === editModal.id)
      return Boolean(module && module.name !== editModal.name.trim())
    }
    if (editModal.type === 'submodule') {
      const subModule = selectedProject.modules
        .flatMap((module) => getModuleSubModules(module))
        .find((item) => item.id === editModal.id)
      return Boolean(subModule && subModule.name !== editModal.name.trim())
    }
    const requirement = (selectedSubModule?.requirements ?? selectedModule?.requirements ?? [])
      .find((item) => item.id === editModal.id)
    return Boolean(requirement && (
      (requirement.title || requirement.description) !== editModal.title.trim()
      || requirement.description !== editModal.description.trim()
      || requirement.availableToTest !== editModal.availableToTest
      || (requirement.priority || 'Medium') !== editModal.priority
    ))
  })()

  const confirmDelete = async () => {
    if (!deleteConfirmation) return
    const { type, id } = deleteConfirmation
    if (type === 'admin-user') {
      setDeleteConfirmation(null)
      deleteUser(id)
      return
    }
    if (type === 'project-permanent') {
      if (projectDeleteConfirmationText !== deleteConfirmation.projectName) return
      try {
        const response = await authenticatedFetch(`/api/projects/${encodeURIComponent(id)}`, {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ confirmName: projectDeleteConfirmationText }),
        })
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}))
          throw new Error(payload.message || 'Project could not be permanently deleted.')
        }
        setProjects((current) => current.filter((project) => project.id !== id))
        if (selectedProjectId === id) {
          const nextProject = activeProjects.find((project) => project.id !== id)
          setSelectedProjectId(nextProject?.id ?? '')
          setSelectedModuleId(nextProject?.modules?.[0]?.id ?? '')
          const nextSubModule = getModuleSubModules(nextProject?.modules?.[0])[0]
          setSelectedSubModuleId(nextSubModule?.id ?? '')
          setSelectedRequirementId(nextSubModule?.requirements?.[0]?.id ?? '')
        }
        setDeleteConfirmation(null)
        setProjectDeleteConfirmationText('')
        await refreshActivityLogs()
        setAdminStatus(`Project deleted successfully: ${deleteConfirmation.projectName}`)
      } catch (error) {
        console.error('Failed to permanently delete project:', error)
        alert(error.message || 'Project could not be permanently deleted.')
      }
      return
    }
    if (!selectedProject) return

    let nextProject = selectedProject

    if (type === 'module') {
      nextProject = { ...selectedProject, modules: selectedProject.modules.filter((moduleItem) => moduleItem.id !== id) }
      const nextModule = nextProject.modules[0]
      setSelectedModuleId(nextModule?.id ?? '')
      const nextSubModule = getModuleSubModules(nextModule)[0]
      setSelectedSubModuleId(nextSubModule?.id ?? '')
      setSelectedRequirementId(nextSubModule?.requirements[0]?.id ?? '')
    } else if (type === 'submodule') {
      nextProject = {
        ...selectedProject,
        modules: selectedProject.modules.map((moduleItem) => moduleItem.id === selectedModule.id
          ? { ...moduleItem, subModules: getModuleSubModules(moduleItem).filter((subModule) => !subModule.legacy && subModule.id !== id) }
          : moduleItem),
      }
      const nextSubModule = getModuleSubModules(nextProject.modules.find((moduleItem) => moduleItem.id === selectedModule?.id) ?? nextProject.modules[0])[0]
      setSelectedSubModuleId(nextSubModule?.id ?? '')
      setSelectedRequirementId(nextSubModule?.requirements[0]?.id ?? '')
    } else if (type === 'requirement') {
      nextProject = {
        ...selectedProject,
        modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
          ...subModule,
          requirements: subModule.requirements.filter((requirementItem) => requirementItem.id !== id),
        }))),
      }
      const currentSubModule = getModuleSubModules(nextProject.modules.find((moduleItem) => moduleItem.id === selectedModule?.id) ?? nextProject.modules[0]).find((subModule) => subModule.id === selectedSubModuleId)
      setSelectedRequirementId(currentSubModule?.requirements[0]?.id ?? '')
    } else if (type === 'testcase') {
      nextProject = removeTestCaseFromProject(selectedProject, id)
      setSelectedTestCaseId('')
      if (selectedRequirement?.testCases.length === 1) setSelectedRequirementId('')
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    const entityLabel = type === 'module' ? 'Module' : type === 'submodule' ? 'Submodule' : type === 'requirement' ? 'Requirement' : 'Test case'
    persistProject(nextProject, 'delete', `${entityLabel} deleted: ${id}`, type)
    setDeleteConfirmation(null)
  }

  const createBulkEntryRow = () => ({
    ...createNewFrBulkTestCaseRow(),
    ...(isImplicitRequirementWorkflow ? {
      requirementId: selectedSubModule?.requirements?.[0]?.id ?? (isFlatWorkflow ? 'FR-FLAT-01' : ''),
      requirementDescription: selectedSubModule?.requirements?.[0]?.description ?? (isFlatWorkflow ? 'Test cases in this project' : ''),
    } : {}),
    isUatTestCase: isUatWorkspace,
    isUatOnly: isUatWorkspace,
  })

  const openBulkAddTestCases = () => {
    if (!canCreateTestCases) {
      alert('Only administrators and QA engineers can add test cases.')
      return
    }
    if (!selectedProject || !selectedModule || !selectedSubModule) return

    if (!isUatWorkspace) {
      setActiveView('module')
      setSelectedRequirementId('')
    }
    setSelectedTestCaseId('')
    setBulkBatchDefaults({ features: '', roles: '', testPlatform: '' })
    setShowRequirementTestCases(false)
    setIsRowEditMode(false)
    setSelectedRowIds([])
    const newRow = createBulkEntryRow()
    setBulkRows([newRow])
    initialNewBulkDraftRef.current = {
      rows: [newRow],
      defaults: { features: '', roles: '', testPlatform: '' },
    }
    setBulkRowUndoStack([])
    setBulkEditUndoStack([])
    bulkUndoGroupRef.current = ''
    setBulkStatusFeedback(null)
    initialBulkRowsRef.current = null
    setIsAiCaseGeneratorOpen(false)
    setAiGeneratorStep('requirements')
    setAiRequirement('')
    setAiAcceptanceCriteria('')
    setAiSelectedTestTypes(testCaseTypeOptions)
    setAiCaseCounts(Object.fromEntries(testCaseTypeOptions.map((type) => [type, 1])))
    setAiGeneratedCases([])
    setAiGenerationError('')
    setBulkPage(1)
    setSelectedBulkRows([])
    setIsBulkRemoveMode(false)
    setIsBulkStatusMode(false)
    setBulkImportError('')
    setBulkImportPreviewVisible(false)
    setBulkValidationAttempted(false)
    bulkChangePreviewApprovedRef.current = false
    newCaseBulkPreviewApprovedRef.current = false
    setShowNewCaseBulkPreview(false)
    setBulkMode('add-new')
    setBulkSaveStatus('idle')
    setBulkSavedAt('')
    setIsBulkEditing(true)
  }

  const closeBulkEditor = () => {
    setIsBulkEditing(false)
    setSelectedBulkRows([])
    setIsBulkRemoveMode(false)
    setIsBulkStatusMode(false)
    setBulkStatusFeedback(null)
    setBulkImportError('')
    setBulkImportPreviewVisible(false)
    setShowSingleCasePreview(false)
    setShowNewCaseBulkPreview(false)
    setShowBulkChangePreview(false)
    bulkChangePreviewApprovedRef.current = false
    newCaseBulkPreviewApprovedRef.current = false
  }

  const handleOpenAddTestCaseForm = () => {
    if (!canCreateTestCases) {
      alert('Only administrators and QA engineers can add test cases.')
      return
    }
    if (!selectedProject || !selectedModule || !selectedSubModule) return
    openBulkAddTestCases()
  }

  const handleGenerateAiTestCases = async () => {
    if (!aiRequirement.trim() || !aiAcceptanceCriteria.trim() || !aiSelectedTestTypes.length) {
      setAiGenerationError('Enter the requirement and acceptance criteria, then choose at least one test type.')
      return
    }

    const testTypeCounts = Object.fromEntries(aiSelectedTestTypes.map((type) => [type, Number(aiCaseCounts[type])]))
    if (Object.values(testTypeCounts).some((count) => !Number.isInteger(count) || count < 1 || count > 5)) {
      setAiGenerationError('Choose between 1 and 5 test cases for each selected type.')
      return
    }

    setAiGenerationBusy(true)
    setAiGenerationError('')
    setAiGeneratedCases([])
    try {
      const response = await authenticatedFetch('/api/ai/test-cases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requirement: aiRequirement.trim(),
          acceptanceCriteria: aiAcceptanceCriteria.trim(),
          testTypeCounts,
          moduleName: selectedModule?.name || '',
          subModuleName: selectedSubModule?.name || '',
        }),
      })
      const payload = await response.json().catch(() => null)
      if (!response.ok) throw new Error(payload?.message || 'AI test case generation failed.')
      if (!Array.isArray(payload?.testCases)) {
        throw new Error('Ollama returned test cases in an unexpected format.')
      }
      setAiGeneratedCases(payload.testCases)
    } catch (error) {
      console.error('AI test case generation failed:', error)
      setAiGenerationError(error instanceof Error ? error.message : 'AI test case generation failed.')
    } finally {
      setAiGenerationBusy(false)
    }
  }

  const handleApproveAiTestCases = () => {
    const requiredFields = ['testScenario', 'preConditions', 'testSteps', 'expectedResult']
    if (
      !aiGeneratedCases.length ||
      aiGeneratedCases.some((testCase) => (
        !testCaseTypeOptions.includes(testCase.testCaseType) ||
        requiredFields.some((field) => !String(testCase[field] ?? '').trim())
      ))
    ) {
      setAiGenerationError('Complete the test type, scenario, preconditions, steps, and expected result for every case.')
      return
    }

    const existingRequirements = selectedSubModule?.requirements ?? selectedModule.requirements ?? []
    const requirementId = generateNextRequirementId(selectedModule, selectedSubModule, existingRequirements)
    const requirementDescription = formatAiRequirementDescription(aiRequirement, aiAcceptanceCriteria)
    const approvedRows = aiGeneratedCases.map((testCase) => ({
      ...createNewFrBulkTestCaseRow(),
      isUatTestCase: isUatWorkspace,
      isUatOnly: isUatWorkspace,
      requirementId,
      requirementDescription,
      testCaseType: testCase.testCaseType,
      testScenario: testCase.testScenario.trim(),
      preConditions: testCase.preConditions.trim(),
      testInputData: String(testCase.testInputData ?? '').trim(),
      testSteps: testCase.testSteps.trim(),
      expectedResult: testCase.expectedResult.trim(),
    }))

    setBulkRows((current) => {
      const hasDraftContent = current.some((row) => (
        ['requirementId', 'requirementDescription', 'testScenario', 'preConditions', 'testInputData', 'testSteps', 'expectedResult']
          .some((field) => String(row[field] ?? '').trim())
      ))
      return current.length === 1 && !hasDraftContent ? approvedRows : [...current, ...approvedRows]
    })
    setBulkPage(1)
    setBulkImportError('Approved AI cases are in the table. Review them, then select Save Test Cases to add them to the project.')
    setAiGeneratedCases([])
    setAiGenerationError('')
    setIsAiCaseGeneratorOpen(false)
  }

  const handleAddRequirement = async (event, approved = false) => {
    event?.preventDefault()

    if (!canCreateTestCases) {
      alert('Only administrators and QA engineers can add test cases.')
      return
    }

    if (!selectedProject || !selectedModule || !selectedSubModule) {
      setSingleCaseErrors({ context: 'Select a project, module, and submodule before adding a test case.' })
      return
    }

    const existingRequirements = selectedSubModule?.requirements ?? selectedModule.requirements ?? []
    const nextRequirementId = newRequirementId.trim() || generateNextRequirementId(selectedModule, selectedSubModule, existingRequirements)
    const nextTestCaseId = newTestCaseId.trim() || generateNextTestCaseId(nextRequirementId)
    const errors = {}
    if (!newRequirementTitle.trim()) errors.title = 'Requirement title is required.'
    if (!newRequirementDescription.trim()) errors.description = 'Requirement description is required.'
    if (!newTestScenario.trim()) errors.scenario = 'Test scenario is required.'
    if (!newTestPreConditions.trim()) errors.preconditions = 'Preconditions are required.'
    if (!newTestSteps.trim()) errors.steps = 'Test steps are required.'
    if (!newTestExpectedResult.trim()) errors.expected = 'Expected result is required.'
    if (selectedProject && getProjectEntityIds(selectedProject).includes(normalizeEntityId(nextRequirementId))) {
      errors.ids = `ID already exists: ${nextRequirementId}`
    }
    if (Object.keys(errors).length) {
      setSingleCaseErrors(errors)
      setShowSingleCasePreview(false)
      return
    }

    setSingleCaseErrors({})
    if (!approved) {
      setShowSingleCasePreview(true)
      return
    }

    const requirement = {
      id: nextRequirementId.trim(),
      title: newRequirementTitle.trim(),
      description: newRequirementDescription.trim(),
      owner: 'QA Lead',
      priority: newRequirementPriority,
      status: 'Open',
      availableToTest: newRequirementAvailableToTest,
      testCases: [{
        id: nextTestCaseId.trim(),
        testCaseType: normalizeTestCaseType(newTestCaseType),
        isUatTestCase: newIsUatTestCase,
        features: 'NA',
        roles: 'NA',
        testPlatform: 'NA',
        tags: newTestTags.split(',').map((tag) => tag.trim()).filter(Boolean),
        testScenario: newTestScenario.trim(),
        preConditions: newTestPreConditions.trim(),
        testInputData: newTestInputData.trim(),
        testSteps: newTestSteps.trim(),
        expectedResult: newTestExpectedResult.trim(),
        tester1: newTestExecutionStatus,
        executionEnvironment: newTestExecutionEnvironment,
        testPhase: newTestPhase,
        boardStatus: newTestExecutionStatus === 'Pass' ? 'done' : newTestExecutionStatus === 'Not Run' ? 'backlog' : 'in-progress',
        executedOn: newTestExecutionStatus === 'Not Run' ? '' : new Date().toISOString().slice(0, 10),
        executedBy: newTestExecutionStatus === 'Not Run' ? '' : (user.username || user.name),
        executionHistory: newTestExecutionStatus === 'Not Run' ? [] : [{
          status: newTestExecutionStatus,
          field: 'tester1',
          value: newTestExecutionStatus,
          executedOn: new Date().toISOString(),
          executedBy: user.username || user.name,
        }],
      }],
    }

    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => {
        if (moduleItem.id !== selectedModule.id) return moduleItem
        if (selectedSubModule) {
          return updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({ ...subModule, requirements: [...subModule.requirements, requirement] }))
        }
        return { ...moduleItem, requirements: [...(moduleItem.requirements ?? []), requirement] }
      }),
    }

    setProjects((current) =>
      current.map((project) => (project.id === selectedProject.id ? nextProject : project)),
    )
    persistProject(nextProject, 'create', `TC created: ${nextTestCaseId.trim()} for ${nextRequirementId.trim()}`)

    setSelectedRequirementId('')
    setSelectedTestCaseId('')
    setShowSingleCasePreview(false)
    setSingleCaseErrors({})
    setNewRequirementId('')
    setNewTestCaseId('')
    setNewRequirementTitle('')
    setNewRequirementDescription('')
    setNewRequirementPriority('Medium')
    setNewRequirementAvailableToTest(true)
    setNewTestCaseType('Positive')
    setNewIsUatTestCase(false)
    setNewTestTags('')
    setNewTestScenario('')
    setNewTestPreConditions('')
    setNewTestInputData('')
    setNewTestSteps('')
    setNewTestExpectedResult('')
    setNewTestExecutionStatus('Not Run')
    setNewTestExecutionEnvironment('QA')
    setNewTestPhase('Phase 1')
    setShowAddRequirementForm(false)
    setShowSingleCasePreview(false)
    setSingleCaseErrors({})
    setProjectSection('overview')
    setActiveView('module')
  }

  const openBulkEditor = (mode = 'edit', requirementOverride = null) => {
    if (!canEditTestCases) {
      alert('Only administrators and QA engineers can edit test cases.')
      return
    }
    if (mode !== 'edit' && !canCreateTestCases) {
      alert('Only administrators and QA engineers can add test cases.')
      return
    }

    const requirement = requirementOverride || selectedRequirement
    if (requirementOverride) setSelectedRequirementId(requirementOverride.id)
    setBulkEditScope('requirement')

    const editableTestCases = (requirement?.testCases ?? []).filter((testCase) => !testCase.isUatOnly)
    const existingRows = editableTestCases.map((testCase) => ({
          testCaseId: testCase.id,
          testCaseType: normalizeTestCaseType(testCase.testCaseType),
          isUatTestCase: Boolean(testCase.isUatTestCase),
          tags: Array.isArray(testCase.tags) ? testCase.tags.join(', ') : testCase.tags || '',
          sourceRequirementId: requirement.id,
          sourceTestCaseId: testCase.id,
          requirementId: requirement.id,
          requirementDescription: requirement.description || requirement.title || '',
          sourceRequirementDescription: requirement.description || requirement.title || '',
          features: testCase.features || '',
          roles: testCase.roles || '',
          testPlatform: testCase.testPlatform || '',
          functional1: testCase.functional1 || '',
          functional2: testCase.functional2 || '',
          functionalTest3: testCase.functionalTest3 || '',
          testScenario: testCase.testScenario || '',
          preConditions: testCase.preConditions || '',
          testInputData: testCase.testInputData || '',
          testSteps: testCase.testSteps || '',
          expectedResult: testCase.expectedResult || '',
          tester1: testCase.tester1 || 'Not Run',
          executionEnvironment: testCase.executionEnvironment || '',
          testPhase: testCase.testPhase || '',
          bugIdLink: testCase.bugIdLink || '',
          boardStatus: testCase.boardStatus || 'backlog',
          executedOn: testCase.executedOn || '',
        }))

    const nextBulkRows = mode === 'add'
      ? [...existingRows, createBulkTestCaseRow()]
      : existingRows
    setBulkRows(nextBulkRows)
    setBulkRowUndoStack([])
    setBulkEditUndoStack([])
    bulkUndoGroupRef.current = ''
    setBulkStatusFeedback(null)
    initialBulkRowsRef.current = nextBulkRows.map((row) => ({ ...row }))
    setBulkPage(1)
    setSelectedBulkRows([])
    setIsBulkRemoveMode(false)
    setIsBulkStatusMode(false)
    setBulkImportError('')
    setBulkImportPreviewVisible(false)
    setBulkValidationAttempted(false)
    bulkChangePreviewApprovedRef.current = false
    setBulkMode(mode)
    setBulkSaveStatus('idle')
    setBulkSavedAt('')
    setShowRequirementTestCases(false)
    setSelectedTestCaseId('')
    setActiveView('module')
    setIsBulkEditing(true)
  }

  const createBulkEditRow = (requirement, testCase, moduleId, subModuleId) => ({
    testCaseId: testCase.id,
    testCaseType: normalizeTestCaseType(testCase.testCaseType),
    isUatTestCase: Boolean(testCase.isUatTestCase),
    sourceIsUatTestCase: Boolean(testCase.isUatTestCase),
    sourceModuleId: moduleId,
    sourceSubModuleId: subModuleId,
    tags: Array.isArray(testCase.tags) ? testCase.tags.join(', ') : testCase.tags || '',
    functional1: testCase.functional1 || '',
    functional2: testCase.functional2 || '',
    functionalTest3: testCase.functionalTest3 || '',
    testScenario: testCase.testScenario || '',
    preConditions: testCase.preConditions || '',
    testInputData: testCase.testInputData || '',
    testSteps: testCase.testSteps || '',
    expectedResult: testCase.expectedResult || '',
    tester1: testCase.tester1 || 'Not Run',
    executionEnvironment: testCase.executionEnvironment || '',
    testPhase: testCase.testPhase || '',
    bugIdLink: testCase.bugIdLink || '',
    boardStatus: testCase.boardStatus || 'backlog',
    executedOn: testCase.executedOn || '',
    sourceRequirementId: requirement.id,
    sourceTestCaseId: testCase.id,
    requirementId: requirement.id,
    requirementDescription: requirement.description || requirement.title || '',
    sourceRequirementDescription: requirement.description || requirement.title || '',
    features: testCase.features || '',
    roles: testCase.roles || '',
    testPlatform: testCase.testPlatform || '',
    overviewOrder: testCase.overviewOrder,
  })

  const createUatBulkEditRow = ({
    requirement,
    testCase,
    module,
    subModule,
    uatRequirementId,
    uatRequirementDescription,
    sourceModuleId,
    sourceSubModuleId,
    sourceRequirementId,
    sourceTestCaseId,
  }) => ({
    ...createBulkEditRow(requirement, testCase, module.id, subModule.id),
    sourceModuleId: sourceModuleId ?? module.id,
    sourceSubModuleId: sourceSubModuleId ?? subModule.id,
    sourceRequirementId: sourceRequirementId ?? requirement.id,
    sourceTestCaseId: sourceTestCaseId ?? testCase.id,
    requirementId: uatRequirementId || requirement.id,
    requirementDescription: uatRequirementDescription ?? requirement.description ?? requirement.title ?? '',
  })

  const openSubModuleBulkEditor = () => {
    if (!canEditTestCases) {
      alert('Only administrators and QA engineers can edit test cases.')
      return
    }

    if (isUatWorkspace) {
      if (!uatCaseEntries.length) {
        alert('There are no UAT test cases to edit in this project.')
        return
      }
      const rows = uatCaseEntries.map(createUatBulkEditRow)
      setBulkRows(rows)
      setBulkRowUndoStack([])
      setBulkEditUndoStack([])
      bulkUndoGroupRef.current = ''
      setBulkStatusFeedback(null)
      initialBulkRowsRef.current = rows.map((row) => ({ ...row }))
      setBulkEditScope('uat-project')
      setBulkPage(1)
      setBulkEditorSearch('')
      setSelectedBulkRows([])
      setIsBulkRemoveMode(false)
      setBulkImportError('')
      setBulkImportPreviewVisible(false)
      bulkChangePreviewApprovedRef.current = false
      setBulkMode('edit')
      setShowRequirementTestCases(false)
      setBulkSaveStatus('idle')
      setBulkSavedAt('')
      setIsBulkEditing(true)
      return
    }

    if (!selectedSubModule) {
      alert('Select a submodule before editing test cases.')
      return
    }

    const savedOverviewOrders = selectedSubModule.requirements
      .flatMap((requirement) => (requirement.testCases ?? []).filter((testCase) => !testCase.isUatOnly))
      .map((testCase) => testCase.overviewOrder)
      .filter(Number.isFinite)
    const nextOverviewOrder = savedOverviewOrders.reduce((max, order) => Math.max(max, order), -1) + 1
    const rows = selectedSubModule.requirements.flatMap((requirement) => (requirement.testCases ?? [])
      .filter((testCase) => !testCase.isUatOnly)
      .map((testCase) => (
      createBulkEditRow(requirement, testCase, selectedModule?.id, selectedSubModule.id)
    )))
      .map((row, index) => ({
        row,
        originalOrder: index,
        sortOrder: Number.isFinite(row.overviewOrder) ? row.overviewOrder : nextOverviewOrder + index,
      }))
      .sort((left, right) => left.sortOrder - right.sortOrder || left.originalOrder - right.originalOrder)
      .map(({ row }) => row)

    setBulkRows(rows)
    setBulkRowUndoStack([])
    setBulkEditUndoStack([])
    bulkUndoGroupRef.current = ''
    setBulkStatusFeedback(null)
    initialBulkRowsRef.current = rows.map((row) => ({ ...row }))
    setBulkEditScope('submodule')
    setBulkPage(1)
    setBulkEditorSearch('')
    setSelectedBulkRows([])
    setIsBulkRemoveMode(false)
    setBulkImportError('')
    setBulkImportPreviewVisible(false)
    bulkChangePreviewApprovedRef.current = false
    setBulkMode('edit')
    setShowRequirementTestCases(false)
    setBulkSaveStatus('idle')
    setBulkSavedAt('')
    setIsBulkEditing(true)
  }

  const recordBulkEditUndo = (groupKey) => {
    if (bulkMode !== 'edit' || !initialBulkRowsRef.current) return

    if (bulkUndoGroupRef.current !== groupKey) {
      setBulkEditUndoStack((current) => [
        ...current,
        { rows: bulkRows.map((row) => ({ ...row })) },
      ].slice(-50))
      bulkUndoGroupRef.current = groupKey
    }

    if (bulkUndoTimeoutRef.current) window.clearTimeout(bulkUndoTimeoutRef.current)
    bulkUndoTimeoutRef.current = window.setTimeout(() => {
      bulkUndoGroupRef.current = ''
      bulkUndoTimeoutRef.current = null
    }, 750)
  }

  const undoLastBulkEdit = () => {
    const previousEdit = bulkEditUndoStack[bulkEditUndoStack.length - 1]
    if (!previousEdit) return
    if (bulkUndoTimeoutRef.current) window.clearTimeout(bulkUndoTimeoutRef.current)
    bulkUndoTimeoutRef.current = null
    bulkUndoGroupRef.current = ''
    setBulkRows(previousEdit.rows.map((row) => ({ ...row })))
    setBulkEditUndoStack((current) => current.slice(0, -1))
    setBulkSaveStatus('idle')
  }

  const updateBulkRow = (rowIndex, field, value) => {
    recordBulkEditUndo(`${rowIndex}:${field}`)
    setBulkSaveStatus('idle')
    setBulkRows((current) =>
      current.map((row, index) => (index === rowIndex ? { ...row, [field]: value } : row)),
    )
  }

  const removeBulkEditorRows = async (indices) => {
    const indicesToRemove = [...new Set(indices)]
      .filter((index) => Number.isInteger(index) && index >= 0 && index < bulkRows.length)
      .sort((left, right) => left - right)
    if (!indicesToRemove.length) return

    if (bulkMode === 'edit') {
      const count = indicesToRemove.length
      const message = bulkEditScope === 'uat-project'
        ? count === 1
          ? 'Remove this test case from the UAT list? Save your changes to remove it from UAT.'
          : 'Remove the selected test cases from the UAT list? Save your changes to remove them from UAT.'
        : count === 1
          ? 'Remove this test case from the edit list? Save your changes to delete it.'
          : 'Remove the selected test cases from the edit list? Save your changes to delete them.'
      const confirmed = await confirmAppDialog(message, { confirmLabel: 'Remove' })
      if (!confirmed) return
    }

    setBulkSaveStatus('idle')
    const removedRows = indicesToRemove.map((index) => ({ index, row: bulkRows[index] }))
    const indicesSet = new Set(indicesToRemove)
    setBulkRowUndoStack((current) => [...current, { removedRows }])
    setBulkRows((current) => current.filter((_, index) => !indicesSet.has(index)))
    setSelectedBulkRows([])
  }

  const undoBulkEditorRowRemoval = () => {
    const lastRemoval = bulkRowUndoStack[bulkRowUndoStack.length - 1]
    if (!lastRemoval) return

    setBulkSaveStatus('idle')
    setBulkRows((current) => {
      const restoredRows = [...current]
      lastRemoval.removedRows.forEach(({ index, row }) => {
        restoredRows.splice(Math.min(index, restoredRows.length), 0, row)
      })
      return restoredRows
    })
    setBulkRowUndoStack((current) => current.slice(0, -1))
    setSelectedBulkRows([])
  }

  const getSelectedBulkStatusKeys = () => selectedBulkRows
    .map((index) => bulkRows[index])
    .filter(Boolean)
    .map((row) => `${normalizeEntityId(row.sourceRequirementId || selectedRequirement?.id)}:${normalizeEntityId(row.sourceTestCaseId || row.testCaseId)}`)

  const requestBulkStatusUpdate = () => {
    if (!canExecuteTests || !selectedProject) {
      alert('You do not have permission to update execution results.')
      return
    }
    const selectedCaseKeys = getSelectedBulkStatusKeys()
    if (!selectedCaseKeys.length) {
      alert('Select at least one test case.')
      return
    }
    if (!bulkStatusDraft.environment) {
      alert('Choose an environment before applying results.')
      return
    }
    if (['Fail', 'Blocked'].includes(bulkStatusDraft.status) && !bulkStatusDraft.remarks.trim()) {
      alert('Add remarks when applying a Fail or Blocked result.')
      return
    }
    setBulkStatusFeedback(null)
    setBulkStatusConfirmationKeys(selectedCaseKeys)
    setShowBulkStatusConfirm(true)
  }

  const confirmBulkStatusUpdate = async () => {
    if (!selectedProject || bulkStatusBusy) return
    const selectedCaseKeys = new Set(bulkStatusConfirmationKeys)
    const changedAt = new Date().toISOString()
    const actor = user.name || user.username
    const executionActor = user.username || user.name
    const updatedEntries = []
    const nextProject = mapProjectTestCases(selectedProject, (testCase, requirement) => {
      const key = `${normalizeEntityId(requirement.id)}:${normalizeEntityId(testCase.id)}`
      if (!selectedCaseKeys.has(key)) return testCase
      const status = bulkStatusDraft.status
      const failureComment = ['Fail', 'Blocked'].includes(status) ? bulkStatusDraft.remarks.trim() : ''
      const currentResults = Object.fromEntries(
        getPhaseResultEntries(testCase, bulkStatusDraft.phase).map((result) => [result.environment || '', result]),
      )
      const resultEntry = {
        status,
        executedOn: status === 'Not Run' ? '' : changedAt,
        executedBy: status === 'Not Run' ? '' : executionActor,
        updatedOn: changedAt,
        updatedBy: actor,
        environment: bulkStatusDraft.environment,
        failureComment,
        bugIdLink: status === 'Fail' || status === 'Blocked' ? testCase.bugIdLink || '' : '',
      }
      const updatedTestCase = {
        ...testCase,
        tester1: status,
        testPhase: bulkStatusDraft.phase,
        executionEnvironment: bulkStatusDraft.environment,
        failureComment,
        bugIdLink: resultEntry.bugIdLink,
        phaseResults: {
          ...(testCase.phaseResults || {}),
          [bulkStatusDraft.phase]: {
            ...currentResults,
            [bulkStatusDraft.environment]: resultEntry,
          },
        },
        executedOn: status === 'Not Run' ? '' : changedAt.slice(0, 10),
        executedBy: status === 'Not Run' ? '' : executionActor,
        executionHistory: [
          ...(Array.isArray(testCase.executionHistory) ? testCase.executionHistory : []),
          {
            ...resultEntry,
            phase: bulkStatusDraft.phase,
            field: bulkStatusDraft.phase,
          },
        ],
      }
      updatedEntries.push({ requirementId: requirement.id, testCase, updatedTestCase })
      return updatedTestCase
    })
    if (updatedEntries.length !== selectedCaseKeys.size) {
      alert('Some selected cases are no longer available. Reload the case list and try again.')
      return
    }

    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    setBulkStatusBusy(true)
    try {
      let allSaved = true
      for (const { requirementId, testCase, updatedTestCase } of updatedEntries) {
        const saved = await persistTestCaseUpdate(
          selectedProject,
          requirementId,
          testCase.id,
          updatedTestCase,
          `Bulk result update: ${bulkStatusDraft.status} · ${bulkStatusDraft.phase} · ${bulkStatusDraft.environment}`,
        )
        if (!saved) allSaved = false
      }
      if (allSaved) {
        setShowBulkStatusConfirm(false)
        closeBulkEditor()
        setBulkStatusDraft((current) => ({ ...current, remarks: '' }))
        setBulkStatusConfirmationKeys([])
        alert(`Updated ${updatedEntries.length} test case${updatedEntries.length === 1 ? '' : 's'} successfully.`)
      } else {
        setShowBulkStatusConfirm(false)
        setBulkStatusConfirmationKeys([])
        setBulkStatusFeedback({
          type: 'error',
          message: 'One or more results could not be saved. Review the error messages and try again.',
        })
      }
    } finally {
      setBulkStatusBusy(false)
    }
  }

  const reorderBulkRow = (fromIndex, toIndex) => {
    if (fromIndex === toIndex || fromIndex === null || toIndex === null) return
    recordBulkEditUndo(`reorder:${fromIndex}:${toIndex}:${Date.now()}`)
    setBulkRows((current) => {
      const nextRows = [...current]
      const [movedRow] = nextRows.splice(fromIndex, 1)
      nextRows.splice(toIndex, 0, movedRow)
      return nextRows
    })
    setSelectedBulkRows((current) => current.map((index) => {
      if (index === fromIndex) return toIndex
      if (fromIndex < toIndex && index > fromIndex && index <= toIndex) return index - 1
      if (fromIndex > toIndex && index >= toIndex && index < fromIndex) return index + 1
      return index
    }))
  }

  const getBulkValidation = () => {
    const isAddNew = bulkMode === 'add-new'
    const isEditing = bulkMode === 'edit'
    const currentRequirementIds = new Set((bulkMode === 'edit'
      ? bulkRows.map((row) => row.sourceTestCaseId || row.testCaseId)
      : (selectedRequirement?.testCases ?? []).map((testCase) => testCase.id)
    ).map(normalizeEntityId))
    const allProjectIds = new Set(getProjectEntityIds(selectedProject))
    const existingProjectIds = new Set(getProjectEntityIds(selectedProject).filter((id) => !currentRequirementIds.has(id)))
    const existingRequirements = selectedSubModule?.requirements ?? selectedModule?.requirements ?? []
    const projectRequirements = (selectedProject?.modules ?? []).flatMap((module) =>
      getModuleSubModules(module).flatMap((subModule) => subModule.requirements ?? []),
    )
    const projectRequirementIds = new Set(projectRequirements.map((requirement) => normalizeEntityId(requirement.id)))
    const editableRequirementIds = new Set(existingRequirements.map((requirement) => normalizeEntityId(requirement.id)))
    const editedScopeRequirementIds = new Set(isEditing
      ? ['submodule', 'uat-submodule'].includes(bulkEditScope)
        ? existingRequirements.map((requirement) => normalizeEntityId(requirement.id))
        : [normalizeEntityId(selectedRequirement?.id)]
      : [])
    const editedRowsBySourceCase = new Map(bulkRows.map((row) => [
      `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId || row.testCaseId)}`,
      row,
    ]))
    const testCaseCountByRequirement = new Map()
    const generatedTestCaseIds = new Set()
    const rows = bulkRows.map((row, index) => {
      const targetRequirementId = isAddNew
        ? row.requirementId.trim()
        : isEditing
          ? row.requirementId.trim()
          : row.sourceRequirementId || selectedRequirement?.id || ''
      const normalizedTarget = normalizeEntityId(targetRequirementId)
      const matchedRequirement = existingRequirements.find((requirement) => normalizeEntityId(requirement.id) === normalizedTarget)
      let testCaseId = row.testCaseId.trim()
      let generatedTestCaseId = !testCaseId

      if (isEditing && normalizedTarget !== normalizeEntityId(row.sourceRequirementId)) {
        generatedTestCaseId = true
        if (!testCaseCountByRequirement.has(normalizedTarget)) {
          const existingTargetCases = matchedRequirement?.testCases ?? []
          const externalCaseCount = existingTargetCases.filter((testCase) => {
            const sourceKey = `${normalizedTarget}:${normalizeEntityId(testCase.id)}`
            if (!editedScopeRequirementIds.has(normalizedTarget)) return true
            const editedRow = editedRowsBySourceCase.get(sourceKey)
            return Boolean(editedRow && normalizeEntityId(editedRow.requirementId) === normalizedTarget)
          }).length
          testCaseCountByRequirement.set(normalizedTarget, externalCaseCount)
        }

        let nextCount = testCaseCountByRequirement.get(normalizedTarget) ?? 0
        testCaseId = generateNextTestCaseId(targetRequirementId, Array.from({ length: nextCount }))
        while (existingProjectIds.has(normalizeEntityId(testCaseId)) || generatedTestCaseIds.has(normalizeEntityId(testCaseId))) {
          nextCount += 1
          testCaseId = generateNextTestCaseId(targetRequirementId, Array.from({ length: nextCount }))
        }
        testCaseCountByRequirement.set(normalizedTarget, nextCount + 1)
        generatedTestCaseIds.add(normalizeEntityId(testCaseId))
      } else if (!testCaseId) {
        const baseCount = isAddNew ? (matchedRequirement?.testCases?.length ?? 0) : (selectedRequirement?.testCases?.length ?? 0)
        const countSoFar = testCaseCountByRequirement.get(normalizedTarget) ?? baseCount
        const sequence = countSoFar
        testCaseId = targetRequirementId
          ? generateNextTestCaseId(targetRequirementId, Array.from({ length: sequence }))
          : `TC-${String(index + 1).padStart(2, '0')}`
        testCaseCountByRequirement.set(normalizedTarget, countSoFar + 1)
      }

      return {
        ...row,
        sourceTestCaseId: row.sourceTestCaseId || row.testCaseId,
        requirementId: targetRequirementId,
        testCaseId,
        generatedTestCaseId,
      }
    })
    const seenIds = new Set()
    const errors = rows.map((row) => {
      const rowErrors = []
      const normalizedTestCaseId = normalizeEntityId(row.testCaseId)
      if (seenIds.has(normalizedTestCaseId)) rowErrors.push('Duplicate test-case ID')
      if (existingProjectIds.has(normalizedTestCaseId)) rowErrors.push('ID already exists in this project')
      seenIds.add(normalizedTestCaseId)
      if (isEditing && bulkEditScope === 'uat-submodule' && !row.sourceIsUatTestCase) return rowErrors

      if (isAddNew && !isImplicitRequirementWorkflow && !row.requirementId.trim()) rowErrors.push('FR ID is required')
      if (isAddNew && !isImplicitRequirementWorkflow && !row.requirementDescription.trim()) rowErrors.push('FR description is required')
      if (isEditing && !row.requirementId.trim()) rowErrors.push('FR ID is required')
      if (isEditing && bulkEditScope !== 'uat-project' && row.requirementId.trim()) {
        const normalizedRequirementId = normalizeEntityId(row.requirementId)
        if (projectRequirementIds.has(normalizedRequirementId) && !editableRequirementIds.has(normalizedRequirementId)) {
          rowErrors.push('FR ID belongs to another submodule')
        } else         if (allProjectIds.has(normalizedRequirementId) && !projectRequirementIds.has(normalizedRequirementId)) {
          rowErrors.push('FR ID already exists in this project')
        }
      }
      if (isAddNew && !String(row.features || bulkBatchDefaults.features).trim()) rowErrors.push('Feature is required')
      if (isAddNew && !String(row.roles || bulkBatchDefaults.roles).trim()) rowErrors.push('Role is required')
      if (isAddNew && !String(row.testPlatform || bulkBatchDefaults.testPlatform).trim()) rowErrors.push('Platform is required')
      if (isAddNew && !row.testCaseType.trim()) rowErrors.push('Test type is required')
      else if (row.testCaseType.trim() && ![
        'positive',
        'positive type',
        'negative',
        'negative type',
        'edge',
        'edge case',
      ].includes(row.testCaseType.trim().toLowerCase())) {
        rowErrors.push(`Test type must be ${testCaseTypeOptions.join(', ')}`)
      }
      if (row.tester1 && !executionOptions.includes(row.tester1)) {
        rowErrors.push(`Execution status must be ${executionOptions.join(', ')}`)
      }
      if (row.testPhase && !testPhaseOptions.includes(row.testPhase)) {
        rowErrors.push(`Phase must be ${testPhaseOptions.join(', ')}`)
      }
      if (row.executionEnvironment && !executionEnvironmentOptions.includes(row.executionEnvironment)) {
        rowErrors.push(`Environment must be ${executionEnvironmentOptions.join(', ')}`)
      }
      if (row.boardStatus && !['backlog', 'in-progress', 'done'].includes(row.boardStatus)) {
        rowErrors.push('Board status must be backlog, in-progress, or done')
      }
      if (row.executedOn && !/^\d{4}-\d{2}-\d{2}$/.test(row.executedOn)) {
        rowErrors.push('Executed on must be a valid YYYY-MM-DD date')
      }
      if (!row.testScenario.trim()) rowErrors.push('Scenario is required')
      if (!row.preConditions.trim()) rowErrors.push('Preconditions are required')
      if (!row.testSteps.trim()) rowErrors.push('Test steps are required')
      if (!row.expectedResult.trim()) rowErrors.push('Expected result is required')
      return rowErrors
    })

    return { rows, errors }
  }

  const handleBulkPaste = (event) => {
    if (event.target.closest('[data-no-bulk-paste]')) return
    const pastedText = event.clipboardData.getData('text/plain')
    const targetField = event.target.closest('[data-field]')?.dataset.field
    if (!pastedText.includes('\t') && !pastedText.includes('\n')) {
      if (bulkMode === 'add-new' && targetField === 'testCaseType') {
        event.preventDefault()
        const rowIndex = Number(event.target.closest('tr')?.dataset.bulkRowIndex)
        const rawPastedType = pastedText.trim().toLowerCase()
        const pastedType = rawPastedType === 'edge'
          ? 'Edge Case'
          : testCaseTypeOptions.find((type) => type.toLowerCase() === rawPastedType) || ''
        if (!Number.isInteger(rowIndex) || rowIndex < 0 || !pastedType) {
          setBulkImportError(`Test Type accepts ${testCaseTypeOptions.join(', ')}.`)
          return
        }
        updateBulkRow(rowIndex, 'testCaseType', pastedType)
      }
      return
    }

    event.preventDefault()
    const values = parseTsv(pastedText)
    const firstRow = values[0].map(normalizeBulkHeader)
    const recognizedHeaderCount = firstRow.filter((header) => Object.hasOwn(bulkHeaderAliases, header)).length
    const hasHeaders = firstRow.length > 1
      && Object.hasOwn(bulkHeaderAliases, firstRow[0])
      && recognizedHeaderCount >= Math.max(1, Math.ceil(firstRow.length / 2))
    const dataRows = hasHeaders ? values.slice(1) : values
    const visibleNewFrColumns = [
      'requirementId',
      'requirementDescription',
      'testScenario',
      'preConditions',
      'testInputData',
      'testSteps',
      'expectedResult',
    ]
    const visibleNewFrColumnsWithType = [...visibleNewFrColumns, 'testCaseType']
    const editColumns = [
      'requirementId',
      'requirementDescription',
      null,
      'features',
      'roles',
      'testPlatform',
      'testCaseType',
      'testScenario',
      'preConditions',
      'testInputData',
      'testSteps',
      'expectedResult',
    ]
    const isBulkGrid = event.currentTarget.classList.contains('bulk-grid-wrap')
    let pasteColumns = isBulkGrid
      ? bulkTestCaseFields.map((field) => field.key)
      : bulkMode === 'add-new'
        ? values[0].length === newFrTestCaseFields.length
          ? newFrTestCaseFields.map((field) => field.key)
          : (() => {
            if (values[0].length === visibleNewFrColumnsWithType.length) return visibleNewFrColumnsWithType
            const legacyIndex = visibleNewFrColumns.indexOf(targetField)
            const typedIndex = visibleNewFrColumnsWithType.indexOf(targetField)
            const legacyRemaining = legacyIndex >= 0 ? visibleNewFrColumns.length - legacyIndex : 0
            return typedIndex >= 0 && values[0].length > legacyRemaining
              ? visibleNewFrColumnsWithType
              : visibleNewFrColumns
          })()
        : bulkMode === 'edit'
          ? editColumns
          : ['testCaseType', 'testScenario', 'preConditions', 'testInputData', 'testSteps', 'expectedResult']

    if (isBulkGrid && values[0].length === bulkTestCaseFields.length + 1) {
      pasteColumns = [null, ...pasteColumns]
    }

    if (!hasHeaders && targetField) {
      const targetColumnIndex = pasteColumns.indexOf(targetField)
      if (targetColumnIndex >= 0) pasteColumns = pasteColumns.slice(targetColumnIndex)
    }

    const headers = hasHeaders
      ? firstRow.map((header) => bulkHeaderAliases[header])
      : pasteColumns
    const pastedRows = dataRows.filter((row) => row.some((value) => value.trim())).map((row) => {
      const pastedRow = {}
      headers.forEach((field, index) => {
        if (!field || row[index] === undefined) return
        const value = row[index].trim()
        pastedRow[field] = field === 'testCaseType' && ['positive', 'negative'].includes(value.toLowerCase())
          ? value.toLowerCase() === 'positive' ? 'Positive' : 'Negative'
          : value
      })
      return pastedRow
    })

    if (!pastedRows.length) {
      setBulkImportError('No non-empty rows found in the pasted content.')
      return
    }

    const rowElement = event.target.closest('tr')
    const targetRowIndex = Number(rowElement?.dataset.bulkRowIndex)
    const startRowIndex = Number.isInteger(targetRowIndex) && targetRowIndex >= 0
      ? targetRowIndex
      : bulkRows.length
    const nextRows = [...bulkRows]
    const canAppendRows = bulkMode === 'add' || bulkMode === 'add-new'
    let skippedRows = false

    pastedRows.forEach((pastedRow, offset) => {
      const rowIndex = startRowIndex + offset
      if (rowIndex < nextRows.length) {
        nextRows[rowIndex] = { ...nextRows[rowIndex], ...pastedRow }
      } else if (canAppendRows) {
        const emptyRow = bulkMode === 'add-new'
          ? {
              ...createNewFrBulkTestCaseRow(),
              isUatTestCase: isUatWorkspace,
              isUatOnly: isUatWorkspace,
            }
          : createBulkTestCaseRow()
        nextRows[rowIndex] = { ...emptyRow, ...pastedRow }
      } else {
        skippedRows = true
      }
    })

    if (bulkMode === 'edit') recordBulkEditUndo(`paste:${Date.now()}`)
    setBulkRows(nextRows)
    setBulkImportPreviewVisible(true)
    setBulkImportError(skippedRows
      ? `Pasted rows starting at row ${startRowIndex + 1}. Extra rows were skipped in edit mode.`
      : `Pasted ${pastedRows.length} row${pastedRows.length === 1 ? '' : 's'} starting at row ${startRowIndex + 1}. Review before saving.`)
  }

  const getBulkChangePreviewRows = () => {
    const originalRows = initialBulkRowsRef.current ?? []
    const fieldLabels = {
      requirementId: 'FR ID',
      requirementDescription: 'FR description',
      requirementTitle: 'FR title',
      testCaseType: 'test type',
      isUatTestCase: 'UAT selection',
      tags: 'tags',
      features: 'features',
      roles: 'roles',
      testPlatform: 'platform',
      functional1: 'functional 1',
      functional2: 'functional 2',
      functionalTest3: 'functional test 3',
      testScenario: 'scenario',
      preConditions: 'preconditions',
      testInputData: 'input data',
      testSteps: 'test steps',
      expectedResult: 'expected result',
      executedOn: 'execution date',
    }

    return bulkRows.flatMap((row, index) => {
      const original = originalRows.find((candidate) => (
        candidate.sourceTestCaseId === row.sourceTestCaseId
        && candidate.sourceRequirementId === row.sourceRequirementId
      )) ?? originalRows[index]
      if (!original) return []

      const changedFields = Object.keys(row).filter((field) => (
        !['sourceModuleId', 'sourceSubModuleId', 'sourceRequirementId', 'sourceTestCaseId'].includes(field)
        && String(row[field] ?? '') !== String(original[field] ?? '')
      ))
      const orderChanged = originalRows.indexOf(original) !== index
      if (!changedFields.length && !orderChanged) return []

      return [{
        id: row.sourceTestCaseId || row.testCaseId || `Row ${index + 1}`,
        rowIndex: index,
        changes: [
          ...changedFields.map((field) => fieldLabels[field] || field),
          ...(orderChanged ? ['row order'] : []),
        ].join(', '),
      }]
    })
  }

  const getRemovedBulkRows = () => {
    const originalRows = initialBulkRowsRef.current ?? []
    return originalRows.filter((original) => !bulkRows.some((row) => (
      row.sourceRequirementId === original.sourceRequirementId
      && row.sourceTestCaseId === original.sourceTestCaseId
    )))
  }

  const markBulkSaveSucceeded = () => {
    setBulkSavedAt(new Date().toISOString())
    setBulkSaveStatus('saved')
  }

  const handleBulkSave = async (event) => {
    event.preventDefault()
    if (!canEditTestCases || !selectedProject || (!selectedModule && bulkEditScope !== 'uat-project')) return
    if (bulkMode === 'add-new' && !canCreateTestCases) {
      setBulkImportError('Only administrators and QA engineers can add test cases.')
      return
    }

    const { rows, errors } = getBulkValidation()
    if (bulkMode === 'add-new' && rows.length === 0) {
      setBulkSaveStatus('error')
      setBulkImportError('Add at least one test case before saving.')
      return
    }
    if (errors.some((rowErrors) => rowErrors.length)) {
      setBulkSaveStatus('error')
      setBulkValidationAttempted(true)
      const details = errors.flatMap((rowErrors, index) => rowErrors.map((error) => `Row ${index + 1}: ${error}`))
      setBulkImportError(bulkMode === 'add-new'
        ? bulkImportPreviewVisible
          ? 'Please fix the issues listed in the paste preview before saving.'
          : `Please fix these issues before saving: ${details.join(' · ')}`
        : 'Fix the highlighted validation errors before saving.')
      return
    }

    if (bulkMode === 'edit' && getBulkChangePreviewRows().length && !getRemovedBulkRows().length) {
      if (!bulkChangePreviewApprovedRef.current) {
        setShowBulkChangePreview(true)
        return
      }
      bulkChangePreviewApprovedRef.current = false
      setShowBulkChangePreview(false)
    }

    setBulkSaveStatus('saving')

    if (bulkMode === 'add-new') {
      newCaseBulkPreviewApprovedRef.current = false
      setShowNewCaseBulkPreview(false)
      const groups = new Map()

      rows.forEach((row) => {
        const key = normalizeEntityId(row.requirementId.trim())
        const testCase = {
          id: row.testCaseId,
          testCaseType: normalizeTestCaseType(row.testCaseType),
          isUatTestCase: Boolean(row.isUatTestCase),
          isUatOnly: Boolean(row.isUatOnly),
          tags: String(row.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
          features: row.features.trim() || bulkBatchDefaults.features.trim(),
          roles: row.roles.trim() || bulkBatchDefaults.roles.trim(),
          testPlatform: row.testPlatform.trim() || bulkBatchDefaults.testPlatform.trim(),
          functional1: row.functional1.trim(),
          functional2: row.functional2.trim(),
          functionalTest3: row.functionalTest3.trim(),
          testScenario: row.testScenario.trim(),
          preConditions: row.preConditions.trim(),
          testInputData: row.testInputData.trim(),
          testSteps: row.testSteps.trim(),
          expectedResult: row.expectedResult.trim(),
          tester1: row.tester1 || 'Not Run',
          executionEnvironment: row.executionEnvironment.trim(),
          testPhase: row.testPhase || '',
          bugIdLink: row.bugIdLink.trim(),
          executedOn: '',
          executedBy: '',
          executionHistory: [],
          boardStatus: row.boardStatus || (row.tester1 === 'Pass' ? 'done' : row.tester1 === 'Not Run' ? 'backlog' : 'in-progress'),
        }

        if (!groups.has(key)) {
          groups.set(key, { id: row.requirementId.trim(), description: row.requirementDescription.trim(), testCases: [] })
        }
        groups.get(key).testCases.push(testCase)
      })

      const nextProject = isUatWorkspace
        ? {
            ...selectedProject,
            uatTestCases: [
              ...getUatTestCaseRecords(selectedProject),
              ...Array.from(groups.values()).flatMap((group) => group.testCases.map((testCase) => ({
                moduleId: selectedModule.id,
                subModuleId: selectedSubModuleId,
                sourceModuleId: selectedModule.id,
                sourceSubModuleId: selectedSubModuleId,
                sourceRequirementId: group.id,
                sourceTestCaseId: testCase.id,
                requirement: {
                  id: group.id,
                  title: group.description || `Requirement ${group.id}`,
                  description: group.description || `Requirement ${group.id}`,
                },
                testCase,
              }))),
            ],
          }
        : {
            ...selectedProject,
            modules: selectedProject.modules.map((moduleItem) => {
              if (moduleItem.id !== selectedModule.id) return moduleItem
              return updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => {
                const updatedRequirements = subModule.requirements.map((requirementItem) => {
                  const group = groups.get(normalizeEntityId(requirementItem.id))
                  if (!group) return requirementItem
                  groups.delete(normalizeEntityId(requirementItem.id))
                  return { ...requirementItem, testCases: [...requirementItem.testCases, ...group.testCases] }
                })

                const newRequirements = Array.from(groups.values()).map((group) => ({
                  id: group.id,
                  title: group.description || `Requirement ${group.id}`,
                  description: group.description || `Requirement ${group.id}`,
                  owner: 'QA Lead',
                  priority: 'Medium',
                  status: 'Open',
                  availableToTest: true,
                  testCases: group.testCases,
                }))

                return { ...subModule, requirements: [...updatedRequirements, ...newRequirements] }
              })
            }),
          }

      const requirementCount = new Set(rows.map((row) => normalizeEntityId(row.requirementId))).size
      setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
      const saved = await persistProject(nextProject, 'update', `${rows.length} test cases added across ${requirementCount} requirement(s)`, 'testcase')
      if (!saved) {
        setBulkSaveStatus('error')
        return
      }
      markBulkSaveSucceeded()
      setSelectedRequirementId(rows[0]?.requirementId.trim() || '')
      setSelectedTestCaseId('')
      setIsExecutionExpanded(false)
      const newRow = createBulkEntryRow()
      setBulkRows([newRow])
      initialNewBulkDraftRef.current = {
        rows: [newRow],
        defaults: { features: '', roles: '', testPlatform: '' },
      }
      setBulkBatchDefaults({ features: '', roles: '', testPlatform: '' })
      setBulkImportError('')
      setBulkImportPreviewVisible(false)
      setSelectedBulkRows([])
      setIsBulkRemoveMode(false)
      return
    }

    if (bulkMode === 'edit' && bulkEditScope === 'uat-project') {
      const removedUatRows = getRemovedBulkRows()
      const nextProject = applyUatBulkEdits(selectedProject, rows.map((row) => ({
        ...row,
        testCaseType: normalizeTestCaseType(row.testCaseType),
      })), removedUatRows)

      setProjects((current) => current.map((project) => (
        project.id === selectedProject.id ? nextProject : project
      )))
      const saved = await persistProject(
        nextProject,
        removedUatRows.length ? 'delete' : 'update',
        removedUatRows.length
          ? 'UAT test cases removed from the UAT list'
          : 'UAT test cases updated',
        'testcase',
      )
      if (!saved) {
        setBulkSaveStatus('error')
        return
      }
      markBulkSaveSucceeded()
      if (removedUatRows.length) {
        setSelectedBulkRows([])
        setIsBulkRemoveMode(false)
        closeBulkEditor()
        return
      }
      initialBulkRowsRef.current = bulkRows.map((row) => ({ ...row }))
      setBulkEditUndoStack([])
      bulkUndoGroupRef.current = ''
      setSelectedBulkRows([])
      setBulkImportError('')
      setBulkImportPreviewVisible(false)
      setIsBulkRemoveMode(false)
      return
    }

    if (bulkMode === 'edit' && (
      rows.some((row) => row.sourceRequirementId)
      || ['submodule', 'uat-submodule'].includes(bulkEditScope)
      || selectedRequirement
    )) {
      const removedRowsAreBeingSaved = getRemovedBulkRows().length > 0
      const originalRequirements = selectedSubModule?.requirements ?? selectedModule?.requirements ?? []
      const requirementsById = new Map(originalRequirements.map((requirement) => [normalizeEntityId(requirement.id), requirement]))
      const editedSourceIds = new Set(['submodule', 'uat-submodule'].includes(bulkEditScope)
        ? originalRequirements.map((requirement) => normalizeEntityId(requirement.id))
        : [normalizeEntityId(selectedRequirement?.id), ...rows.map((row) => normalizeEntityId(row.sourceRequirementId))])
      const rowsBySourceCase = new Map(rows.map((row) => [
        `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`,
        row,
      ]))
      const rowsBySourceRequirement = new Map()
      const rowsByTargetRequirement = new Map()
      rows.forEach((row) => {
        const sourceKey = normalizeEntityId(row.sourceRequirementId)
        const targetKey = normalizeEntityId(row.requirementId)
        const sourceRows = rowsBySourceRequirement.get(sourceKey) ?? []
        sourceRows.push(row)
        rowsBySourceRequirement.set(sourceKey, sourceRows)
        const targetRows = rowsByTargetRequirement.get(targetKey) ?? []
        targetRows.push(row)
        rowsByTargetRequirement.set(targetKey, targetRows)
      })

      const renamedSourceByTarget = new Map()
      const renamedSourceIds = new Set()
      rowsBySourceRequirement.forEach((sourceRows, sourceKey) => {
        const sourceRequirement = requirementsById.get(sourceKey)
        if (!sourceRequirement || !sourceRequirement.testCases?.length) return
        const targetKey = normalizeEntityId(sourceRows[0].requirementId)
        const allCasesMovedTogether = sourceRows.every((row) => normalizeEntityId(row.requirementId) === targetKey)
          && sourceRequirement.testCases.every((testCase) =>
            rowsBySourceCase.has(`${sourceKey}:${normalizeEntityId(testCase.id)}`),
          )
        if (
          allCasesMovedTogether
          && targetKey !== sourceKey
          && !requirementsById.has(targetKey)
          && !renamedSourceByTarget.has(targetKey)
        ) {
          renamedSourceByTarget.set(targetKey, sourceRequirement)
          renamedSourceIds.add(sourceKey)
        }
      })

      let originalOrder = 0
      const existingOverviewOrder = originalRequirements
        .flatMap((requirement) => (requirement.testCases ?? []).map((testCase) => {
          const entry = {
            key: `${normalizeEntityId(requirement.id)}:${normalizeEntityId(testCase.id)}`,
            requirementKey: normalizeEntityId(requirement.id),
            order: Number.isFinite(testCase.overviewOrder) ? testCase.overviewOrder : originalOrder,
            originalOrder,
          }
          originalOrder += 1
          return entry
        }))
        .sort((left, right) => left.order - right.order || left.originalOrder - right.originalOrder)
      const nextOverviewOrderKeys = []
      if (['submodule', 'uat-submodule'].includes(bulkEditScope)) {
        rows.forEach((row) => nextOverviewOrderKeys.push(
          `${normalizeEntityId(row.requirementId)}:${normalizeEntityId(row.testCaseId)}`,
        ))
      } else {
        const insertedRequirements = new Set()
        existingOverviewOrder.forEach(({ key, requirementKey }) => {
          const row = rowsBySourceCase.get(key)
          if (!row) {
            if (!editedSourceIds.has(requirementKey)) nextOverviewOrderKeys.push(key)
            return
          }
          if (insertedRequirements.has(requirementKey)) return
          insertedRequirements.add(requirementKey)
          ;(rowsBySourceRequirement.get(requirementKey) ?? []).forEach((sourceRow) => nextOverviewOrderKeys.push(
            `${normalizeEntityId(sourceRow.requirementId)}:${normalizeEntityId(sourceRow.testCaseId)}`,
          ))
        })
      }
      const overviewOrderByCase = new Map(nextOverviewOrderKeys.map((key, index) => [key, index]))
      const updatedCasesBySource = new Map()
      const caseIdChanges = new Map()
      rows.forEach((row) => {
        const sourceKey = `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`
        const sourceRequirement = requirementsById.get(normalizeEntityId(row.sourceRequirementId))
        const testCase = sourceRequirement?.testCases?.find((item) =>
          normalizeEntityId(item.id) === normalizeEntityId(row.sourceTestCaseId),
        )
        if (!testCase) return

        if (bulkEditScope === 'uat-submodule' && !row.sourceIsUatTestCase) {
          updatedCasesBySource.set(sourceKey, testCase)
          return
        }

        const updatedCase = {
          ...testCase,
          id: row.testCaseId,
          overviewOrder: overviewOrderByCase.get(`${normalizeEntityId(row.requirementId)}:${normalizeEntityId(row.testCaseId)}`) ?? testCase.overviewOrder,
          testCaseType: normalizeTestCaseType(row.testCaseType),
          isUatTestCase: Boolean(row.isUatTestCase),
          features: String(row.features ?? '').trim(),
          roles: String(row.roles ?? '').trim(),
          testPlatform: String(row.testPlatform ?? '').trim(),
          tags: String(row.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
          functional1: row.functional1.trim(),
          functional2: row.functional2.trim(),
          functionalTest3: row.functionalTest3.trim(),
          testScenario: row.testScenario.trim(),
          preConditions: row.preConditions.trim(),
          testInputData: row.testInputData.trim(),
          testSteps: row.testSteps.trim(),
          expectedResult: row.expectedResult.trim(),
          executionEnvironment: row.executionEnvironment.trim(),
          testPhase: row.testPhase || '',
          bugIdLink: row.bugIdLink.trim(),
          boardStatus: row.boardStatus || 'backlog',
        }
        updatedCasesBySource.set(sourceKey, updatedCase)
        if (normalizeEntityId(testCase.id) !== normalizeEntityId(row.testCaseId)) {
          caseIdChanges.set(normalizeEntityId(testCase.id), row.testCaseId)
        }
      })

      const removedScopeIds = editedSourceIds
      const removedTestCaseIds = originalRequirements.flatMap((requirement) =>
        removedScopeIds.has(normalizeEntityId(requirement.id))
          ? (requirement.testCases ?? [])
            .filter((testCase) => (
              !testCase.isUatOnly
              && !rowsBySourceCase.has(`${normalizeEntityId(requirement.id)}:${normalizeEntityId(testCase.id)}`)
            ))
            .map((testCase) => testCase.id)
          : [],
      )
      const targetRequirementDescription = (requirementKey, targetRows) => {
        const editedDescriptionRow = targetRows.find((row) =>
          String(row.requirementDescription ?? '').trim() !== String(row.sourceRequirementDescription ?? '').trim(),
        )
        const sameRequirementRow = targetRows.find((row) =>
          normalizeEntityId(row.sourceRequirementId) === requirementKey,
        )
        return (editedDescriptionRow ?? sameRequirementRow)?.requirementDescription?.trim()
      }
      const nextRequirements = originalRequirements.map((requirement) => {
        const requirementKey = normalizeEntityId(requirement.id)
        if (renamedSourceIds.has(requirementKey)) return null
        const targetRows = rowsByTargetRequirement.get(requirementKey)
        const isEditedSource = editedSourceIds.has(requirementKey)
        if (!targetRows && !isEditedSource) return requirement

        if (!targetRows) return {
          ...requirement,
          testCases: (requirement.testCases ?? []).filter((testCase) => testCase.isUatOnly),
        }

        const description = targetRequirementDescription(requirementKey, targetRows)
        const existingCases = isEditedSource
          ? (requirement.testCases ?? []).filter((testCase) => testCase.isUatOnly)
          : requirement.testCases ?? []
        return {
          ...requirement,
          ...(description !== undefined ? {
            title: description || requirement.id,
            description,
          } : {}),
          testCases: [
            ...existingCases,
            ...targetRows.map((row) => updatedCasesBySource.get(
              `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`,
            )).filter(Boolean),
          ],
        }
      }).filter(Boolean)

      rowsByTargetRequirement.forEach((targetRows, targetKey) => {
        if (requirementsById.has(targetKey)) return
        const renamedRequirement = renamedSourceByTarget.get(targetKey)
        const description = targetRows[0]?.requirementDescription?.trim()
          || renamedSourceByTarget.get(targetKey)?.description
          || renamedSourceByTarget.get(targetKey)?.title
          || ''
        const requirementId = targetRows[0].requirementId.trim()
        nextRequirements.push({
          ...(renamedRequirement ?? {
            title: description || `Requirement ${requirementId}`,
            owner: 'QA Lead',
            priority: 'Medium',
            status: 'Open',
            availableToTest: true,
          }),
          id: requirementId,
          title: description || renamedRequirement?.title || `Requirement ${requirementId}`,
          description,
          testCases: targetRows.map((row) => updatedCasesBySource.get(
            `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`,
          )).filter(Boolean),
        })
      })

      const removedTestCaseIdSet = new Set(removedTestCaseIds.map(normalizeEntityId))
      const currentUatRecords = getUatTestCaseRecords(selectedProject)
      const currentUatIdentities = new Set(currentUatRecords.map((entry) => [
        normalizeEntityId(entry.sourceModuleId),
        normalizeEntityId(entry.sourceSubModuleId),
        normalizeEntityId(entry.sourceRequirementId),
        normalizeEntityId(entry.sourceTestCaseId),
      ].join(':')))
      const newlyMarkedUatCases = rows.flatMap((row) => {
        if (!row.isUatTestCase || row.sourceIsUatTestCase) return []
        const sourceKey = `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`
        const testCase = updatedCasesBySource.get(sourceKey)
        const requirement = requirementsById.get(normalizeEntityId(row.sourceRequirementId))
        if (!testCase || !requirement) return []
        const identity = [
          normalizeEntityId(selectedModule.id),
          normalizeEntityId(selectedSubModuleId),
          normalizeEntityId(row.sourceRequirementId),
          normalizeEntityId(row.sourceTestCaseId),
        ].join(':')
        if (currentUatIdentities.has(identity)) return []
        currentUatIdentities.add(identity)
        return [{
          moduleId: selectedModule.id,
          subModuleId: selectedSubModuleId,
          sourceModuleId: selectedModule.id,
          sourceSubModuleId: selectedSubModuleId,
          sourceRequirementId: row.sourceRequirementId,
          sourceTestCaseId: row.sourceTestCaseId,
          requirement: {
            ...requirement,
            id: row.requirementId.trim(),
            title: row.requirementDescription.trim() || requirement.title || requirement.id,
            description: row.requirementDescription.trim() || requirement.description || '',
          },
          testCase: { ...testCase, isUatTestCase: true, isUatOnly: false },
        }]
      })
      const updatedProject = {
        ...selectedProject,
        ...(newlyMarkedUatCases.length ? {
          uatTestCases: [...currentUatRecords, ...newlyMarkedUatCases],
        } : {}),
        modules: selectedProject.modules.map((module) => updateModuleSubModule(module, selectedSubModuleId, (subModule) => ({
          ...subModule,
          requirements: nextRequirements,
        }))),
        testCycles: (selectedProject.testCycles ?? []).map((cycle) => ({
          ...cycle,
          testCaseIds: (cycle.testCaseIds ?? [])
            .filter((id) => !removedTestCaseIdSet.has(normalizeEntityId(id)))
            .map((id) => caseIdChanges.get(normalizeEntityId(id)) ?? id),
          executions: (cycle.executions ?? [])
            .filter((execution) => !removedTestCaseIdSet.has(normalizeEntityId(execution.testCaseId)))
            .map((execution) => ({
              ...execution,
              testCaseId: caseIdChanges.get(normalizeEntityId(execution.testCaseId)) ?? execution.testCaseId,
            })),
        })),
      }
      setProjects((current) => current.map((project) => (project.id === selectedProject.id ? updatedProject : project)))
      const canSaveAsTargetedCaseEdits = removedTestCaseIds.length === 0
        && caseIdChanges.size === 0
        && newlyMarkedUatCases.length === 0
        && rows.every((row) => (
          normalizeEntityId(row.sourceRequirementId) === normalizeEntityId(row.requirementId)
          && normalizeEntityId(row.sourceTestCaseId) === normalizeEntityId(row.testCaseId)
          && row.requirementDescription.trim() === String(row.sourceRequirementDescription ?? '').trim()
        ))
      if (canSaveAsTargetedCaseEdits) {
        for (const row of rows) {
          const updatedTestCase = updatedCasesBySource.get(
            `${normalizeEntityId(row.sourceRequirementId)}:${normalizeEntityId(row.sourceTestCaseId)}`,
          )
          if (!updatedTestCase) continue
          const saved = await persistTestCaseUpdate(
            selectedProject,
            row.sourceRequirementId,
            row.sourceTestCaseId,
            updatedTestCase,
            `Test case updated: ${row.sourceTestCaseId}`,
          )
          if (!saved) {
            setBulkSaveStatus('error')
            return
          }
        }
      } else {
        const saved = await persistProject(
          updatedProject,
          'update',
          removedTestCaseIds.length ? 'Test cases deleted and saved' : `${rows.length} test cases updated`,
          'testcase',
        )
        if (!saved) {
          setBulkSaveStatus('error')
          return
        }
      }
      markBulkSaveSucceeded()
      const selectedCaseId = caseIdChanges.get(normalizeEntityId(selectedTestCaseId))
      if (selectedCaseId) setSelectedTestCaseId(selectedCaseId)
      if (bulkEditScope === 'requirement' && rows[0]?.requirementId) setSelectedRequirementId(rows[0].requirementId)
      initialBulkRowsRef.current = bulkRows.map((row) => ({ ...row }))
      setBulkEditUndoStack([])
      bulkUndoGroupRef.current = ''
      setSelectedBulkRows([])
      setIsBulkRemoveMode(false)
      if (removedRowsAreBeingSaved) closeBulkEditor()
      return
    }

    const existingRequirements = selectedSubModule?.requirements ?? selectedModule?.requirements ?? []
    const requirementId = selectedRequirement?.id ?? generateNextRequirementId(selectedModule, selectedSubModule, existingRequirements)
    const requirementTitle = selectedRequirement?.title || 'New Requirement'
    const requirementDescription = selectedRequirement?.description || 'Auto-created from direct TC entry.'

    const existingTestCases = new Map((selectedRequirement?.testCases ?? []).map((testCase) => [testCase.id, testCase]))
    const nextTestCases = rows.map((row) => ({
      id: row.testCaseId,
      testCaseType: normalizeTestCaseType(row.testCaseType),
      isUatTestCase: Boolean(row.isUatTestCase),
      isUatOnly: existingTestCases.get(row.sourceTestCaseId)?.isUatOnly ?? Boolean(isUatWorkspace && row.isUatTestCase),
      tags: String(row.tags ?? '').split(',').map((tag) => tag.trim()).filter(Boolean),
      functional1: row.functional1.trim(),
      functional2: row.functional2.trim(),
      functionalTest3: row.functionalTest3.trim(),
      testScenario: row.testScenario.trim(),
      preConditions: row.preConditions.trim(),
      testInputData: row.testInputData.trim(),
      testSteps: row.testSteps.trim(),
      expectedResult: row.expectedResult.trim(),
      tester1: row.tester1 || 'Not Run',
      executionEnvironment: row.executionEnvironment.trim(),
      testPhase: row.testPhase || existingTestCases.get(row.sourceTestCaseId)?.testPhase || '',
      bugIdLink: row.bugIdLink.trim(),
      executedOn: existingTestCases.get(row.sourceTestCaseId)?.executedOn || '',
      executedBy: existingTestCases.get(row.sourceTestCaseId)?.executedBy || '',
      executionHistory: existingTestCases.get(row.sourceTestCaseId)?.executionHistory || [],
      boardStatus: row.boardStatus || existingTestCases.get(row.sourceTestCaseId)?.boardStatus || (row.tester1 === 'Pass' ? 'done' : row.tester1 === 'Not Run' ? 'backlog' : 'in-progress'),
    }))

    const requirement = {
      id: requirementId,
      title: requirementTitle,
      description: requirementDescription,
      owner: 'QA Lead',
      priority: 'Medium',
      status: 'Open',
      availableToTest: true,
      testCases: selectedRequirement ? selectedRequirement.testCases.concat(nextTestCases) : nextTestCases,
    }

    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) =>
        moduleItem.id === selectedModule.id
          ? updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
              ...subModule,
              requirements: selectedRequirement
                ? subModule.requirements.map((requirementItem) =>
                    requirementItem.id === selectedRequirement.id
                      ? { ...requirementItem, testCases: requirement.testCases }
                      : requirementItem,
                  )
                : [...subModule.requirements, requirement],
            }))
          : moduleItem,
      ),
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    const saved = await persistProject(nextProject, 'update', `${nextTestCases.length} test cases saved for ${requirementId}`, 'testcase')
    if (!saved) {
      setBulkSaveStatus('error')
      return
    }
    markBulkSaveSucceeded()
    setSelectedRequirementId(requirementId)
    setSelectedTestCaseId(nextTestCases[0]?.id || '')
    setBulkRows([createBulkTestCaseRow()])
    initialBulkRowsRef.current = [createBulkTestCaseRow()]
    setBulkImportError('')
    setBulkImportPreviewVisible(false)
    setSelectedBulkRows([])
  }

  const handleStatusChange = (testCaseId, value) => {
    const currentTestCase = selectedRequirement?.testCases.find((testCase) => testCase.id === testCaseId)
    if (!currentTestCase || currentTestCase.tester1 === value) return

    if ((value === 'Pass' || value === 'Fail') && (!currentTestCase.executionEnvironment || !currentTestCase.testPhase)) {
      alert('Please select the test environment and test phase before marking Pass or Fail.')
      return
    }

    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirementItem) => ({
          ...requirementItem,
          testCases: requirementItem.testCases.map((testCase) =>
            testCase.id === testCaseId
              ? {
                  ...testCase,
                  tester1: value,
                  executedOn: new Date().toISOString().slice(0, 10),
                  executedBy: user.username || user.name,
                  executionHistory: [
                    ...(testCase.executionHistory || []),
                    {
                      status: value,
                      executedOn: new Date().toISOString(),
                      executedBy: user.username || user.name,
                    },
                  ],
                }
              : testCase,
          ),
        })),
      }))),
    }

    setProjects((current) =>
      current.map((project) => (project.id === selectedProject.id ? nextProject : project)),
    )
    void persistExecutionProject(nextProject, `Execution status updated for ${testCaseId}: ${value}`)
  }

  const handleExecutionFieldChange = (testCaseId, field, value) => {
    const currentTestCase = selectedRequirement?.testCases.find((testCase) => testCase.id === testCaseId)
    if (!currentTestCase || currentTestCase[field] === value) return

    const changedAt = new Date().toISOString()
    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirementItem) => ({
          ...requirementItem,
          testCases: requirementItem.testCases.map((testCase) =>
            testCase.id === testCaseId
              ? {
                  ...testCase,
                  [field]: value,
                  executedOn: changedAt.slice(0, 10),
                  executedBy: user.username || user.name,
                  executionHistory: [
                    ...(testCase.executionHistory || []),
                    {
                      status: testCase.tester1 || 'Not Run',
                      field,
                      onBuildChange,
                      environment,
                      onEnvironmentChange,
                      executedOn: changedAt,
                      executedBy: user.username || user.name,
                    },
                  ],
                }
              : testCase,
          ),
        })),
      }))),
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    void persistExecutionProject(nextProject, `Execution ${field} updated for ${testCaseId}`)
  }

  const handleTestCaseDelete = (testCaseId) => {
    if (!canDeleteTestCases || !selectedProject || !selectedModule || !selectedRequirement) return
    setDeleteConfirmation({ type: 'testcase', id: testCaseId, title: 'Delete test case?', message: 'This will permanently remove the test case and its execution history.' })
  }

  const openTestCaseDetails = (testCaseId) => {
    const entry = projectTestCaseEntries.find(({ requirement, testCase }) => (
      requirement.id === selectedRequirement?.id && testCase.id === testCaseId
    )) ?? projectTestCaseEntries.find(({ testCase }) => testCase.id === testCaseId)
    if (!entry) return

    setIsBulkEditing(false)
    setExecutionSaveStatus('saved')
    setIsExecutionExpanded(true)
    setSelectedModuleId(entry.module.id)
    setSelectedSubModuleId(entry.subModule.id)
    setSelectedRequirementId(entry.requirement.id)
    setSelectedTestCaseId(entry.testCase.id)
  }

  const discardTestCaseExecutionDrafts = (testCaseId) => {
    if (!selectedProject || !testCaseId) return
    const executionModes = ['phases', 'uat']
    const evidenceDraftKeys = executionModes.map((mode) => (
      getExecutionEvidenceDraftKey(user.username, selectedProject.id, testCaseId, mode)
    ))
    setExecutionEvidenceDrafts((current) => {
      const next = { ...current }
      evidenceDraftKeys.forEach((key) => delete next[key])
      return next
    })

    try {
      executionModes.forEach((mode) => {
        window.sessionStorage.removeItem(`testtracker-phase-selection:${selectedProject.id}:${testCaseId}:${mode}`)
      })
      const failureDraftPrefix = `testtracker-failure-draft:${encodeURIComponent(user.username)}:${encodeURIComponent(selectedProject.id)}:${encodeURIComponent(testCaseId)}:`
      const failureDraftKeys = []
      for (let index = 0; index < window.sessionStorage.length; index += 1) {
        const key = window.sessionStorage.key(index)
        if (key?.startsWith(failureDraftPrefix)) failureDraftKeys.push(key)
      }
      failureDraftKeys.forEach((key) => window.sessionStorage.removeItem(key))
    } catch (error) {
      console.warn('Unsaved execution drafts could not be cleared:', error)
    }
  }

  const closeTestCaseDetails = async () => {
    const executionMode = isUatWorkspace ? 'uat' : 'phases'
    const draftKey = getExecutionEvidenceDraftKey(user.username, selectedProject?.id, selectedTestCaseId, executionMode)
    const evidenceDraft = executionEvidenceDrafts[draftKey]
    const hasPendingEvidenceChanges =
      Object.values(evidenceDraft?.pendingEvidenceByPhase ?? {}).some((files) => files.length > 0) ||
      Object.values(evidenceDraft?.pendingEvidenceRemovalIdsByPhase ?? {}).some((ids) => ids.length > 0)
    if (executionUnsavedByCase[draftKey] || hasPendingEvidenceChanges) {
      const shouldDiscard = await confirmAppDialog(
        'You have unsaved execution changes. Stay to keep editing, or discard them and close this panel.',
        { cancelLabel: 'Stay and keep editing', confirmLabel: 'Discard changes', focusCancel: true },
      )
      if (!shouldDiscard) return false
    }

    discardTestCaseExecutionDrafts(selectedTestCaseId)
    const executionModes = ['phases', 'uat']
    executionModes.forEach((mode) => {
      reportExecutionUnsavedChanges(
        getExecutionEvidenceDraftKey(user.username, selectedProject?.id, selectedTestCaseId, mode),
        false,
      )
    })
    setSelectedTestCaseId('')
    setIsExecutionExpanded(false)
    const focusTarget = testcaseDetailReturnFocusRef.current
    testcaseDetailReturnFocusRef.current = null
    window.requestAnimationFrame(() => {
      if (focusTarget?.isConnected) focusTarget.focus()
    })
    return true
  }
  closeTestCaseDetailsRef.current = closeTestCaseDetails

  useEffect(() => {
    if (!selectedTestCase) return undefined
    const panel = testcaseDetailPanelRef.current
    if (!panel) return undefined

    const activeElement = document.activeElement
    if (
      activeElement instanceof HTMLElement &&
      activeElement !== document.body &&
      !panel.contains(activeElement)
    ) {
      testcaseDetailReturnFocusRef.current = activeElement
    }

    const focusableSelector = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      '[tabindex]:not([tabindex="-1"])',
    ].join(',')
    const focusFirstControl = () => {
      const firstControl = panel.querySelector(focusableSelector)
      if (firstControl instanceof HTMLElement) firstControl.focus()
      else panel.focus()
    }
    const focusFrame = window.requestAnimationFrame(focusFirstControl)
    const trapPanelKeyboard = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        void closeTestCaseDetailsRef.current?.()
        return
      }
      if (event.key !== 'Tab') return

      const controls = [...panel.querySelectorAll(focusableSelector)]
        .filter((control) => control instanceof HTMLElement && control.offsetParent !== null)
      if (!controls.length) {
        event.preventDefault()
        panel.focus()
        return
      }
      const firstControl = controls[0]
      const lastControl = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === firstControl) {
        event.preventDefault()
        lastControl.focus()
      } else if (!event.shiftKey && document.activeElement === lastControl) {
        event.preventDefault()
        firstControl.focus()
      }
    }
    panel.addEventListener('keydown', trapPanelKeyboard)
    return () => {
      window.cancelAnimationFrame(focusFrame)
      panel.removeEventListener('keydown', trapPanelKeyboard)
    }
  }, [selectedTestCase?.id])

  const openExecutionViewForRequirement = (requirementId, fallbackTestCaseId, phaseOverride = null) => {
    const uatEntry = isUatWorkspace
      ? uatCaseEntries.find(({ requirement, testCase }) => (
        requirement.id === requirementId && testCase.id === fallbackTestCaseId
      ))
      : null
    const projectEntry = projectTestCaseEntries.find(({ requirement, testCase }) => (
      requirement.id === requirementId
      && testCase.id === fallbackTestCaseId
      && (isUatWorkspace || !testCase.isUatOnly)
    ))
    const entry = uatEntry ?? projectEntry
    if (!entry) return

    setSelectedModuleId(entry.module.id)
    setSelectedSubModuleId(entry.subModule.id)
    setSelectedRequirementId(entry.requirement.id)
    setSelectedTestCaseId(entry.testCase.id)
    setExecutionPhaseOverride(phaseOverride
      ? {
          testCaseId: fallbackTestCaseId,
          phase: phaseOverride.phase,
          environment: phaseOverride.environment || '',
        }
      : null)
    if (uatEntry) {
      setUatExecutionSaveStatus('saved')
    } else {
      setExecutionSaveStatus('saved')
    }
    setIsExecutionExpanded(true)
    setIsBulkEditing(false)
    setShowRequirementTestCases(false)
    // Stays on the current page (e.g. module view) - execution modal renders as an overlay.
  }

  const openRegressionFollowUp = (source) => {
    if (!hasFeaturePermission('regression_runs', 'create_run') || !hasFeaturePermission('regression_runs', 'view')) return
    setRegressionPromptSource(source)
    setSelectedTestCaseId('')
    setSelectedRetestContext(null)
    setIsExecutionExpanded(false)
    setActiveView('regression')
  }

  const updateRequirementTestCaseField = async (requirementId, testCaseId, field, value, phaseOverride, environmentOverride, retrySave = false, executionDetails = {}) => {
    if (!selectedProject) return false

    const currentEntry = getProjectTestCases(selectedProject).find((entry) =>
      entry.requirement.id === requirementId && entry.testCase.id === testCaseId,
    )
    const currentTestCase = currentEntry?.testCase
    if (field === 'tester1' && value === 'Not Run') {
      const phase = phaseOverride || currentTestCase?.testPhase || 'Phase 1'
      const environment = environmentOverride ?? (currentTestCase ? getPhaseEnvironment(currentTestCase, phase) : '')
      if (!currentTestCase || !getPhaseResult(currentTestCase, phase, environment)) return false
    }

    const executionPhase = phaseOverride || currentTestCase?.testPhase || 'Phase 1'
    const executionEnvironment = environmentOverride ?? (currentTestCase ? getPhaseEnvironment(currentTestCase, executionPhase) : '')
    const previousResult = currentTestCase
      ? getPhaseResult(currentTestCase, executionPhase, executionEnvironment)
      : null
    const shouldOfferRegression = field === 'tester1' && value === 'Pass' &&
      (previousResult?.status === 'Fail' || previousResult?.retestStatus === 'Ready to Retest') &&
      Boolean(currentEntry)
    const regressionSource = shouldOfferRegression ? {
      testCaseId,
      requirementId,
      moduleId: currentEntry.module.id,
      moduleName: currentEntry.module.name,
      requirementName: currentEntry.requirement.title || currentEntry.requirement.description || requirementId,
      phase: executionPhase,
      environment: executionEnvironment,
      issueUrl: previousResult.retestIssueUrl || previousResult.bugIdLink || '',
    } : null

    if (retrySave && field === 'tester1' && selectedTestCase?.id === testCaseId && selectedRequirement?.id === requirementId) {
      const phase = phaseOverride || selectedTestCase.testPhase || 'Phase 1'
      const environment = environmentOverride ?? getPhaseEnvironment(selectedTestCase, phase)
      const savedResult = getPhaseResult(selectedTestCase, phase, environment)
      if (savedResult?.status === value) {
        const saved = await persistExecutionProject(selectedProject, `Result updated for ${testCaseId}`)
        if (saved && regressionSource) openRegressionFollowUp(regressionSource)
        return saved
      }
    }

    const changedAt = new Date().toISOString()
    const nextProject = mapProjectTestCases(selectedProject, (testCase, requirement) => {
      if (requirement.id !== requirementId || testCase.id !== testCaseId) return testCase
      if (field !== 'tester1') {
        return testCase[field] === value ? testCase : { ...testCase, [field]: value }
      }

      const phase = phaseOverride || testCase.testPhase || 'Phase 1'
      const phaseEnvironment = environmentOverride ?? getPhaseEnvironment(testCase, phase)
      const isFailure = value === 'Fail' || value === 'Blocked'
      const previousResult = getPhaseResult(testCase, phase, phaseEnvironment)
      const isRetest = ['Ready to Retest', 'Rerun Pass', 'Retest Passed'].includes(previousResult?.retestStatus) ||
        previousResult?.status === 'Fail'
      const retestDetails = isRetest
        ? {
            ...(value !== 'Not Run' ? {
              retestStatus: value === 'Pass'
                ? 'Rerun Pass'
                : value === 'Fail' ? 'Retest Failed' : 'Retest Blocked',
            } : {}),
            ...(previousResult.retestReadyAt ? { retestReadyAt: previousResult.retestReadyAt } : {}),
            retestIssueUrl: previousResult.retestIssueUrl || previousResult.bugIdLink || '',
          }
        : previousResult?.retestStatus
          ? {
              retestStatus: previousResult.retestStatus,
              retestReadyAt: previousResult.retestReadyAt,
              retestIssueUrl: previousResult.retestIssueUrl,
            }
          : {}
      const failureDetails = {
        failureComment: isFailure ? String(executionDetails.failureComment ?? testCase.failureComment ?? '') : '',
        bugIdLink: isFailure ? String(executionDetails.bugIdLink ?? testCase.bugIdLink ?? '').trim() : '',
        evidenceAttachments: executionDetails.evidenceAttachments
          ?? previousResult?.evidenceAttachments
          ?? [],
      }
      const entry = {
        status: value,
        executedOn: value === 'Not Run' ? '' : changedAt,
        executedBy: value === 'Not Run' ? '' : user.username || user.name,
        updatedOn: changedAt,
        updatedBy: user.name || user.username,
        environment: phaseEnvironment,
        ...retestDetails,
        ...failureDetails,
      }
      const currentPhaseResults = Object.fromEntries(
        getPhaseResultEntries(testCase, phase).map((result) => [result.environment || '', result]),
      )
      const executionHistory = Array.isArray(testCase.executionHistory) ? testCase.executionHistory : []
      const removedEvidenceIds = (previousResult?.evidenceAttachments ?? [])
        .filter((attachment) => attachment.mimeType?.startsWith('image/'))
        .filter((attachment) => !(failureDetails.evidenceAttachments ?? []).some((next) => next.id === attachment.id))
        .map((attachment) => attachment.id)
      const hasPreviousEvidenceInHistory = removedEvidenceIds.length > 0 && executionHistory.some((historyEntry) => (
        historyEntry.phase === phase &&
        (historyEntry.environment || '') === phaseEnvironment &&
        historyEntry.status === previousResult.status &&
        removedEvidenceIds.every((evidenceId) => (
          historyEntry.evidenceAttachments ?? []
        ).some((attachment) => attachment.id === evidenceId))
      ))
      const archivedPreviousResult = removedEvidenceIds.length > 0 &&
        !hasPreviousEvidenceInHistory && previousResult?.status
        ? [{
            ...previousResult,
            phase,
            field: phase,
            environment: phaseEnvironment,
          }]
        : []
      return {
        ...testCase,
        ...(testCase.retestStatus ? { retestStatus: retestDetails.retestStatus || '' } : {}),
        ...(isFailure ? failureDetails : {}),
        tester1: value,
        testPhase: phase,
        executionEnvironment: phaseEnvironment,
        phaseResults: {
          ...(testCase.phaseResults || {}),
          [phase]: { ...currentPhaseResults, [phaseEnvironment || '']: entry },
        },
        executedOn: value === 'Not Run' ? '' : changedAt.slice(0, 10),
        executedBy: value === 'Not Run' ? '' : user.username || user.name,
        executionHistory: [
          ...executionHistory,
          ...archivedPreviousResult,
          {
            status: value,
            phase,
            field: phase,
            environment: phaseEnvironment,
            ...retestDetails,
            ...failureDetails,
            executedOn: changedAt,
            executedBy: user.username || user.name,
          },
        ],
      }
    })

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    const saved = await persistExecutionProject(
      nextProject,
      field === 'tester1' ? `Result updated for ${testCaseId}` : `${field} updated for ${testCaseId}`,
    )
    if (saved && regressionSource) openRegressionFollowUp(regressionSource)
    return saved
  }

  const updateExecutionCase = (testCaseId, patch, detail, phase, environment) => {
    if (!selectedProject || !selectedSubModuleId) return Promise.resolve(false)
    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirement) => ({
          ...requirement,
          testCases: (requirement.testCases ?? []).map((testCase) => {
            if (testCase.id !== testCaseId) return testCase
            const updatedTestCase = { ...testCase, ...patch }
            if (!phase || !environment || !getPhaseResult(testCase, phase, environment)) return updatedTestCase

            const currentPhaseResults = Object.fromEntries(
              getPhaseResultEntries(testCase, phase).map((result) => [result.environment || '', result]),
            )
            return {
              ...updatedTestCase,
              phaseResults: {
                ...(testCase.phaseResults || {}),
                [phase]: {
                  ...currentPhaseResults,
                  [environment]: { ...currentPhaseResults[environment], ...patch },
                },
              },
            }
          }),
        })),
      }))),
    }
    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    return persistExecutionProject(nextProject, `${detail} updated for ${testCaseId}`)
  }

  const handleExecutionCommentChange = (testCaseId, value, phase, environment) => updateExecutionCase(testCaseId, { failureComment: value }, 'Failure comment', phase, environment)
  const handleExecutionBugChange = (testCaseId, value, phase, environment) => updateExecutionCase(testCaseId, { bugIdLink: value }, 'Bug link', phase, environment)
  const handleCasePhaseUpdate = (phase, environment, result, retrySave, executionDetails) => {
    if (!selectedRequirement || !selectedTestCase) return Promise.resolve(false)
    return updateRequirementTestCaseField(selectedRequirement.id, selectedTestCase.id, 'tester1', result, phase, environment, retrySave, executionDetails)
  }

  const saveRegressionRun = async (run) => {
    if (!hasFeaturePermission('regression_runs', 'create_run') || !selectedProject) return false
    const nextProject = {
      ...selectedProject,
      regressionRuns: [...(Array.isArray(selectedProject.regressionRuns) ? selectedProject.regressionRuns : []), run],
    }
    const saved = await persistProject(nextProject, 'create', `Regression run created: ${run.name}`, 'regression-run')
    if (saved) {
      setProjects((current) => current.map((project) => project.id === selectedProject.id
        ? saveActiveBoardToProject({
          ...project,
          ...nextProject,
          boards: project.boards,
          _revision: project._revision,
        })
        : project))
    }
    return saved
  }

  const updateRegressionRun = async (run) => {
    const existingRuns = Array.isArray(selectedProject?.regressionRuns) ? selectedProject.regressionRuns : []
    const previousRun = existingRuns.find((item) => item.id === run.id)
    if (!selectedProject || !previousRun) return false
    const omitRunResultFields = (value) => Object.fromEntries(Object.entries(value)
      .filter(([field]) => ![
        'executed', 'status', 'executedAt', 'executedBy',
        'resultUpdatedAt', 'resultUpdatedBy', 'updatedAt', 'updatedBy',
      ].includes(field)))
    const runStructure = (candidate) => ({
      ...Object.fromEntries(Object.entries(candidate).filter(([field]) => !['cases', 'updatedAt', 'updatedBy'].includes(field))),
      cases: (candidate.cases || []).map(omitRunResultFields),
    })
    const runResults = (item) => (item.cases || []).map((testCase) => ({
      key: testCase.key,
      executed: testCase.executed,
      status: testCase.status,
      executedAt: testCase.executedAt,
      executedBy: testCase.executedBy,
      updatedAt: testCase.updatedAt,
      updatedBy: testCase.updatedBy,
      resultUpdatedAt: testCase.resultUpdatedAt,
      resultUpdatedBy: testCase.resultUpdatedBy,
    }))
    const structureChanged = JSON.stringify(runStructure(previousRun)) !== JSON.stringify(runStructure(run))
    const resultsChanged = JSON.stringify(runResults(previousRun)) !== JSON.stringify(runResults(run))
    if (structureChanged && !hasFeaturePermission('regression_runs', 'edit_run')) return false
    if (resultsChanged && !hasFeaturePermission('regression_runs', 'execute')) return false
    const nextProject = {
      ...selectedProject,
      regressionRuns: existingRuns.map((item) => item.id === run.id ? run : item),
    }
    const saved = await persistProject(nextProject, 'update', `Regression run updated: ${run.name}`, 'regression-run')
    if (saved) {
      setProjects((current) => current.map((project) => project.id === selectedProject.id
        ? saveActiveBoardToProject({
          ...project,
          ...nextProject,
          boards: project.boards,
          _revision: project._revision,
        })
        : project))
    }
    return saved
  }

  const deleteRegressionRun = async (runId) => {
    if (!hasFeaturePermission('regression_runs', 'delete_run') || !selectedProject) return false
    const existingRuns = Array.isArray(selectedProject.regressionRuns) ? selectedProject.regressionRuns : []
    if (!existingRuns.some((run) => run.id === runId)) return false
    const nextProject = {
      ...selectedProject,
      regressionRuns: existingRuns.filter((run) => run.id !== runId),
    }
    const saved = await persistProject(nextProject, 'delete', `Regression run deleted: ${runId}`, 'regression-run')
    if (saved) {
      setProjects((current) => current.map((project) => project.id === selectedProject.id
        ? saveActiveBoardToProject({
          ...project,
          ...nextProject,
          boards: project.boards,
          _revision: project._revision,
        })
        : project))
    }
    return saved
  }

  const updateUatTestCase = (requirementId, testCaseId, updater, detail) => {
    if (!canExecuteTests || !selectedProject) return Promise.resolve(false)

    let found = false
    const uatTestCases = getUatTestCaseRecords(selectedProject).map((entry) => {
      if (entry.requirement.id !== requirementId || entry.testCase.id !== testCaseId) return entry
      found = true
      return { ...entry, testCase: updater(entry.testCase) }
    })
    if (!found) return Promise.resolve(false)

    const nextProject = { ...selectedProject, uatTestCases }
    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    return persistUatExecutionProject(nextProject, detail)
  }

  const handleUatExecutionUpdate = (requirementId, testCaseId, result, executionDetails = {}) => {
    const changedAt = new Date().toISOString()
    const actor = user.name || user.username
    const executionActor = user.username || user.name
    const isFailure = result === 'Fail' || result === 'Blocked'
    const previousResult = getUatExecutionResult(
      uatCaseEntries.find((entry) => (
        entry.requirement.id === requirementId && entry.testCase.id === testCaseId
      ))?.testCase,
    )
    const retestDetails = previousResult?.retestStatus === 'Ready to Retest'
      ? {
          retestStatus: result === 'Pass'
            ? 'Retest Passed'
            : result === 'Fail' ? 'Retest Failed' : 'Retest Blocked',
          retestReadyAt: previousResult.retestReadyAt,
          retestIssueUrl: previousResult.retestIssueUrl,
        }
      : previousResult?.retestStatus
        ? {
            retestStatus: previousResult.retestStatus,
            retestReadyAt: previousResult.retestReadyAt,
            retestIssueUrl: previousResult.retestIssueUrl,
          }
        : {}
    const entry = {
      status: result,
      phase: 'UAT',
      environment: 'UAT',
      executedOn: result === 'Not Run' ? '' : changedAt,
      executedBy: result === 'Not Run' ? '' : executionActor,
      updatedOn: changedAt,
      updatedBy: actor,
      ...retestDetails,
      failureComment: isFailure ? String(executionDetails.failureComment ?? '').trim() : '',
      bugIdLink: isFailure ? String(executionDetails.bugIdLink ?? '').trim() : '',
      evidenceAttachments: executionDetails.evidenceAttachments
        ?? previousResult?.evidenceAttachments
        ?? [],
    }
    return updateUatTestCase(requirementId, testCaseId, (testCase) => {
      const history = Array.isArray(testCase.uatExecutionHistory) ? testCase.uatExecutionHistory : []
      const removedEvidenceIds = (previousResult?.evidenceAttachments ?? [])
        .filter((attachment) => attachment.mimeType?.startsWith('image/'))
        .filter((attachment) => !(entry.evidenceAttachments ?? []).some((next) => next.id === attachment.id))
        .map((attachment) => attachment.id)
      const hasPreviousEvidenceInHistory = removedEvidenceIds.length > 0 && history.some((historyEntry) => (
        historyEntry.status === previousResult.status &&
        removedEvidenceIds.every((evidenceId) => (
          historyEntry.evidenceAttachments ?? []
        ).some((attachment) => attachment.id === evidenceId))
      ))
      const archivedPreviousResult = removedEvidenceIds.length > 0 &&
        !hasPreviousEvidenceInHistory && previousResult?.status
        ? [previousResult]
        : []
      return {
        ...testCase,
        uatResult: entry,
        uatExecutionHistory: [
          ...history,
          ...archivedPreviousResult,
          entry,
        ],
      }
    }, `UAT result updated for ${testCaseId}`)
  }

  const handleUatExecutionDetailsChange = (requirementId, testCaseId, patch) => {
    const changedAt = new Date().toISOString()
    return updateUatTestCase(requirementId, testCaseId, (testCase) => {
      const currentResult = getUatExecutionResult(testCase)
      if (!currentResult) return testCase
      return {
        ...testCase,
        uatResult: {
          ...currentResult,
          ...patch,
          updatedOn: changedAt,
          updatedBy: user.name || user.username,
        },
      }
    }, `UAT execution details updated for ${testCaseId}`)
  }

  const toggleRowEditMode = () => {
    setIsRowEditMode((current) => !current)
    setSelectedRowIds([])
  }

  const toggleRowSelection = (requirementId) => {
    setSelectedRowIds((current) => current.includes(requirementId)
      ? current.filter((id) => id !== requirementId)
      : [...current, requirementId])
  }

  const deleteRequirementTestCase = (requirementId, testCaseId) => {
    if (!canDeleteTestCases || !selectedProject) return

    const nextProject = removeTestCaseFromProject(selectedProject, testCaseId)

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'delete', `Test case deleted: ${testCaseId}`, 'testcase')
    if (selectedTestCaseId === testCaseId) setSelectedTestCaseId('')
    if (selectedRequirement?.id === requirementId && selectedRequirement.testCases.length === 1) setSelectedRequirementId('')
    setSelectedRowIds((current) => current.filter((id) => id !== requirementId))
  }

  const deleteSelectedRows = async () => {
    if (!canDeleteTestCases || !selectedRowIds.length || !selectedProject || !selectedSubModuleId) return
    if (!await confirmAppDialog(
      'Delete and save the selected test cases? This cannot be undone.',
      { confirmLabel: 'Delete & Save' },
    )) return

    const idsToDelete = new Set(selectedRowIds)
    const primaryIdByRequirement = new Map(overviewTestCases.map(({ requirement }) => [requirement.id, requirement.testCases?.[0]?.id]))

    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirementItem) => {
          if (!idsToDelete.has(requirementItem.id)) return requirementItem
          const targetTestCaseId = primaryIdByRequirement.get(requirementItem.id)
          return { ...requirementItem, testCases: requirementItem.testCases.filter((testCase) => testCase.id !== targetTestCaseId) }
        }),
      }))),
    }

    setProjects((current) => current.map((project) => (project.id === selectedProject.id ? nextProject : project)))
    persistProject(nextProject, 'delete', 'Selected test cases deleted', 'testcase')
    setSelectedRowIds([])
    setIsBulkRemoveMode(false)
  }

  const removeSelectedBulkRowsFromEditor = async () => {
    if ((bulkMode === 'edit' && !canDeleteTestCases) || !selectedBulkRows.length) return
    await removeBulkEditorRows(selectedBulkRows)
  }

  const clearHierarchySelection = (event) => {
    if (event.target !== event.currentTarget) return
    setSelectedSubModuleId('')
    setSelectedRequirementId('')
    setSelectedTestCaseId('')
    setOpenHierarchyMenuId('')
  }

  const handleBoardStatusChange = (testCaseId, nextStatus) => {
    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((moduleItem) => updateModuleSubModule(moduleItem, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirementItem) => ({
          ...requirementItem,
          testCases: requirementItem.testCases.map((testCase) =>
            testCase.id === testCaseId ? { ...testCase, boardStatus: nextStatus } : testCase,
          ),
        })),
      }))),
    }

    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    void persistExecutionProject(nextProject, `Board status updated for ${testCaseId}: ${nextStatus}`)
  }

  const handleCreateTestCycle = (event) => {
    event.preventDefault()
    if (!canManageTestwork || !selectedProject) return

    const name = newTestCycleForm.name.trim()
    const selectedEntries = projectTestCaseEntries.filter((entry) => selectedCycleCaseIds.includes(entry.testCase.id))
    const cycleEntries = newTestCycleForm.regressionOnly
      ? selectedEntries.filter((entry) => entry.testCase.regressionCandidate)
      : selectedEntries

    if (!name || !cycleEntries.length) {
      alert('Enter a cycle name and select at least one test case.')
      return
    }

    const cycleBase = {
      id: `cycle-${Date.now()}`,
      name,
      build: newTestCycleForm.build.trim(),
      environment: newTestCycleForm.environment,
      createdAt: new Date().toISOString(),
      createdBy: user.name || user.username,
      testCaseIds: cycleEntries.map((entry) => entry.testCase.id),
      executions: [],
    }
    const cycle = {
      ...cycleBase,
      executions: cycleEntries.map((entry) => createTestCycleExecution(entry, cycleBase, user)),
    }
    const nextProject = { ...selectedProject, testCycles: [...(selectedProject.testCycles ?? []), cycle] }

    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    persistProject(nextProject, 'create', `Test cycle created: ${name} (${cycleEntries.length} cases)`, 'testcycle')
    setSelectedTestCycleId(cycle.id)
    setNewTestCycleForm({ name: '', build: '', environment: 'QA', caseSearch: '', regressionOnly: false })
    setSelectedCycleCaseIds([])
    setShowTestCycleForm(false)
  }

  const updateTestCycleExecution = (cycleId, executionId, updater, details) => {
    if (!canExecuteTests || !selectedProject) return

    const nextProject = {
      ...selectedProject,
      testCycles: (selectedProject.testCycles ?? []).map((cycle) => cycle.id !== cycleId
        ? cycle
        : {
            ...cycle,
            executions: (cycle.executions ?? []).map((execution) => execution.id === executionId ? updater(execution) : execution),
          }),
    }
    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    return persistProject(nextProject, 'update', details, 'testcycle')
  }

  const handleTestCycleExecutionFieldChange = (cycleId, executionId, field, value) => {
    updateTestCycleExecution(cycleId, executionId, (execution) => ({
      ...execution,
      [field]: value,
      ...(field === 'status' ? {
        executedAt: new Date().toISOString(),
        executedBy: user.username || user.name,
      } : {}),
    }), `Cycle execution ${field} updated for ${executionId}`)
  }

  const handleTestCycleStepChange = (cycleId, executionId, stepIndex, field, value) => {
    updateTestCycleExecution(cycleId, executionId, (execution) => ({
      ...execution,
      stepResults: (execution.stepResults ?? []).map((step, index) => index === stepIndex ? { ...step, [field]: value } : step),
    }), `Step ${stepIndex + 1} updated for execution ${executionId}`)
  }

  const handleAddTestCycleIteration = (cycle, execution) => {
    if (!canExecuteTests || !selectedProject) return
    const entry = projectTestCaseEntries.find((item) => item.testCase.id === execution.testCaseId)
    if (!entry) return

    const cycleExecutions = cycle.executions ?? []
    const iteration = cycleExecutions.filter((item) => item.testCaseId === execution.testCaseId).length + 1
    const nextExecution = createTestCycleExecution(entry, cycle, user, iteration)
    const nextCycle = { ...cycle, executions: [...cycleExecutions, nextExecution] }
    const nextProject = {
      ...selectedProject,
      testCycles: (selectedProject.testCycles ?? []).map((item) => item.id === cycle.id ? nextCycle : item),
    }
    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    persistProject(nextProject, 'create', `Iteration ${iteration} added for ${execution.testCaseId} in ${cycle.name}`, 'testcycle')
  }

  // Keep the nested component type stable so App updates do not reset execution drafts.
  const testCaseExecutionPanelTypeRef = useRef(TestCaseExecutionPanel)
  const StableTestCaseExecutionPanel = testCaseExecutionPanelTypeRef.current

  const renderTestCaseExecutionPanel = () => (
    <StableTestCaseExecutionPanel
      key={`${selectedProject?.id}-${selectedTestCase.id}`}
      testCase={selectedTestCase}
      projectId={selectedProject?.id}
      projectName={selectedProject?.name || ''}
      gitLabProjectUrl={selectedProject?.gitLabProjectUrl || ''}
      draftUserKey={user.username}
      executionEvidenceDrafts={executionEvidenceDrafts}
      setExecutionEvidenceDrafts={setExecutionEvidenceDrafts}
      onUnsavedChangesChange={reportExecutionUnsavedChanges}
      savedExecutionFeedback={executionFeedback}
      onResultDraftChange={clearExecutionFeedback}
      onResultSaved={reportExecutionFeedback}
      requirementId={selectedRequirement?.id}
      requirementDescription={selectedRequirement?.description || selectedRequirement?.title || ''}
      showRequirementContext={!isImplicitRequirementWorkflow}
      workPackage={isFlatWorkflow ? '' : isAgileWorkflow ? `${selectedModule?.name || ''} / ${selectedSubModule?.name || ''}` : selectedModule?.name || ''}
      subModuleName={selectedSubModule?.name || ''}
      feature={selectedTestCase.features || ''}
      role={selectedTestCase.roles || ''}
      platform={selectedTestCase.testPlatform || ''}
      testCaseType={normalizeTestCaseType(selectedTestCase.testCaseType)}
      scenario={selectedTestCase.testScenario}
      preconditions={selectedTestCase.preConditions}
      inputData={selectedTestCase.testInputData}
      isExpanded={isExecutionExpanded}
      canManage={canExecuteTests}
      canDeleteEvidence={hasFeaturePermission(activeTestCaseFeature, 'execute')}
      onUpdatePhase={handleCasePhaseUpdate}
      onChangeFailureComment={(value) => handleExecutionCommentChange(selectedTestCase.id, value)}
      onChangeBugLink={(value, phase, environment) => handleExecutionBugChange(selectedTestCase.id, value, phase, environment)}
      saveStatus={executionSaveStatus}
      savedAt={executionSavedAtByCase[`${selectedProject?.id}:${selectedRequirement?.id}:${selectedTestCase.id}`] || ''}
      caseIndex={executionCaseIndex}
      caseCount={executionNavigationCases.length}
      initialRetestPhase={selectedRetestContext?.testCaseId === selectedTestCase.id ? selectedRetestContext.phase : ''}
      initialRetestEnvironment={selectedRetestContext?.testCaseId === selectedTestCase.id ? selectedRetestContext.environment : ''}
      initialPhaseOverride={executionPhaseOverride?.testCaseId === selectedTestCase.id ? executionPhaseOverride.phase : ''}
      initialEnvironmentOverride={executionPhaseOverride?.testCaseId === selectedTestCase.id ? executionPhaseOverride.environment : ''}
      onPrevious={() => {
        const entry = executionNavigationCases[executionCaseIndex - 1]
        if (entry) openExecutionViewForRequirement(entry.requirement.id, entry.testCase.id)
      }}
      onNext={() => {
        const entry = executionNavigationCases[executionCaseIndex + 1]
        if (entry) openExecutionViewForRequirement(entry.requirement.id, entry.testCase.id)
      }}
    />
  )

  const renderUatExecutionPanel = (entry, caseIndex) => (
    <StableTestCaseExecutionPanel
      key={`uat-${selectedProject?.id}-${entry.testCase.id}`}
      testCase={entry.testCase}
      projectId={selectedProject?.id}
      projectName={selectedProject?.name || ''}
      gitLabProjectUrl={selectedProject?.gitLabProjectUrl || ''}
      draftUserKey={user.username}
      executionEvidenceDrafts={executionEvidenceDrafts}
      setExecutionEvidenceDrafts={setExecutionEvidenceDrafts}
      onUnsavedChangesChange={reportExecutionUnsavedChanges}
      savedExecutionFeedback={executionFeedback}
      onResultDraftChange={clearExecutionFeedback}
      onResultSaved={reportExecutionFeedback}
      requirementId={entry.uatRequirementId || entry.requirement.id}
      requirementDescription={entry.uatRequirementDescription || entry.requirement.description || entry.requirement.title || ''}
      workPackage={entry.module.name}
      subModuleName={entry.subModule.name}
      feature={entry.testCase.features || ''}
      role={entry.testCase.roles || ''}
      platform={entry.testCase.testPlatform || ''}
      testCaseType={normalizeTestCaseType(entry.testCase.testCaseType)}
      scenario={entry.testCase.testScenario}
      preconditions={entry.testCase.preConditions}
      inputData={entry.testCase.testInputData}
      initialRetestPhase={selectedRetestContext?.testCaseId === entry.testCase.id ? selectedRetestContext.phase : ''}
      initialRetestEnvironment={selectedRetestContext?.testCaseId === entry.testCase.id ? selectedRetestContext.environment : ''}
      executionMode="uat"
      isExpanded
      canManage={canExecuteTests}
      canDeleteEvidence={hasFeaturePermission('uat_test_cases', 'execute')}
      onUpdatePhase={(_phase, environment, result, _retrySave, details) => (
        environment === 'UAT'
          ? handleUatExecutionUpdate(entry.requirement.id, entry.testCase.id, result, details)
          : Promise.resolve(false)
      )}
      onChangeFailureComment={(value) => handleUatExecutionDetailsChange(
        entry.requirement.id,
        entry.testCase.id,
        { failureComment: value },
      )}
      onChangeBugLink={(value) => handleUatExecutionDetailsChange(
        entry.requirement.id,
        entry.testCase.id,
        { bugIdLink: value },
      )}
      saveStatus={uatExecutionSaveStatus}
      savedAt={uatExecutionSavedAtByCase[`${selectedProject?.id}:${entry.requirement.id}:${entry.testCase.id}`] || ''}
      caseIndex={caseIndex}
      caseCount={filteredUatCaseEntries.length}
      onPrevious={() => {
        const previous = filteredUatCaseEntries[caseIndex - 1]
        if (previous) openExecutionViewForRequirement(previous.requirement.id, previous.testCase.id)
      }}
      onNext={() => {
        const next = filteredUatCaseEntries[caseIndex + 1]
        if (next) openExecutionViewForRequirement(next.requirement.id, next.testCase.id)
      }}
    />
  )

  const handleRegressionCandidateChange = (testCaseId, checked) => {
    if (!canEditTestCases || !selectedProject) return

    const nextProject = {
      ...selectedProject,
      modules: selectedProject.modules.map((module) => updateModuleSubModule(module, selectedSubModuleId, (subModule) => ({
        ...subModule,
        requirements: subModule.requirements.map((requirement) => ({
          ...requirement,
          testCases: (requirement.testCases ?? []).map((testCase) => testCase.id === testCaseId
            ? { ...testCase, regressionCandidate: checked }
            : testCase),
        })),
      }))),
    }
    setProjects((current) => current.map((project) => project.id === selectedProject.id ? nextProject : project))
    void persistExecutionProject(nextProject, `${testCaseId} ${checked ? 'marked' : 'unmarked'} as regression candidate`)
  }

  const exportToExcel = (includeAllCases = false, filteredOnly = false) => {
    if (!canExportData) return
    const hasActiveReportFilters = !includeAllCases && (
      reportSearch.trim().length > 0 || reportFilter !== 'all' || reportExecutorFilter !== 'all' ||
      reportPhaseFilter !== 'all' || reportEnvironmentFilter !== 'all'
    )
    const exportRows = !includeAllCases && (filteredOnly || hasActiveReportFilters)
      ? filteredReportCases
      : selectedCases

    if (!selectedProject || !exportRows.length) {
      alert('No test execution data to export.')
      return
    }

    const exportColumns = reportExportColumns.filter((column) => (
      !column.phase || includeAllCases || reportPhaseFilter === 'all' || column.phase === reportPhaseFilter
    ))
    const rows = exportRows.map((item) => {
      const sourceRow = toExcelReportRow(item)
      return Object.fromEntries(exportColumns.map(({ header, phase }) => {
        if (!phase) return [header, sourceRow[header]]
        const results = getPhaseResultEntries(item, phase)
          .filter((result) => includeAllCases || reportEnvironmentFilter === 'all' || result.environment === reportEnvironmentFilter)
          .map((result) => `${result.status}${result.environment ? ` (${result.environment})` : ''}`)
        return [header, results.join('; ')]
      }))
    })

    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Test Execution')
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(buildReportInfoRows({
        projectName: selectedProject.name,
        scope: includeAllCases || reportPhaseFilter === 'all' ? 'All phases' : reportPhaseFilter,
        environment: includeAllCases || reportEnvironmentFilter === 'all' ? 'All environments' : reportEnvironmentFilter,
      })),
      'Report Info',
    )
    XLSX.writeFile(
      workbook,
      createProjectExportFilename(selectedProject.name, `Execution_Report_${filteredOnly || hasActiveReportFilters ? 'Filtered' : 'All'}`),
    )
  }

  const exportPhaseToExcel = (phase) => {
    if (!canExportData) return
    if (!selectedProject || !selectedCases.length) {
      alert('No test execution data to export.')
      return
    }

    if (phase !== 'all' && !reportColumns.some((column) => column.phase === phase)) {
      alert('Select a valid test phase to export.')
      return
    }

    const rows = selectedCases.map((item) => {
      const allColumns = toExcelReportRow(item)
      return Object.fromEntries(
        reportExportColumns
          .filter((column) => !column.phase || phase === 'all' || column.phase === phase)
          .map((column) => [
            column.header,
            column.phase
              ? getPhaseResultText(item, column.phase) || 'Not Run'
              : allColumns[column.header],
          ]),
      )
    })

    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    const phaseLabel = phase === 'all' ? 'All Phases' : phase
    XLSX.utils.book_append_sheet(workbook, worksheet, phaseLabel)
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(buildReportInfoRows({
        projectName: selectedProject.name,
        scope: phaseLabel,
      })),
      'Report Info',
    )
    XLSX.writeFile(
      workbook,
      createProjectExportFilename(selectedProject.name, `Internal_Test_Cases_${phaseLabel}`),
    )
  }

  const exportUatToExcel = (includeAllCases = false) => {
    if (!canExportData) return
    const exportEntries = includeAllCases ? uatCaseEntries : filteredUatCaseEntries
    if (!selectedProject || !exportEntries.length) {
      alert('No UAT test cases to export.')
      return
    }

    const rows = exportEntries.map(toExcelUatReportRow)
    const worksheet = XLSX.utils.json_to_sheet(rows)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'UAT Execution')
    XLSX.utils.book_append_sheet(
      workbook,
      XLSX.utils.aoa_to_sheet(buildReportInfoRows({
        projectName: selectedProject.name,
        scope: 'UAT',
        environment: 'UAT',
      })),
      'Report Info',
    )
    XLSX.writeFile(
      workbook,
      createProjectExportFilename(selectedProject.name, 'UAT_Test_Cases'),
    )
  }

  const bulkValidation = getBulkValidation()
  const bulkValidationErrorCount = bulkValidation.errors.filter((errors) => errors.length).length
  const isBulkAddMode = bulkMode === 'add' || bulkMode === 'add-new'
  const showBulkValidationFeedback = !isBulkAddMode || bulkValidationAttempted
  const projectScenarioEntries = useMemo(() => projectCaseEntries.map(({ testCase }) => ({
    testCaseId: testCase.id,
    testScenario: testCase.testScenario,
  })), [projectCaseEntries])
  const projectRequirements = useMemo(() => selectedProject?.modules.flatMap((module) =>
    getModuleSubModules(module).flatMap((subModule) => subModule.requirements ?? []),
  ) ?? [], [selectedProject])
  const bulkDuplicateWarnings = useMemo(() => bulkImportPreviewVisible
    ? getDuplicateScenarioWarnings(
      bulkRows.map((row) => ({ testCaseId: row.testCaseId, testScenario: row.testScenario })),
      projectScenarioEntries,
    )
    : [], [bulkImportPreviewVisible, bulkRows, projectScenarioEntries])
  const singleCaseDuplicateWarnings = useMemo(() => getDuplicateScenarioWarnings(
    [{ testCaseId: newTestCaseId, testScenario: newTestScenario }],
    projectScenarioEntries,
  ), [newTestCaseId, newTestScenario, projectScenarioEntries])
  const singleRequirementDuplicateWarnings = useMemo(() => getDuplicateRequirementWarnings(
    { title: newRequirementTitle, description: newRequirementDescription },
    projectRequirements,
  ), [newRequirementTitle, newRequirementDescription, projectRequirements])
  const bulkImportPreview = bulkImportPreviewVisible && (
    <section className="bulk-import-preview" aria-live="polite">
      <div>
        <strong>Paste preview</strong>
        <span>{bulkValidation.rows.length} rows pasted{showBulkValidationFeedback ? ` · ${bulkValidationErrorCount} rows need attention` : ''} · {bulkValidation.rows.filter((row) => row.generatedTestCaseId).length} IDs generated</span>
      </div>
      {!showBulkValidationFeedback ? (
        <p>Review the pasted values. Required-field validation appears after you select Save Test Cases.</p>
      ) : bulkValidationErrorCount > 0 ? (
        <ul>
          {bulkValidation.errors.flatMap((errors, index) => errors.map((error) => (
            <li key={`${index}-${error}`}>Row {index + 1}: {error}</li>
          ))).slice(0, 12)}
        </ul>
      ) : <p>Rows pass validation. Review the grid values before saving.</p>}
      {showBulkValidationFeedback && bulkDuplicateWarnings.length > 0 && (
        <ul className="duplicate-scenario-warnings" aria-label="Possible duplicate scenarios">
          {bulkDuplicateWarnings.map((warning) => (
            <li key={`${warning.candidateIndex}-${warning.source}-${warning.matches.join('-')}`}>
              Row {warning.candidateIndex + 1} may duplicate {warning.source === 'existing' ? 'existing case' : 'another imported row'}: {warning.matches.join(', ')}.
            </li>
          ))}
        </ul>
      )}
      {bulkValidation.rows.some((row) => row.generatedTestCaseId) && (
        <p>Missing test-case IDs are automatically generated: {bulkValidation.rows.filter((row) => row.generatedTestCaseId).map((row) => row.testCaseId).join(', ')}</p>
      )}
    </section>
  )
  const aiDraftRequirementDescription = aiRequirement.trim() && aiAcceptanceCriteria.trim()
    ? formatAiRequirementDescription(aiRequirement, aiAcceptanceCriteria)
    : ''
  const aiDraftRequirementId = selectedModule
    ? generateNextRequirementId(
        selectedModule,
        selectedSubModule,
        selectedSubModule?.requirements ?? selectedModule.requirements ?? [],
      )
    : ''
  const isProjectUatBulkEditor = bulkMode === 'edit' && bulkEditScope === 'uat-project'
  const hasBulkSelectionColumn = bulkMode === 'edit'
    && ((canDeleteTestCases && isBulkRemoveMode) || isBulkStatusMode)
    && !isProjectUatBulkEditor
  const filteredBulkRows = bulkRows.filter((row) => {
    if (bulkMode === 'edit' && ['uat-submodule', 'uat-project'].includes(bulkEditScope) && !row.isUatTestCase) return false
    return matchesSearchQuery(
      `${row.testCaseId} ${row.sourceRequirementId || ''} ${row.testScenario || ''}`,
      bulkEditorSearch,
    )
  })
  const bulkRowsPerPage = 20
  const bulkPageCount = Math.max(1, Math.ceil(filteredBulkRows.length / bulkRowsPerPage))
  const visibleBulkRows = filteredBulkRows.slice((bulkPage - 1) * bulkRowsPerPage, bulkPage * bulkRowsPerPage)
  const filteredBulkRowIndices = filteredBulkRows.map((row) => bulkRows.indexOf(row)).filter((index) => index >= 0)
  const allFilteredBulkRowsSelected = filteredBulkRowIndices.length > 0
    && filteredBulkRowIndices.every((index) => selectedBulkRows.includes(index))
  const toggleFilteredBulkRowSelection = () => {
    const filteredIndices = new Set(filteredBulkRowIndices)
    setSelectedBulkRows((current) => allFilteredBulkRowsSelected
      ? current.filter((index) => !filteredIndices.has(index))
      : [...new Set([...current, ...filteredIndices])])
  }
  const hasNewFrChanges = Boolean(initialNewBulkDraftRef.current && (
    JSON.stringify(bulkRows) !== JSON.stringify(initialNewBulkDraftRef.current.rows)
    || JSON.stringify(bulkBatchDefaults) !== JSON.stringify(initialNewBulkDraftRef.current.defaults)
  ))
  const hasBulkChanges = Boolean(
    initialBulkRowsRef.current
    && JSON.stringify(bulkRows) !== JSON.stringify(initialBulkRowsRef.current),
  )
  const hasUnsavedBulkChanges = bulkMode === 'add-new'
    ? hasNewFrChanges
    : hasBulkChanges
  const hasValidNewFrRows = bulkMode !== 'add-new' || (
    bulkValidation.rows.length > 0
    && bulkValidation.errors.every((errors) => errors.length === 0)
  )
  const hasRemovedBulkRows = bulkMode === 'edit' && getRemovedBulkRows().length > 0
  const changedBulkRows = bulkMode === 'edit' ? getBulkChangePreviewRows() : []
  const changedBulkRowIndices = new Set(changedBulkRows.map((row) => row.rowIndex))
  const bulkSaveIndicatorStatus = bulkSaveStatus === 'saving'
    ? 'saving'
    : bulkSaveStatus === 'error'
      ? 'error'
      : hasUnsavedBulkChanges
        ? 'unsaved'
        : bulkSaveStatus === 'saved' ? 'saved' : 'idle'

  useEffect(() => {
    setBulkPage(1)
  }, [bulkEditorSearch])

  useEffect(() => {
    if (bulkPage > bulkPageCount) setBulkPage(bulkPageCount)
  }, [bulkPage, bulkPageCount])
  const projectStats = selectedProject ? getProjectStats(selectedProject) : {
    modules: 0,
    subModules: 0,
    totalTestCases: 0,
    pass: 0,
    fail: 0,
    blocked: 0,
    notRun: 0,
    executed: 0,
    phaseCompletion: getPhaseCompletionStats([]),
    releaseStatus: 'In Progress',
  }
  const boardPhaseStats = boardPhaseFilter === 'all'
    ? projectStats
    : selectedCases.reduce((stats, testCase) => {
      const status = getPhaseResult(testCase, boardPhaseFilter)?.status || 'Not Run'
      if (status === 'Pass') stats.pass += 1
      else if (status === 'Fail') stats.fail += 1
      else if (status === 'Blocked') stats.blocked += 1
      else stats.notRun += 1
      return stats
    }, {
      ...projectStats,
      pass: 0,
      fail: 0,
      blocked: 0,
      notRun: 0,
    })
  const phaseDrilldownCases = phaseStatusDrilldown
    ? selectedCases.flatMap((testCase) => {
      const status = boardPhaseFilter === 'all'
        ? getTestCaseSummaryStatus(testCase)
        : getPhaseResult(testCase, boardPhaseFilter)?.status || 'Not Run'
      if (status !== phaseStatusDrilldown) return []

      const matchingPhase = boardPhaseFilter === 'all'
        ? testPhaseOptions
          .map((phase) => ({
            phase,
            result: getPhaseResultEntries(testCase, phase).find((entry) => entry.status === status),
          }))
          .find(({ result }) => result)
        : {
            phase: boardPhaseFilter,
            result: getPhaseResult(testCase, boardPhaseFilter),
          }

      return [{
        ...testCase,
        drilldownPhase: matchingPhase?.phase || testCase.testPhase || testPhaseOptions[0],
        drilldownEnvironment: matchingPhase?.result?.environment || '',
      }]
    })
    : []
  const projectStatusItems = [
    { label: 'Pass', count: boardPhaseStats.pass, className: 'pass', color: '#149b72' },
    { label: 'Fail', count: boardPhaseStats.fail, className: 'fail', color: '#d94b5b' },
    { label: 'Blocked', count: boardPhaseStats.blocked, className: 'blocked', color: '#df8a22' },
    { label: 'Not Run', count: boardPhaseStats.notRun, className: 'pending', color: '#98a2b3' },
  ]
  const projectStatusPie = projectStatusItems.reduce((result, item) => {
    const segmentStart = result.offset
    const segmentSize = boardPhaseStats.totalTestCases
      ? (item.count / boardPhaseStats.totalTestCases) * 360
      : 0
    result.stops.push(`${item.color} ${segmentStart}deg ${segmentStart + segmentSize}deg`)
    result.offset += segmentSize
    return result
  }, { offset: 0, stops: [] })
  const addModuleModal = showAddModuleForm && (
    <div className="app-modal-backdrop" role="presentation">
      <form className="app-modal edit-modal" onSubmit={handleAddModule} onClick={(event) => event.stopPropagation()}>
        <div className="app-modal-header">
          <div>
            <p className="eyebrow">{isAgileWorkflow ? 'PROJECT EPIC' : 'PROJECT MODULE'}</p>
            <h2>Add {hierarchyParentLabel}</h2>
          </div>
          <CloseButton onClick={closeAddModuleForm} label="Close add module dialog" />
        </div>
        <label>
          {hierarchyParentLabel} Name
          <ClearableInput type="text" maxLength={15} placeholder={`Enter ${hierarchyParentLabel.toLowerCase()} name`} value={newModuleName} onChange={(event) => setNewModuleName(event.target.value)} autoFocus />
        </label>
        <div className="app-modal-actions">
          <button type="button" className="secondary-button" onClick={closeAddModuleForm}>Cancel</button>
          <button type="submit" className="primary-button" disabled={!newModuleName.trim()}>Save {hierarchyParentLabel}</button>
        </div>
      </form>
    </div>
  )
  const phasePopupCase = phasePopup
    ? (selectedSubModule?.requirements ?? []).flatMap((requirement) => requirement.testCases ?? []).find((testCase) => testCase.id === phasePopup.testCaseId)
    : null
  const phasePopupEntry = phasePopupCase ? getPhaseResult(phasePopupCase, phasePopup.phase, phasePopup.environment) : null
  const phasePopupHistory = phasePopupCase
    ? [...(Array.isArray(phasePopupCase.executionHistory) ? phasePopupCase.executionHistory : [])]
      .filter((entry) => {
        const entryPhase = entry.phase || (testPhaseOptions.includes(entry.field) ? entry.field : '')
        const matchesPhase = entryPhase
          ? entryPhase === phasePopup.phase
          : !entry.field && phasePopup.phase === phasePopupCase.testPhase
        const matchesEnvironment = entry.environment
          ? entry.environment === phasePopup.environment
          : matchesPhase && (phasePopupCase.executionEnvironment || '') === phasePopup.environment
        return matchesPhase && matchesEnvironment
      })
      .reverse()
    : []
  const phasePopupBugLink = phasePopupEntry && ['Fail', 'Blocked'].includes(phasePopupEntry.status)
    ? Object.prototype.hasOwnProperty.call(phasePopupEntry, 'bugIdLink')
      ? phasePopupEntry.bugIdLink
      : phasePopupCase?.testPhase === phasePopup.phase &&
        (phasePopupCase.executionEnvironment || '') === phasePopup.environment
        ? phasePopupCase.bugIdLink
        : ''
    : ''
  const phasePopupFailureComment = phasePopupEntry && ['Fail', 'Blocked'].includes(phasePopupEntry.status)
    ? Object.prototype.hasOwnProperty.call(phasePopupEntry, 'failureComment')
      ? phasePopupEntry.failureComment
      : phasePopupCase?.testPhase === phasePopup.phase &&
        (phasePopupCase.executionEnvironment || '') === phasePopup.environment
        ? phasePopupCase.failureComment
        : ''
    : ''
  const openPhaseHistoryEvidence = async (attachment) => {
    const preview = window.open('about:blank', '_blank')
    if (!preview) {
      setPhaseHistoryEvidenceError('Allow pop-ups for TestTracker to open saved execution evidence.')
      return
    }
    try {
      const response = await authenticatedFetch(
        `/api/projects/${encodeURIComponent(selectedProject.id)}/evidence/${encodeURIComponent(attachment.id)}`,
      )
      if (!response.ok) throw new Error(await getApiErrorMessage(response, 'Evidence could not be opened.'))
      const objectUrl = URL.createObjectURL(await response.blob())
      preview.location.href = objectUrl
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000)
      setPhaseHistoryEvidenceError('')
    } catch (error) {
      preview.close()
      setPhaseHistoryEvidenceError(error instanceof Error ? error.message : 'Evidence could not be opened.')
    }
  }
  const closePhasePopup = () => {
    setPhasePopup(null)
    setShowPhaseHistory(false)
    setPhaseHistoryEvidenceError('')
  }
  const phasePopupModal = phasePopupCase && phasePopupEntry && (
    <div className="app-modal-backdrop" role="presentation">
      <div className="app-modal phase-result-modal" role="dialog" aria-label={`${phasePopup.phase} result details`} onClick={(event) => event.stopPropagation()}>
        <div className="app-modal-header">
          <div>
            <p className="eyebrow">{phasePopup.phase.toUpperCase()} · {(phasePopupEntry.environment || 'ENVIRONMENT NOT RECORDED').toUpperCase()} RESULT</p>
            <h2>{phasePopupCase.id}</h2>
          </div>
          <div className="phase-result-header-actions">
            <button type="button" className="secondary-button" aria-pressed={showPhaseHistory} onClick={() => setShowPhaseHistory((current) => !current)}>{showPhaseHistory ? 'Hide history' : `History (${phasePopupHistory.length})`}</button>
            <CloseButton onClick={closePhasePopup} label="Close execution history" />
          </div>
        </div>
        <dl className="phase-result-details">
          <div><dt>Result</dt><dd>{phasePopupEntry.status}</dd></div>
          <div><dt>Updated by</dt><dd>{phasePopupEntry.updatedBy || phasePopupEntry.executedBy || '—'}</dd></div>
          <div><dt>Updated on</dt><dd>{(phasePopupEntry.updatedOn || phasePopupEntry.executedOn) ? new Date(phasePopupEntry.updatedOn || phasePopupEntry.executedOn).toLocaleString() : '—'}</dd></div>
          <div><dt>Environment</dt><dd>{phasePopupEntry.environment || '—'}</dd></div>
          <div><dt>Bug</dt><dd>{phasePopupBugLink || '—'}</dd></div>
          {phasePopupFailureComment && <div><dt>Remarks</dt><dd>{phasePopupFailureComment}</dd></div>}
        </dl>
        {showPhaseHistory && (
          <section className="phase-result-history" aria-label={`Execution history for ${phasePopupCase.id}`}>
            <h4>Execution history · {phasePopupHistory.length} records</h4>
            {phasePopupHistory.length ? (
              <ol>{phasePopupHistory.map((entry, index) => (
                <li key={`${entry.executedOn || index}-${index}`}>
                  <span>{entry.status || entry.value || 'Updated'}</span>
                  <span>{entry.phase || entry.field || 'Result'}</span>
                  <span>{entry.environment || 'Environment not recorded'}</span>
                  <span>{entry.executedBy || 'Unknown user'}</span>
                  <time>{entry.executedOn ? new Date(entry.executedOn).toLocaleString() : 'Date not recorded'}</time>
                  {entry.evidenceAttachments?.length > 0 && (
                    <ul className="execution-evidence-list">
                      {entry.evidenceAttachments.map((attachment) => (
                        <li key={attachment.id}>
                          <span>{attachment.name}</span>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => openPhaseHistoryEvidence(attachment)}
                          >
                            Open evidence
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}</ol>
            ) : <p>No execution history recorded for this test case.</p>}
            {phaseHistoryEvidenceError && <p className="execution-evidence-error" role="alert">{phaseHistoryEvidenceError}</p>}
          </section>
        )}
      </div>
    </div>
  )
  const alwaysVisibleModuleColumns = ['testCase', 'scenario', 'phase1', 'phase2', 'phase3', 'bug']
  const visibleTableColumns = isUatWorkspace
    ? uatModuleCaseColumnOrder
      .map((key) => uatModuleCaseColumnDefinitions.find((column) => column.key === key))
      .filter(Boolean)
    : moduleCaseColumnOrder
      .filter((key) => alwaysVisibleModuleColumns.includes(key) || (
        isTestCaseOverviewExpanded && visibleModuleColumns.includes(key)
      ))
      .map((key) => moduleCaseColumnDefinitions.find((column) => column.key === key))
      .filter(Boolean)
  const stickyModuleCaseColumnKeys = isUatWorkspace
    ? []
    : visibleTableColumns
      .filter((column) => pinnedModuleCaseColumns.includes(column.key))
      .map((column) => column.key)
  const stickyModuleCaseColumnOffsets = Object.fromEntries(
    stickyModuleCaseColumnKeys.map((key, index) => [
      key,
      index === 0
        ? '0px'
        : `var(${pinnedModuleCaseColumnWidthVariables[stickyModuleCaseColumnKeys[0]]})`,
    ]),
  )
  const draftVisibleTableColumns = isUatWorkspace
    ? draftUatModuleCaseColumnOrder
      .map((key) => uatModuleCaseColumnDefinitions.find((column) => column.key === key))
      .filter(Boolean)
    : draftModuleCaseColumnOrder
      .filter((key) => alwaysVisibleModuleColumns.includes(key) || draftVisibleModuleColumns.includes(key))
      .map((key) => moduleCaseColumnDefinitions.find((column) => column.key === key))
      .filter(Boolean)
  const canMoveModuleCaseColumn = (columnKey, index, direction) => {
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= draftVisibleTableColumns.length) return false
    if (isUatWorkspace) return true
    const isPinned = pinnedModuleCaseColumns.includes(columnKey)
    return isPinned
      ? index < pinnedModuleCaseColumns.length && targetIndex < pinnedModuleCaseColumns.length
      : index >= pinnedModuleCaseColumns.length && targetIndex >= pinnedModuleCaseColumns.length
  }
  const moveModuleCaseColumn = (columnKey, direction) => {
    const columnIndex = draftVisibleTableColumns.findIndex((column) => column.key === columnKey)
    if (!canMoveModuleCaseColumn(columnKey, columnIndex, direction)) return
    const targetColumn = draftVisibleTableColumns[columnIndex + direction]
    if (!targetColumn) return

    const updateOrder = (current) => {
      const next = current.filter((key) => key !== columnKey)
      const targetIndex = next.indexOf(targetColumn.key)
      next.splice(targetIndex + (direction > 0 ? 1 : 0), 0, columnKey)
      return next
    }
    if (isUatWorkspace) {
      setDraftUatModuleCaseColumnOrder(updateOrder)
    } else {
      setDraftModuleCaseColumnOrder(updateOrder)
    }
  }
  const applyModuleColumnChanges = () => {
    if (isUatWorkspace) {
      setUatModuleCaseColumnOrder(draftUatModuleCaseColumnOrder)
    } else {
      setVisibleModuleColumns(draftVisibleModuleColumns)
      setModuleCaseColumnOrder(draftModuleCaseColumnOrder)
    }
    setIsColumnManagerOpen(false)
  }
  const cancelModuleColumnChanges = () => {
    if (isUatWorkspace) {
      setDraftUatModuleCaseColumnOrder(uatModuleCaseColumnOrder)
    } else {
      setDraftVisibleModuleColumns(visibleModuleColumns)
      setDraftModuleCaseColumnOrder(moduleCaseColumnOrder)
    }
    setIsColumnManagerOpen(false)
  }
  const applyAllModuleColumns = () => {
    const allOptionalColumns = optionalModuleCaseColumns.map((column) => column.key)
    setVisibleModuleColumns(allOptionalColumns)
    setModuleCaseColumnOrder(draftModuleCaseColumnOrder)
    setIsColumnManagerOpen(false)
  }
  const resetAllModuleColumns = () => {
    if (isUatWorkspace) {
      const defaultOrder = uatModuleCaseColumnDefinitions.map((column) => column.key)
      setDraftUatModuleCaseColumnOrder(defaultOrder)
      setUatModuleCaseColumnOrder(defaultOrder)
      setIsColumnManagerOpen(false)
      return
    }
    setVisibleModuleColumns([])
    setModuleCaseColumnOrder(moduleCaseColumnDefinitions.map((column) => column.key))
    setIsColumnManagerOpen(false)
  }
  const moduleStats = selectedModule ? getModuleStats(selectedModule) : {
    subModules: 0,
    totalTestCases: 0,
    pass: 0,
    fail: 0,
    blocked: 0,
    notRun: 0,
    executed: 0,
    phaseCompletion: getPhaseCompletionStats([]),
  }
  const moduleTestCases = selectedModule
    ? getModuleSubModules(selectedModule)
      .filter((subModule) => !subModule.legacy)
      .flatMap((subModule) => (subModule.requirements ?? []).flatMap((requirement) => requirement.testCases ?? []))
    : []
  const internalSummaryStatuses = moduleTestCases.map((testCase) => (
    internalSummaryPhase === 'all'
      ? getTestCaseSummaryStatus(testCase)
      : getPhaseResult(testCase, internalSummaryPhase)?.status || 'Not Run'
  ))
  const internalSummaryCounts = Object.fromEntries(executionOptions.map((status) => [
    status,
    internalSummaryStatuses.filter((result) => result === status).length,
  ]))
  const uatHistoryEntry = uatCaseEntries.find((entry) => getUatCaseKey(entry) === uatHistoryTestCaseId)
  const uatHistoryResult = uatHistoryEntry ? getUatExecutionResult(uatHistoryEntry.testCase) : null
  const uatHistory = Array.isArray(uatHistoryEntry?.testCase.uatExecutionHistory)
    ? [...uatHistoryEntry.testCase.uatExecutionHistory].reverse()
    : []
  const selectedUatExecutionEntry = isUatWorkspace
    ? uatCaseEntries.find(({ requirement, testCase }) => (
      requirement.id === selectedRequirement?.id && testCase.id === selectedTestCase?.id
    ))
    : null
  const selectedUatExecutionIndex = selectedUatExecutionEntry
    ? filteredUatCaseEntries.findIndex(({ requirement, testCase }) => (
      requirement.id === selectedUatExecutionEntry.requirement.id && testCase.id === selectedUatExecutionEntry.testCase.id
    ))
    : -1
  const uatHistoryModal = uatHistoryEntry && (
    <div className="app-modal-backdrop" role="presentation" onClick={() => setUatHistoryTestCaseId('')}>
      <div className="app-modal phase-result-modal" role="dialog" aria-label={`UAT result details for ${uatHistoryEntry.testCase.id}`} onClick={(event) => event.stopPropagation()}>
        <div className="app-modal-header">
          <div>
            <p className="eyebrow">UAT · UAT RESULT</p>
            <h2>{uatHistoryEntry.testCase.id}</h2>
          </div>
          <CloseButton onClick={() => setUatHistoryTestCaseId('')} label="Close UAT execution history" />
        </div>
        <dl className="phase-result-details">
          <div><dt>Result</dt><dd>{uatHistoryResult?.status || 'Not Run'}</dd></div>
          <div><dt>Updated by</dt><dd>{uatHistoryResult?.updatedBy || uatHistoryResult?.executedBy || '—'}</dd></div>
          <div><dt>Updated on</dt><dd>{(uatHistoryResult?.updatedOn || uatHistoryResult?.executedOn) ? new Date(uatHistoryResult.updatedOn || uatHistoryResult.executedOn).toLocaleString() : '—'}</dd></div>
          <div><dt>Environment</dt><dd>{uatHistoryResult?.environment || 'UAT'}</dd></div>
        </dl>
        <section className="phase-result-history" aria-label={`UAT execution history for ${uatHistoryEntry.testCase.id}`}>
          <h4>Execution history · {uatHistory.length} records</h4>
          {uatHistory.length ? (
            <ol>{uatHistory.map((entry, index) => (
              <li key={`${entry.updatedOn || entry.executedOn || index}-${index}`}>
                <span>{entry.status || 'Updated'}</span>
                <span>UAT</span>
                <span>{entry.environment || 'UAT'}</span>
                <span>{entry.updatedBy || entry.executedBy || 'Unknown user'}</span>
                <time>{entry.updatedOn || entry.executedOn ? new Date(entry.updatedOn || entry.executedOn).toLocaleString() : 'Date not recorded'}</time>
                {entry.evidenceAttachments?.length > 0 && (
                  <ul className="execution-evidence-list">
                    {entry.evidenceAttachments.map((attachment) => (
                      <li key={attachment.id}>
                        <span>{attachment.name}</span>
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => openPhaseHistoryEvidence(attachment)}
                        >
                          Open evidence
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}</ol>
          ) : <p>No UAT execution history recorded for this test case.</p>}
          {phaseHistoryEvidenceError && <p className="execution-evidence-error" role="alert">{phaseHistoryEvidenceError}</p>}
        </section>
      </div>
    </div>
  )
  const projectPhaseFailureCount = selectedCases.filter((testCase) => testCaseHasExecutionStatus(testCase, 'Fail')).length
  const projectPhaseBlockedCount = selectedCases.filter((testCase) => testCaseHasExecutionStatus(testCase, 'Blocked')).length
  const projectPhasePendingCount = selectedCases.filter((testCase) => testCaseHasExecutionStatus(testCase, 'Not Run')).length
  const projectAnalyticsRecommendation = projectPhaseFailureCount > 0
    ? {
        title: 'Triage phase failures',
        description: `${projectPhaseFailureCount} test case${projectPhaseFailureCount === 1 ? ' has' : 's have'} a failed result in at least one phase.`,
        filter: 'Fail',
        action: '',
      }
    : projectPhaseBlockedCount > 0
      ? {
          title: 'Resolve blocked execution',
          description: `${projectPhaseBlockedCount} test case${projectPhaseBlockedCount === 1 ? ' has' : 's have'} a blocked result in at least one phase.`,
          filter: 'Blocked',
          action: 'Review blockers',
        }
      : projectPhasePendingCount > 0
        ? {
            title: 'Continue test execution',
            description: `${projectPhasePendingCount} test case${projectPhasePendingCount === 1 ? ' has' : 's have'} a pending result.`,
            filter: 'Not Run',
            action: 'View pending tests',
          }
        : {
            title: 'Execution is up to date',
            description: 'All test cases have recorded results. Review the project breakdown below.',
            filter: '',
            action: '',
          }
  const phaseOutcomeStats = useMemo(() => testPhaseOptions.map((phase) => {
    const counts = Object.fromEntries(executionOptions.map((status) => [
      status,
      selectedCases.reduce((total, testCase) => {
        const result = getPhaseResult(testCase, phase)
        return total + ((result?.status || 'Not Run') === status ? 1 : 0)
      }, 0),
    ]))
    return {
      phase,
      counts,
      total: selectedCases.length,
    }
  }), [selectedCases])
  const visiblePhaseOutcomeStats = boardPhaseFilter === 'all'
    ? phaseOutcomeStats
    : phaseOutcomeStats.filter(({ phase }) => phase === boardPhaseFilter)
  const closeUserGuide = () => {
    const seenUsers = getLocalStorageValue('testtracker-user-guide-seen', [])
    const nextSeenUsers = Array.isArray(seenUsers) ? seenUsers : []
    if (user.username && !nextSeenUsers.includes(user.username)) {
      setLocalStorageValue('testtracker-user-guide-seen', [...nextSeenUsers, user.username])
    }
    setShowUserGuide(false)
  }
  if (!authReady) {
    return (
      <div className="login-page">
        <AppMessageDialog dialog={appDialog} onClose={closeAppDialog} onConfirm={acceptAppDialog} />
        <div className="login-card" role="status">Checking your sign-in…</div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <div className="login-page login-page-branded">
        <AppMessageDialog dialog={appDialog} onClose={closeAppDialog} onConfirm={acceptAppDialog} />
        <div className="login-layout">
          <section className="login-brand-panel" aria-label="CAD-IT Test Tracker">
            <div className="login-hero-copy">
              <p className="login-hero-eyebrow">TEST MANAGEMENT WORKSPACE</p>
              <h1>Quality work,<br />clearly tracked.</h1>
              <p>Plan tests, follow execution, and keep every project moving forward.</p>
            </div>

            <div className="login-illustration" aria-hidden="true">
              <div className="login-orbit login-orbit-one"><span /></div>
              <div className="login-orbit login-orbit-two"><span /></div>
              <div className="login-board-card">
                <div className="login-board-header">
                  <span>LIVE TEST BOARD</span>
                  <i><b className="login-live-dot" /> LIVE</i>
                </div>
                <div className="login-board-overview">
                  <div><small>EXECUTION</small><strong>82%</strong><span>coverage tracked</span></div>
                  <svg viewBox="0 0 150 56" preserveAspectRatio="none">
                    <path className="login-chart-fill" d="M0 49 24 39 48 43 72 22 96 31 120 12 150 5V56H0Z" />
                    <path className="login-chart-line" d="M0 49 24 39 48 43 72 22 96 31 120 12 150 5" />
                  </svg>
                </div>
                <div className="login-board-row">
                  <span className="login-board-check">✓</span><span>Environment validation</span><b>PASS</b>
                </div>
                <div className="login-board-row">
                  <span className="login-board-warn">!</span><span>Regression review</span><b className="needs-attention">REVIEW</b>
                </div>
                <div className="login-board-progress"><i /></div>
              </div>
              <div className="login-floating-status login-floating-pass"><i>✓</i> Results saved</div>
              <div className="login-floating-status login-floating-attention"><i>!</i> Needs attention</div>
            </div>

            <div className="login-brand-footer">
              <span>TEST <i /> TRACK <i /> IMPROVE</span>
            </div>
          </section>

          <div className="login-card">
            <img className="login-card-logo" src="/cadit-logo.png" alt="CAD-IT Consultants" />
            <p className="login-form-eyebrow">CAD IT TEST TRACKER</p>
            <h2>Welcome back</h2>
            {deferredInstallPrompt && (
              <button type="button" className="secondary-button" onClick={installApp}>
                Install app
              </button>
            )}
            {installError && <p className="form-error" role="alert">{installError}</p>}

            <form onSubmit={handleLogin} className="login-form" aria-busy={authBusy}>
              <label>
                Username
                <ClearableInput
                  type="text"
                  autoComplete="username"
                  required
                  value={authForm.username}
                  onChange={(event) =>
                    setAuthForm((current) => ({ ...current, username: event.target.value }))
                  }
                />
              </label>

              <label>
                Password
                <PasswordField
                  type="password"
                  aria-label="Password"
                  autoComplete="current-password"
                  required
                  value={authForm.password}
                  onKeyDown={updateLoginCapsLock}
                  onKeyUp={updateLoginCapsLock}
                  onBlur={() => setLoginCapsLock(false)}
                  onChange={(event) =>
                    setAuthForm((current) => ({ ...current, password: event.target.value }))
                  }
                />
              </label>

              {loginCapsLock && <p className="caps-lock-warning" role="status">Caps Lock is on.</p>}
              {authError && <p className="form-error" role="alert">{authError}</p>}
              <button type="submit" className="primary-button" disabled={authBusy} aria-live="polite">
                {authBusy ? 'Signing in…' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </div>
    )
  }

  const selectedAccessFeature = accessControlFeatures.find((feature) => feature.key === selectedAccessFeatureKey) || accessControlFeatures[0]
  const selectedAccessModule = accessControlModules.find((module) => module.features.includes(selectedAccessFeature.key))
  const renderAccessControlAction = (action) => {
    const isAdminRole = accessControlRole === 'admin'
    const isAdminOnly = !isAdminRole && (selectedAccessFeature.adminOnly || action.adminOnly)
    const isViewerRestricted = accessControlRole === 'viewer' && action.key !== 'view'
    const isChecked = isAdminRole || (!isViewerRestricted && Boolean(featurePermissionMatrix[accessControlRole]?.[selectedAccessFeature.key]?.[action.key]))
    const status = isAdminRole
      ? 'Always on'
      : isAdminOnly
        ? 'Admin only'
        : isViewerRestricted
          ? 'View only'
          : isChecked ? 'Allowed' : 'Not allowed'
    const roleLabel = accessControlRole === 'qa_engineer' ? 'QA Engineer' : accessControlRole === 'viewer' ? 'Viewer' : 'Admin'

    return (
      <label
        className={`access-control-action-card${isChecked ? ' checked' : ''}${isAdminOnly || isViewerRestricted ? ' locked' : ''}`}
        key={action.key}
      >
        <span className="access-control-action-copy">
          <strong>{action.label}</strong>
          <small>{status}</small>
        </span>
        <input
          type="checkbox"
          checked={isChecked}
          disabled={isSavingAccessControl || isAdminRole || isAdminOnly || isViewerRestricted}
          aria-label={`${roleLabel}: ${selectedAccessFeature.label} — ${action.label}`}
          onChange={(event) => {
            const { checked } = event.target
            setAccessControlStatus('')
            setFeaturePermissionMatrix((current) => ({
              ...current,
              [accessControlRole]: {
                ...current[accessControlRole],
                [selectedAccessFeature.key]: {
                  ...(current[accessControlRole]?.[selectedAccessFeature.key] || {}),
                  [action.key]: checked,
                },
              },
            }))
          }}
        />
      </label>
    )
  }

  return (
    <div className={`${['module', 'uat'].includes(activeView) ? 'app-shell project-shell module-shell' : ['admin', 'access-control'].includes(activeView) ? 'app-shell project-shell admin-shell' : activeView === 'board' ? 'app-shell board-shell' : 'app-shell'}${activeView === 'admin' && adminAction === 'project' ? ' admin-projects-view' : ''}${isSidebarVisuallyCollapsed ? ' sidebar-collapsed' : ''}${isSidebarCollapsed && isSidebarHovered ? ' sidebar-hover-expanded' : ''}`}>
      <AppMessageDialog dialog={appDialog} onClose={closeAppDialog} onConfirm={acceptAppDialog} />
      {executionFeedback && (
        <div
          key={executionFeedback.id}
          className={`execution-feedback-toast execution-feedback-global${executionFeedback.executionMode === 'uat' ? '' : ' execution-feedback-centered'} status-${executionFeedback.status.toLowerCase().replace(/\s+/g, '-')}`}
          role="status"
        >
          <span className="execution-feedback-icon" aria-hidden="true">
            {executionFeedback.status === 'Pass'
              ? '✓'
              : executionFeedback.status === 'Fail'
                ? '!'
                : executionFeedback.status === 'Blocked'
                  ? 'Ⅱ'
                  : '–'}
            {executionFeedback.status === 'Pass' && (
              <span className="execution-feedback-sparkles">
                <i /><i /><i /><i /><i /><i />
              </span>
            )}
          </span>
          {executionFeedback.message}
        </div>
      )}
      {isSidebarCollapsed && (
        <button
          type="button"
          ref={sidebarExpandTabRef}
          className="sidebar-expand-tab sidebar-menu-toggle"
          aria-label={sidebarToggleLabel}
          aria-controls="app-sidebar"
          aria-expanded={!isSidebarVisuallyCollapsed}
          title={sidebarToggleLabel}
          tabIndex={isSidebarVisuallyCollapsed ? 0 : -1}
          onMouseEnter={handleSidebarPointerEnter}
          onMouseLeave={handleSidebarPointerLeave}
          onClick={() => {
            setIsSidebarHovered(false)
            setIsSidebarCollapsed(false)
          }}
        >
          <svg className="sidebar-chevron-icon" viewBox="0 0 20 20" aria-hidden="true">
            <path d="m7 4 6 6-6 6" />
          </svg>
        </button>
      )}
      <aside
        className="sidebar"
        id="app-sidebar"
        ref={sidebarRef}
        onMouseLeave={handleSidebarPointerLeave}
      >
        <div className="sidebar-top">
          <button
            type="button"
            className="sidebar-header click-header"
            aria-label="Test Board home"
            title="Test Board home"
            onClick={() => {
              navigateToTestBoardHome()
            }}
          >
            <img className="brand-logo large" src="/cadit-logo.png" alt="CAD-IT Consultants" />
            <div className="sidebar-brand-copy">
              <span>CAD-IT</span>
              <h3>Test Management</h3>
            </div>
          </button>
          <button
            type="button"
            className="sidebar-collapse-toggle sidebar-menu-toggle"
            aria-label={sidebarToggleLabel}
            aria-controls="app-sidebar"
            aria-expanded={!isSidebarVisuallyCollapsed}
            title={sidebarToggleLabel}
            onClick={() => {
              setIsSidebarHovered(false)
              setIsSidebarCollapsed((current) => !current)
            }}
          >
            <svg className="sidebar-chevron-icon" viewBox="0 0 20 20" aria-hidden="true">
              <path d={isSidebarVisuallyCollapsed ? 'm7 4 6 6-6 6' : 'm13 4-6 6 6 6'} />
            </svg>
          </button>
        </div>

        <div className="sidebar-nav">
          {hasFeaturePermission('test_board', 'view') && (
            <section className="sidebar-nav-section" aria-label="Workspace navigation">
              <span className="sidebar-nav-heading">WORKSPACE</span>
              <section className={`sidebar-test-board-group${isProjectListExpanded ? ' expanded' : ''}`} aria-label="Test Board projects">
                <div className="sidebar-test-board-header">
                  <button
                    type="button"
                    className={isTestWorkspaceActive ? 'nav-button active' : 'nav-button'}
                    aria-label="Test Board"
                    aria-current={isTestWorkspaceActive ? 'page' : undefined}
                    title={isSidebarCollapsed ? 'Test Board' : undefined}
                    onClick={navigateToTestBoardHome}
                  >
                    <span className="nav-icon" aria-hidden="true">
                      <svg viewBox="0 0 20 20">
                        <rect x="3" y="3" width="5.5" height="5.5" rx="1" />
                        <rect x="11.5" y="3" width="5.5" height="5.5" rx="1" />
                        <rect x="3" y="11.5" width="5.5" height="5.5" rx="1" />
                        <rect x="11.5" y="11.5" width="5.5" height="5.5" rx="1" />
                      </svg>
                    </span>
                    <span className="nav-label">Test Board</span>
                  </button>
                  {!isSingleAssignedBoard && (
                    <button
                      type="button"
                      className="sidebar-project-list-toggle"
                      aria-label={isProjectListExpanded ? 'Hide projects under Test Board' : 'Show projects under Test Board'}
                      aria-expanded={isProjectListExpanded}
                      aria-controls="sidebar-test-board-projects"
                      title={isProjectListExpanded ? 'Hide projects' : 'Show projects'}
                      onClick={() => setIsProjectListExpanded((expanded) => !expanded)}
                    >
                      <svg viewBox="0 0 16 16" aria-hidden="true">
                        <path d="m3.5 6 4.5 4 4.5-4" />
                      </svg>
                    </button>
                  )}
                </div>
                <div id="sidebar-test-board-projects" className="project-summary" hidden={isSingleAssignedBoard || !isProjectListExpanded}>
                  {activeProjects.length ? activeProjects.map(renderSidebarProject) : (
                    <div className="sidebar-project-empty">
                      <span className="sidebar-empty-icon" aria-hidden="true">⌕</span>
                      <p>{user.role === 'qa_engineer' ? 'No board access assigned' : 'No active projects'}</p>
                      {user.role !== 'admin' && <small>Contact an Admin to assign your account to a project board.</small>}
                    </div>
                  )}
                </div>
              </section>
            </section>
          )}
          {hasFeaturePermission('automation_library', 'view') && (
            <section className="sidebar-nav-section" aria-label="Tools navigation">
              <span className="sidebar-nav-heading">TOOLS</span>
              <button
                type="button"
                className={activeView === 'automation-library' ? 'nav-button active' : 'nav-button'}
                aria-label="Automation Code Library"
                aria-current={activeView === 'automation-library' ? 'page' : undefined}
                title={isSidebarCollapsed ? 'Automation Code Library' : undefined}
                onClick={() => setActiveView('automation-library')}
              >
                <span className="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20">
                    <path d="m7 5-5 5 5 5M13 5l5 5-5 5M11.5 3l-3 14" />
                  </svg>
                </span>
                <span className="nav-label">Automation Library</span>
              </button>
            </section>
          )}
          {user.role === 'admin' && (
            <section className="sidebar-nav-section" aria-label="Administration navigation">
              <span className="sidebar-nav-heading">ADMINISTRATION</span>
              <button type="button" className={activeView === 'admin' ? 'nav-button active' : 'nav-button'} aria-label="Admin" aria-current={activeView === 'admin' ? 'page' : undefined} title={isSidebarCollapsed ? 'Admin' : undefined} onClick={() => setActiveView('admin')}>
                <span className="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2.8v2M12 19.2v2M2.8 12h2M19.2 12h2M5.5 5.5l1.4 1.4M17.1 17.1l1.4 1.4M18.5 5.5l-1.4 1.4M6.9 17.1l-1.4-1.4" />
                  </svg>
                </span>
                <span className="nav-label">Admin</span>
              </button>
            </section>
          )}
          <section className="sidebar-nav-section" aria-label="Help navigation">
            <span className="sidebar-nav-heading">HELP &amp; SUPPORT</span>
            <button
              type="button"
              className="nav-button"
              aria-label="User guide"
              title={isSidebarCollapsed ? 'User guide' : undefined}
              onClick={() => setShowUserGuide(true)}
            >
              <span className="nav-icon" aria-hidden="true">
                <svg viewBox="0 0 20 20">
                  <path d="M4 3.5h8.5A2.5 2.5 0 0 1 15 6v10.5H6A2 2 0 0 1 4 14.5v-11Z" />
                  <path d="M4 14.5A2 2 0 0 1 6 12.5h9M7 6.5h5M7 9h5" />
                </svg>
              </span>
              <span className="nav-label">User guide</span>
            </button>
            <div className="notification-center">
              <button
                type="button"
                className="nav-button notification-nav-button"
                aria-label={`Notifications${notifications.some((item) => !item.readAt) ? `, ${notifications.filter((item) => !item.readAt).length} unread` : ''}`}
                title={isSidebarCollapsed ? 'Notifications' : undefined}
                aria-expanded={showNotificationCenter}
                aria-controls="notification-center-popover"
                onClick={(event) => {
                  setNotificationError('')
                  if (showNotificationCenter) {
                    setShowNotificationCenter(false)
                  } else {
                    const bounds = event.currentTarget.getBoundingClientRect()
                    const popoverWidth = Math.min(360, window.innerWidth - 32)
                    setNotificationPopoverPosition({
                      top: Math.max(12, Math.min(bounds.top, window.innerHeight - 220)),
                      left: Math.max(16, Math.min(bounds.right + 12, window.innerWidth - popoverWidth - 12)),
                    })
                    void refreshNotifications()
                    setShowNotificationCenter(true)
                  }
                }}
              >
                <span className="nav-icon notification-bell-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20" fill="none">
                    <path d="M4.5 8a5.5 5.5 0 0 1 11 0c0 6 2 6 2 7h-15c0-1 2-1 2-7Z" />
                    <path d="M8 17h4" />
                  </svg>
                </span>
                <span className="nav-label">Notifications</span>
                {notifications.some((item) => !item.readAt) && (
                  <span className="notification-unread-count">{notifications.filter((item) => !item.readAt).length}</span>
                )}
              </button>
              {showNotificationCenter && createPortal((
                <section
                  id="notification-center-popover"
                  className="notification-popover"
                  aria-label="Notifications"
                  style={{ top: notificationPopoverPosition.top, left: notificationPopoverPosition.left }}
                >
                  <div className="notification-popover-header">
                    <strong>Notifications</strong>
                    <button
                      type="button"
                      className="secondary-button small"
                      disabled={!notifications.some((item) => !item.readAt)}
                      onClick={() => void markAllNotificationsRead().catch((error) => {
                        console.error('Failed to mark notifications as read:', error)
                        setNotificationError(error.message || 'Notifications could not be marked as read.')
                      })}
                    >
                      Mark all read
                    </button>
                  </div>
                  {notificationError && <p className="form-error" role="alert">{notificationError}</p>}
                  <div className="notification-list">
                    {notifications.length ? (
                      <>
                        {renderNotificationSection('Unread', unreadNotifications, 'No unread notifications.')}
                        {renderNotificationSection('Read', readNotifications, 'No read notifications.')}
                      </>
                    ) : (
                      <div className="notification-empty-state">
                        <strong>No notifications yet</strong>
                        <p>You’ll see a message here when a test case is assigned to you or its result changes.</p>
                      </div>
                    )}
                  </div>
                </section>
              ), document.body)}
            </div>
            {user.role !== 'viewer' && deferredInstallPrompt && (
              <button
                type="button"
                className="nav-button"
                aria-label="Install app"
                title={isSidebarCollapsed ? 'Install app' : undefined}
                onClick={installApp}
              >
                <span className="nav-icon" aria-hidden="true">
                  <svg viewBox="0 0 20 20">
                    <path d="M10 2.5v9m0 0 3.5-3.5M10 11.5 6.5 8M3.5 13.5v3h13v-3" />
                  </svg>
                </span>
                <span className="nav-label">Install app</span>
              </button>
            )}
            {user.role !== 'viewer' && installError && <p className="sidebar-install-error" role="alert">{installError}</p>}
          </section>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-profile">
            <div className="sidebar-user-avatar" aria-hidden="true">
              {(user.name || user.username || '?').trim().charAt(0).toUpperCase()}
            </div>
            <div className="sidebar-user-copy">
              <strong title={user.name || user.username}>{user.name || user.username}</strong>
              <span className="sidebar-user-role">{String(user.role || 'user').replaceAll('_', ' ')}</span>
            </div>
          </div>
          <div className="sidebar-profile-actions">
            <button type="button" className="sidebar-password" aria-label="Change password" title="Change password" onClick={() => {
              setPasswordError('')
              setPasswordForm({ currentPassword: '', newPassword: '', confirmPassword: '' })
            }}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M3.5 10.5h13M5.5 10.5V7.8a4.5 4.5 0 0 1 9 0v2.7M7.5 10.5V8.2a2.5 2.5 0 0 1 5 0v2.3" />
              </svg>
              <span>Change password</span>
            </button>
            <button type="button" className="sidebar-signout" aria-label="Sign out" title="Sign out" onClick={handleSignOut}>
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M8 3.5H4.5v13H8M11.5 6l4 4-4 4m4-4H7" />
              </svg>
              <span className="sidebar-signout-label">Sign out</span>
            </button>
          </div>
        </div>
      </aside>

      <main className={`${activeView === 'dashboard' ? 'content-panel dashboard-content-panel' : 'content-panel'} ${['module', 'uat'].includes(activeView) ? 'module-workspace-view' : ''} ${activeView === 'regression' ? 'regression-runs-view' : ''}`}>
        {user.role !== 'viewer' && isAiBuddyProject && (
          <div className="ai-buddy-launcher">
            <button type="button" className="ai-buddy-button" onClick={() => setShowAiBuddyPanel((current) => !current)} aria-label="Open AI Buddy">
              <span className="ai-buddy-icon">✦</span>
              <span>AI Buddy</span>
            </button>

            {showAiBuddyPanel && (
              <div className="ai-buddy-panel" role="dialog" aria-modal="false">
                <div className="ai-buddy-header">
                  <div>
                    <p className="eyebrow">AI BUDDY</p>
                    <strong>{selectedProject?.name || 'Project overview'}</strong>
                  </div>
                  <CloseButton onClick={() => setShowAiBuddyPanel(false)} label="Close AI Buddy" className="small" />
                </div>

                <div className="ai-buddy-summary" aria-label="Overall project counts">
                  <div><span>Modules</span><strong>{projectStats.modules}</strong></div>
                  <div><span>Submodules</span><strong>{projectStats.subModules}</strong></div>
                  <div><span>Test cases</span><strong>{projectStats.totalTestCases}</strong></div>
                  <div className="phase-completion-buddy">
                    <span>Execution complete by phase</span>
                    <PhaseCompletionSummary stats={projectStats.phaseCompletion} />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        <XrayExecutionContext
          project={selectedProject}
          activeView={activeView}
          onOverview={() => setActiveView('board')}
        />
        {selectedProject?.archived && (
          <div className="archived-project-notice" role="status">
            <span>This project is archived and read-only.</span>
            {user.role === 'admin' && (
              <button type="button" className="secondary-button small" onClick={() => void handleProjectArchive(selectedProject.id, false)}>
                Restore project
              </button>
            )}
          </div>
        )}
        {selectedProject && canViewProjectWorkspaceTabs && ['board', 'module', 'uat', 'report', 'regression'].includes(activeView) && (activeView !== 'board' || isProjectWorkspaceOpen) && (
          <nav className="project-workspace-tabs" aria-label={`${selectedProject.name} workspace`}>
            {hasFeaturePermission('internal_test_cases', 'view') && <button
              type="button"
              aria-current={activeView === 'module' ? 'page' : undefined}
              className={`project-workspace-tab${activeView === 'module' ? ' active' : ''}`}
              onClick={() => setActiveView('module')}
            >
              Internal Test Cases
            </button>}
            {hasFeaturePermission('uat_test_cases', 'view') && <button
              type="button"
              aria-current={activeView === 'uat' ? 'page' : undefined}
              className={`project-workspace-tab${activeView === 'uat' ? ' active' : ''}`}
              onClick={openUatWorkspace}
            >
              UAT Test Cases
            </button>}
            {hasFeaturePermission('execution_report', 'view') && <button
              type="button"
              aria-current={activeView === 'report' ? 'page' : undefined}
              className={`project-workspace-tab${activeView === 'report' ? ' active' : ''}`}
              onClick={() => setActiveView('report')}
            >
              Execution Report
            </button>}
            {hasFeaturePermission('regression_runs', 'view') && <button
              type="button"
              aria-current={activeView === 'regression' ? 'page' : undefined}
              className={`project-workspace-tab${activeView === 'regression' ? ' active' : ''} regression-workspace-tab`}
              onClick={() => {
              setRegressionPromptSource(null)
              setActiveView('regression')
            }}
            >
              Regression Runs
            </button>}
            <span
              className="project-workspace-project-name"
              title={selectedProject.name}
              aria-label={`Current project: ${selectedProject.name}`}
            >
              <span>Project</span>
              <strong>{selectedProject.name}</strong>
            </span>
            <button
              type="button"
              className={`workspace-refresh-button${isRefreshingAppData ? ' is-refreshing' : ''}`}
              aria-label="Refresh application data"
              title="Refresh application data"
              disabled={isRefreshingAppData}
              onClick={() => window.location.reload()}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d="M16.5 9.5a6.5 6.5 0 0 0-11.2-4.4L3.5 7M3.5 3.5V7h3.5M3.5 10.5a6.5 6.5 0 0 0 11.2 4.4l1.8-1.9m0 3.5V13h-3.5" />
              </svg>
            </button>
          </nav>
        )}
        {activeView === 'automation-library' && (
          <AutomationRepository
            apiFetch={authenticatedFetch}
            user={user}
            permissions={featurePermissions[user.role]?.automation_library || defaultFeaturePermissionMatrix.viewer.automation_library}
            project={selectedProject}
            projects={projects}
            onProjectChange={(projectId) => selectProject(projectId, 'automation-library')}
            focusVersionId={automationRepositoryFocusVersionId}
            onFocusVersionConsumed={() => setAutomationRepositoryFocusVersionId('')}
          />
        )}
        {activeView === 'no-access' && <section className="panel"><h1>Access not granted</h1><p>Your account has no screens enabled. Contact an Admin to update role permissions.</p></section>}
        {activeView === 'dashboard' && hasFeaturePermission('test_board', 'view') && (
          <>
            <header className="topbar dashboard-topbar">
              <div>
                <h1>Dashboard</h1>
              </div>
              {selectedProject && canExportData && (
                <button
                  type="button"
                  className="primary-button small"
                  onClick={() => exportToExcel(true)}
                  disabled={!projectStats.totalTestCases}
                  title={`Export test execution for ${selectedProject.name}`}
                >
                  <ExportIcon />Export Excel
                </button>
              )}
            </header>

            <section className="dashboard-grid">
              <div className="metric-card dashboard-total-card">
                <span>Total Projects</span>
                <strong>{projects.length}</strong>
              </div>

              <section className="panel dashboard-project-status-panel">
                <div className="panel-header timeline-header">
                  <div>
                    <h2>Project Status</h2>
                  </div>
                </div>

                <div className="project-status-grid">
                  {projectStatusGroups.map((group) => (
                    <div key={group.key} className="project-status-column">
                      <div className={`status-pill ${group.colorClass}`}>{group.label}</div>
                      {group.projects.length ? (
                        <ul className="project-status-list">
                          {group.projects.map((project) => (
                            <li key={project.projectId} className="project-status-item">
                              <strong>{project.projectName}</strong>
                              <span>
                                {project.startDate && project.endDate
                                  ? `${project.startDate} to ${project.endDate}`
                                  : 'Dates not set'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="empty-state small">No projects in this status.</p>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </section>

            {selectedProject && (
              <>
                <section className="panel dashboard-drilldown-panel" aria-label="Execution result drill-down">
                  <div className="panel-header">
                    <div>
                      <p className="eyebrow">{selectedProject.name}</p>
                      <h2>Execution status · click a count to view cases</h2>
                    </div>
                  </div>
                  <div className="dashboard-drilldown-grid">
                    {[
                      ['Pass', projectStats.pass, 'pass'],
                      ['Fail', projectStats.fail, 'fail'],
                      ['Blocked', projectStats.blocked, 'blocked'],
                      ['Not Run', projectStats.notRun, 'pending'],
                    ].map(([status, count, color]) => (
                      <button
                        type="button"
                        key={status}
                        className={`dashboard-drilldown-card ${color}`}
                        onClick={() => setDashboardDrilldownStatus(status)}
                      >
                        <span>{status}</span>
                        <strong>{count}</strong>
                      </button>
                    ))}
                  </div>
                </section>
                {dashboardDrilldownStatus && (
                  <div className="app-modal-backdrop" role="presentation" onClick={() => setDashboardDrilldownStatus('')}>
                    <section
                      className="app-modal dashboard-drilldown-modal"
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="dashboard-drilldown-title"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="app-modal-header">
                        <div>
                          <p className="eyebrow">{selectedProject.name}</p>
                          <h2 id="dashboard-drilldown-title">{dashboardDrilldownStatus} test cases</h2>
                        </div>
                        <CloseButton onClick={() => setDashboardDrilldownStatus('')} label="Close test case results" />
                      </div>
                      <div className="dashboard-drilldown-case-list">
                        {projectCaseEntries
                          .filter(({ testCase }) => getTestCaseSummaryStatus(testCase) === dashboardDrilldownStatus)
                          .map((entry) => (
                            <button
                              type="button"
                              key={`${entry.requirement.id}-${entry.testCase.id}`}
                              onClick={() => {
                                setSelectedModuleId(entry.module.id)
                                setSelectedSubModuleId(entry.subModule.id)
                                setSelectedRequirementId(entry.requirement.id)
                                setSelectedTestCaseId(entry.testCase.id)
                                setIsExecutionExpanded(true)
                                setDashboardDrilldownStatus('')
                                setActiveView('module')
                              }}
                            >
                              <strong>{entry.testCase.id}</strong>
                              <span>{entry.testCase.testScenario || entry.requirement.title || entry.requirement.id}</span>
                              <small>{entry.module.name} / {entry.subModule.name}</small>
                            </button>
                          ))}
                        {!projectCaseEntries.some(({ testCase }) => getTestCaseSummaryStatus(testCase) === dashboardDrilldownStatus) && (
                          <p className="empty-state small">No test cases match this status.</p>
                        )}
                      </div>
                    </section>
                  </div>
                )}

                <section className="dashboard-insights-grid">
                  <div className="panel execution-trend-panel">
                    <div className="panel-header">
                      <div>
                        <p className="eyebrow">EXECUTION HISTORY</p>
                        <h2>Pass / fail trend</h2>
                      </div>
                      <label className="trend-phase-filter">
                        <span>Compare phase</span>
                        <select aria-label="Execution trend phase" value={trendPhaseFilter} onChange={(event) => setTrendPhaseFilter(event.target.value)}>
                          <option value="all">All phases</option>
                          {testPhaseOptions.map((phase) => <option key={phase} value={phase}>{phase}</option>)}
                        </select>
                      </label>
                    </div>
                    {executionTrend.length ? (
                      <div className="execution-trend-list" aria-label="Execution results by date">
                        {executionTrend.slice(-14).map((day) => {
                          const total = day.Pass + day.Fail + day.Blocked
                          return (
                            <div className="execution-trend-day" key={day.date}>
                              <time dateTime={day.date}>{day.date}</time>
                              <div className="execution-trend-track" role="img" aria-label={`${total} results: ${day.Pass} Pass, ${day.Fail} Fail, ${day.Blocked} Blocked`}>
                                <i className="pass" style={{ flex: day.Pass || 0 }} />
                                <i className="fail" style={{ flex: day.Fail || 0 }} />
                                <i className="blocked" style={{ flex: day.Blocked || 0 }} />
                              </div>
                              <small>{day.Pass} pass · {day.Fail} fail · {day.Blocked} blocked</small>
                            </div>
                          )
                        })}
                      </div>
                    ) : <p className="empty-state small">Execution history will appear here after results are recorded.</p>}
                    <div className="phase-comparison-list" aria-label="Current result comparison by phase">
                      {phaseComparison.map(({ phase, counts }) => (
                        <div key={phase}>
                          <strong>{phase}</strong>
                          <span>{counts.Pass} pass</span>
                          <span>{counts.Fail} fail</span>
                          <span>{counts.Blocked} blocked</span>
                          <span>{counts['Not Run']} not run</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="panel high-risk-panel">
                    <div className="panel-header">
                      <div>
                        <p className="eyebrow">RISK PRIORITY · HIGH</p>
                        <h2>Needs attention</h2>
                      </div>
                    </div>
                    {highRiskCases.length ? (
                      <ul className="high-risk-case-list">
                        {highRiskCases.map(({ module, subModule, requirement, testCase }) => (
                          <li key={`${requirement.id}-${testCase.id}`}>
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedModuleId(module.id)
                                setSelectedSubModuleId(subModule.id)
                                setSelectedRequirementId(requirement.id)
                                setSelectedTestCaseId(testCase.id)
                                setIsExecutionExpanded(true)
                                setActiveView('module')
                              }}
                            >
                              <strong>{testCase.id}</strong>
                              <span>{testCase.testScenario || requirement.title || requirement.id}</span>
                              <small>{getTestCaseSummaryStatus(testCase)} · {module.name}</small>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="empty-state small">No high-priority cases are currently unpassed.</p>}
                  </div>
                </section>
              </>
            )}

            <section className="panel dashboard-calendar-panel">
              <div className="panel-header timeline-header">
                <div>
                  <p className="eyebrow">PROJECT CALENDAR</p>
                  <h2>{new Date().toLocaleString('default', { month: 'long', year: 'numeric' })}</h2>
                </div>
              </div>

              <div className="calendar-weekdays">
                {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day) => (
                  <span key={day}>{day}</span>
                ))}
              </div>

              <div className="calendar-grid">
                {dashboardCalendar.days.map((date) => {
                  const key = date.toDateString()
                  const entries = dashboardCalendar.dayMap.get(key) || []
                  const isCurrentMonth = date.getMonth() === new Date().getMonth()

                  return (
                    <div key={key} className={`calendar-cell ${isCurrentMonth ? 'current-month' : 'other-month'}`}>
                      <span className="calendar-date">{date.getDate()}</span>
                      <div className="calendar-events">
                        {entries.slice(0, 2).map((entry, index) => (
                          <span key={`${entry.projectName}-${index}`} className={`calendar-badge ${entry.colorClass}`}>
                            {entry.projectName}
                          </span>
                        ))}
                        {entries.length > 2 && <span className="calendar-more">+{entries.length - 2}</span>}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>

          </>
        )}

        {activeView === 'board' && hasFeaturePermission('test_board', 'view') && !selectedProject && user.role !== 'admin' && (
          <section className="panel project-board-selection project-board-empty-state" aria-labelledby="no-board-access-title">
            <span className="project-empty-state-icon" aria-hidden="true">▦</span>
            <div className="project-empty-state-copy">
              <p className="eyebrow">TEST BOARD</p>
              <h1 id="no-board-access-title">No board access assigned</h1>
              <p>Contact an Admin to assign your account to a project board.</p>
              <div className="project-empty-state-next-step">
                <strong>Next step</strong>
                <span>Ask them to open Admin → Projects → Edit project → Board access.</span>
              </div>
            </div>
          </section>
        )}

        {activeView === 'board' && hasFeaturePermission('test_board', 'view') && selectedProject && (
          <>
            <header className="project-header-bar board-page-header">
              <div className="board-project-summary">
                <div className="metric-card dashboard-total-card board-total-projects-card">
                  <span>Total Projects</span>
                  <strong>{projects.length}</strong>
                </div>
                {['Yet to Start', 'WIP', 'Delayed'].map((status) => {
                  const matchingProjects = projects.filter((project) => getProjectScheduleStatus(project) === status)
                  return (
                    <button
                      key={status}
                      type="button"
                      className={`board-schedule-status-card ${status.toLowerCase().replace(/\s+/g, '-')}`}
                      aria-label={`View ${status} projects, ${matchingProjects.length} total`}
                      aria-haspopup="dialog"
                      onClick={() => setBoardProjectStatusDialog(status)}
                    >
                      <span>{status}</span>
                      <strong>{matchingProjects.length}</strong>
                      <small className="board-schedule-view-prompt">View projects</small>
                    </button>
                  )
                })}
              </div>
            </header>

            {boardProjectStatusDialog && (() => {
              const matchingProjects = projects.filter((project) => getProjectScheduleStatus(project) === boardProjectStatusDialog)
              return (
                <div className="board-status-project-backdrop" role="presentation" onClick={() => setBoardProjectStatusDialog('')}>
                  <section
                    className="board-status-project-dialog"
                    role="dialog"
                    aria-modal="true"
                    aria-labelledby="board-status-project-title"
                    onClick={(event) => event.stopPropagation()}
                  >
                    <header className="board-status-project-header">
                      <div>
                        <p className="eyebrow">PROJECT SCHEDULE</p>
                        <h2 id="board-status-project-title">{boardProjectStatusDialog} Projects</h2>
                        <p>{matchingProjects.length} project{matchingProjects.length === 1 ? '' : 's'}</p>
                      </div>
                      <button type="button" className="project-analytics-close" aria-label="Close project list" onClick={() => setBoardProjectStatusDialog('')}>×</button>
                    </header>
                    <div className="board-status-project-list">
                      {matchingProjects.map((project) => (
                        <article key={project.id}>
                          <b title={project.name}>{project.name}</b>
                          <small>{project.startDate || 'No start'} to {project.endDate || 'No end'}</small>
                        </article>
                      ))}
                      {!matchingProjects.length && <p className="board-status-project-empty">No projects in this status.</p>}
                    </div>
                  </section>
                </div>
              )
            })()}

            <div className="board-project-selector">
              <label htmlFor="board-project-select">Project test tracker</label>
              <select
                id="board-project-select"
                value={selectedProject.id}
                onChange={(event) => chooseBoardProject(event.target.value)}
              >
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>{project.name}</option>
                ))}
              </select>
            </div>

            <section className="board-team-selector" aria-label={`${selectedProject.name} team boards`}>
              {getProjectBoards(selectedProjectRecord).map((board) => {
                const boardStats = getProjectStats({ ...selectedProjectRecord, ...board })
                const boardWorkflow = getWorkflowTemplate(selectedProjectRecord)
                return (
                  <button
                    type="button"
                    key={board.id}
                    className={`board-team-selector-card${selectedBoard?.id === board.id ? ' active' : ''}`}
                    aria-pressed={selectedBoard?.id === board.id}
                    onClick={() => openProjectBoard(selectedProject.id, board.id, 'board')}
                  >
                    <span>{board.name}</span>
                    <strong>{boardStats.totalTestCases} test cases</strong>
                    <small>{boardWorkflow === 'flat'
                      ? 'Flat test case board'
                      : `${boardStats.modules} ${boardWorkflow === 'agile' ? 'epics' : 'modules'} · ${boardStats.subModules} ${boardWorkflow === 'agile' ? 'stories' : 'submodules'}`}</small>
                  </button>
                )
              })}
            </section>

            <section className="board-panel panel">
              <div className="panel-header board-panel-heading">
                <div>
                  <p className="eyebrow">PROJECT TEST TRACKER</p>
                  <h2>{selectedProject.name} execution status</h2>
                </div>
                <div className="board-panel-heading-actions">
                  <span className="board-live-indicator"><i /> Live project data</span>
                  <label className="board-phase-filter">
                    <span>Results phase</span>
                    <select
                      aria-label="Filter project overview by test phase"
                      value={boardPhaseFilter}
                      onChange={(event) => setBoardPhaseFilter(event.target.value)}
                    >
                      <option value="all">All phases</option>
                      {testPhaseOptions.map((phase) => <option key={phase} value={phase}>{phase}</option>)}
                    </select>
                  </label>
                  {canExportData && (
                    <>
                      <button
                        type="button"
                        className="primary-button small export-excel-button"
                        onClick={() => exportPhaseToExcel(boardPhaseFilter)}
                        disabled={!selectedCases.length}
                        title={`Export ${boardPhaseFilter === 'all' ? 'all phases' : boardPhaseFilter} results`}
                      >
                        <ExportIcon />Export {boardPhaseFilter === 'all' ? 'All Phases' : boardPhaseFilter} Excel
                      </button>
                      <button
                        type="button"
                        className="primary-button small export-excel-button"
                        onClick={() => exportUatToExcel(true)}
                        disabled={!uatCaseEntries.length}
                        title="Export UAT test case execution"
                      >
                        <ExportIcon />Export UAT Excel
                      </button>
                    </>
                  )}
                </div>
              </div>
              <div className="selected-project-progress-row">
                <div className="selected-project-progress-card">
                  <span>Project timeline</span>
                  <strong>{selectedProject.name}</strong>
                  <small>{selectedProject.startDate || 'No start'} to {selectedProject.endDate || 'No end'} · {getProjectDateProgress(selectedProject)}% elapsed</small>
                  <i><b style={{ width: `${getProjectDateProgress(selectedProject)}%` }} /></i>
                </div>
                <div className="selected-project-execution-card">
                  <span>Execution complete by phase</span>
                  <PhaseCompletionSummary stats={projectStats.phaseCompletion} />
                </div>
              </div>
              <div className="project-execution-status-grid">
                {(workflowTemplate === 'structured' || projectStats.modules > 0) && <div className="project-execution-status-card modules-status-card"><span>{isAgileWorkflow ? 'Epics' : 'Modules'}</span><strong>{projectStats.modules}</strong><small>Available in project</small></div>}
                {(workflowTemplate === 'structured' || projectStats.subModules > 0) && <div className="project-execution-status-card submodules-status-card"><span>{isAgileWorkflow ? 'Stories' : 'Submodules'}</span><strong>{projectStats.subModules}</strong><small>Available in project</small></div>}
                <div className="project-execution-status-card cases-status-card"><span>Test cases</span><strong>{boardPhaseStats.totalTestCases}</strong><small>Total tracked</small></div>
                {[['Not Run', 'notRun', 'not-run-status-card', 'Awaiting execution'], ['Pass', 'pass', 'pass-status-card', 'Verified results'], ['Fail', 'fail', 'fail-status-card', 'Needs attention'], ['Blocked', 'blocked', 'blocked-status-card', 'Waiting on a dependency']].map(([label, key, className, description]) => (
                  <button
                    type="button"
                    key={key}
                    className={`project-execution-status-card ${className} phase-status-drilldown-card`}
                    aria-label={`View ${boardPhaseFilter === 'all' ? 'all phase' : boardPhaseFilter} ${label} test cases: ${boardPhaseStats[key]}`}
                    onClick={() => setPhaseStatusDrilldown(label)}
                  >
                    <span>{label} · {boardPhaseFilter === 'all' ? 'all phases' : boardPhaseFilter}</span>
                    <strong>{boardPhaseStats[key]}</strong>
                    <small>{description} · View cases</small>
                  </button>
                ))}
              </div>
              <div className="project-execution-charts">
                <div className="project-chart-panel board-outcome-panel">
                  <div className="panel-header"><h3>Execution outcome mix · {boardPhaseFilter === 'all' ? 'All phases' : boardPhaseFilter}</h3><span>{boardPhaseStats.totalTestCases} test cases</span></div>
                  <div className="project-analytics-pie-content board-outcome-pie-content">
                    <div
                      className="project-analytics-pie"
                      role="img"
                      aria-label={`Test case status: ${projectStatusItems.map((item) => `${item.count} ${item.label}`).join(', ')}`}
                      style={{
                        background: boardPhaseStats.totalTestCases
                          ? `conic-gradient(${projectStatusPie.stops.join(', ')})`
                          : 'conic-gradient(#e8edf4 0deg 360deg)',
                      }}
                    >
                      <div><strong>{boardPhaseStats.totalTestCases}</strong><span>test cases</span></div>
                    </div>
                    <div className="project-analytics-pie-legend">
                      {projectStatusItems.map((item) => (
                        <div key={item.label}>
                          <i className={item.className} />
                          <span>{item.label}</span>
                          <strong>{item.count}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="project-chart-panel phase-outcomes-panel">
                  <div className="panel-header"><h3>Results by phase</h3><span>Latest result per test case</span></div>
                  <div className="phase-outcome-legend">
                    {executionOptions.map((status) => (
                      <span key={status} className={`phase-outcome-legend-${status.toLowerCase().replace(/\s+/g, '-')}`}>
                        <i />{status}
                      </span>
                    ))}
                  </div>
                  <div className="phase-outcome-rows">
                    {visiblePhaseOutcomeStats.map(({ phase, counts }) => (
                      <div className="phase-outcome-row" key={phase}>
                        <strong>{phase}</strong>
                        <div className="phase-outcome-stacked" role="img" aria-label={`${phase}: ${executionOptions.map((status) => `${counts[status]} ${status}`).join(', ')}`}>
                          {executionOptions.map((status) => (
                            <i
                              key={status}
                              className={`phase-outcome-${status.toLowerCase().replace(/\s+/g, '-')}`}
                              style={{ flexGrow: counts[status] }}
                            />
                          ))}
                        </div>
                        <span>{executionOptions.map((status) => `${counts[status]} ${status.toLowerCase()}`).join(' · ')}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </>
        )}

        {activeView === 'admin' && user.role === 'admin' && (
          <>
            <header className="topbar">
              <div>
                <h1>Administration</h1>
                <p className="header-supporting-text">Manage users, projects, role permissions, and activity history.</p>
              </div>
            </header>

            <nav className="project-workspace-tabs admin-workspace-tabs" aria-label="Administration sections">
              <button type="button" aria-current={adminAction === 'user' ? 'page' : undefined} className={`project-workspace-tab${adminAction === 'user' ? ' active' : ''}`} onClick={() => { setAdminAction('user'); setNewUser({ name: '', username: '', password: '', role: 'viewer' }); setShowAddUserForm(false); setShowAddProjectForm(false); resetNewProjectForm(); setAdminStatus('') }}>Users</button>
              <button type="button" aria-current={adminAction === 'project' ? 'page' : undefined} className={`project-workspace-tab${adminAction === 'project' ? ' active' : ''}`} onClick={() => { setAdminAction('project'); setNewUser({ name: '', username: '', password: '', role: 'viewer' }); setShowAddUserForm(false); setShowAddProjectForm(false); resetNewProjectForm(); setAdminStatus('') }}>Projects</button>
              <button type="button" aria-current={adminAction === 'access-control' ? 'page' : undefined} className={`project-workspace-tab${adminAction === 'access-control' ? ' active' : ''}`} onClick={() => { setAdminAction('access-control'); setNewUser({ name: '', username: '', password: '', role: 'viewer' }); setShowAddUserForm(false); setShowAddProjectForm(false); resetNewProjectForm(); setAdminStatus('') }}>Access Control</button>
              <button type="button" aria-current={adminAction === 'history' ? 'page' : undefined} className={`project-workspace-tab${adminAction === 'history' ? ' active' : ''}`} onClick={() => { setAdminAction('history'); setNewUser({ name: '', username: '', password: '', role: 'viewer' }); setShowAddUserForm(false); setShowAddProjectForm(false); resetNewProjectForm(); setAdminStatus(''); void refreshActivityLogs() }}>History</button>
              {adminAction === 'user' && <button type="button" className="primary-button small admin-tab-action" onClick={() => {
                setNewUser({ name: '', username: '', password: '', role: 'viewer' })
                setAdminStatus('')
                setShowAddUserForm((visible) => !visible)
              }}>{showAddUserForm ? 'Cancel' : 'Create User'}</button>}
              {adminAction === 'project' && <button type="button" className="primary-button small admin-tab-action" onClick={() => {
                resetNewProjectForm()
                setAdminStatus('')
                setShowAddProjectForm((visible) => !visible)
              }}>{showAddProjectForm ? 'Cancel' : 'Create Project'}</button>}
              {adminAction === 'access-control' && <button type="button" className="primary-button small admin-tab-action" onClick={() => void saveAccessControl()} disabled={isSavingAccessControl}>
                {isSavingAccessControl ? 'Saving…' : 'Save changes'}
              </button>}
            </nav>
            {adminStatus && <p className="admin-action-status" role="status">{adminStatus}</p>}

            {adminAction === 'access-control' && (
              <section className="access-control-page">
                {accessControlStatus && <p className={`admin-action-status${accessControlStatus === 'Access permissions saved.' ? '' : ' access-control-error'}`} role={accessControlStatus === 'Access permissions saved.' ? 'status' : 'alert'}>{accessControlStatus}</p>}
                <section className="access-control-workspace" aria-label="Role permissions">
                  <aside className="access-control-module-nav" aria-label="Modules and screens">
                    <div className="access-control-nav-heading">
                      <span className="access-control-section-eyebrow">PERMISSIONS</span>
                      <h2>Modules</h2>
                      <p>Choose a screen to manage its actions.</p>
                    </div>
                    <nav className="access-control-module-list" aria-label="Permission modules">
                      {accessControlModules.map((module) => {
                        const isExpanded = expandedAccessModule === module.key
                        return (
                          <section className={`access-control-module${isExpanded ? ' expanded' : ''}`} key={module.key}>
                            <button
                              type="button"
                              className="access-control-module-toggle"
                              aria-expanded={isExpanded}
                              aria-controls={`access-control-module-${module.key}`}
                              onClick={() => {
                                setExpandedAccessModule(isExpanded ? '' : module.key)
                                if (!isExpanded && !module.features.includes(selectedAccessFeatureKey)) {
                                  restoreSavedFeaturePermissions(selectedAccessFeatureKey)
                                  setSelectedAccessFeatureKey(module.features[0])
                                }
                              }}
                            >
                              <span className="access-control-module-mark" aria-hidden="true">{module.label.slice(0, 1)}</span>
                              <span className="access-control-module-name">
                                <strong>{module.label}</strong>
                                <small>{module.features.length} {module.features.length === 1 ? 'screen' : 'screens'}</small>
                              </span>
                              <span className={`access-control-module-chevron${isExpanded ? ' open' : ''}`} aria-hidden="true" />
                            </button>
                            {isExpanded && (
                              <div className="access-control-screen-list" id={`access-control-module-${module.key}`}>
                                {module.features.map((featureKey) => {
                                  const feature = accessControlFeatures.find((item) => item.key === featureKey)
                                  if (!feature) return null
                                  const configurableActions = feature.actions.filter((action) => !feature.adminOnly && !action.adminOnly)
                                  const enabledActions = configurableActions.filter((action) => Boolean(featurePermissionMatrix[accessControlRole]?.[feature.key]?.[action.key]))
                                  const summary = accessControlRole === 'admin'
                                    ? 'Full access'
                                    : feature.adminOnly
                                      ? 'Admin only'
                                      : `${enabledActions.length}/${configurableActions.length} allowed`
                                  return (
                                    <button
                                      type="button"
                                      className={`access-control-screen-link${selectedAccessFeature.key === feature.key ? ' active' : ''}`}
                                      aria-current={selectedAccessFeature.key === feature.key ? 'page' : undefined}
                                      key={feature.key}
                                      onClick={() => {
                                        if (selectedAccessFeature.key === feature.key) return
                                        restoreSavedFeaturePermissions(selectedAccessFeature.key)
                                        setSelectedAccessFeatureKey(feature.key)
                                      }}
                                    >
                                      <span className="access-control-screen-indicator" aria-hidden="true" />
                                      <span className="access-control-screen-name">{feature.label}</span>
                                      <small>{summary}</small>
                                    </button>
                                  )
                                })}
                              </div>
                            )}
                          </section>
                        )
                      })}
                    </nav>
                  </aside>

                  <section className="access-control-editor" aria-label={`${selectedAccessFeature.label} permissions`}>
                    <header className="access-control-editor-heading">
                      <div>
                        <div className="access-control-breadcrumb">
                          <span>{selectedAccessModule?.label || 'Module'}</span>
                          <span aria-hidden="true">/</span>
                          <span>{selectedAccessFeature.label}</span>
                        </div>
                        <h2>{selectedAccessFeature.label}</h2>
                        <p>Save changes to apply permissions. Unsaved changes are discarded when you switch screens.</p>
                      </div>
                      <span className={`access-control-screen-badge${selectedAccessFeature.adminOnly ? ' locked' : ''}`}>
                        {selectedAccessFeature.adminOnly ? 'Admin controlled' : 'Screen permissions'}
                      </span>
                    </header>

                    <div className="access-control-role-tabs" role="tablist" aria-label="Role">
                      {[
                        { role: 'admin', label: 'Admin', initials: 'A' },
                        { role: 'qa_engineer', label: 'QA Engineer', initials: 'QA' },
                        { role: 'viewer', label: 'Viewer', initials: 'V' },
                      ].map(({ role, label, initials }) => (
                        <button
                          type="button"
                          role="tab"
                          id={`access-control-tab-${role}`}
                          aria-selected={accessControlRole === role}
                          aria-controls="access-control-permissions-panel"
                          className={`access-control-role-tab${accessControlRole === role ? ' active' : ''}`}
                          key={role}
                          onClick={() => setAccessControlRole(role)}
                        >
                          <span className="access-control-role-avatar" aria-hidden="true">{initials}</span>
                          <span>{label}</span>
                          {role === 'admin' && <span className="access-control-role-lock">Fixed</span>}
                        </button>
                      ))}
                    </div>

                    <div
                      id="access-control-permissions-panel"
                      className="access-control-permissions-panel"
                      role="tabpanel"
                      aria-labelledby={`access-control-tab-${accessControlRole}`}
                      tabIndex={0}
                    >
                      {selectedAccessFeature.key === 'test_board' && (
                        <p className="access-control-board-help">
                          This permission controls Test Board visibility. QA Engineers and Viewers also need per-project board assignments; Viewers remain read-only.
                        </p>
                      )}
                      {accessControlRole === 'admin' && (
                        <div className="access-control-notice">
                          <span className="access-control-notice-icon" aria-hidden="true">✓</span>
                          <p><strong>Admin always has full access.</strong> Admin permissions are fixed and cannot be changed here.</p>
                        </div>
                      )}
                      {accessControlRole === 'viewer' && !selectedAccessFeature.adminOnly && (
                        <div className="access-control-notice">
                          <span className="access-control-notice-icon" aria-hidden="true">i</span>
                          <p><strong>Viewer access is view-only.</strong> Other actions are disabled for this role.</p>
                        </div>
                      )}
                      {selectedAccessFeature.adminOnly && accessControlRole !== 'admin' && (
                        <div className="access-control-notice restricted">
                          <span className="access-control-notice-icon" aria-hidden="true">!</span>
                          <p><strong>Admin-only screen.</strong> This screen cannot be granted to other roles.</p>
                        </div>
                      )}

                      <section className="access-control-action-section">
                        <header className="access-control-action-heading">
                          <div>
                            <h3>Core permissions</h3>
                            <p>Control who can view, create, edit, and delete on this screen.</p>
                          </div>
                          <span className="access-control-action-count">
                            {selectedAccessFeature.actions.filter((action) => accessControlCoreActions.has(action.key)).length} actions
                          </span>
                        </header>
                        <div className="access-control-action-grid">
                          {selectedAccessFeature.actions.filter((action) => accessControlCoreActions.has(action.key)).map(renderAccessControlAction)}
                        </div>
                      </section>

                      {selectedAccessFeature.actions.some((action) => !accessControlCoreActions.has(action.key)) && (
                        <section className="access-control-action-section additional">
                          <header className="access-control-action-heading">
                            <div>
                              <h3>Additional actions</h3>
                              <p>Fine-grained workflow actions available on this screen.</p>
                            </div>
                          </header>
                          <div className="access-control-action-grid">
                            {selectedAccessFeature.actions.filter((action) => !accessControlCoreActions.has(action.key)).map(renderAccessControlAction)}
                          </div>
                        </section>
                      )}
                    </div>
                  </section>
                </section>
              </section>
            )}

            {adminAction === 'project' && showAddProjectForm && (
              <section className="panel project-backup-panel" aria-labelledby="project-backup-title">
                <div className="panel-header">
                  <div>
                    <p className="eyebrow">DATA RECOVERY</p>
                    <h2 id="project-backup-title">Project backup</h2>
                  </div>
                </div>
                <p>Export or restore project data only. User accounts, credentials, and sessions are never included.</p>
                <div className="project-backup-actions">
                  <button type="button" className="secondary-button" onClick={() => void downloadProjectBackup()}>
                    <ExportIcon />Export project backup
                  </button>
                  <button type="button" className="secondary-button" onClick={() => backupFileInputRef.current?.click()}>
                    Restore from backup
                  </button>
                  <input
                    ref={backupFileInputRef}
                    type="file"
                    accept="application/json,.json"
                    aria-label="Select project backup file"
                    onChange={restoreProjectBackupFile}
                    hidden
                  />
                </div>
                {backupStatus && <p className="backup-status" role="status">{backupStatus}</p>}
              </section>
            )}

            {adminAction === 'user' && showAddUserForm && (
              <section className="panel project-create-panel admin-create-panel">
                <div className="panel-header">
                  <h2>Create New User</h2>
                </div>
                <form onSubmit={handleCreateUser} className="inline-form project-form-grid admin-user-create-form">
                  <ClearableInput
                    type="text"
                    placeholder="Full name"
                    autoComplete="name"
                    maxLength={100}
                    required
                    value={newUser.name}
                    onChange={(event) => setNewUser((current) => ({ ...current, name: event.target.value }))}
                  />
                  <ClearableInput
                    type="text"
                    placeholder="Username"
                    autoComplete="username"
                    minLength={3}
                    maxLength={32}
                    pattern="[a-zA-Z0-9._\-]{3,32}"
                    required
                    value={newUser.username}
                    onChange={(event) => setNewUser((current) => ({ ...current, username: event.target.value }))}
                  />
                  <PasswordField
                    type="password"
                    placeholder="Password"
                    autoComplete="new-password"
                    minLength={minimumPasswordLength}
                    maxLength={128}
                    required
                    value={newUser.password}
                    onChange={(event) => setNewUser((current) => ({ ...current, password: event.target.value }))}
                  />
                  <label>
                    <span>Permissions</span>
                    <select
                      value={newUser.role}
                      onChange={(event) => setNewUser((current) => ({ ...current, role: event.target.value }))}
                    >
                      <option value="viewer">Viewer</option>
                      <option value="qa_engineer">QA Engineer</option>
                      <option value="admin">Admin</option>
                    </select>
                  </label>
                  <p className="permission-help">
                    Admin has immutable full access. QA Engineer and Viewer start with the existing role defaults; Admins can change ordinary global actions in Access Control. User/role administration, project administration, backups, approvals, repository deletion, and automation-code export retain their security restrictions.
                  </p>
                  <button type="submit" className="primary-button" disabled={!canCreateUser}>
                    Save User
                  </button>
                </form>
              </section>
            )}

            {adminAction === 'project' && showAddProjectForm && (
              <section className="panel project-create-panel admin-create-panel">
                <div className="panel-header">
                  <h2>Create New Project</h2>
                </div>
                <form onSubmit={handleAddProject} className="project-create-form">
                  <div className="project-create-form-row">
                    <ClearableInput
                      type="text"
                      placeholder="Enter project name"
                      maxLength={120}
                      value={newProjectName}
                      onChange={(event) => setNewProjectName(event.target.value)}
                    />
                    <label className="project-create-gitlab-field">
                      <span>GitLab Project Home URL <small>(Optional)</small></span>
                      <ClearableInput
                        type="url"
                        className="project-create-gitlab-url"
                        placeholder="https://gitlab.company.com/group/project"
                        aria-label="GitLab project home URL (optional)"
                        value={newProjectGitLabUrl}
                        onChange={(event) => setNewProjectGitLabUrl(event.target.value)}
                      />
                    </label>
                    <ClearableInput
                      type="date"
                      aria-label="Project start date"
                      aria-invalid={projectDateRangeInvalid || undefined}
                      required
                      value={newProjectStartDate}
                      max={newProjectEndDate || undefined}
                      onChange={(event) => setNewProjectStartDate(event.target.value)}
                    />
                    <ClearableInput
                      type="date"
                      aria-label="Project end date"
                      aria-invalid={projectDateRangeInvalid || undefined}
                      required
                      value={newProjectEndDate}
                      min={newProjectStartDate || undefined}
                      onChange={(event) => setNewProjectEndDate(event.target.value)}
                    />
                    <label className="project-workflow-field" title="Project workflow">
                      <select
                        aria-label="Project workflow"
                        value={newProjectWorkflowTemplate}
                        onChange={(event) => setNewProjectWorkflowTemplate(event.target.value)}
                      >
                        <option value="structured">Structured</option>
                        <option value="flat">Flat</option>
                        <option value="agile">Agile</option>
                      </select>
                    </label>
                    <label className="project-board-count-field">
                      <input
                        type="number"
                        aria-label="Number of team boards"
                        placeholder="Boards (1-50)"
                        min={1}
                        max={50}
                        required
                        value={newProjectBoardCount}
                        onChange={(event) => setNewProjectBoardCount(Number(event.target.value))}
                      />
                    </label>
                    {projectDateRangeInvalid && (
                      <p className="project-create-date-error" role="alert">
                        End date must be on or after the start date.
                      </p>
                    )}
                    <button type="submit" className="primary-button" disabled={!canCreateProject || projectFormSaveStatus === 'saving'}>
                      {projectFormSaveStatus === 'saving' ? 'Saving…' : 'Save Project'}
                    </button>
                  </div>
                  {projectFormSaveStatus !== 'idle' && (
                    <SaveStateIndicator status={projectFormSaveStatus} className="project-form-save-state" />
                  )}
                  <section className="project-board-assignment-panel" aria-label="Assign board access">
                    <div>
                      <h3>Board access</h3>
                      <p>Choose which QA Engineers and Viewers can access each team board. Viewers remain read-only.</p>
                    </div>
                    <BoardAccessAssignments
                      boards={Array.from({
                        length: Number.isInteger(newProjectBoardCount)
                          ? Math.min(Math.max(newProjectBoardCount, 0), 50)
                          : 0,
                      }, (_, index) => ({ id: String(index), name: getTeamBoardName(index) }))}
                      users={users}
                      getAssignedUserIds={(_board, index) => newProjectBoardAssignments[index] ?? []}
                      onToggle={(_board, index, userId, assigned) => setNewProjectBoardAssignments((current) => {
                        const nextIds = new Set(current[index] ?? [])
                        if (assigned) nextIds.add(userId)
                        else nextIds.delete(userId)
                        return { ...current, [index]: [...nextIds] }
                      })}
                    />
                  </section>
                  <p className="gitlab-settings-help">Use the GitLab project home page URL, not an issue URL or a .git clone URL. It enables prefilled issue forms for failed tests.</p>
                </form>
              </section>
            )}

            {adminAction === 'user' && <section className="panel admin-user-management-panel">
                <div className="panel-header">
                  <div><h2>User Management</h2></div>
                  <ClearableInput type="search" className="admin-user-search" aria-label="Search users by name, username, or role" placeholder="Search users" value={adminUserSearch} onChange={(event) => setAdminUserSearch(event.target.value)} />
                </div>

                <div className="admin-project-timeline-list admin-user-list admin-table-scroll">
                <div className="admin-project-table admin-user-table">
                    <div className="admin-project-table-header">
                      <span>Name</span>
                      <span>Username</span>
                      <span>Role</span>
                      <span>Actions</span>
                    </div>

                    {filteredAdminUsers.map((entry) => (
                      <div key={entry.id} className="admin-project-table-row">
                        <span className="project-name-cell" title={entry.name}>{entry.name}</span>
                        <span className="project-date-cell">{entry.username}</span>
                        <span className={`project-status-badge ${entry.role.toLowerCase().replace(/\s+/g, '-')}`}>
                          {entry.role === 'qa_engineer' ? 'QA Engineer' : entry.role}
                        </span>
                        <span className="project-actions-cell">
                          <div className="row-actions compact-actions">
                            <button
                              type="button"
                              className="action-button"
                              aria-label={`Edit user ${entry.name}`}
                              title="Edit user"
                              onClick={() => handleEditUser(entry)}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                <path d="m12.9 3.6 3.5 3.5M4 16l3.2-.7L16 6.5a1.8 1.8 0 0 0-2.5-2.5L4.7 12.8 4 16Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="action-button danger"
                              aria-label={`Delete user ${entry.name}`}
                              title="Delete user"
                              onClick={() => handleDeleteUser(entry.id)}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                <path d="M3.5 5.5h13M8 5.5V3.7h4v1.8m3.3 0-.6 10.2H5.3L4.7 5.5m3.1 3v4.6m4.4-4.6v4.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>
                          </div>
                        </span>
                      </div>
                    ))}
                    {!filteredAdminUsers.length && <div className="activity-log-empty">No users match your search.</div>}
                  </div>
                </div>
            </section>}

            {editUserForm && (
              <div className="app-modal-backdrop" role="presentation">
                <form
                  className="app-modal edit-modal"
                  onSubmit={saveUserEdit}
                  onClick={(event) => event.stopPropagation()}
                >
                  <div className="app-modal-header">
                    <div>
                      <p className="eyebrow">USER MANAGEMENT</p>
                      <h2>Edit User</h2>
                    </div>
                    <CloseButton onClick={() => setEditUserForm(null)} label="Close edit user dialog" />
                  </div>
                  <label>
                    Full Name
                    <ClearableInput
                      value={editUserForm.name}
                      maxLength={100}
                      required
                      onChange={(event) => setEditUserForm((current) => ({ ...current, name: event.target.value }))}
                    />
                  </label>
                  <label>
                    Username
                    <ClearableInput
                      value={editUserForm.username}
                      minLength={3}
                      maxLength={32}
                      pattern="[a-zA-Z0-9._\-]{3,32}"
                      required
                      onChange={(event) => setEditUserForm((current) => ({ ...current, username: event.target.value }))}
                    />
                  </label>
                  <label>
                    New Password
                    <PasswordField
                      type="password"
                      autoComplete="new-password"
                      minLength={minimumPasswordLength}
                      maxLength={128}
                      placeholder="Leave blank to keep the current password"
                      value={editUserForm.password}
                      onChange={(event) => setEditUserForm((current) => ({ ...current, password: event.target.value }))}
                    />
                  </label>
                  <label>
                    Permissions
                    <select
                      value={editUserForm.role}
                      onChange={(event) => setEditUserForm((current) => ({ ...current, role: event.target.value }))}
                    >
                      <option value="viewer">Viewer - read only</option>
                      <option value="qa_engineer">QA Engineer - execute and update results</option>
                      <option value="admin">Admin - full access</option>
                    </select>
                  </label>
                  <div className="app-modal-actions">
                    <button type="button" className="secondary-button" onClick={() => setEditUserForm(null)}>Cancel</button>
                    <button type="submit" className="primary-button" disabled={!hasEditUserChanges}>Save User</button>
                  </div>
                </form>
              </div>
            )}

            {adminAction === 'project' && <section className="panel admin-project-management-panel">
                <div className="panel-header">
                  <div><h2>Project Timeline</h2></div>
                  <div className="admin-project-tools">
                    <ClearableInput type="search" aria-label="Search projects" placeholder="Search projects" value={adminProjectSearch} onChange={(event) => setAdminProjectSearch(event.target.value)} />
                    <select className="admin-sort-control" aria-label="Sort projects" value={adminProjectSort} onChange={(event) => setAdminProjectSort(event.target.value)}>
                      <option value="none">None</option>
                      <option value="name-asc">Name A–Z</option>
                      <option value="name-desc">Name Z–A</option>
                      <option value="status-asc">Status A–Z</option>
                      <option value="status-desc">Status Z–A</option>
                      <option value="endDate-asc">End date earliest first</option>
                      <option value="endDate-desc">End date latest first</option>
                    </select>
                  </div>
                </div>

                <div className="admin-project-timeline-list admin-project-list admin-table-scroll">
                  <div className="admin-project-table">
                    <div className="admin-project-table-header">
                      <span>Project</span>
                      <span>Dates</span>
                      <span>Status</span>
                      <span>Actions</span>
                    </div>

                    {filteredAdminProjects.map((entry) => (
                      <div key={entry.projectId} className="admin-project-table-row">
                        <span className="project-name-cell" title={entry.projectName}>{entry.projectName}</span>
                        <span className="project-date-cell">
                          {entry.startDate && entry.endDate ? `${entry.startDate} to ${entry.endDate}` : 'Dates not set'}
                        </span>
                        <span className={`project-status-badge ${entry.scheduleStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                          {entry.scheduleStatus}
                        </span>
                        <span className="project-actions-cell">
                          <div className="row-actions compact-actions">
                            {!entry.archived && <button
                              type="button"
                              className="action-button"
                              aria-label={`Edit project ${entry.projectName}`}
                              title="Edit project"
                              onClick={() => handleProjectEdit(entry.projectId)}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                <path d="m12.9 3.6 3.5 3.5M4 16l3.2-.7L16 6.5a1.8 1.8 0 0 0-2.5-2.5L4.7 12.8 4 16Z" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>}
                            {entry.archived ? (
                              <>
                                <button
                                  type="button"
                                  className="action-button"
                                  aria-label={`Restore project ${entry.projectName}`}
                                  title="Restore project"
                                  onClick={() => void handleProjectArchive(entry.projectId, false)}
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                    <path d="M4 8a6.5 6.5 0 1 1-.2 4M4 4v4h4m2-1v4l2.5 1.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className="action-button danger"
                                  aria-label={`Permanently delete project ${entry.projectName}`}
                                  title="Permanently delete project"
                                  onClick={() => requestPermanentProjectDelete(projects.find((project) => project.id === entry.projectId))}
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                    <path d="M3.5 5.5h13M8 5.5V3.7h4v1.8m3.3 0-.6 10.2H5.3L4.7 5.5m3.1 3v4.6m4.4-4.6v4.6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                                  </svg>
                                </button>
                              </>
                            ) : <>
                            <button
                              type="button"
                              className="action-button"
                              aria-label={`Archive project ${entry.projectName}`}
                              title="Archive project"
                              onClick={() => void handleProjectArchive(entry.projectId, true)}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                <path d="M3 5.5h14l-1 11H4l-1-11Zm-1-3h16v3H2v-3Zm5 6h6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              className="action-button admin-open-board"
                              aria-label={`Open Test Board for ${entry.projectName}`}
                              title="Open Test Board"
                              onClick={() => {
                                setSelectedProjectId(entry.projectId)
                                setIsProjectWorkspaceOpen(false)
                                setActiveView('board')
                              }}
                            >
                              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                <rect x="3" y="3" width="5.5" height="14" rx="1" stroke="currentColor" strokeWidth="1.5" />
                                <rect x="11.5" y="3" width="5.5" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                                <rect x="11.5" y="11" width="5.5" height="6" rx="1" stroke="currentColor" strokeWidth="1.5" />
                              </svg>
                            </button>
                            </>}
                          </div>
                        </span>
                      </div>
                    ))}
                  </div>
                  {!filteredAdminProjects.length && (
                    <div className="admin-project-empty-state" role="status">
                      <span className="project-empty-state-icon" aria-hidden="true">▦</span>
                      <div>
                        <h3>{projects.length ? 'No matching projects' : 'No projects yet'}</h3>
                        <p>{projects.length
                          ? 'Try another search or clear the current search to see your projects.'
                          : 'Create a project to start organizing boards, test cases, and assignments.'}</p>
                      </div>
                      {projects.length ? (
                        <button type="button" className="secondary-button small" onClick={() => setAdminProjectSearch('')}>
                          Clear search
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="primary-button small"
                          onClick={() => {
                            resetNewProjectForm()
                            setAdminStatus('')
                            setShowAddProjectForm(true)
                          }}
                        >
                          Create first project
                        </button>
                      )}
                    </div>
                  )}
                </div>
            </section>}

            {adminAction === 'history' && (
                <section className="panel admin-history-panel" aria-labelledby="activity-log-title">
                  <div className="panel-header">
                    <div>
                      <h2 id="activity-log-title">History &amp; Activity Log</h2>
                    </div>
                  </div>

                  <div className="activity-log-filters">
                    <label>Project
                      <select value={activityProjectId} onChange={(event) => setActivityProjectId(event.target.value)}>
                        <option value="all">All projects</option>
                        {projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
                      </select>
                    </label>
                    <label>Person
                      <select value={activityActor} onChange={(event) => setActivityActor(event.target.value)}>
                        <option value="all">All people</option>
                        {activityActors.map((actor) => <option key={actor} value={actor}>{actor}</option>)}
                      </select>
                    </label>
                    <label>From date<ClearableInput type="date" max={activityTo || undefined} aria-invalid={activityDateRangeInvalid || undefined} value={activityFrom} onChange={(event) => setActivityFrom(event.target.value)} /></label>
                    <label>To date<ClearableInput type="date" min={activityFrom || undefined} aria-invalid={activityDateRangeInvalid || undefined} value={activityTo} onChange={(event) => setActivityTo(event.target.value)} /></label>
                    {(activityFrom || activityTo || activityProjectId !== 'all' || activityActor !== 'all') && (
                      <button type="button" className="secondary-button small" onClick={() => {
                        setActivityFrom('')
                        setActivityTo('')
                        setActivityProjectId('all')
                        setActivityActor('all')
                      }}>Clear filters</button>
                    )}
                    {activityDateRangeInvalid && <p className="activity-log-date-error" role="alert">To date must be on or after the From date.</p>}
                    <span className="activity-log-count">
                      Showing {filteredActivityLogs.length} of {activityLogs.length} activities
                    </span>
                  </div>

                  <div className="admin-project-timeline-list activity-log-list admin-table-scroll">
                    <div className="admin-project-table">
                      <div className="admin-project-table-header">
                        <span>When</span>
                        <span>User</span>
                        <span>Action</span>
                        <span>Details</span>
                      </div>

                      {filteredActivityLogs.length ? (
                        filteredActivityLogs.map((entry) => (
                          <div key={entry.id} className="admin-project-table-row">
                            <span className="project-date-cell">
                              {formatActivityTimestamp(entry.createdAt)}
                            </span>
                            <span className="project-name-cell" title={`${entry.actorName} (${entry.actorRole})`}>
                              {entry.actorName} ({entry.actorRole})
                            </span>
                            <span className="project-status-badge">
                              {entry.action}
                            </span>
                            <span className="activity-log-details">
                              <small><strong>Project:</strong> {projects.find((project) => project.id === getActivityProjectId(entry))?.name || entry.entity}</small>
                              <span><strong>Details:</strong> {entry.details || entry.entity}</span>
                              {Array.isArray(entry.changes) && entry.changes.length > 0 && (
                                <small><strong>Changed fields:</strong> {entry.changes.join(', ')}</small>
                              )}
                            </span>
                          </div>
                        ))
                      ) : (
                        <div className="activity-log-empty">
                          {activityFrom || activityTo || activityProjectId !== 'all' || activityActor !== 'all'
                            ? 'No activity found for the selected filters.'
                            : 'No activity recorded yet.'}
                        </div>
                      )}
                    </div>
                  </div>
                </section>
            )}
          </>
        )}

        {activeView === 'project' && hasFeaturePermission('test_board', 'view') && selectedProject && (
          <>
            {!selectedBoard && (
              <section className="project-board-selection panel" aria-label={`${selectedProject.name} team boards`}>
                <div className="project-board-selection-heading">
                  <div>
                    <p className="eyebrow">PROJECT BOARDS</p>
                    <h1>{selectedProject.name}</h1>
                    <p>Choose a team board. Admins manage board counts and access in Admin → Projects.</p>
                  </div>
                </div>
                <div className="project-board-card-grid">
                  {getProjectBoards(selectedProjectRecord).map((board) => {
                    const boardStats = getProjectStats({ ...selectedProjectRecord, ...board })
                    const boardIsAgile = getWorkflowTemplate(selectedProjectRecord) === 'agile'
                    const boardIsFlat = getWorkflowTemplate(selectedProjectRecord) === 'flat'
                    return (
                      <article className="project-team-board-card" key={board.id}>
                        <div className="project-team-board-card-heading">
                          <span className="project-team-board-icon" aria-hidden="true">▦</span>
                          <div>
                            <p className="eyebrow">TEAM BOARD</p>
                            <h2>{board.name}</h2>
                          </div>
                        </div>
                        <div className="project-team-board-stats">
                          {!boardIsFlat && (getWorkflowTemplate(selectedProjectRecord) === 'structured' || boardStats.modules > 0) && (
                            <div><span>{boardIsAgile ? 'Epics' : 'Modules'}</span><strong>{boardStats.modules}</strong></div>
                          )}
                          {!boardIsFlat && (getWorkflowTemplate(selectedProjectRecord) === 'structured' || boardStats.subModules > 0) && (
                            <div><span>{boardIsAgile ? 'Stories' : 'Submodules'}</span><strong>{boardStats.subModules}</strong></div>
                          )}
                          <div><span>Test cases</span><strong>{boardStats.totalTestCases}</strong></div>
                          <div><span>Executed</span><strong>{boardStats.executed}</strong></div>
                        </div>
                        <button
                          type="button"
                          className="primary-button small"
                          onClick={() => openProjectBoard(selectedProject.id, board.id)}
                        >
                          Open {board.name} board
                        </button>
                      </article>
                    )
                  })}
                </div>
              </section>
            )}
            {selectedBoard && <>
            <section className={isCustomProject(selectedProject) ? 'project-overview-row custom-overview-row' : 'project-overview-row'} aria-label="Project summary">
              {!isFlatWorkflow && (!isAgileWorkflow || projectStats.modules > 0) && <button type="button" className="project-visual-card modules-visual" onClick={() => setActiveView('module')}>
                <span className="visual-card-label">{isAgileWorkflow ? 'Epics' : 'Modules'}</span>
                <strong>{projectStats.modules}</strong>
                <span className="visual-card-detail">{isAgileWorkflow ? 'Agile work breakdown' : 'Project structure'}</span>
                <span className="visual-bars"><i style={{ width: `${Math.min(projectStats.modules * 18, 100)}%` }} /></span>
              </button>}
              {!isFlatWorkflow && (!isAgileWorkflow || projectStats.subModules > 0) && (!isCustomProject(selectedProject) || isAgileWorkflow) && <div className="project-visual-card submodules-visual">
                <span className="visual-card-label">{isAgileWorkflow ? 'Stories' : 'Submodules'}</span>
                <strong>{projectStats.subModules}</strong>
                <span className="visual-card-detail">{isAgileWorkflow ? 'Work items linked to epics' : 'Module breakdown'}</span>
                <span className="visual-bars"><i style={{ width: `${projectStats.subModules ? Math.min(projectStats.subModules * 18, 100) : 0}%` }} /></span>
              </div>}
              <div className="project-visual-card testcases-visual">
                <span className="visual-card-label">Test Cases</span>
                <strong>{projectStats.totalTestCases}</strong>
                <span className="visual-card-detail">{projectStats.executed} executed</span>
                <span className="visual-bars"><i style={{ width: `${projectStats.totalTestCases ? (projectStats.executed / projectStats.totalTestCases) * 100 : 0}%` }} /></span>
              </div>
              <button type="button" className="project-visual-card completion-visual" onClick={() => setActiveView('report')}>
                <span className="visual-card-label">Execution Complete by Phase</span>
                <PhaseCompletionSummary stats={projectStats.phaseCompletion} />
              </button>
              <div className="project-visual-card health-visual">
                <span className="visual-card-label">Execution Health</span>
                <div className="health-stack"><i className="pass" style={{ flex: projectStats.pass || 0.1 }} /><i className="fail" style={{ flex: projectStats.fail || 0.1 }} /><i className="blocked" style={{ flex: projectStats.blocked || 0.1 }} /><i className="pending" style={{ flex: projectStats.notRun || 0.1 }} /></div>
                <span className="visual-card-detail">{projectStats.pass} pass · {projectStats.fail} fail · {projectStats.notRun} pending</span>
              </div>
            </section>

            <section className="project-home-tools">
              <div className="home-tools-panel panel">
                <div className="panel-header">
                  <div>
                    <p className="eyebrow">QUICK ACTIONS</p>
                    <h2>Project workspace</h2>
                  </div>
                </div>
                <div className="quick-action-grid">
                  {canManageTestwork && <button type="button" className="quick-action-card primary-action" onClick={isFlatWorkflow ? openBulkAddTestCases : openAddModuleForm}>
                    <span className="quick-action-icon">+</span>
                    <span><strong>{isFlatWorkflow ? 'Add Test Cases' : `Add ${hierarchyParentLabel}`}</strong><small>{isFlatWorkflow ? 'Create cases in the flat project' : 'Expand project scope'}</small></span>
                  </button>}
                  <button type="button" className="quick-action-card" onClick={() => setActiveView('module')}>
                    <span className="quick-action-icon">▦</span>
                    <span><strong>Open Test Phase Execution</strong><small>Track test execution</small></span>
                  </button>
                  <button type="button" className="quick-action-card" onClick={() => setActiveView('report')}>
                    <span className="quick-action-icon">↗</span>
                    <span><strong>Execution Report</strong><small>Review all results</small></span>
                  </button>
                  {isAgileWorkflow && <button type="button" className="quick-action-card" onClick={() => setActiveView('runs')}>
                    <span className="quick-action-icon">◷</span>
                    <span><strong>Test Runs</strong><small>Optional cycle-based execution</small></span>
                  </button>}
                  {canExportData && <button type="button" className="quick-action-card" onClick={exportToExcel} disabled={!projectStats.totalTestCases}>
                    <span className="quick-action-icon"><ExportIcon /></span>
                    <span><strong>Export Results</strong><small>Download project data</small></span>
                  </button>}
                </div>
                <div className="compact-recent-activity">
                  <div className="compact-recent-heading">
                    <span className="eyebrow">LATEST UPDATES</span>
                    <button type="button" className="text-action-button" onClick={() => setActiveView('report')}>View report →</button>
                  </div>
                  {executionTimeline.filter((entry) => entry.projectName === selectedProject.name).length ? (
                    <div className="compact-recent-list">
                      {executionTimeline.filter((entry) => entry.projectName === selectedProject.name).slice(0, 3).map((entry) => (
                        <div key={entry.id} className="compact-recent-item">
                          <span className={`recent-status ${entry.status.toLowerCase().replace(/\s+/g, '-')}`} />
                          <strong>{entry.testCaseId}</strong>
                          <span>{entry.status}</span>
                          <small>{entry.executedOn}</small>
                        </div>
                      ))}
                    </div>
                  ) : <span className="compact-empty-state">No execution activity yet</span>}
                </div>
              </div>

              <div className="home-tools-panel panel project-status-summary">
                <div className="panel-header">
                  <div>
                    <p className="eyebrow">RELEASE SIGNAL</p>
                    <h2>Release readiness</h2>
                  </div>
                  <span className={`release-status ${projectStats.releaseStatus.toLowerCase().replace(/\s+/g, '-')}`}>{projectStats.releaseStatus}</span>
                </div>
                <div className="status-summary-grid">
                  <div><strong>{projectStats.blocked}</strong><span>Blockers</span></div>
                  <div><strong>{projectStats.fail}</strong><span>Failed</span></div>
                  <div><strong>{projectStats.notRun}</strong><span>Not run</span></div>
                </div>
              </div>
            </section>

            {isFlatWorkflow ? (
              <section className="panel module-panel flat-project-cases">
                <div className="panel-header">
                  <h2>Test Cases</h2>
                  {canCreateTestCases && <button type="button" className="primary-button small" onClick={openBulkAddTestCases}>Add Test Cases</button>}
                </div>
                <p>Cases are organized with tags, search, filters, and execution status instead of modules or submodules.</p>
                <button type="button" className="secondary-button" onClick={() => setActiveView('module')}>Open Test Cases</button>
              </section>
            ) : <section className="panel module-panel">
              <div className="panel-header">
                <h2>{isAgileWorkflow ? 'Epics' : 'Modules'}</h2>
                <div className="list-toolbar compact-toolbar module-list-toolbar">
                  <ClearableInput
                    type="search"
                    value={moduleSearch}
                    onChange={(event) => setModuleSearch(event.target.value)}
                    placeholder={`Search ${isAgileWorkflow ? 'epics' : 'modules'}`}
                  />
                  <select value={moduleFilter} onChange={(event) => setModuleFilter(event.target.value)}>
                    <option value="all">{isAgileWorkflow ? 'All epics' : 'All modules'}</option>
                    <option value="with-test-cases">With test cases</option>
                    <option value="without-test-cases">Without test cases</option>
                  </select>
                </div>
                {canManageTestwork && <button
                  type="button"
                  className="primary-button small hierarchy-add-button-icon"
                  aria-label={`Add ${hierarchyParentLabel}`}
                  title={`Add ${hierarchyParentLabel}`}
                  onClick={openAddModuleForm}
                >
                  <span aria-hidden="true">＋</span>
                </button>}
              </div>

              <div className="hierarchy-tab-strip" role="tablist" aria-label={`Project ${isAgileWorkflow ? 'epics' : 'modules'}`}>
                {filteredModules.length ? visibleModules.map((module) => (
                  <div key={module.id} className={`hierarchy-tab-wrap ${module.id === selectedModuleId ? 'active' : ''} ${module.availableToTest !== false ? 'ready' : 'not-ready'}`}>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={module.id === selectedModuleId}
                      className={module.id === selectedModuleId ? 'hierarchy-tab active' : 'hierarchy-tab'}
                      onClick={() => {
                        handleModuleOpen(module)
                        setActiveView('module')
                      }}
                    >
                      <strong>{module.name}</strong>
                      <small>{getModuleSubModules(module).filter((subModule) => !subModule.legacy).length} {isAgileWorkflow ? 'stories' : 'submodules'}</small>
                    </button>
                    {canEditProjectData && <>
                      <button type="button" className="hierarchy-tab-menu" aria-label={`More actions for ${module.name}`} onClick={(event) => { event.stopPropagation(); setOpenHierarchyMenuId((current) => current === module.id ? '' : module.id) }}>•••</button>
                      {openHierarchyMenuId === module.id && <div className="module-action-menu hierarchy-tab-actions"><button type="button" onClick={() => { handleModuleEdit(module.id); setOpenHierarchyMenuId('') }}>Edit</button>{canManageProjects && <button type="button" className="danger-text" onClick={() => { handleModuleDelete(module.id); setOpenHierarchyMenuId('') }}>Remove</button>}</div>}
                    </>}
                  </div>
                )) : (
                  <div className="hierarchy-empty-state">
                    No {isAgileWorkflow ? 'epics' : 'modules'} available.
                    {canManageTestwork && <button
                      type="button"
                      className="secondary-button small hierarchy-add-button-icon"
                      aria-label={`Add ${hierarchyParentLabel}`}
                      title={`Add ${hierarchyParentLabel}`}
                      onClick={openAddModuleForm}
                    >
                      <span aria-hidden="true">＋</span>
                    </button>}
                  </div>
                )}
              </div>

              {filteredModules.length > hierarchyItemsPerPage && <div className="hierarchy-pagination">
                <button type="button" className="pagination-button" disabled={modulePage === 1} onClick={() => setModulePage((page) => page - 1)}>Previous</button>
                <span>Page {modulePage} of {modulePageCount}</span>
                <button type="button" className="pagination-button" disabled={modulePage === modulePageCount} onClick={() => setModulePage((page) => page + 1)}>Next</button>
              </div>}

              <div className="module-availability-legend" aria-label="Module availability legend">
                <span><i className="legend-swatch ready" /> Ready to Test</span>
                <span><i className="legend-swatch unavailable" /> Not Available to Test</span>
                <span><i className="legend-swatch blocked" /> Blocked</span>
                <span><i className="legend-swatch completed" /> Completed</span>
              </div>
            </section>}

            {addModuleModal}
            </>}
          </>
        )}

        {activeView === 'module' && selectedProject && selectedBoard && canViewActiveTestCases && (
          <section className="panel module-progress-card" aria-label={`${selectedProject.name} ${selectedBoard.name} execution summary`}>
            <div className="module-progress-actions">
              <button
                type="button"
                className="secondary-button small"
                onClick={() => {
                  setSelectedBoardId('')
                  setActiveView('project')
                }}
              >
                All project boards
              </button>
              <label className="module-summary-phase-filter" aria-label="Show execution results for phase">
                <select
                  aria-label="Filter status counts and phase completion by phase"
                  title="This filters the status counts and execution completion details by phase."
                  value={internalSummaryPhase}
                  onChange={(event) => setInternalSummaryPhase(event.target.value)}
                >
                  <option value="all">All phases</option>
                  {testPhaseOptions.map((phase) => <option key={phase} value={phase}>{phase}</option>)}
                </select>
              </label>
              <button
                type="button"
                className="project-analytics-expand"
                aria-label="Expand project analytics"
                onClick={() => setShowProjectAnalytics(true)}
              >
                <span aria-hidden="true">⤢</span>
                <span>Expand details</span>
              </button>
            </div>
            <div className="module-progress-intro">
              <div>
                <p className="eyebrow">PROJECT</p>
                <h2 title={selectedProject.name}>{selectedProject.name}</h2>
                <p className="module-progress-module-name">
                  <span className="module-progress-context-item">
                    <span>Board</span>
                    <strong>{selectedBoard.name}</strong>
                  </span>
                  <span className="module-progress-context-item">
                    <span>{isFlatWorkflow ? 'Workflow' : hierarchyParentLabel}</span>
                    <strong>{isFlatWorkflow ? 'Flat test cases' : selectedModule?.name || `No ${hierarchyParentLabel.toLowerCase()} selected`}</strong>
                  </span>
                </p>
              </div>
            </div>
            <div className="module-pulse-stats" aria-label={`${selectedProject.name} execution summary`}>
              {!isFlatWorkflow && <div>
                <span>{isAgileWorkflow ? 'Stories' : 'Submodules'}</span>
                <strong>{selectedModule ? moduleStats.subModules : projectStats.subModules}</strong>
              </div>}
              <div><span>Test cases</span><strong>{selectedModule ? moduleStats.totalTestCases : projectStats.totalTestCases}</strong></div>
              <div className="module-status-pulse status-pass"><span>Pass</span><strong>{internalSummaryCounts.Pass}</strong></div>
              <div className="module-status-pulse status-fail"><span>Fail</span><strong>{internalSummaryCounts.Fail}</strong></div>
              <div className="module-status-pulse status-blocked"><span>Blocked</span><strong>{internalSummaryCounts.Blocked}</strong></div>
              <div className="module-status-pulse status-not-run"><span>Not Run</span><strong>{internalSummaryCounts['Not Run']}</strong></div>
            </div>
          </section>
        )}

        {activeView === 'uat' && selectedProject && canViewActiveTestCases && (
          <section className="panel uat-execution-summary" role="region" aria-label={`${selectedProject.name} UAT execution summary`}>
            <div className="uat-execution-summary-heading">
              <div>
                <p className="eyebrow">UAT TEST EXECUTION</p>
                <h2>UAT Test Cases</h2>
              </div>
              <span>{uatCaseEntries.length} selected for UAT</span>
            </div>
            <div className="project-execution-status-grid uat-execution-status-grid">
              {!isFlatWorkflow && <div className="project-execution-status-card submodules-status-card">
                <span>{isAgileWorkflow ? 'Stories' : 'Submodules'}</span>
                <strong>{projectStats.subModules}</strong>
                <small>Available in project</small>
              </div>}
              <div className="project-execution-status-card cases-status-card">
                <span>UAT Test Cases</span>
                <strong>{uatCaseEntries.length}</strong>
                <small>Selected for UAT</small>
              </div>
              <div className="project-execution-status-card not-run-status-card">
                <span>Not Run</span>
                <strong>{uatExecutionCounts['Not Run']}</strong>
                <small>Awaiting execution</small>
              </div>
              <div className="project-execution-status-card pass-status-card">
                <span>Pass</span>
                <strong>{uatExecutionCounts.Pass}</strong>
                <small>Verified results</small>
              </div>
              <div className="project-execution-status-card fail-status-card">
                <span>Fail</span>
                <strong>{uatExecutionCounts.Fail}</strong>
                <small>Needs attention</small>
              </div>
              <div className="project-execution-status-card blocked-status-card">
                <span>Blocked</span>
                <strong>{uatExecutionCounts.Blocked}</strong>
                <small>Waiting on a dependency</small>
              </div>
            </div>
          </section>
        )}

        {canViewActiveTestCases && ['module', 'uat'].includes(activeView) && selectedProject && !selectedModule && (
          <>
            {addModuleModal}
            <section className="panel module-setup-empty-state" aria-labelledby="module-setup-title">
              <div className="module-setup-intro">
                <ProjectTitleArtwork projectName={selectedProject.name} />
                <div>
                  <p className="eyebrow">BOARD SETUP · {selectedBoard.name}</p>
                  <h1 id="module-setup-title">{selectedBoard.name} is ready for setup</h1>
                  <p>Start from scratch. Create a {hierarchyParentLabel.toLowerCase()}, add {hierarchyChildLabel.toLowerCase()}s, then add test cases for the selected {hierarchyChildLabel.toLowerCase()}.</p>
                </div>
              </div>
              <ol className="module-setup-steps">
                <li><span>1</span><div><strong>Create a {hierarchyParentLabel.toLowerCase()}</strong><small>Group related areas of the project.</small></div></li>
                <li><span>2</span><div><strong>Add {hierarchyChildLabel.toLowerCase()}s</strong><small>Break each {hierarchyParentLabel.toLowerCase()} into smaller areas.</small></div></li>
                <li><span>3</span><div><strong>Add test cases</strong><small>Select a submodule and choose Add TC.</small></div></li>
              </ol>
              {canManageTestwork ? (
                <button type="button" className="primary-button" onClick={openAddModuleForm}>
                  Create first {hierarchyParentLabel.toLowerCase()}
                </button>
              ) : (
                <p className="module-setup-readonly">Ask an administrator to create the project structure.</p>
              )}
            </section>
          </>
        )}

        {canViewActiveTestCases && ['module', 'uat'].includes(activeView) && selectedModule && (
          <>
            {addModuleModal}
            {!isUatWorkspace && phasePopupModal}
            {!isUatWorkspace && showProjectAnalytics && (
              <div className="project-analytics-backdrop" role="presentation">
                <section
                  className="project-analytics-dialog"
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="project-analytics-title"
                  onClick={(event) => event.stopPropagation()}
                >
                  <header className="project-analytics-header">
                    <div>
                      <p className="eyebrow">PROJECT WORKSPACE · DETAILED VIEW</p>
                      <h2 id="project-analytics-title">{selectedProject.name} execution overview</h2>
                      <p>Live project totals and recorded test execution activity.</p>
                    </div>
                    <div className="project-analytics-header-actions">
                      <button type="button" className="project-analytics-close" aria-label="Close project analytics" onClick={() => setShowProjectAnalytics(false)}>×</button>
                    </div>
                  </header>

                  <div className="project-analytics-kpis">
                    <article><span>Total modules</span><strong>{projectStats.modules}</strong></article>
                    <article><span>Submodules</span><strong>{projectStats.subModules}</strong></article>
                    <article><span>Test cases</span><strong>{projectStats.totalTestCases}</strong></article>
                    <article className="phase-completion-kpi">
                      <span>Execution complete by phase</span>
                      <PhaseCompletionSummary stats={internalSummaryPhase === 'all'
                        ? projectStats.phaseCompletion
                        : projectStats.phaseCompletion.filter(({ phase }) => phase === internalSummaryPhase)} />
                    </article>
                    <article className={`release-kpi release-${projectStats.releaseStatus.toLowerCase().replace(/\s+/g, '-')}`}>
                      <span>Project status</span>
                      <strong>{projectStats.releaseStatus}</strong>
                    </article>
                  </div>

                  <aside className="project-analytics-recommendation" aria-label="Suggested next step">
                    <div>
                      <p className="eyebrow">SUGGESTED NEXT STEP</p>
                      <strong>{projectAnalyticsRecommendation.title}</strong>
                      <p>{projectAnalyticsRecommendation.description}</p>
                    </div>
                    <div className="project-analytics-recommendation-actions">
                      {projectAnalyticsRecommendation.action && projectAnalyticsRecommendation.filter && projectAnalyticsRecommendation.filter !== 'Not Run' && (
                        <button
                          type="button"
                          onClick={() => {
                            setReportFilter(projectAnalyticsRecommendation.filter)
                            setReportSearch('')
                            setShowProjectAnalytics(false)
                            setActiveView('report')
                          }}
                        >
                          {projectAnalyticsRecommendation.action}
                        </button>
                      )}
                      {canExportData && <button type="button" className="primary-button small" onClick={() => exportToExcel(true)} disabled={!projectStats.totalTestCases}><ExportIcon />Export Excel</button>}
                    </div>
                  </aside>

                  <div className="project-analytics-charts">
                    <section className="project-analytics-chart-card" aria-labelledby="project-status-chart-title">
                      <div className="project-analytics-section-heading">
                        <div><p className="eyebrow">EXECUTION BREAKDOWN</p><h3 id="project-status-chart-title">Test case status</h3></div>
                        <span>{projectStats.totalTestCases} total</span>
                      </div>
                      <div className="project-analytics-bar-chart">
                        {projectStatusItems.map((item) => {
                          const share = projectStats.totalTestCases
                            ? (item.count / projectStats.totalTestCases) * 100
                            : 0
                          return (
                            <div className="project-analytics-bar-row" key={item.label}>
                              <span>{item.label}</span>
                              <i className={item.className}><b style={{ width: `${share}%` }} /></i>
                              <strong>{item.count}</strong>
                            </div>
                          )
                        })}
                      </div>
                    </section>
                    <section className="project-analytics-chart-card" aria-labelledby="project-status-pie-title">
                      <div className="project-analytics-section-heading">
                        <div><p className="eyebrow">STATUS MIX</p><h3 id="project-status-pie-title">Execution status</h3></div>
                      </div>
                      <div className="project-analytics-pie-content">
                        <div
                          className="project-analytics-pie"
                          role="img"
                          aria-label={`Test case status: ${projectStatusItems.map((item) => `${item.count} ${item.label}`).join(', ')}`}
                          style={{ background: projectStats.totalTestCases
                            ? `conic-gradient(${projectStatusPie.stops.join(', ')})`
                            : 'conic-gradient(#e8edf4 0deg 360deg)' }}
                        >
                          <div><strong>{projectStats.totalTestCases}</strong><span>test cases</span></div>
                        </div>
                        <div className="project-analytics-pie-legend">
                          {projectStatusItems.map((item) => (
                            <div key={item.label}><i className={item.className} /><span>{item.label}</span><strong>{item.count}</strong></div>
                          ))}
                        </div>
                      </div>
                    </section>
                  </div>

                </section>
              </div>
            )}
            <section className={`panel hierarchy-panel module-hierarchy-panel hierarchy-board-panel${isFlatWorkflow ? ' flat-workflow-panel' : ''}`} onClick={clearHierarchySelection}>
              <div className={`hierarchy-board${isUatWorkspace ? ' hierarchy-board-focused' : ''}${isFlatWorkflow ? ' hierarchy-board-flat' : ''}`}>
                {!isFlatWorkflow && <>
                <div className="hierarchy-board-column hierarchy-column-modules">
                  <div className="hierarchy-column-header">
                    <span>{isAgileWorkflow ? 'Epics' : 'Modules'}</span>
                    {canManageTestwork && <button
                      type="button"
                      className="jira-control-button primary hierarchy-add-button hierarchy-add-button-icon"
                      aria-label={`Add ${hierarchyParentLabel}`}
                      title={`Add ${hierarchyParentLabel}`}
                      onClick={() => { setActiveView('module'); openAddModuleForm() }}
                    >
                      <span aria-hidden="true">＋</span>
                    </button>}
                  </div>
                  <div className="hierarchy-column-list has-selection" role="list" aria-label={isAgileWorkflow ? 'Epics' : 'Modules'}>
                    {selectedProject.modules.map((module) => {
                      const stats = getModuleStats(module)
                      return (
                        <div key={module.id} className={`hierarchy-list-item ${selectedModule.id === module.id ? 'active' : ''} ${module.availableToTest !== false ? 'ready' : 'not-ready'}`}>
                          <button
                            type="button"
                            className={selectedModule.id === module.id ? 'hierarchy-list-button active' : 'hierarchy-list-button'}
                            aria-pressed={selectedModule.id === module.id}
                            onClick={() => {
                              handleModuleOpen(module)
                              setActiveView('module')
                            }}
                          >
                            <strong>{module.name}</strong>
                            <small>{stats.subModules} {isAgileWorkflow ? 'stories' : 'submodules'} · {stats.totalTestCases} TCs</small>
                            <span className="hierarchy-rollup"><i className="pass">{stats.pass} pass</i><i className="fail">{stats.fail} fail</i><i className="blocked">{stats.blocked} blocked</i><i className="pending">{stats.notRun} not run</i></span>
                          </button>
                          {canEditProjectData && <>
                            <button type="button" className="hierarchy-tab-menu" aria-label={`More actions for ${module.name}`} onClick={(event) => { event.stopPropagation(); setOpenHierarchyMenuId((current) => current === module.id ? '' : module.id) }}>•••</button>
                            {openHierarchyMenuId === module.id && <div className="module-action-menu hierarchy-tab-actions"><button type="button" onClick={() => { handleModuleEdit(module.id); setOpenHierarchyMenuId('') }}>Edit</button>{canManageProjects && <button type="button" className="danger-text" onClick={() => { handleModuleDelete(module.id); setOpenHierarchyMenuId('') }}>Remove</button>}</div>}
                          </>}
                        </div>
                      )
                    })}
                  </div>
                </div>

                {(!isCustomProject(selectedProject) || isAgileWorkflow) && (
                  <div className="hierarchy-board-column hierarchy-column-submodules">
                    <div className="hierarchy-column-header">
                      <span>{isAgileWorkflow ? 'Stories / Work Items' : 'Submodules'}</span>
                      {canManageTestwork && <button
                        type="button"
                        className="jira-control-button primary hierarchy-add-button hierarchy-add-button-icon"
                        aria-label={`Add ${hierarchyChildLabel}`}
                        title={`Add ${hierarchyChildLabel}`}
                        onClick={openAddSubModuleForm}
                      >
                        <span aria-hidden="true">＋</span>
                      </button>}
                    </div>
                    <div className={`hierarchy-column-list${selectedSubModule ? ' has-selection' : ''}`} role="list" aria-label={isAgileWorkflow ? 'Stories / Work Items' : 'Submodules'}>
                      {filteredSubModules.length ? visibleSubModules.map((subModule) => {
                        const stats = getSubModuleStats(subModule)
                        return (
                          <div key={subModule.id} className={`hierarchy-list-item ${selectedSubModule?.id === subModule.id ? 'active' : ''} ${subModule.availableToTest !== false ? 'ready' : 'not-ready'}`}>
                            <button
                              type="button"
                              className={selectedSubModule?.id === subModule.id ? 'hierarchy-list-button active' : 'hierarchy-list-button'}
                              aria-pressed={selectedSubModule?.id === subModule.id}
                              onClick={() => {
                                setSelectedSubModuleId(subModule.id)
                                setSelectedRequirementId(subModule.requirements[0]?.id ?? '')
                              }}
                            >
                              <strong>{subModule.name}</strong>
                              <small>{stats.totalTestCases} TCs</small>
                              <span className="hierarchy-rollup"><i className="pass">{stats.pass} pass</i><i className="fail">{stats.fail} fail</i><i className="blocked">{stats.blocked} blocked</i><i className="pending">{stats.notRun} not run</i></span>
                            </button>
                            {canEditProjectData && <>
                              <button type="button" className="hierarchy-tab-menu" aria-label={`More actions for ${subModule.name}`} onClick={(event) => { event.stopPropagation(); setOpenHierarchyMenuId((current) => current === subModule.id ? '' : subModule.id) }}>•••</button>
                              {openHierarchyMenuId === subModule.id && <div className="module-action-menu hierarchy-tab-actions"><button type="button" onClick={() => { handleSubModuleEdit(subModule.id); setOpenHierarchyMenuId('') }}>Edit</button>{canManageProjects && <button type="button" className="danger-text" onClick={() => { handleSubModuleDelete(subModule.id); setOpenHierarchyMenuId('') }}>Remove</button>}</div>}
                            </>}
                          </div>
                        )
                      }) : <div className="hierarchy-empty-state">No {isAgileWorkflow ? 'stories / work items' : 'submodules'} available.</div>}
                    </div>
                    {filteredSubModules.length > hierarchyItemsPerPage && <div className="hierarchy-pagination">
                      <button type="button" className="pagination-button" disabled={subModulePage === 1} onClick={() => setSubModulePage((page) => page - 1)}>Previous</button>
                      <span>Page {subModulePage} of {subModulePageCount}</span>
                      <button type="button" className="pagination-button" disabled={subModulePage === subModulePageCount} onClick={() => setSubModulePage((page) => page + 1)}>Next</button>
                    </div>}
                  </div>
                )}
                </>}

                {(!isCustomProject(selectedProject) || isAgileWorkflow || isFlatWorkflow || isUatWorkspace) && (
                  <div className={`hierarchy-board-column hierarchy-column-testcases${isFlatWorkflow ? ' flat-workflow-testcases' : ''}`}>
                {isTestCaseOverviewExpanded && createPortal(
                  <div
                    aria-hidden="true"
                    className="testcase-overview-backdrop"
                  />,
                  document.body,
                )}
                <div
                  className={`requirement-table-panel${isTestCaseOverviewExpanded ? ' is-expanded' : ''}`}
                  role={isTestCaseOverviewExpanded ? 'dialog' : undefined}
                  aria-modal={isTestCaseOverviewExpanded ? 'true' : undefined}
                  aria-label={isTestCaseOverviewExpanded ? 'Expanded test case overview' : undefined}
                >
                  <div className={`module-case-toolbar module-case-toolbar-${workspaceView}${isUatWorkspace ? ' module-case-toolbar-uat' : ''}`}>
                    <div className="module-case-toolbar-left">
                    <div className="module-case-view-switch" role="group" aria-label="Test case view">
                      <button type="button" className={workspaceView === 'table' ? 'active' : ''} aria-pressed={workspaceView === 'table'} onClick={() => setWorkspaceView('table')}>Table</button>
                      <button type="button" className={workspaceView === 'board' ? 'active' : ''} aria-pressed={workspaceView === 'board'} onClick={() => setWorkspaceView('board')}>Board</button>
                    </div>
                    <ClearableInput
                      type="search"
                      value={isUatWorkspace ? uatSearch : testcaseSearch}
                      onChange={(event) => (isUatWorkspace ? setUatSearch(event.target.value) : setTestcaseSearch(event.target.value))}
                      placeholder={isUatWorkspace ? 'Search UAT test cases' : 'Search test cases'}
                      aria-label={isUatWorkspace ? 'Search UAT test cases' : 'Search test cases'}
                    />
                    </div>
                    {isUatWorkspace && canExportData && (
                      <div className="module-case-saved-filters uat-inline-filters" aria-label="Filter UAT test cases">
                        {[
                          { value: 'all', label: 'All' },
                          { value: 'Pass', label: 'Pass' },
                          { value: 'Fail', label: 'Fail' },
                          { value: 'Blocked', label: 'Blocked' },
                          { value: 'Not Run', label: 'Not Run' },
                        ].map((filter) => (
                          <button
                            type="button"
                            key={filter.value}
                            className={uatStatusFilter === filter.value ? 'active' : ''}
                            aria-pressed={uatStatusFilter === filter.value}
                            onClick={() => setUatStatusFilter(filter.value)}
                          >
                            {filter.label}
                          </button>
                        ))}
                      </div>
                    )}
                    <div className="module-case-toolbar-right">
                    {workspaceView === 'table' && isTestCaseOverviewExpanded && (
                      <div className="module-column-manager" ref={moduleColumnManagerRef}>
                        <button
                          type="button"
                          className="module-column-manager-trigger"
                          aria-label={isUatWorkspace ? 'Manage UAT table columns' : 'Manage table columns'}
                          aria-controls={isColumnManagerOpen ? 'module-column-manager-menu' : undefined}
                          aria-expanded={isColumnManagerOpen}
                          title={isUatWorkspace ? 'Manage UAT table columns' : 'Manage table columns'}
                          onClick={() => {
                            if (isColumnManagerOpen) {
                              cancelModuleColumnChanges()
                            } else {
                              setDraftVisibleModuleColumns(visibleModuleColumns)
                              setDraftModuleCaseColumnOrder(moduleCaseColumnOrder)
                              setDraftUatModuleCaseColumnOrder(uatModuleCaseColumnOrder)
                              setColumnManagerMode(isUatWorkspace ? 'rearrange' : 'add')
                              setIsColumnManagerOpen(true)
                            }
                          }}
                        >
                          <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                            <path d="M8.7 2.4h2.6l.45 1.72a6.2 6.2 0 0 1 1.2.5l1.55-.88 1.84 1.84-.88 1.55c.2.38.37.78.5 1.2l1.72.45v2.6l-1.72.45c-.13.42-.3.82-.5 1.2l.88 1.55-1.84 1.84-1.55-.88c-.38.2-.78.37-1.2.5l-.45 1.72H8.7l-.45-1.72a6.2 6.2 0 0 1-1.2-.5l-1.55.88-1.84-1.84.88-1.55a6.2 6.2 0 0 1-.5-1.2l-1.72-.45v-2.6l1.72-.45c.13-.42.3-.82.5-1.2l-.88-1.55L5.5 3.74l1.55.88c.38-.2.78-.37 1.2-.5L8.7 2.4Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
                            <circle cx="10" cy="10.08" r="2.55" stroke="currentColor" strokeWidth="1.4"/>
                          </svg>
                          <span>Columns</span>
                        </button>
                        {isColumnManagerOpen && <div className="module-column-manager-menu" id="module-column-manager-menu">
                          {!isUatWorkspace && <div className="module-column-manager-tabs" role="tablist" aria-label="Column settings">
                            <button type="button" role="tab" aria-selected={columnManagerMode === 'add'} className={columnManagerMode === 'add' ? 'active' : ''} onClick={() => setColumnManagerMode('add')}>Add columns</button>
                            <button type="button" role="tab" aria-selected={columnManagerMode === 'rearrange'} className={columnManagerMode === 'rearrange' ? 'active' : ''} onClick={() => setColumnManagerMode('rearrange')}>Rearrange</button>
                          </div>}
                          {!isUatWorkspace && columnManagerMode === 'add' ? (
                            <div className="module-column-manager-options" role="tabpanel">
                              {optionalModuleCaseColumns.map((column) => (
                                <label key={column.key}>
                                  <ClearableInput
                                    type="checkbox"
                                    checked={draftVisibleModuleColumns.includes(column.key)}
                                    onChange={(event) => {
                                      const isVisible = event.currentTarget.checked
                                      setDraftVisibleModuleColumns((current) => {
                                        if (!isVisible) return current.filter((key) => key !== column.key)
                                        return current.includes(column.key) ? current : [...current, column.key]
                                      })
                                      if (isVisible) {
                                        setDraftModuleCaseColumnOrder((current) => current.includes(column.key)
                                          ? current
                                          : [...current, column.key])
                                      }
                                    }}
                                  />
                                  <span>{column.label}</span>
                                </label>
                              ))}
                            </div>
                          ) : (
                            <div className="module-column-manager-order" role="tabpanel">
                              {!isUatWorkspace && <p className="module-column-manager-pinned-note">ID and Test Scenario stay pinned at the left.</p>}
                              {draftVisibleTableColumns.map((column, index) => (
                                <div key={column.key}>
                                  <span>{column.label}</span>
                                  <div>
                                    <button type="button" aria-label={`Move ${column.label} up`} disabled={!canMoveModuleCaseColumn(column.key, index, -1)} onClick={() => moveModuleCaseColumn(column.key, -1)}>↑</button>
                                    <button type="button" aria-label={`Move ${column.label} down`} disabled={!canMoveModuleCaseColumn(column.key, index, 1)} onClick={() => moveModuleCaseColumn(column.key, 1)}>↓</button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="module-column-manager-footer">
                            <button type="button" className="secondary-button small" onClick={resetAllModuleColumns}>{isUatWorkspace ? 'Reset' : 'Reset All'}</button>
                            <button type="button" className="secondary-button small" onClick={cancelModuleColumnChanges}>Discard changes</button>
                            {!isUatWorkspace && <button type="button" className="secondary-button small" onClick={applyAllModuleColumns}>Apply All</button>}
                            <button type="button" className="primary-button small" onClick={applyModuleColumnChanges}>Apply</button>
                          </div>
                        </div>}
                      </div>
                    )}
                    {(isUatWorkspace || workspaceView === 'table') && selectedSubModule && canEditTestCases && (
                      <div className="module-case-toolbar-actions">
                        {canCreateTestCases && <button type="button" className="jira-control-button primary hierarchy-add-button testcase-action-button" onClick={handleOpenAddTestCaseForm}><span aria-hidden="true">＋</span><span>Add TC</span></button>}
                        <button type="button" className="jira-control-button testcase-action-button" onClick={openSubModuleBulkEditor}><span aria-hidden="true">✎</span><span>Edit TC</span></button>
                      </div>
                    )}
                    {isUatWorkspace && canExportData && (
                      <button
                        type="button"
                        className="jira-control-button primary testcase-action-button export-excel-button"
                        onClick={exportUatToExcel}
                        disabled={!filteredUatCaseEntries.length}
                      >
                        <ExportIcon />
                        <span>Export UAT Excel</span>
                      </button>
                    )}
                    {isTestCaseOverviewExpanded && (
                      <button
                        type="button"
                        className="testcase-overview-collapse"
                        aria-label="Collapse test case overview"
                        title="Collapse test case overview"
                        onClick={() => setIsTestCaseOverviewExpanded(false)}
                      >
                        <span aria-hidden="true">⤡</span>
                        <span>Collapse</span>
                      </button>
                    )}
                    {!isTestCaseOverviewExpanded && (
                      <button
                        type="button"
                        className="testcase-overview-expand"
                        aria-label="Expand test case overview"
                        aria-expanded={false}
                        title="Expand test case overview"
                        onClick={() => setIsTestCaseOverviewExpanded(true)}
                      >
                        <span aria-hidden="true">⤢</span>
                      </button>
                    )}
                    </div>
                  </div>
                  {workspaceView === 'table' && !isUatWorkspace && (
                    <div className="module-case-saved-filters" aria-label="Filter test cases">
                      {[
                        { value: 'all', label: 'All' },
                        { value: 'Pass', label: 'Pass' },
                        { value: 'Fail', label: 'Fail' },
                        { value: 'Blocked', label: 'Blocked' },
                        { value: 'Not Run', label: 'Not run' },
                          ].map((filter) => (
                        <button
                          type="button"
                          key={filter.value}
                          className={testcaseFilter === filter.value ? 'active' : ''}
                          aria-pressed={testcaseFilter === filter.value}
                          onClick={() => setTestcaseFilter(filter.value)}
                        >
                          {filter.label}
                        </button>
                      ))}
                    </div>
                  )}
                  {workspaceView === 'table' ? (
                    <>
                      <div className={`module-case-table-wrap${isUatWorkspace ? '' : ' module-case-sticky-columns'}`}>
                        <table className="requirement-table module-case-table">
                          <thead>
                            <tr>
                              {visibleTableColumns.map((column) => <th
                                key={column.key}
                                className={`module-col-${column.key}`}
                                style={stickyModuleCaseColumnOffsets[column.key] === undefined
                                  ? undefined
                                  : { left: stickyModuleCaseColumnOffsets[column.key] }}
                              >{column.label}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {!visibleOverviewTestCases.length && <tr className="requirement-empty-row"><td colSpan={visibleTableColumns.length}>{isUatWorkspace
                              ? uatCaseEntries.length ? 'No UAT test cases match these filters.' : 'No test cases are marked for UAT yet.'
                              : selectedSubModule ? 'No matching test cases.' : 'Select a submodule to view test cases.'}</td></tr>}
                            {visibleOverviewTestCases.map(({ requirement, testCase }) => (
                              <tr key={`${requirement.id}-${testCase.id}`} className={requirement.id === selectedRequirementId ? 'selected' : ''}>
                                {visibleTableColumns.map((column) => {
                                  if (column.key === 'testCase') {
                                    const regressionStatus = regressionCaseResults.get(`${selectedModule?.id ?? ''}::${requirement.id}::${testCase.id}`)?.status
                                    return (
                                      <td
                                        key={column.key}
                                        className="requirement-tcid-cell module-col-testCase"
                                        style={stickyModuleCaseColumnOffsets.testCase === undefined
                                          ? undefined
                                          : { left: stickyModuleCaseColumnOffsets.testCase }}
                                      >
                                        <button type="button" className="requirement-id-link testcase-inline-link" onClick={() => openExecutionViewForRequirement(requirement.id, testCase.id)}>{testCase.id}</button>
                                        {regressionStatus && (
                                          <span
                                            className={`regression-case-marker ${getRegressionMarkerClass(regressionStatus)}`}
                                            title={`Regression result: ${regressionStatus}`}
                                            aria-label={`Regression result: ${regressionStatus}`}
                                          >[R]</span>
                                        )}
                                        {!isImplicitRequirementWorkflow && <span className="module-case-requirement-id">{isUatWorkspace ? testCase.requirementId || requirement.id : requirement.id}</span>}
                                        {isUatWorkspace && (testCase.requirementDescription || requirement.description || requirement.title) && (
                                          <span className="uat-case-requirement-description">
                                            {testCase.requirementDescription || requirement.description || requirement.title}
                                          </span>
                                        )}
                                      </td>
                                    )
                                  }
                                  if (column.key === 'scenario') return <td
                                    key={column.key}
                                    className="module-case-scenario module-col-scenario"
                                    style={stickyModuleCaseColumnOffsets.scenario === undefined
                                      ? undefined
                                      : { left: stickyModuleCaseColumnOffsets.scenario }}
                                  >{testCase.testScenario || 'No scenario added'}</td>
                                  if (column.key === 'uatResult') {
                                    const result = getUatExecutionResult(testCase)
                                    const status = result?.status || 'Not Run'
                                    return (
                                      <td key={column.key} className="module-col-uatResult">
                                        <button
                                          type="button"
                                          className={`phase-result-button status-${status.toLowerCase().replace(/\s+/g, '-')}`}
                                          aria-label={`UAT result: ${status}`}
                                          onClick={() => setUatHistoryTestCaseId(getUatCaseKey({ requirement, testCase }))}
                                        >
                                          {status}
                                        </button>
                                      </td>
                                    )
                                  }
                                  if (column.phase) {
                                    const entries = getPhaseResultEntries(testCase, column.phase)
                                    return (
                                      <td key={column.key} className={`module-col-${column.key}`}>
                                        {entries.length ? (
                                          <div className="phase-result-environments">
                                            {entries.map((entry, index) => (
                                              <div className="phase-result-environment" key={`${entry.environment || 'no-env'}-${index}`}>
                                                <button
                                                  type="button"
                                                  className={`phase-result-button status-${entry.status.toLowerCase().replace(/\s+/g, '-')}`}
                                                  aria-label={`${column.phase} ${entry.environment || 'environment not recorded'} result: ${entry.status}`}
                                                  onClick={() => setPhasePopup({ testCaseId: testCase.id, phase: column.phase, environment: entry.environment || '' })}
                                                >
                                                  {entry.status}
                                                </button>
                                                <small className="phase-result-env">{entry.environment || 'No env'}</small>
                                              </div>
                                            ))}
                                          </div>
                                        ) : <span className="phase-result-empty">Not Run</span>}
                                      </td>
                                    )
                                  }
                                  if (column.key === 'regression' || column.key === 'smoke') {
                                    return (
                                      <td key={column.key} className={`module-case-flag module-col-${column.key}`}>
                                        <label className={`module-case-flag-toggle${canEditTestCases ? '' : ' disabled'}`}>
                                          <ClearableInput type="checkbox" aria-label={`${column.label} for ${testCase.id}`} disabled={!canEditTestCases} checked={Boolean(testCase[column.key])} onChange={(event) => updateRequirementTestCaseField(requirement.id, testCase.id, column.key, event.target.checked)} />
                                        </label>
                                      </td>
                                    )
                                  }
                                  if (column.key === 'testCaseType') return <td key={column.key} className={`module-col-${column.key}`}><TestCaseTypeBadge type={testCase.testCaseType} /></td>
                                  if (column.key === 'executedBy') return <td key={column.key} className={`module-col-${column.key}`}>{testCase.executedBy || '—'}</td>
                                  if (column.key === 'executedOn') return <td key={column.key} className={`module-col-${column.key}`}>{testCase.executedOn || '—'}</td>
                                  const bugLink = isUatWorkspace
                                    ? getUatExecutionResult(testCase)?.bugIdLink || ''
                                    : getTestCaseBugLink(testCase)
                                  const bugLinkValue = String(bugLink ?? '').trim()
                                  return <td key={column.key} className={`requirement-bug-cell module-col-${column.key}${bugLinkValue ? '' : ' is-empty'}`}><BugLink value={bugLinkValue} /></td>
                                })}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      <div className="requirement-pagination">
                        <div>
                          <button type="button" className="pagination-button" disabled={requirementPage === 1} onClick={() => setRequirementPage((page) => page - 1)}>Previous</button>
                          <strong>Page {requirementPage} of {requirementPageCount}</strong>
                          <button type="button" className="pagination-button" disabled={requirementPage === requirementPageCount} onClick={() => setRequirementPage((page) => page + 1)}>Next</button>
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="module-kanban-scroll">
                      <div className="module-kanban-board">
                        {(isUatWorkspace ? uatKanbanColumns : moduleKanbanColumns).map((column) => {
                          const columnCases = overviewTestCases.filter(({ testCase }) => {
                            if (isUatWorkspace) {
                              return (getUatExecutionResult(testCase)?.status || 'Not Run') === column.status
                            }
                            const isMixed = testCaseHasMixedPhaseResults(testCase)
                            if (column.id === 'mixed') return isMixed
                            const result = getTestCaseSummaryStatus(testCase)
                            return column.id === 'not-run'
                              ? !isMixed && (result === 'Not Run' || result === 'Blocked')
                              : !isMixed && result === column.status
                          })

                          return (
                            <section className={`module-kanban-lane lane-${column.id}`} key={column.id} aria-label={`${column.label}, ${columnCases.length} test cases`}>
                              <header className="module-kanban-lane-header"><h3>{column.label}</h3><span>{columnCases.length}</span></header>
                              <div className="module-kanban-cards">
                                {columnCases.length ? columnCases.map(({ requirement, testCase, module, subModule }) => {
                                  const regressionStatus = regressionCaseResults.get(`${module?.id ?? ''}::${requirement.id}::${testCase.id}`)?.status
                                  return (
                                    <article className="module-kanban-card" key={`${requirement.id}-${testCase.id}`}>
                                      <div className="module-kanban-card-heading">
                                        <button type="button" className="requirement-id-link testcase-inline-link" onClick={() => openExecutionViewForRequirement(requirement.id, testCase.id)}>{testCase.id}</button>
                                        {regressionStatus && (
                                          <span
                                            className={`regression-case-marker ${getRegressionMarkerClass(regressionStatus)}`}
                                            title={`Regression result: ${regressionStatus}`}
                                            aria-label={`Regression result: ${regressionStatus}`}
                                          >[R]</span>
                                        )}
                                      <span className={`status-pill ${isUatWorkspace
                                        ? (getUatExecutionResult(testCase)?.status || 'Not Run').toLowerCase().replace(/\s+/g, '')
                                        : testCaseHasMixedPhaseResults(testCase) ? 'mixed-phases' : getTestCaseSummaryStatus(testCase).toLowerCase().replace(/\s+/g, '')}`}>
                                        {isUatWorkspace
                                          ? getUatExecutionResult(testCase)?.status || 'Not Run'
                                          : testCaseHasMixedPhaseResults(testCase) ? 'Mixed phases' : getTestCaseSummaryStatus(testCase)}
                                      </span>
                                      </div>
                                      <span className="module-case-requirement-id">{requirement.id}</span>
                                      {isUatWorkspace
                                        ? <span className="uat-case-location">{module?.name || ''}{subModule?.name ? ` / ${subModule.name}` : ''}</span>
                                        : <TestCasePhaseSummary testCase={testCase} />}
                                      <p>{testCase.testScenario || 'No scenario added'}</p>
                                      <div className="module-kanban-card-meta">
                                        {!isUatWorkspace && <span>{testCase.executionEnvironment || 'Environment not set'}</span>}
                                        <BugLink value={isUatWorkspace
                                          ? getUatExecutionResult(testCase)?.bugIdLink || ''
                                          : getTestCaseBugLink(testCase)} />
                                      </div>
                                    </article>
                                  )
                                }) : <p className="module-kanban-empty">No test cases</p>}
                              </div>
                            </section>
                          )
                        })}
                      </div>
                    </div>
                  )}
                </div>

                {isRowEditMode && (
                  <div className="testcase-modal-backdrop" role="presentation">
                    <section className="testcase-detail-panel testcase-modal row-edit-modal" role="dialog" aria-modal="true" aria-label="Edit test cases" onClick={(event) => event.stopPropagation()}>
                      <div className="testcase-detail-panel-header">
                        <div>
                          <p className="eyebrow">EDIT TEST CASES</p>
                          <h2>{selectedSubModule?.name}</h2>
                        </div>
                        <CloseButton onClick={() => { setIsRowEditMode(false); setSelectedRowIds([]) }} label="Close row edit mode" />
                      </div>
                      <div className="row-edit-toolbar">
                        {canDeleteTestCases && <button
                          type="button"
                          className="action-button danger small"
                          disabled={!selectedRowIds.length}
                          onClick={deleteSelectedRows}
                        >
                          Delete Selected
                        </button>}
                      </div>
                      <div className="row-edit-table-wrap">
                        <table className="row-edit-table">
                          <thead>
                            <tr>
                              <th className="requirement-select-cell" aria-label="Select" />
                              <th>TC ID</th><th>Scenario</th><th aria-label="Delete" />
                            </tr>
                          </thead>
                          <tbody>
                            {!visibleRequirements.length && <tr className="requirement-empty-row"><td colSpan="4">No TC rows added yet.</td></tr>}
                            {visibleRequirements.map((requirement) => {
                              const primaryTestCase = requirement.testCases?.[0] ?? null
                              if (!primaryTestCase) return null

                              return (
                                <tr key={`edit-${requirement.id}`}>
                                  <td className="requirement-select-cell">
                                    <ClearableInput
                                      type="checkbox"
                                      aria-label={`Select ${requirement.id}`}
                                      checked={selectedRowIds.includes(requirement.id)}
                                      onChange={() => toggleRowSelection(requirement.id)}
                                    />
                                  </td>
                                  <td>{primaryTestCase.id}</td>
                                  <td>
                                    <ClearableTextarea
                                      rows="2"
                                      value={primaryTestCase.testScenario || ''}
                                      onChange={(event) => updateRequirementTestCaseField(requirement.id, primaryTestCase.id, 'testScenario', event.target.value)}
                                    />
                                  </td>
                                  <td>{canDeleteTestCases && <button type="button" className="action-button danger small" aria-label={`Delete ${primaryTestCase.id}`} onClick={() => deleteRequirementTestCase(requirement.id, primaryTestCase.id)}><span aria-hidden="true">🗑</span></button>}</td>
                                </tr>
                              )
                            })}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  </div>
                )}
                  </div>
                )}
              </div>

              <div className="module-testcase-overlays">
                {showRequirementTestCases && selectedRequirement && (
                  <div className="testcase-modal-backdrop requirement-testcase-backdrop" role="presentation">
                    <section className="testcase-detail-panel testcase-modal requirement-testcase-modal" role="dialog" aria-modal="true" aria-label={`Test cases for ${selectedRequirement.id}`} onClick={(event) => event.stopPropagation()}>
                      <div className="testcase-detail-panel-header">
                        <div>
                          <p className="eyebrow">FUNCTIONAL REQUIREMENT</p>
                          <h2>{selectedRequirement.id}</h2>
                          <p className="hierarchy-testcase-description">{selectedRequirement.title || selectedRequirement.description}</p>
                        </div>
                        <CloseButton onClick={() => setShowRequirementTestCases(false)} label="Close requirement test cases" />
                      </div>
                      <div className="requirement-popup-toolbar">
                        <strong>{visibleRequirementTestCases.length} test cases</strong>
                        {canEditTestCases && <div className="testcase-action-group">
                          <button type="button" className="jira-control-button" onClick={() => openBulkEditor('edit')} disabled={isBulkEditing}>Edit Test Cases</button>
                          {canCreateTestCases && !isBulkEditing && <button type="button" className="jira-control-button primary" onClick={() => openBulkEditor('add')}>Add Test Case</button>}
                        </div>}
                      </div>
                      {visibleRequirementTestCases.length ? (
                        <div className="hierarchy-testcase-table-wrap requirement-popup-table-wrap">
                          <table className="hierarchy-testcase-table">
                            <thead><tr><th>Test Case ID</th><th>Scenario</th><th>Status</th>{canDeleteTestCases && <th>Actions</th>}</tr></thead>
                            <tbody>
                              {visibleRequirementTestCases.map((testCase) => (
                                <tr key={testCase.id}>
                                  <td className="popup-testcase-id"><button type="button" className="testcase-id-link" onClick={() => openTestCaseDetails(testCase.id)}>{testCase.id}</button></td>
                                  <td className="popup-testcase-scenario">{testCase.testScenario}</td>
                                  <td><span className={`status-pill ${(testCase.tester1 || 'Not Run').toLowerCase().replace(/\s+/g, '')}`}>{testCase.tester1 || 'Not Run'}</span></td>
                                  {canDeleteTestCases && <td><button type="button" className="table-remove-button" onClick={() => handleTestCaseDelete(testCase.id)}>Remove</button></td>}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : <div className="hierarchy-empty-state">No test cases created for this requirement yet.</div>}
                    </section>
                  </div>
                )}

                {isBulkEditing && !showBulkStatusConfirm && (selectedRequirement || bulkMode === 'add-new' || isProjectUatBulkEditor) && <div className="testcase-editor-backdrop" role="presentation">
                  <form className={bulkMode === 'add-new' || bulkMode === 'edit' ? 'testcase-editor-modal testcase-editor-modal-wide' : 'testcase-editor-modal'} onSubmit={handleBulkSave}>
                    <div className="testcase-editor-header">
                      <div>
                        <p className="eyebrow">{bulkMode === 'edit'
                          ? ['uat-submodule', 'uat-project'].includes(bulkEditScope) ? 'EDIT UAT TEST CASES' : 'EDIT TEST CASES'
                          : 'ADD TEST CASES'}</p>
                        <h3>{bulkMode === 'add-new' ? 'New test cases' : isProjectUatBulkEditor ? 'Project UAT test cases' : selectedSubModule?.name || 'Edit test cases'}</h3>
                      </div>
                      <CloseButton onClick={closeBulkEditor} label="Close bulk test case editor" className="small" disabled={bulkSaveStatus === 'saving'} />
                    </div>
                    {bulkImportError && <div className="bulk-notice">{bulkImportError}</div>}
                    {bulkImportPreview}
                    {bulkMode === 'add-new' && <section className="bulk-batch-defaults" aria-label="Batch defaults">
                      <div className="bulk-batch-defaults-heading">
                        <strong>Apply to this batch</strong>
                        <span>Row values pasted with matching headers take priority. Work Package comes from the selected module.</span>
                      </div>
                      <BatchMetadataField
                        label="Feature"
                        value={bulkBatchDefaults.features}
                        options={batchMetadataOptions.features}
                        onChange={(value) => {
                          setBulkSaveStatus('idle')
                          setBulkBatchDefaults((current) => ({ ...current, features: value }))
                        }}
                        onSaveOption={(value) => saveBatchMetadataOption('features', value)}
                      />
                      <BatchMetadataField
                        label="Role"
                        value={bulkBatchDefaults.roles}
                        options={batchMetadataOptions.roles}
                        onChange={(value) => {
                          setBulkSaveStatus('idle')
                          setBulkBatchDefaults((current) => ({ ...current, roles: value }))
                        }}
                        onSaveOption={(value) => saveBatchMetadataOption('roles', value)}
                        multiple
                      />
                      <BatchMetadataField
                        label="Platform"
                        value={bulkBatchDefaults.testPlatform}
                        options={batchMetadataOptions.testPlatform}
                        onChange={(value) => {
                          setBulkSaveStatus('idle')
                          setBulkBatchDefaults((current) => ({ ...current, testPlatform: value }))
                        }}
                        onSaveOption={(value) => saveBatchMetadataOption('testPlatform', value)}
                        multiple
                      />
                    </section>}
                    {bulkMode === 'add-new' && <p className="bulk-required-fields">Required for each row: Feature, Role, Platform, {isImplicitRequirementWorkflow ? '' : 'FR ID and description, '}Test Type (Positive, Negative, or Edge Case), Scenario, Preconditions, Test Steps, Expected Result.</p>}
                    {bulkMode === 'edit' && <div className="bulk-editor-filters">
                      <ClearableInput type="search" value={bulkEditorSearch} onChange={(event) => setBulkEditorSearch(event.target.value)} placeholder="Search test cases or FR IDs" aria-label="Search bulk test cases" />
                      {canDeleteTestCases && !isProjectUatBulkEditor && <button type="button" className="secondary-button small" onClick={() => { setIsBulkStatusMode(false); setIsBulkRemoveMode((current) => !current); setSelectedBulkRows([]) }}>
                        {isBulkRemoveMode ? 'Cancel Bulk Remove' : 'Bulk Remove'}
                      </button>}
                      {((canDeleteTestCases && isBulkRemoveMode) || isBulkStatusMode) && !isProjectUatBulkEditor && <button
                        type="button"
                        className="secondary-button small"
                        onClick={toggleFilteredBulkRowSelection}
                        disabled={!filteredBulkRowIndices.length}
                      >
                        {allFilteredBulkRowsSelected ? 'Deselect all filtered' : 'Select all filtered'}
                      </button>}
                      {!isProjectUatBulkEditor && canExecuteTests && <button type="button" className="secondary-button small" onClick={() => {
                        setIsBulkRemoveMode(false)
                        setSelectedBulkRows([])
                        setBulkStatusFeedback(null)
                        setIsBulkStatusMode((current) => !current)
                      }}>
                        {isBulkStatusMode ? 'Cancel Bulk Update' : 'Bulk Update Results'}
                      </button>}
                      {canDeleteTestCases && !isProjectUatBulkEditor && isBulkRemoveMode && selectedBulkRows.length > 0 && <button type="button" className="table-remove-button" onClick={removeSelectedBulkRowsFromEditor}>Remove Selected</button>}
                    </div>}
                    {isBulkStatusMode && <section className="bulk-status-update-panel" aria-label="Bulk execution result update">
                      <strong>Update selected cases</strong>
                      <label>Phase<select value={bulkStatusDraft.phase} onChange={(event) => setBulkStatusDraft((current) => ({ ...current, phase: event.target.value }))}>{testPhaseOptions.map((phase) => <option key={phase}>{phase}</option>)}</select></label>
                      <label>Environment<select value={bulkStatusDraft.environment} onChange={(event) => setBulkStatusDraft((current) => ({ ...current, environment: event.target.value }))}>{executionEnvironmentOptions.map((environment) => <option key={environment}>{environment}</option>)}</select></label>
                      <label>Result<select value={bulkStatusDraft.status} onChange={(event) => setBulkStatusDraft((current) => ({ ...current, status: event.target.value }))}>{executionOptions.map((status) => <option key={status}>{status}</option>)}</select></label>
                      {['Fail', 'Blocked'].includes(bulkStatusDraft.status) && <label className="bulk-status-remarks">Failure remarks *<ClearableTextarea rows="2" value={bulkStatusDraft.remarks} onChange={(event) => setBulkStatusDraft((current) => ({ ...current, remarks: event.target.value }))} /></label>}
                      <button type="button" className="primary-button small" onClick={requestBulkStatusUpdate} disabled={!selectedBulkRows.length}>Apply to {selectedBulkRows.length} selected</button>
                    </section>}
                    {bulkStatusFeedback && <p className={`bulk-status-feedback ${bulkStatusFeedback.type}`} role={bulkStatusFeedback.type === 'error' ? 'alert' : 'status'}>{bulkStatusFeedback.message}</p>}
                    <div className={`testcase-editor-table-wrap ${bulkMode === 'add-new' ? 'add-new-table-wrap' : ''}`} onPaste={handleBulkPaste}>
                      <table className={bulkMode === 'add-new'
                        ? `testcase-editor-table add-new-grid${isImplicitRequirementWorkflow ? ' implicit-requirement-grid' : ''}`
                        : bulkMode === 'add'
                          ? 'testcase-editor-table add-existing-grid'
                          : bulkMode === 'edit'
                            ? `testcase-editor-table edit-grid${hasBulkSelectionColumn ? ' edit-grid-with-selection' : ''}${!isImplicitRequirementWorkflow ? ' edit-grid-has-fr-columns' : ''}`
                            : 'testcase-editor-table'}>
                        <thead><tr>
                          {bulkMode === 'edit' && ((canDeleteTestCases && isBulkRemoveMode) || isBulkStatusMode) && !isProjectUatBulkEditor && <th scope="col">Select</th>}
                          <th>UAT Test Case</th>
                          {(bulkMode === 'add-new' || bulkMode === 'edit') && !isImplicitRequirementWorkflow && <th>FR ID{bulkMode === 'add-new' && ' *'}</th>}
                          {(bulkMode === 'add-new' || bulkMode === 'edit') && !isImplicitRequirementWorkflow && <th>FR Description{bulkMode === 'add-new' && ' *'}</th>}
                          {bulkMode === 'edit' && <><th>TC ID</th><th>Feature</th><th>Role</th><th>Platform</th></>}
                          {bulkMode !== 'add-new' && <th>Test Type</th>}
                          <th>Scenario{bulkMode === 'add-new' && ' *'}</th><th>Preconditions{bulkMode === 'add-new' && ' *'}</th><th>Input Data</th><th>Steps{bulkMode === 'add-new' && ' *'}</th><th>Expected Result{bulkMode === 'add-new' && ' *'}</th>
                          {bulkMode === 'add-new' && <th>Test Type *</th>}
                          <th>{isProjectUatBulkEditor ? 'Move / Remove from UAT' : 'Move / Remove'}</th>
                        </tr></thead>
                        <tbody>
                          {!visibleBulkRows.length && (
                            <tr className="requirement-empty-row">
                              <td colSpan={bulkMode === 'edit'
                                ? (isProjectUatBulkEditor
                                  ? 15
                                  : ((canDeleteTestCases && isBulkRemoveMode) || isBulkStatusMode) ? 15 : 14) - (isImplicitRequirementWorkflow ? 2 : 0)
                                : bulkMode === 'add-new' ? (isImplicitRequirementWorkflow ? 8 : 10) : 8}>
                                {['uat-submodule', 'uat-project'].includes(bulkEditScope)
                                  ? bulkRows.some((row) => row.isUatTestCase)
                                    ? 'No UAT test cases match this search.'
                                    : bulkRows.some((row) => row.sourceIsUatTestCase)
                                      ? 'All UAT cases are unchecked. Save to remove them from this list.'
                                      : 'No UAT test cases are available in this project.'
                                  : 'No test cases to edit.'}
                              </td>
                            </tr>
                          )}
                          {visibleBulkRows.map((row) => {
                          const rowIndex = bulkRows.indexOf(row)
                          const rowErrors = bulkValidation.errors[rowIndex]
                          return <tr
                            key={`module-editor-${rowIndex}`}
                            data-bulk-row-index={rowIndex}
                            className={changedBulkRowIndices.has(rowIndex) ? 'bulk-row-changed' : undefined}
                          >
                            {bulkMode === 'edit' && ((canDeleteTestCases && isBulkRemoveMode) || isBulkStatusMode) && !isProjectUatBulkEditor && <td><ClearableInput type="checkbox" aria-label={`Select ${row.testCaseId} for bulk action`} checked={selectedBulkRows.includes(rowIndex)} onChange={(event) => setSelectedBulkRows((current) => event.target.checked ? [...current, rowIndex] : current.filter((index) => index !== rowIndex))} /></td>}
                            <td><label className="uat-case-checkbox"><ClearableInput type="checkbox" data-no-bulk-paste="true" aria-label={`Mark ${row.testCaseId || `row ${rowIndex + 1}`} as a UAT test case`} checked={Boolean(row.isUatTestCase)} disabled={isProjectUatBulkEditor} onChange={(event) => updateBulkRow(rowIndex, 'isUatTestCase', event.target.checked)} /><span>UAT</span></label></td>
                            {(bulkMode === 'add-new' || bulkMode === 'edit') && !isImplicitRequirementWorkflow && <td>{isProjectUatBulkEditor
                              ? <ClearableInput ref={resizeBulkEditorField} data-field="requirementId" value={row.requirementId ?? ''} placeholder="FR-XXX-01" onChange={(event) => { resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'requirementId', event.target.value) }} />
                              : bulkMode === 'edit' && !canManageTestwork
                                ? <span>{row.requirementId}</span>
                                : <ClearableInput ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="requirementId" value={row.requirementId ?? ''} placeholder="FR-XXX-01" onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'requirementId', event.target.value) }} />}
                            </td>}
                            {(bulkMode === 'add-new' || bulkMode === 'edit') && !isImplicitRequirementWorkflow && <td>{isProjectUatBulkEditor
                              ? <ClearableTextarea
                                ref={resizeBulkEditorField}
                                data-field="requirementDescription"
                                rows="2"
                                value={row.requirementDescription ?? ''}
                                placeholder="FR description"
                                onChange={(event) => {
                                  resizeBulkEditorField(event.currentTarget)
                                  updateBulkRow(rowIndex, 'requirementDescription', event.target.value)
                                }}
                              />
                              : bulkMode === 'edit' && !canEditProjectData
                                ? <span>{row.requirementDescription}</span>
                                : <ClearableTextarea
                                ref={(element) => {
                                  if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(element)
                                }}
                                data-field="requirementDescription"
                                rows="2"
                                value={row.requirementDescription ?? ''}
                                placeholder="FR description"
                                onChange={(event) => {
                                  if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget)
                                  updateBulkRow(rowIndex, 'requirementDescription', event.target.value)
                                }}
                              />}
                            </td>}
                            {bulkMode === 'edit' && <>
                              <td className="edit-grid-id">{bulkValidation.rows[rowIndex]?.testCaseId || row.testCaseId}</td>
                              <td><ClearableInput ref={resizeBulkEditorField} data-field="features" list="edit-feature-options" value={row.features || ''} placeholder="Feature" onChange={(event) => { resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'features', event.target.value) }} /></td>
                              <td><ClearableInput ref={resizeBulkEditorField} data-field="roles" list="edit-role-options" value={row.roles || ''} placeholder="Role(s), comma separated" onChange={(event) => { resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'roles', event.target.value) }} /></td>
                              <td><ClearableInput ref={resizeBulkEditorField} data-field="testPlatform" list="edit-platform-options" value={row.testPlatform || ''} placeholder="Platform(s), comma separated" onChange={(event) => { resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'testPlatform', event.target.value) }} /></td>
                            </>}
                            {bulkMode !== 'add-new' && <td><select data-field="testCaseType" value={normalizeTestCaseType(row.testCaseType)} onChange={(event) => updateBulkRow(rowIndex, 'testCaseType', event.target.value)}>{testCaseTypeOptions.map((type) => <option key={type}>{type}</option>)}</select></td>}
                            <td><ClearableTextarea ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="testScenario" rows="2" value={row.testScenario} onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'testScenario', event.target.value) }} /></td>
                            <td><ClearableTextarea ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="preConditions" rows="2" value={row.preConditions} onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'preConditions', event.target.value) }} /></td>
                            <td><ClearableTextarea ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="testInputData" rows="2" value={row.testInputData} onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'testInputData', event.target.value) }} /></td>
                            <td><ClearableTextarea ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="testSteps" rows="2" value={row.testSteps} onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'testSteps', event.target.value) }} /></td>
                            <td>
                              <ClearableTextarea ref={bulkMode === 'add-new' || bulkMode === 'edit' ? resizeBulkEditorField : undefined} data-field="expectedResult" rows="2" value={row.expectedResult} onChange={(event) => { if (bulkMode === 'add-new' || bulkMode === 'edit') resizeBulkEditorField(event.currentTarget); updateBulkRow(rowIndex, 'expectedResult', event.target.value) }} />
                              {isProjectUatBulkEditor && rowErrors.length > 0 && showBulkValidationFeedback && <span className="bulk-row-error">{rowErrors.join(', ')}</span>}
                            </td>
                            {bulkMode === 'add-new' && <td>
                              <div className="testcase-type-selector" data-field="testCaseType" role="group" aria-label={`Test type for row ${rowIndex + 1}`}>
                                <button
                                  type="button"
                                  className={`testcase-type-choice positive${row.testCaseType === 'Positive' ? ' selected' : ''}`}
                                  aria-pressed={row.testCaseType === 'Positive'}
                                  aria-label={`Set row ${rowIndex + 1} type to Positive`}
                                  title="Positive"
                                  onClick={() => updateBulkRow(rowIndex, 'testCaseType', 'Positive')}
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6"/>
                                    <path d="m6 10 2.5 2.5L14 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/>
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className={`testcase-type-choice negative${row.testCaseType === 'Negative' ? ' selected' : ''}`}
                                  aria-pressed={row.testCaseType === 'Negative'}
                                  aria-label={`Set row ${rowIndex + 1} type to Negative`}
                                  title="Negative"
                                  onClick={() => updateBulkRow(rowIndex, 'testCaseType', 'Negative')}
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                    <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.6"/>
                                    <path d="m7 7 6 6m0-6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/>
                                  </svg>
                                </button>
                                <button
                                  type="button"
                                  className={`testcase-type-choice edge-case${row.testCaseType === 'Edge Case' ? ' selected' : ''}`}
                                  aria-pressed={row.testCaseType === 'Edge Case'}
                                  aria-label={`Set row ${rowIndex + 1} type to Edge Case`}
                                  title="Edge Case"
                                  onClick={() => updateBulkRow(rowIndex, 'testCaseType', 'Edge Case')}
                                >
                                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                                    <path d="M10 2.5 17.5 10 10 17.5 2.5 10 10 2.5Z" stroke="currentColor" strokeWidth="1.6"/>
                                    <circle cx="10" cy="10" r="1.5" fill="currentColor"/>
                                  </svg>
                                </button>
                              </div>
                            </td>}
                            {(!isProjectUatBulkEditor || canEditTestCases) && <td>
                              <div className="testcase-editor-row-actions">
                                <button type="button" className="secondary-button small" aria-label={`Move row ${rowIndex + 1} up`} title="Move up" disabled={rowIndex === 0} onClick={() => reorderBulkRow(rowIndex, rowIndex - 1)}>↑</button>
                                <button type="button" className="secondary-button small" aria-label={`Move row ${rowIndex + 1} down`} title="Move down" disabled={rowIndex === bulkRows.length - 1} onClick={() => reorderBulkRow(rowIndex, rowIndex + 1)}>↓</button>
                                {(bulkMode !== 'edit' || canDeleteTestCases) && <button type="button" className="table-remove-button testcase-editor-remove-icon" aria-label={`Remove row ${rowIndex + 1}`} title={['uat-submodule', 'uat-project'].includes(bulkEditScope) ? 'Remove from UAT' : 'Remove row'} onClick={() => removeBulkEditorRows([rowIndex])}>
                                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none">
                                    <path d="M2.5 4.5h11M6 2.5h4M4 4.5l.6 9h6.8l.6-9M6.5 7v4M9.5 7v4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
                                  </svg>
                                </button>}
                              </div>
                              {rowErrors.length > 0 && showBulkValidationFeedback && <span className="bulk-row-error">{rowErrors.join(', ')}</span>}
                            </td>}
                          </tr>
                          })}
                        </tbody>
                      </table>
                      {bulkMode === 'edit' && <>
                        <datalist id="edit-feature-options">{batchMetadataOptions.features.map((v) => <option key={v} value={v} />)}</datalist>
                        <datalist id="edit-role-options">{batchMetadataOptions.roles.map((v) => <option key={v} value={v} />)}</datalist>
                        <datalist id="edit-platform-options">{batchMetadataOptions.testPlatform.map((v) => <option key={v} value={v} />)}</datalist>
                      </>}
                    </div>
                    <div className="bulk-pagination" aria-label="Test case editor pagination">
                      <button type="button" className="pagination-button" disabled={bulkPage === 1} onClick={() => setBulkPage((page) => page - 1)}>Previous</button>
                      <span>Page {bulkPage} of {bulkPageCount}</span>
                      <button type="button" className="pagination-button" disabled={bulkPage === bulkPageCount} onClick={() => setBulkPage((page) => page + 1)}>Next</button>
                    </div>
                    <div className="testcase-editor-footer">
                      {bulkEditUndoStack.length > 0 && (
                        <button type="button" className="secondary-button" onClick={undoLastBulkEdit}>
                          Undo last change
                        </button>
                      )}
                      {(bulkMode === 'add' || bulkMode === 'add-new') && (
                        <div className="testcase-editor-row-add">
                          <button type="button" className="secondary-button" onClick={() => setBulkRows((current) => [...current, bulkMode === 'add-new' ? createBulkEntryRow() : createBulkTestCaseRow()])}>Add Row</button>
                          <span>{bulkRows.length} test case{bulkRows.length === 1 ? '' : 's'}</span>
                          {bulkMode === 'add-new' && <button
                            type="button"
                            className="secondary-button ai-case-generator-trigger"
                            onClick={() => {
                              setAiGenerationError('')
                              setAiGeneratedCases([])
                              setAiGeneratorStep('requirements')
                              setIsAiCaseGeneratorOpen(true)
                            }}
                          >
                            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none">
                              <path d="M10 2.5 11.6 8.4 17.5 10l-5.9 1.6L10 17.5l-1.6-5.9L2.5 10l5.9-1.6L10 2.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round"/>
                              <path d="m15.5 2 .55 2.05L18.1 4.6l-2.05.55L15.5 7.2l-.55-2.05L12.9 4.6l2.05-.55L15.5 2Z" fill="currentColor"/>
                            </svg>
                            <span>Generate with AI</span>
                          </button>}
                        </div>
                      )}
                      {bulkRowUndoStack.length > 0 && <button type="button" className="secondary-button" onClick={undoBulkEditorRowRemoval}>Undo last remove</button>}
                      <SaveStateIndicator status={bulkSaveIndicatorStatus} savedAt={bulkSavedAt} />
                      <button
                        type="submit"
                        className="primary-button"
                        disabled={!hasUnsavedBulkChanges || !hasValidNewFrRows || bulkSaveStatus === 'saving'}
                      >
                        {bulkSaveStatus === 'saving'
                          ? 'Saving…'
                          : hasRemovedBulkRows
                            ? bulkEditScope === 'uat-project' ? 'Remove UAT & Save' : 'Delete & Save'
                            : 'Save Test Cases'}
                      </button>
                    </div>
                    {bulkMode === 'add-new' && showNewCaseBulkPreview && <div className="bulk-preview-backdrop" role="presentation">
                      <section
                        className="bulk-preview-dialog"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="new-case-preview-title"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <div className="app-modal-header">
                          <div>
                            <p className="eyebrow">FINAL REVIEW</p>
                            <h3 id="new-case-preview-title">Review {bulkValidation.rows.length} test case{bulkValidation.rows.length === 1 ? '' : 's'}</h3>
                          </div>
                          <button type="button" className="secondary-button small" onClick={() => setShowNewCaseBulkPreview(false)}>Back to grid</button>
                        </div>
                        <p>These cases will be added to {selectedProject?.name} · {selectedModule?.name} · {selectedSubModule?.name}.</p>
                        <div className="bulk-preview-table-wrap">
                          <table>
                            <thead><tr><th>FR ID</th><th>FR description</th><th>TC ID</th><th>Test type</th><th>Scenario</th><th>Preconditions</th><th>Input data</th><th>Steps</th><th>Expected result</th></tr></thead>
                            <tbody>
                              {bulkValidation.rows.map((row, index) => (
                                <tr key={`${row.testCaseId}-${index}`}>
                                  <td>{row.requirementId}</td>
                                  <td>{row.requirementDescription}</td>
                                  <td>{row.testCaseId}</td>
                                  <td>{row.testCaseType}</td>
                                  <td>{row.testScenario}</td>
                                  <td>{row.preConditions}</td>
                                  <td>{row.testInputData}</td>
                                  <td>{row.testSteps}</td>
                                  <td>{row.expectedResult}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                        <div className="app-modal-actions">
                          <button type="button" className="secondary-button" onClick={() => setShowNewCaseBulkPreview(false)}>Back to grid</button>
                          <button type="button" className="primary-button" onClick={() => {
                            newCaseBulkPreviewApprovedRef.current = true
                            void handleBulkSave({ preventDefault: () => {} })
                          }}>Confirm and save</button>
                        </div>
                      </section>
                    </div>}
                    {bulkMode === 'add-new' && isAiCaseGeneratorOpen && <div className="ai-case-generator-backdrop" role="presentation">
                      <section
                        className="ai-case-generator-modal"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="ai-case-generator-title"
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' && !(event.target instanceof HTMLTextAreaElement)) event.preventDefault()
                        }}
                      >
                        <div className="ai-case-generator-header">
                          <div>
                            <p className="eyebrow">LOCAL ASSISTANT</p>
                            <h3 id="ai-case-generator-title">Generate test cases</h3>
                          </div>
                          <CloseButton onClick={() => setIsAiCaseGeneratorOpen(false)} label="Close AI test case generator" className="small" disabled={aiGenerationBusy} />
                        </div>
                        <div className="ai-case-step-indicator" aria-label="Generation steps">
                          <span className={aiGeneratorStep === 'requirements' ? 'active' : 'complete'}>1. Requirement</span>
                          <span className={aiGeneratorStep === 'types' ? 'active' : ''}>2. Test coverage</span>
                        </div>
                        {aiGeneratorStep === 'requirements' ? (
                          <>
                            <div className="ai-case-generator-inputs">
                              <label>
                                Functional requirement
                                <ClearableTextarea
                                  rows="4"
                                  maxLength={10000}
                                  value={aiRequirement}
                                  onChange={(event) => setAiRequirement(event.target.value)}
                                  placeholder="Describe the functionality the client needs."
                                />
                              </label>
                              <label>
                                Acceptance criteria
                                <ClearableTextarea
                                  rows="4"
                                  maxLength={10000}
                                  value={aiAcceptanceCriteria}
                                  onChange={(event) => setAiAcceptanceCriteria(event.target.value)}
                                  placeholder="Enter the conditions that define acceptance."
                                />
                              </label>
                            </div>
                            <div className="ai-case-step-actions">
                              <button type="button" className="primary-button" disabled={!aiRequirement.trim() || !aiAcceptanceCriteria.trim()} onClick={() => { setAiGenerationError(''); setAiGeneratorStep('types') }}>
                                Next: choose test types
                              </button>
                            </div>
                          </>
                        ) : (
                          <>
                            <div className="ai-case-requirement-summary">
                              <div>
                                <strong>Functional requirement</strong>
                                <p>{aiRequirement}</p>
                              </div>
                              <div>
                                <strong>Acceptance criteria</strong>
                                <p>{aiAcceptanceCriteria}</p>
                              </div>
                              <button
                                type="button"
                                className="secondary-button small"
                                disabled={aiGenerationBusy}
                                onClick={() => {
                                  setAiGeneratedCases([])
                                  setAiGenerationError('')
                                  setAiGeneratorStep('requirements')
                                }}
                              >
                                Edit requirement
                              </button>
                            </div>
                            <div className="ai-case-generator-inputs ai-case-coverage-inputs">
                              <fieldset className="ai-case-type-options">
                                <legend>Select types and set case counts</legend>
                                {testCaseTypeOptions.map((type) => {
                                  const isSelected = aiSelectedTestTypes.includes(type)
                                  return (
                                    <div className={`ai-case-type-row${isSelected ? ' selected' : ''}`} key={type}>
                                      <label>
                                        <ClearableInput
                                          type="checkbox"
                                          disabled={aiGenerationBusy}
                                          checked={isSelected}
                                          onChange={(event) => {
                                            setAiGenerationError('')
                                            if (!event.target.checked) {
                                              setAiCaseCounts((current) => ({ ...current, [type]: 1 }))
                                            }
                                            setAiGeneratedCases((current) => (
                                              event.target.checked
                                                ? current
                                                : current.filter((testCase) => testCase.testCaseType !== type)
                                            ))
                                            setAiSelectedTestTypes((current) => (
                                              event.target.checked
                                                ? [...current, type]
                                                : current.filter((selectedType) => selectedType !== type)
                                            ))
                                          }}
                                        />
                                        <span>{type}</span>
                                      </label>
                                      <label className="ai-case-type-count">
                                        <span>Cases</span>
                                        <ClearableInput
                                          type="number"
                                          min="1"
                                          max="5"
                                          step="1"
                                          disabled={aiGenerationBusy || !isSelected}
                                          value={aiCaseCounts[type]}
                                          aria-label={`${type} case count`}
                                          onChange={(event) => {
                                            setAiGenerationError('')
                                            setAiCaseCounts((current) => ({
                                              ...current,
                                              [type]: event.target.value,
                                            }))
                                            setAiGeneratedCases((current) => current.filter((testCase) => testCase.testCaseType !== type))
                                          }}
                                        />
                                      </label>
                                    </div>
                                  )
                                })}
                              </fieldset>
                              <button
                                type="button"
                                className="primary-button"
                                disabled={aiGenerationBusy || !aiSelectedTestTypes.length}
                                onClick={handleGenerateAiTestCases}
                              >
                                {aiGenerationBusy ? 'Generating…' : 'Generate test cases'}
                              </button>
                            </div>
                            {aiGenerationError && <p className="ai-case-generator-error" role="alert">{aiGenerationError}</p>}
                            {aiGeneratedCases.length > 0 && <div className="ai-case-review">
                              <div className="ai-case-review-heading">
                                <strong>Review generated cases</strong>
                                <span>{aiGeneratedCases.length} draft{aiGeneratedCases.length === 1 ? '' : 's'} · edit each row before approval</span>
                              </div>
                              <div className="ai-case-review-table-wrap">
                                <table className="testcase-editor-table ai-generated-case-table">
                                  <thead>
                                    <tr>
                                      <th>FR ID</th>
                                      <th>FR Description</th>
                                      <th>Test Type</th>
                                      <th>Scenario</th>
                                      <th>Preconditions</th>
                                      <th>Input Data</th>
                                      <th>Test Steps</th>
                                      <th>Expected Result</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {aiGeneratedCases.map((testCase, index) => (
                                      <tr key={`ai-case-${index}`}>
                                        <td className="ai-case-review-id">{aiDraftRequirementId}</td>
                                        <td><div className="ai-case-review-requirement">{aiDraftRequirementDescription}</div></td>
                                        <td>
                                          <select
                                            value={testCase.testCaseType}
                                            aria-label={`Test type for draft ${index + 1}`}
                                            onChange={(event) => setAiGeneratedCases((current) => current.map((item, itemIndex) => (
                                              itemIndex === index ? { ...item, testCaseType: event.target.value } : item
                                            )))}
                                          >
                                            {testCaseTypeOptions.map((type) => <option key={type}>{type}</option>)}
                                          </select>
                                        </td>
                                        {[
                                          ['Scenario', 'testScenario'],
                                          ['Preconditions', 'preConditions'],
                                          ['Input data', 'testInputData'],
                                          ['Test steps', 'testSteps'],
                                          ['Expected result', 'expectedResult'],
                                        ].map(([label, field]) => (
                                          <td key={field}>
                                            <ClearableTextarea
                                              rows={field === 'testSteps' || field === 'expectedResult' ? 3 : 2}
                                              value={testCase[field] ?? ''}
                                              aria-label={`${label} for draft ${index + 1}`}
                                              onChange={(event) => setAiGeneratedCases((current) => current.map((item, itemIndex) => (
                                                itemIndex === index ? { ...item, [field]: event.target.value } : item
                                              )))}
                                            />
                                          </td>
                                        ))}
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              </div>
                              <div className="ai-case-review-actions">
                                <button type="button" className="primary-button" onClick={handleApproveAiTestCases}>
                                  Review TC
                                </button>
                              </div>
                            </div>}
                          </>
                        )}
                      </section>
                    </div>}
                  </form>
                </div>}
              </div>
            </section>

            {showAddSubModuleForm && (
              <div className="app-modal-backdrop" role="presentation">
                <form className="app-modal edit-modal" onSubmit={handleAddSubModule} onClick={(event) => event.stopPropagation()}>
                  <div className="app-modal-header">
                    <div>
                      <p className="eyebrow">MODULE STRUCTURE</p>
                      <h2>Add {hierarchyChildLabel}</h2>
                    </div>
                    <CloseButton onClick={closeAddSubModuleForm} label="Close add submodule dialog" />
                  </div>
                  <label>
                    {hierarchyChildLabel} Name
                    <ClearableInput
                            type="text"
                            maxLength={15}
                            placeholder="Enter submodule name"
                            value={newSubModuleName}
                            onChange={(event) => setNewSubModuleName(event.target.value)}
                            autoFocus
                          />
                  </label>
                  <div className="app-modal-actions">
                    <button type="button" className="secondary-button" onClick={closeAddSubModuleForm}>Cancel</button>
                    <button type="submit" className="primary-button" disabled={!newSubModuleName.trim()}>Save {hierarchyChildLabel}</button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}

        {activeView === 'runs' && hasFeaturePermission('regression_runs', 'view') && selectedProject && (
          <>
            <header className="project-header-bar test-cycle-header">
              <div className="project-header-main">
                <div>
                  <p className="eyebrow">TEST EXECUTION / CYCLES</p>
                  <h1>{selectedProject.name} test cycles</h1>
                  <p className="header-supporting-text">Independent executions and cycle comparisons.</p>
                </div>
                <div className="project-header-actions">
                  <button type="button" className="secondary-button" onClick={() => setActiveView('module')}>Back to workspace</button>
                  {canManageTestwork && <button type="button" className="primary-button" onClick={() => setShowTestCycleForm((current) => !current)}>{showTestCycleForm ? 'Close cycle form' : 'New test cycle'}</button>}
                </div>
              </div>
            </header>

            <section className="panel test-cycle-panel">
              <div className="test-cycle-toolbar">
                <label>Active cycle
                  <select value={selectedTestCycle?.id ?? ''} onChange={(event) => setSelectedTestCycleId(event.target.value)}>
                    <option value="">Select a cycle</option>
                    {projectTestCycles.map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.name}</option>)}
                  </select>
                </label>
                <label>Compare with
                  <select value={comparisonTestCycleId} onChange={(event) => setComparisonTestCycleId(event.target.value)}>
                    <option value="">No comparison</option>
                    {projectTestCycles.filter((cycle) => cycle.id !== selectedTestCycle?.id).map((cycle) => <option key={cycle.id} value={cycle.id}>{cycle.name}</option>)}
                  </select>
                </label>
              </div>

              {showTestCycleForm && canManageTestwork && (
                <form className="test-cycle-create-form" onSubmit={handleCreateTestCycle}>
                  <div className="test-cycle-form-fields">
                    <label>Cycle name<ClearableInput required value={newTestCycleForm.name} placeholder="Release 2.4 Regression" onChange={(event) => setNewTestCycleForm((current) => ({ ...current, name: event.target.value }))} /></label>
                    <label>Build / version<ClearableInput value={newTestCycleForm.build} placeholder="2.4.0-rc1" onChange={(event) => setNewTestCycleForm((current) => ({ ...current, build: event.target.value }))} /></label>
                    <label>Environment<select value={newTestCycleForm.environment} onChange={(event) => setNewTestCycleForm((current) => ({ ...current, environment: event.target.value }))}>{executionEnvironmentOptions.map((environment) => <option key={environment}>{environment}</option>)}</select></label>
                  </div>
                  <div className="test-cycle-case-toolbar">
                    <ClearableInput type="search" value={newTestCycleForm.caseSearch} placeholder="Search cases by ID or scenario" onChange={(event) => setNewTestCycleForm((current) => ({ ...current, caseSearch: event.target.value }))} />
                    <label className="test-cycle-regression-filter"><ClearableInput type="checkbox" checked={newTestCycleForm.regressionOnly} onChange={(event) => setNewTestCycleForm((current) => ({ ...current, regressionOnly: event.target.checked }))} /> Regression cases only</label>
                    <button type="button" className="secondary-button small" onClick={() => {
                      const visibleIds = projectTestCaseEntries
                        .filter(({ testCase }) => (!newTestCycleForm.regressionOnly || testCase.regressionCandidate)
                          && matchesSearchQuery(`${testCase.id} ${testCase.testScenario || ''}`, newTestCycleForm.caseSearch))
                        .map(({ testCase }) => testCase.id)
                      setSelectedCycleCaseIds((current) => Array.from(new Set([...current, ...visibleIds])))
                    }}>Select visible</button>
                    <span>{selectedCycleCaseIds.length} selected</span>
                  </div>
                  <div className="test-cycle-case-picker">
                    {projectTestCaseEntries
                      .filter(({ testCase }) => (!newTestCycleForm.regressionOnly || testCase.regressionCandidate)
                        && matchesSearchQuery(`${testCase.id} ${testCase.testScenario || ''}`, newTestCycleForm.caseSearch))
                      .map(({ module, subModule, testCase }) => (
                        <label className="test-cycle-case-option" key={testCase.id}>
                          <ClearableInput type="checkbox" checked={selectedCycleCaseIds.includes(testCase.id)} onChange={(event) => setSelectedCycleCaseIds((current) => event.target.checked ? [...current, testCase.id] : current.filter((id) => id !== testCase.id))} />
                          <span><strong>{testCase.id}</strong><small>{module.name} / {subModule.name}</small></span>
                          <span>{testCase.testScenario}</span>
                          {testCase.regressionCandidate && <span className="regression-tag">Regression</span>}
                        </label>
                      ))}
                    {!projectTestCaseEntries.length && <p className="empty-state">Add test cases to this project before creating a cycle.</p>}
                  </div>
                  <div className="app-modal-actions">
                    <button type="button" className="secondary-button" onClick={() => setShowTestCycleForm(false)}>Cancel</button>
                    <button type="submit" className="primary-button" disabled={!selectedCycleCaseIds.length}>Create cycle</button>
                  </div>
                </form>
              )}

              {selectedTestCycle ? (
                <>
                  <div className="test-cycle-summary">
                    <div><span>Cycle</span><strong>{selectedTestCycle.name}</strong></div>
                    <div><span>Build</span><strong>{selectedTestCycle.build || 'Not set'}</strong></div>
                    <div><span>Environment</span><strong>{selectedTestCycle.environment || 'Not set'}</strong></div>
                    <div><span>Cases</span><strong>{selectedCycleExecutions.length}</strong></div>
                    {executionOptions.map((status) => <div className={`cycle-count cycle-${status.toLowerCase().replace(/\s+/g, '-')}`} key={status}><span>{status}</span><strong>{selectedCycleExecutions.filter((execution) => execution.status === status).length}</strong></div>)}
                  </div>
                  {canManageTestwork && <div className="test-cycle-cycle-actions"><span>Created {new Date(selectedTestCycle.createdAt).toLocaleString()}</span><button type="button" className="table-remove-button" onClick={() => handleDeleteTestCycle(selectedTestCycle)}>Delete cycle</button></div>}

                  <div className="test-cycle-execution-list">
                    {selectedCycleExecutions.map((execution) => {
                      const entry = projectTestCaseEntries.find((item) => item.testCase.id === execution.testCaseId)
                      if (!entry) return null

                      return (
                        <article className="test-cycle-execution-card" key={execution.id}>
                          <div className="test-cycle-execution-heading">
                            <div><strong>{execution.testCaseId}</strong><span>Iteration {execution.iteration || 1}</span><p>{entry.testCase.testScenario}</p></div>
                            <label>Result<select disabled={!canExecuteTests} value={execution.status || 'Not Run'} onChange={(event) => handleTestCycleExecutionFieldChange(selectedTestCycle.id, execution.id, 'status', event.target.value)}>{executionOptions.map((status) => <option key={status}>{status}</option>)}</select></label>
                          </div>
                          <div className="test-cycle-execution-meta"><span>{execution.build || 'Build not set'}</span><span>{execution.environment || 'Environment not set'}</span><span>{execution.executedBy ? `Run by ${execution.executedBy}` : 'Not yet executed'}</span></div>
                          <div className="test-cycle-execution-fields">
                            <label>Input data<ClearableTextarea disabled={!canExecuteTests} rows="2" value={execution.inputData || ''} onChange={(event) => handleTestCycleExecutionFieldChange(selectedTestCycle.id, execution.id, 'inputData', event.target.value)} /></label>
                            <label>Execution notes<ClearableTextarea disabled={!canExecuteTests} rows="2" value={execution.notes || ''} onChange={(event) => handleTestCycleExecutionFieldChange(selectedTestCycle.id, execution.id, 'notes', event.target.value)} /></label>
                            <label>Bug ID / link<ClearableInput disabled={!canExecuteTests} value={execution.bugIdLink || ''} onChange={(event) => handleTestCycleExecutionFieldChange(selectedTestCycle.id, execution.id, 'bugIdLink', event.target.value)} /></label>
                            <label>Evidence URL<ClearableInput disabled={!canExecuteTests} type="url" value={execution.evidenceUrl || ''} placeholder="https://..." onChange={(event) => handleTestCycleExecutionFieldChange(selectedTestCycle.id, execution.id, 'evidenceUrl', event.target.value)} />{execution.evidenceUrl && <a href={execution.evidenceUrl} target="_blank" rel="noreferrer">Open evidence</a>}</label>
                          </div>
                          <TestCycleEvidenceControl
                            projectId={selectedProject.id}
                            execution={execution}
                            canManage={canExecuteTests}
                            onAttach={(attachment) => updateTestCycleExecution(
                              selectedTestCycle.id,
                              execution.id,
                              (current) => {
                                const currentAttachments = current.evidenceAttachments ?? []
                                return {
                                  ...current,
                                  evidenceAttachments: [...currentAttachments, attachment],
                                }
                              },
                              `Evidence added to cycle execution ${execution.id}`,
                            )}
                          />
                          {execution.stepResults?.length > 0 && <details className="test-cycle-step-details">
                            <summary>Step results ({execution.stepResults.filter((step) => step.status !== 'Not Run').length}/{execution.stepResults.length} completed)</summary>
                            <div className="test-cycle-steps">
                              {execution.stepResults.map((step, stepIndex) => <div className="test-cycle-step-row" key={`${execution.id}-step-${stepIndex}`}>
                                <span>{stepIndex + 1}. {step.description}</span>
                                <select disabled={!canExecuteTests} value={step.status || 'Not Run'} onChange={(event) => handleTestCycleStepChange(selectedTestCycle.id, execution.id, stepIndex, 'status', event.target.value)}>{executionOptions.map((status) => <option key={status}>{status}</option>)}</select>
                                <ClearableInput disabled={!canExecuteTests} value={step.notes || ''} placeholder="Step note" onChange={(event) => handleTestCycleStepChange(selectedTestCycle.id, execution.id, stepIndex, 'notes', event.target.value)} />
                              </div>)}
                            </div>
                          </details>}
                          {canExecuteTests && <button type="button" className="secondary-button small test-cycle-rerun" onClick={() => handleAddTestCycleIteration(selectedTestCycle, execution)}>Add input iteration</button>}
                        </article>
                      )
                    })}
                    {!selectedCycleExecutions.length && <p className="empty-state">This cycle has no test cases.</p>}
                  </div>

                  {comparisonTestCycleId && (() => {
                    const previousCycle = projectTestCycles.find((cycle) => cycle.id === comparisonTestCycleId)
                    if (!previousCycle) return null
                    const previousByCase = new Map((previousCycle.executions ?? []).map((execution) => [execution.testCaseId, execution.status]))
                    const currentByCase = new Map(selectedCycleExecutions.map((execution) => [execution.testCaseId, execution.status]))
                    const comparedIds = Array.from(new Set([...previousByCase.keys(), ...currentByCase.keys()]))
                    return <section className="test-cycle-comparison">
                      <div className="panel-header"><h2>Cycle comparison</h2><span>{previousCycle.name} → {selectedTestCycle.name}</span></div>
                      <div className="test-cycle-comparison-list">
                        {comparedIds.map((testCaseId) => {
                          const previousStatus = previousByCase.get(testCaseId) || 'Not included'
                          const currentStatus = currentByCase.get(testCaseId) || 'Not included'
                          const regressed = previousStatus !== 'Fail' && currentStatus === 'Fail'
                          const improved = previousStatus === 'Fail' && currentStatus === 'Pass'
                          return <div className="test-cycle-comparison-row" key={testCaseId}><strong>{testCaseId}</strong><span>{previousStatus}</span><span aria-hidden="true">→</span><span>{currentStatus}</span><b className={regressed ? 'comparison-regressed' : improved ? 'comparison-improved' : ''}>{regressed ? 'Regression' : improved ? 'Improved' : previousStatus === currentStatus ? 'Unchanged' : 'Changed'}</b></div>
                        })}
                      </div>
                    </section>
                  })()}
                </>
              ) : !showTestCycleForm && <div className="test-cycle-empty-state"><h2>No test cycles yet</h2><p>Create a cycle to run existing cases against a build or environment without replacing their saved definitions.</p>{canManageTestwork && <button type="button" className="primary-button" onClick={() => setShowTestCycleForm(true)}>Create first cycle</button>}</div>}
            </section>
          </>
        )}

        {activeView === 'add-fr' && selectedModule && (
          <>
            <header className="project-header-bar">
              <div className="project-header-main">
                <div>
                  <p className="eyebrow">ADD FUNCTIONAL REQUIREMENT</p>
                  <h1>{selectedModule.name}</h1>
                </div>
                <div className="project-header-actions">
                  <button type="button" className="secondary-button" onClick={() => setActiveView('module')}>
                    Back to module
                  </button>
                  <button type="button" className="primary-button" onClick={() => setActiveView('report')}>
                    Execution Report
                  </button>
                </div>
              </div>
            </header>

            <section className="panel">
              <div className="panel-header">
                <h2>New Functional Requirement</h2>
              </div>
              <form onSubmit={handleAddRequirement} className="quick-add-form">
                <label>
                  FR ID
                  <ClearableInput
                    type="text"
                    placeholder="FR ID"
                    value={newRequirementId}
                    onChange={(event) => setNewRequirementId(event.target.value)}
                  />
                </label>
                <label>
                  Requirement Title
                  <ClearableInput
                    type="text"
                    placeholder="Requirement title"
                    value={newRequirementTitle}
                    onChange={(event) => setNewRequirementTitle(event.target.value)}
                  />
                </label>
                <label>
                  Requirement Description
                  <ClearableTextarea
                    rows="3"
                    placeholder="Requirement description"
                    value={newRequirementDescription}
                    onChange={(event) => setNewRequirementDescription(event.target.value)}
                  />
                </label>
                <label>
                  Risk Priority
                  <select value={newRequirementPriority} onChange={(event) => setNewRequirementPriority(event.target.value)}>
                    <option>Low</option>
                    <option>Medium</option>
                    <option>High</option>
                  </select>
                </label>
                <label className="module-availability-toggle">
                  <ClearableInput type="checkbox" checked={newRequirementAvailableToTest} onChange={(event) => setNewRequirementAvailableToTest(event.target.checked)} />
                  Available to Test
                </label>
                {Object.keys(singleCaseErrors).length > 0 && (
                  <ul className="form-error" role="alert">
                    {Object.values(singleCaseErrors).map((error) => <li key={error}>{error}</li>)}
                  </ul>
                )}
                <button type="submit" className="primary-button">
                  Save FR
                </button>
              </form>
              {showSingleCasePreview && (
                <div className="app-modal-backdrop" role="presentation" onClick={() => setShowSingleCasePreview(false)}>
                  <section className="app-modal" role="dialog" aria-modal="true" aria-labelledby="single-case-preview-title" onClick={(event) => event.stopPropagation()}>
                    <div className="app-modal-header">
                      <div>
                        <p className="eyebrow">CREATE PREVIEW</p>
                        <h2 id="single-case-preview-title">Review requirement and test case</h2>
                      </div>
                      <button type="button" className="secondary-button" onClick={() => setShowSingleCasePreview(false)}>Cancel</button>
                    </div>
                    <p><strong>{newRequirementId}</strong> · {newRequirementTitle}</p>
                    <p>{newTestCaseId} · {newTestScenario}</p>
                    {singleRequirementDuplicateWarnings.length > 0 && (
                      <div className="duplicate-scenario-warning" role="status">
                        Possible duplicate requirement: {singleRequirementDuplicateWarnings.map((warning) => `${warning.id} (${warning.title})`).join(', ')}.
                      </div>
                    )}
                    {singleCaseDuplicateWarnings.length > 0 && (
                      <div className="duplicate-scenario-warning" role="status">
                        Possible duplicate scenario found: {singleCaseDuplicateWarnings.flatMap((warning) => warning.matches).join(', ')}. You can still create this case if the scenarios are intentionally distinct.
                      </div>
                    )}
                    <div className="app-modal-actions">
                      <button type="button" className="secondary-button" onClick={() => setShowSingleCasePreview(false)}>Back to edit</button>
                      <button type="button" className="primary-button" onClick={() => void handleAddRequirement(null, true)}>Create requirement</button>
                    </div>
                  </section>
                </div>
              )}
            </section>
          </>
        )}

        {activeView === 'fr' && selectedRequirement && (
          <>
            <section className="panel">
              <div className="fr-tab-strip" role="tablist" aria-label="Functional requirements">
                {(selectedSubModule?.requirements ?? []).map((requirement) => (
                  <button
                    key={requirement.id}
                    type="button"
                    role="tab"
                    aria-selected={requirement.id === selectedRequirement.id}
                    className={requirement.id === selectedRequirement.id ? 'fr-tab active' : 'fr-tab'}
                    onClick={() => {
                      setSelectedRequirementId(requirement.id)
                      setSelectedTestCaseId('')
                      setIsBulkEditing(false)
                    }}
                  >
                    {requirement.id}
                  </button>
                ))}
              </div>
              <div className="fr-testcases-section">
                <div className="fr-testcases-header">
                  <div>
                    <span className="entity-card-key">{selectedRequirement.id}</span>
                    <h2>Test Cases</h2>
                    <p className="fr-testcases-context">{selectedRequirement.title || selectedRequirement.description}</p>
                    <p className="fr-testcases-description">{selectedRequirement.description}</p>
                  </div>
                  <div className="testcase-action-group">
                    <span className="execution-count-tag pass">
                      Pass: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Pass').length}
                    </span>
                    <span className="execution-count-tag fail">
                      Fail: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Fail').length}
                    </span>
                    <button type="button" className="secondary-button" onClick={() => setActiveView('module')}>
                      Back to module
                    </button>
                    <button type="button" className="primary-button" onClick={() => setActiveView('report')}>
                      Execution Report
                    </button>
                    {canEditTestCases && <button type="button" className="secondary-button" onClick={() => openBulkEditor('edit')} disabled={isBulkEditing}>
                      Edit Test Cases
                    </button>}
                    {canCreateTestCases && !isBulkEditing && (
                      <button type="button" className="secondary-button" onClick={() => openBulkEditor('add')}>
                        Add Test Case
                      </button>
                    )}
                  </div>
                </div>

                <div className="list-toolbar compact-toolbar fr-testcases-toolbar">
                  <ClearableInput
                    type="search"
                    value={testcaseSearch}
                    onChange={(event) => setTestcaseSearch(event.target.value)}
                    placeholder="Search test case ID or scenario"
                  />
                  <select value={testcaseFilter} onChange={(event) => setTestcaseFilter(event.target.value)}>
                    <option value="all">All results</option>
                    <option value="Pass">Pass</option>
                    <option value="Fail">Fail</option>
                    <option value="Blocked">Blocked</option>
                    <option value="Not Run">Not Run</option>
                  </select>
                </div>

                {isBulkEditing ? (
                  <form onSubmit={handleBulkSave} className="inline-bulk-editor">
                    {bulkImportError && <div className="bulk-notice">{bulkImportError}</div>}
                    {bulkImportPreview}
                    <div className="bulk-grid-wrap" onPaste={handleBulkPaste}>
                      <table className="bulk-grid">
                        <thead>
                          <tr>
                            <th className="bulk-drag-cell" aria-label="Reorder" />
                            <th className="bulk-select-cell">
                              <ClearableInput
                                type="checkbox"
                                aria-label="Select all test cases"
                                checked={bulkRows.length > 0 && selectedBulkRows.length === bulkRows.length}
                                onChange={(event) => setSelectedBulkRows(event.target.checked ? bulkRows.map((_, index) => index) : [])}
                              />
                            </th>
                            <th>UAT Test Case</th>
                            <th>Test Case ID</th>
                            {bulkTestCaseFields.map((field) => <th key={field.key}>{field.label}</th>)}
                            <th aria-label="Actions" />
                          </tr>
                        </thead>
                        <tbody>
                          {bulkRows.map((row, rowIndex) => {
                            const rowErrors = bulkValidation.errors[rowIndex]
                            return (
                              <tr
                                data-bulk-row-index={rowIndex}
                                key={`inline-bulk-row-${rowIndex}`}
                                className={`${rowErrors.length && showBulkValidationFeedback ? 'has-errors' : ''} ${draggingBulkRow === rowIndex ? 'dragging-bulk-row' : ''}`}
                                onDragOver={(event) => event.preventDefault()}
                                onDrop={() => {
                                  reorderBulkRow(draggingBulkRow, rowIndex)
                                  setDraggingBulkRow(null)
                                }}
                              >
                                <td className="bulk-drag-cell">
                                  <button
                                    type="button"
                                    className="bulk-drag-handle"
                                    draggable="true"
                                    aria-label={`Drag to reorder ${row.testCaseId || `row ${rowIndex + 1}`}`}
                                    onDragStart={() => setDraggingBulkRow(rowIndex)}
                                    onDragEnd={() => setDraggingBulkRow(null)}
                                  >
                                    <span aria-hidden="true" />
                                  </button>
                                </td>
                                <td className="bulk-select-cell">
                                  <ClearableInput
                                    type="checkbox"
                                    aria-label={`Select ${row.testCaseId || `row ${rowIndex + 1}`}`}
                                    checked={selectedBulkRows.includes(rowIndex)}
                                    onChange={(event) => setSelectedBulkRows((current) => event.target.checked
                                      ? [...current, rowIndex]
                                      : current.filter((index) => index !== rowIndex))}
                                  />
                                </td>
                                <td className="uat-case-cell"><ClearableInput type="checkbox" data-no-bulk-paste="true" aria-label={`Mark ${row.testCaseId || `row ${rowIndex + 1}`} as a UAT test case`} checked={Boolean(row.isUatTestCase)} onChange={(event) => updateBulkRow(rowIndex, 'isUatTestCase', event.target.checked)} /></td>
                                <td className="bulk-id-cell">
                                  <ClearableInput
                                    value={bulkValidation.rows[rowIndex].testCaseId}
                                    readOnly
                                  />
                                </td>
                                {bulkTestCaseFields.map((field) => (
                                  <td key={field.key}>
                                    {field.key === 'testCaseType' ? (
                                      <select data-field={field.key} value={normalizeTestCaseType(row[field.key])} onChange={(event) => updateBulkRow(rowIndex, field.key, event.target.value)}>
                                        {testCaseTypeOptions.map((type) => <option key={type}>{type}</option>)}
                                      </select>
                                    ) : ['tester1', 'executionEnvironment', 'testPhase', 'boardStatus'].includes(field.key) ? (
                                      <span className="bulk-readonly-value">{row[field.key] || 'Not set'}</span>
                                    ) : field.key === 'executedOn' ? (
                                      <ClearableInput type="date" data-field={field.key} value={row[field.key]} onChange={(event) => updateBulkRow(rowIndex, field.key, event.target.value)} />
                                    ) : (
                                      <ClearableTextarea
                                        data-field={field.key}
                                        rows={field.key === 'testScenario' || field.key === 'testSteps' || field.key === 'expectedResult' ? 3 : 2}
                                        value={row[field.key]}
                                        placeholder={field.label}
                                        onChange={(event) => updateBulkRow(rowIndex, field.key, event.target.value)}
                                      />
                                    )}
                                  </td>
                                ))}
                                <td>
                                  {rowErrors.length > 0 && showBulkValidationFeedback && <span className="bulk-row-error">{rowErrors.join(', ')}</span>}
                                </td>
                              </tr>
                            )
                          })}
                        </tbody>
                      </table>
                    </div>
                    <div className="bulk-editor-footer">
                      {bulkMode === 'add' && (
                        <button type="button" className="secondary-button" onClick={() => setBulkRows((current) => [...current, createBulkTestCaseRow()])}>
                          Add Row
                        </button>
                      )}
                      {(bulkMode !== 'edit' || canDeleteTestCases) && <button
                        type="button"
                        className="secondary-button"
                        disabled={!selectedBulkRows.length}
                        onClick={() => void removeSelectedBulkRowsFromEditor()}
                      >
                        Remove Selected
                      </button>}
                      {bulkRowUndoStack.length > 0 && <button type="button" className="secondary-button" onClick={undoBulkEditorRowRemoval}>Undo last remove</button>}
                      <div className="bulk-preview-summary">
                        {showBulkValidationFeedback && `${bulkValidationErrorCount} rows with errors`}
                      </div>
                      <button type="button" className="secondary-button" onClick={closeBulkEditor}>
                        Cancel
                      </button>
                      <button type="submit" className="primary-button" disabled={bulkMode === 'edit' && !hasBulkChanges}>
                        {hasRemovedBulkRows
                          ? bulkEditScope === 'uat-project' ? 'Remove UAT & Save' : 'Delete & Save'
                          : 'Save Test Cases'}
                      </button>
                    </div>
                  </form>
                ) : filteredTestCases.length ? (
                  <div className="fr-testcases-table-wrap">
                    <table className="fr-testcases-table">
                      <thead>
                        <tr>
                          <th>Test Case ID</th>
                          <th>Type</th>
                          <th>Scenario</th>
                          <th>Execution Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredTestCases.map((testCase) => (
                          <tr key={testCase.id}>
                            <td className="bulk-id-cell">
                              <button type="button" className="testcase-id-link" onClick={() => openTestCaseDetails(testCase.id)}>
                                {testCase.id}
                              </button>
                            </td>
                            <td><TestCaseTypeBadge type={testCase.testCaseType} /></td>
                            <td>{testCase.testScenario}</td>
                            <td>
                              <span className={`status-pill ${(testCase.tester1 || 'Not Run').toLowerCase().replace(/\s+/g, '')}`}>
                                {testCase.tester1 || 'Not Run'}
                              </span>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="detail-empty">No test cases created for this requirement yet.</div>
                )}

              </div>

            </section>
          </>
        )}

        {activeView === 'testcase' && selectedRequirement && (
          <>
            <header className="project-header-bar">
              <div className="project-header-main">
                <div>
                  <p className="eyebrow">TEST CASES</p>
                  <h1>{selectedRequirement.id}</h1>
                </div>
                <div className="project-header-actions">
                  <button type="button" className="secondary-button" onClick={() => setActiveView('fr')}>
                    Back to FR
                  </button>
                  {canEditTestCases && <div className="testcase-action-group">
                    <button type="button" className="secondary-button" onClick={() => openBulkEditor('edit')} disabled={isBulkEditing}>
                      Edit Test Cases
                    </button>
                    {canCreateTestCases && !isBulkEditing && (
                      <button type="button" className="secondary-button" onClick={() => openBulkEditor('add')}>
                        Add Test Case
                      </button>
                    )}
                  </div>}
                      <button type="button" className="primary-button" onClick={() => setActiveView('report')}>
                        Execution Report
                      </button>
                </div>
              </div>
            </header>

            <div className="project-breadcrumb">
              <button type="button" className="breadcrumb-item" onClick={() => setActiveView('module')}>
                {selectedProject?.name}
              </button>
              <button type="button" className="breadcrumb-item" onClick={() => setActiveView('module')}>
                {selectedModule?.name}
              </button>
              <button type="button" className="breadcrumb-item" onClick={() => setActiveView('fr')}>
                {selectedRequirement.id}
              </button>
              <button type="button" className="breadcrumb-item current" onClick={() => setActiveView('testcase')}>
                Test Cases
              </button>
            </div>

            <section className="panel">
              <div className="testcase-summary">
                <div className="summary-chip pass">Pass: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Pass').length}</div>
                <div className="summary-chip fail">Fail: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Fail').length}</div>
                <div className="summary-chip blocked">Blocked: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Blocked').length}</div>
                <div className="summary-chip pending">Pending: {selectedRequirement.testCases.filter((testCase) => testCase.tester1 === 'Not Run').length}</div>
              </div>

              <div className="list-toolbar compact-toolbar">
                <ClearableInput
                  type="search"
                  value={testcaseSearch}
                  onChange={(event) => setTestcaseSearch(event.target.value)}
                  placeholder="Search test case"
                />
                <select value={testcaseFilter} onChange={(event) => setTestcaseFilter(event.target.value)}>
                  <option value="all">All results</option>
                  <option value="Pass">Pass</option>
                  <option value="Fail">Fail</option>
                  <option value="Blocked">Blocked</option>
                  <option value="Not Run">Not Run</option>
                </select>
              </div>

              <div className="testcase-full-table-wrap">
                <table className="testcase-full-table">
                  <thead>
                    <tr>
                      <th>Test Case ID</th>
                      <th>Type</th>
                      <th>Functional 1</th>
                      <th>Functional 2</th>
                      <th>Functional Test 3</th>
                      <th>Scenario</th>
                      <th>Preconditions</th>
                      <th>Input Data</th>
                      <th>Test Steps</th>
                      <th>Expected Result</th>
                      <th>Execution Status</th>
                      <th>Execution Environment</th>
                      <th>Bug ID / Link</th>
                      <th>Board Status</th>
                      <th>Executed On</th>
                      <th>Executed By</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredTestCases.map((testCase) => (
                      <tr key={`full-${testCase.id}`}>
                        <td>
                          <button type="button" className="testcase-id-link" onClick={() => openTestCaseDetails(testCase.id)}>
                            {testCase.id}
                          </button>
                        </td>
                        <td><TestCaseTypeBadge type={testCase.testCaseType} /></td>
                        <td>{testCase.functional1 || ''}</td>
                        <td>{testCase.functional2 || ''}</td>
                        <td>{testCase.functionalTest3 || ''}</td>
                        <td>{testCase.testScenario}</td>
                        <td>{testCase.preConditions}</td>
                        <td>{testCase.testInputData}</td>
                        <td dangerouslySetInnerHTML={{ __html: testCase.testSteps }} />
                        <td dangerouslySetInnerHTML={{ __html: testCase.expectedResult }} />
                        <td>{testCase.tester1 || 'Not Run'}</td>
                        <td>{testCase.executionEnvironment || ''}</td>
                        <td><BugLink value={testCase.bugIdLink} /></td>
                        <td>{boardColumns.find((column) => column.id === testCase.boardStatus)?.label || testCase.boardStatus}</td>
                        <td>{testCase.executedOn || 'Not executed'}</td>
                        <td>{testCase.executedBy || 'Not executed'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!filteredTestCases.length && <div className="detail-empty">No test cases match the current filters.</div>}
              </div>

              <div className="testcase-list detailed legacy-testcase-list">
                {filteredTestCases.length ? (
                  filteredTestCases.map((testCase) => {
                    const isExpanded = expandedTestCaseId === testCase.id

                    return (
                      <div
                        key={testCase.id}
                        className={isExpanded ? 'testcase-item detailed-item expanded' : 'testcase-item detailed-item'}
                        onClick={(event) => {
                          if (event.target.closest('select')) return
                          setExpandedTestCaseId(isExpanded ? '' : testCase.id)
                        }}
                        role="button"
                        tabIndex={0}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter' || event.key === ' ') {
                            event.preventDefault()
                            setExpandedTestCaseId(isExpanded ? '' : testCase.id)
                          }
                        }}
                      >
                        <div className="testcase-header compact-header">
                          <div className="testcase-header-left">
                            <span className="jira-key">{testCase.id}</span>
                            <span className="jira-summary">{testCase.testScenario}</span>
                          </div>

                          <div className="testcase-header-right">
                            <span className={`status-pill ${testCase.tester1.toLowerCase().replace(/\s+/g, '')}`}>
                              {testCase.tester1}
                            </span>
                            <button
                              type="button"
                              className="testcase-nav-button"
                              aria-label={`Open ${testCase.id}`}
                              onClick={(event) => {
                                event.stopPropagation()
                                setExpandedTestCaseId(isExpanded ? '' : testCase.id)
                              }}
                            >
                              →
                            </button>
                          </div>
                        </div>
                        <TestCasePhaseSummary testCase={testCase} />

                        {isExpanded && (
                          <>
                            <div className="testcase-detail-grid">
                              <div className="detail-field">
                                <span>Type</span>
                                <p>{testCase.testCaseType}</p>
                              </div>
                              <div className="detail-field wide">
                                <span>Pre-Conditions</span>
                                <p>{testCase.preConditions}</p>
                              </div>
                              <div className="detail-field wide">
                                <span>Test Input Data</span>
                                <p>{testCase.testInputData}</p>
                              </div>
                              <div className="detail-field wide">
                                <span>Test Steps</span>
                                <p dangerouslySetInnerHTML={{ __html: testCase.testSteps }} />
                              </div>
                              <div className="detail-field wide">
                                <span>Expected Result</span>
                                <p dangerouslySetInnerHTML={{ __html: testCase.expectedResult }} />
                              </div>
                            </div>

                          </>
                        )}
                      </div>
                    )
                  })
                ) : (
                  <div className="detail-empty">No test cases created for this requirement yet.</div>
                )}
              </div>
            </section>
          </>
        )}

        {activeView === 'bulk-testcases' && selectedRequirement && (
          <>
            <header className="project-header-bar">
              <div className="project-header-main">
                <div>
                  <p className="eyebrow">BULK TEST CASES</p>
                  <h1>{selectedRequirement.id}</h1>
                </div>
                <div className="project-header-actions">
                  <button type="button" className="secondary-button" onClick={() => setActiveView('fr')}>
                    Cancel
                  </button>
                </div>
              </div>
            </header>

            <section className="panel bulk-editor-panel">
              <div className="panel-header bulk-editor-heading">
                <div>
                  <h2>Edit test cases in bulk</h2>
                  <p>Edit the populated rows, or paste tab-separated rows from Excel directly into the grid.</p>
                </div>
                {!hasRemovedBulkRows && <span className="bulk-count">{bulkRows.length} rows ready</span>}
              </div>

              {bulkImportError && <div className="bulk-notice">{bulkImportError}</div>}
              {bulkImportPreview}

              <form onSubmit={handleBulkSave}>
                <div className="bulk-grid-wrap" onPaste={handleBulkPaste}>
                  <table className="bulk-grid">
                    <thead>
                      <tr>
                        <th>UAT Test Case</th>
                        <th>Test Case ID</th>
                        {bulkTestCaseFields.map((field) => <th key={field.key}>{field.label}</th>)}
                        <th aria-label="Actions" />
                      </tr>
                    </thead>
                    <tbody>
                      {bulkRows.map((row, rowIndex) => {
                        const rowErrors = bulkValidation.errors[rowIndex]
                        return (
                        <tr key={`bulk-row-${rowIndex}`} data-bulk-row-index={rowIndex} className={rowErrors.length && showBulkValidationFeedback ? 'has-errors' : ''}>
                            <td className="uat-case-cell"><ClearableInput type="checkbox" data-no-bulk-paste="true" aria-label={`Mark ${row.testCaseId || `row ${rowIndex + 1}`} as a UAT test case`} checked={Boolean(row.isUatTestCase)} onChange={(event) => updateBulkRow(rowIndex, 'isUatTestCase', event.target.checked)} /></td>
                            <td className="bulk-id-cell">
                              <ClearableInput
                                value={row.testCaseId || bulkValidation.rows[rowIndex].testCaseId}
                                readOnly
                              />
                            </td>
                            {bulkTestCaseFields.map((field) => (
                              <td key={field.key}>
                                {field.key === 'testCaseType' ? (
                                  <select data-field={field.key} value={normalizeTestCaseType(row[field.key])} onChange={(event) => updateBulkRow(rowIndex, field.key, event.target.value)}>
                                    {testCaseTypeOptions.map((type) => <option key={type}>{type}</option>)}
                                  </select>
                                ) : ['tester1', 'executionEnvironment', 'testPhase', 'boardStatus'].includes(field.key) ? (
                                  <span className="bulk-readonly-value">{row[field.key] || 'Not set'}</span>
                                ) : (
                                  <ClearableTextarea
                                    data-field={field.key}
                                    rows={field.key === 'testScenario' || field.key === 'testSteps' || field.key === 'expectedResult' ? 3 : 2}
                                    value={row[field.key]}
                                    placeholder={field.label}
                                    onChange={(event) => updateBulkRow(rowIndex, field.key, event.target.value)}
                                  />
                                )}
                              </td>
                            ))}
                            <td>
                              <button
                                type="button"
                                className="action-button danger small"
                                aria-label={`Remove row ${rowIndex + 1}`}
                                onClick={() => removeBulkEditorRows([rowIndex])}
                              >
                                x
                              </button>
                              {rowErrors.length > 0 && showBulkValidationFeedback && <span className="bulk-row-error">{rowErrors.join(', ')}</span>}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="bulk-editor-footer">
                  <div className="bulk-preview-summary">
                    {showBulkValidationFeedback && `${bulkValidationErrorCount} rows with errors`}
                  </div>
                  <button type="submit" className="primary-button" disabled={bulkMode === 'edit' && !hasBulkChanges}>
                    {hasRemovedBulkRows
                      ? bulkEditScope === 'uat-project' ? 'Remove UAT & Save' : 'Delete & Save'
                      : `Save ${bulkRows.length} Test Cases`}
                  </button>
                </div>
              </form>
            </section>
          </>
        )}

        {['board', 'module', 'uat', 'regression'].includes(activeView) && !selectedProject && isRefreshingAppData && (
          <section className="panel project-data-loading" role="status" aria-label="Loading project data">
            <div className="project-data-skeleton-heading" aria-hidden="true" />
            <div className="project-data-skeleton-cards" aria-hidden="true">
              {Array.from({ length: 4 }, (_, index) => <span key={index} />)}
            </div>
            <div className="project-data-skeleton-rows" aria-hidden="true">
              {Array.from({ length: 5 }, (_, index) => <span key={index} />)}
            </div>
          </section>
        )}

        {activeView === 'report' && hasFeaturePermission('execution_report', 'view') && !selectedProject && isRefreshingAppData && (
          <section className="panel execution-report-loading" role="status" aria-label="Loading execution report">
            <div className="execution-report-skeleton-toolbar" aria-hidden="true">
              {Array.from({ length: 6 }, (_, index) => <span key={index} />)}
            </div>
            <div className="execution-report-skeleton-table" aria-hidden="true">
              <div className="execution-report-skeleton-row is-header">
                {Array.from({ length: 7 }, (_, index) => <span key={index} />)}
              </div>
              {Array.from({ length: 5 }, (_, rowIndex) => (
                <div className="execution-report-skeleton-row" key={rowIndex}>
                  {Array.from({ length: 7 }, (_, columnIndex) => <span key={columnIndex} />)}
                </div>
              ))}
            </div>
          </section>
        )}

        {activeView === 'report' && hasFeaturePermission('execution_report', 'view') && selectedProject && (
          <>
            <section className="panel table-panel execution-report-panel">
              <div className="list-toolbar compact-toolbar module-list-toolbar execution-report-toolbar">
                <ClearableInput
                  type="search"
                  value={reportSearch}
                  onChange={(event) => setReportSearch(event.target.value)}
                  placeholder="Search ID, scenario, or executor"
                  aria-label="Search execution report"
                />
                <select aria-label="Filter by executor" value={reportExecutorFilter} onChange={(event) => {
                  setReportExecutorFilter(event.target.value)
                }}>
                  <option value="all">All executors</option>
                  {reportExecutorOptions.map((executor) => <option key={executor} value={executor}>{executor}</option>)}
                </select>
                <select aria-label="Filter by result" value={reportFilter} onChange={(event) => {
                  setReportFilter(event.target.value)
                }}>
                  <option value="all">All results</option>
                  <option value="Pass">Pass</option>
                  <option value="Fail">Fail</option>
                  <option value="Blocked">Blocked</option>
                  <option value="Not Run">Not Run</option>
                </select>
                <select
                  aria-label="Filter by phase"
                  value={reportPhaseFilter}
                  onChange={(event) => setReportPhaseFilter(event.target.value)}
                >
                  <option value="all">All phases</option>
                  {testPhaseOptions.map((phase) => <option key={phase} value={phase}>{phase}</option>)}
                </select>
                <select
                  aria-label="Filter by environment"
                  value={reportEnvironmentFilter}
                  onChange={(event) => setReportEnvironmentFilter(event.target.value)}
                >
                  <option value="all">All environments</option>
                  {executionEnvironmentOptions.map((environment) => <option key={environment} value={environment}>{environment}</option>)}
                </select>
                <div className="execution-report-header-actions">
                  <span>{filteredReportCases.length} / {selectedCases.length} records</span>
                  <button
                    type="button"
                    className={`secondary-button small${reportFailuresFirst ? ' active' : ''}`}
                    aria-label="Failures first"
                    aria-pressed={reportFailuresFirst}
                    onClick={() => setReportFailuresFirst((current) => !current)}
                  >
                    Failures first
                  </button>
                  <button
                    type="button"
                    className="secondary-button small"
                    disabled={!hasReportFilters}
                    onClick={resetReportFilters}
                  >
                    Reset filters
                  </button>
                  {canExportData && <button type="button" className="primary-button small export-excel-button execution-report-export-button" disabled={!filteredReportCases.length} onClick={() => exportToExcel(false, true)}>
                    <ExportIcon />Export filtered Excel
                  </button>}
                </div>
              </div>
              <div className="table-wrap execution-report-table-wrap">
                <table>
                  <thead>
                    <tr>
                      {visibleReportColumns.map(({ key, header }) => <th key={key}>{header}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {displayedReportCases.length ? displayedReportCases.map((item) => (
                      <tr key={`${item.requirementId}-${item.testCaseId}`}>
                        {visibleReportColumns.map(({ key, html, link }) => (
                          html
                            ? <td key={key} dangerouslySetInnerHTML={{ __html: item[key] }} />
                            : <td key={key}>{key === 'testCaseId' && item.hasFailureResult
                              ? <button
                                type="button"
                                className="execution-report-case-link"
                                aria-label={`Open failed test case ${item.testCaseId} details`}
                                title="Open test case details"
                                onClick={() => openExecutionViewForRequirement(item.requirementId, item.testCaseId, item.failureResult)}
                              >
                                {item[key]} <span aria-hidden="true">↗</span>
                              </button>
                              : link ? <BugLink value={item[key]} /> : key === 'testCaseType' ? <TestCaseTypeBadge type={item[key]} /> : item[key]}</td>
                        ))}
                      </tr>
                    )) : (
                      <tr>
                        <td className="execution-report-empty" colSpan={visibleReportColumns.length}>
                          <div className="execution-report-empty-state" role="status">
                            <strong>{selectedCases.length || hasReportFilters ? 'No matching results' : 'No test cases in this project'}</strong>
                            <span>{selectedCases.length || hasReportFilters
                              ? 'Try adjusting your search or filters.'
                              : 'Add test cases to see execution results here.'}</span>
                            {hasReportFilters && <button type="button" className="secondary-button small" onClick={resetReportFilters}>Reset filters</button>}
                          </div>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {activeView === 'regression' && hasFeaturePermission('regression_runs', 'view') && selectedProject && (
          <RegressionRuns
            key={selectedProject.id}
            project={selectedProject}
            caseEntries={projectTestCaseEntries}
            source={regressionPromptSource}
            canCreateRun={hasFeaturePermission('regression_runs', 'create_run') && !selectedProject.archived}
            canEditRun={hasFeaturePermission('regression_runs', 'edit_run') && !selectedProject.archived}
            canDeleteRun={hasFeaturePermission('regression_runs', 'delete_run') && !selectedProject.archived}
            canExecute={hasFeaturePermission('regression_runs', 'execute') && !selectedProject.archived}
            userName={user.name || user.username}
            onDismissPrompt={() => setRegressionPromptSource(null)}
            onCreateRun={async (run) => {
              const saved = await saveRegressionRun(run)
              return saved ? run.id : false
            }}
            onUpdateRun={updateRegressionRun}
            onDeleteRun={deleteRegressionRun}
          />
        )}
      </main>

      {phaseStatusDrilldown && (
        <div className="app-modal-backdrop phase-drilldown-backdrop" role="presentation" onClick={() => setPhaseStatusDrilldown('')}>
          <section
            className="app-modal phase-drilldown-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="phase-drilldown-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">{boardPhaseFilter === 'all' ? 'ALL PHASES' : boardPhaseFilter.toUpperCase()} · {selectedProject?.name}</p>
                <h2 id="phase-drilldown-title">{phaseStatusDrilldown} test cases</h2>
                <p>{phaseDrilldownCases.length} case{phaseDrilldownCases.length === 1 ? '' : 's'} match this result.</p>
              </div>
              <CloseButton onClick={() => setPhaseStatusDrilldown('')} label="Close phase result details" />
            </div>
            <div className="phase-drilldown-list">
              {phaseDrilldownCases.map((testCase) => (
                <article key={`${testCase.requirementId}-${testCase.testCaseId}`} className="phase-drilldown-item">
                  <div>
                    <strong>{testCase.testCaseId}</strong>
                    <span>{testCase.workPackage} · {testCase.requirementId}</span>
                    <p>{testCase.testScenario || 'No scenario provided'}</p>
                  </div>
                  <button
                    type="button"
                    className="secondary-button small"
                    onClick={() => {
                      setSelectedModuleId(testCase.moduleId)
                      setSelectedSubModuleId(testCase.subModuleId)
                      setSelectedRequirementId(testCase.requirementId)
                      setSelectedTestCaseId(testCase.testCaseId)
                      setSelectedRetestContext(null)
                      setExecutionPhaseOverride({
                        testCaseId: testCase.testCaseId,
                        phase: testCase.drilldownPhase,
                        environment: testCase.drilldownEnvironment,
                      })
                      setIsExecutionExpanded(true)
                      setActiveView('module')
                      setPhaseStatusDrilldown('')
                    }}
                  >
                    Open case
                  </button>
                </article>
              ))}
              {!phaseDrilldownCases.length && <p className="phase-drilldown-empty">No test cases match this result.</p>}
            </div>
          </section>
        </div>
      )}

      {testCaseConflict && (
        <div className="app-modal-backdrop" role="presentation">
          <section
            className="app-modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="test-case-conflict-title"
          >
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">SAVE CONFLICT</p>
                <h2 id="test-case-conflict-title">This test case changed elsewhere</h2>
                <p>{testCaseConflict.testCaseId} was updated by another user after you opened it.</p>
              </div>
            </div>
            <p>Your edits are preserved. Choose whether to reload the latest version or replace it with your version.</p>
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" onClick={() => void resolveTestCaseConflict(false)}>
                Reload latest
              </button>
              <button type="button" className="primary-button" onClick={() => void resolveTestCaseConflict(true)}>
                Save my version over latest
              </button>
            </div>
          </section>
        </div>
      )}

      {showBulkChangePreview && (
        <div className="app-modal-backdrop bulk-change-preview-backdrop" role="presentation" onClick={() => setShowBulkChangePreview(false)}>
          <section
            className="app-modal bulk-change-preview-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="bulk-change-preview-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">REVIEW BEFORE SAVING</p>
                <h2 id="bulk-change-preview-title">Bulk edit change preview</h2>
                <p>{getBulkChangePreviewRows().length} test case{getBulkChangePreviewRows().length === 1 ? '' : 's'} will be changed.</p>
              </div>
              <button type="button" className="secondary-button" onClick={() => setShowBulkChangePreview(false)}>Back to editor</button>
            </div>
            <div className="bulk-change-preview-list">
              {getBulkChangePreviewRows().map((entry) => (
                <article key={entry.id}>
                  <strong>{entry.id}</strong>
                  <span>{entry.changes}</span>
                </article>
              ))}
              {!getBulkChangePreviewRows().length && <p>No field changes were detected.</p>}
            </div>
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setShowBulkChangePreview(false)}>Cancel</button>
              <button
                type="button"
                className="primary-button"
                disabled={!getBulkChangePreviewRows().length}
                onClick={() => {
                  bulkChangePreviewApprovedRef.current = true
                  void handleBulkSave({ preventDefault: () => {} })
                }}
              >
                Continue and Save
              </button>
            </div>
          </section>
        </div>
      )}

      {showUserGuide && (
        <div className="app-modal-backdrop user-guide-backdrop" role="presentation">
          <section
            className="app-modal user-guide-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-guide-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="app-modal-header user-guide-header">
              <div>
                <p className="eyebrow">CAD IT TEST TRACKER</p>
                <h2 id="user-guide-title">User Guide · Complete workflow</h2>
                <p>Screen-by-screen guidance for roles, projects, test design, execution, UAT, reports, and administration.</p>
              </div>
              <CloseButton onClick={closeUserGuide} label="Close user guide" />
            </div>

            <div className="user-guide-content">
              {inAppUserGuideSections.map(({ title, tag, steps }, index) => (
                <section className="user-guide-section" key={title}>
                  <span className="user-guide-step">{String(index + 1).padStart(2, '0')}</span>
                  <div>
                    <h3>{title}{tag && <small>{tag}</small>}</h3>
                    <ol>{steps.map((step) => <li key={step}>{step}</li>)}</ol>
                  </div>
                </section>
              ))}
            </div>

            <div className="app-modal-actions user-guide-footer">
              <span>Need access? Ask an administrator to review your role. For full procedures, use the client User Guide PDF.</span>
              <button type="button" className="primary-button" onClick={closeUserGuide}>Got it</button>
            </div>
          </section>
        </div>
      )}

      {editProjectForm && canManageProjects && (
        <div className="app-modal-backdrop" role="presentation">
          <form className="app-modal edit-modal project-edit-modal" onSubmit={saveProjectEdit} onClick={(event) => event.stopPropagation()}>
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">PROJECT SETTINGS</p>
                <h2>Edit Project</h2>
              </div>
              <CloseButton
                onClick={() => setEditProjectForm(null)}
                label="Close edit project dialog"
                disabled={projectFormSaveStatus === 'saving'}
              />
            </div>
            <label>Project Name<ClearableInput value={editProjectForm.name} onChange={(event) => setEditProjectForm((current) => ({ ...current, name: event.target.value }))} /></label>
            <div className="two-column-grid">
              <label>Start Date<ClearableInput type="date" aria-label="Project start date" value={editProjectForm.startDate} onChange={(event) => setEditProjectForm((current) => ({ ...current, startDate: event.target.value }))} /></label>
              <label>End Date<ClearableInput type="date" aria-label="Project end date" value={editProjectForm.endDate} onChange={(event) => setEditProjectForm((current) => ({ ...current, endDate: event.target.value }))} /></label>
            </div>
            <label>GitLab Project Home URL (Optional)<ClearableInput type="url" placeholder="https://gitlab.example/group/project" value={editProjectForm.gitLabProjectUrl} onChange={(event) => setEditProjectForm((current) => ({ ...current, gitLabProjectUrl: event.target.value }))} /></label>
            <p className="gitlab-settings-help">Use the project home page, not an issue URL. Leave blank to disable GitLab issue creation for this project.</p>
            <label className="project-board-count-field">
              Number of team boards
              <input
                type="number"
                aria-label="Number of team boards"
                min={1}
                max={50}
                required
                value={editProjectForm.boardCount}
                onChange={(event) => {
                  const boardCount = Number(event.target.value)
                  setEditProjectForm((current) => {
                    if (!current) return current
                    const project = projects.find((entry) => entry.id === current.id)
                    const boards = project
                      && Number.isInteger(boardCount)
                      && boardCount > current.boards.length
                      && boardCount <= 50
                      ? addProjectBoardsUntilCount(project, current.boards, boardCount)
                      : current.boards
                    return { ...current, boardCount, boards }
                  })
                }}
              />
            </label>
            <section className="project-board-assignment-panel" aria-label="Edit board access">
              <div>
                <h3>Board access</h3>
                <p>Choose which QA Engineers and Viewers can access each team board. Viewers remain read-only.</p>
              </div>
              <BoardAccessAssignments
                boards={editProjectForm.boards.slice(0, Math.min(Math.max(editProjectForm.boardCount, 0), 50))}
                users={users}
                getAssignedUserIds={(board) => [
                  ...(board.memberUserIds ?? []),
                  ...(board.viewerUserIds ?? []),
                ]}
                onToggle={(board, _index, userId, assigned) => {
                  const role = users.find((entry) => entry.id === userId)?.role
                  const assignmentField = role === 'qa_engineer' ? 'memberUserIds' : 'viewerUserIds'
                  setEditProjectForm((current) => ({
                    ...current,
                    accessAssignmentsChanged: true,
                    boards: current.boards.map((entry) => {
                      if (entry.id !== board.id) return entry
                      const userIds = new Set(entry[assignmentField] ?? [])
                      if (assigned) userIds.add(userId)
                      else userIds.delete(userId)
                      return { ...entry, [assignmentField]: [...userIds] }
                    }),
                  }))
                }}
              />
            </section>
            <div className="app-modal-actions">
              <SaveStateIndicator status={projectFormSaveStatus} className="project-edit-save-state" />
              <button type="button" className="secondary-button" disabled={projectFormSaveStatus === 'saving'} onClick={() => setEditProjectForm(null)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={!hasEditProjectChanges || projectFormSaveStatus === 'saving'}>
                {projectFormSaveStatus === 'saving' ? 'Saving…' : 'Save Project'}
              </button>
            </div>
          </form>
        </div>
      )}

      {showReportExportDialog && canExportData && (
        <div className="app-modal-backdrop" role="presentation" onClick={() => setShowReportExportDialog(false)}>
          <section
            className="app-modal report-export-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="report-export-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">DOWNLOAD EXCEL</p>
                <h2 id="report-export-title">Choose execution report</h2>
              </div>
              <CloseButton onClick={() => setShowReportExportDialog(false)} label="Close report export dialog" />
            </div>
            <p className="report-export-description">Select which test execution results to include in the Excel file.</p>
            <div className="app-modal-actions report-export-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={!selectedCases.length}
                onClick={() => {
                  setShowReportExportDialog(false)
                  exportToExcel(true)
                }}
              >
                Internal Test Report
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={!uatCaseEntries.length}
                onClick={() => {
                  setShowReportExportDialog(false)
                  exportUatToExcel(true)
                }}
              >
                UAT Test Report
              </button>
            </div>
          </section>
        </div>
      )}

      {passwordForm && (
        <div className="app-modal-backdrop" role="presentation">
          <form className="app-modal edit-modal" onSubmit={changeOwnPassword} onClick={(event) => event.stopPropagation()}>
            <div className="app-modal-header"><h2>Change password</h2></div>
            <p className="form-help">
              Enter your current password to change it. If you have forgotten it, contact your administrator to reset it.
            </p>
            <label>
              Current password
              <PasswordField type="password" aria-label="Current password" autoComplete="current-password" required value={passwordForm.currentPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, currentPassword: event.target.value }))} />
            </label>
            <label>
              New password
              <PasswordField type="password" aria-label="New password" autoComplete="new-password" minLength={minimumPasswordLength} maxLength={128} required value={passwordForm.newPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, newPassword: event.target.value }))} />
            </label>
            <label>
              Confirm new password
              <PasswordField type="password" aria-label="Confirm new password" autoComplete="new-password" minLength={minimumPasswordLength} maxLength={128} required value={passwordForm.confirmPassword} onChange={(event) => setPasswordForm((current) => ({ ...current, confirmPassword: event.target.value }))} />
            </label>
            {passwordError && <p className="form-error" role="alert">{passwordError}</p>}
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setPasswordForm(null)}>Cancel</button>
              <button type="submit" className="primary-button">Change password</button>
            </div>
          </form>
        </div>
      )}

      {isUatWorkspace && uatHistoryModal}

      {selectedTestCase && createPortal(
        <div className="testcase-modal-backdrop testcase-detail-backdrop" role="presentation">
          <div
            className={`testcase-detail-panel testcase-modal${isExecutionExpanded ? ' execution-detail-popup' : ''}`}
            ref={testcaseDetailPanelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="test-case-detail-title"
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="testcase-detail-panel-header">
              <div>
                <p className="eyebrow">{isUatWorkspace ? 'UAT TEST EXECUTION' : 'TEST CASE DETAILS'}</p>
                <h2 id="test-case-detail-title">{selectedTestCase.id}</h2>
                <nav className="case-context-breadcrumb" aria-label="Test case context">
                  <ol>
                    <li>{selectedProject?.name || 'Project'}</li>
                    {selectedModule?.name && <li>{selectedModule.name}</li>}
                    {selectedSubModule?.name && <li>{selectedSubModule.name}</li>}
                    {selectedRequirement?.id && <li>{selectedRequirement.id}</li>}
                    <li>{selectedTestCase.testPhase || 'Phase not selected'}</li>
                  </ol>
                </nav>
                <p className="case-detail-description">
                  {(isUatWorkspace ? selectedUatExecutionEntry?.testCase : selectedTestCase)?.functional1
                    || (isUatWorkspace ? selectedUatExecutionEntry?.testCase : selectedTestCase)?.testScenario
                    || 'No description provided'}
                </p>
              </div>
              <div className="testcase-action-group">
                <CloseButton onClick={closeTestCaseDetails} label="Close test case details" />
              </div>
            </div>
            {isUatWorkspace
              ? selectedUatExecutionEntry
                ? renderUatExecutionPanel(selectedUatExecutionEntry, selectedUatExecutionIndex)
                : <p className="form-error" role="alert">Unable to load this UAT test case.</p>
              : renderTestCaseExecutionPanel()}
          </div>
        </div>,
        document.body,
      )}

      {editModal && (
        <div className="app-modal-backdrop" role="presentation">
          <form className="app-modal edit-modal" onSubmit={saveEditModal} onClick={(event) => event.stopPropagation()}>
            <div className="app-modal-header">
              <div>
                <p className="eyebrow">EDIT {editModal.type === 'module' ? 'MODULE' : editModal.type === 'submodule' ? 'SUBMODULE' : 'FUNCTIONAL REQUIREMENT'}</p>
                <h2>{editModal.type === 'module' ? 'Edit Module' : editModal.type === 'submodule' ? 'Edit Submodule' : 'Edit Functional Requirement'}</h2>
              </div>
              <CloseButton onClick={() => setEditModal(null)} label="Close edit dialog" />
            </div>
            {editModal.type === 'module' || editModal.type === 'submodule' ? (
              <>
                <label>
                  {editModal.type === 'module' ? 'Module Name' : 'Submodule Name'}
                  <ClearableInput maxLength={15} value={editModal.name} onChange={(event) => setEditModal((current) => ({ ...current, name: event.target.value }))} autoFocus />
                </label>
              </>
            ) : (
              <>
                <label>
                  Requirement Title
                  <ClearableInput value={editModal.title} onChange={(event) => setEditModal((current) => ({ ...current, title: event.target.value }))} autoFocus />
                </label>
                <label>
                  Requirement Description
                  <ClearableTextarea rows="5" value={editModal.description} onChange={(event) => setEditModal((current) => ({ ...current, description: event.target.value }))} />
                </label>
                <label>
                  Risk Priority
                  <select value={editModal.priority} onChange={(event) => setEditModal((current) => ({ ...current, priority: event.target.value }))}>
                    <option>Low</option>
                    <option>Medium</option>
                    <option>High</option>
                  </select>
                </label>
                <label className="module-availability-toggle">
                  <ClearableInput type="checkbox" checked={editModal.availableToTest} onChange={(event) => setEditModal((current) => ({ ...current, availableToTest: event.target.checked }))} />
                  Available to Test
                </label>
              </>
            )}
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setEditModal(null)}>Cancel</button>
              <button type="submit" className="primary-button" disabled={!editModalHasChanges}>Save Changes</button>
            </div>
          </form>
        </div>
      )}

      {showBulkStatusConfirm && (
        <div className="app-modal-backdrop" role="presentation">
          <section className="app-modal confirmation-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-status-confirm-title" onClick={(event) => event.stopPropagation()}>
            <p className="eyebrow">EXECUTION SAFEGUARD</p>
            <h2 id="bulk-status-confirm-title">Confirm bulk result update</h2>
            <p>Apply <strong>{bulkStatusDraft.status}</strong> to <strong>{bulkStatusConfirmationKeys.length}</strong> test cases for <strong>{bulkStatusDraft.phase}</strong> in <strong>{bulkStatusDraft.environment}</strong>? This records an execution-history entry for each case.</p>
            {['Fail', 'Blocked'].includes(bulkStatusDraft.status) && <p><strong>Remarks:</strong> {bulkStatusDraft.remarks}</p>}
            {bulkStatusBusy && <div className="save-progress-track" role="progressbar" aria-label="Saving execution results" aria-valuetext="Saving execution results">
              <span />
            </div>}
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" disabled={bulkStatusBusy} onClick={() => { setShowBulkStatusConfirm(false); setBulkStatusConfirmationKeys([]) }}>Cancel</button>
              <button type="button" className="primary-button" disabled={bulkStatusBusy} onClick={() => void confirmBulkStatusUpdate()}>{bulkStatusBusy ? 'Updating…' : 'Confirm Update'}</button>
            </div>
          </section>
        </div>
      )}

      {deleteConfirmation && (
        <div
          className="app-modal-backdrop delete-confirmation-backdrop"
          role="presentation"
        >
          <div className="app-modal confirmation-modal" role="dialog" aria-modal="true" onClick={(event) => event.stopPropagation()}>
            <p className="eyebrow">CONFIRM ACTION</p>
            <h2>{deleteConfirmation.title}</h2>
            <p>{deleteConfirmation.message}</p>
            {deleteConfirmation.type === 'project-permanent' && (
              <label className="project-delete-confirm-field">
                Project name
                <ClearableInput
                  autoComplete="off"
                  value={projectDeleteConfirmationText}
                  onChange={(event) => setProjectDeleteConfirmationText(event.target.value)}
                  aria-label="Type the project name to confirm deletion"
                />
              </label>
            )}
            <div className="app-modal-actions">
              <button type="button" className="secondary-button" onClick={() => setDeleteConfirmation(null)}>Cancel</button>
              <button
                type="button"
                className="primary-button danger-confirm-button"
                disabled={deleteConfirmation.type === 'project-permanent' && projectDeleteConfirmationText !== deleteConfirmation.projectName}
                onClick={confirmDelete}
              >
                {deleteConfirmation.type === 'project-permanent'
                  ? 'Permanently Delete'
                  : deleteConfirmation.type === 'testcase' ? 'Delete & Save' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default App
