# 2.3.1 · 跟随当前活动

在「我的守护者」登录自己的 Bungie 账号，确认「自动匹配副本攻略」已开启。游戏使用窗口化或无边框全屏。开始活动后按 Alt + G 打开小窗。需要在启动游戏时就显示小窗，可以在「服务中心 → 启动与通知」另行开启。主窗口会显示当前活动入口，阅读、配装等页面不会被强制切换。

- **跟随活动**　小窗在跟随状态下按 Bungie 活动编号打开路线。手动打开其他内容、输入搜索或播放视频会暂停自动切换。点击小窗左上角「恢复跟随」重新定位。小窗隐藏时不会抢焦点或改写你的进度。
- **限定搜索**　Alt + Q 打开搜索，Alt + J 打开攻略助手，主窗口可按 Ctrl + K。查看「本关」标签确认搜索范围。例如在「救赎的边缘」输入「老四」，可查看真理遭遇战及相关解谜。只检索有关联的路线和原作。想查其他副本、武器或配装，点击「全库」，已输入的关键词会保留。
- **定位主线**　主线活动的中文名称与唯一任务步骤对应时，会显示「任务名匹配」。例如《邪姬魅影》的「交流」可定位到主线第 3 步。重名或跨步骤任务需查看目录。突袭、地牢中无法据此判断当前 Boss、房间或解谜进度。界面中的「阅读位置」来自本机，可以用 Alt + PageUp 或 Alt + PageDown 翻页。
- **关闭自动化**　「偏好设置 → 活动跟随」提供两个独立开关，分别控制小窗自动跳转和搜索默认范围。关闭「我的守护者 → 自动匹配副本攻略」会停止独立的活动轮询。角色档案仍按原计划刷新。

## 数据来源和局限

通过 [Bungie GetProfile](https://bungie-net.github.io/multi/operation_get_Destiny2-GetProfile.html) 获取已选平台的 Characters 和 [CharacterActivities](https://bungie-net.github.io/multi/schema_Destiny-Entities-Characters-DestinyCharacterActivitiesComponent.html)。通常约每 40 秒检查，缓存和限流可能增加延迟。游戏活动与手动选中的保险库角色分别处理。遇到多个活动时取开始时间最新的一项。无法区分时不自动定位。不会根据上次通关记录、浏览记录或模式名称猜测当前副本。

2.3.1 随包路线表包含 443 个活动编号，归入 85 条路线。内置静态定义中有 41 个主线步骤可以按任务名唯一匹配。新赛季、新难度或权限限制可能导致部分活动无法识别。检测到返回轨道、失去授权、只读快照、活动请求失败，或同步及[官方数据生成时间](https://bungie-net.github.io/multi/schema_Destiny-Responses-DestinyProfileResponse.html)已超过 160 秒时，解除本关限制。手动阅读的内容可以继续查看。

小窗是独立的 Windows 置顶窗口。可选的游戏窗口检测只读取窗口标题。星轨不读取游戏内存、不注入代码、不分析网络流量、不模拟输入。活动匹配与搜索在本地完成，不会因为进入活动调用付费模型。Bungie 未为星轨提供单独认证。参阅 [Bungie 账号限制政策](https://help.bungie.net/hc/en-us/articles/360049517431-Destiny-Account-Restrictions-and-Banning-Policies)和[第三方应用兼容性](https://help.bungie.net/hc/en-us/articles/360049199891-Destiny-2-PC-and-Third-Party-Application-Feature-Compatibility)。
