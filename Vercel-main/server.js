import { createApp } from './server/app.js'

const app = createApp()
const PORT = process.env.PORT || 4000

app.listen(PORT, () => {
  console.log(`Test management API running on http://localhost:${PORT}`)
})
