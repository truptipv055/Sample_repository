const metadataFields = new Set(['features', 'roles', 'testPlatform'])

export const appendTestCaseMetadataOptions = (project, field, values) => {
  if (!project || !metadataFields.has(field)) return project

  const metadataOptions = project.testCaseMetadataOptions ?? {}
  const currentOptions = Array.isArray(metadataOptions[field]) ? metadataOptions[field] : []
  const nextOptions = [...currentOptions]
  const seen = new Set(currentOptions.map((current) => String(current).trim().toLowerCase()))
  const additions = Array.isArray(values) ? values : [values]
  additions.forEach((value) => {
    const option = String(value ?? '').trim()
    if (!option || seen.has(option.toLowerCase())) return
    seen.add(option.toLowerCase())
    nextOptions.push(option)
  })
  if (nextOptions.length === currentOptions.length) return project

  return {
    ...project,
    testCaseMetadataOptions: {
      ...metadataOptions,
      [field]: nextOptions,
    },
  }
}
