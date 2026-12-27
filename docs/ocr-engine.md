# 本地截图文字识别

从已保存的 PNG、JPG、WebP 截图或 MP4、WebM 录像中框选任务标题和目标行，核对识别结果后再检索。小字、相似字和任务计数容易读错，建议保留数字和方向词，必要时手动改字。识别不证明角色当前处于某一步骤。

## 本机要求与排查

- 识别使用 Windows OCR。简体中文和英文按系统已安装的识别组件提供。自动模式优先读简体中文，未读出汉字时再尝试可用的英文。纯英文截图可直接指定英文。
- 缺少语言支持时，可在 Windows 设置中查找相应语言的文字识别组件。星轨不会代装组件或在线识别。也可以直接输入文字，继续使用检索。
- 选区经前端缩放后长边最多 2880 像素。识别服务接收的压缩图像最多 8 MiB，长边最多 4096 像素，同时最多 8,388,608 像素。若系统引擎限制更低，以系统限制为准。请缩小过大的选区，同一时间只识别一张图片。
- 识别模块只接收主动提交的选区，使用内存流解码，不接受图片路径和远程链接。它不抓屏、不监视目录或剪贴板，不保存图片或识别原文，不向模型发送内容。

## 引擎对照

在一台运行 Windows x64 和 Python 3.12 的电脑上，用[4.0 测试时的星轨界面截图](https://github.com/fujiwaranoM0kou/OrbitGuide/blob/v4.0.0/docs/agenda.png) 整图测试，分辨率 1366 × 850。每种引擎在独立 Python 进程中读取同一份已准备好的 Base64。首次计时包含模块导入与初始化，随后连续识别 5 次。时间包含 Base64 解码、图片解码和识别，不含选图、界面传输和攻略检索。

| 引擎 | 首次调用 | 后续 5 次中位数 | Python 依赖安装体积 |
| --- | ---: | ---: | ---: |
| Windows OCR，指定简体中文 | 203.5 ms | 114.5 ms | 1.04 MiB |
| RapidOCR 1.4.4，PP-OCRv4，CPU | 5973.5 ms | 987.3 ms | 252.77 MiB |

两者都读出了“守护者的诞生”。Windows OCR 把左侧的“成长路线”读成了“成长线”，RapidOCR 读对了该处。考虑本次响应速度和依赖体积，当前发行包选用 Windows OCR，保留人工修正。

对照组使用 rapidocr-onnxruntime 自带的 PP-OCRv4 中文检测与识别模型、移动版方向分类器，保持默认配置，通过 ONNX Runtime 1.32.0 执行。该结果仅代表这套组合，未测试 PaddleOCR 官方运行时。依赖体积按 site-packages 中相关文件求和，排除 pip 和 .pyc。Windows 一栏只计新增的 PyWinRT 包，系统语言组件另计。对照组计入隔离环境的引擎与依赖，未随星轨分发。两列体积都不能用作发行压缩包大小。

这是单张软件界面的可用性测试。真实游戏画面的步骤定位准确率、不同分辨率与低性能设备的表现仍待授权素材验证。

## 开发复测

在项目根目录执行以下命令。

```powershell
.\.venv\Scripts\python -m pip install -r requirements.txt
.\.venv\Scripts\python -X utf8 -m unittest tests.test_local_ocr -v
```

Windows 实测用例在缺少识别组件时跳过。发布验证还需检查已打包程序自测的 `ocrLanguages` 和 `ocrRead`，避免只验证开发环境。PyInstaller 需收集 `winrt` 命名空间及各子包中的 `_table.pywinrt` 文件。

`backend/local_ocr.py` 的 `status()` 返回 `available`、`engine`、`languages` 和 `error`。`recognize(image, language="auto")` 接受标准 Base64 或匹配 PNG、JPEG 的 data URL。可指定 `zh-CN`、`en-US`，也支持 `zh`、`en`。调用返回 `ok`、`text`、`language` 和 `error`。失败时正文为空，调用方应保留用户已手动输入的内容。
