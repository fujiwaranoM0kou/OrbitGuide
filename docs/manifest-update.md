# 官方静态定义更新

桌面端的「检查」只读取 [Bungie 公开清单](https://www.bungie.net/Platform/Destiny2/Manifest/)，不会下载整套定义。该接口当前允许匿名读取。本模块不读取应用密钥、登录凭证、角色编号或仓库物品。若官方调整访问条件，检查失败时继续使用本机数据。

## 下载与切换

- 只有主动发起更新且清单发生变化时才同步组件。根据 [GetDestinyManifest](https://bungie-net.github.io/multi/operation_get_Destiny2-GetDestinyManifest.html) 返回的 [jsonWorldComponentContentPaths](https://bungie-net.github.io/multi/schema_Destiny-Config-DestinyManifest.html) 读取图鉴、词条与角色定义所需的 16 张语言分表，包括简中 Record 和 Objective。只接受 Bungie 固定 HTTPS 主机、约定语言和表名的组件地址，不跟随重定向。
- 更新按文件复用。链接与已缓存组件完全相同且校验通过时跳过下载。链接全部变化时可能需要重新获取全部 16 个文件。当前快照仅两份中英文物品表解压后合计约 398 MB，构建期间还需额外可用内存和临时磁盘空间。界面中的字节数按本次下载的解压后组件计量，与网络实际传输量可能不同。
- 所有构建都在本机独立临时目录执行。先建立图鉴和每个版本的词条池，再用同一批数据关联活动和个人物品定义。校验打包结果、表间引用、装备版本、技能分类及主要数据表完整性。校验成功后才以原子替换方式写入新指针。
- 当前进程继续使用启动时的数据。重启后检查图鉴、词条池、角色定义和 `field-facts.json.gz` 四份文件的 SHA-256。旧版三文件快照继续可读。通过后统一切换到已校验的版本。网络错误、取消、格式改变或构建失败不会替换当前指针。启动时指针不完整或内容损坏则回到安装包中的数据。
- 配置位于用户数据目录下的 `manifest` 子目录。缓存保存在 `components`，版本指针为 `active.json`。缓存只包含公开静态数据。攻略检索、玩家物品请求、DIM 清单更新和应用程序升级独立运行。

「检查掉落与催化更新」独立读取 [deepsight.gg 的掉落定义](https://definition.deepsight.gg/DeepsightDropTableDefinition.json)等公开资料，搭配当前静态定义重建。变更在重启后加载。历史掉落不保证本周开放。只有明确核对的遭遇战名称会跳转到单个步骤。

## 验证与维护

运行 `.venv/Scripts/python.exe -X utf8 -B -m unittest tests.test_manifest_update -v` 可检查下载范围、无变化时跳过、缓存损坏、失败和取消。存在 `tools/atlas-cache` 与 `tools/guardian-cache` 中的同版官方源文件时，还会在临时目录中完整重建，比对内置图鉴文件、词条池和角色定义内容，并验证二次构建复用、重启切换及损坏回退。缺少开发缓存时仅跳过这一项，测试不会自行下载大文件。

生成器和内置快照说明见 [图鉴数据说明](../tools/atlas.md)。替换内置数据包时同步维护生成器中的快照编号与 `backend/manifest_update.py` 中的 `BUNDLED_VERSION`。打包需带上 `tools/field-facts.json.gz`、`tools/field-sources.json.gz`、`src/data/field.json`、`tools/enemies.json`、`src/data/articles.json` 和 `src/data/videos.json`。
