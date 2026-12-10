const normalizeScenario = (value) => String(value ?? '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim()

const scenarioSimilarity = (left, right) => {
  const leftTokens = new Set(normalizeScenario(left).split(/\s+/).filter((token) => token.length > 2))
  const rightTokens = new Set(normalizeScenario(right).split(/\s+/).filter((token) => token.length > 2))
  if (!leftTokens.size || !rightTokens.size) return 0
  const intersectionSize = [...leftTokens].filter((token) => rightTokens.has(token)).length
  return intersectionSize / new Set([...leftTokens, ...rightTokens]).size
}

export const getDuplicateScenarioWarnings = (candidates, existingCases) => {
  const warnings = []
  candidates.forEach((candidate, candidateIndex) => {
    const scenario = String(candidate.testScenario ?? '').trim()
    if (scenario.length < 8) return
    const matches = existingCases.flatMap((existing) => {
      if (candidate.testCaseId && candidate.testCaseId === existing.testCaseId) return []
      const score = scenarioSimilarity(scenario, existing.testScenario)
      return score >= 0.8 ? [{ id: existing.testCaseId, score }] : []
    })
    if (matches.length) {
      warnings.push({
        candidateIndex,
        matches: matches.map(({ id }) => id).filter(Boolean),
        source: 'existing',
      })
    }

    candidates.slice(0, candidateIndex).forEach((previous, previousIndex) => {
      if (scenarioSimilarity(scenario, previous.testScenario) < 0.8) return
      warnings.push({
        candidateIndex,
        matches: [`Row ${previousIndex + 1}`],
        source: 'import',
      })
    })
  })
  return warnings
}

export const getDuplicateRequirementWarnings = (candidate, existingRequirements) => {
  const candidateText = `${candidate.title ?? ''} ${candidate.description ?? ''}`.trim()
  if (candidateText.length < 8) return []
  return existingRequirements.flatMap((requirement) => {
    const text = `${requirement.title ?? ''} ${requirement.description ?? ''}`.trim()
    const score = scenarioSimilarity(candidateText, text)
    if (score < 0.8) return []
    return [{
      id: requirement.id,
      title: requirement.title || requirement.description || requirement.id,
    }]
  })
}

export const getExecutionTrend = (testCases, phase = 'all') => {
  const byDay = new Map()
  testCases.forEach((testCase) => {
    ;(Array.isArray(testCase.executionHistory) ? testCase.executionHistory : []).forEach((entry) => {
      const entryPhase = entry.phase || (String(entry.field ?? '').startsWith('Phase ') ? entry.field : '')
      const status = String(entry.status ?? entry.value ?? '')
      const timestamp = entry.executedOn || entry.updatedOn
      if (!timestamp || !['Pass', 'Fail', 'Blocked'].includes(status)) return
      if (phase !== 'all' && entryPhase !== phase) return
      const date = String(timestamp).slice(0, 10)
      const counts = byDay.get(date) ?? { date, Pass: 0, Fail: 0, Blocked: 0 }
      counts[status] += 1
      byDay.set(date, counts)
    })
  })
  return [...byDay.values()].sort((left, right) => left.date.localeCompare(right.date))
}
