import { closeDatabase, resetDemoDatabase } from './db.js'

try {
  const result = await resetDemoDatabase()
  console.log(`Application data reset. Verified database backup saved to: ${result.backupPath}`)
  if (result.mediaBackupDirectory) {
    console.log(`Uploaded files backed up to: ${result.mediaBackupDirectory}`)
  }
  console.log(
    `Preserved accounts: Admin ${result.retainedUsers.admin || 0}, QA Engineer ${result.retainedUsers.qa_engineer || 0}, Viewer ${result.retainedUsers.viewer || 0}.`,
  )
  if (result.createdBootstrapAdmin) {
    console.log('No Admin account existed, so a new account was created: admin / admin123.')
  } else {
    console.log('Preserved accounts retain their existing passwords.')
  }
} catch (error) {
  console.error(`Demo database reset failed: ${error.message}`)
  process.exitCode = 1
} finally {
  closeDatabase()
}
