export default function SaveStateIndicator({ status = 'idle', savedAt = '', message = '', className = '' }) {
  if (status === 'idle' && !message) return null

  const savedDate = savedAt ? new Date(savedAt) : null
  const savedDateIsValid = savedDate && !Number.isNaN(savedDate.getTime())
  const label = message || (
    status === 'saving' ? 'Saving…'
      : status === 'error' ? 'Could not save'
        : status === 'unsaved' ? 'Unsaved changes'
          : savedDateIsValid ? `Saved at ${savedDate.toLocaleString()}`
            : 'Saved'
  )

  return (
    <span className={`save-state-indicator save-state-${status}${className ? ` ${className}` : ''}`} role="status" aria-live="polite">
      {label}
    </span>
  )
}
