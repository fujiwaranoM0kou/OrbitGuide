# 目标词表审核与覆盖

[随包词表](../src/data/objective-aliases.json)涵盖 29 条非历史路线的 335 步。8 条主线共 257 步，每步有独立任务物品编号，共关联 294 条目标。按同路线、同语言比较，200 步的任务行无重复，57 步还需其他证据。21 条突袭和地牢的 78 步均需手选。**当前经画面核验的步骤为 0**。这些数字衡量静态资料覆盖，未测量 OCR 准确率或账号实时可读率。

## 复查四条试点

- **守护者的诞生**第 14 至 20 步共享高塔游览文案。第 18 步物品 `2721036673` 对应目标 `1752515698`，简中「与班西-44交谈」，英文「Speak with Banshee-44」。保留数字。第 14 和 20 步连萨瓦拉目标也重复。
- **邪姬魅影**「与火星上飞地内的艾可拉交谈。」在路线中出现 6 次。序章第 2 步和前置第 1 步分别是物品 `1826993016` 和 `2881823111`，其余四步也保存在冲突列表中。界面省略部分候选时仍需保留歧义。
- **玻璃拱顶（玻璃宝库）**的成就目标 `3280409940` 是「已完成汇流遭遇战」，[中文原作](https://safemoond2.com/zh-chs/guides/vault-of-glass#:~:text=%E6%B1%87%E6%B5%81)和[英文原作](https://www.shacknews.com/article/124508/vault-of-glass-raid-guide-destiny-2#confluxes)提供章节入口。没有可核验的当前目标画面。
- **预言**的成就、章节和历史目标可用词不同。[Destiny Lore Vault 的 Season of Arrivals 视频说明](https://www.youtube.com/watch?v=UpQwjCH0HtI)和[社区目标目录](https://www.destinypedia.com/Prophecy#Objectives)列出了两条可对应首尾首领的英文目标，仅收录在 `pending`。缺少直接核验的帧、时间点和现版本对照。没有根据段落顺序推测六面体，也没有翻译补造中文。

## 核对来源

- 路线与版本取自 [routes.json](../src/data/routes.json)，英文任务行取自 [story-en.json](../src/data/story-en.json)。重建时以 Bungie 同一快照的两个语言版本核对原文和编号。每条官方 `source` 保存定义表 URL，片段采用 JSON Pointer，指向编号和字段。直接打开可下载整张定义表，浏览器未必自动跳至该片段。
- `quest / description` 取自 [InventoryItem](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyInventoryItemDefinition.html) 的短任务行，长段落只取短摘录。`objective / progress` 取自该物品关联的 [Objective](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyObjectiveDefinition.html) 的 `progressDescription`。剔除图标占位和部分通用进度词。条目仅作候选，不能据此更改当前游玩、阅读或完成状态。
- `record / record` 是 [Record](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Records-DestinyRecordDefinition.html) 关联的成就目标。即使写着「已完成」，也无法证明本次进度。`record / chapter` 只保留原作短标题与链接，按标题文字标语言。两者仅供手选检索。章节和成就的编号对应关系沿用 [routes.py](../tools/routes.py) 和 [route_sections.py](../tools/route_sections.py)。
- 每个别名列出同路线、同语言、同用途下规范化后完全相同的其他步骤编号 `conflicts`。规范化统一全半角及大小写，保留字母、汉字与数字。仅任务行决定 `unique` 和 `ambiguous`，任一语言的任务行有冲突就标为后者。匹配进度行还要看该行自身的冲突。所有多人步骤均为 `manual`。模糊匹配和局部截图可能引入更多歧义。

## 审核命令

在项目根目录执行。前两条离线运行。后两条使用 `tools/guardian-cache` 的同版本官方定义，缺表时才读取 Bungie 公开 CDN。更换快照时请先核实本地缓存版本，现有缓存文件名没有版本号。

```powershell
python -B tools/objective_aliases.py --check
python -B tools/objective_aliases.py --review pilots
python -B tools/objective_aliases.py --verify
python -B tools/objective_aliases.py --build
```

`--review` 也接受单条路线 key，例如 `prophecy`。逐项列出步骤、目标编号、语言、摘录、冲突和出处。`--check` 查结构、章节对应关系和冲突，`--verify` 还逐项比对公开定义重建结果。只有 `--build` 会改写词表。

新增画面样本先核对使用授权、活动、步骤、语言、版本、出现位置、可复查原作链接和时间点，记录相同文字可能对应的其他步骤。没有复核的材料只进待审区。当前校验拒绝把屏幕规则直接写入候选列表。不要在索引中保存玩家图像、账号或个人 OCR 原文。

## 分路线统计

| 路线 | 步骤 | 任务编号 | 任务行无重复 | 需补证 | 手选 | 已核屏幕 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 守护者的诞生 | 21 | 21 | 14 | 7 | 0 | 0 |
| 暗影要塞 | 21 | 21 | 19 | 2 | 0 | 0 |
| 凌光之刻 | 36 | 36 | 28 | 8 | 0 | 0 |
| 邪姬魅影 | 24 | 24 | 13 | 11 | 0 | 0 |
| 光陨之秋 | 23 | 23 | 15 | 8 | 0 | 0 |
| 终焉之形 | 37 | 37 | 31 | 6 | 0 | 0 |
| 宿命边缘 | 37 | 37 | 35 | 2 | 0 | 0 |
| 反叛 | 58 | 58 | 45 | 13 | 0 | 0 |
| 玻璃拱顶 | 5 | 0 | 0 | 0 | 5 | 0 |
| 最后一愿 | 6 | 0 | 0 | 0 | 6 | 0 |
| 救赎花园 | 4 | 0 | 0 | 0 | 4 | 0 |
| 深岩墓室 | 4 | 0 | 0 | 0 | 4 | 0 |
| 门徒誓约 | 4 | 0 | 0 | 0 | 4 | 0 |
| 国王的陨落 | 5 | 0 | 0 | 0 | 5 | 0 |
| 梦魇根源 | 4 | 0 | 0 | 0 | 4 | 0 |
| 克洛塔的末日 | 4 | 0 | 0 | 0 | 4 | 0 |
| 救赎的边缘 | 5 | 0 | 0 | 0 | 5 | 0 |
| 永恒沙漠 | 4 | 0 | 0 | 0 | 4 | 0 |
| 破碎王座 | 3 | 0 | 0 | 0 | 3 | 0 |
| 异端深渊 | 3 | 0 | 0 | 0 | 3 | 0 |
| 预言 | 3 | 0 | 0 | 0 | 3 | 0 |
| 贪婪之握 | 3 | 0 | 0 | 0 | 3 | 0 |
| 二象性 | 3 | 0 | 0 | 0 | 3 | 0 |
| 守望者尖塔 | 3 | 0 | 0 | 0 | 3 | 0 |
| 深渊机灵 | 3 | 0 | 0 | 0 | 3 | 0 |
| 战争领主的废墟 | 3 | 0 | 0 | 0 | 3 | 0 |
| 晚星之主 | 3 | 0 | 0 | 0 | 3 | 0 |
| 分离教义 | 3 | 0 | 0 | 0 | 3 | 0 |
| 平衡 | 3 | 0 | 0 | 0 | 3 | 0 |
