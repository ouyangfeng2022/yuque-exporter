# 语雀知识库批量导出

[![Version](https://img.shields.io/badge/version-2.2.0-brightgreen.svg)](#版本号)
[![Chrome Extension](https://img.shields.io/badge/Chrome-浏览器扩展-blue.svg)](https://chrome.google.com/webstore)
[![Edge Add-Ons](https://img.shields.io/badge/Edge-浏览器扩展-blue.svg)](https://microsoftedge.microsoft.com/addons/detail/%E8%AF%AD%E9%9B%80%E7%9F%A5%E8%AF%86%E5%BA%93%E6%89%B9%E9%87%8F%E5%AF%BC%E5%87%BA/dighgpfabpmfglojkecjejbeiifpjccb)

Chrome 浏览器扩展，批量导出语雀知识库文档。
安装即用，无需手动获取 Token 或 API 密钥 —— 扩展直接从页面读取认证信息，省去一切配置步骤。

语雀原生只支持单篇手动导出。这个扩展让你可以一键批量导出整个知识库的所有文档。

## 支持的导出格式

扩展调用语雀官方导出接口，支持全部五种格式：

| 格式 | 说明 | 扩展名 |
| ------ | ------ | -------- |
| Markdown | 标准 Markdown | `.md` |
| Lake | 语雀原生格式，完整保留语雀特有语法 | `.lake` |
| Word | Microsoft Word 文档 | `.docx` |
| PDF | 便携式文档格式 | `.pdf` |
| JPG | 图片格式 | `.jpg` |

> **注意**：导出由语雀官方接口完成，格式和质量与语雀原生导出一致。本扩展只做了批量自动化。

## 安装

从源码加载（开发者模式）：

1. 克隆项目到本地
2. 打开 `chrome://extensions/`（Edge 用 `edge://extensions/`）
3. 开启右上角「开发者模式」
4. 点击「加载已解压的扩展程序」
5. 选择项目根目录

> 已在 [Edge Add‑ons 商店](https://microsoftedge.microsoft.com/addons/detail/%E8%AF%AD%E9%9B%80%E7%9F%A5%E8%AF%86%E5%BA%93%E6%89%B9%E9%87%8F%E5%AF%BC%E5%87%BA/dighgpfabpmfglojkecjejbeiifpjccb)上架：。
Chrome Web Store：上架中，后续可通过商店直接安装。

## 使用

### 界面

打开语雀页面后，右上角会出现浮动的导出面板：

| 初始状态 | 加载知识库后 |
| :---: | :---: |
| ![浮窗面板](assets/image1.png) | ![知识库列表](assets/image2.png) |

面板可拖拽移动，点击 `-` 按钮可折叠为小图标。在语雀知识库内部页面，面板还会显示「导出当前文档」按钮，方便单篇导出。

### 批量导出

1. 打开任意语雀页面（需要已登录语雀账号）
2. 点击面板中的「加载知识库」按钮
3. 勾选要导出的知识库，支持全选
4. 选择导出格式
5. 根据需要调整导出选项
6. 确认面板显示的保存位置。需要更换目录或调整下载并发数时，点击保存位置一栏或右上角的齿轮
7. 点击「批量导出」

进度条显示当前知识库已处理的篇数，最终结果以面板中的汇总为准。

### 导出设置

点击「保存位置」下方的目录名称、「导出设置」或右上角的齿轮，都能在面板附近打开同一个设置窗口。保存位置、下载并发数和轮询间隔会自动保存并同步到已打开的语雀标签页。正在导出的面板会在本批结束后刷新设置。

#### 保存位置

面板直接显示当前保存位置。首次使用时，文件保存到浏览器默认下载目录，并出现在浏览器下载列表中。

要指定其他位置，在导出设置中点击「选择文件夹…」，选定目录并允许写入。面板会显示选定的文件夹名称。点击「批量导出」后，文件会直接写入该文件夹，不经过浏览器下载列表。

两种方式都按知识库名称创建子目录，并保留名称中的空格。扩展会替换非法字符、处理 Windows 保留名称并截短过长的名称。同一批导出中，同级目录重名时会自动编号，例如 `项目` 和 `项目 (1)`。

自定义目录下已有同名文件时，扩展会创建带序号的副本，例如 `笔记 (1).md`。写入失败时会尝试清理本次新建的空文件。如果无法确认清理结果，请按异常明细中的路径检查。

如果面板显示「无法获取保存位置」，可在该行重试。保存位置确认前无法开始导出。若设置记录不完整，可通过右上角的齿轮重新选择文件夹或恢复默认。

点击「更换…」可选择其他文件夹。点击「恢复默认」会改用浏览器下载目录，同时记住原文件夹。之后可点击「使用此文件夹」再次启用它。

浏览器可能只临时授予写入权限。直接点击「批量导出」，如出现「确认导出位置」窗口，核对文件夹后在 3 分钟内点击「授权并继续导出」。允许写入后本批任务会自动继续。请保持该窗口打开，可以将它最小化，导出结束后会自动关闭。取消或拒绝授权不会改用默认下载目录。

如果导出窗口超过 20 秒未启动，或某个文件发出后超过 2 分钟仍未收到写入结果，本批任务会停止。写入结果未知的文件会标为「下载未确认」，请先核对目标目录再重试。

### 如何核对导出结果

| 面板提示 | 含义和处理方式 |
| --- | --- |
| 已确认下载 | 浏览器下载已完成且文件信息通过检查，或自定义文件夹写入完成且保存后的文件大小与收到的数据一致。 |
| 文档失败 | 文档列表漏项、导出失败、下载中断、空文件或下载到登录页等。展开「查看异常明细」核对具体文档。 |
| 下载未确认 | 无法确认下载状态、文件大小、类型或保存位置。先核对浏览器下载列表，再决定是否重新导出。 |
| 未获取到目录结构 | 继续下载文档，文件直接保存到对应知识库的根目录。展开「查看异常明细」可查看受影响的知识库和原因。 |
| 知识库已跳过 | 无法确定知识库所属用户或读取文档列表时跳过该库，其他知识库继续处理。 |
| 目录或篇数需核对 | 知识库篇数、文档列表或目录存在差异。列表中的重复文档只下载一次，找不到目录位置的文档保存到知识库根目录。 |

下载检查兼容通用二进制类型，无法逐字核对正文，也无法识别所有内容损坏。浏览器已保存的异常文件会保留，便于核对。

### 导出选项

**Markdown 格式可选参数：**

| 选项 | 说明 |
| ------ |------ |
| LaTeX | 将 LaTeX 公式导出为 Markdown 语法 |
| 锚点 | 保留语雀的锚点链接 |
| 换行 | 保留语雀的换行格式 |
| MDAI | 导出 PlantUML 等额外卡片内容（默认开启） |

**PDF 格式可选参数：**

| 选项 | 说明 |
| ------ | ------ |
| 导出大纲 | 在 PDF 中包含文档大纲 |

### 下载并发与限流

读取文档列表时，扩展会按页获取文档，结合知识库篇数、目录和接口返回的总数核对完整性。后续页面读取失败或返回重复页时，会继续导出已读到的文档，并在异常明细中提示。

「导出设置」中的「轮询间隔」控制语雀生成文件期间查询进度的频率，默认 1 秒，最低 0.2 秒。间隔越短、并发数越高，越容易触发语雀限流。Markdown 最长等待 11 分钟，PDF、Word 和 JPG 最长等待 3 分钟。Lake 直接请求正文，不受轮询间隔影响。

遇到网络中断、请求超时、限流或临时服务器错误时，单次接口请求最多重试两次，通常分别等待 1 秒和 2 秒。若服务端要求等待更久，扩展会延后重试。等待要求超出 60 秒或剩余轮询时间时，本次请求会停止。已经交给浏览器下载或写入文件夹的文件不会自动重写。

为了不给语雀服务器带来过大压力，批量导出采用**分批并发**策略：将文档分成多批，每批同时下载固定数量的文档，批与批之间停顿约 1 秒，再开始下一批。

导出设置中的「下载并发数」决定每批同时下载的文档数。

| 并发数 | 适用场景 |
| ------ | ------ |
| 1 | 最稳妥，完全串行 |
| 2（默认） | 推荐，兼顾速度与服务器压力 |
| 4 | 知识库较大、希望更快 |
| 8 | 最快，对服务器压力较大 |

例如选中并发 4、知识库共 100 篇文档时，会分成 25 批：每批 4 篇并发下载，整批完成后停顿 1 秒，再开始下一批。相比持续打满并发，这种节奏对服务器更友好；相比纯串行（并发 1）也能显著缩短总耗时。

### 导出目录结构

根据语雀知识库的大纲（TOC）自动组织目录：

```text
知识库名称/
├── 文档1.md
├── 章节标题/
│   ├── 文档2.md
│   └── 文档3.md
└── 文档4.md
```

## 技术实现

基于 Chrome Extension Manifest V3，纯 JavaScript，无构建步骤。

开发时可在项目根目录使用 Node.js 18 或更高版本运行 `node tests/export-results.js`。该检查模拟语雀接口和 Chrome 下载事件，无需安装依赖或登录语雀。

```text

.
├── manifest.json      # 扩展配置
├── background.js      # Service Worker，批量导出逻辑
├── yuque-request.js   # 接口请求、超时与重试
├── folder.html        # 导出设置窗口
├── folder-picker.js   # 管理文件夹、写入权限和并发数
├── folder-store.js    # 扩展本地 IndexedDB，保存目录句柄与导出设置
├── folder-session.js  # 在同一批任务中协调临时授权和文件写入
├── folder-access.html # 临时授权窗口
├── folder-access.js   # 确认权限后在授权窗口中完成写入
├── folder-writer.js   # 读取导出文件、处理重名并校验写入结果
├── content.js         # Content Script，Cookie 代理
├── ui.js              # 浮动面板 UI
├── popup.html         # 工具栏弹窗（提示页）
└── icons/             # 扩展图标
```

### 组件通信

三个组件通过 `chrome.runtime.sendMessage` 通信：

- **Content Script** — 注入语雀页面，读取 `document.cookie`
- **Service Worker** — 获取文档列表、调用导出 API、管理下载
- **UI Panel** — 知识库选择、格式配置、进度展示

### 工作原理

语雀使用 httpOnly Cookie，`chrome.cookies` API 无法访问。扩展通过 Content Script 直接读 `document.cookie`，通过消息传递交给 Service Worker，后者携带 Cookie 调用语雀 API。

1. 获取用户知识库列表 → `GET /api/mine/book_stacks`
2. 对每个选中的知识库，获取文档大纲（解析页面中 `window.appData`）
3. 遍历文档列表，**分批并发**调用导出接口 → `POST /api/docs/{id}/export`（每批并发数由用户设置，批间停顿 1 秒）
4. 等待语雀后台生成完成后下载文件
5. 通过 `chrome.downloads.download()` 下载，或使用 File System Access API 写入用户选择的文件夹。自定义模式需要读取语雀返回的文件内容，因此扩展为语雀 CDN 和临时文件域名声明了站点访问权限。

## 常见问题

<details>
<summary>导出失败或 Cookie 为空？</summary>

确认已在当前浏览器登录语雀（`https://www.yuque.com`）。扩展依赖页面 Cookie 进行 API 认证。
</details>

<details>
<summary>可以导出私有知识库吗？</summary>

可以。只要你的账号有权限访问，就能导出。
</details>

<details>
<summary>为什么导出的是 .lake 格式而不是标准 Markdown？</summary>

Lake 是语雀原生格式，如果你需要标准 Markdown，在格式中选择 "Markdown" 即可。
</details>

## 版本号

项目遵循 [语义化版本](https://semver.org/lang/zh-CN/)（`MAJOR.MINOR.PATCH`）：

- **MAJOR**：不兼容的 API / 行为变更
- **MINOR**：向后兼容的新功能（例如 `2.1.0` 新增分批并发下载）
- **PATCH**：向后兼容的缺陷修复

版本的唯一权威来源是 [`manifest.json`](./manifest.json) 中的 `"version"` 字段，README 顶部的版本徽章与之保持同步。每次发版时同步更新这两处即可。

## 自动提交 Edge 商店审核

维护者在 GitHub 发布正式 Release 时，[Edge Add-ons 工作流](./.github/workflows/edge-addons.yml) 会上传同一个 ZIP 并提交审核。工作流跳过草稿及预发布版。它会发布当前产品草稿，发版前请确认 Partner Center 中没有尚未准备发布的商店信息改动。

### 首次配置

按[微软的发布 API 说明](https://learn.microsoft.com/en-us/microsoft-edge/extensions/update/api/using-addons-api)在 Partner Center 的 Microsoft Edge → Publish API 启用 v1.1，将以下三项分别保存到 GitHub 仓库的 Settings → Secrets and variables → Actions → New repository secret。

| Secret | 从哪里获取 |
| --- | --- |
| `EDGE_PRODUCT_ID` | 扩展概览 → Extension identity → Product ID，使用带连字符的 GUID。商店公开链接中的扩展 ID 不适用。 |
| `EDGE_CLIENT_ID` | Publish API 页面中的 Client ID |
| `EDGE_API_KEY` | Publish API 页面生成的 API Key，到期前更新此 Secret |

### 发版与补交

1. 确认版本提交已经合入 `main`，推送形如 `2.2.0-release` 的标签。版本号须与安装包中的 `manifest.json` 一致。
2. 在发布前上传 `yuque-export-extension.zip`。安装包根目录包含 `manifest.json`、项目根目录的 JS、HTML 文件及 `icons/` 中已提交的图标。工作流会校验 Release 附件的 SHA256 和标签中的文件。
3. 通过 GitHub 网页或本机 `gh release create` 发布正式版本。在 Actions → Edge Add-ons 查看结果。成功表示微软已创建审核提交，上架状态以 Partner Center 为准。

补交已有版本时，在 Actions → Edge Add-ons → Run workflow 选择 `main`，填写版本标签。默认只做模拟测试和安装包校验，不读取微软凭据。需要提交时取消勾选「只校验安装包」。若上传或提交超时，先确认 Partner Center 中的状态，避免重复提交。

如果未来使用其他工作流的默认 `GITHUB_TOKEN` 创建 Release，请在该流程中显式触发 `workflow_dispatch`，参见 [GitHub 工作流触发规则](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow)。

## 免责声明

本扩展仅供个人学习使用。请遵守语雀服务条款，勿用于商业用途或侵犯他人权益。

## 致谢

感谢语雀团队提供的文档平台。
