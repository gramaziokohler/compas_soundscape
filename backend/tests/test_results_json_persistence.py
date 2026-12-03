# backend/tests/test_results_json_persistence.py
"""Saving a soundscape copies every card's results JSON out of temp (the janitor prunes temp after 24 h), for
pyroomacoustics runs (`simulation_<id>_results.json`) and PFFDTD/hybrid runs (`pffdtd_<id>_results.json`) alike,
and the model's storage stats count both."""

from routers import soundscape as router


def _setup(tmp_path, monkeypatch):
    temp = tmp_path / "temp"
    temp.mkdir()
    model = tmp_path / "model"
    monkeypatch.setattr(router, "TEMP_SIMULATIONS_DIR", str(temp))
    monkeypatch.setattr(router, "user_model_dir", lambda session_id, model_id: model)
    return temp, model


def test_save_copies_a_pyroomacoustics_results_json(tmp_path, monkeypatch):
    temp, model = _setup(tmp_path, monkeypatch)
    (temp / "simulation_run-a_results.json").write_text('{"results": []}')
    assert router._copy_results_json("ws", "m", "run-a") is True
    assert (model / "simulation_run-a_results.json").read_text() == '{"results": []}'


def test_save_copies_a_pffdtd_results_json(tmp_path, monkeypatch):
    temp, model = _setup(tmp_path, monkeypatch)
    (temp / "pffdtd_run-b_results.json").write_text('{"results": [1]}')
    assert router._copy_results_json("ws", "m", "run-b") is True
    assert (model / "pffdtd_run-b_results.json").read_text() == '{"results": [1]}'


def test_save_reports_a_missing_results_json(tmp_path, monkeypatch):
    _, model = _setup(tmp_path, monkeypatch)
    assert router._copy_results_json("ws", "m", "run-gone") is False
    assert not model.exists() or not any(model.iterdir())


def test_the_model_stats_count_both_kinds_of_results(tmp_path):
    model = tmp_path / "model"
    model.mkdir()
    (model / "simulation_a_results.json").write_text("{}")
    (model / "pffdtd_b_results.json").write_text("{}")
    (model / "pffdtd_b_rir.wav").write_text("not a results file")
    assert sorted(p.name for p in router._results_files(model)) == [
        "pffdtd_b_results.json",
        "simulation_a_results.json",
    ]
