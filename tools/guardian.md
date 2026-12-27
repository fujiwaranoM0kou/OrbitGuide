# 守护者档案数据

`backend/profile_data.py` 只调用上层传入的 Bungie GET 函数。登录和会话管理由调用方负责。档案、个人战绩和角色背包不会由解析器写入磁盘。用于翻译名称、识别活动并链接图鉴的公开静态定义保存在 `public/guardian-defs.json.gz`。

## 官方接口

- [GetProfile](https://bungie-net.github.io/multi/operation_get_Destiny2-GetProfile.html) 一次取回多个组件。已装备和背包均按角色区分，仓库及账号共享堆叠物品单列。装备只使用对应实例实际返回的属性、光等和可见启用词条。部分组件缺失时，显示可用条目和不完整提示。未获授权的收藏、成就概览会省略。
- 保险库分栏参考 [DIM](https://destinyitemmanager.com/zh-CHS/)。占用格数按保险库中的实例和堆叠条目统计，容量读取 [InventoryBucketDefinition.itemCount](https://bungie-net.github.io/multi/schema_Destiny-Definitions-DestinyInventoryBucketDefinition.html)。档案未提供保险库组件时不显示零占用，也不能发起转移。角色栏的分母是该槽位的容量，分子包含穿戴和背包，筛选不改变实际占用。
- 拖放与详情按钮均走桌面确认窗口。仅支持单件武器和护甲。只有 [transferStatus](https://bungie-net.github.io/multi/schema_Destiny-TransferStatuses.html) 为零的背包或保险库物品才能转移。确认前后用当前档案校验实例、位置、目标角色及容量。跨角色转移会明确列出两步，先存入保险库，再取到目标角色。第二步失败或超时时先同步库存，不自动重试。其他类型仅供查看。
- [组件编号表](https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html) 对应档案清单 `100,102,103,200,201,202,204,205,206,300,302,304,305,310,800,900`。组件 100 可提供当前平台的版本拥有标志，206 用于游戏内配装，310 用于确认可切换的词条和模组。轻量活动查询只取 `200,204`。详见[清单规则](wishlist.md)与[套装管理](../docs/vault.md)。
- [当前角色活动](https://bungie-net.github.io/multi/schema_Destiny-Entities-Characters-DestinyCharacterActivitiesComponent.html) 优先使用选中角色。未选角色时，优先最近开始活动的角色，其次为最近游玩的角色。当前活动编号为零时不使用旧战役记录。未知的突袭和地牢不会自动指向其他关卡攻略。
- [GetActivityHistory](https://bungie-net.github.io/multi/operation_get_Destiny2-GetActivityHistory.html) 展示所选角色最近一页，最多 25 条。时长单位为秒，完成活动和获得胜利分开理解，缺少的数值予以省略。
- [收藏状态](https://bungie-net.github.io/multi/schema_Destiny-DestinyCollectibleState.html) 与 [记录状态](https://bungie-net.github.io/multi/schema_Destiny-DestinyRecordState.html) 分别按账号与所选角色可见条目合并。成就目标完成后即纳入统计，即使尚未领取奖励。有效分数取 `activeScore`，若未提供则用 `score`。

## 静态定义和测试

运行 `python -B tools/guardian_data.py` 会下载与 [图鉴](atlas.md) 同一版本的简中清单组件及英文活动名称，按编号关联并生成压缩索引。静态数据由 Bungie 提供，版权归 Bungie, Inc. 和相关权利人所有。索引包含 36,672 个物品名称与 3,736 个活动名称。图鉴索引通过精准编号或同名、品质、职业、部位及属性的组合匹配物品。首选游戏内当前词条和实例数据。更多说明见 [Bungie 公开清单文档](https://bungie-net.github.io/multi/schema_Destiny-Config-DestinyManifest.html)。

运行 `python -B -m unittest discover -s tests -p test_catalog.py -v` 可以核对静态索引、活动关联、来源元数据和可查询接口。
