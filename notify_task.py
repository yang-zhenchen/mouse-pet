#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""给 MousePet 发一条「任务完成」提醒。

用法：
    python notify_task.py "任务名"
    python notify_task.py "任务名" --detail "详情" --kind done
    echo '{"title": "任务名"}' | python notify_task.py

先打开桌宠右键菜单里的「任务完成提醒」。桌宠会在 data/task_notify.json
写入本次监听的端口和 token；这个脚本只读那个文件，不联网。
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path


def _ipc_candidates() -> list[Path]:
    here = Path(__file__).resolve().parent
    out = []
    appdata = os.environ.get("APPDATA")
    if appdata:
        out.append(Path(appdata) / "MousePet" / "task_notify.json")
    out.append(here / "data" / "task_notify.json")
    return out


def _pick_ipc(explicit: str | None) -> Path | None:
    if explicit:
        path = Path(explicit).expanduser()
        return path if path.is_file() else None
    for path in _ipc_candidates():
        if path.is_file():
            return path
    return None


def _payload_from_text(text: str) -> dict:
    try:
        value = json.loads(text)
    except ValueError:
        return {}
    return value if isinstance(value, dict) else {}


def main() -> int:
    parser = argparse.ArgumentParser(description="给 MousePet 发任务完成提醒")
    parser.add_argument("title", nargs="*", help="任务名；留空则从标准输入读 JSON")
    parser.add_argument("--detail", default="", help="气泡第二行")
    parser.add_argument("--kind", choices=("done", "error"), default="done")
    parser.add_argument("--ipc", default=None, help="指定 task_notify.json 路径")
    args = parser.parse_args()

    title = " ".join(args.title).strip()
    detail = args.detail
    payload = _payload_from_text(title) if title.lstrip().startswith("{") else {}
    if payload:
        title = str(payload.get("title") or payload.get("message") or "").strip()
        detail = str(payload.get("detail") or detail)

    if not title and not sys.stdin.isatty():
        payload = _payload_from_text(sys.stdin.read().strip())
        title = str(
            payload.get("title")
            or payload.get("last-assistant-message")
            or payload.get("message")
            or ""
        ).strip()
        detail = str(payload.get("detail") or detail)

    if not title:
        title = "任务完成"

    ipc_path = _pick_ipc(args.ipc)
    if ipc_path is None:
        print("找不到 data/task_notify.json：桌宠没在运行，或「任务完成提醒」没打开。",
              file=sys.stderr)
        return 2

    try:
        endpoint = json.loads(ipc_path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError) as exc:
        print(f"读取 {ipc_path} 失败：{exc}", file=sys.stderr)
        return 2
    port = endpoint.get("port") if isinstance(endpoint, dict) else None
    token = endpoint.get("token") if isinstance(endpoint, dict) else None
    if not isinstance(port, int) or not isinstance(token, str):
        print(f"{ipc_path} 内容不完整，请重新开关一次「任务完成提醒」。", file=sys.stderr)
        return 2

    body = json.dumps({
        "title": title[:80],
        "detail": detail[:160],
        "kind": args.kind,
    }, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/notify",
        data=body,
        method="POST",
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "X-MousePet-Token": token,
        },
    )
    try:
        # 不要走系统代理：127.0.0.1 的通知必须直连，代理还可能看到 token
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        with opener.open(request, timeout=3) as response:
            response.read()
    except urllib.error.HTTPError as exc:
        print(f"MousePet 拒绝了通知：HTTP {exc.code}", file=sys.stderr)
        return 3
    except (urllib.error.URLError, TimeoutError, OSError):
        print("连不上 MousePet（可能刚关闭了提醒）。", file=sys.stderr)
        return 4
    print("已发送")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
