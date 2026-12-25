"""Run the browser's 3D planner in bounded, isolated Node.js processes."""
from __future__ import annotations

import json
from pathlib import Path
import shutil
import subprocess
import threading


_ADAPTER = Path(__file__).with_suffix('.mjs').resolve()
_SLOTS = threading.BoundedSemaphore(2)
_TIMEOUT = 12


def plan_drone(data: dict) -> dict:
    """Plan only. Connection, mission upload and execution are separate actions."""
    if not isinstance(data, dict):
        raise ValueError('三维规划请求应为 JSON 对象。')
    node = shutil.which('node')
    if not node:
        raise RuntimeError('三维规划接口需要 Node.js 18 或更高版本，请检查 PATH。')
    if not _SLOTS.acquire(blocking=False):
        raise RuntimeError('三维规划正在处理其他任务，请稍后重试。')
    try:
        try:
            body = json.dumps(data, ensure_ascii=False, allow_nan=False,
                              separators=(',', ':')).encode('utf-8')
        except (ValueError, TypeError, RecursionError) as exc:
            raise ValueError('请使用合法 JSON 对象，坐标必须为有限数值。') from exc
        if len(body) > 2_000_000:
            raise ValueError('三维规划请求不能超过 2 MB。')

        # Each independent call owns its time and memory budget. The request is
        # data on stdin, never a script, filename, command line or URL.
        try:
            completed = subprocess.run(
                [node, '--max-old-space-size=192', str(_ADAPTER)],
                input=body, capture_output=True, timeout=_TIMEOUT,
                cwd=_ADAPTER.parent.parent, check=True,
                creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0),
            )
        except subprocess.TimeoutExpired as exc:
            raise RuntimeError('三维规划超时，请简化场景或减少途经点。') from exc
        except (OSError, subprocess.CalledProcessError) as exc:
            raise RuntimeError('三维规划进程异常，请检查 Node.js 及规划模块。') from exc
        try:
            result = json.loads(completed.stdout)
        except (ValueError, RecursionError) as exc:
            raise RuntimeError('三维规划进程未返回有效 JSON。') from exc
        if isinstance(result, dict) and isinstance(result.get('error'), str):
            raise ValueError(result['error'])
        if not isinstance(result, dict) or not isinstance(result.get('found'), bool):
            raise RuntimeError('三维规划进程返回了未知格式。')
        return result
    finally:
        _SLOTS.release()
