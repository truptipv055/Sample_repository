export const matchesSearchQuery = (text, query) => {
  const searchTerms = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!searchTerms.length) return true

  const searchableText = String(text ?? '').toLowerCase().replace(/\s+/g, ' ')
  return searchTerms.every((term) => searchableText.includes(term))
}
