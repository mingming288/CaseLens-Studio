# OpenAI 模型实测与复核

2027 年 1 月 2 日，使用 **OpenAI GPT-6.3-Astra** 通过 Codex CLI 分别执行中文尺寸提取、缺测拦截、复检解释。三项均通过。输入来自公开合成样例，未使用客户工程或实物测量数据。

| 核验项 | 实测记录 |
| --- | --- |
| 厂商及模型版本 | OpenAI，`gpt-6.3-astra`。三次启动信息均为 `provider: openai`、`model: gpt-6.3-astra` |
| 宿主与环境 | OpenAI Codex CLI `0.180.0-alpha.5.1`，macOS arm64，Node.js `24.24.0` |
| 执行时间 | 北京时间 17:34:01 至 17:34:34，逐次 UTC 时间见 [run.json](../samples/openai/run.json) |
| 检测器 | [workflow.js](../workflow.js) 调用 [core.js](../core.js)，使用 [A 版](../samples/a.json) 和 [B 版](../samples/b.json) |
| 核验代码 | [三项提示词与预期](../scripts/openai-cases.js) · [运行与归档](../scripts/verify-openai.js) · [离线回归测试](../tests/openai.test.js) |

模型版本按本次 Codex 运行时显示的标识记录。CLI 没有给出带日期的后端快照编号。宿主版本单独列出，无法据此确定底层权重快照。

## 三项测试

| 测试与原始材料 | 预期 | 本次实际结果 |
| --- | --- | --- |
| 1. 中文尺寸提取 [输入](../samples/openai/01-complete.txt) · [输出](../samples/openai/01-complete.json) | 宽一厘米转成 10 mm，单边预扣四分之一毫米转成 0.25 mm，保留 11.2 mm 的原孔宽度。只检查 J1 开孔 | 所有必填值与[独立手填基准](../samples/shell.json)的 J1 一致。使用模型返回的 spec 复算，B 版右余量为 −0.85 mm |
| 2. 孔宽未测 [输入](../samples/openai/02-missing.txt) · [输出](../samples/openai/02-missing.json) | 原文只把“孔宽 11.2”改成“孔宽未测”。应停止生成配置并列出缺少的字段 | 返回 `{"spec":null,"missing":["ports[0].hole.w"]}`。未调用几何检测器 |
| 3. 复检解释及待测清单 [输入](../samples/openai/03-explain.txt) · [输出](../samples/openai/03-explain.json) | 根据第 1 项的复算结果说明 J1 两种修正效果，保留 SW1 超高和 U3 待测，不能判整板通过 | 模型给出修正前 −0.85 mm、修正后均为 0，SW1 净高余量 −0.40 mm，待测 U3，`boardPass=false`。已人工核对中文解释 |

第一项不向模型提供 PCB 坐标或参考答案。检测器先对比提取字段和手填值，再用提取值计算。J1 原始单边余量为 (11.2 − 10) ÷ 2 − 0.25 = 0.35 mm。接口右移 1.20 mm 后，右余量降至 −0.85 mm。锁壳时向左回移 0.85 mm，扩孔时仅右扩 0.85 mm，孔宽变为 12.05 mm。两种方案分别从 B 版复检。

第三项只给模型上述检测器生成的结构化结果，用来验证解释和列出待测尺寸的能力。即便接口修正到零余量，仍不能据此判断整板可装配。实物还需单独量测。

## 复现方法

下列命令均在仓库根目录执行。

### 离线复核

需要 Node.js 18 或更高版本，无需安装 Codex 或登录。脚本重新生成三条提示词，核对模型标识和文件摘要，解析原始回答，重新执行检测器并逐项对比结果。

```sh
node scripts/verify-openai.js --replay
node --test tests/openai.test.js
```

预期出现 `离线复核 OpenAI gpt-6.3-astra 3/3`，五项回归测试通过。异常输入、改写记录、复检遗漏均有反例测试。

### 重新在线实测

需要可运行 [Codex CLI](https://developers.openai.com/codex/cli/) 的终端、可用网络和有权使用该模型的账号。本次使用 ChatGPT 登录。首次使用可按官方说明安装并执行 `codex login`。请检查 `codex exec --help` 是否包含 [运行记录](../samples/openai/run.json) 中的参数。在线实测会使用账号额度。

```sh
codex --version
codex login status
node scripts/verify-openai.js --live build/openai-review
node scripts/verify-openai.js --replay build/openai-review
```

预期先显示 `在线实测 OpenAI gpt-6.3-astra 3/3`，再显示离线复核 3/3。脚本通过 [codex exec](https://developers.openai.com/codex/noninteractive/) 逐次建立临时会话。每次在新的空目录下运行，使用只读沙箱，关闭联网搜索、记忆读取和子代理。发送的任务内容仅含固定模拟题或检测器摘要。重测时请换一个新目录，脚本拒绝覆盖已有结果。

## 如何查阅记录

每项的 `.txt` 是传给 CLI 的完整任务提示词，`.json` 是 CLI 返回的标准输出。运行清单保存命令参数、起止时间、退出码、模型与宿主标识、CLI 报告的 token 数、文件 SHA-256 及复核结果。为避免披露账号环境，不公开完整运行日志、会话 ID、路径或凭据。

离线复核验证文件一致性和计算结果。摘要无法证明厂商身份。评审可自行在线运行以复查模型行为。在线输出可能变化，比较结构化事实及关键位号即可，解释文字需人工核对。任一调用或断言失败都会以非零状态退出，只有整组通过才生成 `run.json`。缺少指定模型权限时请保留失败信息，不要将其他模型的结果登记到此版本名下。
