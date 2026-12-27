# 战斗浮窗与敌人速查

## 开荒前准备

1. 进入「偏好设置 → 战斗浮窗」。在「副本布局、分工与机制图」选副本和开荒布局。选具体阶段可看对应图解或机制章节，点「固定本步」显示目标。
2. 写入本人的职责和报点，按回车或点「保存分工」。最多 60 字。可先填整个副本，再为个别阶段单独填写。步骤级的分工优先，清空后回到副本分工。仅在当前账号下保存。
3. 上传自己有权使用的 JPEG、PNG 或 WebP 文件。每张最多 5 MiB、2500 万像素。步骤图优先于副本图，缺图时游戏中的图片组件会隐藏。
4. 「组件与位置」控制当前选中的常用布局。共四个组件，各自记住显示、缩放、不透明度和位置。右侧、左侧或双栏按钮会重排该套组件，保留缩放和透明度。步骤与进度至少保留其一。

## 游戏中操作

- 按 **Alt + H** 显示或收起战斗浮窗。默认鼠标穿透，游戏使用无边框或窗口模式。用 **Ctrl + Alt + H** 进入编辑，拖动标题栏、滚轮缩放、Shift 加滚轮改变透明度。布局图标可以单独恢复该窗的自动位置。勾号保存并恢复穿透。
- 编辑时点击进度条数字切换阶段，点「标为完成」更新自己的攻略进度。步骤卡可切回活动跟随，或打开当前小窗攻略。收起阅读小窗时用 **Alt + PageUp / PageDown** 控制浮窗。副本变动由 Bungie 数据驱动，当前遭遇战由玩家自行选择。
- 开荒布局默认启用「分工与原作」。锁定时优先显示分工，编辑时点来源按钮直达原站，箭头翻到更多资料。直接定位为中文优先，其次英文。缺少分段的来源明确标为整篇。来源链接由系统浏览器打开。没有分工和资料时此组件会自动隐藏。

## 资料出处

[Endgame Atlas](https://atlas.ryndi.dev/) 的 21 个活动共匹配 78 个遭遇战章节，其中 60 处核对到署名图示。对应入口会区分「本关图解」和「本关机制」。活动章节按实际目标关联，例如[真理](https://atlas.ryndi.dev/activity/salvations-edge#enc-verity)，不套用原站章节编号。另有[门徒誓约中文符文图](https://game.3loumao.org/65107?language=zh)、[最后一愿图标表](https://www.bilibili.com/read/cv4994927/)、[许愿墙](https://worldsofdestiny.com/maps-and-infographics/last-wish-raid/)、[真理机制](https://www.vgover.com/news/106860)及[真理辅助工具](https://atlas.ryndi.dev/tools/verity)。这些入口只链接到原站。站点语言、可访问性和页面变更由原站决定。

「游戏图鉴 → 敌人」收录 39 个条目的攻击、机制及原文关键词。眩晕信息来自 [Bungie 帮助](https://help.bungie.net/hc/en-us/articles/46237906997524--8-Enemies-and-Allies#:~:text=Barrier%20Champions)。其他条目对应 Destinypedia 的战斗章节，可直接对照[普通哥布林](https://www.destinypedia.com/Goblin#Gameplay)与[傀儡哥布林](https://www.destinypedia.com/Taken_Goblin#Gameplay)。原文没有明确说明的部位不会自动标注成精准弱点。特殊关卡变体与游戏更新可能改变机制，具体以游戏为准。

## 验证

```powershell
.venv/Scripts/python.exe -B -X utf8 -m unittest tests.test_hud_components tests.test_enemy_references
node tests/hud-ui.mjs
node tests/enemy-ui.mjs
```

手动检查原站章节和原文关键词时，可在运行上述 Python 测试前设置 `$env:ORBIT_CHECK_REFERENCES='1'`。这会访问公开页面，不读取账号、攻略库或 API 密钥。
