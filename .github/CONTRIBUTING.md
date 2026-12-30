# 参与 OrcaRipple 开发

请先阅读[项目说明](../README.md)和[架构](../docs/ARCHITECTURE.md)。提交改动时注明平台、复现步骤与验证范围，使用合成数据并检查提交中是否混入本机路径或对话。请将上游通用问题与本分支特有改动分别说明。

## Targeting local tests

使用 `pnpm test <文件> --maxWorkers=2` 运行关联测试。提交前用 `pnpm check:changed --base=<基线提交> --maxWorkers=2` 核对变动。当前仓库只支持本地开发构建，第三方资源需按[清单](../THIRD_PARTY_NOTICES.md)处理。
