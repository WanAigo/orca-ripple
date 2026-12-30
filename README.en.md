# OrcaRipple

[中文说明](README.md) · [Upstream Orca v1.4.327](https://github.com/stablyai/orca/releases/tag/v1.4.327)

OrcaRipple is an independent community fork of Orca maintained by wwsh704. It adds draft completions, prompt editing, configurable work modes, send shortcuts and encrypted local backups. It has no official affiliation with stablyai or Lovecast Inc.

## Build and use

This repository provides source code. The [Chinese guide](README.md) covers setup, keyboard shortcuts, migration, build prerequisites and validation status. Use a Git checkout with Node.js 24, pnpm 12.18.0 and Bun 1.5.0. On macOS, install Xcode command line tools and the Rust toolchain before building.

```sh
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm run build:desktop:ci
```

See the [Windows x64 guide](docs/readme/OrcaRipple-Windows.md) for native prerequisites and installer checks. Windows installation and migration still require verification on Windows. The desktop build asks for confirmation before downloading the pinned Claude Agent SDK when first needed. Backups may include private conversations and project information. Test restores with synthetic data and keep the password separate from the archive.

## Attribution and feedback

The repository includes the [MPL 2.0 text](LICENSE), the [MIT license for Orca](LICENSE-Orca) by Lovecast Inc. and the [MIT license for pstack](LICENSE-pstack) by Lauren Tan. See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution and binary distribution requirements. Report issues with the platform, version and sanitized reproduction steps on [GitHub](https://github.com/wangshuhang74/orca-ripple/issues) or [Gitee](https://gitee.com/wwsh704/orca-ripple/issues).
