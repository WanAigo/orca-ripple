# OrcaRipple Windows x64 构建与验收

公开源码用户先按 [README](../../README.md) 完成 Git 检出。请在 Windows x64 上使用完整源码和同一提交的锁文件。普通用户权限即可构建。本地入口生成供验证的 NSIS 安装程序，关闭自动发布，未配置发行签名。

## 准备构建机

将源码置于较短的本地路径，例如 `C:\src\OrcaRipple`。使用 Windows 版 Git、Node.js 24.16.0 以上的 24.x x64 版本、pnpm 12.18.0、Bun 1.5.0、Python 3 和 rustup。安装 Visual Studio 2022 Build Tools，选择「使用 C++ 的桌面开发」、MSVC v143 x64/x86 工具和 Windows SDK。首次构建需联网获取锁定依赖、Electron、Rust 和 NSIS 工具。

在 PowerShell 中核对工具并准备 Rust 工具链。若 pnpm 版本不符，可使用 `npm install -g pnpm@12.18.0` 安装指定版本。

```powershell
git --version
node -p "process.version + ' ' + process.arch"
pnpm --version
bun --version
python --version
rustup toolchain install 1.101.0-x86_64-pc-windows-msvc --profile minimal
```

## 一键构建

双击 `config\build-OrcaRipple-x64.cmd`，或在源码根目录执行以下命令。

```powershell
pnpm run build:win:x64
```

入口先检查系统、Node、pnpm 和 Visual Studio，安装根目录及 `mobile` 的依赖，编译原生组件、桌面资源和 Bun 运行时，再打包并检查 x64 主程序、启动器、许可、安装包内容和 ConPTY 原生能力。遇到失败请保留最早报错，修复依赖后从同一入口重试。

构建成功后，`dist` 中应有 `OrcaRipple-<版本>-windows-x64-setup.exe` 和同名 `.sha256`。保留 `dist\win-unpacked` 及构建依赖，在同一源码目录重新运行以下校验。

```powershell
pnpm run verify:win:x64
```

复验会对照原校验文件并重新运行安装包检查和终端探针。单独传输安装程序时，请在目标机运行 `Get-FileHash -Algorithm SHA256 .\安装包文件名.exe`，与构建机记录逐字比较。

## 手工验收

使用隔离的 Windows 测试账户、空目录和合成会话。记录系统版本、架构、提交号、安装包 SHA256、实际结果和异常。执行以下项目后再决定能否发布。

| 项目       | 操作与预期                                                                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 并存       | 先记录原版 Orca 的安装位置和版本。安装 OrcaRipple 后分别启动，两者快捷方式、任务栏图标、安装目录及卸载项独立。检查 `%APPDATA%\OrcaRipple`、`%LOCALAPPDATA%\OrcaRipple` 和 `%USERPROFILE%\.orcaripple`。        |
| 命令行     | 在设置中注册命令行，重开终端后运行 `where.exe orcaripple`、`orcaripple --help` 和 `where.exe orca`。确认新命令指向 OrcaRipple 的 `resources\bin`，旧命令仍指向原版。                                           |
| 终端与输入 | 在含空格和中文的目录中打开 PowerShell、Git Bash，执行命令并重开会话。使用测试模型检查中文输入法确认、Tab 切换、Esc 取消、Enter 接受、Ctrl+Enter 接受并发送、双回车发送草稿及增强预览。                         |
| 凭据       | 使用测试值保存独立模型设置，重开验证系统安全存储可用。清除测试值后检查状态。导入到另一测试账户后应要求重新配置模型密钥。                                                                                       |
| 双向迁移   | 两台测试机各备份一次，分别在另一端预览、解密、合并和重启。包含 Git 仓库、子工作树、普通文件夹、会话、附件、Bot 与 Codex 历史。检查盘符、中文路径、同名不同内容的会话、重复导入、缺少目标路径、错误口令和取消。 |
| 回滚与冲突 | 导入前另存目标快照。使用测试冲突验证目标被占用时保留本地目录，检查迁入结果和回滚目录。测试时退出 Codex 和其他可能写入相同数据库的进程。                                                                        |
| 升级与卸载 | 使用第二个版本升级，确认原有工作区、偏好和会话可读，再卸载 OrcaRipple。核对原版 Orca、终端服务、CLI 和用户数据仍可用。                                                                                         |

Windows 盘符目录在解密档案中映射到 `Files/Drives/<盘符>/`，UNC 路径映射到 `Files/Shares/<服务器>/<共享名>/`，Mac 绝对路径映射到 `Files/` 下的对应层级。首次迁移建议使用保留在档案中的模式。选择迁至用户目录时，已有目标或来源不兼容会在预览中提示。Windows 禁止的文件名会使导入停止，先在源端测试副本中改名再生成快照。符号链接受系统权限限制，迁入前检查 `issues.json`。
