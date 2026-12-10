const boardDataFields = ['modules', 'uatTestCases', 'regressionRuns', 'testCycles']

export const getTeamBoardName = (index) => {
  let value = index + 1
  let name = ''
  while (value > 0) {
    value -= 1
    name = String.fromCharCode(65 + (value % 26)) + name
    value = Math.floor(value / 26)
  }
  return `Team ${name}`
}

const emptyModulesForProject = (project, boardId) => {
  if (project?.workflowTemplate !== 'flat') return []

  const moduleId = `${boardId}-flat-container`
  const subModuleId = `${boardId}-flat-collection`
  return [{
    id: moduleId,
    name: 'All Test Cases',
    availableToTest: true,
    flatContainer: true,
    subModules: [{
      id: subModuleId,
      name: 'All Test Cases',
      availableToTest: true,
      requirements: [{
        id: 'FR-FLAT-01',
        title: 'Flat test case collection',
        description: 'Test cases in this project',
        testCases: [],
      }],
    }],
  }]
}

const getBoardData = (project) => ({
  modules: project?.modules ?? [],
  ...(Array.isArray(project?.uatTestCases) ? { uatTestCases: project.uatTestCases } : {}),
  regressionRuns: project?.regressionRuns ?? [],
  testCycles: project?.testCycles ?? [],
})

const normalizeBoard = (project, board, index) => {
  const boardRecord = board && typeof board === 'object' && !Array.isArray(board) ? board : {}
  const boardId = String(boardRecord.id ?? `${project.id}-board-${index + 1}`)
  return {
    ...boardRecord,
    id: boardId,
    name: String(boardRecord.name ?? getTeamBoardName(index)),
    revision: Number.isInteger(boardRecord.revision) ? boardRecord.revision : 1,
    ...Object.fromEntries(boardDataFields
      .filter((field) => field !== 'uatTestCases' || Object.hasOwn(boardRecord, field))
      .map((field) => [
      field,
      Array.isArray(boardRecord[field]) ? boardRecord[field] : field === 'modules'
        ? emptyModulesForProject(project, boardId)
        : [],
      ])),
  }
}

export const getProjectBoards = (project) => {
  if (Array.isArray(project?.boards) && project.boards.length) {
    return project.boards.map((board, index) => normalizeBoard(project, board, index))
  }

  const teamABoardId = `${project?.id ?? 'project'}-team-a`
  const teamBBoardId = `${project?.id ?? 'project'}-team-b`
  return [
    normalizeBoard(project, {
      id: teamABoardId,
      name: 'Team A',
      ...getBoardData(project),
    }, 0),
    normalizeBoard(project, {
      id: teamBBoardId,
      name: 'Team B',
      ...getBoardData({ ...project, modules: emptyModulesForProject(project, teamBBoardId), uatTestCases: [], regressionRuns: [], testCycles: [] }),
    }, 1),
  ]
}

export const getProjectBoard = (project, boardId) => (
  getProjectBoards(project).find((board) => board.id === boardId) ?? null
)

export const getProjectForBoard = (project, boardId) => {
  const board = getProjectBoard(project, boardId)
  if (!project || !board) return project
  return {
    ...project,
    ...Object.fromEntries(boardDataFields.map((field) => [field, board[field]])),
    boards: getProjectBoards(project),
    activeBoardId: board.id,
    activeBoardName: board.name,
    activeBoardRevision: board.revision,
  }
}

export const saveActiveBoardToProject = (project) => {
  if (!project?.activeBoardId) return project

  const boards = getProjectBoards(project).map((board) => (
    board.id === project.activeBoardId
      ? {
        ...board,
        ...Object.fromEntries(boardDataFields.map((field) => [field, project[field] ?? board[field]])),
      }
      : board
  ))
  const {
    activeBoardId: _activeBoardId,
    activeBoardName: _activeBoardName,
    activeBoardRevision: _activeBoardRevision,
    ...savedProject
  } = project
  const defaultBoard = boards[0]
  return {
    ...savedProject,
    ...Object.fromEntries(boardDataFields.map((field) => [field, defaultBoard?.[field] ?? savedProject[field]])),
    boards,
  }
}

export const mergeProjectBoard = (project, boardId, boardProject, revision) => {
  const boards = getProjectBoards(project).map((board) => (
    board.id === boardId
      ? {
        ...board,
        ...Object.fromEntries(boardDataFields.map((field) => [field, boardProject[field] ?? board[field]])),
        revision: Number.isInteger(revision) ? revision : board.revision,
      }
      : board
  ))
  const defaultBoard = boards[0]
  return {
    ...project,
    ...Object.fromEntries(boardDataFields.map((field) => [field, defaultBoard?.[field] ?? project[field]])),
    boards,
  }
}

export const createProjectBoard = (project, id, name) => ({
  id,
  name: name.trim(),
  revision: 1,
  memberUserIds: [],
  viewerUserIds: [],
  modules: emptyModulesForProject(project, id),
  uatTestCases: [],
  regressionRuns: [],
  testCycles: [],
})
