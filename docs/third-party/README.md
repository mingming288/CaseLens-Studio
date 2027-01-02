# CaseLens 第三方装配对照

2027-01-02 · 补充材料 · 未进行自有 PCB 与旧壳的实物装配

两项工作分别验证了公开板图与作者装配叙述的一致性、CaseLens 对超出支持范围输入的处理。未实测的间隙和偏差在 [记录](evidence.json) 中保持为 `null`。完整图文见 [两页报告](output/pdf/CaseLens-第三方装配对照.pdf) 或[离线网页](第三方装配对照.html)。

## 1. Amiga DB23 转接板与壳内螺柱

[jbilander 的试装记录](https://github.com/jbilander/Amiga_DB23_video_adapter/blob/a4799ab2e28174d3679d5f9491d9636852d0e435/README.md#L223-L245)给出两款壳的柱间净宽和装配情况。[图 9](https://github.com/jbilander/Amiga_DB23_video_adapter/blob/a4799ab2e28174d3679d5f9491d9636852d0e435/images/Amiga_DB23_video_adapter_rev1b_pic9.jpg)左右两块板的丝印均为 Rev. 1B，左侧为新壳内的裸板，右侧为老壳内已焊接连接器的板。作者在[改版提交](https://github.com/jbilander/Amiga_DB23_video_adapter/commit/0f3a2fc066db5127701265b44acdf6ba81270c2c)中说明调整了板形，在试装说明中写明 1C 可装入新壳。未把该照片当作 1C 的直接证据。

固定 KiCad 自身的坐标系，在 Y = 62.00 mm 处提取穿过该截面的两条竖向板边。截面位于两版共同的直边区间内。两种壳的柱距来自作者文字，未从照片估长。复算公式为柱间净宽减去该处 PCB 宽度。

| 版本 | 左、右 X / mm | 板腰 / mm | 20 mm 新壳总宽差 | 老壳约 21.5 mm 总宽差 |
| --- | --- | --- | --- | --- |
| [1B](https://github.com/jbilander/Amiga_DB23_video_adapter/blob/e0b030e4f83d283ad0d1b3228e655aefa54593cf/KiCad/Amiga_DB23_video_adapter.kicad_pcb#L1658-L1660) | 96.2、116.8 | 20.60 | −0.60，作者称合盖受阻 | 约 +0.90，作者称能装入 |
| [1C](https://github.com/jbilander/Amiga_DB23_video_adapter/blob/0f3a2fc066db5127701265b44acdf6ba81270c2c/KiCad/Amiga_DB23_video_adapter.kicad_pcb#L1658-L1660) | 96.6、116.4 | 19.80 | +0.20，作者称无需修柱 | 约 +1.70，仅计算 |

宽差改善 0.80 mm。以上总宽差均未扣公差。没有螺柱相对板坐标的实际偏心量，不能平分并认作两侧读数。板腰与壳柱的局部核对由本目录专用脚本独立完成。CaseLens 原有检测器仍只处理直边开孔及板面净高。

## 2. Phoenix Project No 1 与 RAMA M65-A 键盘外壳

[首轮试装帖 23、24、31](https://www.keebtalk.com/t/the-phoenix-project-no-1-a-pcb-replacement-for-the-rama-m65-a-keyboard-now-open-source/18725?page=2)记录了 Mini USB 对位与定位板干涉。试装者表示无需扩 USB 孔。定位板与上壳接触处的修整另行记录。[帖 43、45](https://www.keebtalk.com/t/the-phoenix-project-no-1-a-pcb-replacement-for-the-rama-m65-a-keyboard-now-open-source/18725?page=3)有热插拔板装机照片和作者确认的 Type H Rev2 试装。两次使用同一型号外壳，无法确认是否为同一只。

只对比 2023-05-24 首次发布的 [Type S](https://github.com/mymakercorner/Phoenix_Project_No1/blob/d2bd5972dfa64ecfb13d459d21b25cd03d74d51b/kicad_projects/typeS/Phoenix_Project_No1-TypeS.kicad_pcb#L25379-L25392) 与 [Type H](https://github.com/mymakercorner/Phoenix_Project_No1/blob/d2bd5972dfa64ecfb13d459d21b25cd03d74d51b/kicad_projects/typeH/Phoenix_Project_No1-TypeH.kicad_pcb#L25399-L25412)，两者均为 Rev2。它们是焊接、热插拔两种板型。首轮试装发生在开源前，不能把当前板图追溯认作该实物的生产文件。两份 J1 均为 HRO-U-M-M5DD-W-1，B.Cu 底面，KiCad 封装原点 (9.52, −2.46) mm，180°。此坐标不能替代实际插头的通过截面和孔位测量。

**软件复测** 使用 CaseLens 自带 a、b、shell 合成样例，只保留 J1 一个孔。对照组顶面接口可计算。将两版 J1 都改为底面后，[检测器](https://github.com/mingming288/CaseLens-Studio/blob/7aabd2d0c864478d16cb7e85cdbd6c2ebcd2cca1/core.js#L147-L170)返回“仅支持顶面接口”，移件和扩孔建议均为空。该测试只引用真实板图的安装面条件，不把合成板的数值或检测状态套用于真实键盘。

## 3. 复现

使用 Node.js 18 或更高版本，无需第三方包、账号或 EDA。在 CaseLens-Studio 仓库根目录运行以下命令。

```sh
node docs/third-party/verify.js --caselens .
```

默认离线复核[数据摘录](evidence.json)、两种柱距下的总宽差和底面接口的处理。此处的 `.` 指向当前 CaseLens 源码。归档使用[版本 7aabd2d](https://github.com/mingming288/CaseLens-Studio/tree/7aabd2d0c864478d16cb7e85cdbd6c2ebcd2cca1) 的检测器和样例。只想核对数字时可省略 `--caselens .`。

若要从四份原始板图重新提取，需联网并能运行 curl。

```sh
node docs/third-party/verify.js --fetch --caselens .
```

脚本从 GitHub 读取固定提交的 KiCad 文本，在内存中核对 SHA-256 后提取几何数据，逐项与归档比较，不执行上游代码。若已有四份原始文件，可按版本命名为 `1B.kicad_pcb`、`1C.kicad_pcb`、`S.kicad_pcb`、`H.kicad_pcb`，将 `--fetch` 换成 `--boards 所在目录`。该脚本只适用于这四份文件。

报告中的简写命令 `node verify.js` 和 `node verify.js --fetch` 在 `docs/third-party/` 目录内运行。若在该目录一起检查软件行为，请追加 `--caselens ../..`。

预期 1B、1C 宽度分别为 20.60、19.80 mm，20 mm 壳总宽差分别为 −0.60、+0.20 mm。两款键盘 J1 同为底面。带有 `--caselens` 时还应显示底面不建议移件或扩孔。任一核对失败均返回非零退出状态。存档中没有自测读数，不能计算预测与实测的偏差。

## 来源和用途

- Amiga DB23 Video Adapter 由 jbilander 发布，见[项目许可](https://github.com/jbilander/Amiga_DB23_video_adapter/blob/a4799ab2e28174d3679d5f9491d9636852d0e435/LICENSE)。本材料根据原板图提取数值、重绘轮廓并增加分析，重绘部分沿用 CC BY-SA 4.0。
- [Phoenix Project No 1](https://github.com/mymakercorner/Phoenix_Project_No1/tree/d2bd5972dfa64ecfb13d459d21b25cd03d74d51b) 由 Rico / mymakercorner 发布，项目说明列出 CC BY-SA 4.0 及第三方例外。装配说明和照片归原作者及发帖人，本包提供原帖链接，不收录原照片、板图文件或第三方固件。
- [目标验收表](../目标验收表.md)中的自有实物装配项仍未完成。后续需提供两版实板、同一件外壳、测量条件、独立间隙读数与偏差。
