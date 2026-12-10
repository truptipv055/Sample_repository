import { mkdtempSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { defineConfig } from '@playwright/test'

const dataDirectory = mkdtempSync(path.join(os.tmpdir(), 'testmgmt-e2e-'))
const apiPort = process.env.TESTMGMT_E2E_API_PORT || '4417'
const appPort = process.env.TESTMGMT_E2E_APP_PORT || '5175'
const apiUrl = `http://127.0.0.1:${apiPort}`
const appUrl = `http://127.0.0.1:${appPort}`
const isolatedEnvironment = {
  ...process.env,
  PORT: apiPort,
  TESTMGMT_DB_PATH: path.join(dataDirectory, 'testmgmt.db'),
  TESTMGMT_EVIDENCE_DIR: path.join(dataDirectory, 'evidence'),
  TESTMGMT_TICKET_ATTACHMENT_DIR: path.join(dataDirectory, 'ticket-attachments'),
}

process.on('exit', () => {
  rmSync(dataDirectory, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 })
})

export default defineConfig({
  testDir: './tests/e2e',
  outputDir: path.join(dataDirectory, 'playwright-results'),
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: appUrl,
    browserName: 'chromium',
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node server.js',
      url: `${apiUrl}/api/health`,
      env: isolatedEnvironment,
      reuseExistingServer: false,
      timeout: 60000,
    },
    {
      command: `npm run dev -- --host 127.0.0.1 --port ${appPort}`,
      url: appUrl,
      env: { ...isolatedEnvironment, API_PROXY_TARGET: apiUrl },
      reuseExistingServer: false,
      timeout: 60000,
    },
  ],
})
