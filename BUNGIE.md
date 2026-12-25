# 星轨 2.3.0 · 连接 Bungie

星轨把 Bungie 的档案、装备、活动与商店数据和本地攻略、简中图鉴关联起来。首次配置约需几分钟。攻略索引、基础图鉴、手动配装和赛季版本信息不需要登录。图文和视频从原站加载，需要联网。

## 首次连接

1. 在 Windows 客户端打开「我的守护者」，点开 [Bungie 开发者门户](https://www.bungie.net/en/Application)。使用你自己的 Bungie.net 账号新建个人应用，按页面要求填写名称和用途。
2. 常规桌面应用选择 **Public**。如果你单独控制个人 **Confidential** 应用，按下文说明在本机配置同一类型。复制下面的 Redirect URL，确保结尾没有斜杠。星轨通过该地址接收授权结果。

   ```text
   orbitguide-d2://oauth/callback
   ```

3. 查看个人档案只需勾选下表中的前两项。按需选择第三项来操作物品。保存后，将同一应用的数字 **Client ID** 和 **API Key** 分别填入星轨。不要把密钥、回调链接、访问令牌或任何密码发送给别人。请勿填写 Client Secret 或 Steam 密码。
4. 点击「保存并前往 Bungie 授权」。保持星轨运行，在系统浏览器里核对网站和权限，登录并授权。浏览器询问是否打开星轨时允许打开。授权过程最多等待 5 分钟。
5. 星轨优先选择跨平台存档主账号，随后选择当前活动角色或最近游玩的角色。使用其他平台或角色时，在「我的守护者」选择对应平台和角色卡。手动选择角色后，系统会记住这个账号的角色选择。

| 门户中的权限 | 用途 |
| --- | --- |
| `ReadBasicUserProfile` | [读取已登录用户关联的平台账号](https://bungie-net.github.io/multi/operation_get_User-GetMembershipDataForCurrentUser.html) |
| `ReadDestinyInventoryAndVault` | [命运 2 私有档案读取权限](https://bungie-net.github.io/multi/schema_Applications-ApplicationScopes.html)，包括库存、仓库、货币、商店与进度 |
| `MoveEquipDestinyItems` | 可选。用于穿戴、存取、领取、锁定装备，切换游戏内配装及追踪任务。每次均需确认 |

Bungie 的 [Public 客户端授权说明](https://github.com/Bungie-net/api/wiki/OAuth-Documentation) 明确说明这类应用没有刷新令牌。星轨按返回的有效期显示到期时间。到期后点「Bungie 登录」重新授权即可，保留的应用配置可以继续使用。星轨只将授权码发送到官方令牌端点。如果变更应用权限，请退出后重新授权。

个人电脑使用自己控制的 Confidential 应用时，选择相应类型并在本机输入该应用的 Client Secret，重新授权。只有收到仍有效的刷新令牌后，程序才会在运行期间尝试续期，并随成功响应替换旧令牌。断网时暂缓重试，凭证过期或被撤销时需重新授权。请勿在聊天、截图、安装包或共享仓库中放入密钥。更换应用配置将清除旧应用下所有已存会话和离线角色快照。

## 连接之后

| 入口 | 实际用途 | 官方数据来源 |
| --- | --- | --- |
| 保险库 | 分栏查看保险库与角色库存。单件武器和护甲支持拖放或点选转移，也可按位置穿戴、锁定或从邮政领取 | [GetProfile](https://bungie-net.github.io/multi/operation_get_Destiny2-GetProfile.html) · [TransferItem](https://bungie-net.github.io/multi/operation_post_Destiny2-TransferItem.html) |
| 保险库 → 武器评价 | 本地比对社区清单，仅按实例插槽及可切换的词条判断，评价不需要装备写权限 | [ItemSockets 与 ItemReusablePlugs](https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html) |
| 我的守护者 → 物品库 | 查看穿戴、背包、邮政和共享仓库，筛选词条、属性和重复武器。缺少组件时会提示 | [GetProfile](https://bungie-net.github.io/multi/operation_get_Destiny2-GetProfile.html) |
| 我的守护者 → 配装建议 | 按标题和标签与库存匹配。可见词条按实例显示，同名强化版需自行核对 | [物品实例与插槽](https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html) |
| 我的守护者 → 收藏与进度、近期活动 | 查看货币、可见收藏与成就、里程碑和最多 25 场记录。统计范围由当前账号返回的组件决定 | [GetActivityHistory](https://bungie-net.github.io/multi/operation_get_Destiny2-GetActivityHistory.html) |
| 我的守护者 → 生涯与战报 | 账号与角色统计、武器、关卡、战报、实例详情、公会和跨平台档案。详见 [生涯与战报](tools/career.md) | [官方战报](https://bungie-net.github.io/multi/operation_get_Destiny2-GetPostGameCarnageReport.html) |
| 世界动态 | 赛季、活动轮换、公共商店、公告和新闻。见 [动态与商店](tools/world.md) | [公共里程碑](https://bungie-net.github.io/multi/operation_get_Destiny2-GetPublicMilestones.html) |
| 商店轮换 | 优先展示仄、永恒之诗和高塔周选中角色可见的部分。价格、资格、持有数、可见词条与属性取决于接口数据 | [GetVendors](https://bungie-net.github.io/multi/operation_get_Destiny2-GetVendors.html) 和 [GetVendor](https://bungie-net.github.io/multi/operation_get_Destiny2-GetVendor.html) |
| 游戏小窗 | 识别当前活动，按个人 Tier 与发布日期匹配有明确关联的原作。可关闭自动匹配 | [当前角色活动](https://bungie-net.github.io/multi/schema_Destiny-Entities-Characters-DestinyCharacterActivitiesComponent.html) |

**游戏中查攻略**　选中正在玩的角色。在小窗还没打开其他条目时，按 Alt + G 可打开匹配攻略。已经在阅读时保留当前内容，按 Alt + Q 返回速查。按 Alt + L 让鼠标穿透，个人笔记有分步内容时，按 Alt + PageUp 或 PageDown 翻步。数据可能延迟，星轨无法据此判断首领阶段或队伍分工。没有对应攻略时可手动搜索。

**配装实验室**　让方案职业与角色一致。「导入当前装备」替换草稿中的武器、护甲和护甲属性，保留原技能、分支和笔记。只映射图鉴中能识别的装备，未匹配栏位留空。选定优先属性后点「从库存搭配护甲」，会从当前角色和仓库挑选五件有属性的护甲，最多一件异域，不计邮政与其他角色背包。按目标属性点数选择，单项有效上限 200，同分时参考总点数。缺失的属性按 0 计。手动保存后写入本地方案，只保存图鉴编号与属性点数，不会把游戏里的物品调动到角色身上。随机词条、模组触发和活动修正仍需自行确认。

**刷新节奏**　正常情况下每 5 分钟刷新档案与历史，每 15 分钟更新角色商店。自动匹配开启时约每 40 秒更新活动。点击「同步资料」可手动请求。限流或网络错误会延后重试。商品按到期时间隐藏，角色商店没有有效数据时保持为空。世界动态中的公共商店单独请求 Bungie 的预览接口，仅供查看。持有数量按相同物品编号或官方标志判断，具体词条可能有差异。实际可买内容以游戏内为准。

## 装备操作

「我的守护者 → 物品库」选中物品，展开「在游戏中操作」。可对符合位置条件的单件装备穿戴、存取、锁定或从邮政领取。可追踪的任务会显示相应按钮。「配装建议」还可以选择角色背包中的不同槽位批量穿戴，或者直接应用已存在的游戏内配装。

每次操作先按当前账号和物品实例生成请求，再弹出 Windows 确认框。仅在你确认后才发给 Bungie。接口可能受活动状态、装备位置、限制条件及权限影响。批量操作可能部分成功。网络超时后应核对游戏中的实际状态，程序不会自动重发。配装实验室始终只编辑本机草稿。

## 接口中心

目录来自 [Bungie OpenAPI 2.21.9](https://github.com/Bungie-net/api/blob/master/openapi.json)。135 项操作中，88 个 GET 与 6 个查询用途的 POST 可以在界面构造参数并查询。个人页另接入 7 个操作接口。其余 34 项只链接官方文档，包括群组管理、好友关系变更、部分配装编辑与高级授权流程。接口中心不会直接发出装备写入请求。

选择分类或搜索接口，带星号的参数需要填写。登录后可从当前档案带入平台、角色和部分实例编号。逗号分隔的组件由 [Bungie 官方组件表](https://bungie-net.github.io/multi/schema_Destiny-DestinyComponentType.html) 定义。响应只在当前页面展示，包含个人信息的结果不要公开分享。不同接口可能还需要社交、公会或专属应用权限。接口被收录不代表当前密钥一定有权调用。

## 本机数据与退出

- `%LOCALAPPDATA%\OrbitGuide` 中的 `application.bin` 保存应用参数，`orbit.sqlite3` 的加密区保存分账号会话及角色快照。有效的旧 `session.bin` 可在启动时迁移。使用当前 Windows 用户的 [DPAPI](https://learn.microsoft.com/windows/win32/api/dpapi/nf-dpapi-cryptprotectdata) 保护。不要分享或打包这些文件。
- 点击授权时临时注册当前 Windows 用户的 `orbitguide-d2` 协议，并校验随机 state 和等待时间。完成、取消、超时或正常关闭时清理临时关联及 `signin.bin`、`callback.bin`。不会替换其他程序注册的处理器。
- 仅保留上次成功同步的角色资料、整理后的近期活动及商店快照，过期商品会隐藏。离线快照不允许修改游戏装备。个人方案、收藏、标记和历史等记录按账号保存。攻略审核库和应用设置在本机共用。
- 「退出登录」和「移除」清除对应会话与角色快照，保留本地笔记和方案。切换其他已存账号可保留原会话。需要更换应用时可继续点「清除本机配置」。若还需撤销服务器上的许可，在 Bungie.net 账号设置的已授权应用中撤销。

## 连接排查

- 没有回到星轨时，检查 Redirect URL、浏览器打开外部应用的提示和授权倒计时。等待超过 5 分钟需要重新开始。不要将授权回调复制到聊天或日志。
- 找不到角色时，核对 Bungie.net 账号、跨平台存档和当前选择的平台。仓库不完整时核对两项权限，并重新授权。
- 若角色商店没有商品，请确认当前角色和轮换时间。未匹配到活动时可以按 Alt + Q 直接检索。
- 已直接核验无密钥可访问的官方核心设置和 Manifest。需要真实账号的授权、档案和装备操作尚未验证。
