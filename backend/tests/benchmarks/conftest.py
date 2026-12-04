"""Everything under tests/benchmarks carries the `benchmark` marker (registered in tests/conftest.py).

The default selection is unchanged: benchmarks still run unless deselected with `-m "not benchmark"`.
"""
from pathlib import Path

import pytest

_BENCHMARKS_DIR = Path(__file__).resolve().parent


def pytest_collection_modifyitems(config, items):
    for item in items:
        if _BENCHMARKS_DIR in Path(str(item.fspath)).resolve().parents:
            item.add_marker(pytest.mark.benchmark)
