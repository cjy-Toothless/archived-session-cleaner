/** Launch the opt-in real-backend integration under DSH's ASAR-aware Electron Node. */

import { spawn } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const executable = process.env.DSH_NODE_EXECUTABLE
if (!executable) {
  console.error('DSH_NODE_EXECUTABLE is not set. Run this from a DSH 0.3.0-rc.4-launched shell with DSH_INSTALL_DIR available.')
  process.exit(2)
}
const child = spawn(executable, [join(dirname(fileURLToPath(import.meta.url)), 'real-backend-integration.mjs')], {
  env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
  stdio: 'inherit',
  windowsHide: true,
})
child.on('error', (error) => {
  console.error(error.message)
  process.exitCode = 1
})
child.on('exit', (code, signal) => {
  if (signal) process.exitCode = 1
  else process.exitCode = code ?? 1
})
