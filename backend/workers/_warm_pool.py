"""A resident, pre-warmed process pool for short CPU jobs (``WARM_CPU_VARIANTS``).

The CPU lanes run one fresh child process per job (workers/_subprocess_common.py), so a job pays the
child's start and its imports: for a grid point's on-demand IRs (services/grid_point_ir_service.py)
compas_acoustics, pyfar, spharpy and scipy take seconds to import and set up, against well under a second
of work. A warm variant runs in this pool instead: its processes import ``preload`` and run ``warm_up``
once when the pool starts, then serve jobs one after another. The job keeps the child-process contract
(progress_file / result_file), so the slot polls it as any job.

Cancel kills the pool's processes (the job is then cancelled) and the next job starts a fresh, warmed pool.
"""

from __future__ import annotations

import importlib
import multiprocessing
import threading
from concurrent.futures import Future, ProcessPoolExecutor
from typing import Callable, Optional, Sequence


def _prepare(preload: Sequence[str], warm_up: Optional[str]) -> None:
    """Pool process initializer: import the modules, then run ``"module:function"`` once."""
    for name in preload:
        importlib.import_module(name)
    if warm_up:
        module, _, function = warm_up.partition(":")
        try:
            getattr(importlib.import_module(module), function)()
        except Exception as exc:  # a failed warm-up only costs the first job its setup time
            print(f"[warm-pool] warm-up {warm_up} failed: {exc}")


def _ready() -> bool:
    return True


class WarmPool:
    """``workers`` processes that import ``preload`` and run ``warm_up`` before their first job."""

    def __init__(self, workers: int, preload: Sequence[str], warm_up: Optional[str] = None):
        self._workers = max(1, int(workers))
        self._preload = tuple(preload)
        self._warm_up = warm_up
        self._lock = threading.Lock()
        self._executor: Optional[ProcessPoolExecutor] = None

    def _pool(self) -> ProcessPoolExecutor:
        with self._lock:
            if self._executor is None:
                self._executor = ProcessPoolExecutor(
                    max_workers=self._workers,
                    mp_context=multiprocessing.get_context("spawn"),
                    initializer=_prepare,
                    initargs=(self._preload, self._warm_up),
                )
            return self._executor

    def start(self) -> None:
        """Start and warm every process now (in the background), so the first job does not wait for it."""
        pool = self._pool()
        for _ in range(self._workers):
            pool.submit(_ready)

    def submit(self, fn: Callable, kwargs: dict) -> Future:
        return self._pool().submit(fn, **kwargs)

    def kill(self) -> None:
        """Stop every process at once (a cancelled job); the next ``submit`` starts a fresh pool."""
        with self._lock:
            executor, self._executor = self._executor, None
        if executor is None:
            return
        for process in list(getattr(executor, "_processes", {}).values()):
            try:
                process.kill()
            except Exception:
                pass
        executor.shutdown(wait=False, cancel_futures=True)
