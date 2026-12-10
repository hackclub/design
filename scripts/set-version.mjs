// Sets the version of every package. All packages share one version, kept in
// lerna.json; this copies it into each packages/*/package.json and refreshes
// bun.lock to match.
//
// Usage: bun run set-version <version>
import { execSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const version = process.argv[2]
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version ?? '')) {
  console.error('Usage: bun run set-version <version>  (e.g. 2.1.0)')
  process.exit(2)
}

const root = fileURLToPath(new URL('..', import.meta.url))
const manifests = [
  'lerna.json',
  ...readdirSync(`${root}/packages`)
    .map(pkg => `packages/${pkg}/package.json`)
    .filter(path => existsSync(`${root}/${path}`))
]

for (const path of manifests) {
  const file = `${root}/${path}`
  const before = readFileSync(file, 'utf8')
  // Only touch the top-level "version" line, so formatting is kept as-is
  const after = before.replace(
    /^(  "version": )"[^"]*"/m,
    (_, key) => `${key}"${version}"`
  )
  if (JSON.parse(after).version !== version) {
    throw new Error(`${path}: couldn't find a top-level "version" field`)
  }
  writeFileSync(file, after)
  console.log(`${path} → ${version}`)
}

// bun.lock records each workspace's version; `bun install` brings it up to date
execSync('bun install', { cwd: root, stdio: 'inherit' })
