# 5.0 离线截图评测

在项目根目录运行，使用已装好依赖的 Node、项目 `.venv` 和 [Windows OCR](ocr-engine.md)。脚本只读明确指定的本地清单和其中列出的图片，使用应用的 [检索代码](../src/lensIndex.ts)。不启动监听端口，不联网或写入报告，不打印路径、场次号或识别原文。

```powershell
node tools/evaluate-lens.mjs --smoke
node tools/evaluate-lens.mjs D:\OrbitSamples\labels.jsonl debug
node tools/evaluate-lens.mjs D:\OrbitSamples\labels.jsonl acceptance
```

`--smoke` 使用星轨界面图 [agenda.png](agenda.png)，从整图 OCR 中选出含“守护者的诞生”的任务行再检索。它只验证程序能跑通，**没有提供真实游戏准确率或覆盖率**。正常评测按原始 OCR 文本检索，不按标签挑选文字。应用检索只取前 24 行，建议先框好目标区域。

## 准备样本

在仓库外的本地非同步目录中放置有权使用的游戏截图或历史录像取帧，手动裁掉账号、聊天和队友信息，保留完整目标行、方向、否定词和数字。无目标场景也取同一处区域。每张 PNG/JPEG 最大 8 MiB，尺寸遵循引擎限制。不要上传或提交样本、清单和原文。

用同目录的 UTF-8 JSONL 统一登记两组，每行一张。下列内容仅为字段示例。

```jsonl
{"authorized":true,"image":"a01.png","session":"run-01","split":"debug","language":"zh-CN","path":"new-light","step":"q505143283","scenario":"standard"}
{"authorized":true,"image":"b01.jpg","session":"run-02","split":"acceptance","language":"auto","step":null,"scenario":"blank"}
```

- `authorized` 需经素材使用者确认。图片只填同目录文件名。用不含个人信息的小写字母、数字、短横线或下划线标记场次。一次独立判断取一帧，整场录像及其相邻帧、重编码和不同裁剪都沿用同一个 `session`。
- 先分场次，再调试。默认只评测 `debug`。冻结词表和规则后再跑 `acceptance`。两组一起检查，同场次跨组或图片字节重复时整批拒绝，仅选中组进入 OCR。不同清单、重编码和相似画面需人工检查。
- 有目标时按[词表](../src/data/objective-aliases.json)标注 `path` 和 `step`。无可判断目标时填 `step:null`。默认全库检索，仅在活动已独立获知时填写可选的 `scope` 路线编号。分开记录全库与限定范围的结果。
- `language` 可用 `auto`（默认）、`zh-CN`、`en-US`。`scenario` 可用常规 `standard`（默认）、重复目标 `repeat`、长时无文字 `blank`、灭团 `wipe`、跨存档 `checkpoint`、直接进尾王 `boss`、语言切换 `language`、分辨率切换 `resolution`。分别抽查切换前后、不同 HUD 边界、暗场和特效。工具逐帧独立检索，不能检验跨帧状态或自动跳转行为。

## 读懂结果

标准输出按总体和场景列出帧数、场次数、命中数、分母和百分比。分母为零时百分比为 `null`。未读到文字按无候选计，组件缺失、格式错误和超时会中止评测。

| 字段 | 统计口径 |
| --- | --- |
| `top1` / `top1WithTies` / `top2` | 以全部有目标帧为分母，分别要求正确步骤独占最高分、位于最高分集合（含独占和并列）、进入界面实际排序前两位。均核对路线和步骤 |
| `manual` / `ambiguous` | 有目标帧中第一项需手选、第一项有冲突或第二项差距不超过 5 分的比例，两项可重叠 |
| `candidateCoverage` / `allCandidateCoverage` | 有目标帧、全部帧中返回任意候选的比例，含错误候选 |
| `falseCandidate` / `ocrRead` | 无目标帧中出现候选的比例、全部帧中读到非空文字的比例 |
| `latencyMs` | 全部帧 OCR 与检索用时之和的 P50、P95。每帧独立 Python 进程，含引擎初始化，不含进程启动、文件读取、传输或人工框选 |

候选需要人工确认。以上数字不能推算实际自动定位精确率、误跳次数、人工纠正次数或目标出现至用户确认的时间。
