<div align="center">

# <img src="./icons/icon128.png" width="36" align="top" alt="">语雀知识库批量导出

把语雀文档按原目录保存到本地，支持 **Markdown、Lake、PDF、Word 和 JPG**。

[安装](#安装浏览器扩展) · [批量导出](#使用浏览器扩展) · [导出设置](#导出设置) · [常见问题](#常见问题)

<picture>
  <source media="(max-width: 600px)" srcset="./assets/export-panel.png">
  <img src="./assets/export-overview.png" width="880" alt="语雀批量导出面板示例，已勾选「研发手册」和「产品设计」共 36 篇，选择 Markdown，保存到浏览器默认下载目录">
</picture>

</div>

## 安装浏览器扩展

**Edge** 可以直接从 [Microsoft Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/%E8%AF%AD%E9%9B%80%E7%9F%A5%E8%AF%86%E5%BA%93%E6%89%B9%E9%87%8F%E5%AF%BC%E5%87%BA/dighgpfabpmfglojkecjejbeiifpjccb)安装。安装后刷新已打开的语雀页面。

**Chrome 或 Edge 手动安装**

1. 从 [GitHub Releases](https://github.com/ouyangfeng2022/yuque-exporter/releases/latest) 下载 `yuque-export-extension.zip` 并解压。已有源码可直接使用项目根目录，无需构建。
2. 打开 `chrome://extensions/` 或 `edge://extensions/`，开启「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择包含 `manifest.json` 的文件夹。更新扩展后，重新加载扩展并刷新语雀页面。

## 使用浏览器扩展

1. 登录[语雀](https://www.yuque.com/)，在页面右上角的浮窗中点击「加载知识库」。
2. 勾选一个或多个知识库，或点击「全选」。面板会显示所选知识库数量和预计篇数。
3. 选择[导出格式](#支持的导出格式)，核对「保存位置」。默认导出 Markdown 到浏览器下载目录。
4. 点击「批量导出」。进度条显示当前知识库的处理进度，最终保存数量以「已确认下载」为准。

图中勾选了「研发手册」和「产品设计」两个示例知识库。导出后，每个库都有独立的文件夹，下面列出了部分文件。

```text
下载目录/
├── 研发手册/
│   ├── 开发规范.md
│   └── 后端/
│       └── 接口设计.md
└── 产品设计/
    └── 交互规范.md
```

### 导出设置

点击「保存位置」或右上角的齿轮打开设置。更改会自动保存，并同步到其他语雀标签页。正在运行的任务沿用本批设置。

| 设置 | 默认值 | 如何调整 |
| --- | --- | --- |
| 保存位置 | 浏览器下载目录 | 点击「选择文件夹…」并允许写入。自定义目录中的文件不会出现在浏览器下载列表里。 |
| 下载并发数 | 每批 2 篇 | 可选 1、2、4、8 篇，批次之间间隔约 1 秒。遇到限流时可降至 1 篇。 |
| 轮询间隔 | 1 秒 | 控制查询文件生成进度的频率，最低 0.2 秒。遇到限流时可适当调长。 |

<details>
<summary>自定义文件夹的授权、重名和恢复默认</summary>

- 出现「确认导出位置」时，核对文件夹，在 3 分钟内点击「授权并继续导出」。请保持授权窗口打开，可以最小化。拒绝或取消授权后，扩展不会改用默认下载目录。
- 已有同名文件时，扩展会保留原文件，另存为 `接口设计 (1).md` 等带序号的副本。同批导出的同级重名目录也会自动编号。
- 点击「更换…」可改选目录。「恢复默认」会切回浏览器下载目录，并记住上次选择的文件夹，之后可点击「使用此文件夹」重新启用。
- 如果显示「无法获取保存位置」，先点击该行重试。仍然失败时，点击齿轮重新选择文件夹或恢复默认。
- 如果授权窗口在 20 秒内未启动，或某个文件发出后 2 分钟内未收到写入结果，本批导出会停止。请先核对目标文件夹，再补导缺失的文件。

</details>

## 支持的导出格式

扩展默认导出 Markdown，文件内容由语雀生成。

| 格式 | 扩展名 | 导出选项 |
| --- | --- | --- |
| Markdown | `.md` | 可勾选 LaTeX、锚点和换行。MDAI 默认开启，用于导出 PlantUML 等卡片。 |
| Lake | `.lake` | 直接保存语雀原生正文。 |
| PDF | `.pdf` | 默认勾选「导出大纲」，可按需关闭。 |
| Word | `.docx` | 无额外选项。 |
| JPG | `.jpg` | 无额外选项。 |

## 常见问题

<details>
<summary>找不到导出面板，或提示无法获取 Cookie？</summary>

请在当前浏览器登录 [www.yuque.com](https://www.yuque.com/) 并刷新页面。工具栏图标只显示提示，操作面板在语雀页面右上角。拖动标题栏可移动面板，点击折叠后的小图标可重新展开。

</details>

<details>
<summary>能导出私有知识库吗？</summary>

取决于当前账号的访问和导出权限。遇到 `403` 或导出受限提示时，请确认登录的账号和知识库权限。

</details>

<details>
<summary>进度条走完了，为什么文件数量对不上？</summary>

展开面板中的「查看异常明细」，按知识库和文档名称核对。下载检查能发现部分空文件、类型异常和登录页，无法逐字验证正文。

| 面板提示 | 如何处理 |
| --- | --- |
| 下载未确认 | 先查浏览器下载列表或自定义文件夹，确认文件确实缺失后再重试。 |
| 文档失败 / 知识库已跳过 | 检查异常明细中的原因和导出权限。只缺少个别文档时，可在语雀中单独导出。 |
| 未获取到目录结构 | 已下载的文档保存在对应知识库的根目录。 |
| 目录或篇数需核对 | 核对语雀目录、文档列表和本地文件。重复文档只下载一次，无法定位的文档保存在知识库根目录。 |

</details>

<details>
<summary>导出很慢，或遇到限流、超时怎么办？</summary>

在「导出设置」中降低并发数或调长轮询间隔。单篇 Markdown 等待生成的上限为 11 分钟，PDF、Word 和 JPG 为 3 分钟。Lake 直接读取正文，无需轮询。

网络中断、限流或临时服务错误时，读取和轮询请求最多重试两次，通常分别等待 1 秒和 2 秒。服务端要求等待超过 60 秒或超过剩余轮询时间时，本次请求会停止。已交给浏览器下载或写入文件夹的文件不会自动重写。

</details>

## 开发与发布

<details>
<summary>源码结构与本地检查</summary>

扩展使用 Manifest V3，无需构建。修改代码后，在扩展管理页重新加载扩展，再刷新语雀页面。

- [`ui.js`](./ui.js) 提供浮窗和进度提示。[`content.js`](./content.js) 读取页面可见的 Cookie，供 [`background.js`](./background.js) 提取 CSRF 令牌、协调批量任务和确认下载。
- [`folder.html`](./folder.html) 和 [`folder-picker.js`](./folder-picker.js) 管理导出设置。自定义目录通过 File System Access API 写入，需要访问语雀 CDN 和临时文件域名。
- [`yuque-request.js`](./yuque-request.js) 处理请求超时和重试。

在项目根目录用 Node.js 22 或更高版本运行离线检查。

```sh
node tests/export-results.js
node tests/edge-addons.js
```

</details>

<details>
<summary>版本管理与 Edge 商店自动提交</summary>

扩展遵循[语义化版本](https://semver.org/lang/zh-CN/)，版本号以 [`manifest.json`](./manifest.json) 的 `version` 为准。

维护者在 GitHub 发布正式 Release 时，[Edge Add-ons 工作流](./.github/workflows/edge-addons.yml) 会上传同一个 ZIP 并提交审核。工作流跳过草稿及预发布版。它会发布当前产品草稿，发版前请确认 Partner Center 中没有尚未准备发布的商店信息改动。

**首次配置**

按[微软的发布 API 说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api)在 Partner Center 的 Microsoft Edge → Publish API 启用 v1.1，将以下三项分别保存到 GitHub 仓库的 Settings → Secrets and variables → Actions → New repository secret。

| Secret | 从哪里获取 |
| --- | --- |
| `EDGE_PRODUCT_ID` | 扩展概览 → Extension identity → Product ID，使用带连字符的 GUID。商店公开链接中的扩展 ID 不适用。 |
| `EDGE_CLIENT_ID` | Publish API 页面中的 Client ID |
| `EDGE_API_KEY` | Publish API 页面生成的 API Key，到期前更新此 Secret |

**发版与补交**

1. 确认版本提交已经合入 `main`，推送形如 `2.2.0-release` 的标签。版本号须与安装包中的 `manifest.json` 一致。
2. 在发布前上传 `yuque-export-extension.zip`。安装包根目录包含 `manifest.json`、项目根目录的 JS、HTML 文件及 `icons/` 中已提交的图标。工作流会校验 Release 附件的 SHA256 和标签中的文件。
3. 通过 GitHub 网页或本机 `gh release create` 发布正式版本。在 Actions → Edge Add-ons 查看结果。成功表示微软已创建审核提交，上架状态以 Partner Center 为准。

补交已有版本时，在 Actions → Edge Add-ons → Run workflow 选择 `main`，填写版本标签。默认只做模拟测试和安装包校验，不读取微软凭据。需要提交时取消勾选「只校验安装包」。若上传或提交超时，先确认 Partner Center 中的状态，避免重复提交。

如果未来使用其他工作流的默认 `GITHUB_TOKEN` 创建 Release，请在该流程中显式触发 `workflow_dispatch`，参见 [GitHub 工作流触发规则](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)。

</details>

## 免责声明

本扩展仅供个人学习使用。请遵守语雀服务条款，勿用于商业用途或侵犯他人权益。

## 致谢

感谢语雀团队提供的文档平台。
