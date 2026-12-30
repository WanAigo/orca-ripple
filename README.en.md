# OrcaRipple

[中文说明](README.md) · [Upstream Orca v1.4.327](https://github.com/stablyai/orca/releases/tag/v1.4.327)

OrcaRipple is an independent community fork of Orca maintained by wwsh704. It adds draft completions, prompt editing, configurable work modes, send shortcuts and encrypted local backups. It has no official affiliation with stablyai or Lovecast Inc.

## [OrcaRipple 1.4.327-fe403370](https://github.com/wangshuhang74/orca-ripple/releases/tag/v1.4.327-fe403370)

[Windows x64](https://github.com/wangshuhang74/orca-ripple/releases/download/v1.4.327-fe403370/OrcaRipple-1.4.327-fe403370-windows-x64-setup.exe) · [macOS Apple silicon](https://github.com/wangshuhang74/orca-ripple/releases/download/v1.4.327-fe403370/OrcaRipple-1.4.327-fe403370-macos-arm64.dmg) · [Checksums and installation notes](https://github.com/wangshuhang74/orca-ripple/releases/tag/v1.4.327-fe403370)

This build fixes Codex discovery for completions, prompt editing and model benchmarks on Windows with only the Codex desktop app installed. Both platforms use the upstream whale silhouette with two ripples. The macOS app menu shows OrcaRipple and the menu bar uses a monochrome whale.

## Build and use

This repository provides source code. The [Chinese guide](README.md) covers setup, keyboard shortcuts, migration, build prerequisites and validation status. Use a Git checkout with Node.js 24, pnpm 12.18.0 and Bun 1.5.0. On macOS, install Xcode command line tools and the Rust toolchain before building.

```sh
pnpm install --frozen-lockfile
pnpm -C mobile install --frozen-lockfile
pnpm run build:desktop:ci
```

See the [Windows x64 guide](docs/readme/OrcaRipple-Windows.md) for native prerequisites and installer checks. The Windows writing fix was confirmed on a Windows PC. Cross-platform migration still needs verification. The desktop build asks for confirmation before downloading the pinned Claude Agent SDK when first needed. Backups may include private conversations and project information. Test restores with synthetic data and keep the password separate from the archive.

## Attribution and feedback

The repository includes the [MPL 2.0 text](LICENSE), the [MIT license for Orca](LICENSE-Orca) by Lovecast Inc. and the [MIT license for pstack](LICENSE-pstack) by Lauren Tan. See [NOTICE](NOTICE) and [third-party notices](THIRD_PARTY_NOTICES.md) for attribution and binary distribution requirements. Report issues with the platform, version and sanitized reproduction steps on [GitHub](https://github.com/wangshuhang74/orca-ripple/issues) or [Gitee](https://gitee.com/wwsh704/orca-ripple/issues).
