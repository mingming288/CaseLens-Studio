# CaseLens 板壳复检助手

#嘉立创EDA AI生态热身赛

**改版后还能沿用旧壳吗？** CaseLens 将两版 PCB 放在同一个旧壳坐标系下，计算接口四边余量与器件净高，比较移动接口和扩大开孔两种方案。报告会保留修正后仍存在的冲突和缺测项。

[目标验收表](docs/目标验收表.md) · [五个可复现案例](#五个可复现案例) · [OpenAI 三项实测](docs/OpenAI实测.md) · [首轮 EDA 采集记录](docs/首轮验收.md) · [第三方装配对照](docs/third-party/README.md)

## 获取源码与安装

1. 从 [Node.js 官网](https://nodejs.org/zh-cn/download)安装 18 或更新版本。终端执行 `node --version` 确认版本。核心检测器、命令行和离线报告均无第三方依赖，无需执行 `npm install`。
2. 有 Git 的用户可在终端运行以下命令。也可以在[仓库首页](https://github.com/mingming288/CaseLens-Studio)选择 **Code → Download ZIP**，解压后在包含 `caselens.js` 的目录打开终端。

```sh
git clone https://github.com/mingming288/CaseLens-Studio.git
cd CaseLens-Studio
```

3. 先运行下方演示。五个内置案例都可以离线复现。只有采集实际工程才需要嘉立创 EDA 专业版，采集脚本和 Python 测试需要 Python 3.9 或更新版本。

## 打开第一份报告

在仓库根目录执行以下命令。若已生成过默认报告，请改用 `node caselens.js --demo --out build/demo-02`，并打开新目录中的文件。

```sh
node caselens.js --demo
```

用浏览器打开 `build/demo/index.html`。点击「允许扩孔」和「模拟修改 J1 并复检」，观察右侧条纹消失，SW1 超高和 U3 缺测仍保留。点击「看剖面」定位按键。修改右下角的限高、公差或开孔后会重新计算。修改保存在本次页面中，刷新前可导出输入数据包。

- `index.html` 是可单独打开、断网使用的交互工作台。支持直接载入 `bundle.json`，也可同时载入 `a.json`、`b.json` 和 `shell.json`。
- `report.md` 记录修改前后余量、位号变化、剩余冲突及按型号和安装面整理的待测清单。
- `report.json` 含 `base`、`current`、`lock`、`expand`。每个方案的 `simulated` 保留复算输入，`result` 是重新执行检测器得到的结果。
- `bundle.json` 是两份原始输入和外壳约束。复现时使用 `node caselens.js --bundle build/demo/bundle.json --out build/replay`。

每次运行使用一个新输出目录，避免覆盖旧记录。默认只在程序错误时返回非零。加 `--check` 时按原始 B 版返回 0 通过、1 输入或运行错误、2 有冲突、3 待核实。若同时有冲突和缺测，返回 2 并列出两类问题。

## 五个可复现案例

在仓库根目录依次运行。输出均为 mm。

```sh
node caselens.js --base samples/a.json --rev samples/a.json --shell samples/shell.json --out build/01-baseline
node caselens.js --base samples/a.json --rev samples/b.json --shell samples/shell.json --out build/02-revision
node caselens.js --bundle samples/slim.json --out build/03-slim
node caselens.js --base samples/a.json --rev samples/b.json --shell samples/natural-language/shell.json --out build/04-codex
node caselens.js --bundle samples/unknown-model.json --out build/05-unknown
```

| 案例 | 修改前预期 | 两个方案分别复检后 |
| --- | --- | --- |
| 01 原板重复输入 | 44 个位号，0 变化，J1 左右各 +0.35，整板通过 | 无需修改 |
| 02 双接口控制板改版 | 5 个位号变化，J1 右侧 −0.85，SW1 上盖 −0.40，U3 高度未知 | 锁壳时 J1 沿 X 移 −0.85，或右扩 0.85。右侧均为 0，保留 SW1 和 U3 |
| 03 薄壳按键 | 上盖 1.90，按键 2.00，公差 0.30，J1 右侧 −0.90 | J1 右侧为 0，按键仍有 0.40 干涉 |
| 04 中文约束回放 | 读取已保存的 Codex 提取结果，不调用模型。1 厘米与四分之一毫米分别转为 10 和 0.25。仅检查 J1 开孔，仍校验全部高度 | 与 02 的 J1、SW1、U3 一致 |
| 05 接口型号缺失 | 两版 J1 均填“未知型号”，即使仅右移 0.50 也显示“待核实” | 两个方案均提示“接口型号未知”，不移动接口、不扩孔 |

在每个输出目录打开 `index.html` 查看结果，或读取 `report.json` 中的 `current.status`。五例应依次为 `pass`、`conflict`、`conflict`、`conflict`、`incomplete`。如需在同一页演示改版冲突和型号缺失，执行下列命令，打开 `build/review/index.html` 后点击「切换样例」。该目录中的命令行报告只对应第一个案例。

```sh
node caselens.js --demo --extra samples/unknown-model.json --out build/review
```

[手算依据](samples/README.md) · [输入格式、公式与边界](docs/数据约定.md) · [Codex 提取原文与输出说明](samples/natural-language/README.md)

## OpenAI 模型验证

2027 年 1 月 2 日通过 Codex CLI 调用 OpenAI `gpt-6.3-astra`，三项独立会话均通过。完整输入提取出 10 mm 插头宽和 0.25 mm 单边公差。孔宽未测时返回缺测字段，停止计算。复检解释保留 SW1 超高 0.40 mm 和 U3 高度待测，整板仍有冲突。几何数值由 CaseLens 独立计算。

默认离线复核已归档的输入、模型回答及检测结果，预期通过 3/3。

```sh
node scripts/verify-openai.js --replay
```

若要重新调用模型，需先准备支持相应参数的 Codex CLI 和有模型权限的账号。以下命令会使用账号额度，预期在线实测通过 3/3。请使用新输出目录。

```sh
node scripts/verify-openai.js --live build/openai-review
```

[实测报告与预期结果](docs/OpenAI实测.md) · [原始提示词及回答](samples/openai/) · [模型标识及逐次运行记录](samples/openai/run.json)

## 第三方装配对照

两组开源硬件案例可用于核对公开板图、作者试装记录和软件适用范围。**本项目尚未完成自有两版 PCB 与同一旧壳的装配实测。**

- **Amiga DB23**　独立脚本提取 Rev 1B 和 1C 的局部板宽。在作者给出的 20 mm 柱间净宽下，总宽差从 −0.60 mm 变为 +0.20 mm。该值未扣公差，不能当作单边实测间隙。壳内螺柱避让超出当前检测器的范围。
- **RAMA M65-A**　两款公开 Rev2 板图中的 J1 均在底面。用 CaseLens 合成样例单独复查这个条件，检测器暂停提出移件和扩孔建议。

在仓库根目录执行以下命令，离线核对数据摘录、计算和底面接口处理。要重新提取上游四份板图，可在命令末尾增加 `--fetch`，需联网并安装 curl。

```sh
node docs/third-party/verify.js --caselens .
```

[来源及复现方法](docs/third-party/README.md) · [两页对照报告](docs/third-party/output/pdf/CaseLens-第三方装配对照.pdf) · [数据摘录与核对结果](docs/third-party/evidence.json)

## 接入嘉立创 EDA 专业版

先保存两版工程。准备 Python 3.9 或更新版本和嘉立创 EDA 专业版桌面客户端。使用实际有权处理的工程。脚本会复制目录中的相关工程文件到临时目录，通过 CLI 打开隔离副本，读取器件后关闭临时会话。板框取自打开前副本中的 PCB 文档。采集只支持单 PCB、单一无旋转矩形或圆角矩形板框。

```sh
python3 scripts/capture.py --project "/path/to/RevA/board.eprj3" --out private/a.json
python3 scripts/capture.py --project "/path/to/RevB/board.eprj3" --out private/b.json
```

将 [旧壳示例](samples/shell.json) 另存为 `private/shell.json`。根据[实测记录表](docs/实测记录模板.md)更换板面净高、定位位号、接口和开孔数据。未知尺寸请先测量，禁止沿用演示值作为装配依据。然后运行下面的命令。

```sh
node caselens.js --base private/a.json --rev private/b.json --shell private/shell.json --out build/product-01
```

[采集说明及副本试移](docs/采集.md) · [公开样板与验收记录](docs/首轮验收.md)

## 检测范围

- 逐位号核对两版位置、安装面、角度、型号与高度。顶面接口仅支持直边矩形开孔与给定插头截面。按两板各自的器件高度复核平面上盖与底盖。
- 板框、指定基准、接口朝向或伸出条件不匹配时暂停相应的接口建议。同侧孔重叠、扩孔越界或与相邻孔相接时拒绝相应方案。
- 高度未知一律用 `null`。按相同型号和安装面归组便于安排测量。仅在确认封装与安装条件相同并填写依据时才共用测量结果。
- 报告中的方案只修改内存副本，不写回工程。零余量处于给定公差的边界。工具未覆盖三维壳内结构、螺柱、线束、壳体强度、电气布线或实际插拔验证。
- 报告包含工程名、布局和元件型号，应按工程授权范围保管。工作台无需联网。仅在主动使用独立的 Codex 辅助流程时提供获准处理的尺寸文字。

## 运行测试

```sh
node --test tests/*.test.js
python3 -m unittest discover -s tests -p 'test_*.py'
```

若开发环境已有 Playwright 与 Chromium，可另运行 `node tests/browser.cjs`。可通过环境变量 `BROWSER` 指定 Chromium 可执行文件。该项只访问临时生成的本地页面。

## 开发记录

2027-01-02 增加 OpenAI 三项在线实测和离线核验，保留 2026 年 12 月案例 04 的初始提取文件。

2026-12-29 将原始开发历史同步至 GitHub，修正“未知型号”等占位文本导致的接口误判与批量补录问题，增加案例 05 和回归测试。

2026-12-18 曾用公开单板做可行性试验。2026-12-22，赛事页面入口从「审核中」变为「提交作品」，据此独立建库开发。原有预研仓库与记录保留，未引入其源代码。首版包含原创合成样例、一次 Codex 中文尺寸提取记录和公开样板的试验方法。第三方工程、用户工程与实机采集快照均未纳入源码。尚未完成真实量产改版对及对应外壳的实测验证。
