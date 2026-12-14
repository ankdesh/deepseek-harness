<!-- English 源文件为维护者教程；本文件是经评审的中文对侧。更新后运行 `pnpm run verify-translation-pairing --write docs/package-release-flow.md` 重新记录配对。 -->

# DSH 包发布流程

[English](package-release-flow.md) | 中文

## 摘要

本教程介绍如何在本地 Linux 机器上为 Spec2GDS 和 sam-flows 构建并验证共享 DSH 包发布。

本地运行器使用精确的 Git 提交，创建发布包，并在独立的审查检出中暂存已批准的下游依赖更新。

运行器不使用 GitHub Actions 或 GitHub 发布 API；依赖安装仍可通过本机网络访问。

## 目录

- [开始前](#before-you-start)
- [运行本地流程](#run-the-local-flow)
- [查看状态页](#read-the-status-page)
- [了解发布文件](#understand-the-release-files)
- [审查下游更改](#review-downstream-changes)
- [配置与限制](#configuration-and-limits)
- [延伸阅读](#further-exploration)

<a id="before-you-start"></a>

## 开始前

发布检查要求使用带 glibc 的 Linux x64 系统，并使用 Node 24.22.3 或更新的 Node 24 版本。

检查还会使用 pnpm、npm、Python、Playwright、浏览器系统库，以及用于安装依赖的网络；如果本机工具名称不同，请配置对应工具路径。

准备 DSH、Spec2GDS 和 sam-flows 的本地 Git 检出，并确保其中包含要测试的提交。

运行器从每个检出读取选定提交，并创建干净的本地快照；未提交的检出更改不会进入发布。

<a id="run-the-local-flow"></a>

## 运行本地流程

复制 [release.local.example.json](../release.local.example.json) 到被忽略的文件 `release.local.json`，并设置三个检出路径和未使用过的包后缀。

也可以在命令行传入检出路径和后缀；命令行值优先于环境变量，环境变量优先于本地配置值。

在 DSH 检出中运行 `pnpm run release:local -- --suffix ankdesh.22`，或者在已知完整发布 ID 时传入 `--release-id 0.2.3-ankdesh.22`。

运行器从所选源提交读取 DSH 基础版本，并检查发布 ID 是否与该版本及后缀匹配。

联合发布使用默认的 `joint` 范围。Spec2GDS 运行仅针对 AI Assistant 的门禁。sam-flows 运行完整的确定性门禁。

后续的单应用发布需要传入本地推广收据 `--pilot-receipt PATH`；运行器会检查收据是否记录了已完成且两个应用均已批准的联合发布。

本地流程按以下顺序执行：

```mermaid
flowchart TD
  A[Select exact local commits] --> B[Check host, tools, and release policy]
  B --> C[Create clean local snapshots]
  C --> D[Install DSH dependencies and build]
  D --> E[Run focused DSH checks]
  E --> F[Pack shared candidate archives]
  F --> G[Verify Spec2GDS profiles and Assistant suites]
  F --> H[Verify sam-flows profiles and full suite]
  G --> I[Create archive-only promotion receipt]
  H --> I
  I --> J[Create and verify local release bundle]
  J --> K[Stage approved app updates in review checkouts]
```

同一份候选清单会将归档字节与 DSH 提交及两个消费者提交绑定。

共享候选通过来源和完整性检查后，运行器会并行执行 Spec2GDS 和 sam-flows 检查通道。

一个应用通道失败不会取消另一个通道；共享候选或来源验证失败会阻塞两个通道。

只有所选测试套件已完成并报告测试失败时，才可以推迟应用失败。设置、工具、安装和来源验证失败都会阻止发布批准。

Spec2GDS 门禁运行 `assistant-units`、`assistant-browser` 和 `e2e-assistant`；最后一个套件会检查从两个编辑器启动 Assistant。

`evaluation-catalogue` 检查会将元数据和夹具验证记录为诊断证据；它不会阻止发布批准。

<a id="read-the-status-page"></a>

## 查看状态页

命令启动时会输出运行目录中 `status.html` 的 `file://` 链接。

页面会将步骤分成共享步骤、Spec2GDS 步骤、sam-flows 步骤和最终打包步骤；两个应用分组会并行运行。

在浏览器中打开该文件并刷新，即可查看每个步骤处于待处理、运行中、通过、失败、阻塞、跳过或中断状态。

状态页显示当前步骤、简短错误或阻塞原因、产物路径和最近更新时间；它不会显示或链接到执行输出。

每次状态更新都会先写入完整的临时文件，再替换 `status.html`，因此刷新时不会看到不完整页面。

运行器将执行输出单独保存在运行目录的 `logs/` 子目录中。

<a id="understand-the-release-files"></a>

## 了解发布文件

发布目录包含清单、清单校验和、推广收据、包归档和消费者验证证据。

| 文件 | 此发布流程中的含义 |
| --- | --- |
| `release-manifest.json` | 列出每个 DSH 包归档、版本、SHA-256、完整性值、Spec2GDS 配置根、sam-flows 配置根、平台和三个经过测试的提交 ID。 |
| `release-manifest.sha256` | 精确清单字节的 SHA-256；推广收据和应用接收检查使用同一个值。 |
| `promotion.json` | 记录发布 ID、源提交、清单校验和、检查范围、应用批准状态、已验证锁文件校验和、测试报告校验和及证据摘要。 |
| `package-archives.tgz` | 包含 `.tgz` 包文件，其哈希和完整性值记录在清单中。 |
| `consumer-verification.tgz` | 包含验证记录、Spec2GDS Assistant 摘要和已验证的开发/配置锁文件，以及通过检查的 sam-flows 批准记录和锁文件。 |

发布文件包含包字节和结构化证据；它们不会替代单独保存在 `logs/` 与验证目录中的完整测试输出。

例如，Spec2GDS 证据会记录干净配置安装，以及针对清单中 Spec2GDS 提交的 `application-assistant` 摘要，其中包括 `assistant-units`、`assistant-browser` 和 `e2e-assistant`。

Spec2GDS 开发锁文件和 Assistant 摘要会连同校验和写入 `promotion.json` 和消费者验证包。

目录检查结果的 `required: false`；它会保留在证据记录中，但不会改变批准结果。

对于 sam-flows，`approval.json` 会记录测试提交、发布清单校验和、配置、已完成的安装/构建/配置/测试阶段，以及已验证应用锁文件的校验和。

推广收据会记录每个应用是已批准、已检查、已推迟还是不受影响；只有获得完整批准的应用才会收到审查更改。

包校验和覆盖精确的五个发布文件；`verify-draft-release.py` 会检查该校验和，并确认归档内容与清单和证据相符。

<a id="review-downstream-changes"></a>

## 审查下游更改

运行器会在运行目录的 `review/spec2gds` 和 `review/sam-flows` 下暂存 Spec2GDS 与 sam-flows 更新。

这些审查检出包含应用包清单和锁文件更新，以及应用接收脚本需要的已验证本地 DSH 归档。

运行器不会提交这些更改；请检查每个审查检出中的 Git 差异，再复制或提交应用更新。

根目录的 `run-summary.json` 记录已测试提交、包校验和及审查检出路径。

<a id="configuration-and-limits"></a>

## 配置与限制

运行器接受检出路径、精确提交、发布 ID 或后缀、检查范围、输出目录、试点收据和工具路径；这些值可来自 CLI 选项、环境变量或 `release.local.json`。

CLI 选项优先级最高，其次是环境变量，最后是本地配置值。

`--out` 路径必须尚不存在；未指定时，每次运行都会在 `TEMP_local_package_releases/` 下创建带时间戳的新目录。

使用 `pnpm run release:local -- --resume PATH` 继续已有运行。预检会再次执行。只有当保存的指纹和输出标记与所选提交、策略、工具版本及候选校验和匹配时，运行器才会复用已通过的步骤。

对于尚未提交的 DSH 更改，使用 `pnpm run release:quick -- --spec2gds PATH --suffix ankdesh.N`。

快速命令会将 DSH 差异和未被忽略的未跟踪文件复制到独立运行快照中，构建已更改的软件包项目及其 TypeScript 引用依赖。如果共享构建文件已更改或所选输出缺失，命令会改用完整构建。

快速候选会记录 DSH 提交和脏源代码差异的 SHA-256 指纹；命令会在干净的 Spec2GDS 快照中安装候选，并运行选定的 Assistant 套件。

快速命令不会创建发布批准、修改固定版本或发布包。

本地流程会创建仅归档的推广收据和已验证的发布包；它不会上传发布内容或创建 GitHub 草稿。

发布检查目标为带 glibc 的 Linux x64 和 Node 24.22.3 或更高版本；依赖设置可能需要网络访问及已安装的浏览器系统库。

<a id="further-exploration"></a>

## 延伸阅读

- [本地发布运行器](../scripts/package-release/local-release.mjs)
- [快速本地候选运行器](../scripts/package-release/quick-release.mjs)
- [归档打包脚本](../scripts/package-release/pack.mjs)
- [Spec2GDS 验收运行器](../scripts/package-release/acceptance.mjs)
- [sam-flows 验证运行器](../scripts/package-release/sam-flows.mjs)
- [本地推广与证据生成器](../scripts/package-release/publish.mjs)
- [发布操作手册](../.agents/ankdesh/release.md)
- [包发布章程](../.agents/ankdesh/constitution.md#package-releases)
