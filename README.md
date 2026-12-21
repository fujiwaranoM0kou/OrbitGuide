# Orbit · 星轨

Orbit is an unofficial Destiny 2 companion for Windows. It connects to the Bungie API to show character gear, vendor inventories and activity history. Players can search Chinese guides, open them in an overlay and plan builds locally.

为刚开始玩《命运 2》的玩家做的 Windows 桌面攻略助手。个人学习使用，界面与攻略以简体中文为主。支持 Windows 10/11 x64 和 Microsoft Edge WebView2 运行时。

[从源码构建](#从源码构建) · [连接 Bungie](BUNGIE.md) · [世界动态与商店](tools/world.md) · [生涯与战报](tools/career.md)

![星轨的关卡攻略库，支持分类、搜索、日期排序和个人 Tier](docs/library.png)

## 账号与隐私

攻略索引和本地图鉴可以免登录浏览。个人功能通过系统浏览器向 Bungie 授权，应用配置与会话由 Windows 当前用户的 DPAPI 加密保存在本机。装备操作需要额外权限，发送前会弹出确认窗口。可以在「我的守护者」中退出登录并清除本机配置。

请勿在 GitHub 的 Issue、提交记录或截图中附上 API Key、登录回调链接、令牌或个人档案。

## 第一次使用

从 GitHub 下载的源码需要按下方说明构建。如果已有 Windows 程序包，完整解压并保留 `_internal` 文件夹，双击 `OrbitGuide.exe`。原文与视频需要联网。连接角色仓库、商店、进度和活动时，打开「我的守护者」，参阅 [Bungie 连接指南](BUNGIE.md)。攻略库可按时间与个人 Tier 排序。配装实验室独立保存自己的草稿。

打开游戏时保持星轨运行。请选游戏的窗口化或无边框全屏模式。小窗是独立的置顶窗口，独占全屏可能遮挡它。打开它会占用键盘焦点。先拖动小窗标题栏调整位置，按 Alt + L 可以降低不透明度并让鼠标穿透，再次按下解除。Alt + Q 可直接回到搜索。实际焦点切换受 Windows 和游戏设置影响。星轨不注入游戏，不读取进程、不自动操作角色。

| 默认快捷键 | 动作 |
| --- | --- |
| Ctrl + K | 在主窗口搜索 |
| Alt + G | 显示或隐藏小窗，保留上一个条目，空闲时优先打开匹配的活动攻略 |
| Alt + Q | 在小窗快速搜索 |
| Alt + L | 切换鼠标穿透 |
| Alt + PageUp / PageDown | 在小窗切换个人笔记步骤，包括锁定时 |
| 方向键 / Enter | 选中并打开搜索结果 |
| Esc | 关闭搜索、退出详情或隐藏小窗 |

五个系统热键可在「偏好设置」重绑。如 Windows 提示按键占用，换用不冲突的组合。小窗正文字号可放大。可关闭动态效果。

## 可以查什么

- 搜「狼头」查加拉尔号角和获取攻略。「xklr」找虚空猎人，「bolibaoku」找玻璃宝库。支持昵称、英文、拼音和部分漏字或错字。
- 收录 145 条中文视频、45 篇图文，共 139 条关卡与主题攻略、51 条配装。来源包括 [哔哩哔哩](https://www.bilibili.com/video/BV1Xe8q6zE4N/)、[电玩帮](https://www.vgover.com/news/146098) 和 [游民星空](https://www.gamersky.com/handbook/202006/1297301.shtml)。保留原题、发布日期、平台、可核验的作者与网址。只索引原作，正文、插图和视频由原站提供。站点限制嵌入时可以点原文链接在浏览器打开。封面使用已有的 Bungie 题材图。
- 标题中明确写出的评级标为「原作」。在详情页点 S、A、B、C 或 D 记录个人 Tier，重复点击取消。可按最新、最早、个人 Tier 或相关度排列。时间来自作品发布页面，早期赛季内容可能已失效。攻略索引随应用版本更新。
- 「添加攻略」可存文字、图片、视频链接和自定义分类标签。空行拆分成步骤，图片支持单张 JPG、PNG 或 WebP，最大 2 MB。支持哔哩哔哩 BV 链接、YouTube 普通视频链接，其余 HTTPS 链接在浏览器中打开。
- 图鉴收录 5,945 条简中静态资料，包含历史武器和护甲。图标按需从 Bungie 联网读取。网络不可用时仍可搜索和查看文本。历史条目不意味着当前可获得。图鉴数据版本为 245114.26.10.13.2000-1-bnet.66137，来源和生成说明在 tools/atlas.md。
- 连接后，「我的守护者」支持按角色查物品与词条、对照同名武器、查看配装建议、收藏进度和近期活动。开启自动匹配后，可通过游戏小窗打开对应活动攻略。
- 「商店轮换」仅显示 Bungie 角色可见的内容，过期、离线或未授权时不会换用别的来源。「世界动态」另含公共商店、里程碑、官方新闻和公告。「接口中心」提供所有已收录操作的官方说明和可查询接口的参数表。
- 「配装实验室」允许手动搭配按职业、槽位、分支筛选的装备和技能，限制异域武器和异域护甲各一件。碎片预留六格，需要自己按星相确认槽位。登录后可导入当前角色的装备，或按单项属性从本角色与仓库搭配护甲，只更改草稿。护甲六维数值可以逐件手填，单项按 200 封顶。增益模拟只计算普通 PvE 目标的单发武器伤害。填写相同条件下的基础伤害，全局武器增益、目标减益、武器激涌各选最大百分比后相乘，手填的两项独立修正另乘。未自动处理触发条件、活动、勇士、持续时间、护甲属性对伤害的影响或 PvP 修正。参见 [叠加规则参考](https://hypernatrema.com/destiny/techs/damage-and-buff-stacking)。
- 本地设置、收藏、进度、历史、手写攻略与方案在 `%LOCALAPPDATA%\OrbitGuide\user.json`，个人评级也在此文件内，角色清单不写入磁盘。备份前请退出应用。请勿分享本地加密的授权文件。使用嵌入播放器、查询商品或加载图标时会联系对应外部网站。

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
