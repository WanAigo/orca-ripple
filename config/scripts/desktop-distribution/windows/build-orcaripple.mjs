import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { resolvePinnedBunExecutable } from '../../tool-invocation/pinned-bun-executable.mjs'
import { verifyWindowsIcon } from '../verify-desktop-icons.cjs'
import { resolvePnpmCliInvocation } from '../../tool-invocation/pnpm-cli-invocation.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
const dist = join(root, 'dist')
const app = join(dist, 'win-unpacked', 'OrcaRipple.exe')
const installer = join(dist, `OrcaRipple-${pkg.version}-windows-x64-setup.exe`)
const env = {
  ...process.env,
  ORCA_BACKGROUND_LAUNCH: '1',
  CSC_IDENTITY_AUTO_DISCOVERY: 'false',
  CARGO_BUILD_JOBS: '2',
  npm_config_jobs: '2',
  ORCA_BUNDLED_BUN_AOT_RUNTIME: '.build/bun-aot-runtime/orca-runtime-win32-x64.exe',
  ORCA_REQUIRE_BUNDLED_BUN_AOT_RUNTIME: '1'
}

function run(program, args, shell = false) {
  console.log(`> ${basename(program)} ${args.join(' ')}`)
  execFileSync(program, args, { cwd: root, env, windowsHide: true, stdio: 'inherit', shell })
}

function pnpm(...args) {
  const { command, prefixArgs, shell } = resolvePnpmCliInvocation()
  run(command, [...prefixArgs, ...args], shell)
}

function checkHost() {
  if (
    process.platform !== 'win32' ||
    process.arch !== 'x64' ||
    process.env.PROCESSOR_ARCHITEW6432
  ) {
    throw new Error('需要原生 Windows x64 和 x64 Node.js，请在目标机器运行此入口。')
  }
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major !== 24 || minor < 16) {
    throw new Error('需要 Node.js 24.16.0 或更新的 24.x 版本')
  }
  if (
    env.ORCA_LOCAL_BUILD_VERSION ||
    env.ORCA_WINDOWS_ARM64_BUILD === '1' ||
    env.ORCA_WIN_HOURLY === '1' ||
    env.ORCA_WIN_ADHOC === '1'
  ) {
    throw new Error('请使用干净的 x64 本地构建环境，移除跨架构或上游发布变量')
  }
}

function build() {
  const vswhere = join(
    process.env['ProgramFiles(x86)'] ?? 'C:\\Program Files (x86)',
    'Microsoft Visual Studio',
    'Installer',
    'vswhere.exe'
  )
  if (
    !existsSync(vswhere) ||
    !execFileSync(
      vswhere,
      [
        '-products',
        '*',
        '-version',
        '[17.0,18.0)',
        '-requires',
        'Microsoft.VisualStudio.Component.VC.Tools.x86.x64',
        '-property',
        'installationPath'
      ],
      { windowsHide: true, encoding: 'utf8' }
    ).trim()
  ) {
    throw new Error('请安装 Visual Studio 2022 Build Tools 的 C++ 桌面开发工作负载和 Windows SDK')
  }
  run('git', ['--version'])
  run('python', ['--version'])
  run('rustup', ['target', 'list', '--installed'])
  const { command, prefixArgs, shell } = resolvePnpmCliInvocation()
  const version = execFileSync(command, [...prefixArgs, '--version'], {
    cwd: root,
    env,
    shell,
    windowsHide: true,
    encoding: 'utf8'
  }).trim()
  const expected = pkg.packageManager.split('+')[0]
  if (`pnpm@${version}` !== expected) {
    throw new Error(`请先安装 ${expected}，当前为 pnpm@${version}`)
  }
  pnpm('install', '--frozen-lockfile')
  pnpm('-C', 'mobile', 'install', '--frozen-lockfile')
  // spawnSync needs the executable, not the npm .cmd shim on Windows.
  env.ORCAD_BUN_EXECUTABLE ||= resolvePinnedBunExecutable(root) || 'bun'
  pnpm('run', 'build:native')
  pnpm('run', 'build:desktop:ci')
  pnpm(
    'run',
    'build:desktop:bun-aot',
    '--release-asset',
    '--smoke',
    '--out-dir',
    '.build/bun-aot-runtime'
  )
  pnpm('run', 'ensure:electron-runtime')
  pnpm(
    'exec',
    'electron-builder',
    '--config',
    'config/electron-builder.config.cjs',
    '--win',
    'nsis',
    '--x64',
    '--publish',
    'never'
  )
}

async function verify(recheck) {
  const resources = join(dist, 'win-unpacked', 'resources')
  for (const file of [
    installer,
    app,
    ...[
      'app.asar',
      'bin/orcaripple.exe',
      'bin/orcaripple.cmd',
      'bin/orca-agent-hook.exe',
      'bin/orca-administrator-restart.exe',
      'runtime/bun-aot/orca-runtime.exe',
      'LICENSE-Orca',
      'app.asar.unpacked/resources/licenses/pstack/LICENSE',
      'app.asar.unpacked/resources/licenses/pstack/NOTICE'
    ].map((path) => join(resources, path))
  ]) {
    if (!statSync(file).size) {
      throw new Error(`构建产物为空 · ${file}`)
    }
  }
  const pe = Buffer.alloc(4096)
  const file = await open(app, 'r')
  try {
    await file.read(pe, 0, pe.length, 0)
  } finally {
    await file.close()
  }
  const offset = pe.readUInt32LE(0x3c)
  if (pe.readUInt32LE(offset) !== 0x4550 || pe.readUInt16LE(offset + 4) !== 0x8664) {
    throw new Error('应用主程序并非 Windows x64 PE')
  }
  verifyWindowsIcon(app)
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(installer)) {
    hash.update(chunk)
  }
  const checksum = `${hash.digest('hex')}  ${basename(installer)}`
  const sidecar = `${installer}.sha256`
  if (recheck && readFileSync(sidecar, 'utf8').trim() !== checksum) {
    throw new Error('安装包 SHA256 与原始记录不符')
  }
  run(process.execPath, [
    'config/scripts/desktop-distribution/windows/verify-windows-installer-archive.cjs',
    installer
  ])
  run(process.execPath, ['tests/tools/windows-pty-native-capability-smoke/run.mjs', `--exe=${app}`])
  if (!recheck) {
    writeFileSync(sidecar, `${checksum}\n`)
  }
  console.log(`已校验安装包、应用架构与终端原生能力\n${checksum}`)
}

checkHost()
const recheck = process.argv.includes('--verify')
if (!recheck) {
  build()
}
await verify(recheck)
