import { useCallback, useEffect, useMemo, useState } from 'react'
import SaveStateIndicator from './SaveStateIndicator'
import './automation-library.css'

const categories = [
  'Login',
  'Navigation',
  'Add / Create',
  'Delete',
  'Notifications',
  'Filter',
  'Search',
  'Sort',
  'Other',
]

const categoryDescriptions = {
  Login: 'Sign-in and session actions',
  Navigation: 'Moving between pages and views',
  'Add / Create': 'Creating and adding items',
  Delete: 'Removing items safely',
  Notifications: 'Checking alerts and messages',
  Filter: 'Narrowing visible records',
  Search: 'Finding records and values',
  Sort: 'Ordering lists and tables',
  Other: 'Other reusable workflows',
}

const emptyForm = {
  title: '',
  category: 'Login',
  description: '',
  language: 'JavaScript',
  code: '',
  usageExample: '',
}

const getResponsePayload = async (response) => {
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || `Request failed (HTTP ${response.status}).`)
  return payload
}

const formatDate = (value) => value
  ? new Date(value).toLocaleString()
  : ''

function AutomationLibrary({ apiFetch, user }) {
  const [versions, setVersions] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [selectedCategory, setSelectedCategory] = useState('')
  const [statusFilter, setStatusFilter] = useState('All statuses')
  const [form, setForm] = useState(emptyForm)
  const [savedForm, setSavedForm] = useState(emptyForm)
  const [lastSavedAt, setLastSavedAt] = useState('')
  const [editingVersionId, setEditingVersionId] = useState('')
  const [isEditorOpen, setIsEditorOpen] = useState(false)
  const [reviewComments, setReviewComments] = useState({})
  const [eventsByVersion, setEventsByVersion] = useState({})
  const [selectedVersionId, setSelectedVersionId] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const [loadingHistoryId, setLoadingHistoryId] = useState('')
  const canEdit = user.role === 'admin' || user.role === 'qa_engineer'

  const loadVersions = useCallback(async () => {
    try {
      const response = await apiFetch('/api/automation-library')
      setVersions(await getResponsePayload(response))
    } catch (requestError) {
      setError(requestError.message || 'Automation library could not be loaded.')
    }
  }, [apiFetch])

  useEffect(() => {
    void loadVersions()
  }, [loadVersions])

  const latestVersionByScript = useMemo(() => {
    const latest = new Map()
    for (const version of versions || []) {
      const current = latest.get(version.scriptId)
      if (!current || version.versionNumber > current.versionNumber) latest.set(version.scriptId, version)
    }
    return latest
  }, [versions])

  const categoryCounts = useMemo(() => {
    const counts = Object.fromEntries(categories.map((category) => [category, 0]))
    for (const version of latestVersionByScript.values()) {
      if (Object.hasOwn(counts, version.category)) counts[version.category] += 1
    }
    return counts
  }, [latestVersionByScript])

  const visibleVersions = useMemo(() => {
    const query = search.trim().toLocaleLowerCase()
    return (versions || []).filter((version) => {
      if (version.category !== selectedCategory) return false
      if (statusFilter !== 'All statuses' && version.status !== statusFilter) return false
      if (!query) return true
      return [
        version.title,
        version.category,
        version.description,
        version.code,
        version.usageExample,
        version.createdByName,
        version.status,
      ].some((value) => String(value || '').toLocaleLowerCase().includes(query))
    })
  }, [versions, search, selectedCategory, statusFilter])
  const selectedVersion = versions?.find((version) => version.id === selectedVersionId) || null
  const formIsDirty = JSON.stringify(form) !== JSON.stringify(savedForm)
  const formSaveState = busy
    ? 'saving'
    : formIsDirty
      ? 'unsaved'
      : error
        ? 'error'
        : lastSavedAt ? 'saved' : 'idle'

  const resetForm = () => {
    setForm(emptyForm)
    setSavedForm(emptyForm)
    setLastSavedAt('')
    setEditingVersionId('')
    setIsEditorOpen(false)
  }

  const editDraft = (version) => {
    setSelectedVersionId('')
    setShowHistory(false)
    const draftForm = {
      title: version.title,
      category: version.category,
      description: version.description,
      language: version.language,
      code: version.code,
      usageExample: version.usageExample,
    }
    setForm(draftForm)
    setSavedForm(draftForm)
    setLastSavedAt(version.updatedAt || version.createdAt || '')
    setEditingVersionId(version.id)
    setIsEditorOpen(true)
    setNotice('')
    setError('')
  }

  const openCreateAction = (category = 'Login') => {
    resetForm()
    const draftForm = { ...emptyForm, category }
    setForm(draftForm)
    setSavedForm(draftForm)
    setNotice('')
    setError('')
    setIsEditorOpen(true)
  }

  const saveDraft = async (event) => {
    event.preventDefault()
    const submittedForm = { ...form }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        editingVersionId
          ? `/api/automation-library/versions/${editingVersionId}`
          : '/api/automation-library',
        {
          method: editingVersionId ? 'PUT' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(submittedForm),
        },
      )
      const saved = await getResponsePayload(response)
      setEditingVersionId(saved.id)
      setSavedForm(submittedForm)
      setLastSavedAt(saved.updatedAt || new Date().toISOString())
      setSelectedCategory(saved.category)
      setSearch('')
      setNotice(`Draft v${saved.versionNumber} saved. Submit it for review when it is ready.`)
      await loadVersions()
    } catch (requestError) {
      setError(requestError.message || 'Draft could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  const submitDraft = async () => {
    if (!editingVersionId) return
    const submittedForm = { ...form }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const saveResponse = await apiFetch(`/api/automation-library/versions/${editingVersionId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(submittedForm),
      })
      const saved = await getResponsePayload(saveResponse)
      setSavedForm(submittedForm)
      setLastSavedAt(saved.updatedAt || new Date().toISOString())
      setSelectedCategory(saved.category)
      setSearch('')
      const submitResponse = await apiFetch(`/api/automation-library/versions/${saved.id}/submit`, {
        method: 'POST',
      })
      await getResponsePayload(submitResponse)
      setNotice(`Draft v${saved.versionNumber} submitted for Admin review.`)
      resetForm()
      await loadVersions()
    } catch (requestError) {
      setError(requestError.message || 'The draft could not be submitted for review.')
    } finally {
      setBusy(false)
    }
  }

  const runVersionAction = async (url, method, body, successMessage) => {
    const eventVersionId = selectedVersionId && url.includes(selectedVersionId) ? selectedVersionId : ''
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      await getResponsePayload(response)
      setNotice(successMessage)
      if (editingVersionId && url.includes(editingVersionId)) resetForm()
      await loadVersions()
      if (eventVersionId) await loadVersionHistory(eventVersionId, true)
    } catch (requestError) {
      setError(requestError.message || 'The automation action could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  const startNewVersion = async (version) => {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/automation-library/${version.scriptId}/versions`, {
        method: 'POST',
      })
      const draft = await getResponsePayload(response)
      editDraft(draft)
      setNotice(`Draft v${draft.versionNumber} created from the previous version.`)
      await loadVersions()
    } catch (requestError) {
      setError(requestError.message || 'A new version could not be created.')
    } finally {
      setBusy(false)
    }
  }

  const copyCode = async (version) => {
    try {
      await navigator.clipboard.writeText(version.code)
      setNotice(`Approved v${version.versionNumber} code copied to the clipboard.`)
      setError('')
    } catch (copyError) {
      setError(copyError.message || 'Clipboard access failed. Select and copy the code manually.')
      setNotice('')
    }
  }

  const loadVersionHistory = async (versionId, refresh = false) => {
    if (!refresh && (eventsByVersion[versionId] || loadingHistoryId === versionId)) return
    setLoadingHistoryId(versionId)
    try {
      const response = await apiFetch(`/api/automation-library/versions/${versionId}/events`)
      const events = await getResponsePayload(response)
      setEventsByVersion((current) => ({ ...current, [versionId]: events }))
    } catch (requestError) {
      setError(requestError.message || 'Version history could not be loaded.')
    } finally {
      setLoadingHistoryId('')
    }
  }

  const openVersionDetails = (version) => {
    setSelectedVersionId(version.id)
    setShowHistory(false)
    setError('')
    setNotice('')
    void loadVersionHistory(version.id)
  }

  const toggleHistory = () => {
    const shouldShow = !showHistory
    setShowHistory(shouldShow)
    if (shouldShow && selectedVersion && !eventsByVersion[selectedVersion.id]) {
      void loadVersionHistory(selectedVersion.id)
    }
  }

  const closeVersionDetails = () => {
    setSelectedVersionId('')
    setShowHistory(false)
  }

  const selectedVersionEvents = selectedVersion ? eventsByVersion[selectedVersion.id] || [] : []
  const canEditSelectedDraft = selectedVersion?.status === 'Draft'
    && (selectedVersion.createdById === user.id || user.role === 'admin')
  const canCreateSelectedVersion = selectedVersion
    && canEdit
    && latestVersionByScript.get(selectedVersion.scriptId)?.id === selectedVersion.id
    && ['Approved', 'Deprecated'].includes(selectedVersion.status)

  return (
    <section className="automation-library-view">
      <div className="automation-library-toolbar">
        {canEdit && (
          <button type="button" className="primary-button" onClick={() => openCreateAction(selectedCategory || 'Login')}>
            Add
          </button>
        )}
      </div>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="automation-library-notice" role="status">{notice}</p>}

      <div className="automation-category-grid" role="group" aria-label="Automation action categories">
        {categories.map((category) => (
          <button
            type="button"
            className={`automation-category-card${selectedCategory === category ? ' active' : ''}`}
            aria-pressed={selectedCategory === category}
            key={category}
            onClick={() => {
              setSelectedCategory((current) => current === category ? '' : category)
              setSearch('')
              setStatusFilter('All statuses')
            }}
          >
            <span className="automation-category-card-title">{category}</span>
            <span className="automation-category-card-description">{categoryDescriptions[category]}</span>
            <span className="automation-category-card-count">{categoryCounts[category] || 0}</span>
          </button>
        ))}
      </div>

      {isEditorOpen && canEdit && (
        <div className="automation-dialog-backdrop">
          <section
            className="automation-editor-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="automation-editor-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape' && !busy) resetForm()
            }}
          >
            <form onSubmit={saveDraft}>
              <div className="automation-dialog-header">
                <div>
                  <h2 id="automation-editor-title">{editingVersionId ? 'Edit reusable action' : 'Create reusable action'}</h2>
                  <p>QA Engineers submit drafts; Admins review and approve them.</p>
                </div>
                <button type="button" className="automation-dialog-close" aria-label="Close editor" disabled={busy} onClick={resetForm}>×</button>
              </div>
              {error && <p className="form-error" role="alert">{error}</p>}
              {notice && <p className="automation-library-notice" role="status">{notice}</p>}
              <div className="automation-editor-fields">
                <label>
                  Action name
                  <input
                    required
                    maxLength={120}
                    autoFocus
                    value={form.title}
                    onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))}
                    placeholder="Example: Search a list by keyword"
                  />
                </label>
                <label>
                  Category
                  <select value={form.category} onChange={(event) => setForm((current) => ({ ...current, category: event.target.value }))}>
                    {categories.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </label>
                <label>
                  Language
                  <select value={form.language} onChange={(event) => setForm((current) => ({ ...current, language: event.target.value }))}>
                    <option>JavaScript</option>
                    <option>TypeScript</option>
                  </select>
                </label>
                <label className="automation-editor-wide">
                  Purpose and prerequisites
                  <textarea
                    rows={3}
                    maxLength={2000}
                    value={form.description}
                    onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))}
                    placeholder="What does this action cover? Note any required page state or test data."
                  />
                </label>
                <label className="automation-editor-wide">
                  Playwright code
                  <textarea
                    required
                    rows={12}
                    maxLength={50000}
                    className="automation-code-input"
                    spellCheck="false"
                    value={form.code}
                    onChange={(event) => setForm((current) => ({ ...current, code: event.target.value }))}
                    placeholder="Paste the reusable JavaScript or TypeScript action here."
                  />
                </label>
                <label className="automation-editor-wide">
                  Example usage
                  <textarea
                    rows={3}
                    maxLength={10000}
                    className="automation-code-input"
                    spellCheck="false"
                    value={form.usageExample}
                    onChange={(event) => setForm((current) => ({ ...current, usageExample: event.target.value }))}
                    placeholder="Show how another test should call or configure this action."
                  />
                </label>
              </div>
              <div className="automation-editor-actions">
                <SaveStateIndicator status={formSaveState} savedAt={lastSavedAt} />
                <button type="submit" className="primary-button" disabled={busy || !formIsDirty}>
                  {busy ? 'Saving…' : 'Save draft'}
                </button>
                {editingVersionId && (
                  <button type="button" className="secondary-button" disabled={busy} onClick={() => void submitDraft()}>
                    Submit for review
                  </button>
                )}
                <button type="button" className="secondary-button" disabled={busy} onClick={resetForm}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {selectedCategory && (
        <section className="automation-browser" aria-label={`${selectedCategory} automation actions`}>
          <div className="automation-browser-header">
            <div className="automation-browser-title">
              <button type="button" className="automation-back-button" onClick={() => setSelectedCategory('')}>
                All categories
              </button>
              <h2>{selectedCategory}</h2>
              <span className="panel-context">
                {visibleVersions.length} version{visibleVersions.length === 1 ? '' : 's'}
              </span>
              {canEdit && (
                <button type="button" className="primary-button small" onClick={() => openCreateAction(selectedCategory)}>
                  Add action to {selectedCategory}
                </button>
              )}
            </div>
            <div className="automation-filters">
              <input
                type="search"
                aria-label="Search automation actions"
                placeholder="Search actions"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              {user.role !== 'viewer' && (
                <select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option>All statuses</option>
                  <option>Draft</option>
                  <option>In Review</option>
                  <option>Approved</option>
                  <option>Deprecated</option>
                </select>
              )}
            </div>
          </div>

          {versions === null ? (
            <div className="automation-empty-state">
              <p role={error ? 'alert' : 'status'}>
                {error ? 'Automation actions could not be loaded. Check the message above and try again.' : 'Loading automation actions…'}
              </p>
              {error && <button type="button" className="secondary-button small" onClick={() => {
                setError('')
                void loadVersions()
              }}>Retry</button>}
            </div>
          ) : visibleVersions.length === 0 ? (
            <p className="automation-empty-state">
              {categoryCounts[selectedCategory] ? 'No actions match these filters.' : 'No actions are available in this category yet.'}
            </p>
          ) : (
            <div className="automation-card-list">
            {visibleVersions.map((version) => (
              <article className="automation-card" key={version.id}>
                <button
                  type="button"
                  className="automation-card-open"
                  aria-label={`Open ${version.title}, ${version.status}, version ${version.versionNumber}`}
                  onClick={() => openVersionDetails(version)}
                >
                  <span className="automation-card-open-heading">
                    <strong>{version.title}</strong>
                    <span className={`automation-status status-${version.status.toLowerCase().replace(/\s+/g, '-')}`}>
                      {version.status}
                    </span>
                  </span>
                  <span className="automation-card-subtitle">
                    {version.category} · v{version.versionNumber} · {version.language}
                  </span>
                  {version.description && <span className="automation-card-description">{version.description}</span>}
                  <span className="automation-card-open-link">View code and history →</span>
                </button>
                {canEdit && (
                  (version.status === 'Draft' && (version.createdById === user.id || user.role === 'admin')
                    || latestVersionByScript.get(version.scriptId)?.id === version.id
                      && ['Approved', 'Deprecated'].includes(version.status)) && (
                    <div className="automation-card-actions">
                      {version.status === 'Draft' ? (
                        <button type="button" className="secondary-button small" disabled={busy} onClick={() => editDraft(version)}>
                          Edit draft
                        </button>
                      ) : (
                        <button type="button" className="secondary-button small" disabled={busy} onClick={() => void startNewVersion(version)}>
                          {version.status === 'Approved' ? 'Update code' : 'New version'}
                        </button>
                      )}
                    </div>
                  )
                )}
              </article>
            ))}
          </div>
        )}
        </section>
      )}

      {selectedVersion && (
        <div
        className="app-modal-backdrop automation-details-backdrop"
        role="presentation"
        onClick={(event) => {
          if (event.target === event.currentTarget) closeVersionDetails()
        }}
        >
        <div
          className="app-modal phase-result-modal automation-detail-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="automation-detail-title"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeVersionDetails()
          }}
        >
          <div className="app-modal-header automation-detail-header">
            <div>
              <p className="eyebrow">{selectedVersion.category.toUpperCase()} · VERSION {selectedVersion.versionNumber}</p>
              <h2 id="automation-detail-title">{selectedVersion.title}</h2>
            </div>
            <div className="automation-detail-header-actions">
              <span className={`automation-status status-${selectedVersion.status.toLowerCase().replace(/\s+/g, '-')}`}>
                {selectedVersion.status}
              </span>
              <button
                type="button"
                className="secondary-button"
                aria-pressed={showHistory}
                onClick={toggleHistory}
              >
                {eventsByVersion[selectedVersion.id]
                  ? `History (${selectedVersionEvents.length})`
                  : loadingHistoryId === selectedVersion.id
                    ? 'History…'
                    : 'History'}
              </button>
              <button type="button" className="automation-detail-close" aria-label="Close details" onClick={closeVersionDetails}>
                ×
              </button>
            </div>
          </div>

          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="automation-library-notice" role="status">{notice}</p>}

          <dl className="phase-result-details automation-detail-metadata">
            <div><dt>Status</dt><dd>{selectedVersion.status}</dd></div>
            <div><dt>Language</dt><dd>{selectedVersion.language}</dd></div>
            <div><dt>Created by</dt><dd>{selectedVersion.createdByName || selectedVersion.scriptCreatedByName}</dd></div>
            {selectedVersion.submittedByName && <div><dt>Submitted by</dt><dd>{selectedVersion.submittedByName}{selectedVersion.submittedAt ? ` · ${formatDate(selectedVersion.submittedAt)}` : ''}</dd></div>}
            {selectedVersion.reviewedByName && <div><dt>Reviewed by</dt><dd>{selectedVersion.reviewedByName}{selectedVersion.reviewedAt ? ` · ${formatDate(selectedVersion.reviewedAt)}` : ''}</dd></div>}
            {selectedVersion.approvedByName && <div><dt>Approved by</dt><dd>{selectedVersion.approvedByName}{selectedVersion.approvedAt ? ` · ${formatDate(selectedVersion.approvedAt)}` : ''}</dd></div>}
            {selectedVersion.deprecatedByName && <div><dt>Deprecated by</dt><dd>{selectedVersion.deprecatedByName}{selectedVersion.deprecatedAt ? ` · ${formatDate(selectedVersion.deprecatedAt)}` : ''}</dd></div>}
          </dl>

          {selectedVersion.description && (
            <p className="automation-detail-description">{selectedVersion.description}</p>
          )}
          <section className="automation-detail-code" aria-label="Automation code">
            <h3>Code</h3>
            <pre><code>{selectedVersion.code}</code></pre>
          </section>
          {selectedVersion.usageExample && (
            <section className="automation-detail-code" aria-label="Example usage">
              <h3>Example usage</h3>
              <pre><code>{selectedVersion.usageExample}</code></pre>
            </section>
          )}
          {selectedVersion.reviewComment && (
            <p className="automation-review-comment"><strong>Review note:</strong> {selectedVersion.reviewComment}</p>
          )}

          {showHistory && (
            <section className="phase-result-history automation-detail-history" aria-label={`History for ${selectedVersion.title}`}>
              <h4>History · {selectedVersionEvents.length} records</h4>
              {loadingHistoryId === selectedVersion.id && <p role="status">Loading history…</p>}
              {eventsByVersion[selectedVersion.id]?.length ? (
                <ol>
                  {selectedVersionEvents.map((event) => (
                    <li key={event.id}>
                      <span>{event.action}</span>
                      <span>{event.actorName} ({event.actorRole})</span>
                      <time>{formatDate(event.createdAt)}</time>
                      {event.comment && <p>{event.comment}</p>}
                    </li>
                  ))}
                </ol>
              ) : loadingHistoryId !== selectedVersion.id ? (
                <p>No history recorded.</p>
              ) : null}
            </section>
          )}

          {user.role === 'admin' && selectedVersion.status === 'In Review' && (
            <div className="automation-review-panel">
              <label>
                Review comment
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={reviewComments[selectedVersion.id] || ''}
                  onChange={(event) => setReviewComments((current) => ({ ...current, [selectedVersion.id]: event.target.value }))}
                  placeholder="Required when requesting changes"
                />
              </label>
              <div className="automation-editor-actions">
                <button
                  type="button"
                  className="primary-button"
                  disabled={busy}
                  onClick={() => void runVersionAction(
                    `/api/automation-library/versions/${selectedVersion.id}/review`,
                    'POST',
                    { decision: 'approve', comment: reviewComments[selectedVersion.id] || '' },
                    `Version ${selectedVersion.versionNumber} approved.`,
                  )}
                >
                  Approve
                </button>
                <button
                  type="button"
                  className="secondary-button"
                  disabled={busy || !(reviewComments[selectedVersion.id] || '').trim()}
                  onClick={() => void runVersionAction(
                    `/api/automation-library/versions/${selectedVersion.id}/review`,
                    'POST',
                    { decision: 'request_changes', comment: reviewComments[selectedVersion.id] || '' },
                    'Changes requested. The author can update and resubmit the draft.',
                  )}
                >
                  Request changes
                </button>
              </div>
            </div>
          )}

          <div className="app-modal-actions automation-detail-actions">
            {selectedVersion.status === 'Approved' && (
              <button type="button" className="primary-button" onClick={() => void copyCode(selectedVersion)}>
                Copy approved code
              </button>
            )}
            {canEditSelectedDraft && (
              <button type="button" className="secondary-button" onClick={() => editDraft(selectedVersion)}>
                Edit draft
              </button>
            )}
            {canCreateSelectedVersion && (
              <button type="button" className="secondary-button" disabled={busy} onClick={() => void startNewVersion(selectedVersion)}>
                {selectedVersion.status === 'Approved' ? 'Update code' : 'New version'}
              </button>
            )}
            {user.role === 'admin' && selectedVersion.status === 'Approved' && (
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(`Deprecate approved v${selectedVersion.versionNumber}?`)) {
                    void runVersionAction(
                      `/api/automation-library/versions/${selectedVersion.id}/deprecate`,
                      'POST',
                      {},
                      `Version ${selectedVersion.versionNumber} deprecated.`,
                    )
                  }
                }}
              >
                Deprecate
              </button>
            )}
          </div>
        </div>
        </div>
      )}
    </section>
  )
}

export default AutomationLibrary
