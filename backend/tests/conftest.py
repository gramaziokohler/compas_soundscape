"""Session-wide test setup for the backend suite."""

import os

# Child processes spawned by tests must print UTF-8 like the production workers do
# (workers/_subprocess_common.py sets the same variables). Without this, a Windows console
# child encodes stdout as cp1252 and crashes on characters such as "→".
os.environ.setdefault("PYTHONUTF8", "1")
os.environ.setdefault("PYTHONIOENCODING", "utf-8")


def pytest_configure(config):
    config.addinivalue_line("markers", "gpu: needs a CUDA GPU")
    config.addinivalue_line(
        "markers",
        "benchmark: reference-scene benchmark under tests/benchmarks (slow; "
        "still selected by default, deselect with -m 'not benchmark')",
    )
