"""The built engine must open the extras file the Python side writes (a stale build ignores it silently)."""
from pathlib import Path

import services.pffdtd_job as pffdtd_job
from config.constants import PFFDTD_DIR, PFFDTD_EXTRA_FILE


def test_extra_file_name_is_the_same_on_both_sides():
    assert f'EXTRA_FILE = "{PFFDTD_EXTRA_FILE}"' in (Path(PFFDTD_DIR) / "sim_prepare.py").read_text(encoding="utf-8")
    assert f'"{PFFDTD_EXTRA_FILE}"' in (Path(PFFDTD_DIR) / "c_cuda" / "fdtd_data.h").read_text(encoding="utf-8")


def _fake_install(monkeypatch, tmp_path, exe_bytes: bytes) -> None:
    python = tmp_path / "python.exe"
    python.write_bytes(b"")
    exe = tmp_path / "engine.exe"
    exe.write_bytes(exe_bytes)
    monkeypatch.setattr(pffdtd_job, "PFFDTD_PYTHON", str(python))
    monkeypatch.setattr(pffdtd_job, "PFFDTD_ENGINE_EXE", str(exe))


def test_engine_built_before_the_rename_is_reported(monkeypatch, tmp_path):
    _fake_install(monkeypatch, tmp_path, b"\x00old_extra.h5\x00")
    assert "out of date" in pffdtd_job.pffdtd_available()


def test_current_engine_is_available(monkeypatch, tmp_path):
    _fake_install(monkeypatch, tmp_path, b"\x00" + PFFDTD_EXTRA_FILE.encode() + b"\x00")
    assert pffdtd_job.pffdtd_available() is None
