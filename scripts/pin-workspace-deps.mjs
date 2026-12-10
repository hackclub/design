// Replaces workspace: dependencies between this repo's packages with the
// release version from lerna.json, so packing doesn't rely on the versions
// recorded in bun.lock. Run in CI just before packing; don't commit the result.
//
// Usage: node scripts/pin-workspace-deps.mjs
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const read = path => JSON.parse(readFileSync(path, 'utf8'))
const { version } = read(`${root}/lerna.json`)

const paths = readdirSync(`${root}/packages`)
  .map(pkg => `${root}/packages/${pkg}/package.json`)
  .filter(existsSync)
const manifests = paths.map(path => ({ path, manifest: read(path) }))
const names = new Set(manifests.map(({ manifest }) => manifest.name))

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies'
]

for (const { path, manifest } of manifests) {
  if (manifest.version !== version) {
    throw new Error(
      `${manifest.name} is version ${manifest.version}, but lerna.json is ${version}. Run: bun run set-version ${version}`
    )
  }
  for (const field of DEPENDENCY_FIELDS) {
    const deps = manifest[field] ?? {}
    for (const [name, spec] of Object.entries(deps)) {
      if (!names.has(name) || !spec.startsWith('workspace:')) continue
      // workspace:* → 2.0.1, workspace:^ → ^2.0.1, workspace:~ → ~2.0.1
      const range = spec.slice('workspace:'.length)
      deps[name] = range === '^' || range === '~' ? range + version : version
      console.log(`${manifest.name}: ${field}.${name} ${spec} → ${deps[name]}`)
    }
  }
  writeFileSync(path, JSON.stringify(manifest, null, 2) + '\n')
}
