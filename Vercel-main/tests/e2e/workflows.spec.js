import { randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { toExcelReportRow, toExcelUatReportRow } from '../../src/reportColumns.js'

const adminCredentials = { username: 'admin', password: 'admin123' }
const qaPassword = 'qa-e2e-pass1'

const getApiToken = async (request, credentials) => {
  const response = await request.post('/api/login', { data: credentials })
  expect(response.ok(), 'API sign-in should succeed').toBeTruthy()
  return (await response.json()).token
}

const authorizedRequest = (token) => ({
  headers: { Authorization: `Bearer ${token}` },
})

const createProject = async (request, token) => {
  const oldDate = (daysAgo) => new Date(Date.now() - daysAgo * 86_400_000).toISOString()
  const resultFor = (status, environment, daysAgo = 1) => ({
    status,
    environment,
    executedBy: 'e2e',
    executedOn: oldDate(daysAgo),
    updatedOn: oldDate(daysAgo),
  })
  const projectId = `e2e-${randomUUID()}`
  const projectName = `E2E Project ${projectId.slice(-6)}`
  const projectData = {
    id: projectId,
    name: projectName,
    projectType: 'standard',
    workflowTemplate: 'structured',
    startDate: '2025-01-01',
    endDate: '2030-12-31',
    modules: [{
      id: `${projectId}-module`,
      name: 'Core',
      subModules: [{
        id: `${projectId}-submodule`,
        name: 'Login',
        requirements: [
          {
            id: 'REQ-E2E-1',
            title: 'Validate sign-in',
            description: 'Exercise sign-in and recovery workflows.',
            priority: 'High',
            availableToTest: true,
            testCases: [
              {
                id: 'TC-E2E-001',
                testScenario: 'Reject invalid credentials',
                preConditions: 'The application is available.',
                testInputData: 'Invalid password',
                testSteps: '1. Enter an invalid password.\n2. Submit the form.',
                expectedResult: 'The sign-in attempt is rejected.',
                feature: 'NA',
                roles: 'NA',
                testPlatform: 'NA',
                testPhase: 'Phase 1',
                executionEnvironment: 'QA',
                tester1: 'Fail',
                phaseResults: {
                  'Phase 1': {
                    QA: resultFor('Fail', 'QA', 4),
                  },
                },
              },
              {
                id: 'TC-E2E-002',
                testScenario: 'Accept valid credentials',
                preConditions: 'The user has an active account.',
                testInputData: 'Valid credentials',
                testSteps: '1. Enter valid credentials.\n2. Submit the form.',
                expectedResult: 'The dashboard opens.',
                feature: 'NA',
                roles: 'NA',
                testPlatform: 'NA',
                testPhase: 'Phase 1',
                executionEnvironment: 'Staging',
                tester1: 'Pass',
                phaseResults: {
                  'Phase 1': {
                    Staging: resultFor('Pass', 'Staging', 2),
                  },
                },
              },
              {
                id: 'TC-E2E-003',
                testScenario: 'Handle an unavailable identity service',
                preConditions: 'The identity service is unavailable.',
                testInputData: 'Unavailable service',
                testSteps: '1. Attempt to sign in.',
                expectedResult: 'The test is blocked pending service recovery.',
                feature: 'NA',
                roles: 'NA',
                testPlatform: 'NA',
                testPhase: 'Phase 1',
                executionEnvironment: 'QA',
                tester1: 'Blocked',
                phaseResults: {
                  'Phase 1': {
                    QA: resultFor('Blocked', 'QA', 10),
                  },
                },
              },
              {
                id: 'TC-E2E-004',
                testScenario: 'Verify the sign-in page is keyboard accessible',
                preConditions: 'The application is available.',
                testInputData: '',
                testSteps: '1. Navigate the sign-in form using the keyboard.',
                expectedResult: 'All controls have a visible focus indicator.',
                feature: 'NA',
                roles: 'NA',
                testPlatform: 'NA',
                testPhase: 'Phase 1',
                executionEnvironment: 'QA',
                tester1: 'Not Run',
                phaseResults: {},
              },
            ],
          },
          {
            id: 'REQ-E2E-2',
            title: 'Validate account recovery',
            description: 'Ensure account recovery has test coverage.',
            priority: 'Medium',
            availableToTest: true,
            testCases: [],
          },
        ],
      }],
    }],
  }
  const response = await request.post('/api/projects', {
    ...authorizedRequest(token),
    data: projectData,
  })
  expect(response.ok(), 'Project fixture should be created').toBeTruthy()
  return response.json()
}

const createImplicitWorkflowProject = async (request, token, workflowTemplate) => {
  const projectId = `e2e-${randomUUID()}`
  const projectName = `E2E ${workflowTemplate} Project ${projectId.slice(-6)}`
  const requirementId = workflowTemplate === 'flat' ? 'FR-FLAT-01' : 'FR-AGILE-1'
  const projectData = {
    id: projectId,
    name: projectName,
    projectType: 'standard',
    workflowTemplate,
    startDate: '2025-01-01',
    endDate: '2030-12-31',
    modules: [{
      id: `${projectId}-module`,
      name: workflowTemplate === 'agile' ? 'E2E Epic' : 'All Test Cases',
      flatContainer: workflowTemplate === 'flat',
      subModules: [{
        id: `${projectId}-submodule`,
        name: workflowTemplate === 'agile' ? 'E2E Story' : 'All Test Cases',
        requirements: [{
          id: requirementId,
          title: workflowTemplate === 'agile' ? 'E2E Story' : 'Flat test case collection',
          description: 'Existing implicit requirement for bulk-add coverage.',
          availableToTest: true,
          testCases: [],
        }],
      }],
    }],
  }
  const response = await request.post('/api/projects', {
    ...authorizedRequest(token),
    data: projectData,
  })
  expect(response.ok(), `${workflowTemplate} project fixture should be created`).toBeTruthy()
  return response.json()
}

const createQaUser = async (request, adminToken) => {
  const credentials = {
    username: `qa_${randomUUID().replace(/-/g, '').slice(0, 8)}`,
    password: qaPassword,
  }
  const response = await request.post('/api/users', {
    ...authorizedRequest(adminToken),
    data: { name: 'QA E2E', ...credentials, role: 'qa_engineer' },
  })
  expect(response.ok(), 'QA fixture user should be created').toBeTruthy()
  return credentials
}

const createViewerUser = async (request, adminToken) => {
  const credentials = {
    username: `viewer_${randomUUID().replace(/-/g, '').slice(0, 8)}`,
    password: 'viewer-e2e-pass1',
  }
  const response = await request.post('/api/users', {
    ...authorizedRequest(adminToken),
    data: { name: 'Viewer E2E', ...credentials, role: 'viewer' },
  })
  expect(response.ok(), 'Viewer fixture user should be created').toBeTruthy()
  return credentials
}

const signIn = async (page, credentials) => {
  await page.addInitScript((username) => {
    const key = 'testtracker-user-guide-seen'
    const seenUsers = JSON.parse(localStorage.getItem(key) || '[]')
    if (!seenUsers.includes(username)) localStorage.setItem(key, JSON.stringify([...seenUsers, username]))
  }, credentials.username)
  await page.goto('/')
  await page.getByLabel('Username').fill(credentials.username)
  await page.getByRole('textbox', { name: 'Password' }).fill(credentials.password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

const openTeamABoard = async (page) => {
  await page.getByRole('button', { name: 'Open Team A board', exact: true }).click()
}

const selectProjectOnTestBoard = async (page, projectId) => {
  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  await page.locator('#board-project-select').selectOption(projectId)
  await page.locator('.board-team-selector-card').filter({ hasText: 'Team A' }).click()
}

const goToAutomationLibrary = async (page) => {
  await page.getByRole('button', { name: 'Automation Code Library' }).click()
  await expect(page.getByRole('complementary', { name: 'Project repository files' })).toBeVisible()
}

test('Login page shows CAD-IT branding and adapts to mobile', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('img', { name: 'CAD-IT Consultants' })).toBeVisible()
  await expect(page.getByRole('img', { name: 'CAD-IT Consultants' })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Quality work, clearly tracked.' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible()
  await expect(page.getByText('Sign in to continue to your testing workspace.')).toHaveCount(0)
  await expect(page.locator('.login-board-card')).toBeVisible()
  await expect.poll(() => page.locator('.login-card-logo').evaluate((image) => image.complete && image.naturalWidth > 0)).toBeTruthy()
  const usernameWidth = await page.locator('input[autocomplete="username"]').evaluate((input) => input.getBoundingClientRect().width)
  const passwordWidth = await page.locator('input[autocomplete="current-password"]').evaluate((input) => input.getBoundingClientRect().width)
  expect(usernameWidth).toBe(passwordWidth)

  await page.setViewportSize({ width: 390, height: 844 })
  const layout = await page.locator('.login-layout').boundingBox()
  const brandPanel = await page.locator('.login-brand-panel').boundingBox()
  expect(brandPanel.width).toBeGreaterThan(layout.width * 0.95)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await expect.poll(() => page.locator('.login-orbit-one').evaluate((element) => getComputedStyle(element).animationName)).toBe('none')
})

test('Login password visibility, Caps Lock warning, and failed-submit feedback work', async ({ page }) => {
  await page.goto('/')
  const password = page.getByRole('textbox', { name: 'Password' })
  await page.getByRole('button', { name: 'Show Password' }).click()
  await expect(password).toHaveAttribute('type', 'text')
  await page.getByRole('button', { name: 'Hide Password' }).click()
  await expect(password).toHaveAttribute('type', 'password')

  await password.evaluate((input) => {
    const event = new KeyboardEvent('keydown', { bubbles: true })
    Object.defineProperty(event, 'getModifierState', { value: (key) => key === 'CapsLock' })
    input.dispatchEvent(event)
  })
  await expect(page.getByRole('status')).toContainText('Caps Lock is on.')
  await password.evaluate((input) => {
    const event = new KeyboardEvent('keyup', { bubbles: true })
    input.dispatchEvent(event)
  })
  await expect(page.getByRole('status')).toHaveCount(0)

  let loginRequestCount = 0
  await page.route('**/api/login', async (route) => {
    loginRequestCount += 1
    await new Promise((resolve) => setTimeout(resolve, 1000))
    await route.continue()
  })
  const username = page.getByLabel('Username')
  await username.fill('invalid-e2e-user')
  await password.fill('invalid-e2e-password')
  const submitButton = page.locator('.login-form button[type="submit"]')
  await submitButton.click()
  await expect(submitButton).toHaveText('Signing in…')
  await expect(submitButton).toBeDisabled()
  await page.locator('.login-form').evaluate((form) => form.requestSubmit())
  await expect(page.getByRole('alert')).toBeVisible()
  await expect(username).toHaveValue('invalid-e2e-user')
  expect(loginRequestCount).toBe(1)
})

test('Expanded internal test columns omit environment presets and compact empty bug cells', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  await page.getByRole('button', { name: 'Expand test case overview' }).click()
  await page.getByRole('button', { name: 'Manage table columns' }).click()

  const columnManager = page.locator('.module-column-manager-menu')
  await expect(columnManager.getByText('Environment', { exact: true })).toHaveCount(0)
  await expect(columnManager.getByRole('combobox')).toHaveCount(0)

  const emptyBugCell = page.locator('.module-case-table td.module-col-bug.is-empty').first()
  await expect(emptyBugCell).toBeVisible()
  const emptyBugCellWidth = await emptyBugCell.evaluate((cell) => cell.getBoundingClientRect().width)
  expect(emptyBugCellWidth).toBeLessThan(100)
})

test('Excel exports use the requested column order for Internal and UAT', () => {
  const internalHeaders = Object.keys(toExcelReportRow({}))
  expect(internalHeaders).toEqual([
    'REQUIREMENT ID',
    'REQUIREMENT DESCRIPTION',
    'WORK PACKAGE',
    'FEATURES',
    'ROLES',
    'TEST PLATFORM',
    'TEST CASE TYPE',
    'TEST CASE ID',
    'TEST SCENARIOS',
    'PRE-CONDITIONS',
    'TEST INPUT DATA',
    'TEST STEPS',
    'EXPECTED RESULT',
    'PHASE 1 RESULT',
    'PHASE 2 RESULT',
    'PHASE 3 RESULT',
    'BUG ID / LINK',
    'EXECUTED BY',
  ])
  const uatHeaders = Object.keys(toExcelUatReportRow({
    module: { name: 'E2E module' },
    requirement: { id: 'REQ-E2E' },
    testCase: { id: 'TC-E2E' },
  }))
  expect(uatHeaders).toEqual([
    'REQUIREMENT ID',
    'REQUIREMENT DESCRIPTION',
    'WORK PACKAGE',
    'FEATURES',
    'ROLES',
    'TEST PLATFORM',
    'TEST CASE TYPE',
    'TEST CASE ID',
    'TEST SCENARIOS',
    'PRE-CONDITIONS',
    'TEST INPUT DATA',
    'TEST STEPS',
    'EXPECTED RESULT',
    'UAT RESULT',
    'BUG ID / LINK',
    'EXECUTED BY',
  ])
})

test('Swagger UI and the OpenAPI document are publicly available', async ({ page, request }) => {
  const uiResponse = await request.get('/api/docs')
  expect(uiResponse.ok()).toBeTruthy()
  const uiHtml = await uiResponse.text()
  expect(uiHtml).toContain('swagger-ui')
  expect(uiHtml).toContain('CAD IT Test Tracker API')

  await page.goto('/api/docs')
  await expect(page.getByRole('button', { name: 'Authorize' })).toBeVisible()
  await page.locator('.opblock-tag').filter({ hasText: 'System' }).click()
  await expect(page.locator('.opblock-summary').filter({ hasText: '/api/health' })).toBeVisible()

  const specResponse = await request.get('/api/openapi.json')
  expect(specResponse.ok()).toBeTruthy()
  const spec = await specResponse.json()
  expect(spec.openapi).toBe('3.0.3')
  expect(spec.paths['/api/login'].post.security).toEqual([])
  expect(spec.paths['/api/projects'].get.security).toEqual([{ bearerAuth: [] }])
  expect(spec.paths['/api/projects/{projectId}/automation-repository/entries'].post).toBeTruthy()
})

test('admin sign-in hides quality insights while preserving report filters and centered keyboard-accessible case details', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  const failedTestCase = project.modules[0].subModules[0].requirements[0].testCases[0]
  failedTestCase.phaseResults['Phase 2'] = {
    QA: {
      status: 'Pass',
      environment: 'QA',
      executedBy: 'e2e',
      executedOn: new Date().toISOString(),
      updatedOn: new Date().toISOString(),
    },
  }
  const fixtureUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(fixtureUpdate.ok(), 'Test fixture should contain a later passing phase').toBeTruthy()

  await signIn(page, adminCredentials)
  await expect(page.locator('.board-project-summary')).toBeVisible()
  await expect(page.locator('.board-project-summary > *')).toHaveCount(4)
  await expect(page.getByRole('heading', { name: 'Test Board Overview' })).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Quality insights' })).toHaveCount(0)

  await page.setViewportSize({ width: 1280, height: 900 })
  const boardPhaseFilter = page.getByLabel('Filter project overview by test phase')
  await expect(boardPhaseFilter).toHaveValue('all')
  await page.getByRole('button', { name: /View all phase Fail test cases: 1/ }).click()
  const failDialog = page.getByRole('dialog', { name: 'Fail test cases' })
  await failDialog.getByRole('button', { name: 'Open case' }).click()
  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-001' })
  await expect(detailDrawer).toBeVisible()
  await expect(detailDrawer.getByText('Owner', { exact: true })).toHaveCount(0)
  await expect(detailDrawer.getByRole('navigation', { name: 'Test case context' })).toContainText(project.name)
  const detailBox = await detailDrawer.boundingBox()
  expect(Math.abs(detailBox.x + detailBox.width / 2 - 640)).toBeLessThanOrEqual(1)
  expect(Math.abs(detailBox.y + detailBox.height / 2 - 450)).toBeLessThanOrEqual(1)
  await expect.poll(() => detailDrawer.evaluate((panel) => panel.contains(document.activeElement))).toBeTruthy()
  await expect(detailDrawer.getByLabel('Test phase')).toHaveValue('Phase 1')
  await page.keyboard.press('Escape')
  await expect(detailDrawer).toBeHidden()

  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  await expect(page.locator('.board-project-summary > *')).toHaveCount(4)
  await boardPhaseFilter.selectOption('Phase 2')
  await page.getByRole('button', { name: /View Phase 2 Pass test cases: 1/ }).click()
  const phaseTwoDialog = page.getByRole('dialog', { name: 'Pass test cases' })
  await phaseTwoDialog.getByRole('button', { name: 'Open case' }).click()
  const phaseTwoDetails = page.getByRole('dialog', { name: 'TC-E2E-001' })
  await expect(phaseTwoDetails.getByLabel('Test phase')).toHaveValue('Phase 2')
  await expect(phaseTwoDetails.getByLabel('Phase 2 environment')).toHaveValue('QA')
  await page.keyboard.press('Escape')
  await expect(phaseTwoDetails).toBeHidden()

  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.getByRole('button', { name: 'Execution Report' }).click()
  const reportTab = page.getByRole('button', { name: 'Execution Report' })
  await expect(reportTab).toHaveCSS('animation-name', 'project-tab-selection')
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Execution Report' })).toHaveCount(0)
  const reportResultFilter = page.getByLabel('Filter by result')
  await expect(page.getByLabel('Filter by owner')).toHaveCount(0)
  await expect(page.getByRole('columnheader', { name: 'OWNER' })).toHaveCount(0)
  await reportResultFilter.selectOption('Fail')
  await expect(reportResultFilter).toHaveValue('Fail')
  await expect(page.getByRole('group', { name: 'Execution result summary' })).toHaveCount(0)
  const failedCaseLink = page.getByRole('button', { name: 'Open failed test case TC-E2E-001 details' })
  await expect(failedCaseLink).toBeVisible()
  await failedCaseLink.click()
  const failedCaseDetails = page.getByRole('dialog', { name: 'TC-E2E-001' })
  await expect(failedCaseDetails).toBeVisible()
  await expect(failedCaseDetails.getByLabel('Test phase')).toHaveValue('Phase 1')
  await expect(failedCaseDetails.getByLabel('Phase 1 environment')).toHaveValue('QA')
  await expect(failedCaseDetails.getByLabel('Phase 1 result')).toHaveValue('Fail')
  await page.keyboard.press('Escape')
  const failuresFirst = page.getByRole('button', { name: 'Failures first' })
  await failuresFirst.click()
  await expect(failuresFirst).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Reset filters' }).click()
  await expect(reportResultFilter).toHaveValue('all')
  const reportSearch = page.getByRole('searchbox', { name: 'Search execution report' })
  await reportSearch.fill('TC-E2E-002')
  await expect(page.locator('.execution-report-table-wrap')).toContainText('TC-E2E-002')
  await expect(page.locator('.execution-report-table-wrap')).not.toContainText('TC-E2E-001')
  await reportSearch.fill('no matching report records')
  const emptyState = page.locator('.execution-report-empty-state')
  await expect(emptyState).toContainText('No matching results')
  await emptyState.getByRole('button', { name: 'Reset filters' }).click()
  await expect(reportSearch).toHaveValue('')
})

test('UAT result selection and add/remove stay isolated from Internal Test Cases', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  const sharedTestCase = project.modules[0].subModules[0].requirements[0].testCases[0]
  sharedTestCase.isUatTestCase = true
  const internalCaseSnapshot = structuredClone(sharedTestCase)
  const fixtureUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(fixtureUpdate.ok(), 'Shared UAT fixture should be saved').toBeTruthy()

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await workspaceTabs.getByRole('button', { name: 'UAT Test Cases' }).click()
  await expect(workspaceTabs.locator('.project-workspace-project-name')).toContainText(project.name)
  const uatSummary = page.getByRole('region', { name: `${project.name} UAT execution summary` })
  await expect(uatSummary.locator('.cases-status-card strong')).toHaveText('1')
  await expect(uatSummary.locator('.not-run-status-card strong')).toHaveText('1')
  const statusTileColors = await Promise.all(
    ['.not-run-status-card', '.pass-status-card', '.fail-status-card', '.blocked-status-card'].map((selector) => (
      uatSummary.locator(selector).evaluate((tile) => getComputedStyle(tile).borderTopColor)
    )),
  )
  expect(new Set(statusTileColors).size).toBe(4)
  await page.getByRole('button', { name: 'Expand test case overview' }).click()
  await page.getByRole('button', { name: 'Manage UAT table columns' }).click()
  const uatColumnManager = page.locator('.module-column-manager-menu')
  await uatColumnManager.getByRole('button', { name: 'Move ID down' }).click()
  await uatColumnManager.getByRole('button', { name: 'Apply', exact: true }).click()
  const uatHeaders = await page.locator('.module-case-table thead th').allTextContents()
  expect(uatHeaders.indexOf('Test Scenario')).toBeLessThan(uatHeaders.indexOf('ID'))
  await page.getByRole('button', { name: 'Collapse test case overview' }).click()

  await page.getByRole('button', { name: 'TC-E2E-001', exact: true }).click()
  const sharedCaseDetails = page.getByRole('dialog', { name: 'TC-E2E-001' })
  await expect(sharedCaseDetails.getByRole('button', { name: 'Edit UAT details' })).toHaveCount(0)
  await sharedCaseDetails.getByLabel('UAT result').selectOption('Pass')
  await expect(sharedCaseDetails.getByLabel('UAT result')).toHaveValue('Pass')
  await sharedCaseDetails.getByRole('button', { name: 'Update result' }).click()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.uatTestCases?.find((entry) => entry.testCase.id === 'TC-E2E-001')?.testCase?.uatResult?.status
  }).toBe('Pass')
  await expect(uatSummary.locator('.pass-status-card strong')).toHaveText('1')
  await expect(uatSummary.locator('.not-run-status-card strong')).toHaveText('0')
  const afterUatResultUpdate = await request.get('/api/projects', authorizedRequest(adminToken))
  const projectAfterUatResultUpdate = (await afterUatResultUpdate.json()).find((item) => item.id === project.id)
  expect(projectAfterUatResultUpdate.modules[0].subModules[0].requirements[0].testCases[0]).toEqual(internalCaseSnapshot)
  await expect(sharedCaseDetails.getByLabel('UAT result')).toHaveValue('Pass')
  await sharedCaseDetails.getByRole('button', { name: 'Close test case details' }).click()
  await expect(sharedCaseDetails).toBeHidden()

  await page.getByRole('button', { name: 'Edit TC', exact: true }).click()
  const sharedUatEditor = page.locator('.testcase-editor-modal')
  const sharedUatRow = sharedUatEditor.locator('.testcase-editor-table tbody tr').filter({ hasText: 'TC-E2E-001' })
  await sharedUatRow.locator('[data-field="testScenario"]').fill('UAT-only copy scenario')
  await sharedUatEditor.getByRole('button', { name: 'Save Test Cases', exact: true }).click()
  const changePreview = page.getByRole('dialog', { name: 'Bulk edit change preview' })
  await changePreview.getByRole('button', { name: 'Continue and Save' }).click()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.uatTestCases?.find((entry) => entry.testCase.id === 'TC-E2E-001')?.testCase?.testScenario
  }).toBe('UAT-only copy scenario')
  const afterUatContentUpdate = await request.get('/api/projects', authorizedRequest(adminToken))
  const projectAfterUatContentUpdate = (await afterUatContentUpdate.json()).find((item) => item.id === project.id)
  expect(projectAfterUatContentUpdate.modules[0].subModules[0].requirements[0].testCases[0]).toEqual(internalCaseSnapshot)
  await sharedUatEditor.getByRole('button', { name: 'Close bulk test case editor' }).click()

  await page.getByRole('button', { name: 'Add TC', exact: true }).click()
  const editor = page.locator('.testcase-editor-modal')
  const featureDefaults = editor.getByRole('group', { name: 'Feature' })
  await featureDefaults.getByLabel('Feature', { exact: true }).selectOption('__add_custom__')
  await featureDefaults.getByRole('textbox').fill('UAT feature')
  await featureDefaults.getByRole('button', { name: 'Add', exact: true }).click()
  for (const [label, value] of [['Role', 'UAT role'], ['Platform', 'Web']]) {
    const defaults = editor.getByRole('group', { name: label })
    await defaults.getByLabel(`Add ${label}`).selectOption('__add_custom__')
    await defaults.getByRole('textbox').fill(value)
    await defaults.getByRole('button', { name: 'Add', exact: true }).click()
  }

  const newCaseRow = editor.locator('.testcase-editor-table tbody tr').first()
  await newCaseRow.locator('[data-field="requirementId"]').fill('REQ-E2E-UAT-1')
  await newCaseRow.locator('[data-field="requirementDescription"]').fill('UAT-only requirement')
  await newCaseRow.locator('[data-field="testScenario"]').fill('UAT-only scenario')
  await newCaseRow.locator('[data-field="preConditions"]').fill('UAT-only precondition')
  await newCaseRow.locator('[data-field="testSteps"]').fill('Run the UAT-only workflow.')
  await newCaseRow.locator('[data-field="expectedResult"]').fill('The UAT-only workflow succeeds.')
  await newCaseRow.getByRole('button', { name: 'Set row 1 type to Positive' }).click()
  await editor.getByRole('button', { name: 'Save Test Cases', exact: true }).click()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.uatTestCases
      ?.find((entry) => entry.requirement.id === 'REQ-E2E-UAT-1' || entry.testCase.isUatOnly)?.testCase?.isUatOnly
  }).toBe(true)
  const savedProjectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const savedProjects = await savedProjectsResponse.json()
  const savedProject = savedProjects.find((item) => item.id === project.id)
  const uatOnlyTestCase = savedProject.uatTestCases
    .find((entry) => entry.requirement.id === 'REQ-E2E-UAT-1')?.testCase
  expect(uatOnlyTestCase?.isUatOnly).toBe(true)
  const uatOnlyTestCaseId = uatOnlyTestCase.id
  await editor.getByRole('button', { name: 'Close bulk test case editor' }).click()

  await expect(page.getByRole('button', { name: uatOnlyTestCaseId, exact: true })).toBeVisible()
  await workspaceTabs.getByRole('button', { name: 'Internal Test Cases' }).click()
  await expect(page.getByRole('button', { name: 'TC-E2E-001', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: uatOnlyTestCaseId, exact: true })).toHaveCount(0)

  await workspaceTabs.getByRole('button', { name: 'UAT Test Cases' }).click()
  await page.getByRole('button', { name: 'Edit TC', exact: true }).click()
  const uatOnlyEditorRow = page.locator('.testcase-editor-table tbody tr').filter({ hasText: uatOnlyTestCaseId })
  await uatOnlyEditorRow.getByRole('button', { name: /Remove row/ }).click()
  const removeConfirmation = page.getByRole('alertdialog', { name: 'Please confirm' })
  await removeConfirmation.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove UAT & Save', exact: true }).click()
  await expect(page.locator('.testcase-editor-backdrop')).toHaveCount(0)
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.uatTestCases?.some((entry) => entry.testCase.id === uatOnlyTestCaseId)
  }).toBe(false)

  await page.getByRole('button', { name: 'Edit TC', exact: true }).click()
  await page.getByRole('button', { name: 'Remove row 1', exact: true }).click()
  await page.getByRole('alertdialog', { name: 'Please confirm' }).getByRole('button', { name: 'Remove', exact: true }).click()
  await page.getByRole('button', { name: 'Remove UAT & Save', exact: true }).click()
  await expect(page.locator('.testcase-editor-backdrop')).toHaveCount(0)
  await workspaceTabs.getByRole('button', { name: 'Internal Test Cases' }).click()
  await expect(page.getByRole('button', { name: 'TC-E2E-001', exact: true })).toBeVisible()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    const testCase = savedProject?.modules[0]?.subModules[0]?.requirements[0]?.testCases[0]
    return {
      internalCase: testCase,
      uatCaseExists: savedProject?.uatTestCases?.some((entry) => entry.testCase.id === 'TC-E2E-001'),
    }
  }).toEqual({ internalCase: internalCaseSnapshot, uatCaseExists: false })
})

test('UAT project editor can reorder cases and exposes remove controls', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  project.modules[0].subModules[0].requirements[0].testCases[0].isUatTestCase = true
  project.modules[0].subModules[0].requirements[0].testCases[1].isUatTestCase = true
  project.modules[0].subModules[0].requirements[0].testCases[1].executionEnvironment = 'QA'
  const fixtureUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(fixtureUpdate.ok(), 'Two-case UAT fixture should be saved').toBeTruthy()

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await workspaceTabs.getByRole('button', { name: 'UAT Test Cases' }).click()
  await page.getByRole('button', { name: 'Edit TC', exact: true }).click()

  const editor = page.locator('.testcase-editor-modal')
  const rows = editor.locator('.testcase-editor-table tbody tr')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0).getByRole('button', { name: 'Move row 1 down' })).toBeEnabled()
  await expect(rows.nth(0).getByRole('button', { name: 'Remove row 1' })).toBeEnabled()
  await rows.nth(0).getByRole('button', { name: 'Move row 1 down' }).click()
  await expect(rows.nth(0)).toContainText('TC-E2E-002')
  const saveResponsePromise = page.waitForResponse((response) => (
    response.request().method() === 'PUT' && response.url().includes(`/api/projects/${project.id}`)
  ))
  await editor.getByRole('button', { name: 'Save Test Cases', exact: true }).click()
  await page.getByRole('dialog', { name: 'Bulk edit change preview' })
    .getByRole('button', { name: 'Continue and Save' }).click()
  const saveResponse = await saveResponsePromise
  expect(saveResponse.ok(), `UAT reorder save should succeed: ${await saveResponse.text()}`).toBeTruthy()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.uatTestCases?.map((entry) => entry.testCase.id)
  }).toEqual(['TC-E2E-002', 'TC-E2E-001'])
})

test('Agile board overview shows project context and the logo returns to Test Board home', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  project.workflowTemplate = 'agile'
  const updateResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(updateResponse.ok(), 'Agile project fixture should be saved').toBeTruthy()

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await expect(page.locator('.xray-context-bar')).toHaveCount(0)
  await expect(page.locator('.project-board-selection')).toBeVisible()
  await page.getByRole('button', { name: 'Open Team A board' }).click()

  const projectSummary = page.locator('.module-progress-card')
  await expect(projectSummary.getByRole('heading', { name: project.name, exact: true })).toBeVisible()
  await expect(projectSummary).toContainText('Team A')
  const projectContextItems = projectSummary.locator('.module-progress-module-name .module-progress-context-item')
  await expect(projectContextItems).toHaveCount(2)
  await expect(projectContextItems.nth(0)).toContainText('Board')
  await expect(projectContextItems.nth(0)).toContainText('Team A')
  await expect(projectContextItems.nth(1)).toContainText('Epic')
  const contextColumnGap = await projectSummary.locator('.module-progress-module-name')
    .evaluate((element) => getComputedStyle(element).columnGap)
  expect(Number.parseFloat(contextColumnGap)).toBeGreaterThan(0)
  await expect(projectSummary.locator('.module-pulse-stats > div').filter({ hasText: 'Test cases' })).toContainText('4')
  await expect(page.getByRole('heading', { name: project.name, exact: true })).toHaveCount(1)

  const caseTableWrap = page.locator('.module-case-table-wrap.module-case-sticky-columns')
  await expect(caseTableWrap).toBeVisible()
  const stickyColumnLayout = await caseTableWrap.evaluate((wrap) => {
    const table = wrap.querySelector('.module-case-table')
    const idHeader = table.querySelector('thead .module-col-testCase')
    const scenarioHeader = table.querySelector('thead .module-col-scenario')
    const idCell = table.querySelector('tbody .module-col-testCase')
    const scenarioCell = table.querySelector('tbody .module-col-scenario')
    const before = {
      id: idCell.getBoundingClientRect().left,
      scenario: scenarioCell.getBoundingClientRect().left,
    }
    wrap.scrollLeft = Math.min(240, wrap.scrollWidth - wrap.clientWidth)
    return {
      scrollLeft: wrap.scrollLeft,
      headerPosition: getComputedStyle(idHeader).position,
      idPosition: getComputedStyle(idCell).position,
      scenarioPosition: getComputedStyle(scenarioCell).position,
      idLeft: getComputedStyle(idHeader).left,
      idWidth: getComputedStyle(idHeader).width,
      scenarioLeft: getComputedStyle(scenarioHeader).left,
      idMovement: idCell.getBoundingClientRect().left - before.id,
      scenarioMovement: scenarioCell.getBoundingClientRect().left - before.scenario,
    }
  })
  expect(stickyColumnLayout.headerPosition).toBe('sticky')
  expect(stickyColumnLayout.idPosition).toBe('sticky')
  expect(stickyColumnLayout.scenarioPosition).toBe('sticky')
  expect(stickyColumnLayout.idLeft).toBe('0px')
  expect(stickyColumnLayout.scenarioLeft).toBe(stickyColumnLayout.idWidth)
  expect(stickyColumnLayout.scrollLeft).toBeGreaterThan(0)
  expect(Math.abs(stickyColumnLayout.idMovement)).toBeLessThan(1)
  expect(Math.abs(stickyColumnLayout.scenarioMovement)).toBeLessThan(1)

  await page.getByRole('button', { name: 'All project boards' }).click()
  await page.getByRole('button', { name: 'Open Team B board' }).click()
  await expect(page.locator('.module-progress-card')).toContainText('Team B')
  await expect(page.locator('.module-progress-card').locator('.module-pulse-stats > div').filter({ hasText: 'Test cases' })).toContainText('0')

  await page.getByRole('button', { name: 'All project boards' }).click()
  await expect(page.locator('.project-board-selection')).toBeVisible()
  await expect(page.getByRole('button', { name: /Add team board/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Test Board home' }).click()
  await expect(page.locator('.board-project-summary > *')).toHaveCount(4)
  await expect(page.getByRole('button', { name: 'Test Board', exact: true })).toHaveClass(/active/)
  await expect(page.getByRole('navigation', { name: 'Breadcrumb' })).toHaveCount(0)
  await expect(page.locator('#board-project-select')).toBeVisible()
  await expect(page.locator('.board-team-selector')).toBeVisible()
  await expect(page.locator('.board-team-selector')).toHaveCSS('display', 'grid')
})

test('Admin sees a clear project empty state with a create action', async ({ page }) => {
  await page.route('**/api/projects', async (route) => {
    if (route.request().method() === 'GET') {
      await route.fulfill({ json: [] })
      return
    }
    await route.continue()
  })

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'No projects yet' })).toBeVisible()
  await page.getByRole('button', { name: 'Create first project' }).click()
  await expect(page.getByPlaceholder('Enter project name')).toBeVisible()
})

test('Admin configures board assignments at creation and in project edit mode', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const qaCredentials = await createQaUser(request, adminToken)
  const viewerCredentials = await createViewerUser(request, adminToken)
  await signIn(page, adminCredentials)

  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.getByRole('button', { name: 'Create Project', exact: true }).click()
  const projectsContent = page.locator('.admin-shell.admin-projects-view > .content-panel')
  await expect.poll(() => projectsContent.evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto')
  await expect.poll(() => page.locator('.admin-project-list').evaluate((element) => getComputedStyle(element).overflowY)).toBe('auto')
  const projectName = `Board Count ${randomUUID().slice(-6)}`
  await page.getByPlaceholder('Enter project name').fill(projectName)
  await page.getByLabel('Project start date').fill('2025-01-01')
  await page.getByLabel('Project end date').fill('2030-12-31')
  await expect(page.getByText('Team boards', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Number of team boards')).toHaveValue('1')
  const startDateTop = await page.getByLabel('Project start date').evaluate((element) => element.getBoundingClientRect().top)
  const boardCountTop = await page.getByLabel('Number of team boards').evaluate((element) => element.getBoundingClientRect().top)
  expect(boardCountTop).toBe(startDateTop)
  await page.getByPlaceholder('Boards (1-50)').fill('1')
  const usersResponse = await request.get('/api/users', authorizedRequest(adminToken))
  const users = await usersResponse.json()
  const qaUser = users.find((entry) => entry.username === qaCredentials.username)
  const viewer = users.find((entry) => entry.username === viewerCredentials.username)
  const teamALegend = page.locator('.project-board-assignment-legend').filter({ hasText: 'Team A' })
  await expect(teamALegend).toContainText('0 assigned')
  await expect(page.locator('.project-board-assignment-empty')).toContainText('No one assigned yet')
  await page.getByRole('checkbox', { name: `${qaUser.name} (${qaUser.username}) (QA Engineers) - Team A` }).check()
  await page.getByRole('checkbox', { name: `${viewer.name} (${viewer.username}) (Viewers) - Team A` }).check()
  await expect(teamALegend).toContainText('2 assigned')
  await page.getByRole('button', { name: 'Save Project', exact: true }).click()

  await expect(page.getByRole('heading', { name: projectName, exact: true })).toBeVisible()
  const qaToken = await getApiToken(request, qaCredentials)
  const qaViewerToken = await getApiToken(request, viewerCredentials)
  const projectsResponse = await request.get('/api/projects', authorizedRequest(qaToken))
  const createdProject = (await projectsResponse.json()).find((entry) => entry.name === projectName)
  expect(createdProject.boards.map((board) => board.name)).toEqual(['Team A'])
  expect(createdProject.boards[0].memberUserIds).toBeUndefined()
  const viewerProjectsResponse = await request.get('/api/projects', authorizedRequest(qaViewerToken))
  const viewerProject = (await viewerProjectsResponse.json()).find((entry) => entry.name === projectName)
  expect(viewerProject.boards.map((board) => board.name)).toEqual(['Team A'])

  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.getByRole('button', { name: `Edit project ${projectName}` }).click()
  const projectEditModal = page.locator('.project-edit-modal')
  const editBoardCount = projectEditModal.getByLabel('Number of team boards')
  await expect(editBoardCount).toHaveValue('1')
  await editBoardCount.fill('3')
  const teamCQaCheckbox = projectEditModal.getByRole('checkbox', { name: `${qaUser.name} (${qaUser.username}) (QA Engineers) - Team C` })
  const teamAQaCheckbox = projectEditModal.getByRole('checkbox', { name: `${qaUser.name} (${qaUser.username}) (QA Engineers) - Team A` })
  const teamCViewerCheckbox = projectEditModal.getByRole('checkbox', { name: `${viewer.name} (${viewer.username}) (Viewers) - Team C` })
  const teamAViewerCheckbox = projectEditModal.getByRole('checkbox', { name: `${viewer.name} (${viewer.username}) (Viewers) - Team A` })
  await teamAQaCheckbox.uncheck()
  await teamCQaCheckbox.check()
  await teamAViewerCheckbox.uncheck()
  await teamCViewerCheckbox.check()
  await page.route(`**/api/projects/${createdProject.id}`, async (route) => {
    if (route.request().method() === 'PUT') {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
    await route.continue()
  })
  await projectEditModal.getByRole('button', { name: 'Save Project' }).click()
  await expect(projectEditModal.getByRole('status')).toContainText('Saving')
  await expect(projectEditModal).toBeHidden()

  await page.getByRole('button', { name: `Edit project ${projectName}` }).click()
  const addBoardCount = page.locator('.project-edit-modal').getByLabel('Number of team boards')
  await addBoardCount.fill('4')
  await expect(page.locator('.project-edit-modal').getByRole('checkbox', { name: `${qaUser.name} (${qaUser.username}) (QA Engineers) - Team D` })).toBeVisible()
  await page.locator('.project-edit-modal').getByRole('button', { name: 'Save Project' }).click()
  await expect(page.locator('.project-edit-modal')).toBeHidden()
  const expandedProjectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const expandedProject = (await expandedProjectsResponse.json()).find((entry) => entry.name === projectName)
  expect(expandedProject.boards.map((board) => board.name)).toEqual(['Team A', 'Team B', 'Team C', 'Team D'])

  await page.getByRole('button', { name: `Edit project ${projectName}` }).click()
  const reduceBoardCount = page.locator('.project-edit-modal').getByLabel('Number of team boards')
  await reduceBoardCount.fill('3')
  await page.locator('.project-edit-modal').getByRole('button', { name: 'Save Project' }).click()
  await expect(page.locator('.project-edit-modal')).toBeHidden()
  const reducedProjectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const reducedProject = (await reducedProjectsResponse.json()).find((entry) => entry.name === projectName)
  expect(reducedProject.boards.map((board) => board.name)).toEqual(['Team A', 'Team B', 'Team C'])

  const populatedProject = {
    ...reducedProject,
    boards: reducedProject.boards.map((board) => board.name === 'Team C'
      ? {
        ...board,
        modules: [{ id: `${board.id}-saved-module`, name: 'Saved', subModules: [] }],
      }
      : board),
  }
  const populateBoardResponse = await request.put(`/api/projects/${reducedProject.id}`, {
    ...authorizedRequest(adminToken),
    data: populatedProject,
  })
  expect(populateBoardResponse.ok(), 'The test should be able to seed a populated board').toBeTruthy()
  await page.reload()
  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  await page.getByRole('button', { name: 'Projects', exact: true }).click()
  await page.getByRole('button', { name: `Edit project ${projectName}` }).click()
  const blockedReductionModal = page.locator('.project-edit-modal')
  await blockedReductionModal.getByLabel('Number of team boards').fill('2')
  await blockedReductionModal.getByRole('button', { name: 'Save Project' }).click()
  await expect(page.getByText('Cannot reduce the board count because Team C contains data.')).toBeVisible()
  const protectedProjectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const protectedProject = (await protectedProjectsResponse.json()).find((entry) => entry.name === projectName)
  expect(protectedProject.boards.map((board) => board.name)).toEqual(['Team A', 'Team B', 'Team C'])

  const updatedQaProjectsResponse = await request.get('/api/projects', authorizedRequest(qaToken))
  const updatedQaProject = (await updatedQaProjectsResponse.json()).find((entry) => entry.name === projectName)
  expect(updatedQaProject.boards.map((board) => board.name)).toEqual(['Team C'])
  expect(qaUser).toBeTruthy()

  const qaPage = await page.context().newPage()
  try {
    await qaPage.route('**/api/projects', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify([updatedQaProject]),
    }))
    await signIn(qaPage, qaCredentials)
    await expect.poll(() => qaPage.evaluate(() => sessionStorage.getItem('testtracker-board')))
      .toBe(JSON.stringify(updatedQaProject.boards[0].id))
    await expect(qaPage.getByRole('button', { name: 'Open Team A board' })).toHaveCount(0)
  } finally {
    await qaPage.close()
  }
})

test('project boards save independent data with per-board revisions', async ({ request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  const teamAId = `${project.id}-team-a`
  const teamBId = `${project.id}-team-b`
  const createBoard = (id, name, modules) => ({
    id,
    name,
    revision: 1,
    modules,
    uatTestCases: [],
    regressionRuns: [],
    testCycles: [],
  })
  const teamAModules = structuredClone(project.modules)
  teamAModules[0].subModules[0].requirements[0].testCases[0].testScenario = 'Updated on Team A'

  const teamASave = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: {
      ...project,
      modules: teamAModules,
      boards: [
        createBoard(teamAId, 'Team A', teamAModules),
        createBoard(teamBId, 'Team B', []),
      ],
      boardContextId: teamAId,
      boardRevision: 1,
    },
  })
  expect(teamASave.ok(), 'Team A board save should succeed').toBeTruthy()

  const teamBModules = [{ id: `${project.id}-team-b-module`, name: 'Team B module', subModules: [] }]
  const teamBSave = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: {
      ...project,
      boards: [
        createBoard(teamAId, 'Team A', project.modules),
        createBoard(teamBId, 'Team B', teamBModules),
      ],
      boardContextId: teamBId,
      boardRevision: 1,
    },
  })
  expect(teamBSave.ok(), 'Team B save should succeed despite the project revision changing').toBeTruthy()

  const projectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const savedProject = (await projectsResponse.json()).find((item) => item.id === project.id)
  const teamA = savedProject.boards.find((board) => board.id === teamAId)
  const teamB = savedProject.boards.find((board) => board.id === teamBId)
  expect(teamA.revision).toBe(2)
  expect(teamB.revision).toBe(2)
  expect(teamA.modules[0].subModules[0].requirements[0].testCases[0].testScenario).toBe('Updated on Team A')
  expect(teamB.modules[0].name).toBe('Team B module')

  const staleTeamASave = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: {
      ...project,
      boards: [
        createBoard(teamAId, 'Team A', project.modules),
        createBoard(teamBId, 'Team B', []),
      ],
      boardContextId: teamAId,
      boardRevision: 1,
    },
  })
  expect(staleTeamASave.status()).toBe(409)
})

test('project boards enforce QA Engineer and Viewer assignments', async ({ request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const qaACredentials = await createQaUser(request, adminToken)
  const qaBCredentials = await createQaUser(request, adminToken)
  const viewerCredentials = await createViewerUser(request, adminToken)
  const unassignedViewerCredentials = await createViewerUser(request, adminToken)
  const usersResponse = await request.get('/api/users', authorizedRequest(adminToken))
  const users = await usersResponse.json()
  const qaA = users.find((entry) => entry.username === qaACredentials.username)
  const qaB = users.find((entry) => entry.username === qaBCredentials.username)
  const viewer = users.find((entry) => entry.username === viewerCredentials.username)
  const qaAToken = await getApiToken(request, qaACredentials)
  const qaBToken = await getApiToken(request, qaBCredentials)
  const viewerToken = await getApiToken(request, viewerCredentials)
  const unassignedViewerToken = await getApiToken(request, unassignedViewerCredentials)
  const legacyProject = await createProject(request, adminToken)
  const legacyProjectsResponse = await request.get('/api/projects', authorizedRequest(qaAToken))
  const legacyQaProject = (await legacyProjectsResponse.json()).find((entry) => entry.id === legacyProject.id)
  expect(legacyQaProject.boards.map((board) => board.name)).toEqual(['Team A'])
  const legacyViewerProjectsResponse = await request.get('/api/projects', authorizedRequest(viewerToken))
  const legacyViewerProject = (await legacyViewerProjectsResponse.json()).find((entry) => entry.id === legacyProject.id)
  expect(legacyViewerProject.boards).toHaveLength(2)

  const project = await createProject(request, adminToken)
  const teamAId = `${project.id}-team-a`
  const teamBId = `${project.id}-team-b`
  const teamCId = `${project.id}-team-c`
  const createBoard = (id, name, modules, memberUserIds, viewerUserIds = []) => ({
    id,
    name,
    revision: 1,
    memberUserIds,
    viewerUserIds,
    modules,
    uatTestCases: [],
    regressionRuns: [],
    testCycles: [],
  })

  const initialAssignments = {
    ...project,
    boardAccessConfigured: true,
    viewerAccessConfigured: true,
    boards: [
      createBoard(teamAId, 'Team A', project.modules, [qaA.id]),
      createBoard(teamBId, 'Team B', [], [qaB.id]),
      createBoard(teamCId, 'Team C', [], [], [viewer.id]),
    ],
  }
  const configureResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: initialAssignments,
  })
  expect(configureResponse.ok(), 'Admin should be able to configure board assignments').toBeTruthy()
  const configuredProject = await configureResponse.json()

  const qaAProjectsResponse = await request.get('/api/projects', authorizedRequest(qaAToken))
  const qaAProject = (await qaAProjectsResponse.json()).find((entry) => entry.id === project.id)
  expect(qaAProject.boards.map((board) => board.name)).toEqual(['Team A'])
  expect(qaAProject.boards[0]).not.toHaveProperty('memberUserIds')

  const qaBProjectsResponse = await request.get('/api/projects', authorizedRequest(qaBToken))
  const qaBProject = (await qaBProjectsResponse.json()).find((entry) => entry.id === project.id)
  expect(qaBProject.boards.map((board) => board.name)).toEqual(['Team B'])
  expect(qaBProject.modules).toEqual([])

  const unauthorizedBoardSave = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(qaAToken),
    data: {
      ...configuredProject,
      boardContextId: teamBId,
      boardRevision: 1,
    },
  })
  expect(unauthorizedBoardSave.status()).toBe(403)

  const unauthorizedDirectCaseUpdate = await request.put(
    `/api/projects/${project.id}/requirements/REQ-E2E-1/test-cases/TC-E2E-001?boardId=${teamBId}`,
    {
      ...authorizedRequest(qaAToken),
      data: {
        expectedTestCase: project.modules[0].subModules[0].requirements[0].testCases[0],
        testCase: project.modules[0].subModules[0].requirements[0].testCases[0],
      },
    },
  )
  expect(unauthorizedDirectCaseUpdate.status()).toBe(403)

  const assignTeamC = {
    ...configuredProject,
    boards: configuredProject.boards.map((board) => (
      board.id === teamCId ? { ...board, memberUserIds: [qaA.id] } : board
    )),
  }
  const assignTeamCResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: assignTeamC,
  })
  expect(assignTeamCResponse.ok(), 'Admin should be able to assign a QA user to an added board').toBeTruthy()
  const assignedProject = await assignTeamCResponse.json()

  const qaAAfterAssignmentResponse = await request.get('/api/projects', authorizedRequest(qaAToken))
  const qaAAfterAssignment = (await qaAAfterAssignmentResponse.json()).find((entry) => entry.id === project.id)
  expect(qaAAfterAssignment.boards.map((board) => board.name)).toEqual(['Team A', 'Team C'])

  const adminBoardUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: {
      ...assignedProject,
      boardContextId: teamAId,
      boardRevision: 1,
    },
  })
  expect(adminBoardUpdate.ok()).toBeTruthy()
  const staleQaBoardUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(qaAToken),
    data: {
      ...assignedProject,
      boardContextId: teamAId,
      boardRevision: 1,
    },
  })
  expect(staleQaBoardUpdate.status()).toBe(409)
  const staleQaConflict = await staleQaBoardUpdate.json()
  expect(staleQaConflict.latestProject.boards.map((board) => board.name)).toEqual(['Team A'])

  const viewerProjectsResponse = await request.get('/api/projects', authorizedRequest(viewerToken))
  const viewerProject = (await viewerProjectsResponse.json()).find((entry) => entry.id === project.id)
  expect(viewerProject.boards.map((board) => board.name)).toEqual(['Team C'])
  expect(viewerProject.boards[0]).not.toHaveProperty('memberUserIds')
  expect(viewerProject.boards[0]).not.toHaveProperty('viewerUserIds')
  const unassignedViewerProjectsResponse = await request.get('/api/projects', authorizedRequest(unassignedViewerToken))
  expect((await unassignedViewerProjectsResponse.json()).some((entry) => entry.id === project.id)).toBeFalsy()
  const viewerWriteResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(viewerToken),
    data: viewerProject,
  })
  expect(viewerWriteResponse.status()).toBe(403)
})

test('Test Board hides unavailable hierarchy tiles for Flat and Agile projects', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const flatProject = await createProject(request, adminToken)
  const agileProject = await createProject(request, adminToken)
  const saveWorkflow = async (project, workflowTemplate) => {
    const response = await request.put(`/api/projects/${project.id}`, {
      ...authorizedRequest(adminToken),
      data: { ...project, workflowTemplate, modules: [] },
    })
    expect(response.ok(), `${workflowTemplate} fixture should be saved`).toBeTruthy()
  }
  await saveWorkflow(flatProject, 'flat')
  await saveWorkflow(agileProject, 'agile')

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  const projectSelector = page.locator('#board-project-select')
  const statusGrid = page.locator('.project-execution-status-grid')

  await projectSelector.selectOption(flatProject.id)
  await expect(statusGrid.locator('.modules-status-card, .submodules-status-card')).toHaveCount(0)
  await expect(statusGrid.locator('.cases-status-card')).toBeVisible()

  await projectSelector.selectOption(agileProject.id)
  await expect(statusGrid.locator('.modules-status-card, .submodules-status-card')).toHaveCount(0)
  await expect(statusGrid.locator('.cases-status-card')).toBeVisible()
})

test('expanded project analytics disables Excel export when there are no test cases', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  project.modules.forEach((module) => {
    module.subModules.forEach((subModule) => {
      subModule.requirements.forEach((requirement) => {
        requirement.testCases = []
      })
    })
  })
  const updateResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(updateResponse.ok(), 'Empty project fixture should be saved').toBeTruthy()

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  await page.getByRole('button', { name: 'Expand project analytics' }).click()

  const analytics = page.getByRole('dialog', { name: `${project.name} execution overview` })
  await expect(analytics.getByRole('button', { name: 'Export Excel' })).toBeDisabled()
})

test('Internal Add TC requires one complete test case before enabling Save', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await workspaceTabs.getByRole('button', { name: 'Internal Test Cases' }).click()
  await page.getByRole('button', { name: 'Add TC', exact: true }).click()

  const editor = page.locator('.testcase-editor-modal')
  const saveButton = editor.getByRole('button', { name: 'Save Test Cases', exact: true })
  await expect(saveButton).toBeDisabled()
  await editor.getByRole('button', { name: 'Remove row 1', exact: true }).click()
  await expect(saveButton).toBeDisabled()
  await editor.evaluate((form) => form.requestSubmit())
  await expect(editor.locator('.bulk-notice')).toContainText('Add at least one test case before saving.')
  const projectResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const savedProjects = await projectResponse.json()
  const savedProject = savedProjects.find((item) => item.id === project.id)
  expect(savedProject.modules[0].subModules[0].requirements[0].testCases).toHaveLength(4)

  await editor.getByRole('button', { name: 'Close bulk test case editor' }).click()
  await page.getByRole('button', { name: 'Add TC', exact: true }).click()
  await expect(saveButton).toBeDisabled()

  const featureDefaults = editor.getByRole('group', { name: 'Feature' })
  await featureDefaults.getByLabel('Feature', { exact: true }).selectOption('__add_custom__')
  await featureDefaults.getByRole('textbox').fill('Automation')
  await featureDefaults.getByRole('button', { name: 'Add', exact: true }).click()
  for (const [label, value] of [['Role', 'QA'], ['Platform', 'Web']]) {
    const defaults = editor.getByRole('group', { name: label })
    await defaults.getByLabel(`Add ${label}`).selectOption('__add_custom__')
    await defaults.getByRole('textbox').fill(value)
    await defaults.getByRole('button', { name: 'Add', exact: true }).click()
  }

  const row = editor.locator('.testcase-editor-table tbody tr').first()
  await row.locator('[data-field="testScenario"]').fill('Validate the add form.')
  await expect(saveButton).toBeDisabled()
  await row.locator('[data-field="requirementId"]').fill('REQ-E2E-3')
  await row.locator('[data-field="requirementDescription"]').fill('New internal test requirement.')
  await row.locator('[data-field="preConditions"]').fill('The application is available.')
  await row.locator('[data-field="testSteps"]').fill('Run the add-form validation.')
  await row.locator('[data-field="expectedResult"]').fill('The form accepts the completed case.')
  await row.getByRole('button', { name: 'Set row 1 type to Positive' }).click()
  await expect(saveButton).toBeEnabled()
  await editor.getByRole('button', { name: 'Close bulk test case editor' }).click()
})

for (const workflowTemplate of ['flat', 'agile']) {
  test(`${workflowTemplate} bulk Add TC saves without hidden requirement fields`, async ({ page, request }) => {
    const adminToken = await getApiToken(request, adminCredentials)
    const project = await createImplicitWorkflowProject(request, adminToken, workflowTemplate)

    await signIn(page, adminCredentials)
    await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
    await page.getByRole('button', { name: project.name, exact: true }).click()
    await openTeamABoard(page)
    const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
    await workspaceTabs.getByRole('button', { name: 'Internal Test Cases' }).click()
    await page.getByRole('button', { name: 'Add TC', exact: true }).click()

    const editor = page.locator('.testcase-editor-modal')
    const saveButton = editor.getByRole('button', { name: 'Save Test Cases', exact: true })
    const row = editor.locator('.testcase-editor-table tbody tr').first()
    await expect(row.locator('[data-field="requirementId"]')).toHaveCount(0)
    await expect(row.locator('[data-field="requirementDescription"]')).toHaveCount(0)

    const featureDefaults = editor.getByRole('group', { name: 'Feature' })
    await featureDefaults.getByLabel('Feature', { exact: true }).selectOption('__add_custom__')
    await featureDefaults.getByRole('textbox').fill('Automation')
    await featureDefaults.getByRole('button', { name: 'Add', exact: true }).click()
    for (const [label, value] of [['Role', 'QA'], ['Platform', 'Web']]) {
      const defaults = editor.getByRole('group', { name: label })
      await defaults.getByLabel(`Add ${label}`).selectOption('__add_custom__')
      await defaults.getByRole('textbox').fill(value)
      await defaults.getByRole('button', { name: 'Add', exact: true }).click()
    }

    await row.locator('[data-field="testScenario"]').fill(`Validate ${workflowTemplate} bulk save.`)
    await row.locator('[data-field="preConditions"]').fill('The application is available.')
    await row.locator('[data-field="testSteps"]').fill('Run the bulk-add workflow.')
    await row.locator('[data-field="expectedResult"]').fill('The test case is saved.')
    await row.getByRole('button', { name: 'Set row 1 type to Positive' }).click()
    await expect(saveButton).toBeEnabled()
    await saveButton.click()

    await expect.poll(async () => {
      const response = await request.get('/api/projects', authorizedRequest(adminToken))
      const projects = await response.json()
      const savedProject = projects.find((item) => item.id === project.id)
      return savedProject?.modules[0]?.subModules[0]?.requirements[0]?.testCases
        ?.some((testCase) => testCase.testScenario === `Validate ${workflowTemplate} bulk save.`) || false
    }).toBe(true)
  })
}

test('execution report shows skeletons while project data loads', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  await createProject(request, adminToken)

  await signIn(page, adminCredentials)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Fail test cases: 1/ }).click()
  await page.getByRole('dialog', { name: 'Fail test cases' }).getByRole('button', { name: 'Open case' }).click()
  await expect(page.getByRole('dialog', { name: 'TC-E2E-001' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog', { name: 'TC-E2E-001' })).toBeHidden()
  await page.getByRole('button', { name: 'Execution Report' }).click()
  await expect(page.getByLabel('Filter by result')).toBeVisible()
  let delayProjectLoad = true
  await page.route('**/api/projects', async (route) => {
    if (delayProjectLoad) await new Promise((resolve) => setTimeout(resolve, 800))
    await route.continue()
  })
  await page.reload()
  const loadingState = page.getByRole('status', { name: 'Loading execution report' })
  await expect(loadingState).toBeVisible()
  await expect(loadingState).toBeHidden()
  await expect(page.getByLabel('Filter by result')).toBeVisible()

  delayProjectLoad = false
  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  await expect(page.locator('.board-project-summary > *')).toHaveCount(4)
  delayProjectLoad = true
  await page.reload()
  const projectLoadingState = page.getByRole('status', { name: 'Loading project data' })
  await expect(projectLoadingState).toBeVisible()
  await expect(projectLoadingState).toBeHidden()
})

test('QA role cannot access Admin-only user management', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  await createProject(request, adminToken)
  const qaCredentials = await createQaUser(request, adminToken)
  const qaToken = await getApiToken(request, qaCredentials)

  const usersResponse = await request.get('/api/users', authorizedRequest(qaToken))
  expect(usersResponse.status()).toBe(403)

  await signIn(page, qaCredentials)
  await expect(page.getByRole('button', { name: 'Test Board', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Admin', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Access Control', exact: true })).toHaveCount(0)
})

test('Viewer sees only assigned board choices and read-only project tabs', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  const viewerCredentials = await createViewerUser(request, adminToken)
  const accessResponse = await request.get('/api/access-control', authorizedRequest(adminToken))
  const { featurePermissions } = await accessResponse.json()
  expect(featurePermissions.viewer).not.toHaveProperty('dashboard')
  featurePermissions.viewer.test_board.view = true
  featurePermissions.viewer.internal_test_cases.view = false
  featurePermissions.viewer.uat_test_cases.view = true
  featurePermissions.viewer.execution_report.view = true
  featurePermissions.viewer.regression_runs.view = true
  const updateResponse = await request.put('/api/access-control', {
    ...authorizedRequest(adminToken),
    data: { featurePermissions },
  })
  expect(updateResponse.ok(), 'Viewer view permissions should be saved').toBeTruthy()

  await signIn(page, viewerCredentials)
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await expect(workspaceTabs).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Open Team A board' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open Team B board' })).toBeVisible()
  await openTeamABoard(page)

  await expect(workspaceTabs).toBeVisible()
  await expect(workspaceTabs.getByRole('button', { name: 'Internal Test Cases' })).toHaveCount(0)
  await expect(workspaceTabs.getByRole('button', { name: 'UAT Test Cases' })).toBeVisible()
  await expect(workspaceTabs.getByRole('button', { name: 'Execution Report' })).toBeVisible()
  await expect(workspaceTabs.getByRole('button', { name: 'Regression Runs' })).toBeVisible()

  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Open Team A board' })).toBeVisible()
  await expect(workspaceTabs).toHaveCount(0)
})

test('access control is an Admin tab and unsaved changes reset when returning to it', async ({ page }) => {
  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  const adminTabs = page.getByRole('navigation', { name: 'Administration sections' })
  await expect(adminTabs.getByRole('button', { name: 'Access Control' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Access Control', exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: 'Access Control', exact: true }).click()
  await expect(adminTabs.getByRole('button', { name: 'Save changes' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Access Control' })).toHaveCount(0)
  await expect(page.getByRole('region', { name: 'Role permissions' })).toBeVisible()
  await page.getByRole('tab', { name: /QA Engineer/ }).click()

  const deletePermission = page.getByRole('checkbox', {
    name: 'QA Engineer: Internal Test Cases — Delete test case',
  })
  await expect(deletePermission).not.toBeChecked()
  await deletePermission.check()
  await adminTabs.getByRole('button', { name: 'Projects' }).click()
  await adminTabs.getByRole('button', { name: 'Access Control' }).click()
  await expect(deletePermission).not.toBeChecked()
})

test('viewer access is view-only in Access Control and cannot be granted create permissions', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const permissionsResponse = await request.get('/api/access-control', authorizedRequest(adminToken))
  const permissions = await permissionsResponse.json()
  expect(permissions.featurePermissions.viewer.automation_library.create_folder).toBe(false)

  permissions.featurePermissions.viewer.automation_library.create_folder = true
  const saveResponse = await request.put('/api/access-control', {
    ...authorizedRequest(adminToken),
    data: { featurePermissions: permissions.featurePermissions },
  })
  expect(saveResponse.status()).toBe(400)
  const savePayload = await saveResponse.json()
  expect(savePayload.message).toBe('Viewers may only be granted view permission.')

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Admin', exact: true }).click()
  await page.getByRole('button', { name: 'Access Control', exact: true }).click()
  await page.getByRole('tab', { name: 'Viewer' }).click()
  const moduleNavigation = page.getByRole('navigation', { name: 'Permission modules' })
  await moduleNavigation.getByRole('button', { name: /Automation/ }).click()
  await moduleNavigation.getByRole('button', { name: /Automation Library/ }).click()

  const createFolderPermission = page.getByRole('checkbox', {
    name: 'Viewer: Automation Library — Create folder',
  })
  await expect(createFolderPermission).not.toBeChecked()
  await expect(createFolderPermission).toBeDisabled()
  await expect(page.getByRole('checkbox', { name: 'Viewer: Automation Library — View' })).toBeEnabled()
})

test('saving an execution result offers a selectable regression run with completion progress', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  await page.route(`**/api/projects/${project.id}/**`, async (route) => {
    if (route.request().method() === 'PUT') await page.waitForTimeout(350)
    await route.continue()
  })

  await signIn(page, adminCredentials)
  await selectProjectOnTestBoard(page, project.id)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Fail test cases: 1/ }).click()
  const failDialog = page.getByRole('dialog', { name: 'Fail test cases' })
  await failDialog.getByRole('button', { name: 'Open case' }).click()

  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-001' })
  await expect(detailDrawer).toBeVisible()
  await detailDrawer.getByLabel('Phase 1 result').selectOption('Pass')
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  const executionSaveProgress = page.getByRole('progressbar', { name: 'Saving execution result' })
  await expect(executionSaveProgress).toBeVisible()
  await expect(executionSaveProgress).toHaveCount(0)

  await expect(page.getByRole('heading', { name: 'Choose related test cases' })).toBeVisible()
  const regressionRunName = page.getByLabel('Regression run name')
  await expect(regressionRunName).toHaveValue('Regression after TC-E2E-001')
  await regressionRunName.fill('E2E regression run')
  await page.getByRole('button', { name: /Create run \(\d+ selected\)/ }).click()

  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.regressionRuns?.some((run) => run.name === 'E2E regression run') || false
  }).toBeTruthy()

  await page.getByRole('button', { name: 'Regression Runs', exact: true }).click()
  await page.getByRole('button', { name: 'Back to runs' }).click()
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await expect(workspaceTabs.locator('.project-workspace-project-name')).toContainText(project.name)
  await expect(page.getByRole('heading', { name: 'Regression Runs', exact: true })).toHaveCount(0)
  await expect(page.getByText('REGRESSION TESTING ·')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Export runs' })).toHaveCount(0)
  const originalViewport = page.viewportSize()
  await page.setViewportSize({ width: 1440, height: originalViewport.height })
  const desktopCardColumns = await page.locator('.regression-run-list').evaluate((list) => (
    getComputedStyle(list).gridTemplateColumns.split(' ').length
  ))
  expect(desktopCardColumns).toBe(4)
  await page.setViewportSize({ width: 1280, height: originalViewport.height })
  const standardCardColumns = await page.locator('.regression-run-list').evaluate((list) => (
    getComputedStyle(list).gridTemplateColumns.split(' ').length
  ))
  expect(standardCardColumns).toBe(3)
  await page.setViewportSize({ width: 600, height: originalViewport.height })
  const narrowCardColumns = await page.locator('.regression-run-list').evaluate((list) => (
    getComputedStyle(list).gridTemplateColumns.split(' ').length
  ))
  expect(narrowCardColumns).toBe(2)
  const narrowActionLabelsVisible = await page.locator('.regression-run-action > span').evaluateAll((labels) => (
    labels.every((label) => getComputedStyle(label).display !== 'none')
  ))
  expect(narrowActionLabelsVisible).toBe(true)
  await page.setViewportSize({ width: 400, height: originalViewport.height })
  const mobileCardColumns = await page.locator('.regression-run-list').evaluate((list) => (
    getComputedStyle(list).gridTemplateColumns.split(' ').length
  ))
  expect(mobileCardColumns).toBe(1)
  await page.setViewportSize(originalViewport)
  const runStatusTabs = page.getByRole('group', { name: 'Filter regression runs by status' })
  await expect(runStatusTabs.getByRole('button', { name: 'All', exact: true })).toHaveCount(0)
  await expect(runStatusTabs.getByRole('button', { name: 'Planned' })).toHaveAttribute('aria-pressed', 'true')
  await expect(runStatusTabs.getByRole('button', { name: /Planned/ })).toContainText('1')
  await expect(page.getByLabel('Outcome')).toHaveCount(0)

  const regressionScrollLayout = await page.locator('.content-panel').evaluate(async (panel) => {
    const tabs = panel.querySelector('.regression-run-tabs')
    const workspaceTabs = panel.querySelector('.project-workspace-tabs')
    const projectName = workspaceTabs.querySelector('.project-workspace-project-name')
    const filters = panel.querySelector('.regression-run-filters')
    const sort = panel.querySelector('.regression-run-sort')
    const runList = panel.querySelector('.regression-run-list')
    const firstTile = runList.querySelector('.regression-run-tile')
    const originalTileMinHeight = firstTile.style.minHeight
    const controlsBeforeScroll = {
      projectNameTop: projectName.getBoundingClientRect().top,
      tabsTop: tabs.getBoundingClientRect().top,
      filtersTop: filters.getBoundingClientRect().top,
      sortTop: sort.getBoundingClientRect().top,
    }
    firstTile.style.minHeight = '1400px'
    runList.scrollTop = 500
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const position = {
      panelScrollTop: panel.scrollTop,
      runListScrollTop: runList.scrollTop,
      listOverflowY: getComputedStyle(runList).overflowY,
      projectNameTop: projectName.getBoundingClientRect().top,
      tabsTop: tabs.getBoundingClientRect().top,
      filtersTop: filters.getBoundingClientRect().top,
      sortTop: sort.getBoundingClientRect().top,
      workspaceBottom: workspaceTabs.getBoundingClientRect().bottom,
      controlsBeforeScroll,
    }
    firstTile.style.minHeight = originalTileMinHeight
    return position
  })
  expect(regressionScrollLayout.panelScrollTop).toBe(0)
  expect(regressionScrollLayout.runListScrollTop).toBeGreaterThan(0)
  expect(regressionScrollLayout.listOverflowY).toBe('scroll')
  expect(regressionScrollLayout.projectNameTop).toBeLessThan(regressionScrollLayout.workspaceBottom)
  expect(regressionScrollLayout.projectNameTop).toBe(regressionScrollLayout.controlsBeforeScroll.projectNameTop)
  expect(regressionScrollLayout.tabsTop).toBe(regressionScrollLayout.controlsBeforeScroll.tabsTop)
  expect(regressionScrollLayout.filtersTop).toBe(regressionScrollLayout.controlsBeforeScroll.filtersTop)
  expect(regressionScrollLayout.sortTop).toBe(regressionScrollLayout.controlsBeforeScroll.sortTop)

  const runSearch = page.getByRole('search', { name: 'Search and sort regression runs' }).getByLabel('Search regression runs')
  await runSearch.fill('E2E regression run')
  const sortOptions = page.getByRole('group', { name: 'Sort regression runs' })
  await sortOptions.getByRole('button', { name: 'Sort regression runs by oldest' }).click()
  await expect(sortOptions.getByRole('button', { name: 'Sort regression runs by oldest' })).toHaveAttribute('aria-pressed', 'true')

  const runTile = page.locator('.regression-run-tile').filter({ hasText: 'E2E regression run' })
  const tileActions = runTile.locator('.regression-run-tile-actions')
  await expect(tileActions.getByRole('button', { name: 'Start regression run E2E regression run' })).toBeVisible()
  await expect(tileActions.getByRole('button', { name: 'View regression run E2E regression run' })).toBeVisible()
  await expect(tileActions.getByRole('button', { name: 'Delete regression run E2E regression run' })).toBeVisible()
  await expect(runTile.locator('.regression-run-tile-summary .regression-lifecycle')).toHaveText('Planned')
  await expect(runTile.locator('.regression-run-tile-summary .regression-lifecycle')).toHaveClass(/regression-lifecycle-planned/)
  const actionLabelsFit = await tileActions.locator('.regression-run-action > span').evaluateAll((labels) => (
    labels.every((label) => label.scrollWidth <= label.clientWidth)
  ))
  expect(actionLabelsFit).toBe(true)
  const actionRowLayout = await tileActions.locator('button').evaluateAll((buttons) => (
    buttons.map((button) => {
      const { top, left, right } = button.getBoundingClientRect()
      return { top, left, right }
    })
  ))
  expect(actionRowLayout).toHaveLength(3)
  expect(Math.max(...actionRowLayout.map(({ top }) => top)) - Math.min(...actionRowLayout.map(({ top }) => top))).toBeLessThan(1)
  expect(actionRowLayout[0].right).toBeLessThanOrEqual(actionRowLayout[1].left)
  expect(actionRowLayout[1].right).toBeLessThanOrEqual(actionRowLayout[2].left)
  await runTile.getByRole('button').first().click()
  await expect(runTile).toHaveClass(/is-selected/)
  await expect(runTile.getByRole('button').first()).toHaveAttribute('aria-pressed', 'true')

  const runDialog = page.getByRole('dialog', { name: 'Regression run E2E regression run' })
  await expect(runDialog.getByRole('progressbar', { name: 'Regression run completion' })).toBeVisible()
  const notRunFilter = runDialog.getByRole('button', { name: 'Filter regression cases not run' })
  await runDialog.getByLabel('Execution').selectOption('Executed')
  await notRunFilter.click()
  await expect(notRunFilter).toHaveAttribute('aria-pressed', 'true')
  await expect(runDialog.getByLabel('Execution')).toHaveValue('All')
  await notRunFilter.click()
  await expect(notRunFilter).toHaveAttribute('aria-pressed', 'false')
  const resultSelectors = runDialog.locator('select.regression-table-result')
  const resultCount = await resultSelectors.count()
  expect(resultCount).toBeGreaterThan(0)
  for (let index = 0; index < resultCount; index += 1) {
    await resultSelectors.nth(index).selectOption('Pass')
  }
  await expect(runDialog.getByRole('progressbar', { name: 'Regression run completion' })).toHaveAttribute('aria-valuenow', '100')
  await expect(runDialog.getByRole('img', { name: 'Regression run complete' })).toBeVisible()
  await runDialog.getByRole('button', { name: 'Save', exact: true }).click()
  const regressionSaveProgress = runDialog.getByRole('progressbar', { name: 'Saving regression results' })
  await expect(regressionSaveProgress).toBeVisible()
  await expect(regressionSaveProgress).toHaveCount(0)
  await expect(runDialog.getByText('Regression results saved.')).toBeVisible()
  await expect(runDialog.getByText('Last saved', { exact: true })).toBeVisible()

  await runDialog.getByRole('button', { name: 'Close regression run' }).click()
  await runStatusTabs.getByRole('button', { name: /Completed/ }).click()
  await expect(runTile).toBeVisible()
  await expect(runTile.locator('.regression-run-tile-summary .regression-lifecycle')).toHaveText('Completed · Passed')
  await expect(runTile.locator('.regression-run-tile-summary .regression-lifecycle')).toHaveClass(/regression-lifecycle-passed/)
  await expect(runTile.locator('.regression-run-tile-actions').getByRole('button', { name: 'View regression run E2E regression run' })).toBeVisible()
  await expect(runTile.locator('.regression-run-tile-actions').getByRole('button', { name: 'Start regression run E2E regression run' })).toHaveCount(0)
  const projectsResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const savedProjects = await projectsResponse.json()
  const savedProject = savedProjects.find((item) => item.id === project.id)
  const firstRun = savedProject.regressionRuns.find((run) => run.name === 'E2E regression run')
  const legacyFirstRun = {
    ...firstRun,
    name: `Regression after ${firstRun.sourceTestCaseId} · Reject invalid credentials`,
  }
  const comparisonTimestamp = new Date(Date.parse(firstRun.createdAt) + 60_000).toISOString()
  const comparisonRun = {
    ...firstRun,
    id: `${firstRun.id}-comparison`,
    name: 'E2E comparison run',
    createdAt: comparisonTimestamp,
    updatedAt: comparisonTimestamp,
    cases: firstRun.cases.map((testCase, index) => index === 0
      ? { ...testCase, status: 'Fail', executed: true, updatedAt: comparisonTimestamp, resultUpdatedAt: comparisonTimestamp }
      : { ...testCase }),
  }
  const updatedRuns = [
    ...savedProject.regressionRuns.map((run) => run.id === firstRun.id ? legacyFirstRun : run),
    comparisonRun,
  ]
  const updateProjectResponse = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: {
      ...savedProject,
      regressionRuns: updatedRuns,
      boards: savedProject.boards.map((board) => board.id === `${project.id}-team-a`
        ? { ...board, regressionRuns: updatedRuns }
        : board),
    },
  })
  expect(updateProjectResponse.ok(), 'A later regression run should be saved').toBeTruthy()

  await page.reload()
  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  const projectList = page.locator('#sidebar-test-board-projects')
  if (!(await projectList.isVisible())) {
    await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  }
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  await page.getByRole('button', { name: 'Regression Runs' }).click()
  await page.getByRole('group', { name: 'Filter regression runs by status' }).getByRole('button', { name: 'Completed' }).click()
  const comparisonTile = page.locator('.regression-run-tile').filter({ hasText: 'E2E comparison run' })
  await comparisonTile.getByRole('button').first().click()
  const comparisonDialog = page.getByRole('dialog', { name: 'Regression run E2E comparison run' })
  const comparisonSummary = comparisonDialog.getByRole('region', { name: 'Run comparison' })
  await expect(comparisonSummary).toContainText('Regression after TC-E2E-001')
  await expect(comparisonSummary).toContainText('-1')
  await expect(comparisonSummary).toContainText('+1')
  await expect(comparisonSummary).toContainText('TC-E2E-002')
  await comparisonDialog.getByRole('button', { name: 'Close regression run' }).click()
  const legacyRunTile = page.locator('.regression-run-tile').filter({ hasText: 'Regression after TC-E2E-001' })
  await expect(legacyRunTile.locator('.regression-saved-run > span:first-child > strong:first-child')).toHaveText('Regression after TC-E2E-001')
  await expect(legacyRunTile.locator('.regression-run-source-scenario')).toContainText('Reject invalid credentials')
  await legacyRunTile.getByRole('button').first().click()
  const legacyRunDialog = page.getByRole('dialog', { name: 'Regression run Regression after TC-E2E-001' })
  await expect(legacyRunDialog.locator('.regression-run-source-scenario-full')).toContainText('Reject invalid credentials')
  await legacyRunDialog.getByRole('button', { name: 'Close regression run' }).click()

  const deleteComparisonButton = comparisonTile.getByRole('button', { name: 'Delete regression run E2E comparison run' })
  await deleteComparisonButton.click()
  const deleteConfirmation = page.getByRole('dialog', { name: 'Delete regression run?' })
  await expect(deleteConfirmation).toBeVisible()
  await page.locator('.delete-confirmation-backdrop').click({ position: { x: 10, y: 10 } })
  await expect(deleteConfirmation).toBeVisible()
  await deleteConfirmation.getByRole('button', { name: 'Cancel' }).click()
  await expect(deleteConfirmation).toBeHidden()

  await deleteComparisonButton.click()
  await page.getByRole('dialog', { name: 'Delete regression run?' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(comparisonTile).toHaveCount(0)
})

test('Pass feedback appears only after the result is saved', async ({ page, request }) => {
  const project = await createProject(request, await getApiToken(request, adminCredentials))

  await signIn(page, adminCredentials)
  await selectProjectOnTestBoard(page, project.id)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Blocked test cases: 1/ }).click()
  const blockedDialog = page.getByRole('dialog', { name: 'Blocked test cases' })
  await blockedDialog.getByRole('button', { name: 'Open case' }).click()

  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-003' })
  await detailDrawer.getByLabel('Phase 1 result').selectOption('Pass')
  await expect(page.locator('.execution-feedback-global')).toHaveCount(0)
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  const passFeedback = page.locator('.execution-feedback-global')
  await expect(passFeedback).toContainText('Pass saved!')
  await expect(passFeedback).toHaveClass(/execution-feedback-centered/)
  await expect(page.locator('.execution-feedback-sparkles i')).toHaveCount(6)
  const passFeedbackPosition = await passFeedback.evaluate((toast) => {
    const bounds = toast.getBoundingClientRect()
    return {
      centerX: bounds.left + bounds.width / 2,
      centerY: bounds.top + bounds.height / 2,
      viewportCenterX: window.innerWidth / 2,
      viewportCenterY: window.innerHeight / 2,
      fontSize: Number.parseFloat(getComputedStyle(toast).fontSize),
    }
  })
  expect(Math.abs(passFeedbackPosition.centerX - passFeedbackPosition.viewportCenterX)).toBeLessThan(2)
  expect(Math.abs(passFeedbackPosition.centerY - passFeedbackPosition.viewportCenterY)).toBeLessThan(2)
  expect(passFeedbackPosition.fontSize).toBeGreaterThan(20)
})

test('Fail feedback appears only after required remarks and result are saved', async ({ page, request }) => {
  const project = await createProject(request, await getApiToken(request, adminCredentials))

  await signIn(page, adminCredentials)
  await selectProjectOnTestBoard(page, project.id)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Blocked test cases: 1/ }).click()
  const blockedDialog = page.getByRole('dialog', { name: 'Blocked test cases' })
  await blockedDialog.getByRole('button', { name: 'Open case' }).click()

  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-003' })
  await detailDrawer.getByLabel('Phase 1 result').selectOption('Fail')
  await expect(page.locator('.execution-feedback-global')).toHaveCount(0)
  await detailDrawer.getByRole('textbox', { name: /Remarks/ }).fill('Expected behavior did not occur.')
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  const failFeedback = page.locator('.execution-feedback-global')
  await expect(failFeedback).toContainText('Fail saved — needs attention.')
  await expect(failFeedback).toHaveClass(/status-fail/)
  await expect(failFeedback).toHaveClass(/execution-feedback-centered/)
})

test('Blocked and Not Run feedback appear centrally only after their results are saved', async ({ page, request }) => {
  const project = await createProject(request, await getApiToken(request, adminCredentials))

  await signIn(page, adminCredentials)
  await selectProjectOnTestBoard(page, project.id)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Blocked test cases: 1/ }).click()
  const blockedDialog = page.getByRole('dialog', { name: 'Blocked test cases' })
  await blockedDialog.getByRole('button', { name: 'Open case' }).click()

  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-003' })
  await detailDrawer.getByLabel('Phase 1 result').selectOption('Not Run')
  await expect(page.locator('.execution-feedback-global')).toHaveCount(0)
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  const notRunFeedback = page.locator('.execution-feedback-global')
  await expect(notRunFeedback).toContainText('Not Run saved.')
  await expect(notRunFeedback).toHaveClass(/status-not-run/)
  await expect(notRunFeedback).toHaveClass(/execution-feedback-centered/)

  await detailDrawer.getByLabel('Phase 1 result').selectOption('Blocked')
  await detailDrawer.getByRole('textbox', { name: /Remarks/ }).fill('Waiting on a required dependency.')
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  const blockedFeedback = page.locator('.execution-feedback-global')
  await expect(blockedFeedback).toContainText('Blocked saved — needs attention.')
  await expect(blockedFeedback).toHaveClass(/status-blocked/)
  await expect(blockedFeedback).toHaveClass(/execution-feedback-centered/)
})

test('creating a GitLab issue does not save an unsaved failure result', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  project.gitLabProjectUrl = 'https://gitlab.example/group/project'
  const fixtureUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(fixtureUpdate.ok(), 'GitLab project URL should be saved for the fixture').toBeTruthy()

  await signIn(page, adminCredentials)
  await selectProjectOnTestBoard(page, project.id)
  await page.getByLabel('Filter project overview by test phase').selectOption('Phase 1')
  await page.getByRole('button', { name: /View Phase 1 Pass test cases: 1/ }).click()
  await page.getByRole('dialog', { name: 'Pass test cases' }).getByRole('button', { name: 'Open case' }).click()
  const detailDrawer = page.getByRole('dialog', { name: 'TC-E2E-002' })
  await detailDrawer.getByLabel('Phase 1 result').selectOption('Fail')
  await detailDrawer.getByRole('textbox', { name: /Remarks/ }).fill('The dashboard did not open.')
  await page.context().route('https://gitlab.example/**', (route) => route.fulfill({
    contentType: 'text/html',
    body: '<html><body>GitLab issue form</body></html>',
  }))
  const createIssueButton = detailDrawer.getByRole('button', { name: 'Create GitLab issue' })
  await expect(createIssueButton).toBeEnabled()
  const [issuePage] = await Promise.all([
    page.waitForEvent('popup'),
    createIssueButton.click(),
  ])
  await expect(issuePage).toHaveURL(/gitlab\.example\/group\/project\/-\/issues\/new/)
  const issueDescription = new URL(issuePage.url()).searchParams.get('issue[description]')
  expect(issueDescription).toContain('| Steps to reproduce | Actual result | Expected result |')
  expect(issueDescription).toContain('| 1. Enter valid credentials.<br>2. Submit the form. | The dashboard did not open. | 1. The dashboard opens. |')
  expect(issueDescription).not.toContain('| Project |')
  await expect(detailDrawer.getByRole('button', { name: 'Update result' })).toBeEnabled()

  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.modules[0]?.subModules[0]?.requirements[0]?.testCases[1]?.phaseResults?.['Phase 1']?.Staging?.status
  }).toBe('Pass')

  await detailDrawer.getByLabel('GitLab issue URL').fill('https://gitlab.example/group/project/-/issues/42')
  await detailDrawer.getByRole('button', { name: 'Update result' }).click()
  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    const testCase = savedProject?.modules[0]?.subModules[0]?.requirements[0]?.testCases[1]
    return {
      status: testCase?.phaseResults?.['Phase 1']?.Staging?.status,
      bugLink: testCase?.phaseResults?.['Phase 1']?.Staging?.bugIdLink,
    }
  }).toEqual({ status: 'Fail', bugLink: 'https://gitlab.example/group/project/-/issues/42' })
  await issuePage.close()
})

test('single test-case deletion hides row counts, saves, and closes the editor', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  project.modules[0].subModules[0].requirements[0].testCases = project.modules[0].subModules[0].requirements[0].testCases.map((testCase) => (
    testCase.executionEnvironment === 'Staging'
      ? { ...testCase, executionEnvironment: 'QA' }
      : testCase
  ))
  const fixtureUpdate = await request.put(`/api/projects/${project.id}`, {
    ...authorizedRequest(adminToken),
    data: project,
  })
  expect(fixtureUpdate.ok(), 'Test fixture should use valid execution environments').toBeTruthy()

  await signIn(page, adminCredentials)
  await page.getByRole('button', { name: 'Test Board', exact: true }).click()
  await page.getByRole('button', { name: 'Show projects under Test Board' }).click()
  await page.getByRole('button', { name: project.name, exact: true }).click()
  await openTeamABoard(page)
  const workspaceTabs = page.getByRole('navigation', { name: `${project.name} workspace` })
  await workspaceTabs.getByRole('button', { name: 'Internal Test Cases' }).click()
  await expect(page.locator('.project-shell .content-panel')).toHaveCSS('zoom', '1')
  await page.getByRole('button', { name: 'Edit TC' }).click()

  const removedTestCaseId = await page.locator('.testcase-editor-table tbody tr').first().locator('.edit-grid-id').innerText()
  await page.getByRole('button', { name: 'Remove row 1', exact: true }).click()
  const confirmation = page.getByRole('alertdialog', { name: 'Please confirm' })
  await expect(confirmation).toContainText('Save your changes to delete it.')
  await expect(confirmation).not.toContainText(/\d+ test cases/)
  await expect(confirmation).not.toContainText(removedTestCaseId)
  await confirmation.getByRole('button', { name: 'Remove', exact: true }).click()
  await expect(page.locator('.bulk-change-count')).toHaveCount(0)
  await page.getByRole('button', { name: 'Delete & Save', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Bulk edit change preview' })).toHaveCount(0)
  await expect(page.locator('.testcase-editor-backdrop')).toHaveCount(0)

  await expect.poll(async () => {
    const response = await request.get('/api/projects', authorizedRequest(adminToken))
    const projects = await response.json()
    const savedProject = projects.find((item) => item.id === project.id)
    return savedProject?.modules[0]?.subModules[0]?.requirements[0]?.testCases
      .some((testCase) => testCase.id === removedTestCaseId)
  }).toBe(false)
})

test('automation file creation keeps Create file disabled until required fields are filled', async ({ page, request }) => {
  await createProject(request, await getApiToken(request, adminCredentials))
  await signIn(page, adminCredentials)
  await goToAutomationLibrary(page)

  await page.getByRole('button', { name: 'Create file' }).click()
  const dialog = page.getByRole('dialog', { name: 'Create file' })
  const createButton = dialog.getByRole('button', { name: 'Create file', exact: true })
  await expect(createButton).toBeDisabled()

  for (const field of ['File name', 'Purpose', 'Target module / screen', 'Prerequisites', 'Supported environments']) {
    await expect(dialog.locator('label').filter({ hasText: field })).toContainText('*')
  }

  await dialog.getByLabel('File name').fill('required-fields.spec.js')
  await dialog.getByLabel('Purpose').fill('Verify required fields.')
  await dialog.getByLabel('Target module / screen').fill('Automation repository')
  await dialog.getByLabel('Prerequisites').fill('None')
  await expect(createButton).toBeDisabled()
  await dialog.getByLabel('Supported environments').fill('QA')
  await expect(createButton).toBeEnabled()
})

test('QA can submit an automation file and Admin can approve it', async ({ page, request }) => {
  const adminToken = await getApiToken(request, adminCredentials)
  const project = await createProject(request, adminToken)
  const qaCredentials = await createQaUser(request, adminToken)
  const qaToken = await getApiToken(request, qaCredentials)
  const codeContent = Array.from({ length: 80 }, (_, index) => (
    `export const check${index} = () => ${index}`
  )).join('\n')
  const createFileResponse = await request.post(`/api/projects/${project.id}/automation-repository/entries`, {
    ...authorizedRequest(qaToken),
    data: {
      name: 'e2e-check.js',
      type: 'file',
      content: codeContent,
      language: 'JavaScript',
      purpose: 'Verify the automation review workflow.',
      target: 'Test Tracker',
      prerequisites: 'None',
      supportedEnvironments: 'QA',
    },
  })
  expect(createFileResponse.ok(), 'QA should be able to create a Draft file').toBeTruthy()
  const { entry, version } = await createFileResponse.json()

  const qaApprovalResponse = await request.post(`/api/automation-repository/versions/${version.id}/review`, {
    ...authorizedRequest(qaToken),
    data: { decision: 'approve', comment: 'QA cannot approve submissions.' },
  })
  expect(qaApprovalResponse.status()).toBe(403)

  await signIn(page, qaCredentials)
  await goToAutomationLibrary(page)
  await page.getByRole('button', { name: 'e2e-check.js Draft' }).click()
  await page.getByRole('button', { name: 'Edit e2e-check.js' }).click()
  const codeScroller = page.locator('.automation-repo-editor .cm-scroller')
  await expect.poll(() => codeScroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBeTruthy()
  await codeScroller.evaluate((element) => { element.scrollTop = element.scrollHeight })
  expect(await codeScroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0)
  await page.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.getByRole('button', { name: 'Submit for review' }).click()
  await expect(page.getByText('In Review · v1')).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await signIn(page, adminCredentials)
  await goToAutomationLibrary(page)
  await page.getByRole('button', { name: 'e2e-check.js In Review' }).click()
  const repositoryEditor = page.getByRole('region', { name: 'Repository editor' })
  await expect(repositoryEditor).toHaveCSS('overflow-y', 'scroll')
  expect(await repositoryEditor.evaluate((element) => element.scrollHeight > element.clientHeight)).toBeTruthy()
  await expect.poll(() => codeScroller.evaluate((element) => element.scrollHeight > element.clientHeight)).toBeTruthy()
  await page.getByLabel('Review comment').fill('Approved by Admin in the E2E workflow.')
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(page.getByText('Approved · v1')).toBeVisible()

  const projectResponse = await request.get('/api/projects', authorizedRequest(adminToken))
  const projects = await projectResponse.json()
  expect(projects.find((item) => item.id === project.id)).toBeTruthy()
  expect(entry.type).toBe('file')

  const deleteFileButton = page.getByRole('button', { name: 'Delete file e2e-check.js' })
  await expect(deleteFileButton).toBeVisible()
  await deleteFileButton.click()
  const deleteDialog = page.getByRole('dialog', { name: 'Delete file?' })
  await expect(deleteDialog).toContainText('Permanently delete file "e2e-check.js"?')
  await page.locator('.automation-repo-dialog-backdrop').last().click({ position: { x: 10, y: 10 } })
  await expect(deleteDialog).toBeVisible()
  await deleteDialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(deleteDialog).toBeHidden()

  await deleteFileButton.click()
  await page.getByRole('dialog', { name: 'Delete file?' }).getByRole('button', { name: 'Delete', exact: true }).click()
  await expect(page.locator('.automation-library-notice')).toContainText('Deleted file: e2e-check.js.')
})
