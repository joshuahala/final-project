// Builds lambda.zip: compiled server + production node_modules + built React app.
// Layout inside the zip (Lambda unpacks it to /var/task):
//   run.sh                      (executable, the Lambda handler)
//   server/dist/*.js
//   server/node_modules/...     (production dependencies only)
//   client/dist/...
//
// Run from the repo root after `npm run build` in both client/ and server/:
//   node deploy/package-lambda.mjs
import { ZipArchive } from 'archiver'
import { execSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const out = path.join(here, 'lambda.zip')

for (const dir of ['server/dist', 'client/dist']) {
  if (!fs.existsSync(path.join(root, dir))) {
    console.error(`Missing ${dir}. Build the client and server first.`)
    process.exit(1)
  }
}

// Install production-only dependencies into a temp folder so the dev setup stays untouched.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lambda-'))
fs.copyFileSync(path.join(root, 'server/package.json'), path.join(tmp, 'package.json'))
fs.copyFileSync(path.join(root, 'server/package-lock.json'), path.join(tmp, 'package-lock.json'))
execSync('npm ci --omit=dev --no-audit --no-fund', { cwd: tmp, stdio: 'inherit' })

fs.rmSync(out, { force: true })
const output = fs.createWriteStream(out)
const zip = new ZipArchive({ zlib: { level: 9 } })
zip.pipe(output)

zip.file(path.join(here, 'run.sh'), { name: 'run.sh', mode: 0o755 })
zip.file(path.join(tmp, 'package.json'), { name: 'server/package.json' })
zip.directory(path.join(root, 'server/dist'), 'server/dist')
zip.directory(path.join(tmp, 'node_modules'), 'server/node_modules')
zip.directory(path.join(root, 'client/dist'), 'client/dist')

await new Promise((resolve, reject) => {
  output.on('close', resolve)
  zip.on('error', reject)
  zip.finalize()
})

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`Wrote ${out} (${(fs.statSync(out).size / 1024 / 1024).toFixed(1)} MB)`)
