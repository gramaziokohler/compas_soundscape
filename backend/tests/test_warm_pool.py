# backend/tests/test_warm_pool.py
"""Resident, pre-warmed processes for short CPU jobs (workers/_warm_pool.py): a job runs in a process that
already imported its modules; killing the pool (a cancel) leaves the next job a fresh one."""

import os

from workers._warm_pool import WarmPool, _ready


def test_a_warm_pool_runs_jobs_in_one_resident_process_and_restarts_after_a_kill():
    pool = WarmPool(1, ("json",))
    try:
        pool.start()
        assert pool.submit(_ready, {}).result(timeout=60) is True
        first = pool.submit(os.getpid, {}).result(timeout=60)
        assert pool.submit(os.getpid, {}).result(timeout=60) == first != os.getpid()
        pool.kill()
        assert pool.submit(os.getpid, {}).result(timeout=60) != first
    finally:
        pool.kill()


def test_the_grid_point_warm_up_renders_and_measures():
    import pytest

    pytest.importorskip("compas_acoustics")
    pytest.importorskip("pyFDN")
    from services.grid_point_ir_service import warm_up

    warm_up()
