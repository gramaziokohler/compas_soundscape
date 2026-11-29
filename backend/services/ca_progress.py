"""Live progress of a compas_acoustics run (``services/compas_acoustics_engine.py``).

compas_acoustics reports ``(stage, done, of)`` on the thread that runs it. A :class:`Lane` turns those
reports into a bar fraction and one short line ("Late reverberation · 2/3 pairs"). When the
pairs render in several processes, each process writes its reports to a small JSON file
(:class:`LaneWriter`); the job reads them back (:func:`read_lane`) and :func:`summary` makes the
collapsed line and the job's ``partial["ca_progress"]``: one row per process, which the frontend
shows under the progress bar's expand toggle (``SimulationProgress``).
"""

from __future__ import annotations

import json
import time
from dataclasses import dataclass
from typing import Optional

from config.constants import CA_PROGRESS_COUNTED_ONLY
from config.constants import CA_PROGRESS_PHASE_DONE
from config.constants import CA_PROGRESS_PHASE_STARTING
from config.constants import CA_PROGRESS_PHASES
from config.constants import CA_PROGRESS_SPANS_AMBISONIC
from config.constants import CA_PROGRESS_SPANS_MONO
from config.constants import CA_PROGRESS_STAGE_LABELS
from config.constants import CA_PROGRESS_STAGE_UNITS
from config.constants import CA_PROGRESS_WRITE_S
from config.constants import PROGRESS_LANES_PARTIAL_KEY
from utils.atomic_json import write_progress_json

LANE_QUEUED, LANE_RUNNING, LANE_DONE = "queued", "running", "done"


def stage_spans(ambisonic: bool) -> dict:
    return CA_PROGRESS_SPANS_AMBISONIC if ambisonic else CA_PROGRESS_SPANS_MONO


def describe(stage: Optional[str], done: Optional[int], of: Optional[int], n_rays: int) -> str:
    """``"Ray tracing · 6,200/15,000 rays"``, ``"Image sources · 1,234 reflections"`` (found so far, no total); the
    stage's label alone when it has no counts."""
    if not stage:
        return ""
    label = CA_PROGRESS_STAGE_LABELS.get(stage, stage[:1].upper() + stage[1:])
    if done is None:
        return label
    if stage == "ray tracing":
        # rays (sources x rays); a run with one process per source counts the sources
        unit = "rays" if n_rays and of and of >= n_rays and of % n_rays == 0 else "sources"
    else:
        unit = CA_PROGRESS_STAGE_UNITS.get(stage, "")
    counts = f"{done:,}/{of:,}" if of else f"{done:,}"
    return f"{label} · {counts} {unit}".rstrip()


def _ranges(numbers: list[int]) -> str:
    """``[1, 2, 3, 5]`` -> ``"1–3, 5"``."""
    runs: list[list[int]] = []
    for n in sorted(numbers):
        if runs and n == runs[-1][1] + 1:
            runs[-1][1] = n
        else:
            runs.append([n, n])
    return ", ".join(str(a) if a == b else f"{a}–{b}" for a, b in runs)


def lane_label(pairs: list[dict], chunk: list[int]) -> str:
    """``"S1–2 → R1–3"``: the run's sources and listeners (numbered in pair order) a part renders."""
    sources = list(dict.fromkeys(str(p["source_id"]) for p in pairs))
    receivers = list(dict.fromkeys(str(p["receiver_id"]) for p in pairs))
    s = {sources.index(str(pairs[i]["source_id"])) + 1 for i in chunk}
    r = {receivers.index(str(pairs[i]["receiver_id"])) + 1 for i in chunk}
    return f"S{_ranges(list(s))} → R{_ranges(list(r))}"


@dataclass
class Lane:
    """One part of the run (a process, or the whole run in one process)."""

    label: str
    pairs: int
    spans: dict
    n_rays: int = 0
    stage: Optional[str] = None
    done: Optional[int] = None
    of: Optional[int] = None
    fraction: float = 0.0
    state: str = LANE_QUEUED
    started: Optional[float] = None
    finished: Optional[float] = None

    def update(self, stage: str, done: Optional[int], of: Optional[int]) -> None:
        if self.state == LANE_DONE:
            return
        if self.state == LANE_QUEUED:
            self.state, self.started = LANE_RUNNING, time.monotonic()
        self.stage, self.done, self.of = stage, done, of
        span = self.spans.get(stage)
        if stage in CA_PROGRESS_COUNTED_ONLY and done is None:
            span = None  # the bare stage starts the run; its span is that of its counted reports
        if span is not None:
            inner = min(done / of, 1.0) if (done is not None and of) else 0.0
            # stages without counts, or met twice (the reference's own), never move the bar back
            self.fraction = max(self.fraction, span[0] + (span[1] - span[0]) * inner)

    def finish(self) -> None:
        now = time.monotonic()
        self.state, self.fraction, self.finished = LANE_DONE, 1.0, now
        self.started = self.started or now

    @property
    def text(self) -> str:
        if self.state == LANE_DONE:
            return "Done"
        return describe(self.stage, self.done, self.of, self.n_rays) or ("Waiting" if self.state == LANE_QUEUED else "Starting")

    def as_dict(self) -> dict:
        elapsed = None
        if self.started is not None:
            elapsed = round((self.finished or time.monotonic()) - self.started, 1)
        return {"label": self.label, "pairs": self.pairs, "state": self.state, "text": self.text,
                "fraction": round(self.fraction, 4), "elapsed_s": elapsed}


class LaneWriter:
    """``reporting`` callback of a rendering process: its last report in ``path`` (throttled; a new stage always writes)."""

    def __init__(self, path: str):
        self.path, self._stage, self._at = path, None, 0.0

    def __call__(self, stage: str, done: Optional[int], of: Optional[int]) -> None:
        now = time.monotonic()
        if stage == self._stage and now - self._at < CA_PROGRESS_WRITE_S:
            return
        self._stage, self._at = stage, now
        if not write_progress_json(self.path, {"stage": stage, "done": done, "of": of}):
            self._at = 0.0  # the job was reading it (Windows); the next report writes again


def read_lane(path: str) -> Optional[tuple]:
    """The last ``(stage, done, of)`` a rendering process wrote; None before its first report."""
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
        return data["stage"], data.get("done"), data.get("of")
    except (OSError, ValueError, KeyError):
        return None


def phase(lanes: list[Lane]) -> str:
    """The high-level phase of the slowest running part ("Tracing sound paths", "Rendering responses")."""
    if lanes and all(lane.state == LANE_DONE for lane in lanes):
        return CA_PROGRESS_PHASE_DONE
    running = [lane for lane in lanes if lane.state == LANE_RUNNING and lane.stage]
    if not running:
        return CA_PROGRESS_PHASE_STARTING
    stage = min(running, key=lambda lane: lane.fraction).stage
    return CA_PROGRESS_PHASES.get(stage, CA_PROGRESS_STAGE_LABELS.get(stage, stage))


@dataclass
class _Row:
    """One row of :class:`GridProgress`."""

    label: str
    state: str = LANE_QUEUED
    text: str = "Waiting"
    fraction: float = 0.0
    started: Optional[float] = None
    finished: Optional[float] = None

    def run(self, fraction: Optional[float] = None, text: Optional[str] = None) -> None:
        if self.state == LANE_DONE:
            return
        if self.state == LANE_QUEUED:
            self.state, self.started, self.text = LANE_RUNNING, time.monotonic(), "Starting"
        if fraction is not None:
            self.fraction = max(self.fraction, min(float(fraction), 1.0))
        if text:
            self.text = text

    def finish(self, text: str = "Done") -> None:
        if self.state == LANE_DONE:
            return
        now = time.monotonic()
        self.state, self.fraction, self.text, self.finished = LANE_DONE, 1.0, text, now
        self.started = self.started or now

    def as_dict(self) -> dict:
        from services.progress_lanes import row

        elapsed = None if self.started is None else (self.finished or time.monotonic()) - self.started
        return row(self.label, self.state, self.text, self.fraction, elapsed)


class GridProgress:
    """The grid listeners' phase (``services/grid_heatmap_service.py``) as rows under the card's ▾.

    compas_acoustics' EnergyMap traces the sources one after another, each source's rays split over the run's
    ``n_jobs`` processes (one count for all of them), then searches the image sources at every point in one
    process; the job then writes the heatmaps. So one row per source ("S3 → 35 points · Ray tracing ·
    9,000/15,000 rays"), then the image sources and the heatmaps. ``fraction`` / ``text`` are the bar and its
    collapsed line; ``partial`` the job's rows.
    """

    def __init__(self, n_sources: int, n_points: int, n_rays: int, n_jobs: int, prefix: str = "",
                 before: Optional[list[dict]] = None):
        from config.constants import GRID_HEATMAP_LANE_HEATMAPS
        from config.constants import GRID_HEATMAP_LANE_IMAGES
        from config.constants import GRID_HEATMAP_PROGRESS_SPANS

        self.n_sources, self.n_rays, self.n_jobs, self.prefix = max(1, n_sources), int(n_rays), max(1, int(n_jobs)), prefix
        self.before = list(before or [])
        self.overall = Lane("", n_points, GRID_HEATMAP_PROGRESS_SPANS, int(n_rays))
        self.sources = [_Row(f"S{s + 1} → {n_points} points") for s in range(self.n_sources)]
        self.images = _Row(f"{GRID_HEATMAP_LANE_IMAGES} → {n_points} points")
        self.heatmaps = _Row(GRID_HEATMAP_LANE_HEATMAPS)
        self.fraction, self.text = 0.0, ""

    @property
    def _processes(self) -> str:
        return f"{self.n_jobs} processes" if self.n_jobs > 1 else "1 process"

    def _reach(self, s: int) -> None:
        """Source ``s`` (0-based) is being traced: the ones before it are done."""
        s = min(max(s, 0), self.n_sources - 1)
        for row in self.sources[:s]:
            row.finish("Rays traced")
        self.sources[s].run()

    def update(self, stage: str, done: Optional[int], of: Optional[int]) -> None:
        from config.constants import GRID_HEATMAP_IMAGE_STAGES
        from config.constants import GRID_HEATMAP_LANE_IMAGES

        self.overall.update(stage, done, of)
        self.fraction = 0.8 * self.overall.fraction
        if stage in GRID_HEATMAP_IMAGE_STAGES:
            for row in self.sources:
                row.finish("Rays traced")
            # the reflections found so far (no total)
            self.images.run(text=f"{done:,} reflections found" if done is not None else "Searching")
            n_sources_done = self.n_sources
        elif stage == "directional histograms" and done is not None:
            self._reach(int(done))
            n_sources_done = int(done)
        elif stage == "ray tracing" and done is not None and of:
            # counted over every source, one after another: s * rays + done of sources * rays
            per = of // self.n_sources if of % self.n_sources == 0 else 0
            if per:
                s = min(int(done) // per, self.n_sources - 1)
                self._reach(s)
                inner = int(done) - s * per
                self.sources[s].run(inner / per, f"Ray tracing · {inner:,}/{per:,} rays")
                if inner >= per:
                    self.sources[s].finish("Rays traced")
                n_sources_done = s + (1 if inner >= per else 0)
            else:
                n_sources_done = sum(row.state == LANE_DONE for row in self.sources)
        else:
            if stage == "energy map: rays":
                self._reach(0)
            n_sources_done = sum(row.state == LANE_DONE for row in self.sources)
        if stage in GRID_HEATMAP_IMAGE_STAGES:
            found = f" · {done:,} reflections" if done is not None else ""
            self.text = f"{self.prefix}{GRID_HEATMAP_LANE_IMAGES}{found}"
        else:
            current = min(n_sources_done + 1, self.n_sources)
            self.text = f"{self.prefix}Ray tracing · source {current}/{self.n_sources} · {self._processes}"

    def mapped(self) -> None:
        """The EnergyMap has returned: the responses are kept and the heatmaps come next."""
        for row in self.sources:
            row.finish("Rays traced")
        self.images.finish()
        self.heatmaps.run(0.0, "Writing")
        self.fraction = max(self.fraction, 0.8)

    def written(self, done: int, total: int) -> None:
        self.mapped()
        self.heatmaps.run(done / max(total, 1), f"{done}/{total} written")
        if done >= total:
            self.heatmaps.finish()
        self.fraction = max(self.fraction, 0.8 + 0.2 * done / max(total, 1))
        self.text = f"{self.prefix}heatmap {done}/{total} written"

    @property
    def partial(self) -> dict:
        lanes = self.before + [row.as_dict() for row in (*self.sources, self.images, self.heatmaps)]
        return {PROGRESS_LANES_PARTIAL_KEY: {"lanes": lanes}}


def summary(lanes: list[Lane], pairs_total: int) -> tuple[float, str, dict]:
    """The run's fraction, its collapsed line (``"Rendering responses · 3/18 pairs"``) and its ``partial``, whose rows
    hold each part's own step and counts."""
    weight = sum(lane.pairs for lane in lanes) or 1
    fraction = sum(lane.fraction * lane.pairs for lane in lanes) / weight
    pairs_done = sum(lane.pairs for lane in lanes if lane.state == LANE_DONE)
    text = f"{phase(lanes)} · {pairs_done}/{pairs_total} pairs"
    detail = {PROGRESS_LANES_PARTIAL_KEY: {"pairs_done": pairs_done, "pairs_total": pairs_total,
                            "lanes": [lane.as_dict() for lane in lanes]}}
    return fraction, text, detail
