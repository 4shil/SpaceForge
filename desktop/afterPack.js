const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack(context) {
  const source = path.resolve(context.packager.projectDir, '..', 'apps', 'editor', '.next', 'standalone')
  const target = path.join(context.appOutDir, 'resources', 'standalone')
  console.log(`[afterPack] Copying standalone server (including node_modules): ${source} -> ${target}`)
  fs.rmSync(target, { recursive: true, force: true })
  fs.cpSync(source, target, {
    recursive: true,
    dereference: true,
    filter: (src) => !src.endsWith('tsconfig.tsbuildinfo'),
  })
  const check = path.join(target, 'node_modules', 'next', 'package.json')
  if (!fs.existsSync(check)) {
    throw new Error(`[afterPack] Missing expected dependency after copy: ${check}`)
  }
  console.log('[afterPack] Verified standalone node_modules/next is present.')
}
