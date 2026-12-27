# Orbit · 星轨 5.0.0

Orbit is an unofficial Destiny 2 companion for Windows. It connects to the Bungie API to show character gear, vendor inventories and activity history. Players can search Chinese guides, open them in an overlay and plan builds locally.

为刚开始玩《命运 2》的玩家做的 Windows 桌面攻略助手。个人学习使用，界面与攻略以简体中文为主。支持 Windows 10/11 x64 和 Microsoft Edge WebView2 运行时。

[下载 Windows x64](https://github.com/fujiwaranoM0kou/OrbitGuide/releases/latest/download/OrbitGuide-Windows-x64.zip) · [5.0 使用与升级说明](docs/5.0.md) · [目标识别覆盖表](docs/objective-sources.md) · [战斗浮窗与敌人图鉴](docs/hud-and-enemies.md) · [自动跟随当前活动](docs/activity-follow.md) · [2.3.0 使用与升级指南](docs/2.3.md) · [攻略助手](tools/assistant.md) · [保险库](docs/vault.md) · [配装实验室](docs/workshop.md) · [图鉴更新](docs/manifest-update.md)

[从源码构建](#从源码构建) · [连接 Bungie](BUNGIE.md) · [世界动态与商店](tools/world.md) · [生涯与战报](tools/career.md)

![星轨 5.0 首页与今日计划](docs/home.png)

## 从哪里开始

- 在 Windows 主窗口按 **Ctrl + Shift + O** 打开「目标识别」。直接输入任务文字，或开启本机 OCR 后选择已有截图和录像，框选目标文字并确认对应步骤。可查看该步攻略、原作或手动固定浮窗。默认关闭 OCR，不捕获游戏画面。
- 连接 Bungie 后，主线会尝试关联实际游玩角色的未完成任务目标。任务冲突时留给你选择。多人活动的遭遇战由你手动确认。
- 「今日计划」从角色、攻略阅读进度、缺少的装备和临期商店条目里安排优先事项。「成长路线 → 计划偏好」可以指定方向和活动范围。按 Alt + J 问「今天做什么」「我的配装还差什么」或「命运终结者在哪里刷」。这些查询在本机完成。
- 「成长路线」将战役步骤、作者原作、术语检索和收藏装备放在一起。登录后可以查看角色追踪任务、里程碑与职业配装。
- 「游戏图鉴 → 首领与掉落表」按副本、遭遇战、武器和护甲反查，装备详情关联催化、制作模式、词条属性和掉落记录。
- 「偏好设置 → 战斗浮窗」选择标准、精简或开荒布局，可为每个副本指定布局、为特定步骤导入本地机制图。

## 账号与隐私

攻略索引和本地图鉴可以免登录浏览。个人功能通过系统浏览器向 Bungie 授权，应用配置与会话由 Windows 当前用户的 DPAPI 加密保存在本机。装备操作需要额外权限，发送前会弹出确认窗口。可以在「我的守护者」中退出登录并清除本机配置。

请勿在 GitHub 的 Issue、提交记录或截图中附上 API Key、登录回调链接、令牌或个人档案。

## 第一次使用

从 GitHub 下载的源码需要按下方说明构建。如果已有 Windows 程序包，完整解压并保留 `_internal` 文件夹，双击 `OrbitGuide.exe`。原文与视频需要联网。连接角色仓库、商店、进度和活动时，打开「我的守护者」，参阅 [Bungie 连接指南](BUNGIE.md)。攻略库可按时间与个人 Tier 排序。配装实验室独立保存自己的草稿。

打开游戏时保持星轨运行。请选游戏的窗口化或无边框全屏模式。小窗是独立的置顶窗口，独占全屏可能遮挡它。打开它会占用键盘焦点。先拖动小窗标题栏调整位置，按 Alt + L 可以降低不透明度并让鼠标穿透，再次按下解除。Alt + Q 可直接回到搜索。实际焦点切换受 Windows 和游戏设置影响。星轨不注入游戏，不读取进程、不自动操作角色。

| 默认快捷键 | 动作 |
| --- | --- |
| Ctrl + K | 在主窗口搜索 |
| Ctrl + Shift + O | 在 Windows 主窗口打开目标识别 |
| Alt + H | 显示或隐藏步骤提示与关卡进度，默认鼠标穿透 |
| Ctrl + Alt + H | 编辑浮窗，选阶段、移动、缩放、调整透明度。再次按下保存布局 |
| Alt + G | 显示或隐藏小窗，跟随当前活动，手动阅读时暂停自动跳转 |
| Alt + Q | 默认在已识别的关卡内搜索，点「全库」取消限制 |
| Alt + J | 打开小窗攻略助手，按问题、活动和已读进度查找原作 |
| Alt + L | 切换鼠标穿透 |
| Alt + PageUp / PageDown | 翻到上一步或下一步。优先控制已打开的阅读小窗，收起后控制战斗浮窗 |
| 方向键 / Enter | 选中并打开搜索结果 |
| Esc | 关闭搜索、退出详情或隐藏小窗 |

在「副本导航」选活动，或直接搜索「救赎的边缘老四」「邪姬魅影 主线 第3步」。选中步骤后，点「发送到小窗」。点击「精简」只看这一步，写过本步提示时优先显示自己的内容。详见[副本、主线与解谜](tools/routes.md)。

八个系统热键可在「偏好设置」重绑。如 Windows 提示按键占用，换用不冲突的组合。小窗正文字号可放大。可关闭动态效果。

## 可以查什么

- 搜「狼头」查加拉尔号角和获取攻略。「xklr」找虚空猎人，「bolibaoku」找玻璃宝库。支持昵称、英文、拼音和部分漏字或错字。
- 副本导航覆盖 117 页、803 个步骤，含已退环境的活动。内置 646 步有原作定位，其中 385 步有中文定位。每周补缺和个人审核结果保留在本机。参见[原作与分步索引](tools/routes.md)。
- 常规索引收录 161 条中文视频、48 篇图文，共 158 条关卡与主题攻略、51 条配装。来源包括 [哔哩哔哩](https://www.bilibili.com/video/BV1Xe8q6zE4N/)、[电玩帮](https://www.vgover.com/news/146098) 和 [游民星空](https://www.gamersky.com/handbook/202006/1297301.shtml)。保留原题、发布日期、平台、可核验的作者与网址。只索引原作，正文、插图和视频由原站提供。站点限制嵌入时可以点原文链接在浏览器打开。封面使用已有的 Bungie 题材图。
- 标题中明确写出的评级标为「原作」。在详情页点 S、A、B、C 或 D 记录个人 Tier，重复点击取消。可按最新、最早、个人 Tier 或相关度排列。时间来自作品发布页面，早期赛季内容可能已失效。「攻略更新 → 每周更新与审核」可用 DeepSeek 自动补缺并单独审核原作和步骤定位。每周一 20:00 执行，按 API 用量计费。也可在「检索计划」按副本或专题手动检索。详见[每周更新、审核与模型配置](tools/discovery.md)。
- 「添加攻略」可存文字、图片、视频链接和自定义分类标签。空行拆分成步骤，图片支持单张 JPG、PNG 或 WebP，最大 2 MB。支持哔哩哔哩 BV 链接、YouTube 普通视频链接，其余 HTTPS 链接在浏览器中打开。
- 图鉴收录 5,945 条简中静态资料，包含历史武器和护甲。图标按需从 Bungie 联网读取。网络不可用时仍可搜索和查看文本。历史条目不意味着当前可获得。内置图鉴数据版本为 245114.26.10.13.2000-1-bnet.66137，来源和生成说明在 tools/atlas.md。
- 在「游戏图鉴」选择「武器」或「装备」，可按 Perk 筛选。例如输入「动能震颤 萤火虫」会查找图鉴版里分别在不同列拥有这两条特性的武器。主窗口和游戏小窗都能点开单条效果，对照普通与强化版。同名武器可在详情里按物品编号切换词条池。护甲会分开显示固有特性、护甲原型和可装模组。详见[词条数据说明](tools/atlas.md)。
- 「保险库」可跟踪想要的具体武器和词条组合，并排比较最多五件装备。可以按实际物品保存本机套装，也可以在确认后应用游戏内配装，或将当前穿戴保存至空槽位。详见[操作与限制](docs/vault.md)。
- 「保险库」把共享库存和每个角色的物品并排展示。点击查看实际词条、属性和同名武器对比，拖到另一栏发起转移。支持 `is:dupe` 查重复武器、`is:locked` 查锁定、`perk:萤火虫` 查可见词条、`stat:手雷>=30` 或 `power:>=300` 按数值筛选。多个条件用空格组合。跨角色转移会经由保险库，取出失败时请先同步核对位置。
- 保险库内的武器按 [DIM 社区清单](https://github.com/48klocs/dim-wish-list-sources) 和 [Aegis 终局分析](https://docs.google.com/spreadsheets/d/1JM-0SlxVDAi-C6rGVlLxa-J1WGewEeL8Qvq4htWZHhY/) 匹配。点徽标筛选，打开物品可查看原组合、出处和需要切换的 Perk。只有负面清单明确点名的版本才可能进入「可拆候选」。详见[清单版本与评价规则](tools/wishlist.md)。
- 连接后，「我的守护者」支持按角色查物品与词条、对照同名武器、查看配装建议、收藏进度和近期活动。开启自动匹配后，可通过游戏小窗打开对应活动攻略。
- 「商店轮换」仅显示 Bungie 角色可见的内容，过期、离线或未授权时不会换用别的来源。「世界动态」另含公共商店、里程碑、官方新闻和公告。「接口中心」提供所有已收录操作的官方说明和可查询接口的参数表。
- 「配装实验室」可以导入当前装备、按六维目标规划护甲、模拟单武器输出，或进入「输出循环」比较多武器与技能组合。PvE 和 PvP 分开输入实测条件。触发与增益受规则和实测值限制。见[计算规则和来源](docs/workshop.md)。
- 「服务中心」管理账号同步状态、启动与通知、备份、应用和图鉴更新、诊断与 DeepSeek 预算。`%LOCALAPPDATA%\OrbitGuide` 内的 `orbit.sqlite3` 保存本机偏好、分账号数据与加密快照。备份含个人笔记和审核记录，需要妥善保管。勿分享任何本机配置和授权文件。原作、外部图标和联网功能会联系对应网站。

## 素材与声明

攻略版权归原作者及相应平台所有。本程序是独立非官方项目，与 Bungie 无隶属关系。Destiny、Destiny 2、官方图像与数据的版权归 Bungie, Inc. 及相应权利人所有。官网公开资源不代表拥有对外发行或商业授权。应用标志及界面图标出自 [Lucide](https://lucide.dev/icons/orbit)，动效来自 [Animate.css](https://animate.style/)。完整清单见 ASSETS.txt、sources.txt 及 licenses 目录。请参阅 [Bungie 创作者指引](https://help.bungie.net/hc/en-us/articles/360049201911-Intellectual-Property-and-Trademarks) 和 [第三方软件说明](https://help.bungie.net/hc/en-us/articles/360049199891-Destiny-2-PC-and-Third-Party-Application-Feature-Compatibility)。

## 从源码构建

在 Windows 上使用 Python 3.12 x64、Node.js 24 和 PowerShell。以下命令均在 OrbitGuide 源码目录运行。

```powershell
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
npm ci
npm run build
.venv\Scripts\python.exe backend\app.py
```

网页开发预览用 `npm run dev`，可以浏览本地索引。Bungie 登录、实际接口请求、系统热键和置顶小窗需桌面端。网页测试需要已安装的 Microsoft Edge。测试写入隔离的 build/smoke 目录。

```powershell
npm test -- --online
.venv\Scripts\python.exe -m unittest discover -s tests -q
.venv\Scripts\python.exe -X utf8 tools\atlas.py --verify
.venv\Scripts\python.exe backend\app.py --self-test --online
.\tools\pack.ps1
```
