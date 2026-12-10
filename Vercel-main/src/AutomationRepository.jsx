import { useCallback, useEffect, useMemo, useState } from 'react'
import CodeMirror from '@uiw/react-codemirror'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { markdown } from '@codemirror/lang-markdown'
import { MergeView } from '@codemirror/merge'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { strToU8, zipSync } from 'fflate'
import SaveStateIndicator from './SaveStateIndicator'
import './automation-repository.css'

const languages = ['JavaScript', 'TypeScript', 'JSON', 'Markdown', 'YAML', 'CSS', 'HTML', 'Plain Text']

const readPayload = async (response) => {
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(payload.message || `Request failed (HTTP ${response.status}).`)
  return payload
}

const formatDate = (value) => value ? new Date(value).toLocaleString() : ''
const emptyMetadata = {
  purpose: '',
  target: '',
  prerequisites: '',
  supportedEnvironments: '',
}

function RepositoryActionIcon({ name }) {
  const iconPaths = {
    export: (
      <>
        <path d="M12 3v11" />
        <path d="m7 10 5 5 5-5" />
        <path d="M5 18v3h14v-3" />
      </>
    ),
    template: (
      <>
        <path d="M4 7h7l2 2h7v10H4z" />
        <path d="M8 4h7l2 2" />
        <path d="M12 12v5" />
        <path d="m10 15 2 2 2-2" />
      </>
    ),
    rename: (
      <>
        <path d="m15 5 4 4" />
        <path d="M4 20h4l11-11a2.1 2.1 0 0 0-4-4L4 16z" />
      </>
    ),
    delete: (
      <>
        <path d="M3 6h18" />
        <path d="M8 6V4h8v2" />
        <path d="m19 6-1 14H6L5 6" />
        <path d="M10 11v5M14 11v5" />
      </>
    ),
    folder: (
      <>
        <path d="M3 6h7l2 2h9v12H3z" />
        <path d="M12 11v6" />
        <path d="M9 14h6" />
      </>
    ),
    file: (
      <>
        <path d="M6 3h8l5 5v13H6z" />
        <path d="M14 3v5h5" />
        <path d="M12 12v6" />
        <path d="M9 15h6" />
      </>
    ),
    document: (
      <>
        <path d="M6 3h8l5 5v13H6z" />
        <path d="M14 3v5h5" />
      </>
    ),
  }

  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {iconPaths[name]}
    </svg>
  )
}

function VersionDiff({ original, modified }) {
  const containerRef = useCallback((node) => {
    if (!node) return
    const mergeView = new MergeView({
      a: {
        doc: original.content,
        extensions: [
          ...getEditorExtensions(original.language),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      },
      b: {
        doc: modified.content,
        extensions: [
          ...getEditorExtensions(modified.language),
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
        ],
      },
      parent: node,
      orientation: 'a-b',
      highlightChanges: true,
      gutter: true,
      collapseUnchanged: { margin: 3, minSize: 4 },
    })
    return () => mergeView.destroy()
  }, [original, modified])

  return <div ref={containerRef} className="automation-repo-diff" aria-label="Version comparison" />
}

const getEditorExtensions = (language) => {
  if (language === 'TypeScript') return [javascript({ typescript: true })]
  if (language === 'JavaScript') return [javascript()]
  if (language === 'JSON') return [json()]
  if (language === 'Markdown') return [markdown()]
  return []
}

function RepositoryBrowser({
  apiFetch,
  user,
  permissions,
  project,
  projects,
  onDirtyChange,
  focusVersionId,
  onFocusVersionConsumed,
}) {
  const [entries, setEntries] = useState([])
  const [loadingEntries, setLoadingEntries] = useState(true)
  const [selectedEntryId, setSelectedEntryId] = useState('')
  const [selectedFolderId, setSelectedFolderId] = useState('')
  const [expandedFolders, setExpandedFolders] = useState(() => new Set())
  const [versions, setVersions] = useState([])
  const [version, setVersion] = useState(null)
  const [content, setContent] = useState('')
  const [metadata, setMetadata] = useState(emptyMetadata)
  const [dirty, setDirty] = useState(false)
  const [events, setEvents] = useState([])
  const [busy, setBusy] = useState('')
  const [loadingFile, setLoadingFile] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [reviewComment, setReviewComment] = useState('')
  const [createType, setCreateType] = useState('')
  const [newName, setNewName] = useState('')
  const [renameTarget, setRenameTarget] = useState(null)
  const [renameName, setRenameName] = useState('')
  const [entryToDelete, setEntryToDelete] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [isEditingContent, setIsEditingContent] = useState(false)
  const [newLanguage, setNewLanguage] = useState('Auto-detect')
  const [newMetadata, setNewMetadata] = useState(emptyMetadata)
  const [compareVersion, setCompareVersion] = useState(null)
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false)
  const [templateSourceProjectId, setTemplateSourceProjectId] = useState('')
  const [templateEntries, setTemplateEntries] = useState([])
  const [templateEntryId, setTemplateEntryId] = useState('')
  const [loadingTemplates, setLoadingTemplates] = useState(false)

  const updateDirty = useCallback((nextDirty) => {
    setDirty(nextDirty)
    onDirtyChange(nextDirty)
  }, [onDirtyChange])

  const loadEntries = useCallback(async () => {
    setError('')
    try {
      const response = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/automation-repository`)
      const payload = await readPayload(response)
      setEntries(payload.entries)
      setExpandedFolders((current) => {
        const validFolderIds = new Set(payload.entries.filter((entry) => entry.type === 'folder').map((entry) => entry.id))
        return new Set([...current].filter((id) => validFolderIds.has(id)))
      })
    } catch (requestError) {
      setError(requestError.message || 'Repository files could not be loaded.')
    } finally {
      setLoadingEntries(false)
    }
  }, [apiFetch, project.id])

  useEffect(() => {
    void loadEntries()
  }, [loadEntries])

  const refreshEntries = async () => {
    setLoadingEntries(true)
    await loadEntries()
  }

  useEffect(() => {
    if (!dirty) return undefined
    const warnBeforeUnload = (event) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warnBeforeUnload)
    return () => window.removeEventListener('beforeunload', warnBeforeUnload)
  }, [dirty])

  const entriesByParent = useMemo(() => {
    const children = new Map()
    for (const entry of entries) {
      const parentId = entry.parentId || ''
      if (!children.has(parentId)) children.set(parentId, [])
      children.get(parentId).push(entry)
    }
    for (const childEntries of children.values()) {
      childEntries.sort((left, right) => {
        if (left.type !== right.type) return left.type === 'folder' ? -1 : 1
        return left.name.localeCompare(right.name)
      })
    }
    return children
  }, [entries])

  const selectedEntry = entries.find((entry) => entry.id === selectedEntryId) || null
  const selectedEntryFolderPath = selectedEntry?.path.split('/').slice(0, -1).join('/') || ''
  const latestVersion = versions[0] || null
  const canCreateFolder = Boolean(permissions.create_folder) && !project.archived
  const canCreateFile = Boolean(permissions.create_file) && !project.archived
  const hasRequiredFileFields = Boolean(
    newName.trim()
    && Object.values(newMetadata).every((value) => value.trim()),
  )
  const canRenameFolder = Boolean(permissions.rename_folder) && !project.archived
  const canDeleteRepository = Boolean(permissions.delete_folder || permissions.delete_file) && !project.archived
  const canExport = Boolean(permissions.export)
  const canSubmitForReview = Boolean(permissions.submit_for_review)
  const canApprove = user.role === 'admin' && Boolean(permissions.approve)
  const canCreate = canCreateFolder || canCreateFile
  const canEditDraft = Boolean(
    permissions.edit_file
    && !project.archived
    && version?.status === 'Draft',
  )
  const canStartRevision = Boolean(
    permissions.edit_file
    && !project.archived
    && version
    && latestVersion?.id === version.id
    && ['Approved', 'Deprecated'].includes(version.status),
  )
  const previousApprovedVersion = version && versions
    .filter((item) => item.status === 'Approved' && item.versionNumber < version.versionNumber)
    .sort((left, right) => right.versionNumber - left.versionNumber)[0] || null
  const editorExtensions = useMemo(() => getEditorExtensions(version?.language), [version?.language])

  const loadEntryDetails = useCallback(async (entryId, preferredVersionId = '') => {
    setLoadingFile(true)
    setError('')
    try {
      const versionsResponse = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/entries/${encodeURIComponent(entryId)}/versions`,
      )
      const nextVersions = await readPayload(versionsResponse)
      setVersions(nextVersions)
      const nextVersion = nextVersions.find((item) => item.id === preferredVersionId) || nextVersions[0] || null
      if (!nextVersion) {
        setVersion(null)
        setLastSavedAt('')
        setContent('')
        setEvents([])
        return
      }

      const [versionResponse, eventsResponse] = await Promise.all([
        apiFetch(`/api/automation-repository/versions/${encodeURIComponent(nextVersion.id)}`),
        apiFetch(`/api/automation-repository/versions/${encodeURIComponent(nextVersion.id)}/events`),
      ])
      const [nextVersionDetails, nextEvents] = await Promise.all([
        readPayload(versionResponse),
        readPayload(eventsResponse),
      ])
      setVersion(nextVersionDetails)
      setLastSavedAt(nextVersionDetails.updatedAt || nextVersionDetails.createdAt || '')
      setContent(nextVersionDetails.content)
      setIsEditingContent(false)
      setMetadata({
        purpose: nextVersionDetails.purpose || '',
        target: nextVersionDetails.target || '',
        prerequisites: nextVersionDetails.prerequisites || '',
        supportedEnvironments: nextVersionDetails.supportedEnvironments || '',
      })
      setCompareVersion(null)
      updateDirty(false)
      setEvents(nextEvents)
      setReviewComment('')
    } catch (requestError) {
      setError(requestError.message || 'Repository file could not be opened.')
    } finally {
      setLoadingFile(false)
    }
  }, [apiFetch, project.id, updateDirty])

  const openFile = async (entry) => {
    if (dirty && !window.confirm('Discard your unsaved changes and open another file?')) return
    setSelectedEntryId(entry.id)
    setSelectedFolderId(entry.parentId || '')
    setVersion(null)
    setVersions([])
    setLastSavedAt('')
    setContent('')
    updateDirty(false)
    setEvents([])
    setNotice('')
    await loadEntryDetails(entry.id, entry.latestVersion?.id || '')
  }

  useEffect(() => {
    if (!focusVersionId || loadingEntries) return
    const entry = entries.find((item) => item.latestVersion?.id === focusVersionId)
    if (entry) {
      setSelectedEntryId(entry.id)
      setSelectedFolderId(entry.parentId || '')
      void loadEntryDetails(entry.id, focusVersionId)
    }
    onFocusVersionConsumed()
  }, [entries, focusVersionId, loadingEntries, loadEntryDetails, onFocusVersionConsumed])

  const refreshSelectedFile = async (entryId, versionId = '') => {
    await refreshEntries()
    await loadEntryDetails(entryId, versionId)
  }

  const saveDraft = async (showNotice = true) => {
    if (!version || !canEditDraft) return null
    if (!dirty) return version

    setBusy('save')
    setError('')
    try {
      const response = await apiFetch(`/api/automation-repository/versions/${encodeURIComponent(version.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          content,
          language: version.language,
          ...metadata,
          expectedRevision: version.revision,
        }),
      })
      const saved = await readPayload(response)
      setVersion(saved)
      setLastSavedAt(saved.updatedAt || new Date().toISOString())
      setVersions((current) => current.map((item) => item.id === saved.id ? { ...item, ...saved } : item))
      updateDirty(false)
      if (showNotice) setNotice(`Draft v${saved.versionNumber} saved.`)
      await refreshEntries()
      return saved
    } catch (requestError) {
      setError(requestError.message || 'The repository draft could not be saved.')
      return null
    } finally {
      setBusy('')
    }
  }

  const cancelDraftEdit = () => {
    if (!version) return
    setContent(version.content)
    setMetadata({
      purpose: version.purpose || '',
      target: version.target || '',
      prerequisites: version.prerequisites || '',
      supportedEnvironments: version.supportedEnvironments || '',
    })
    updateDirty(false)
    setIsEditingContent(false)
    setError('')
  }

  const submitForReview = async () => {
    if (!canSubmitForReview) return
    const saved = dirty ? await saveDraft(false) : version
    if (!saved) return

    setBusy('submit')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/automation-repository/versions/${encodeURIComponent(saved.id)}/submit`, {
        method: 'POST',
      })
      const submitted = await readPayload(response)
      setNotice(`v${submitted.versionNumber} submitted for Admin review.`)
      await refreshSelectedFile(selectedEntry.id, submitted.id)
    } catch (requestError) {
      setError(requestError.message || 'The file could not be submitted for review.')
    } finally {
      setBusy('')
    }
  }

  const startVersionFrom = async (baseVersionId) => {
    if (!selectedEntry) return null
    setBusy('version')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/entries/${encodeURIComponent(selectedEntry.id)}/versions`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...(baseVersionId ? { baseVersionId } : {}) }),
        },
      )
      const draft = await readPayload(response)
      setNotice(`Draft v${draft.versionNumber} created from the approved file.`)
      await refreshSelectedFile(selectedEntry.id, draft.id)
      return draft
    } catch (requestError) {
      setError(requestError.message || 'A new file version could not be created.')
      return null
    } finally {
      setBusy('')
    }
  }

  const beginEditing = async () => {
    if (canEditDraft) {
      setIsEditingContent(true)
      return
    }
    if (!canStartRevision || !version) return
    const draft = await startVersionFrom(version.id)
    if (draft) setIsEditingContent(true)
  }

  const reviewVersion = async (decision) => {
    if (!version || !canApprove) return
    setBusy(decision)
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/automation-repository/versions/${encodeURIComponent(version.id)}/review`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ decision, comment: reviewComment }),
      })
      const reviewed = await readPayload(response)
      setNotice(decision === 'approve'
        ? `v${reviewed.versionNumber} approved.`
        : 'Changes requested. The author can update and resubmit this draft.')
      await refreshSelectedFile(selectedEntry.id, reviewed.id)
    } catch (requestError) {
      setError(requestError.message || 'The file review could not be completed.')
    } finally {
      setBusy('')
    }
  }

  const copyCode = async () => {
    if (!canExport || version?.status !== 'Approved') return
    try {
      await navigator.clipboard.writeText(version.content)
      setNotice(`${selectedEntry.path} copied to the clipboard.`)
      setError('')
    } catch (copyError) {
      setError(copyError.message || 'Clipboard access failed. Select and copy the code manually.')
      setNotice('')
    }
  }

  const downloadBlob = (blob, fileName) => {
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    anchor.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const downloadApprovedFile = () => {
    if (version?.status !== 'Approved' || !selectedEntry) return
    downloadBlob(
      new Blob([version.content], { type: 'text/plain;charset=utf-8' }),
      selectedEntry.name,
    )
    setNotice(`${selectedEntry.path} downloaded.`)
    setError('')
  }

  const exportApprovedRepository = async () => {
    if (!canExport) return
    setBusy('export')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/export`,
      )
      const payload = await readPayload(response)
      const archiveFiles = Object.fromEntries(payload.files.map((file) => [
        file.path,
        strToU8(file.content),
      ]))
      archiveFiles['TESTTRACKER_EXPORT_README.md'] = strToU8([
        `Approved automation files exported from ${payload.projectName}.`,
        '',
        'Only the latest approved version of each file is included.',
        'Review the files and configure required dependencies and environment variables before running locally.',
        'Never add passwords, tokens, or real client data to source files.',
        'Test Tracker does not execute this code.',
      ].join('\n'))
      const zip = zipSync(archiveFiles, { level: 6 })
      const safeProjectName = payload.projectName.replace(/[^a-z0-9_-]+/gi, '-').replace(/^-|-$/g, '') || 'project'
      downloadBlob(new Blob([zip], { type: 'application/zip' }), `${safeProjectName}-automation-approved.zip`)
      setNotice(`Exported ${payload.files.length} approved file(s).`)
    } catch (requestError) {
      setError(requestError.message || 'The approved repository could not be exported.')
    } finally {
      setBusy('')
    }
  }

  const loadTemplateEntries = async (sourceProjectId) => {
    setLoadingTemplates(true)
    setTemplateEntries([])
    setTemplateEntryId('')
    setError('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(sourceProjectId)}/automation-repository/templates`,
      )
      const payload = await readPayload(response)
      setTemplateEntries(payload.entries)
      setTemplateEntryId(payload.entries[0]?.id || '')
    } catch (requestError) {
      setError(requestError.message || 'Approved templates could not be loaded.')
    } finally {
      setLoadingTemplates(false)
    }
  }

  const openTemplateDialog = () => {
    const sourceProjects = projects.filter((item) => item.id !== project.id && !item.archived)
    if (!sourceProjects.length) {
      setError('There are no other active projects to use as an approved template source.')
      return
    }
    setTemplateSourceProjectId(sourceProjects[0].id)
    setTemplateDialogOpen(true)
    void loadTemplateEntries(sourceProjects[0].id)
  }

  const importApprovedTemplate = async (event) => {
    event.preventDefault()
    if (!templateSourceProjectId || !templateEntryId) return
    setBusy('template')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/templates/import`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sourceProjectId: templateSourceProjectId,
            entryId: templateEntryId,
            parentId: selectedFolderId || null,
          }),
        },
      )
      const result = await readPayload(response)
      setTemplateDialogOpen(false)
      setNotice(`Copied ${result.fileCount} file(s) and ${result.folderCount} folder(s) as Drafts. Review and approve them for this project.`)
      await refreshEntries()
    } catch (requestError) {
      setError(requestError.message || 'The approved template could not be copied.')
    } finally {
      setBusy('')
    }
  }

  const createEntry = async (event) => {
    event.preventDefault()
    if (createType === 'folder' ? !canCreateFolder : !canCreateFile) return
    if (createType === 'file' && !hasRequiredFileFields) return
    if (createType === 'file' && dirty && !window.confirm('Discard your unsaved changes and create another file?')) return
    setBusy('create')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(`/api/projects/${encodeURIComponent(project.id)}/automation-repository/entries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          parentId: selectedFolderId || null,
          name: newName,
          type: createType,
          ...(newLanguage === 'Auto-detect' ? {} : { language: newLanguage }),
          content: '',
          ...newMetadata,
        }),
      })
      const created = await readPayload(response)
      setCreateType('')
      setNewName('')
      setNewMetadata(emptyMetadata)
      setNotice(createType === 'folder' ? 'Folder created.' : 'Draft file created.')
      if (createType === 'folder') {
        setSelectedFolderId(created.entry.id)
        setExpandedFolders((current) => new Set([...current, selectedFolderId, created.entry.id]))
        await loadEntries()
      } else {
        setExpandedFolders((current) => new Set([...current, selectedFolderId]))
        setSelectedEntryId(created.entry.id)
        await refreshSelectedFile(created.entry.id, created.version.id)
      }
    } catch (requestError) {
      setError(requestError.message || 'The repository entry could not be created.')
    } finally {
      setBusy('')
    }
  }

  const deleteEntry = async () => {
    const entry = entryToDelete
    const deleteAction = entry?.type === 'folder' ? 'delete_folder' : 'delete_file'
    if (!entry?.canDelete || !permissions[deleteAction] || busy) return

    const deletedEntryIds = new Set(entries
      .filter((candidate) => (
        candidate.id === entry.id
        || (entry.type === 'folder' && candidate.path.startsWith(`${entry.path}/`))
      ))
      .map((candidate) => candidate.id))
    setBusy('delete')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/entries/${encodeURIComponent(entry.id)}`,
        { method: 'DELETE' },
      )
      const result = await readPayload(response)
      if (deletedEntryIds.has(selectedEntryId)) {
        setSelectedEntryId('')
        setVersions([])
        setVersion(null)
        setContent('')
        setMetadata(emptyMetadata)
        setEvents([])
        setIsEditingContent(false)
        updateDirty(false)
      }
      if (entry.type === 'folder' && deletedEntryIds.has(selectedFolderId)) {
        setSelectedFolderId(entry.parentId || '')
      }
      setExpandedFolders((current) => {
        const next = new Set(current)
        deletedEntryIds.forEach((id) => next.delete(id))
        return next
      })
      await refreshEntries()
      setNotice(result.type === 'folder'
        ? `Deleted folder and contents: ${result.path} (${result.deletedFiles} files, ${result.deletedVersions} versions).`
        : `Deleted ${result.type}: ${result.path}.`)
      setEntryToDelete(null)
    } catch (requestError) {
      setDeleteError(requestError.message || 'The repository entry could not be deleted.')
    } finally {
      setBusy('')
    }
  }

  const openRenameDialog = (entry) => {
    setRenameTarget(entry)
    setRenameName(entry.name)
    setError('')
    setNotice('')
  }

  const renameEntry = async (event) => {
    event.preventDefault()
    if (
      !renameTarget
      || busy
      || renameName === renameTarget.name
      || !(renameTarget.type === 'folder' ? canRenameFolder : permissions.edit_file)
    ) return

    setBusy('rename')
    setError('')
    setNotice('')
    try {
      const response = await apiFetch(
        `/api/projects/${encodeURIComponent(project.id)}/automation-repository/entries/${encodeURIComponent(renameTarget.id)}`,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: renameName }),
        },
      )
      const result = await readPayload(response)
      setRenameTarget(null)
      setNotice(`Renamed ${result.type}: ${result.path}.`)
      await refreshEntries()
    } catch (requestError) {
      setError(requestError.message || 'The repository entry could not be renamed.')
    } finally {
      setBusy('')
    }
  }

  const renderTreeActions = (entry) => (
    (((entry.type === 'folder' ? canRenameFolder : permissions.edit_file) && entry.canRename)
      || (canDeleteRepository && entry.canDelete
        && permissions[entry.type === 'folder' ? 'delete_folder' : 'delete_file'])) && (
      <div className="automation-repo-tree-actions">
        {(entry.type === 'folder' ? canRenameFolder : permissions.edit_file) && entry.canRename && (
          <button
            type="button"
            className="automation-repo-tree-action automation-repo-tree-action-rename"
            aria-label={`Rename ${entry.type} ${entry.name}`}
            title={`Rename ${entry.type}`}
            disabled={busy !== ''}
            onClick={() => openRenameDialog(entry)}
          >
            <RepositoryActionIcon name="rename" />
          </button>
        )}
        {canDeleteRepository && entry.canDelete && permissions[entry.type === 'folder' ? 'delete_folder' : 'delete_file'] && (
          <button
            type="button"
            className="automation-repo-tree-action automation-repo-tree-action-delete"
            aria-label={`Delete ${entry.type} ${entry.name}`}
            title={`Delete ${entry.type}`}
            disabled={busy !== ''}
            onClick={() => {
              setDeleteError('')
              setEntryToDelete(entry)
            }}
          >
            <RepositoryActionIcon name="delete" />
          </button>
        )}
      </div>
    )
  )

  const renderTree = (parentId = '', depth = 0) => (entriesByParent.get(parentId) || []).map((entry) => {
    if (entry.type === 'folder') {
      const isExpanded = expandedFolders.has(entry.id)
      return (
        <div key={entry.id}>
          <div className="automation-repo-tree-item" style={{ paddingLeft: `${10 + depth * 16}px` }}>
            <button
              type="button"
              className={`automation-repo-tree-row automation-repo-folder-row${selectedFolderId === entry.id ? ' selected' : ''}`}
              aria-expanded={isExpanded}
              onClick={() => {
                setSelectedFolderId(entry.id)
                setExpandedFolders((current) => {
                  const next = new Set(current)
                  if (next.has(entry.id)) next.delete(entry.id)
                  else next.add(entry.id)
                  return next
                })
              }}
            >
              <span className="automation-repo-tree-chevron" aria-hidden="true">{isExpanded ? '▾' : '▸'}</span>
              <span className="automation-repo-folder-icon" aria-hidden="true">▰</span>
              <span className="automation-repo-tree-name">{entry.name}</span>
            </button>
            {renderTreeActions(entry)}
          </div>
          {isExpanded && renderTree(entry.id, depth + 1)}
        </div>
      )
    }
    return (
      <div className="automation-repo-tree-item" key={entry.id} style={{ paddingLeft: `${10 + depth * 16}px` }}>
        <button
          type="button"
          className={`automation-repo-tree-row automation-repo-file-row${selectedEntryId === entry.id ? ' selected' : ''}`}
          aria-current={selectedEntryId === entry.id ? 'page' : undefined}
          onClick={() => void openFile(entry)}
        >
          <span className="automation-repo-tree-chevron" aria-hidden="true" />
          <span className="automation-repo-file-icon"><RepositoryActionIcon name="document" /></span>
          <span className="automation-repo-tree-name">{entry.name}</span>
          {entry.latestVersion && (
            <span className={`automation-status status-${entry.latestVersion.status.toLowerCase().replace(/\s+/g, '-')}`}>
              {entry.latestVersion.status}
            </span>
          )}
        </button>
        {renderTreeActions(entry)}
      </div>
    )
  })

  return (
    <div className="automation-repo-browser">
      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="automation-library-notice" role="status">{notice}</p>}
      <p className="automation-repo-security-note">
        Store code and test configuration only. Never include passwords, tokens, or real client data.
        Test Tracker stores code for review and export; it does not execute repository files.
      </p>
      <div className="automation-repo-layout">
        <aside className="automation-repo-explorer" aria-label="Project repository files">
          <div className="automation-repo-explorer-heading">
            <strong>Files</strong>
            <div className="automation-repo-create-actions">
              {canExport && <button
                type="button"
                className="secondary-button automation-repo-icon-button"
                aria-label="Export approved files as ZIP"
                title="Export approved files as ZIP"
                disabled={busy !== ''}
                onClick={() => void exportApprovedRepository()}
              >
                <RepositoryActionIcon name="export" />
              </button>}
              {canCreateFile && projects.some((item) => item.id !== project.id && !item.archived) && (
                <button
                  type="button"
                  className="secondary-button automation-repo-icon-button"
                  aria-label="Use an approved template from another project"
                  title="Use approved template"
                  disabled={busy !== ''}
                  onClick={openTemplateDialog}
                >
                  <RepositoryActionIcon name="template" />
                </button>
              )}
              {canCreateFolder && (
                <>
                  <button
                    type="button"
                    className="secondary-button automation-repo-icon-button"
                    aria-label="Create folder"
                    title="New folder"
                    disabled={busy !== ''}
                    onClick={() => {
                      setCreateType('folder')
                      setNewName('')
                    }}
                  >
                    <RepositoryActionIcon name="folder" />
                  </button>
                </>
              )}
              {canCreateFile && (
                <button
                  type="button"
                  className="primary-button automation-repo-icon-button"
                  aria-label="Create file"
                  title="New file"
                  disabled={busy !== ''}
                  onClick={() => {
                    setCreateType('file')
                    setNewName('')
                    setNewLanguage('Auto-detect')
                    setNewMetadata(emptyMetadata)
                  }}
                >
                  <RepositoryActionIcon name="file" />
                </button>
              )}
            </div>
          </div>
          <div className="automation-repo-tree">
            {loadingEntries ? (
              <p className="automation-repo-placeholder" role="status">Loading repository…</p>
            ) : entries.length ? (
              renderTree()
            ) : (
              <div className="automation-repo-placeholder">
                <strong>This repository is empty</strong>
                {canCreate && <span>Create a folder or file to get started.</span>}
              </div>
            )}
          </div>
        </aside>

        <section className="automation-repo-editor-panel" aria-label="Repository editor">
          {loadingFile ? (
            <p className="automation-repo-placeholder" role="status">Opening file…</p>
          ) : !selectedEntry || !version ? (
            <div className="automation-repo-placeholder automation-repo-editor-empty">
              <strong>Select a file to view or edit it</strong>
              <span>Files in this project are stored and reviewed in Test Tracker.</span>
            </div>
          ) : (
            <>
              <header className="automation-repo-file-header">
                <div className="automation-repo-file-title">
                  {selectedEntryFolderPath && <p>{selectedEntryFolderPath}</p>}
                  <span className={`automation-status status-${version.status.toLowerCase().replace(/\s+/g, '-')}`}>
                    {version.status} · v{version.versionNumber}
                  </span>
                </div>
                <div className="automation-repo-file-actions">
                  {canEditDraft && <SaveStateIndicator
                    status={busy === 'save' || busy === 'submit'
                      ? 'saving'
                      : error ? 'error' : dirty ? 'unsaved' : lastSavedAt ? 'saved' : 'idle'}
                    savedAt={lastSavedAt}
                  />}
                  {version.status === 'Approved' && canExport && (
                    <>
                      <button type="button" className="secondary-button small" onClick={() => void copyCode()}>
                        Copy approved code
                      </button>
                      <button type="button" className="secondary-button small" onClick={downloadApprovedFile}>
                        Download file
                      </button>
                    </>
                  )}
                  {(canEditDraft || canStartRevision) && !isEditingContent && (
                    <button type="button" className="secondary-button small" aria-label={`Edit ${selectedEntry.name}`} disabled={busy !== ''} onClick={() => void beginEditing()}>
                      Edit
                    </button>
                  )}
                  {canEditDraft && isEditingContent && (
                    <>
                      <button type="button" className="secondary-button small" disabled={busy !== '' || !dirty} onClick={() => void saveDraft()}>
                        Save draft
                      </button>
                      <button type="button" className="secondary-button small" disabled={busy !== ''} onClick={cancelDraftEdit}>
                        Cancel
                      </button>
                    </>
                  )}
                  {canEditDraft && canSubmitForReview && (
                    <button type="button" className="primary-button small" disabled={busy !== ''} onClick={() => void submitForReview()}>
                      Submit for review
                    </button>
                  )}
                </div>
              </header>

              {version.reviewComment && (
                <p className="automation-repo-review-comment"><strong>Review note:</strong> {version.reviewComment}</p>
              )}
              {project.archived && <p className="automation-repo-archived-note">Archived projects are read-only.</p>}

              <div className="automation-repo-metadata">
                <label>
                  <span>Purpose <span className="required-field-marker" aria-hidden="true">*</span></span>
                  <input
                    required
                    maxLength={500}
                    value={metadata.purpose}
                    disabled={!canEditDraft || !isEditingContent}
                    onChange={(event) => {
                      setMetadata((current) => ({ ...current, purpose: event.target.value }))
                      updateDirty(true)
                    }}
                    placeholder="What does this automation validate?"
                  />
                </label>
                <label>
                  <span>Target module / screen <span className="required-field-marker" aria-hidden="true">*</span></span>
                  <input
                    required
                    maxLength={200}
                    value={metadata.target}
                    disabled={!canEditDraft || !isEditingContent}
                    onChange={(event) => {
                      setMetadata((current) => ({ ...current, target: event.target.value }))
                      updateDirty(true)
                    }}
                    placeholder="Module, screen, or widget"
                  />
                </label>
                <label>
                  <span>Prerequisites <span className="required-field-marker" aria-hidden="true">*</span></span>
                  <textarea
                    required
                    maxLength={1000}
                    rows={2}
                    value={metadata.prerequisites}
                    disabled={!canEditDraft || !isEditingContent}
                    onChange={(event) => {
                      setMetadata((current) => ({ ...current, prerequisites: event.target.value }))
                      updateDirty(true)
                    }}
                    placeholder="Use 'None' when there are no prerequisites."
                  />
                </label>
                <label>
                  <span>Supported environments <span className="required-field-marker" aria-hidden="true">*</span></span>
                  <input
                    required
                    maxLength={200}
                    value={metadata.supportedEnvironments}
                    disabled={!canEditDraft || !isEditingContent}
                    onChange={(event) => {
                      setMetadata((current) => ({ ...current, supportedEnvironments: event.target.value }))
                      updateDirty(true)
                    }}
                    placeholder="QA, Staging"
                  />
                </label>
              </div>

              <div className="automation-repo-editor">
                {compareVersion ? (
                  <section className="automation-repo-compare">
                    <header>
                      <strong>Comparing v{compareVersion.versionNumber} with v{version.versionNumber}</strong>
                      <button type="button" className="secondary-button small" onClick={() => setCompareVersion(null)}>
                        Close comparison
                      </button>
                    </header>
                    <div className="automation-repo-compare-labels">
                      <span>v{compareVersion.versionNumber} · {compareVersion.status}</span>
                      <span>v{version.versionNumber} · {version.status}</span>
                    </div>
                    <VersionDiff original={compareVersion} modified={version} />
                  </section>
                ) : (
                  <CodeMirror
                    value={content}
                    height="100%"
                    extensions={editorExtensions}
                    readOnly={!canEditDraft || !isEditingContent}
                    editable={canEditDraft && isEditingContent}
                    basicSetup={{
                      lineNumbers: true,
                      foldGutter: true,
                      highlightActiveLine: true,
                      bracketMatching: true,
                      closeBrackets: true,
                    }}
                    onChange={(value) => {
                      setContent(value)
                      updateDirty(true)
                    }}
                  />
                )}
              </div>

              {canApprove && version.status === 'In Review' && (
                <div className="automation-repo-review-panel">
                  <label>
                    <span>Review comment <span className="required-field-marker" aria-hidden="true">*</span></span>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={reviewComment}
                      onChange={(event) => setReviewComment(event.target.value)}
                      placeholder="Required for approval or when requesting changes"
                    />
                  </label>
                  <div className="automation-repo-review-actions">
                    <button type="button" className="primary-button small" disabled={busy !== '' || !reviewComment.trim()} onClick={() => void reviewVersion('approve')}>
                      Approve
                    </button>
                    <button type="button" className="secondary-button small" disabled={busy !== '' || !reviewComment.trim()} onClick={() => void reviewVersion('request_changes')}>
                      Request changes
                    </button>
                  </div>
                </div>
              )}

              <details className="automation-repo-history">
                <summary>Version history ({versions.length})</summary>
                {version.createdByName && (
                  <p className="automation-repo-version-meta">
                    Created by {version.createdByName} · Updated {formatDate(version.updatedAt)}
                    {version.approvedByName && ` · Approved by ${version.approvedByName}`}
                  </p>
                )}
                <div className="automation-repo-version-list">
                  {versions.map((item) => (
                    <div className="automation-repo-version-row" key={item.id}>
                      <button
                        type="button"
                        className={item.id === version.id ? 'automation-repo-version selected' : 'automation-repo-version'}
                        disabled={loadingFile || dirty}
                        onClick={() => void loadEntryDetails(selectedEntry.id, item.id)}
                      >
                        <span>v{item.versionNumber} · {item.status}</span>
                        <small>{item.createdByName} · {formatDate(item.createdAt)}</small>
                        {item.reviewComment && <small>Review: {item.reviewComment}</small>}
                      </button>
                      {version.id === latestVersion?.id && item.id === previousApprovedVersion?.id && (
                        <button
                          type="button"
                          className="secondary-button small"
                          disabled={loadingFile || dirty}
                          onClick={async () => {
                            try {
                              const response = await apiFetch(`/api/automation-repository/versions/${encodeURIComponent(previousApprovedVersion.id)}`)
                              const compared = await readPayload(response)
                              setCompareVersion(compared)
                            } catch (requestError) {
                              setError(requestError.message || 'This version could not be compared.')
                            }
                          }}
                        >
                          Compare with previous approved
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <ol className="automation-repo-events">
                  {events.map((item) => (
                    <li key={item.id}>
                      <span>{item.action}</span>
                      <small>{item.actorName} ({item.actorRole}) · {formatDate(item.createdAt)}</small>
                      {item.comment && <p>{item.comment}</p>}
                    </li>
                  ))}
                </ol>
              </details>
            </>
          )}
        </section>
      </div>

      {createType && (
        <div className="app-modal-backdrop automation-repo-dialog-backdrop">
          <section className="app-modal automation-repo-create-dialog" role="dialog" aria-modal="true" aria-labelledby="automation-repo-create-title">
            <div className="app-modal-header">
              <h2 id="automation-repo-create-title">Create {createType}</h2>
            </div>
            <form onSubmit={createEntry}>
              <label>
                <span>{createType === 'folder' ? 'Folder name' : 'File name'} <span className="required-field-marker" aria-hidden="true">*</span></span>
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  placeholder={createType === 'folder' ? 'Example: Login' : 'Example: login.spec.ts'}
                />
              </label>
              {createType === 'file' && (
                <>
                  <label>
                    Language
                    <select value={newLanguage} onChange={(event) => setNewLanguage(event.target.value)}>
                      <option>Auto-detect</option>
                      {languages.map((language) => <option key={language}>{language}</option>)}
                    </select>
                  </label>
                  <label>
                    <span>Purpose <span className="required-field-marker" aria-hidden="true">*</span></span>
                    <input
                      required
                      maxLength={500}
                      value={newMetadata.purpose}
                      onChange={(event) => setNewMetadata((current) => ({ ...current, purpose: event.target.value }))}
                      placeholder="What does this automation validate?"
                    />
                  </label>
                  <label>
                    <span>Target module / screen <span className="required-field-marker" aria-hidden="true">*</span></span>
                    <input
                      required
                      maxLength={200}
                      value={newMetadata.target}
                      onChange={(event) => setNewMetadata((current) => ({ ...current, target: event.target.value }))}
                      placeholder="Module, screen, or widget"
                    />
                  </label>
                  <label>
                    <span>Prerequisites <span className="required-field-marker" aria-hidden="true">*</span></span>
                    <textarea
                      required
                      maxLength={1000}
                      rows={2}
                      value={newMetadata.prerequisites}
                      onChange={(event) => setNewMetadata((current) => ({ ...current, prerequisites: event.target.value }))}
                      placeholder="Use 'None' when there are no prerequisites."
                    />
                  </label>
                  <label>
                    <span>Supported environments <span className="required-field-marker" aria-hidden="true">*</span></span>
                    <input
                      required
                      maxLength={200}
                      value={newMetadata.supportedEnvironments}
                      onChange={(event) => setNewMetadata((current) => ({ ...current, supportedEnvironments: event.target.value }))}
                      placeholder="QA, Staging"
                    />
                  </label>
                </>
              )}
              <div className="app-modal-actions">
                <button
                  type="submit"
                  className="primary-button"
                  disabled={busy === 'create' || (createType === 'file' && !hasRequiredFileFields)}
                >
                  {busy === 'create' ? 'Creating…' : `Create ${createType}`}
                </button>
                <button type="button" className="secondary-button" disabled={busy === 'create'} onClick={() => setCreateType('')}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {renameTarget && (
        <div className="app-modal-backdrop automation-repo-dialog-backdrop">
          <section className="app-modal automation-repo-create-dialog" role="dialog" aria-modal="true" aria-labelledby="automation-repo-rename-title">
            <div className="app-modal-header">
              <h2 id="automation-repo-rename-title">Rename {renameTarget.type}</h2>
            </div>
            <form onSubmit={renameEntry}>
              <label>
                {renameTarget.type === 'folder' ? 'Folder name' : 'File name'}
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={renameName}
                  onChange={(event) => setRenameName(event.target.value)}
                />
              </label>
              <div className="app-modal-actions">
                <button type="submit" className="primary-button" disabled={busy !== '' || !renameName.trim() || renameName === renameTarget.name}>
                  {busy === 'rename' ? 'Renaming…' : 'Rename'}
                </button>
                <button type="button" className="secondary-button" disabled={busy === 'rename'} onClick={() => setRenameTarget(null)}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {templateDialogOpen && (
        <div className="app-modal-backdrop automation-repo-dialog-backdrop">
          <section className="app-modal automation-repo-create-dialog" role="dialog" aria-modal="true" aria-labelledby="automation-repo-template-title">
            <div className="app-modal-header">
              <h2 id="automation-repo-template-title">Use an approved repository template</h2>
            </div>
            <form onSubmit={importApprovedTemplate}>
              <p>Files are copied as new Drafts in this project. The source project remains unchanged, and each copied file must be reviewed here.</p>
              <label>
                Source project
                <select
                  required
                  value={templateSourceProjectId}
                  onChange={(event) => {
                    setTemplateSourceProjectId(event.target.value)
                    void loadTemplateEntries(event.target.value)
                  }}
                >
                  {projects.filter((item) => item.id !== project.id && !item.archived).map((item) => (
                    <option key={item.id} value={item.id}>{item.name}</option>
                  ))}
                </select>
              </label>
              <label>
                Approved file or folder
                <select
                  required
                  value={templateEntryId}
                  disabled={loadingTemplates || templateEntries.length === 0}
                  onChange={(event) => setTemplateEntryId(event.target.value)}
                >
                  {!templateEntries.length && (
                    <option value="">
                      {loadingTemplates ? 'Loading approved files…' : 'No approved files available'}
                    </option>
                  )}
                  {templateEntries.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {entry.type === 'folder' ? '[Folder]' : '[File]'} {entry.path}
                    </option>
                  ))}
                </select>
                {loadingTemplates && <small role="status">Loading approved files…</small>}
                {!loadingTemplates && !templateEntries.length && <small>No approved files are available in this project.</small>}
              </label>
              <div className="app-modal-actions">
                <button type="submit" className="primary-button" disabled={busy !== '' || loadingTemplates || !templateEntryId}>
                  {busy === 'template' ? 'Copying…' : 'Copy as drafts'}
                </button>
                <button type="button" className="secondary-button" disabled={busy === 'template'} onClick={() => setTemplateDialogOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {entryToDelete && (
        <div className="app-modal-backdrop automation-repo-dialog-backdrop" role="presentation">
          <section
            className="app-modal confirmation-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="automation-repo-delete-title"
            aria-describedby="automation-repo-delete-message"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="eyebrow">CONFIRM ACTION</p>
            <h2 id="automation-repo-delete-title">Delete {entryToDelete.type}?</h2>
            <p id="automation-repo-delete-message">
              Permanently delete {entryToDelete.type === 'folder'
                ? `folder "${entryToDelete.path}" and all nested files, versions, and review history`
                : `file "${entryToDelete.path}"`}? This cannot be undone.
            </p>
            {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
            <div className="app-modal-actions">
              <button
                type="button"
                className="secondary-button"
                disabled={busy === 'delete'}
                onClick={() => {
                  setEntryToDelete(null)
                  setDeleteError('')
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className="primary-button danger-confirm-button"
                disabled={busy === 'delete'}
                onClick={() => void deleteEntry()}
              >
                {busy === 'delete' ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  )
}

function AutomationRepository({
  apiFetch,
  user,
  permissions,
  project,
  projects,
  onProjectChange,
  focusVersionId,
  onFocusVersionConsumed,
}) {
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false)
  const reportDirtyState = useCallback((dirty) => setHasUnsavedChanges(dirty), [])

  const changeProject = (projectId) => {
    if (hasUnsavedChanges && !window.confirm('Discard your unsaved changes and switch projects?')) return
    setHasUnsavedChanges(false)
    onProjectChange(projectId)
  }

  return (
    <section className="automation-repository-page">
      <header className="automation-repository-heading">
        <div>
          <p className="eyebrow">PROJECT AUTOMATION</p>
          <h1>{project?.name || 'Automation Repository'}</h1>
          <p>Browse, edit, review, and copy project automation files.</p>
        </div>
        {projects.length > 0 && (
          <label className="automation-repository-project-picker">
            Project
            <select value={project?.id || ''} onChange={(event) => changeProject(event.target.value)}>
              {projects.map((item) => (
                <option key={item.id} value={item.id}>{item.name}{item.archived ? ' (Archived)' : ''}</option>
              ))}
            </select>
          </label>
        )}
      </header>

      {project ? (
        <RepositoryBrowser
          key={project.id}
          apiFetch={apiFetch}
          user={user}
          permissions={permissions}
          project={project}
          projects={projects}
          onDirtyChange={reportDirtyState}
          focusVersionId={focusVersionId}
          onFocusVersionConsumed={onFocusVersionConsumed}
        />
      ) : (
        <div className="automation-repo-placeholder">
          <strong>No project selected</strong>
          <span>Create or select a project before using its automation repository.</span>
        </div>
      )}
    </section>
  )
}

export default AutomationRepository
