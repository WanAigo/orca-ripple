# OrcaRipple

<img src="resources/app-icons/orcaripple-dark.png" width="88" alt="OrcaRipple 深色图标"> <img src="resources/app-icons/orcaripple-light.png" width="88" alt="OrcaRipple 浅色图标">

OrcaRipple 是基于 [Orca](https://github.com/stablyai/orca) 的独立社区分支。我们在日常开发中经常需要补充一段需求、调整发给智能体的指令，或者换一台电脑继续工作。这个分支围绕这几个场景改进了聊天输入和本地备份。

**当前发布进度**　这里提供桌面开发源码、构建说明与许可。尚无通过本分支验收的公开安装包。本分支用独立绘制的图形、角色、引导示意图和合成音效替换了上游媒体。

上游由 **stablyai** 维护，基线为 [v1.4.327](https://github.com/stablyai/orca/tree/v1.4.327)，对应提交 [`34283ef696c52425cdcc9b72a966585890ca8aef`](https://github.com/stablyai/orca/commit/34283ef696c52425cdcc9b72a966585890ca8aef)。本分支由 [wwsh704](https://gitee.com/wwsh704) 独立维护，与上游团队无官方隶属关系，版本、支持和发布由本项目负责。

## 与上游相比，日常使用有哪些变化？

多智能体会话、集成终端、工作区和远程开发能力来自 Orca。OrcaRipple 主要改进以下环节。

| 使用场景             | 上游提供的基础         | OrcaRipple 的改动                                                             |
| -------------------- | ---------------------- | ----------------------------------------------------------------------------- |
| 需求写到一半         | 聊天输入框与会话上下文 | 在草稿末尾预览多条续写候选，分别设置续写和整段增强使用的模型与上下文范围      |
| 发送前整理草稿       | 编辑聊天消息           | 用魔法棒选择改写策略，预览结果后再采用，也可保存自己的提示词模板              |
| 快速确认与发送       | 键盘输入和消息发送     | 分开操作切换候选、只接受、发送草稿、接受并发送                                |
| 多次重复同一工作约定 | 工作区与本地会话历史   | 从历史中整理建议，经审核后按工作区或全局启用，也可停用、拒绝或查看 Skill 草稿 |
| 更换开发电脑         | 本地项目与会话数据     | 创建加密快照，离线浏览档案，预览路径映射和冲突后选择性合并                    |

## 续写与发送

在设置中打开「智能续写」，将光标放在草稿末尾。候选出现后，可以先切换措辞，再决定是否写入。关闭自动续写后，仍能手动增强整段草稿。

| 操作                         | 快捷键                                                  |
| ---------------------------- | ------------------------------------------------------- |
| 切换到下一条或上一条候选     | `Tab` 或 `Shift + Tab`                                  |
| 把当前候选写入草稿，继续编辑 | `Enter`                                                 |
| 收起候选                     | `Esc`                                                   |
| 直接发送当前草稿             | 连按两次 `Enter`                                        |
| 在末尾接受当前候选并发送     | macOS 用 `⌘ + Enter`，Windows 设计键位为 `Ctrl + Enter` |

已经接受的文字会成为草稿的一部分。Windows 键位尚待实机验证。

## 两个开发场景

### 用魔法棒把问题写清楚

假设你写下「列表返回后位置丢了，帮我修一下」。选择「深度优化 Sharpen」，可以在预览里检查改写后的需求是否包含复现步骤和验收条件。例如：

> 从列表滚动到中段，打开详情再返回。先复现位置丢失，检查路由返回和列表重新加载的先后顺序。修复后按相同步骤验证，确认原来的条目仍在视区内，并说明验证结果。

如果需要先弄清需求，可以选择「反向采访」，让智能体每轮只问一个影响决策的问题。以上是示例，具体改写取决于草稿和模型。

### 让工作约定只在相关项目生效

例如，你在同一个项目里多次提醒「修复后请从原入口重试」。打开「AI 工作模式」，查看从本地历史整理出的建议和来源。可以把建议编辑成「修复后按原步骤重试，写明实际结果和未验证项」，批准后仅在当前工作区启用。若团队流程变化，随时可以停用这条规则。

## 首次使用 Claude

首次启动 Claude 结构化会话或复制相关历史时，桌面端会询问是否下载 `@anthropic-ai/claude-agent-sdk` 0.3.346。确认后从 npm 官方仓库下载约 1.6 MB，核对 SHA512、解压并验证入口文件的 SHA256，保存在用户主目录下的 `.orcaripple/claude-sdk/0.3.346`。安装需系统 `tar`。安装器保留原始说明与许可，适用 [Anthropic 商业条款](https://www.anthropic.com/legal/commercial-terms)。Claude CLI 和服务认证需另行准备。

取消、离线或校验失败时可再次启动 Claude 重试。同一桌面实例的并发请求共享一次安装。安装后可复用本地 SDK，推理仍取决于服务网络。其他智能体可单独使用。后台服务或无界面进程仅加载已验证的 SDK，请先在同一主机和用户的桌面端完成安装。开发时的 SDK 用于类型和测试，运行时使用独立安装目录。

模型请求可能包含草稿、选定规则和设定轮数内的近期问答。使用本机客户端也可能调用远程模型。处理敏感项目时，请先核对模型服务地址、上下文范围及服务商的数据处理方式。

## 备份、恢复与迁移

1. 在源机选择备份位置，设置至少 12 个字符的口令，执行「全量备份」。此后可手动更新或开启每日自动备份。单独保管口令。
2. 在目标机先备份现有数据，再进入「跨电脑合并导入」（早期 Mac 版显示「跨 Mac 合并导入」），选择快照并预览时间、文件数量、大小和路径。确认磁盘空间足够后解密到私有目录。
3. 先浏览档案，再选择来源应用和迁入范围。可选项目与工作区、Orca 会话与 Bot、Codex 本地历史与附件、插件及配置。逐项核对路径映射和冲突。其他智能体的历史可在档案中查看。
4. 确认计划后退出 Codex，重启 OrcaRipple。程序会重新检查冲突并执行迁入。核对项目、会话和附件，启动 Codex 检查索引。保留原快照和结果中列出的回滚目录，遇到冲突先停止写入并检查提示。

快照使用 scrypt 派生密钥和 AES-256-GCM 加密。每日备份通过 Electron `safeStorage` 在本机保护口令。程序过滤部分凭据文件与敏感字段，聊天、附件、代码和解密后的档案仍可能含私密信息。请在目标机重新配置凭据，勿将备份、解密目录或聊天原文附到公开 Issue。

## 安装与升级

发布后请从本仓库的 [Releases](https://gitee.com/wwsh704/orca-ripple/releases) 选择对应系统和架构。上游版本号仅标记来源，安装以 OrcaRipple 发布页的版本、签名状态和验证记录为准。

若提供分卷，下载同一版本、同一架构的全部分卷，先逐卷核对 SHA256，按该版本说明依次合并，再校验完整安装包。macOS 可用 `shasum -a 256 文件名`，Windows PowerShell 可用 `Get-FileHash -Algorithm SHA256 文件名`。校验通过后，macOS 打开 DMG 并将 OrcaRipple 拖入「应用程序」，Windows 运行对应的 x64 安装程序。

升级前先备份并退出应用，核对发行说明中的数据格式和迁移要求。只替换同名的 OrcaRipple，保留原版 Orca 和原始数据，确认历史可正常打开后再清理旧副本。

## 构建条件和验证进度

构建使用 Git 检出的源码和同一提交的锁文件。CLI 和桌面构建从 Git 读取提交号，请保留 `.git` 目录。开发基线使用 Node.js 24（至少 24.16.0）、pnpm 12.18.0、Bun 1.5.0、Python 3 和 Rust 1.101.0。macOS 需 Xcode 命令行工具，Windows x64 需 Visual Studio 2022 C++ 桌面开发工具、Windows SDK 和 Rust MSVC 工具链。

### 准备源码

```sh
git clone https://github.com/wangshuhang74/orca-ripple.git
cd orca-ripple
```

源码包含 235 个替代资源。智能体、浏览器和集成服务用字母标记区分，Bot 使用几何机器人头像。入门页使用界面示意动画，提示音为独立合成的短音效。文件路径延续上游命名以支持已有设置。仓库省略上游发布工作流和站点主体。终端样例保留控制序列，使用脱敏文本。会话解析与凭据测试使用合成数据。

跨版本测试需要上游 v1.4.199、v1.4.304 和 v1.4.326 标签，获取方式见[单元测试工作流](.github/workflows/unit-tests.yml)。在 macOS 上测试 WSL 退出钩子时，请将 Bash 5 放在 PATH 中的系统 Bash 之前。

本分支的 Mac 与 Windows 客户端关闭上游自动更新，升级请手动核对发行页。备份、导入和工作模式历史查询由独立工作线程处理。每日备份按下次计划时间执行，窗口隐藏时暂停设置页轮询。

### 本地构建与公开发布的边界

打包入口要求 `--publish never`，本地脚本已指定此选项。本地构建时请使用没有个人信息的独立路径，重新编译 node-pty、Bun AOT 和缓存。完成传递依赖许可及签名验收前，请仅在本地测试构建产物。详见[第三方清单](THIRD_PARTY_NOTICES.md)。

### 构建桌面应用

在源码根目录运行以下命令，以 Apple Silicon 本地构建为例。使用本机版本的 SQLite 源码压缩包时，将 `ORCARIPPLE_SQLITE_ARCHIVE` 指向与 `config/scripts/native-build/macos/sqlite-macos.json` 一致的文件，构建脚本会比对 SHA256。默认联网下载。

```sh
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm run build:desktop:ci
export ORCA_COMPUTER_MACOS_SIGN_IDENTITY=- CSC_NAME=- CSC_IDENTITY_AUTO_DISCOVERY=false
pnpm run build:native
pnpm run build:desktop:bun-aot --release-asset --smoke --out-dir .build/bun-aot-runtime
pnpm run ensure:electron-runtime
export ORCA_BUNDLED_BUN_AOT_RUNTIME=.build/bun-aot-runtime/orca-runtime-darwin-arm64
node config/scripts/desktop-distribution/macos/build-mac-local.mjs dmg --arm64
```

本地 Mac 构建沿用 `OrcaPlus.app` 的内部名称和数据目录，界面显示为 OrcaRipple。已安装开发版的用户请先备份，在隔离的测试账户中验证。Windows x64 用户可双击 `config\build-OrcaRipple-x64.cmd` 或运行 `pnpm run build:win:x64`，在构建目录用 `pnpm run verify:win:x64` 复验。Windows 启动器和智能体钩子要求 Windows 主机编译。详见 [Windows 构建与验收](docs/readme/OrcaRipple-Windows.md)。

| 范围                    | 当前证据                                                                                                    | 待验证                                                   |
| ----------------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| macOS Apple Silicon     | 前一开发基线已在 Mac 安装并合并数据，上一公开候选版已完成 arm64 验收镜像与合成历史查询验证                  | 安装、升级、签名及公证验证                               |
| Windows x64             | 应用与 CLI 身份、安装器、备份入口和构建脚本已适配，已检查配置                                               | Windows 原生构建、安装卸载、终端、快捷键、凭据和备份恢复 |
| Mac 与 Windows 双向迁移 | Mac 上使用合成 Windows 档案验证跨盘路径、项目冲突、历史去重、补全、分叉、重复导入及回滚，反向已检查路径转换 | Windows 落盘、两机互导与原生索引                         |
| 其他架构及 Linux        | 上游存在相应平台支持                                                                                        | 本分支尚未验收                                           |

## 上游更新与反馈

我们会跟踪 [Orca 发布记录](https://github.com/stablyai/orca/releases)，记录每次采用的标签和提交，在独立分支审查依赖、许可、配置格式与迁移差异。合入前复测聊天输入、原版并存、终端和历史恢复，发布时同步更新基线、验证矩阵及已知限制。

请通过 [Gitee Issues](https://gitee.com/wwsh704/orca-ripple/issues) 反馈，附上版本、系统架构、复现步骤、预期与实际表现。请先删去日志中的账号、路径、密钥与对话内容。

## 许可与标识

Orca 上游版权声明为 `Copyright (c) 2026 Lovecast Inc.`。仓库根目录保留 [MPL-2.0](LICENSE)。既有 Orca 代码和已按 MIT 授权的分支修改保留 [MIT 许可](LICENSE-Orca)，再分发时请保留版权与许可全文。工作模式参考 Lauren Tan 的 [pstack](https://github.com/cursor/plugins/tree/572c11662fb2a377c3704d21a73bd0ab1034459f/pstack)，附[原始 MIT 许可](LICENSE-pstack)。

公开版图标由本分支独立绘制，以黑白金属圆珠和同心涟漪为主体，提供[深色](resources/icon-source/orcaripple-dark.svg)和[浅色](resources/icon-source/orcaripple-light.svg)矢量源文件，采用 [MIT 许可](LICENSE-Orca)。部分资源路径保留上游命名，以兼容既有设置。各商标与品牌权利归原权利人所有。详见 [NOTICE](NOTICE) 和 [第三方许可清单](THIRD_PARTY_NOTICES.md)。
