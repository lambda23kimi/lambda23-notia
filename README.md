# Lambda23 Notia

*Notia，读作 NOH-tee-a，取希腊语 nótia「南风」之意。致敬 Notion 的视觉语言，与 Notion Labs, Inc. 无隶属关系。*

**简体中文** · [English](README.en.md) · [繁體中文](README.zh-TW.md) · [日本語](README.ja.md) · [Español](README.es.md)

> **两件套的一半。** 这是 Lambda23 Notia 的插件，[配套主题](https://community.obsidian.md/themes/lambda23-notia)带来页面式的侧边栏、标签页和 Bases。两半各自能用，装齐才是完整的 Notia。
>
> 主题和插件共用一个版本号，当前配套版本 0.7.0，建议一起更新。

![Notia：Bases 表格被重塑成数据库页面，status、priority 与标签都是彩色 pill](https://raw.githubusercontent.com/lambda23kimi/lambda23-notia-theme/main/screenshots/main.png)

这是 [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) ([GitHub](https://github.com/lambda23kimi/lambda23-notia-theme))
主题的配套插件，在其他主题下也能单独使用。页面有封面和图标，属性一眼
能读懂，界面不用时自己让开。尽可能原生、优雅、基本无感，绝不挡路。

![演示](screenshots/demo.gif)

## 亮点功能

### ✨ 让 Jev 帮你挑 emoji

![图标选择器里「智能推荐」给出的 emoji 候选](screenshots/listing/listing-auto-emoji.png)

挑图标这种小事我老是拖着，于是让 Jev 来挑。Jev 是 System One 的快速
决策模型，插件默认就按它调。打开页面图标，点 **智能推荐**，它读这篇
笔记（读多少你说了算），从我精选的约 250 个 emoji 里给出排好序的短
名单。点一个、按应用，就完了。候选更多时「换一批」翻页看，不用再发
一次请求。用别的模型也行，见下面第一条。

- **默认关闭，接口自备**：填自己的服务地址（System One，或任何 OpenAI 兼容的聊天接口，本地模型服务也行）、模型名和 API Key。接口怎么收费是你和服务商之间的事。
- **Key 存哪里**：Obsidian 1.11.4 及以上存在钥匙串里；更旧的版本没有钥匙串，Key 会存在插件的数据文件里，设置页会明确提醒你。
- **地址格式**：远程接口必须用 https，http 只允许连本地服务（localhost / 127.0.0.1）。OpenAI 兼容接口请填以 `/v1` 结尾的 Base URL（我会拼上 `/chat/completions`），或直接填完整的 `…/chat/completions` 地址；只填域名的话我会拼 `/v1/chat/completions`，路径不符合这两种形状的服务商用不了。
- **发送前先确认**：不点按钮什么都不会发；第一次点会先显示将要发送的范围和目标地址，确认了才发，改了发送范围或地址会重新问。
- **范围三档**：标题和属性；再加上大纲和正文前 800 字（默认）；或正文最多 8000 字。看起来敏感的属性（密钥、token、密码之类）永远不发。
- **不开也能用**：就算你永远不开它，选择器本身也是完整的系统 emoji 集，有分类、搜索（英文名，常用集还带中文关键词）和随机按钮。

### 🎨 生成你想要的封面

![封面选择器：库内图片与自动生成封面](screenshots/listing/listing-custom-cover.png)

我不想维护一个会同步、会过期的封面图文件夹，所以封面可以现生成。选择器分两边：一边是「库内的图片」，库里已有的图片都能浏览、搜索，直接选一张；另一边是「自动生成」：纯色、渐变、2–3 色混色、生成图案四类，一共 35 种风格、12 套配色。预览就是页面上 5:1 横幅的样子，不用猜裁切；预览里可以直接拖动调整图案位置。想碰运气有两种随机：「随机一个」跨类抽，「同类型换一个」只在当前这一类里换。

存下来的只是 frontmatter 里的一行：
`cover: "notia-cover:style=hills;palette=warm"`。每次打开页面，
插件在本地把它重新渲染成 SVG。没有图片文件，不联网，离线可用；同一行
永远同一张图，同步时就是一行普通文本。有一点先说清：只有这个插件认识
这一行，没有插件时封面不会显示，笔记本身不受影响。

## 它做什么

- **页面封面与图标**：`cover:` / `icon:` frontmatter 渲染在标题上方；
  没有时悬浮标题出现 **Add icon / Add cover**。兼容 Banners（`banner:`）
  与 Pretty Properties 的键；写入只用 `cover`/`icon`。有设置/移除命令。
  限制先说：emoji 搜索认英文名（常用集带中文关键词），其余关键词我还没
  本地化；按分类翻、点随机按钮都不受影响。封面可悬浮点「调整位置」拖拽
  （保存/取消，防误拖），位置存 frontmatter `coverPosition`。页面 icon
  贯穿文件树、书签、标签栏、Bases 列表、搜索与反链。
- **属性语义色 pill**：status、priority 按 Notion 语义上色（Done 绿、
  In progress 蓝……），其他列表值哈希到同一色板、稳定不变。属性区、
  Bases 表格/看板/画廊/分组标题一致。tags、aliases、列表、链接各有形态。
- **块手柄**：实时预览悬浮块出现 ⋮⋮。按住拖动就能把整块搬走——嵌套列表
  连子树一起走，有序列表自动重编号，拖到一半按 Esc 取消；点一下开菜单：
  上移/下移、复制内容、拷贝区块链接，转换成文本/标题（1–6 级）/待办/
  无序/有序列表/引用/代码块/数学块/分割线/标注（官方 13 种类型），
  给整块上文字色或背景色，在上方/下方新增块，选择整个块，删除。
  所有编辑都是普通编辑器事务，撤销照常。拖拽是桌面端的；移动端
  手柄跟随光标，用菜单上移/下移。
- **块斜杠菜单**：行首输入 `/` 插入块，支持中文别名（`/标题`、`/待办`）、拼音别名（`/biaoti`、`/daiban`）
  与日文别名。输入法组词时不误触。用核心「斜杠命令」的话请关掉它，
  避免双菜单。
- **侧栏小动作**：文件夹/文件悬浮出现 `+` 在旁新建页；页面图标进文件树。
- **自动隐藏界面**：左侧功能区、底部状态栏滑出隐藏，鼠标靠近边缘（或键盘
  焦点落入）时再出现。标签栏默认不隐藏（标签是上下文锚点），想藏可在设置里打开。仅桌面端，每条栏独立开关。悬浮的侧边栏与功能区收成一张安静的卡片，贴着窗口边缘，不抢地方。

```yaml
---
cover: "notia-cover:style=hills;palette=warm"
icon: 🚀
status: In progress
priority: High
---
```

以上功能全部默认开启、零配置（标签栏自动隐藏除外）。另有一个可选增强需要 Notia 主题才生效：页面字体（默认/衬线/等宽）。所有开关在插件设置里，跟随 App 语言（10 种），关掉任一开关会清掉它注入的一切。
无遥测、不建全库索引——只扫屏幕上渲染的行。5002 篇库实测（旧构建，当前版未复测）：开 4200 行长文插件约 +20ms、切笔记约 +4ms、开 Bases 视图约 +38ms（均相对仅主题），打字与滚动无可测差异。
Markdown 保持纯 Markdown；只有你主动给块上色时才写一个 span 类名，在菜单里清掉颜色就还原原文，卸载插件后也只是普通文字。

隐私：无遥测、无账号，默认不发网络请求。例外只有两个，都由你控制：
封面/图标设为 http(s) 图片 URL 时，Obsidian 会加载那张图片；「智能推荐」 默认关闭，启用后发什么、发给谁，上面列表里写全了。设置里的
「测试连接」会把一个合成测试标题和你的 key 发到你配置的 endpoint，
不发笔记内容。

## 安装

设置 → 社区插件 → 浏览 → 搜索 **Lambda23 Notia** → 安装并启用。
需要 Obsidian 1.9+。想要完整长相，配 [Lambda23 Notia](https://community.obsidian.md/themes/lambda23-notia) 主题（分别安装）。

问题与想法欢迎到 [GitHub Discussions](https://github.com/lambda23kimi/lambda23-notia/discussions)。
