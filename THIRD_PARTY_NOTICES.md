# OrcaRipple 第三方许可与分发范围

当前仓库提供桌面源码、独立绘制的标识及许可。下列清单同时列出开发树中发现的组件，便于核对后续源码和安装包。各平台实际包含的文件以对应发行版的清单为准。

## 随文档提供的许可

| 来源                                                                                                     | 权利人与版本                                | 处理方式                                                                                  |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [Orca](https://github.com/stablyai/orca/blob/34283ef696c52425cdcc9b72a966585890ca8aef/LICENSE)           | Lovecast Inc.，2026，stablyai/orca v1.4.327 | [LICENSE](LICENSE-Orca) 保留 MIT 全文、版权、许可条件和免责声明。                         |
| [pstack](https://github.com/cursor/plugins/blob/572c11662fb2a377c3704d21a73bd0ab1034459f/pstack/LICENSE) | Lauren Tan，2026                            | [LICENSE-pstack](LICENSE-pstack) 保留 MIT 全文。[NOTICE](NOTICE) 列出参考的五项工作流程。 |

## 标识、图标与媒体

- **OrcaRipple 标识**。wwsh704，2026，MIT。公开版使用独立绘制的圆珠与同心涟漪。上游 [Orca 标识](https://github.com/stablyai/orca/blob/v1.4.327/resources/logo.svg) 仅用于说明项目来源。名称、商标和服务条款分别由权利人管理。
- **界面图标**。Lucide React 0.577.0 的许可文件包含 Lucide Contributors 的 ISC 和 Cole Bemis 的 Feather MIT 声明，两部分均需保留。见 [Lucide 许可](https://github.com/lucide-icons/lucide/blob/0.577.0/LICENSE)。
- **替代媒体**。wwsh704，2026，MIT。本分支自行生成 235 项替代资源，包括字母标记、机器人头像、装饰图形、引导示意动画及 9 项短提示音。保留文件名与服务名称用于兼容和识别。原版对应媒体未随仓库提供，其他代码中涉及各服务的名称、图形及商标归其权利人所有。

## 字体

以下字体随上游提供 SIL Open Font License 1.1 声明。分发字体时保留相应版权及 OFL 原文，衍生字体继续使用 OFL，检查保留字体名称和子集改名要求，禁止单独出售字体文件。

| 字体                         | 上游提供的权利人信息                     | 对应声明                                                                                                                                                                                                                                                   |
| ---------------------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Geist                        | Vercel，2023，与 Basement Studio 合作    | [站点声明](https://github.com/stablyai/orca/blob/v1.4.327/docs/site/THIRD_PARTY_NOTICES.md)                                                                                                                                                                |
| Geist Mono                   | The Geist Project Authors，2024          | [GeistMono-OFL](https://github.com/stablyai/orca/blob/v1.4.327/mobile/assets/fonts/GeistMono-OFL.txt)                                                                                                                                                      |
| Fira Code                    | The Fira Code Project Authors，2014–2020 | [FiraCode-OFL](https://github.com/stablyai/orca/blob/v1.4.327/mobile/assets/fonts/FiraCode-OFL.txt)                                                                                                                                                        |
| JetBrains Mono               | The JetBrains Mono Project Authors，2020 | [JetBrainsMono-OFL](https://github.com/stablyai/orca/blob/v1.4.327/mobile/assets/fonts/JetBrainsMono-OFL.txt)                                                                                                                                              |
| Noto Sans Symbols 2 终端子集 | The Noto Project Authors，2022           | [NotoSansSymbols2-OFL](https://github.com/stablyai/orca/blob/v1.4.327/mobile/assets/fonts/NotoSansSymbols2-OFL.txt)                                                                                                                                        |
| Symbols Nerd Font Mono       | Ryan L McIntyre，2014，按附带声明记录    | [桌面声明](https://github.com/stablyai/orca/blob/v1.4.327/src/renderer/src/assets/fonts/SymbolsNerdFontMono-OFL.txt)及[移动端声明](https://github.com/stablyai/orca/blob/v1.4.327/mobile/assets/fonts/SymbolsNerdFontMono-OFL.txt)，打包前另核组合字形来源 |

## 随源码保留的声明

下表路径均相对于 [Orca v1.4.327 源码树](https://github.com/stablyai/orca/tree/v1.4.327)。复制对应代码、样式或数据时保留其声明，修改时按各许可注明变更。

| 组件                                     | 署名与许可                                               | 需保留的材料                                                                                                                                    |
| ---------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| xterm.js 及其附加模块                    | xterm.js authors、SourceLair 等，MIT                     | `src/packages/xterm/LICENSE` 及各 `addons/*/LICENSE`                                                                                            |
| VS Code 默认主题、GitHub 主题            | Microsoft Corporation、Primer，各自 MIT                  | [两个主题目录](https://github.com/stablyai/orca/tree/v1.4.327/resources/plugins/launch)中的 LICENSE 和非官方移植说明                            |
| Expo 双向音频                            | Cantab Research Ltd.，MIT                                | `mobile/packages/expo-two-way-audio/LICENSE`                                                                                                    |
| shadcn                                   | shadcn，MIT                                              | `resources/licenses/shadcn/LICENSE-MIT`                                                                                                         |
| GitHub、GitLab 表情名称及 Emojibase 数据 | GitHub, Inc.、GitLab B.V.、Miles Johnson，各自 MIT       | `resources/licenses` 中 `github-emoji-names`、`gitlab-emoji-names`、`emojibase-data` 的 LICENSE。名称数据的授权范围与图像分开核对。             |
| SCOWL 拼写词表                           | Kevin Atkinson 及组成词表的权利人                        | [完整 Copyright](https://github.com/stablyai/orca/blob/v1.4.327/resources/licenses/scowl/Copyright)，保留各组成部分的独立条件                   |
| opencc-js 1.4.2                          | The nk2028 Project，MIT。opencc-data 字典适用 Apache-2.0 | [原始声明目录](https://github.com/stablyai/orca/tree/v1.4.327/resources/licenses/opencc-js)中的 LICENSE、Apache-2.0、第三方说明和适用的修改声明 |

## 构建与二进制再分发

- **Electron 和桌面依赖**。Electron 45.8.2、Monaco Editor 0.55.1、node-pty 1.1.0 采用 MIT。安装包需保留 Electron 及 Chromium 第三方许可，核对 Electron、Node、Bun、WebKit、原生扩展和辅助程序实际随包内容。项目对 node-pty 有补丁，需要保留来源和补丁。JavaScript 打包会带入部分开发依赖，需同时核对产物、锁文件、Rust crates 和平台专用模块。
- **搜索工具**。`@vscode/ripgrep-universal` 1.18.0 对应 ripgrep 15.0.0，提供 MIT 或 Unlicense。保留 [ripgrep 声明目录](https://github.com/stablyai/orca/tree/v1.4.327/resources/licenses/ripgrep)中的 PCRE2、SLJIT 和 Rust crate 声明。Linux 相关产物还要核对 musl、jemalloc、LLVM libunwind 及 LLVM 例外。远程运行包也需携带适用声明。
- **HEIC 转换**。上游 [heic-to 说明](https://github.com/stablyai/orca/tree/v1.4.327/resources/licenses/heic-to) 列出 heic-to 1.6.7（LGPL-3.0 或后续版本）、libheif 与 libde265（LGPL-3.0）。分发时附 LGPL 和 GPL 全文、版权与使用声明，提供对应版本的库源码、修改及必要构建材料，保留独立可替换模块和替换说明，允许为调试库修改而进行必要的逆向工程。需在实际安装包中验证替换方式。
- **模型与服务**。`@anthropic-ai/claude-agent-sdk` 0.3.346 的 LICENSE.md 指向 [Anthropic 法律条款](https://code.claude.com/docs/en/legal-and-compliance)。上游 `pnpm-workspace.yaml` 排除了该 SDK 的平台 CLI 可选依赖，使用本机提供的 Claude CLI。SDK、平台 CLI、模型文件和服务账号分别受提供方条件约束。公开构建将 SDK 作为开发依赖，由桌面用户首次使用时确认从 npm 安装固定版本。服务使用与转发 SDK 文件的授权范围分别核对。
- **平台模块**。`@vscode/windows-process-tree` 0.8.0 和 `@transcribe-cpp/win32-x64-cpu-vulkan` 0.6.0 的包元数据标注 MIT。Windows 的 ConPTY、OpenConsole、进程树、注册表及安全模块，离线转写组件和 GPU 运行库需按目标架构检查实际二进制、动态链接库、许可文本和源码提供义务。尚未完成 Windows 包级核验。

## Mac arm64 实际打包核对

- 旧版验包检出 `@anthropic-ai/claude-agent-sdk` 0.3.346。其许可保留全部权利，参见 [SDK 条款](https://platform.claude.com/docs/en/agent-sdk/overview)及[商业条款](https://www.anthropic.com/legal/commercial-terms)。本分支改为运行时按用户确认安装，发行验收需同时检查应用资源、后台进程和 AOT 产物。
- [serve-sim 0.1.50](https://github.com/EvanBacon/serve-sim/tree/39c0664523a870662cae3fa39e449836261f85ca) 的 [Apache-2.0 原文](resources/licenses/serve-sim/LICENSE)随仓库提供。Koffi 3.3.6 及同版原生模块使用 `koffi/LICENSE.txt`，转写库 `@transcribe-cpp/darwin-arm64-metal` 0.6.0 内的 `licenses` 目录另附主库、ggml、miniz 和 Silero VAD 声明。
- [heic-to 1.6.7 源码](https://github.com/hoppergee/heic-to/tree/78345a3fcdb4a1d70d513fce2646aeff0127f7ba)含构建说明。实测解码器版本为 [libheif 1.23.7](https://github.com/strukturag/libheif/tree/v1.23.7) 和 [libde265 1.0.16](https://github.com/strukturag/libde265/tree/v1.0.16)。发布二进制时须附对应源码、构建说明及模块替换指引。
- `app.asar.unpacked/out/renderer/assets` 包含独立的 `heic-to` 脚本。`app.asar.unpacked/resources/licenses/heic-to` 保存 LGPL、GPL 和模块替换说明。发布前还需核实确切版本的对应源码、依赖与构建材料，验证替换后的运行与签名。
- 项目声明、pstack、Electron 与 Chromium 的许可随包复制到 `Contents/Resources`。Node 模块 `ssh2` 自带 LICENSE，内部包 `@orca/process-host` 来自上游 MIT 源码。实际随包的 Bun、原生转写、浏览器工具和编译进脚本的间接依赖还需完成发行级声明核查。

发布源码和二进制时分别记录组件版本、来源、修改、许可文本路径与适用平台。发现遗漏可通过 [Issues](https://gitee.com/wwsh704/orca-ripple/issues) 提供文件路径、对应版本和许可来源。
