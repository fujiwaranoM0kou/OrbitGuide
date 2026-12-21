# 星轨的世界动态与商店

「世界动态」读取 Bungie 的公共数据，不带守护者身份。进入「赛季与版本」会请求两份公开索引。其他页面在打开时各请求一次，单条详情在展开时读取。刷新按钮只更新当前页。关闭页面后不会将返回的内容写进本地商店缓存。

## 页面和官方接口

| 页面 | 公开接口 | 显示范围 |
| --- | --- | --- |
| 赛季与版本 | [GetCommonSettings](https://bungie-net.github.io/multi/operation_get_-GetCommonSettings.html) 和 [GetDestinyManifest](https://bungie-net.github.io/multi/operation_get_Destiny2-GetDestinyManifest.html) | 读取当前赛季、通票和神器的编号，检查中文物品表版本。版本一致只表示物品表标识相同，不表示所有攻略已更新。 |
| 活动轮换 | [GetPublicMilestones](https://bungie-net.github.io/multi/operation_get_Destiny2-GetPublicMilestones.html) | 显示官方当前公布的活动、任务和关联商人。只有找到对应本地攻略时才显示跳转按钮。 |
| 里程碑说明 | [GetPublicMilestoneContent](https://bungie-net.github.io/multi/operation_get_Destiny2-GetPublicMilestoneContent.html) | 可选的说明、提示和物品清单。部分里程碑没有扩展内容。 |
| 单条查询 | [GetDestinyEntityDefinition](https://bungie-net.github.io/multi/operation_get_Destiny2-GetDestinyEntityDefinition.html) | 用户指定的赛季、商人、活动修正、挑战目标或里程碑。只接受固定类型与正整数哈希。 |
| 公共商店 | [GetPublicVendors](https://bungie-net.github.io/multi/operation_get_Destiny2-GetPublicVendors.html) | 预览接口。仅显示公开商品与价格。角色专属商人可能整家缺席，不能据此判断是否买得起或已经拥有。 |
| 官方资讯 | [RssNewsArticles](https://bungie-net.github.io/multi/operation_get_Content-RssNewsArticles.html) | 第一页新闻摘要与官方原文链接，可能含 Bungie 其他作品。 |
| 服务公告 | [GetGlobalAlerts](https://bungie-net.github.io/multi/operation_get_-GetGlobalAlerts.html) | 关闭直播推送。没有公告不意味着服务器一定可连接。 |

2026 年 12 月 21 日核对的 [Bungie OpenAPI](https://github.com/Bungie-net/api/blob/master/openapi.json) 中，核心设置位于 GetCommonSettings 的 destiny2CoreSettings。该版本未列出独立的 GetDestinyLiveTileContent 或 GetDestiny2CoreSettings。程序使用文档列出的新闻和全局公告端点。此次实测设置和版本允许无密钥访问。其他接口请在「我的守护者」配置 Bungie API Key，开放范围仍由 Bungie 决定。

## 名称与有效性

活动、物品和里程碑名称由已安装的中文 Manifest 匹配。当前赛季等中文标签来自同一版 [赛季定义](https://www.bungie.net/common/destiny2_content/json/zh-chs/DestinySeasonDefinition-e677f6ea-2a1e-48d4-a8c8-700a39a62585.json)、[通票定义](https://www.bungie.net/common/destiny2_content/json/zh-chs/DestinySeasonPassDefinition-e677f6ea-2a1e-48d4-a8c8-700a39a62585.json)和[神器定义](https://www.bungie.net/common/destiny2_content/json/zh-chs/DestinyArtifactDefinition-e677f6ea-2a1e-48d4-a8c8-700a39a62585.json)。这些标签只在服务实际返回对应编号时显示。未知编号保留原值，缺少动态响应时不推算赛季或商品。更新静态索引时应同步核对 world.py 中的名称映射。官方数据可能将很远的日期用作开放结束时间，实际活动以游戏内公布为准。

「商店轮换」读取已授权角色的 [GetVendors](https://bungie-net.github.io/multi/operation_get_Destiny2-GetVendors.html) 以及必要时的 [GetVendor](https://bungie-net.github.io/multi/operation_get_Destiny2-GetVendor.html)。只展示仄及其子商店、永恒之诗轮换、先锋军械库和艾达-1 着色器的有效回复。购买资格来自 [销售状态和限制](https://bungie-net.github.io/multi/schema_Destiny-Entities-Vendors-DestinyVendorSaleItemComponent.html)，同款计数按物品哈希关联实际角色和仓库，可见词条按售卖索引关联。商店接口只读。无销售数据、已过期或无角色授权时，公共商店不会填充角色清单。公式计算的重置边界只用于限制条目有效期。

所有时刻从带时区的官方时间转换到本机时区。公共活动和销售的到期过滤在窗口内每 15 秒检查一次，不产生额外网络请求。新闻与公告仅渲染文本，外链限定在 Bungie 网站。没有读取过玩家的图鉴、背包或完成度时，世界动态也不会生成玩家数据。
