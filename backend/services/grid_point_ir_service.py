"""The IRs of one grid point of a finished compas_acoustics run, rendered on demand (job variant
``GRID_HEATMAP_VARIANT``, CPU-light lane).

The run stored per point and source what renders its response (services/grid_heatmap_store.py); this job
renders the point's MONO / FOA response of every source with compas_acoustics ``hybrid.stored.render_stored``
(no room, no trace, no image-source search) and exports it as a run pair would be (``_export_pair``: same
file name, same results entry) without its acoustic analysis, the card showing the heatmap's metrics; then it
appends the entries to the run's results JSON, so importing the IRs works as for any pair.
Rendered files stay: a second request finds them (``rendered_files``).
"""

from __future__ import annotations

import json
import os
import time
import traceback
from contextlib import contextmanager
from pathlib import Path
from typing import Optional

import numpy as np

from config.constants import (
    ACOUSTICS_ENGINE_COMPAS_ACOUSTICS,
    CA_AMBISONIC_NORMALIZATION,
    CA_TO_APP_LEVEL_SCALE,
    GRID_HEATMAP_LOCK_TIMEOUT_S,
    PYROOMACOUSTICS_RIR_DIR,
    TEMP_SIMULATIONS_DIR,
)
from services.grid_heatmap_store import StoredGrid, paths_path, read_json, store_path

_LOCK_POLL_S = 0.05


def results_path(simulation_id: str) -> Path:
    return Path(TEMP_SIMULATIONS_DIR) / f"simulation_{simulation_id}_results.json"


def ir_filename(simulation_id: str, source_id: str, receiver_id: str) -> str:
    """The run's own IR file name (``_export_pair``)."""
    return f"sim_{simulation_id}_src_{source_id}_rcv_{receiver_id}.wav"


def rendered_files(simulation_id: str, grid_id: str, point_index: int) -> Optional[list[str]]:
    """The point's IR files when every source's is already on disk, else None (also when the store is gone)."""
    path = store_path(simulation_id, grid_id)
    if not path.exists():
        return None
    stored = StoredGrid(path)
    if not stored.has_point(point_index):
        return None
    receiver = stored.meta["receiver_ids"][stored.row(point_index)]
    names = [ir_filename(simulation_id, s_id, receiver) for s_id in stored.source_ids]
    return names if all((Path(PYROOMACOUSTICS_RIR_DIR) / n).exists() for n in names) else None


def point_paths(simulation_id: str, grid_id: str, point_index: int) -> Optional[dict]:
    """The point's own sound paths the run recorded (services/acoustic_paths_service.py document), or None."""
    from utils.acoustic_paths import filter_paths_receivers

    doc = read_json(paths_path(simulation_id, grid_id))
    if doc is None:
        return None
    receiver = f"{grid_id}-{int(point_index)}"
    return filter_paths_receivers(doc, lambda rid: rid == receiver)


@contextmanager
def _locked(path: Path):
    """An exclusive lock file next to ``path``, held across processes for the block."""
    lock = path.with_name(path.name + ".lock")
    deadline = time.monotonic() + GRID_HEATMAP_LOCK_TIMEOUT_S
    while True:
        try:
            fd = os.open(str(lock), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            break
        except FileExistsError:
            if time.monotonic() > deadline:
                raise TimeoutError(f"{path.name} stayed locked for {GRID_HEATMAP_LOCK_TIMEOUT_S:g} s")
            time.sleep(_LOCK_POLL_S)
    try:
        yield
    finally:
        os.close(fd)
        os.unlink(str(lock))


def _append_results(simulation_id: str, entries: list[dict]) -> None:
    """Add (or replace) the point's pair entries in the run's results JSON."""
    path = results_path(simulation_id)
    with _locked(path):
        with open(path, encoding="utf-8") as f:
            doc = json.load(f)
        keys = {(e["source_id"], e["receiver_id"]) for e in entries}
        doc["results"] = [r for r in doc.get("results", []) if (r.get("source_id"), r.get("receiver_id")) not in keys] + entries
        tmp = path.with_name(path.name + ".tmp")
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(doc, f, indent=2)
        os.replace(tmp, path)


def render_point(simulation_id: str, grid_id: str, point_index: int, progress=lambda value, text: None) -> list[str]:
    """Render, export and record every source's IR at the point; the IR file names."""
    from compas_acoustics.hybrid.stored import render_stored

    from services.pyroomacoustics_worker import _export_pair

    stored = StoredGrid(store_path(simulation_id, grid_id))
    if not stored.has_point(point_index):
        raise ValueError(f"Grid '{grid_id}' of simulation {simulation_id} has no point {point_index}")
    meta = stored.meta
    row = stored.row(point_index)
    receiver_id = meta["receiver_ids"][row]
    receiver_model = (stored.receiver(point_index) + stored.offset).tolist()
    ctx = {
        "simulation_id": simulation_id,
        "simulation_mode": meta["simulation_mode"],
        "max_order": meta["max_order"],
        "ray_tracing": meta["ray_tracing"],
        "air_absorption": meta["air_absorption"],
        "rir_dir": PYROOMACOUSTICS_RIR_DIR,
        "entry_meta": meta.get("entry_meta") or {},
        "ray_tracing_entry_meta": meta.get("ray_tracing_entry_meta"),
        "engine": ACOUSTICS_ENGINE_COMPAS_ACOUSTICS,
    }
    num_channels = int(meta["num_channels"])
    files, entries = [], []
    for s, source_id in enumerate(stored.source_ids):
        progress(10 + int(80 * s / len(stored.source_ids)), f"Rendering source {s + 1} of {len(stored.source_ids)}…")
        pair = {
            "source_id": source_id,
            "receiver_id": receiver_id,
            "source_position": meta["source_positions"][source_id],
            "receiver_position": receiver_model,
        }
        inputs = stored.inputs(point_index, s)
        if inputs is None:
            rir = np.zeros((1, num_channels))  # outside the room: a silent IR, flagged no_sound_path
        else:
            rir = render_stored(
                **inputs,
                source=stored.source(s),
                receiver=stored.receiver(point_index),
                fs=int(meta["fs"]),
                sh_order=int(meta["sh_order"]),
                image_source_order=int(meta["image_source_order"]),
                seed=int(meta["seed"]),
                duration=float(meta["render_s"][row]),
                normalization=CA_AMBISONIC_NORMALIZATION,
                speed_of_sound=float(meta["speed_of_sound"]),
                rotation=stored.rotation,
            ).rir * CA_TO_APP_LEVEL_SCALE
        if num_channels == 1:
            rir = rir[:, 0]
        extra: dict = {"diffraction": "off", "grid_id": grid_id, "point_index": int(point_index), "rendered_on_demand": True}
        if num_channels > 1:
            extra["encoding_method"] = "compas_acoustics_hybrid"
        if source_id in meta.get("source_directivity", {}):
            extra["source_directivity"] = meta["source_directivity"][source_id]
        # no acoustic analysis: the card shows the heatmap's metrics (about 0.4 s a source saved)
        name, entry = _export_pair(ctx, pair, rir, num_channels, extra, measure=False)
        files.append(name)
        entries.append(entry)
    progress(95, "Saving results…")
    _append_results(simulation_id, entries)
    return files


def warm_up() -> None:
    """Render and measure one tiny synthetic FOA pair, so a warm pool process (workers/_warm_pool.py) has done
    every library's first-use setup (pyfar, spharpy, scipy filter design, the Analyser) before its first job."""
    import pyfar as pf
    from compas_acoustics.hybrid.bands import BANDS, N_BANDS
    from compas_acoustics.hybrid.early import ImageSourceSet
    from compas_acoustics.hybrid.moments import absorption_shape
    from compas_acoustics.hybrid.stored import render_stored
    from compas_acoustics.room.raytracing import DirectionalHistogram

    from config.constants import PYROOMACOUSTICS_SAMPLE_RATE

    bin_size, rt = 0.004, 0.5
    times = (np.arange(100) + 0.5) * bin_size
    images = ImageSourceSet(
        delay=np.array([0.01]), gain=np.full((1, N_BANDS), 0.05), doa=pf.Coordinates(1.0, 0.0, 0.0),
        order=np.array([0]), bands=BANDS.copy(), fs=float(PYROOMACOUSTICS_SAMPLE_RATE), wall=np.array([-1]),
    )
    rays = DirectionalHistogram(
        energy=np.tile(1e-4 * np.exp(-13.8 * times / rt), (1, N_BANDS, 1)), bin_size=bin_size,
        directions=np.array([[1.0, 0.0, 0.0]]), bands=BANDS.copy(),
    )
    grid = np.random.default_rng(0).normal(size=(64, 3))
    shape = absorption_shape(None, grid / np.linalg.norm(grid, axis=1, keepdims=True), 2)[0]
    render_stored(
        images, rays, np.full(N_BANDS, rt), shape, [0.0, 0.0, 0.0], [3.0, 0.0, 0.0],
        fs=int(PYROOMACOUSTICS_SAMPLE_RATE), sh_order=1, image_source_order=0, seed=1, duration=0.4,
    )


def run_grid_point_ir(simulation_id: str, grid_id: str, point_index: int, progress_file: str, result_file: str) -> None:
    """Job entry (variant ``grid_point_ir``)."""
    from services.pyroomacoustics_worker import _write_progress, _write_result

    try:
        files = render_point(simulation_id, grid_id, int(point_index),
                             progress=lambda v, s: _write_progress(progress_file, v, s))
        _write_result(result_file, {"type": "done", "result": {
            "simulation_id": simulation_id, "grid_id": grid_id, "point_index": int(point_index), "ir_files": files,
            "paths": point_paths(simulation_id, grid_id, int(point_index)),
        }})
    except Exception as exc:
        tb = traceback.format_exc()
        print(f"Grid point IR error [{simulation_id} {grid_id} {point_index}]:\n{tb}")
        _write_result(result_file, {"type": "error", "message": str(exc), "traceback": tb})
