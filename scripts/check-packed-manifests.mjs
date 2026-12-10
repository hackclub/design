// Checks the package.json inside each packed tarball before publishing.
// Every dependency on a package from this repo must point at the release
// version, so a stale bun.lock can't write workspace:* out as an unpublished
// version.
//
// Usage: node scripts/check-packed-manifests.mjs <pack-dir> <version>
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const [packDir, version] = process.argv.slice(2)
if (!packDir || !version) {
  console.error(
    'Usage: node scripts/check-packed-manifests.mjs <pack-dir> <version>'
  )
  process.exit(2)
}

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies'
]

// Reads one file out of a .tgz without extracting it to disk
const readFromTarball = (tarball, wanted) => {
  const tar = gunzipSync(readFileSync(tarball))
  const field = (header, start, length) =>
    header
      .subarray(start, start + length)
      .toString('utf8')
      .replace(/\0.*$/s, '')
  let offset = 0
  let longName = null
  while (offset + 512 <= tar.length) {
    const header = tar.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break
    const size = parseInt(field(header, 124, 12).trim() || '0', 8)
    const type = field(header, 156, 1)
    const prefix = field(header, 345, 155)
    const body = tar.subarray(offset + 512, offset + 512 + size)
    let name =
      longName ??
      (prefix ? `${prefix}/${field(header, 0, 100)}` : field(header, 0, 100))
    longName = null
    if (type === 'x') {
      // PAX extended header: may override the next entry's path
      const path = body.toString('utf8').match(/^\d+ path=(.*)$/m)
      if (path) longName = path[1]
    } else if (type === 'L') {
      longName = body.toString('utf8').replace(/\0.*$/s, '')
    } else if (
      (type === '0' || type === '') &&
      name.replace(/^\.\//, '') === wanted
    ) {
      return body.toString('utf8')
    }
    offset += 512 + Math.ceil(size / 512) * 512
  }
  throw new Error(`${tarball}: ${wanted} not found`)
}

const tarballs = readdirSync(packDir)
  .filter(file => file.endsWith('.tgz'))
  .map(file => join(packDir, file))
if (tarballs.length === 0) {
  console.error(`No .tgz files found in ${packDir}`)
  process.exit(1)
}

const manifests = tarballs.map(tarball => ({
  tarball,
  manifest: JSON.parse(readFromTarball(tarball, 'package/package.json'))
}))
const releasedNames = new Set(manifests.map(({ manifest }) => manifest.name))

const errors = []
for (const { tarball, manifest } of manifests) {
  if (manifest.version !== version) {
    errors.push(
      `${tarball}: ${manifest.name} is version ${manifest.version}, expected ${version}`
    )
  }
  for (const field of DEPENDENCY_FIELDS) {
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
      if (spec.startsWith('workspace:')) {
        errors.push(`${tarball}: ${field}.${name} is still "${spec}"`)
      } else if (
        name.startsWith('@hackclub/') &&
        releasedNames.has(name) &&
        spec.replace(/^[\^~=]/, '') !== version
      ) {
        errors.push(
          `${tarball}: ${field}.${name} is "${spec}", expected ${version}`
        )
      }
    }
  }
}

if (errors.length > 0) {
  for (const error of errors) console.error(`::error::${error}`)
  process.exit(1)
}
console.log(`All ${manifests.length} packed manifests depend on ${version}`)
