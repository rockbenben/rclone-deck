# Rclone Deck · rclone 文件同步与管理面板

> 比较本地与云端文件，先预览差异，再复制或单向同步。

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE) [![365 开源计划 #041](https://img.shields.io/badge/365%20%E5%BC%80%E6%BA%90%E8%AE%A1%E5%88%92-%23041-1f6feb)](https://github.com/rockbenben/365opensource)

[下载安装包](https://github.com/rockbenben/rclone-deck/releases/latest) · [快速开始](#快速开始) · [版本记录](https://github.com/rockbenben/rclone-deck/releases)

适合已使用 rclone 管理 S3、Cloudflare R2、WebDAV 等远端的用户。需另行安装 [rclone](https://rclone.org/downloads/)，界面支持多语言，默认跟随系统，可在顶栏随时切换 18 种语言（简体中文、繁體中文、English、日本語、한국어、Español、Português brasileiro、Français、Deutsch、Italiano、Русский、العربية、हिन्दी、Bahasa Indonesia、ไทย、Türkçe、Tiếng Việt、বাংলা）。阿拉伯语界面从右至左显示，文件路径保持原来的顺序。操作说明与常用错误摘要随语言切换；未识别的后端消息保留原文，排障详情、文件路径和已有任务名不会被改写。下图为演示文件。

![本地与云端文件的差异比较和复制任务](docs/images/pairs-face.webp)

## 快速开始

1. 安装 rclone 和上方对应平台的安装包，用 `rclone config` 配置自己的远端。Rclone Deck 不管理新远端的密钥。
2. 启动 Rclone Deck。若顶栏显示「后台没能启动」，在「设置」→「rclone 程序在哪」填入本机 rclone 的绝对路径，再重开程序。Windows 可用 `where.exe rclone`，macOS/Linux 用 `command -v rclone` 查找。
3. 在「文件任务」点击「添加位置配对」，选择一个测试用本地目录和对应远端目录。出厂示范路径只是占位；想长期使用，可在「设置」→「任务」改为自己的位置。
4. 选择「复制（保留目标多余文件）」，先点「看差异」或「模拟复制」。可查看两边独有的文件、同名但内容可能不同的文件，以及预计新增、覆盖的文件；此时不会修改文件。
5. 确认无误后再点「开始复制」。需要删除目标多余文件时才选择「单向同步（删除目标多余文件）」，仔细核对方向与范围，可先生成删除清单。

## 主要功能

- **文件任务**：记住常用配对及各自的操作方向，临时配对可以不保存。复制会保留目标多余文件；单向同步需要明确确认删除范围。
- **差异与对账**：显示本地独有、远端独有及同名但可能不同的文件；能判断时标出较新的一边，无法判断时不猜测。
- **文件浏览**：支持两栏比较、上传、下载、改名和删除；本地单栏图片可看缩略图和大图，常用目录可排序并在系统文件管理器打开。
- **运行记录**：结果中查看文件数、数据量、用时及分页清单，每次运行都有日志。rclone 仅保留近期传输记录，清单不完整时会标明实际取得的路径数。
- **本地配置**：自动启动 rclone 后台，密码不会显示在界面中，写日志前会脱敏。支持浅色、深色与跟随系统。

## 支持平台

| 平台 | 安装方式 |
| --- | --- |
| Windows 10 / 11 | x64 / ARM64，NSIS `-setup.exe` |
| macOS | Intel / Apple Silicon，`.dmg` |
| Linux | x64 / ARM64，`.AppImage`、`.deb` 或 `.rpm`；需要 Linux 5.3+ 和支持 WebKitGTK 4.1 的发行版 |

rclone 实测版本为 v1.75.1，可接入已配置的 S3、R2、WebDAV 等远端及本地文件夹。新建远端仍需 `rclone config`。Rclone Deck 不是 rclone 的完整前端，不提供挂载盘、加密远端配置等功能。

Windows 安装包未做代码签名，macOS 仅使用 ad-hoc 签名、未公证。请从官方 Releases 获取安装包，并用对应 Release 的 `SHA256SUMS` 核对摘要；macOS 首装请选择 `.dmg`，`.app.tar.gz` 与 `.sig` 由更新器使用。Linux 首次运行 AppImage 可用 `chmod +x <下载的文件>`，没有 FUSE 时可用 `APPIMAGE_EXTRACT_AND_RUN=1 ./<下载的文件>`。

## 使用限制与安全

- **删除与覆盖是两件事。** 复制不清理目标多余文件，但可能覆盖同名文件。同步的确认层默认核对本次范围，不会自动逐项生成删除清单。如需逐名核对，请点「生成删除清单」；清单不一致、预计删除达到目标文件数的一半或源端为空时会阻止同步；目标为空时允许首次传输。浏览文件里的删除/清空也需要确认。
- **默认按大小和修改时间判断差异。** 如需按内容严格核对，可在 `jobs.toml` 的 `[defaults]` 中设置 `check_by_hash = true`，代价是耗时增加。「只比大小」更快，但内容变化后大小相同的文件可能被忽略。
- **缩略图仅限本地。** 只在滚动到可视区域时加载，每批 200 格，超过 8 MB 不生成缩略图。云端只展示名称，避免为了预览而下载完整对象。
- **修改配置需要重启。** 按配对记住的动作和浏览状态会在重新打开时恢复；已有远端只支持修改类型、存储商、地址和区域，凭据仍由 rclone 管理。

## 配置、更新与帮助

「设置 → 版本与更新」默认不会自动检查，下载与安装需要主动确认。macOS / Linux 安装更新后需退出再打开程序。日志路径可在顶栏「日志目录」复制。

macOS 默认配置与运行记录位于 `~/Library/Application Support/rclone-deck`；Linux 的配置位于 `$XDG_CONFIG_HOME/rclone-deck`，运行记录位于 `$XDG_DATA_HOME/rclone-deck`，未设置环境变量时分别采用 `~/.config` 和 `~/.local/share`。也可通过绝对路径 `RCLONE_DECK_HOME` 统一位置。Linux 打开目录需要 `xdg-open`。macOS 面板退出或崩溃后由守护器清理后台进程；若守护器也被强制终止，按提示手动关闭遗留的 rclone。

遇到问题时，请提供系统和程序版本、可复现操作及脱敏日志，提交到 [GitHub Issues](https://github.com/rockbenben/rclone-deck/issues)。开发与构建见 [CONTRIBUTING.md](CONTRIBUTING.md)。

## 关于 365 开源计划

[365 开源计划](https://github.com/rockbenben/365opensource) 的第 **#041** 个项目——一个人 + AI，一年 300+ 个开源项目。

[提交你的需求 →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)
