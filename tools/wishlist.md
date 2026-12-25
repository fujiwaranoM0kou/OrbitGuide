# 保险库武器评价

星轨用 Bungie 返回的武器编号与实例插槽，在本机逐行核对社区作者列出的组合。清单随应用打包，无需在 DIM 登录。库存和个人标识不会发给清单作者或第三方评价服务。点击原始资料会在浏览器里打开来源。

## 来源与版本

- [DIM 愿望清单说明](https://github.com/DestinyItemManager/DIM/wiki/Wish-Lists) 介绍了默认 Voltron 和附带负面清单的 Choosy Voltron。本版读取 [48klocs 社区仓库固定版本](https://github.com/48klocs/dim-wish-list-sources/tree/517a2050d7c385ad41e99bcd285ea09059bbba13) 中的 `choosy_voltron.txt`，含 294,584 行正向组合和 53 行明确的负面条目。行数包含不同作者和重复组合。MIT 许可见 `public/licenses/DIM-Wish-Lists.txt`。
- [Aegis 的 Endgame Analysis](https://docs.google.com/spreadsheets/d/1JM-0SlxVDAi-C6rGVlLxa-J1WGewEeL8Qvq4htWZHhY/) 使用 [JxP 整理的 DIM 清单](https://github.com/JxPv2/D2-Stuff/blob/5757982fdb26ce05938ce510f32591464faeefc3/dim_wishlists/aegis_endgame_spreadsheet_dim_wishlist.txt)，表内标注更新于 2026-08-19。仅处理明示至少两项 Perk 的 10,509 行。保留原文及原许可，见 `public/aegis/endgame.txt` 和 `public/aegis/LICENSE.txt`。Windows 包中的对应文件位于 `_internal/dist` 下。
- 内置清单随包保留。可在「保险库」中手动更新 DIM 或单独开启每七天检查，详见[来源、保护规则及回退方式](../docs/vault.md)。Aegis 仍使用打包版本。维护者可执行 `python -B -X utf8 tools/wishlist_data.py`，校验原始文件摘要并重建索引。更新版本需要同时核对原作列格式、标签、摘要和测试。生成器只对原始行做索引，不生成新组合。
- 详情中可查原始行号、物品和 Perk 编号。部分大型清单在 GitHub 上不能直接显示行内容，可查看作者原资料或下载清单按行号核对。

## 匹配规则

1. 只匹配相同武器编号。读取 [ItemSockets 与 ItemReusablePlugs](https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html)，同时检查已选 Perk 与本实例可切换且已启用的 Perk。不同要求必须由不同插槽满足。普通版与强化版只在同一插槽中存在唯一同名对应关系时归并。图鉴中列出的所有潜在掉落不会参与实例匹配。
2. 只有完整命中同一行，且该行带明确模式 God 标签时，才标为 God Roll。完整命中其他 DIM 正向行、Aegis S 或 A 级、或高优先级组合，标为「值得留」。完整命中只检查原作者列出的要求，未列入的大师杰作等属性不计入。其余 Aegis 等级只作参考。
3. 「双特性命中」表示同一条推荐中的主特性全部匹配，但缺其他部件。详情按来源和模式展示最接近的一条原始组合，依次优先完整 God、完整推荐、双特性和参考，再按匹配的主特性数量、总项数、已选项数和清单顺序排列。
4. 只有 Choosy Voltron 明确列出的负面条目才可进入「可拆候选」。该版负评点名整个武器版本。正向匹配、已锁定、已穿戴、不可锁定、邮政、异域、塑形、强化和大师杰作会阻止可拆标记。资料缺失、没有命中和较低评级均不会单独触发。应用不提供自动拆解。
5. 「重复待比较」独立计算。另有同一武器编号的非邮政副本完整命中更高档推荐时显示，并优先选择该件作为对比对象。完整 God 优先于普通完整推荐，不推断哪种玩法更适合玩家。重复标记可以与其他分类重叠。

## 搜索与统计

筛选按钮的数字包含保险库和角色，悬停可看保险库单独数量。可以使用 `is:godroll`、`is:wishlist`、`is:keep`、`is:core`、`is:compare`、`is:trashlist`、`is:unlisted` 和 `is:miss`。其中 `is:wishlist` 包含两种完整命中，`is:pve` 和 `is:pvp` 限定完整命中的玩法。与已有名称、锁定状态、数值等条件用空格组合。
