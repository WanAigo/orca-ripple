const { execFileSync } = require('node:child_process')
const { createHash } = require('node:crypto')
const { mkdtempSync, readFileSync, rmSync } = require('node:fs')
const { createRequire } = require('node:module')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')

// Pin the approved whale and two ripples independently of the files being packaged.
const dark = 'b8bf9123e86718e81f01e5a7bd674373d77dc3a6c81f4f3d5063ebdff4960bd5'
const light = 'd3550273b81c6ec0e01fe6c1a58cb5d9301dbabf6fdacacf0ea6be31524eef7d'
const icns = '1760827181f4c8b2b9faa1ff061ac3c516ced5ea2e24846126fca67d722c9305'
const ico = '46f71f504ced58001a1c0e7b181c04b80bdcef03926cdd30ab175846aa717c08'

function checkedFile(path, expected) {
  const bytes = readFileSync(path)
  if (createHash('sha256').update(bytes).digest('hex') !== expected) {
    throw new Error(`Unexpected OrcaRipple icon: ${path}`)
  }
  return bytes
}

function verifyPackagedIcons(resources, platform) {
  const assets = join(resources, 'app.asar.unpacked', 'resources')
  checkedFile(join(assets, 'icon.png'), dark)
  if (platform === 'darwin') {
    const plist = join(resources, '..', 'Info.plist')
    const name = execFileSync(
      '/usr/bin/plutil',
      ['-extract', 'CFBundleIconFile', 'raw', '-o', '-', plist],
      { encoding: 'utf8' }
    ).trim()
    if (name !== 'icon.icns') {
      throw new Error(`Unexpected CFBundleIconFile: ${name}`)
    }
    checkedFile(join(resources, name), icns)
    checkedFile(join(assets, 'app-icons', 'orcaripple-light.png'), light)
    checkedFile(join(assets, 'app-icons', 'orcaripple-dark.png'), dark)
  }
}

function verifyWindowsIcon(path) {
  const builderRequire = createRequire(require.resolve('app-builder-lib'))
  const { NtExecutable, NtExecutableResource, Resource, Data } = builderRequire('resedit')
  const source = checkedFile(resolve(__dirname, '../../../resources/build/icon.ico'), ico)
  const expected = Data.IconFile.from(source).icons
  const executable = NtExecutable.from(readFileSync(path), { ignoreCert: true })
  const entries = NtExecutableResource.from(executable).entries
  const groups = Resource.IconGroupEntry.fromEntries(entries)
  if (!groups.length) {
    throw new Error(`Missing icon group in ${path}`)
  }
  for (const group of groups) {
    if (group.icons.length !== expected.length) {
      throw new Error(`Wrong icon count in ${path}`)
    }
    for (const { width, height, data } of expected) {
      const slot = group.icons.find((item) => item.width === width && item.height === height)
      const image = entries.find(
        (entry) => entry.type === 3 && entry.lang === group.lang && entry.id === slot?.iconID
      )
      if (!image || !Buffer.from(image.bin).equals(Buffer.from(data.bin))) {
        throw new Error(`Unexpected ${width || 256}px icon in ${path}`)
      }
    }
  }
}

function verifyInstallerIcons(installer, sevenZa) {
  verifyWindowsIcon(installer)
  const directory = mkdtempSync(join(tmpdir(), 'orcaripple-icons-'))
  try {
    const icon = 'resources/app.asar.unpacked/resources/icon.png'
    execFileSync(sevenZa, [
      'x',
      '-t7z',
      '-mmt=2',
      `-o${directory}`,
      installer,
      'OrcaRipple.exe',
      icon
    ])
    verifyWindowsIcon(join(directory, 'OrcaRipple.exe'))
    checkedFile(join(directory, icon), dark)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

module.exports = { verifyPackagedIcons, verifyInstallerIcons, verifyWindowsIcon }
