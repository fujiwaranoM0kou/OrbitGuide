# 图鉴数据说明

应用读取打包好的 [atlas.json](../src/data/atlas.json) 和 [perk-pools.json](../src/data/perk-pools.json)。使用图鉴时无须登录，中文名、英文别名、标签和说明可离线检索。打开详情中的来源会访问外部网站，物品缩略图使用 Bungie 提供的在线地址。未打包游戏图像或客户端资源。

游戏名称、物品定义、数值及图标版权归 Bungie, Inc. 及相关权利人所有。Orbit Guide 是独立的个人非商业学习项目，与 Bungie 无隶属关系，未经 Bungie 背书。发布或再分发前请按照 [Bungie 使用条款](https://www.bungie.net/7/en/Legal/terms) 和 [创作者指引](https://help.bungie.net/hc/en-us/articles/360049201911-Intellectual-Property-and-Trademarks) 核实授权。Bungie API 密钥不得打包、共享或提交到版本库。

## 内容与来源

首次打包的 [Bungie 静态定义清单](https://bungie-net.github.io/multi/schema_Destiny-Config-DestinyManifest.html) 版本为 `245114.26.10.13.2000-1-bnet.66137`，简中物品定义的 CDN 修改日期为 2026-10-20。生成器固定版本的 [简中原始物品文件](https://www.bungie.net/common/destiny2_content/json/zh-chs/DestinyInventoryItemDefinition-e677f6ea-2a1e-48d4-a8c8-700a39a62585.json) 解压后约 199 MB，无需手动下载。

| 分类 | 条目数 | 查阅要点 |
| --- | ---: | --- |
| 武器 | 1,388 | 伤害属性、槽位、弹药、固有特性、面板、部分反勇士标记和收藏来源 |
| 装备 | 2,946 | 职业、部位、稀有度、异域防具效果，以及清单可关联的套装 |
| 技能 | 342 | 3 个职业、18 种分支及各自的超能、职业技能、位移、近战、手雷、星相、碎片 |
| 敌人 | 39 | 三类勇士与七个阵营的代表单位，提供中英文检索和原始参考链接 |
| 模组 | 384 | 护甲、武器、机灵、部分突袭模组及效果，排除明确弃用的条目 |
| 词条 | 846 | 武器特性、强化版本、原始特性、部件及框架 |

物品详情通过版本对应的物品哈希链接到 [light.gg 中文资料库](https://www.light.gg/db/zh-chs/)。部分页面可能需要浏览器验证。中文效果主要关联 InventoryItem、SandboxPerk、Collectible、EquipableItemSet、DamageType、InventoryBucket 和 Stat 静态定义。

- [Bungie 9.7.0 更新](https://www.bungie.net/7/zh-chs/News/Article/destiny_update_9_7_0) 用于辅助判断常见武器框架的反勇士分类。异域武器优先读取明确标记和说明。未显示标记的条目仍可能具备相应效果，进活动前请核对游戏内武器图标。
- [Bungie 8.0.0.1 更新](https://www.bungie.net/7/en/News/article/destiny_2_update_8_0_0_1) 用于排除五种已退役的武器规格模组。
- 敌人参考 [Bungie 新手指南](https://help.bungie.net/hc/en-us/articles/46237906997524--8-Enemies-and-Allies)、[终焉之形游戏预览](https://www.bungie.net/7/zh-chs/News/article/d2_intothelight_tfs_recap) 与 [Destinypedia](https://www.destinypedia.com/)，各条目自带独立来源。部分敌人用便于识别的中文称呼，英文名也能检索。

## Perk 词条池

- 详情页按 [Bungie 物品插槽](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemSocketEntryDefinition.html) 的顺序分列。存在 `randomizedPlugSetHash` 时只显示 [PlugSet](https://bungie-net.github.io/multi/schema_Destiny-Definitions-Sockets-DestinyPlugSetDefinition.html) 标为 [currentlyCanRoll](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyItemSocketEntryPlugItemRandomizedDefinition.html) 的候选。没有随机池时读取可复用集合、内联选项和初始值。排除空插槽、已标明弃用的特性、外观和击杀记录器。模组取清单插槽与图鉴模组的交集，单列展示。
- 1,388 件武器均有分列资料。394 件可切换同名收藏版本。切换仅改变词条池，基础面板及收藏来源属于图鉴版。按词条筛选时只查图鉴版，每个空格分隔的条件占用不同插槽，忽略模组。清单含塑形和强化定义，部分枪管或弹匣共用候选集合，游戏内还可能有额外限制。结果不能用来推断掉率、具体掉落组合或当前活动是否开放。
- 2,946 件装备中有 102 件也可切换同名收藏版本。从个人物品打开图鉴时，会按实际物品编号选择版本。无独立收藏记录的版本仅在编号与持有物品一致时提供。部分护甲只有可装模组。219 件没有符合条件的特性、原型或模组，页面会说明数据范围。套装件数效果仍保留在物品说明中。
- 相对主义、坚忍克己和唯我主义只在初始插槽中提供一组示例。两列各八个选项按 [Bungie 公布的异域职业物品分栏表](https://www.bungie.net/7/zh-chs/News/article/twid-05-09-2024) 映射到清单物品编号。名称、图标和效果读取同一份清单。

## 如何理解静态快照

- 同名武器按类型和元素区分，同名防具按职业和部位区分。相同分组通常保留一个代表版本，优先取有收藏记录、套装或配方的版本。复刻、不同赛季和随机词条组合可能存在差异。个人物品实际拥有的词条请查看「我的守护者」。
- 物品来源展示收藏文本，其中包含历史轮换、旧赛季和已下架活动。具体获取方式以当期游戏为准。静态清单不含玩家背包、实际掉落、催化剂完成度、升级状态或实时商店库存。
- 基础面板不含玩家实际装备的模组、随机属性、大师杰作或增益。
- 棱镜和普通分支的同名技能分别保留，职业和位移技能则会合并可用分支。技能标签按类型、职业和分支排列，棱镜条目可能额外包含原伤害元素。图鉴只列选择，不检查玩家是否解锁。

## 重建与验证

在项目根目录使用 Python 3.12 和 requests。打包应用直接读取已生成的文件，不必运行生成脚本。只有更新数据的开发者需要联网。

```powershell
python -B -X utf8 tools/atlas.py --verify
python -B -X utf8 tools/atlas.py
```

第一行检查现有索引的唯一编号、字段、装备槽位、技能覆盖、词条池关联和关键样例。第二行将固定版本的静态组件下载到临时目录，关联各表并重新生成索引，校验成功后才替换原文件。建议预留约 1 GB 临时磁盘空间和 2 GB 可用内存。如已有同一版本组件，可用 `--cache 目录` 指向它们，文件名见脚本的 COMPONENTS 表。

另可在本地为当前进程配置本人获准使用的 `BUNGIE_API_KEY` 后执行 `python -B -X utf8 tools/atlas.py --latest`。该模式仅在查询 [清单版本](https://bungie-net.github.io/multi/operation_get_Destiny2-GetDestinyManifest.html) 时发送应用密钥。Bungie 可能轮换静态地址或更改字段。更新前后请人工复核反勇士规则、模组、敌人、名称映射及已收藏条目编号，并重建前端资源。
