# 星轨 · 生涯与战报

仅在个人页打开生涯标签后读取当前角色。切换栏目、刷新、选择一场活动或一件装备时按需请求，响应只保留在当前视图。使用 [Bungie OpenAPI 2.21.9](https://github.com/Bungie-net/api/blob/master/openapi.json) 的 GET 路由和组件定义。

| 页面 | 官方操作 | 数据边界 |
| --- | --- | --- |
| 角色生涯、最近两周 | Destiny2.GetHistoricalStats | 当前角色。日统计为 UTC 最近 14 天，仅列出返回的日期。 |
| 账号总览 | Destiny2.GetHistoricalStatsForAccount | 使用官方合并结果，活跃角色单列。各模式可能重叠。 |
| 武器记录 | Destiny2.GetUniqueWeaponHistory | 返回 API 单独统计的武器，含异域武器。 |
| 关卡记录 | Destiny2.GetDestinyAggregateActivityStats | 按 activityHash 区分活动，存在对应主题时可打开攻略。 |
| 赛后战报 | Destiny2.GetPostGameCarnageReport | 仅查当前角色近期活动提供的场次 ID。 |
| 单件装备 | Destiny2.GetItem | 仅查当前档案提供的实例 ID，显示实际返回的属性、可插入选项及可见目标。 |
| 公会 | GroupV2.GetGroupsForMember | 根据当前平台成员身份查询并验证所属公会。 |
| 公会周奖 | Destiny2.GetClanWeeklyRewardState | 只读 earned。官方明确说明 redeemed 始终返回假值，无法用于判断个人领取状态。 |
| 公会战绩 | Destiny2.GetClanAggregateStats | 官方预览接口。查询前重新核实公会关系。 |
| 关联平台 | Destiny2.GetLinkedProfiles | 只展示平台、名称、最后游玩日期与跨平台存档标记。 |

## 本地定义

运行 `python tools/career_data.py` 从 Bungie 简中 Manifest 的 DestinyObjectiveDefinition 和 DestinyMilestoneDefinition 提取公开名称，生成 `public/career-defs.json.gz`。版本由脚本中的 REV 固定。该文件仅含目标及公会奖励标签，不含任何个人记录。发布时与其他只读定义一起打包。游戏数据及译名归 Bungie 所有。
