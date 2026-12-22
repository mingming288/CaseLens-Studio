#!/usr/bin/env python3
"""Use a private JLCEDA Pro window to read a single-board folder project."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from contextlib import contextmanager

MIL = 0.0254

# The editor understands mil. Export only the attributes used in the snapshot.
READ_BOARD = """
const {uuid, trial} = __CLI__.args;
const env = eda.sys_Environment, editor = eda.dmt_EditorControl;
if (!env.isClient() || !await eda.dmt_Project.waitForReady())
    throw Error("Desktop project not ready");
const pcbs = await eda.dmt_Pcb.getAllPcbsInfo();
if (pcbs.length !== 1 || pcbs[0].uuid !== uuid)
    throw Error("PCB document does not match the copied source");
const tab = await editor.openDocument(uuid);
if (!tab || !await editor.waitForDocumentReady(tab))
    throw Error("PCB document not ready");
const components = eda.pcb_PrimitiveComponent;
function fields(c) {
    const props = c.getState_OtherProperty() || {};
    return {
        id: c.getState_PrimitiveId(), ref: c.getState_Designator(),
        model: c.getState_ManufacturerId() || props.Footprint || "未知",
        x: c.getState_X(), y: c.getState_Y(),
        angle: c.getState_Rotation(), layer: c.getState_Layer(),
        height: props.Height, switchHeight: props["Switch Height"]
    };
}
const read = async () => (await components.getAll()).map(fields);
const result = {version: env.getEditorCurrentVersion(), pcb: pcbs[0].name,
                halfOffline: env.isHalfOfflineMode(), parts: await read()};
if (trial) {
    const matches = result.parts.filter(p => p.ref === trial.ref);
    if (matches.length !== 1) throw Error("Expected one reference: " + trial.ref);
    const p = matches[0], x = p.x + trial.dx / 0.0254;
    if (!await components.modify(p.id, {x})) throw Error("Move failed");
    const moved = await components.get(p.id);
    if (!moved || Math.abs(moved.getState_X() - x) > 0.00001)
        throw Error("Move readback mismatch");
    result.before = result.parts;
    result.parts = await read();
}
return result;
"""


def executable(explicit):
    if explicit:
        return str(Path(explicit).expanduser().resolve(strict=True))
    candidates = {Path(p).resolve() for p in
                  (shutil.which("lceda-pro"), shutil.which("easyeda-pro")) if p}
    if sys.platform == "darwin":
        for root in (Path("/Applications"), Path.home() / "Applications"):
            for binary in ("LCEDA-Pro", "EasyEDA-Pro"):
                candidates.update(p.resolve() for p in root.glob("*.app/Contents/MacOS/" + binary))
    if len(candidates) != 1:
        raise ValueError("找不到唯一的桌面专业版，请用 --cli 指定可执行文件")
    return str(candidates.pop())


def command(cli, *args, code=None):
    p = subprocess.run([cli, *args], input=code, capture_output=True, encoding="utf-8",
                       timeout=170 if code else 90)
    try:
        result = json.loads(p.stdout)
    except ValueError as exc:
        raise ValueError(f"{args[0]} 返回非 JSON 数据。{p.stderr[:300]}") from exc
    if p.returncode or result.get("ok") is not True:
        raise ValueError(f"{args[0]} 失败。{result.get('error', p.stderr[:300])}")
    return result["value"]


@contextmanager
def session(cli, copy):
    """Never invoke or close another window, even if the CLI reused a session."""
    path = copy.resolve()
    opened = command(cli, "open", "--path", path.as_posix(), "--headless", "true")
    sid = str(opened["sessionId"])
    sessions = command(cli, "session", "list")
    if not any(str(s.get("sessionId")) == sid and s.get("origin") == "cli"
               and s.get("headless") is True and s.get("path")
               and Path(s["path"]).resolve() == path for s in sessions):
        raise ValueError(f"无法确认会话 {sid} 属于本次临时副本，未调用或关闭它")
    try:
        yield sid
    finally:
        closed = command(cli, "session", "close", "--session", sid, "--destroy")
        if closed.get("status") != "closed" or str(closed.get("sessionId")) != sid:
            raise ValueError(f"未能确认临时会话 {sid} 已关闭")


def snapshot(project, target):
    """Copy the manifest and document trees without following project symlinks."""
    if project.suffix.lower() != ".eprj3" or not project.is_file():
        raise ValueError("请指定 .eprj3 工程清单文件")
    if target.is_relative_to(project.parent):
        raise ValueError("临时目录不能位于原工程内")
    dest = target / project.name
    shutil.copyfile(project, dest)
    for name in ("pcb", "sch", "panel"):
        folder = project.parent / name
        if folder.is_symlink():
            raise ValueError(f"拒绝工程目录符号链接 {folder}")
        if folder.exists():
            shutil.copytree(folder, target / name, symlinks=True, copy_function=shutil.copyfile)
    if any(entry.is_symlink() for entry in target.rglob("*")):
        raise ValueError("不支持带符号链接的工程")
    sources = list((target / "pcb").rglob("*.epcb2"))
    if len(sources) != 1:
        raise ValueError("仅支持 pcb 目录中只有一份 .epcb2 的工程")
    return dest, sources[0]


def number(n):
    if type(n) not in (int, float) or not math.isfinite(n):
        raise ValueError(f"无效数值 {n!r}")
    return n


def outline(raw):
    """Only the PCB document's actual outline is a valid registration frame."""
    active = False
    boards, records = [], {}
    for line in raw.decode("utf-8-sig").split("\n"):
        if not line.strip():
            continue
        head, sep, payload = line.rstrip().partition("||")
        if not sep:
            raise ValueError("无效的 .epcb2 记录")
        header = json.loads(head)
        kind, data = header["type"], payload.removesuffix("|")
        if kind == "DOCHEAD":
            doc = json.loads(data)
            active = doc["docType"] == "PCB"
            if active:
                boards.append(doc["uuid"])
        elif active and kind in {"BOARD", "POLY", "LINE", "ARC", "CANVAS"}:
            key = (kind, header["id"])
            ticket = number(header.get("ticket", 0))
            if key not in records or records[key][0] <= ticket:
                records[key] = (ticket, json.loads(data) if data else None)
    if len(boards) != 1 or not boards[0]:
        raise ValueError("未找到唯一的 PCB 文档")
    paths = []
    for (kind, _), (_, obj) in records.items():
        if obj is None:
            continue
        if kind == "CANVAS":
            if obj.get("originX", 0) or obj.get("originY", 0):
                raise ValueError("当前仅支持画布原点为零的 PCB")
        elif kind == "BOARD":
            paths.extend(obj["path"])
        elif obj.get("layerId") == 11:
            if kind != "POLY":
                raise ValueError("暂不支持线段或圆弧拼成的板框")
            paths.append(obj["path"])
    if len(paths) != 1 or len(paths[0]) != 7 or paths[0][0] != "R":
        raise ValueError("需要唯一的 R 矩形板框，可带圆角")
    x, y, width, depth, rotation, radius = map(number, paths[0][1:])
    if rotation or min(width, depth) <= 0 or not 0 <= 2 * radius <= min(width, depth):
        raise ValueError("板框尺寸或圆角无效，或板框已旋转")
    return boards[0], (x, y - depth, width, depth, radius)


def height(row):
    for key, label in (("height", "Height"), ("switchHeight", "Switch Height")):
        value = str(row.get(key, "")).strip()
        match = re.fullmatch(r"(\d+(?:\.\d+)?)\s*mm", value, re.I)
        if match and number(float(match[1])) > 0:
            return float(match[1]), f"{label} = {value}"
    return None, "未标注高度"


def mm(mils):
    return round(number(mils) * MIL, 6)


def parts(rows, frame):
    x, y = frame[:2]
    result = {}
    if not rows:
        raise ValueError("PCB 器件回读为空")
    for p in rows:
        ref = p.get("ref")
        if not isinstance(ref, str) or not ref.strip() or ref in result:
            raise ValueError(f"位号缺失或重复 {ref!r}")
        z, evidence = height(p)
        result[ref] = dict(ref=ref, model=str(p["model"]), x=mm(number(p["x"]) - x),
                           y=mm(number(p["y"]) - y), angle=number(p["angle"]),
                           side={1: "top", 2: "bottom"}[p["layer"]], height=z, evidence=evidence)
    return result


def verify(before, after, trial):
    ref = trial["ref"]
    if before.keys() != after.keys() or ref not in before:
        raise ValueError("移动前后位号集合不符")
    start, end = before[ref]["x"], after[ref]["x"]
    delta = round(end - start, 6)
    expected = {**before, ref: {**before[ref], "x": end}}
    if expected != after or not delta or abs(delta - trial["dx"]) > 0.0000011:
        raise ValueError("试移回读与请求不符，或有其他字段变化")
    return dict(ref=ref, axis="x", delta=delta, **{"from": start}, to=end, verified=True)


def capture(cli, project, trial=None):
    if command(cli, "doctor").get("versionMatch") is False:
        raise ValueError("CLI 和本地桥接版本不同，请重启桌面专业版")
    mode = command(cli, "mode", "query")["mode"]
    with tempfile.TemporaryDirectory(prefix="caselens-") as directory:
        copy, pcb = snapshot(project, Path(directory).resolve())
        raw = pcb.read_bytes()
        uuid, frame = outline(raw)
        with session(cli, copy) as sid:
            doctor = command(cli, "doctor")
            if not doctor.get("connected") or not doctor.get("versionMatch"):
                raise ValueError("无法连接匹配的桌面编辑器")
            args = json.dumps({"uuid": uuid, "trial": trial, "path": copy.as_posix()}, allow_nan=False)
            # A newly created renderer may have no current project yet. Retry
            # just the readiness check, never the modification.
            invoke = ("invoke", "--session", sid, "--timeout", "150000",
                      "--args", args, "--code-file", "-")
            probe = "return await eda.dmt_Project.waitForReady(__CLI__.args.path, 4000);"
            for _ in range(15):
                if command(cli, *invoke, code=probe) is True:
                    break
            else:
                raise ValueError("工程未就绪")
            read = command(cli, *invoke, code=READ_BOARD)
    components = parts(read["parts"], frame)
    source = dict(kind="trial" if trial else "eda", version=read["version"],
                  bridgeVersion=doctor["bridgeVersion"], mode=mode, pcb=read["pcb"],
                  pcbUuid=uuid, sha256=hashlib.sha256(raw).hexdigest(),
                  outline="epcb2", components="pcb_PrimitiveComponent.getAll",
                  units="mm", originMil=list(frame[:2]))
    if trial:
        source["change"] = verify(parts(read["before"], frame), components, trial)
    return dict(name=project.stem, width=mm(frame[2]), depth=mm(frame[3]), radius=mm(frame[4]),
                source=source, parts=[components[k] for k in sorted(components)])


def main():
    parser = argparse.ArgumentParser(description="通过嘉立创EDA专业版采集单板快照")
    parser.add_argument("--project", type=Path, required=True, help=".eprj3 工程清单路径")
    parser.add_argument("--out", type=Path, required=True, help="工程目录外的 JSON 输出")
    parser.add_argument("--cli", help="桌面专业版可执行文件完整路径")
    parser.add_argument("--trial-x", nargs=2, metavar=("REF", "MM"), help="只在临时画布上试移器件并回读")
    args = parser.parse_args()
    try:
        project = args.project.expanduser().resolve(strict=True)
        out = args.out.expanduser()
        if out.is_symlink() or out.suffix.lower() != ".json" or out.resolve().is_relative_to(project.parent):
            raise ValueError("--out 必须是工程目录外的 .json 文件，且不能是符号链接")
        trial = None
        if args.trial_x:
            ref, delta = args.trial_x
            trial = dict(ref=ref, dx=number(float(delta)))
            if not ref.strip() or not trial["dx"]:
                raise ValueError("试移需要有效位号和非零位移")
        data = capture(executable(args.cli), project, trial)
        payload = json.dumps(data, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
        out.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.NamedTemporaryFile(dir=out.parent, delete=False) as temp:
            tmp = Path(temp.name)
            try:
                temp.write(payload.encode())
                temp.close()
                os.replace(tmp, out)
            finally:
                tmp.unlink(missing_ok=True)
        print(f"{out} · {len(data['parts'])} 个器件 · {data['source']['kind']} · 临时会话已关闭")
    except (OSError, subprocess.SubprocessError, ValueError, KeyError, TypeError, AttributeError,
            OverflowError) as exc:
        parser.error(f"采集失败。{exc}")


if __name__ == "__main__":
    main()
