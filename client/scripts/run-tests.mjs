// Runs every src/**/*.test.ts with Node's test runner (through tsx, so TypeScript works).
// Finding the files here, instead of listing them in package.json, means a new test file can't
// be silently skipped, and it behaves the same on every Node version and on Windows.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')

function findTests(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return findTests(full)
    return entry.name.endsWith('.test.ts') ? [full] : []
  })
}

const files = findTests(path.join(root, 'src'))
if (files.length === 0) {
  console.error('No test files found.')
  process.exit(1)
}

const tsx = createRequire(import.meta.url).resolve('tsx/cli')
const result = spawnSync(
  process.execPath,
  [tsx, '--tsconfig', 'tsconfig.app.json', '--test', ...files],
  { cwd: root, stdio: 'inherit' },
)
process.exit(result.status ?? 1)
