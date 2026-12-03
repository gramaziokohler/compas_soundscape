# backend/routers/soundscape.py
# Soundscape Data Persistence Endpoints (Local-First Save/Load)

import asyncio
import json
import os
import shutil
import logging
import uuid
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import unquote, urlparse
from fastapi import APIRouter, HTTPException, UploadFile, File, Form, Request

from services.paths import (
    GENERATED_SOUNDS_PARENT,
    find_session_audio,
    user_audio_dir,
    user_data_dir,
    user_model_dir,
    user_sounds_dir,
)
from services.directivity_service import copy_library_files_to_model
from services.grid_heatmap_store import restore_grids, save_grids, saved_bytes
from services.metadata_store import metadata_store, ROLE_OWNER, ROLE_VIEWER
from services.scene_transfer_service import (
    SceneTransferConflict,
    resolve_send_target_workspace,
    scene_transfer_service,
)
from models.schemas import (
    SoundscapeSaveRequest,
    SoundscapeSaveResponse,
    SoundscapeLoadResponse,
    SoundscapeExistsResponse,
    SoundscapeData,
    SendScenesRequest,
    SendScenesResponse,
)
from config.constants import (
    SOUNDSCAPE_DATA_DIR,
    SOUNDSCAPE_DATA_URL_PREFIX,
    IMPULSE_RESPONSE_DIR,
    PYROOMACOUSTICS_RIR_DIR,
    PFFDTD_RIR_DIR,
    TEMP_SIMULATIONS_DIR,
    TEMP_ANALYSIS_DIR,
    TEMP_STATIC_DIR,
    STATIC_MOUNT_PATH,
    BACKEND_DIR,
    SANDBOX_MODEL_ID,
    SOUNDSCAPE_JSON_FILENAME,
    SCENE_IMAGE_TYPES,
    SCENE_IMAGE_MAX_BYTES,
    SCENE_IMAGE_FILENAME_PREFIX,
    SIMULATION_RESULTS_FILE_PREFIXES,
    SIMULATION_RESULTS_FILE_SUFFIX,
)


logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/speckle/soundscape", tags=["soundscape"])

def _get_session_id(request: Request) -> str:
    sid = getattr(getattr(request, "state", None), "session_id", None)
    if not sid:
        raise HTTPException(status_code=400, detail="No session cookie")
    return sid


def _require_role(request: Request, workspace_id: str, allowed: tuple[str, ...]) -> str | None:
    """Guard a mutating route by the caller's workspace role.

    Anonymous/legacy sessions have no user_hash; in that mode there is a single
    implicit owner (the cookie itself is the workspace), so the guard is a no-op.
    """
    user_hash = getattr(getattr(request, "state", None), "user_hash", None)
    if not user_hash:
        return None
    role = metadata_store.get_member_role(workspace_id, user_hash)
    if role not in allowed:
        raise HTTPException(status_code=403, detail="Only the workspace owner can save changes.")
    return role


def _resolve_owning_workspace(
    request: Request, model_id: str, workspace_id: str | None = None
) -> tuple[str, bool]:
    """Resolve the workspace that owns ``model_id`` for the calling session.

    A user opening a shared model may not have it in their own workspace, so we
    look up the owning workspace and switch the caller's session to it when they
    are a member (or the workspace is link-shared). Returns
    ``(session_id, requires_invite)``.

    Every read/mutation endpoint that resolves files by ``model_id`` must go
    through this (load, stats, …) so a member editing a shared model sees and
    writes the owner's files, not an empty workspace of their own.
    """
    session_id = _get_session_id(request)
    user_hash = getattr(getattr(request, "state", None), "user_hash", None)
    session_token = getattr(getattr(request, "state", None), "session_token", None)

    candidate_json = user_model_dir(session_id, model_id) / SOUNDSCAPE_JSON_FILENAME
    if candidate_json.exists():
        return session_id, False

    owner_wid = metadata_store.resolve_model_workspace(model_id, prefer_workspace_id=workspace_id)
    if not owner_wid or owner_wid == session_id:
        return session_id, False

    owner_ws = metadata_store.get_workspace(owner_wid)
    role = metadata_store.get_member_role(owner_wid, user_hash) if user_hash else None
    if role:
        if session_token:
            metadata_store.set_session_workspace(session_token, owner_wid)
        request.state.workspace_id = owner_wid
        request.state.session_id = owner_wid
        return owner_wid, False
    if owner_ws and owner_ws.get("sharing_mode") == "link" and user_hash and session_token:
        metadata_store.ensure_member(owner_wid, user_hash, ROLE_VIEWER)
        metadata_store.set_session_workspace(session_token, owner_wid)
        request.state.workspace_id = owner_wid
        request.state.session_id = owner_wid
        return owner_wid, False
    if owner_ws and owner_ws.get("sharing_mode") == "private":
        return session_id, True
    return session_id, False


@router.get("/home-projects")
async def list_home_projects_endpoint(request: Request, own_workspace: bool = False):
    """List locally saved Home (sandbox) projects for this workspace.

    With ``own_workspace``, list the caller's own workspace instead of the shared
    one they are viewing (scene-send targets).
    """
    from utils.file_operations import list_home_projects

    session_id = _get_session_id(request)
    if own_workspace:
        try:
            session_id = resolve_send_target_workspace(session_id, getattr(request.state, "user_hash", None))
        except PermissionError as e:
            raise HTTPException(status_code=403, detail=str(e))
    return {"projects": list_home_projects(session_id)}


def _resolve_audio_source(url: str, session_id: str) -> Path | None:
    """Resolve an audio URL to an existing file on disk.

    Priority order:
      1. Direct URL-path mapping via the /static and /soundscapes mounts
         (handles already-persisted URLs, tts files, and current-session files).
      2. Basename search across the current session's generated dir, every other
         session's generated dir, the tts dir, every persisted session audio dir,
         and the staged uploads dir.
    """
    if not url or url.startswith("blob:"):
        return None

    # Normalize full URLs (http://host/path) to a URL path
    parsed = urlparse(url)
    url_path = parsed.path if parsed.scheme else url
    if not url_path:
        return None

    # 1. Direct mount mapping
    if url_path.startswith(STATIC_MOUNT_PATH + "/"):
        rel = unquote(url_path[len(STATIC_MOUNT_PATH):].lstrip("/"))
        if rel:
            candidate = Path(TEMP_STATIC_DIR) / rel
            if candidate.is_file():
                return candidate
    elif url_path.startswith(SOUNDSCAPE_DATA_URL_PREFIX + "/"):
        rel = unquote(url_path[len(SOUNDSCAPE_DATA_URL_PREFIX):].lstrip("/"))
        if rel:
            candidate = Path(SOUNDSCAPE_DATA_DIR) / rel
            if candidate.is_file():
                return candidate

    # 2. Session-scoped fallback search — NEVER cross the workspace boundary.
    #    Earlier revisions searched every other session's generated dir and every
    #    persisted audio dir by basename, which let one workspace's save silently
    #    copy another workspace's file (and leak audio across users). Only the
    #    caller's own session generated dir + its model-scoped audio dirs are valid.
    filename = unquote(os.path.basename(url_path))
    if not filename:
        return None

    candidates: list[Path] = [
        user_sounds_dir(session_id) / filename,
    ]
    # SED segments and legacy TTS may still live in the shared generated parent.
    generated_parent = Path(GENERATED_SOUNDS_PARENT)
    candidates.append(generated_parent / "tts" / filename)

    for candidate in candidates:
        if candidate.is_file():
            return candidate

    # Persisted, model-scoped audio within this same workspace.
    return find_session_audio(session_id, filename)


def _copy_audio_files(session_id: str, model_id: str, audio_urls: list[str]) -> int:
    """Copy audio files referenced by URLs into the model-scoped audio dir.

    Resolves each URL within the caller's session only (current generated dir,
    TTS dir, or this workspace's persisted model audio) so a sound generated
    under this session still lands in `data/soundscapes/<session>/<model>/audio/`
    and survives a temp/ wipe — without ever pulling another workspace's file.
    """
    dest_dir = user_audio_dir(session_id, model_id)
    dest_dir.mkdir(parents=True, exist_ok=True)

    copied = 0
    missing: list[str] = []
    for url in audio_urls:
        source = _resolve_audio_source(url, session_id)
        if source is None:
            logger.warning(f"Audio source not found for URL: {url}")
            missing.append(url)
            continue

        # Destination filename = decoded basename, matching what the /soundscapes
        # static mount will serve when the frontend reconstructs the URL.
        filename = unquote(os.path.basename(urlparse(url).path) or os.path.basename(url))
        if not filename:
            continue

        dest = dest_dir / filename
        try:
            if dest.resolve() != source.resolve():
                shutil.copy2(str(source), str(dest))
            copied += 1
        except Exception as e:
            logger.warning(f"Failed to copy {filename}: {e}")

    if missing:
        logger.warning(f"Missing audio sources ({len(missing)}): {missing}")

    return copied


def _collect_referenced_audio(data: SoundscapeData) -> list[str]:
    """Every audio filename a saved soundscape references.

    Covers both 3D sound events (`audio_filename`) and analysis audio-context
    sources (`persisted_audio_filename` nested anywhere in `analysis_state`).
    """
    filenames: list[str] = []

    for event in data.sound_events or []:
        name = (event.audio_filename or "").strip()
        if name:
            filenames.append(name)
        fx_name = (event.fx_audio_filename or "").strip()
        if fx_name:
            filenames.append(fx_name)

    def _walk(node: object) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if (
                    key in ("audio_filename", "persisted_audio_filename")
                    and isinstance(value, str)
                    and value.strip()
                ):
                    filenames.append(value.strip())
                else:
                    _walk(value)
        elif isinstance(node, list):
            for item in node:
                _walk(item)

    if data.analysis_state:
        _walk(data.analysis_state)

    return filenames


def _recover_missing_audio(session_id: str, model_id: str, filenames: list[str]) -> list[str]:
    """Best-effort restore of referenced audio into the model-scoped audio dir.

    On load some events reference audio that never made it into the persistent
    `audio/` folder (e.g. the file was generated after the last autosave, or the
    save-time copy failed). The generated/temp copy may still exist (< janitor
    age) — copy it in so the served URL resolves instead of returning 404.

    Returns the filenames still missing after recovery.
    """
    if not filenames:
        return []

    dest_dir = user_audio_dir(session_id, model_id)
    dest_dir.mkdir(parents=True, exist_ok=True)

    missing: list[str] = []
    for filename in dict.fromkeys(filenames):
        dest = dest_dir / filename
        if dest.is_file():
            continue
        # _resolve_audio_source falls back to a basename search across every
        # generated dir, the tts dir, and every persisted data audio dir — so a
        # stale source path still finds the file wherever it currently lives.
        source = _resolve_audio_source(
            f"{STATIC_MOUNT_PATH}/sounds/generated/{session_id}/{filename}",
            session_id,
        )
        if source is None:
            missing.append(filename)
            continue
        try:
            if source.resolve() != dest.resolve():
                shutil.copy2(str(source), str(dest))
        except Exception as e:
            logger.warning(f"Failed to restore audio {filename}: {e}")
            missing.append(filename)

    return missing


def _drop_missing_audio_filenames(data: SoundscapeData, missing: list[str]) -> None:
    """Clear audio filename refs whose file is gone.

    The frontend only builds a URL when the filename is set, so clearing it
    prevents requests for files that do not exist (and the resulting 404s). The
    event/card keeps its position/timeline state — only the audio ref goes.
    """
    if not missing:
        return
    missing_set = set(missing)

    for event in data.sound_events or []:
        if (event.audio_filename or "").strip() in missing_set:
            event.audio_filename = ""
        if (event.fx_audio_filename or "").strip() in missing_set:
            event.fx_audio_filename = ""
            event.fx_enabled = False

    def _drop(node: object) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if (
                    key in ("audio_filename", "persisted_audio_filename")
                    and isinstance(value, str)
                    and value.strip() in missing_set
                ):
                    node[key] = ""
                else:
                    _drop(value)
        elif isinstance(node, list):
            for item in node:
                _drop(item)

    if data.analysis_state:
        _drop(data.analysis_state)


def _ir_library_dir(session_id: str) -> Path:
    """Workspace-scoped IR library directory (temp/static/impulse_responses/<ws>)."""
    return Path(IMPULSE_RESPONSE_DIR) / session_id


def _collect_referenced_ir_filenames(data: SoundscapeData) -> set[str]:
    """IR library filenames referenced by a soundscape's simulated/imported IR mappings."""
    refs: set[str] = set()
    for sim_config in (data.simulation_configs or []):
        mapping = getattr(sim_config, "source_receiver_ir_mapping", None) or {}
        for receiver_map in mapping.values():
            for meta in (receiver_map or {}).values():
                filename = getattr(meta, "filename", None)
                if filename is None and isinstance(meta, dict):
                    filename = meta.get("filename")
                if filename:
                    refs.add(filename)
    return refs


def _model_referenced_irs(model_dir: Path) -> set[str]:
    """IR library filenames referenced by a model's saved soundscape.json."""
    json_path = model_dir / SOUNDSCAPE_JSON_FILENAME
    if not json_path.exists():
        return set()
    try:
        with open(json_path, "r", encoding="utf-8") as f:
            data = SoundscapeData(**json.load(f))
    except Exception as e:
        logger.warning(f"Failed to read {json_path}: {e}")
        return set()
    return _collect_referenced_ir_filenames(data)


def _all_models_referenced_irs(exclude_model_dir: Path) -> set[str]:
    """IR filenames referenced by every saved model across ALL workspaces.

    The IR library is served from a shared, workspace-scoped tree, but a filename
    could still be referenced by another workspace (e.g. a copied soundscape).
    Deleting one model's history must never remove an IR any other saved model
    still references — so the guard is global, not workspace-local.
    """
    root = Path(SOUNDSCAPE_DATA_DIR)
    refs: set[str] = set()
    if not root.exists():
        return refs
    for ws_dir in root.iterdir():
        if not ws_dir.is_dir():
            continue
        for model_dir in ws_dir.iterdir():
            if not model_dir.is_dir() or model_dir.resolve() == exclude_model_dir.resolve():
                continue
            refs |= _model_referenced_irs(model_dir)
    return refs


def _copy_ir_files(session_id: str, model_id: str, ir_urls: list[str]) -> int:
    """Copy IR files from the workspace IR library / temp RIR dirs into the
    model-linked ir_files dir."""
    dest_dir = user_model_dir(session_id, model_id) / "ir_files"
    dest_dir.mkdir(parents=True, exist_ok=True)

    copied = 0
    for url in ir_urls:
        filename = os.path.basename(url)
        if not filename:
            continue

        # Workspace IR library first, then the (legacy) shared root, then the
        # simulated RIR dirs (pyroom / pffdtd).
        source = _ir_library_dir(session_id) / filename
        if not source.exists():
            source = Path(IMPULSE_RESPONSE_DIR) / filename
        if not source.exists():
            source = Path(PYROOMACOUSTICS_RIR_DIR) / filename
        if not source.exists():
            source = Path(PFFDTD_RIR_DIR) / filename
        if not source.exists():
            logger.warning(f"IR source not found: {filename}")
            continue

        dest = dest_dir / filename
        try:
            shutil.copy2(str(source), str(dest))
            copied += 1
        except Exception as e:
            logger.warning(f"Failed to copy IR {filename}: {e}")

    return copied


def _copy_results_json(session_id: str, model_id: str, simulation_id: str) -> bool:
    """Copy a run's results JSON (whichever engine prefix it was written under) to the
    model-linked soundscape folder, so it outlives the temp janitor."""
    copied = False
    for prefix in SIMULATION_RESULTS_FILE_PREFIXES:
        filename = f"{prefix}{simulation_id}{SIMULATION_RESULTS_FILE_SUFFIX}"
        source = Path(TEMP_SIMULATIONS_DIR) / filename
        if not source.exists():
            continue
        dest_dir = user_model_dir(session_id, model_id)
        dest_dir.mkdir(parents=True, exist_ok=True)
        try:
            shutil.copy2(str(source), str(dest_dir / filename))
            copied = True
        except Exception as e:
            logger.warning(f"Failed to copy results JSON {filename}: {e}")
    if not copied:
        logger.debug(f"Results JSON not found for run {simulation_id}")
    return copied


def _results_files(model_dir: Path) -> list[Path]:
    """The saved results JSON files of every engine in a model folder."""
    if not model_dir.exists():
        return []
    return [
        f
        for prefix in SIMULATION_RESULTS_FILE_PREFIXES
        for f in model_dir.glob(f"{prefix}*{SIMULATION_RESULTS_FILE_SUFFIX}")
        if f.is_file()
    ]


def _copy_analysis_files(session_id: str, model_id: str, analysis_ids: list[str], scenario_ids: list[str]) -> int:
    """Copy analysis and scenario JSON files from temp/analysis/ to persistent storage."""
    analysis_dir = Path(TEMP_ANALYSIS_DIR)
    if not analysis_dir.exists():
        return 0

    dest_dir = user_model_dir(session_id, model_id) / "analysis"
    dest_dir.mkdir(parents=True, exist_ok=True)

    copied = 0
    for aid in analysis_ids:
        source = analysis_dir / f"analysis_{aid}.json"
        if source.exists():
            try:
                shutil.copy2(str(source), str(dest_dir / source.name))
                copied += 1
            except Exception as e:
                logger.warning(f"Failed to copy analysis file {aid}: {e}")

    for sid in scenario_ids:
        source = analysis_dir / f"scenarios_{sid}.json"
        if source.exists():
            try:
                shutil.copy2(str(source), str(dest_dir / source.name))
                copied += 1
            except Exception as e:
                logger.warning(f"Failed to copy scenario file {sid}: {e}")

    return copied


def _restore_analysis_files(session_id: str, model_id: str) -> int:
    """Restore analysis JSON files from persistent storage back to temp/analysis/."""
    src_dir = user_model_dir(session_id, model_id) / "analysis"
    if not src_dir.exists():
        return 0

    dest_dir = Path(TEMP_ANALYSIS_DIR)
    dest_dir.mkdir(parents=True, exist_ok=True)

    restored = 0
    for json_file in src_dir.glob("*.json"):
        dest = dest_dir / json_file.name
        if not dest.exists():
            try:
                shutil.copy2(str(json_file), str(dest))
                restored += 1
            except Exception as e:
                logger.warning(f"Failed to restore analysis file {json_file.name}: {e}")

    if restored > 0:
        logger.info(f"Restored {restored} analysis files from session storage")

    return restored


@router.post("/save", response_model=SoundscapeSaveResponse)
async def save_soundscape(request: SoundscapeSaveRequest, req: Request):
    """
    Save soundscape data locally.

    1. Create session-keyed paths under data/soundscapes/{sid}/
    2. Copy audio files to session-level audio dir
    3. Copy IR files to model-linked ir_files dir
    4. Write soundscape.json as source of truth
    """
    session_id = _get_session_id(req)
    _require_role(req, session_id, (ROLE_OWNER,))
    data = request.soundscape_data
    model_id = data.model_id

    if not model_id:
        raise HTTPException(status_code=400, detail="model_id is required")

    # Persist project_id and version_id from the request payload so the
    # frontend can reconstruct the Speckle geometry viewer on reload without
    # needing the user to re-pick the model.
    data.project_id = data.project_id or ""
    data.version_id = data.version_id or ""

    if not data.created_at:
        data.created_at = datetime.now(timezone.utc).isoformat()

    # Optimistic concurrency: if the client sent the revision it last saw and
    # the workspace has moved on (another member saved), reject the write.
    workspace = metadata_store.get_workspace(session_id)
    current_revision = int(workspace["revision"]) if workspace else 0
    if request.base_revision is not None and request.base_revision != current_revision:
        raise HTTPException(
            status_code=409,
            detail={
                "message": "This workspace changed since you last loaded it. Reload before saving.",
                "revision": current_revision,
            },
        )

    # Create folders
    model_dir = user_model_dir(session_id, model_id)
    model_dir.mkdir(parents=True, exist_ok=True)

    # Copy audio files → session-level audio/
    audio_copied = _copy_audio_files(session_id, model_id, request.audio_urls)
    logger.info(f"Copied {audio_copied}/{len(request.audio_urls)} audio files")

    # Copy IR files → model-linked ir_files/
    ir_copied = _copy_ir_files(session_id, model_id, request.ir_urls)
    logger.info(f"Copied {ir_copied}/{len(request.ir_urls)} IR files")

    # Copy the balloons of library directivities assigned to sounds → model-linked
    # directivities/ so collaborators' simulations resolve them (never fails the save).
    if request.directivity_ids:
        try:
            user_hash = getattr(getattr(req, "state", None), "user_hash", None)
            copied = copy_library_files_to_model(user_hash, session_id, model_id, request.directivity_ids)
            logger.info(f"Copied {copied}/{len(request.directivity_ids)} directivity balloons")
        except Exception as e:
            logger.warning(f"Failed to copy directivity balloons: {e}")

    # Copy simulation results JSON files
    for sim_config in data.simulation_configs:
        if sim_config.current_simulation_id:
            _copy_results_json(session_id, model_id, sim_config.current_simulation_id)
    # ... and the grid listeners' heatmaps and stores (their IRs render again on demand)
    try:
        save_grids(model_dir, [c.current_simulation_id for c in data.simulation_configs])
    except Exception as e:
        logger.warning(f"Failed to save the grid heatmaps: {e}")

    # Copy analysis JSON files if provided
    analysis_copied = 0
    if request.analysis_ids or request.scenario_ids:
        analysis_copied = _copy_analysis_files(session_id, model_id, request.analysis_ids, request.scenario_ids)
        logger.info(f"Copied {analysis_copied} analysis files")

    # Write local soundscape.json (PRIMARY source of truth)
    soundscape_dict = data.model_dump()
    json_path = model_dir / SOUNDSCAPE_JSON_FILENAME
    try:
        with open(json_path, "w", encoding="utf-8") as f:
            json.dump(soundscape_dict, f, indent=2, ensure_ascii=False)
        logger.info(f"Saved soundscape.json to {json_path}")
    except Exception as e:
        logger.error(f"Failed to write soundscape.json: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to save soundscape: {e}")

    audio_base_url = f"{SOUNDSCAPE_DATA_URL_PREFIX}/{session_id}/audio"
    ir_base_url = f"{SOUNDSCAPE_DATA_URL_PREFIX}/{session_id}/{model_id}/ir_files"

    # Index the model → workspace so ?model_id= bootstrap can resolve the
    # workspace owner from any user, and bump the workspace revision
    # (optimistic-concurrency token for shared sessions).
    new_revision = current_revision
    try:
        metadata_store.link_model(model_id, session_id)
        new_revision = metadata_store.bump_revision(session_id)
    except Exception as e:  # metadata is best-effort; never fail the save
        logger.warning(f"Failed to update workspace metadata for {model_id}: {e}")

    return SoundscapeSaveResponse(
        success=True,
        local_folder=str(model_dir),
        audio_files_copied=audio_copied,
        ir_files_copied=ir_copied,
        message=(
            f"Saved {len(data.sound_configs)} configs, "
            f"{len(data.sound_events)} events, "
            f"{audio_copied} audio files, "
            f"{ir_copied} IR files, "
            f"{len(data.simulation_configs)} simulations"
        ),
        revision=new_revision,
    )


@router.get("/{model_id}/exists", response_model=SoundscapeExistsResponse)
async def soundscape_exists(model_id: str, req: Request, workspace_id: str | None = None):
    """Probe whether a saved soundscape.json exists for a model in a workspace.

    Used by the invite flow to detect a collision with the recipient's own
    saved soundscape without loading/restoring any files or auto-joining.
    Defaults to the active workspace.
    """
    session_id = _get_session_id(req)
    user_hash = getattr(req.state, "user_hash", None)
    target = workspace_id or session_id
    if target != session_id and user_hash:
        if metadata_store.get_member_role(target, user_hash) is None:
            raise HTTPException(status_code=403, detail="You are not a member of this workspace")

    json_path = user_model_dir(target, model_id) / SOUNDSCAPE_JSON_FILENAME
    return SoundscapeExistsResponse(found=json_path.exists(), workspace_id=target)


@router.get("/{model_id}", response_model=SoundscapeLoadResponse)
async def load_soundscape(model_id: str, req: Request, workspace_id: str | None = None):
    """
    Load soundscape data for a model — local JSON.

    Also restores IR files and analysis files from persistent storage back to temp.
    """
    # ── Resolve the workspace that owns this model ───────────────────────────
    # A user opening `?model_id=` may not have the model in their own workspace
    # yet (shared project). Resolve the owning workspace; members are switched to
    # it, link-shared workspaces auto-join, private non-member workspaces signal
    # `requires_invite`.
    session_id, requires_invite = _resolve_owning_workspace(req, model_id, workspace_id)

    audio_base_url = f"{SOUNDSCAPE_DATA_URL_PREFIX}/{session_id}/{model_id}/audio"
    ir_base_url = f"{SOUNDSCAPE_DATA_URL_PREFIX}/{session_id}/{model_id}/ir_files"
    workspace = metadata_store.get_workspace(session_id)
    revision = int(workspace["revision"]) if workspace else 0

    # Restore analysis files from persistent storage back to temp/analysis/
    _restore_analysis_files(session_id, model_id)
    # ... and the grid listeners' heatmaps and stores (services/grid_heatmap_store.py)
    try:
        restore_grids(user_model_dir(session_id, model_id))
    except Exception as e:
        logger.warning(f"Failed to restore the grid heatmaps: {e}")

    # Restore IR files from persistent storage back to the workspace IR library
    ir_files_dir = user_model_dir(session_id, model_id) / "ir_files"
    if ir_files_dir.exists():
        dest_dir = _ir_library_dir(session_id)
        dest_dir.mkdir(parents=True, exist_ok=True)
        restored_count = 0
        for ir_file in ir_files_dir.glob("*.wav"):
            dest = dest_dir / ir_file.name
            if not dest.exists():
                try:
                    shutil.copy2(str(ir_file), str(dest))
                    restored_count += 1
                except Exception as e:
                    logger.warning(f"Failed to restore IR file {ir_file.name}: {e}")
        if restored_count > 0:
            logger.info(f"Restored {restored_count} IR files to workspace library")

    # PRIMARY: Load from local session-keyed soundscape.json
    json_path = user_model_dir(session_id, model_id) / SOUNDSCAPE_JSON_FILENAME

    def _load_json(path: Path) -> SoundscapeData | None:
        try:
            with open(path, "r", encoding="utf-8") as f:
                return SoundscapeData(**json.load(f))
        except Exception as e:
            logger.warning(f"Failed to parse soundscape.json at {path}: {e}")
            return None

    if json_path.exists():
        soundscape = _load_json(json_path)
        if soundscape:
            logger.info(f"Loaded soundscape from session path: {json_path}")
            missing_audio = _recover_missing_audio(
                session_id, model_id, _collect_referenced_audio(soundscape)
            )
            if missing_audio:
                logger.warning(
                    f"{len(missing_audio)} referenced audio file(s) missing for model "
                    f"{model_id}: {missing_audio}"
                )
                _drop_missing_audio_filenames(soundscape, missing_audio)
            return SoundscapeLoadResponse(
                soundscape_data=soundscape,
                audio_base_url=audio_base_url,
                ir_base_url=ir_base_url,
                found=True,
                missing_audio_filenames=missing_audio,
                workspace_id=session_id,
                revision=revision,
                requires_invite=requires_invite,
            )

    return SoundscapeLoadResponse(
        soundscape_data=None,
        audio_base_url=audio_base_url,
        ir_base_url=ir_base_url,
        found=False,
        workspace_id=session_id,
        revision=revision,
        requires_invite=requires_invite,
    )


@router.post("/{model_id}/upload-audio")
async def upload_soundscape_audio(
    model_id: str,
    req: Request,
    sound_id: str = Form(...),
    audio: UploadFile = File(...),
):
    """
    Upload an audio file (from a blob URL) to the model-scoped audio dir.

    Used for library and uploaded sounds whose audio only exists as a
    browser blob URL and cannot be copied from the generated sounds dir.
    Each upload gets a unique suffix so two scenes never overwrite each other.
    """
    if not model_id:
        raise HTTPException(status_code=400, detail="model_id is required")

    session_id = _get_session_id(req)
    _require_role(req, session_id, (ROLE_OWNER,))
    dest_dir = user_audio_dir(session_id, model_id)
    dest_dir.mkdir(parents=True, exist_ok=True)

    safe_id = "".join(
        c if c.isalnum() or c in ("-", "_") else "_" for c in sound_id
    )
    ext = os.path.splitext(audio.filename or "")[1] or ".wav"
    filename = f"{safe_id}_{uuid.uuid4().hex[:8]}{ext}"

    dest = dest_dir / filename
    try:
        content = await audio.read()
        with open(dest, "wb") as f:
            f.write(content)
        logger.info(f"Uploaded audio for sound {sound_id}: {dest}")
    except Exception as e:
        logger.error(f"Failed to save uploaded audio {sound_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to save audio: {e}")

    return {"filename": filename, "sound_id": sound_id}


@router.post("/{model_id}/upload-image")
async def upload_scene_image(model_id: str, req: Request, image: UploadFile = File(...)):
    """
    Save a sound scene's reference image (the composer image) with the project.

    Stored in the model's media dir next to the saved audio, so it is served
    from the load response's ``audio_base_url``. Returns the saved filename,
    which the scenario card keeps (``referenceImageFilename``).
    """
    if not model_id:
        raise HTTPException(status_code=400, detail="model_id is required")
    ext = SCENE_IMAGE_TYPES.get((image.content_type or "").lower())
    if not ext:
        raise HTTPException(
            status_code=415,
            detail=f"Unsupported image type; use one of {', '.join(SCENE_IMAGE_TYPES)}",
        )

    session_id = _get_session_id(req)
    _require_role(req, session_id, (ROLE_OWNER,))
    content = await image.read(SCENE_IMAGE_MAX_BYTES + 1)
    if len(content) > SCENE_IMAGE_MAX_BYTES:
        raise HTTPException(status_code=413, detail="Image too large")

    dest_dir = user_audio_dir(session_id, model_id)
    dest_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{SCENE_IMAGE_FILENAME_PREFIX}_{uuid.uuid4().hex}{ext}"
    try:
        with open(dest_dir / filename, "wb") as f:
            f.write(content)
    except Exception as e:
        logger.error(f"Failed to save scene image for model {model_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to save image: {e}")
    return {"filename": filename}


@router.post("/{model_id}/send-scenes", response_model=SendScenesResponse)
async def send_scenes_to_model(model_id: str, request: SendScenesRequest, req: Request):
    """
    Copy sound scenes from this model's saved soundscape into another model.

    The workspace owner sends within the workspace. Any other member (editor /
    viewer of a shared workspace) sends into a model of the workspace they own.

    The client saves the source first (owners only; the source of a non-owner is
    the owner's saved copy). The scenes are read from its soundscape.json. The
    target keeps its own scenes; the copies get fresh ids, lose their object
    links and (unless ``keep_positions``) are re-placed in front of the camera.
    Bumps the target workspace revision like a save.
    """
    session_id = _get_session_id(req)
    user_hash = getattr(getattr(req, "state", None), "user_hash", None)
    try:
        target_workspace_id = resolve_send_target_workspace(session_id, user_hash)
    except PermissionError as e:
        raise HTTPException(status_code=403, detail=str(e))
    cross_workspace = target_workspace_id != session_id
    target_id = request.target_model_id.strip()
    if not target_id or target_id == SANDBOX_MODEL_ID:
        raise HTTPException(status_code=400, detail="Pick a saved model or Home project as the target.")
    if target_id == model_id and not cross_workspace:
        raise HTTPException(status_code=400, detail="The target must be a different model.")

    target_meta = {
        "project_id": request.target_project_id,
        "version_id": request.target_version_id,
        "model_name": request.target_model_name,
    }
    try:
        result = await asyncio.to_thread(
            scene_transfer_service.send_scenes,
            session_id,
            model_id,
            target_id,
            request.usage_indices,
            request.keep_positions,
            target_meta,
            request.base_revision,
            target_workspace_id,
        )
    except SceneTransferConflict as e:
        raise HTTPException(status_code=409, detail={"message": str(e), "revision": e.revision})
    except FileNotFoundError:
        raise HTTPException(status_code=404, detail="Save this model before sending its scenes.")
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        logger.error(f"Failed to send scenes {model_id} -> {target_id}: {e}")
        raise HTTPException(status_code=500, detail=f"Failed to send scenes: {e}")

    return SendScenesResponse(success=True, **result)


@router.delete("/{model_id}")
async def delete_soundscape(model_id: str, req: Request):
    """
    Delete ONE model's saved history from the current workspace.

    Removes only this model's directory (soundscape.json, ir_files, analysis,
    simulation results) and the audio files it references that no OTHER model in
    the workspace still needs. The workspace itself is left intact.
    """
    session_id = _get_session_id(req)
    _require_role(req, session_id, (ROLE_OWNER,))

    model_dir = user_model_dir(session_id, model_id)

    deleted_model = False
    deleted_audio = 0
    deleted_irs = 0

    if model_dir.exists():
        # Audio is model-scoped (model_dir/audio) and removed with the directory.
        audio_dir = model_dir / "audio"
        if audio_dir.exists():
            deleted_audio = sum(1 for f in audio_dir.rglob("*") if f.is_file())

        # IR library cleanup: delete workspace-library copies no other saved model
        # ANYWHERE still references. The guard is global (not workspace-local)
        # because the IR library tree is shared across workspaces. Per-model
        # ir_files/ copies go away with the directory below.
        model_ir_refs = _model_referenced_irs(model_dir)
        shared_ir_refs = _all_models_referenced_irs(model_dir)
        ir_library_dir = _ir_library_dir(session_id)
        for filename in model_ir_refs - shared_ir_refs:
            for candidate in (ir_library_dir / filename, Path(IMPULSE_RESPONSE_DIR) / filename):
                if candidate.is_file():
                    try:
                        candidate.unlink()
                        deleted_irs += 1
                    except OSError as e:
                        logger.warning(f"Failed to delete IR {filename}: {e}")
                    break

        shutil.rmtree(str(model_dir))
        deleted_model = True
        logger.info(f"Deleted model directory: {model_dir}")

    try:
        metadata_store.unlink_model(model_id)
        metadata_store.bump_revision(session_id)
    except Exception as e:
        logger.warning(f"Failed to update workspace metadata after delete: {e}")

    return {
        "success": True,
        "deleted_model": deleted_model,
        "deleted_audio_files": deleted_audio,
        "deleted_ir_files": deleted_irs,
    }


@router.delete("/workspace/{workspace_id}")
async def delete_workspace(workspace_id: str, req: Request):
    """
    Delete an entire workspace (all models + media). Owner-only.

    This is the destructive "delete the whole session/workspace" action, kept
    clearly separate from deleting a single model's history.
    """
    user_hash = getattr(req.state, "user_hash", None)
    if not user_hash:
        raise HTTPException(status_code=400, detail="No identity for this session")

    role = metadata_store.get_member_role(workspace_id, user_hash)
    if role != ROLE_OWNER:
        raise HTTPException(status_code=403, detail="Only the workspace owner can delete it")

    workspace_dir = user_data_dir(workspace_id)
    deleted = False
    if workspace_dir.exists():
        shutil.rmtree(str(workspace_dir))
        deleted = True
        logger.info(f"Deleted workspace directory: {workspace_dir}")

    # Remove this workspace's IR library copies too (temp/.../impulse_responses/<ws>).
    ws_ir_dir = _ir_library_dir(workspace_id)
    if ws_ir_dir.exists():
        try:
            shutil.rmtree(str(ws_ir_dir))
            logger.info(f"Deleted workspace IR library: {ws_ir_dir}")
        except OSError as e:
            logger.warning(f"Failed to delete workspace IR library {ws_ir_dir}: {e}")

    # Remove the durable metadata too, and move every affected session to a
    # workspace its user still owns (otherwise they'd point at a ghost).
    try:
        affected = metadata_store.delete_workspace_rows(workspace_id)
        for uh in affected:
            user = metadata_store.get_user(uh) or {}
            name = f"{user.get('display_name') or 'My'}'s workspace"
            default_ws = metadata_store.get_or_create_default_workspace(uh, name)
            for sess in metadata_store.sessions_for_user(uh):
                metadata_store.set_workspace_for_token_hash(sess["token_hash"], default_ws["id"])
    except Exception as e:
        logger.warning(f"Failed to clean up workspace metadata for {workspace_id}: {e}")

    return {"success": True, "deleted_workspace": deleted}


def _format_bytes(size: int) -> str:
    """Format byte count as human-readable string."""
    for unit in ("B", "KB", "MB", "GB"):
        if size < 1024:
            return f"{size:.1f} {unit}"
        size /= 1024
    return f"{size:.1f} TB"


def _get_dir_stats(directory: Path) -> dict:
    """Walk a directory and return file count, total bytes, last modified."""
    count = 0
    total_bytes = 0
    last_modified = 0.0
    if not directory.exists():
        return {"count": 0, "total_bytes": 0, "last_modified": None}
    for f in directory.rglob("*"):
        if f.is_file():
            count += 1
            total_bytes += f.stat().st_size
            mtime = f.stat().st_mtime
            if mtime > last_modified:
                last_modified = mtime
    return {
        "count": count,
        "total_bytes": total_bytes,
        "last_modified": datetime.fromtimestamp(last_modified, tz=timezone.utc).isoformat() if last_modified > 0 else None,
    }


@router.get("/{model_id}/stats")
async def get_soundscape_stats(model_id: str, req: Request):
    """
    Return file statistics for a saved soundscape.

    Reads soundscape.json for domain counts and walks the filesystem
    for IR, analysis, and simulation file sizes and dates.

    Resolves the workspace that owns the model so members viewing a shared model
    (e.g. an editor) see the owner's saved data, not their own empty workspace.
    """
    session_id, _ = _resolve_owning_workspace(req, model_id)
    model_dir = user_model_dir(session_id, model_id)
    audio_dir = user_audio_dir(session_id, model_id)

    stats: dict = {
        "model_id": model_id,
        "found": False,
        "sound_configs": 0,
        "sound_events": 0,
        "receivers": 0,
        "simulation_configs": 0,
        "analysis_cards": 0,
        "audio_files": 0,
        "audio_size_bytes": 0,
        "audio_size_formatted": "0 B",
        "ir_files": 0,
        "ir_size_bytes": 0,
        "ir_size_formatted": "0 B",
        "analysis_files": 0,
        "simulation_result_files": 0,
        "total_size_bytes": 0,
        "total_size_formatted": "0 B",
        "last_modified": None,
        "created_at": None,
        "model_name": "",
    }

    # Read soundscape.json for domain counts
    json_path = model_dir / SOUNDSCAPE_JSON_FILENAME
    if json_path.exists():
        try:
            with open(json_path, "r", encoding="utf-8") as f:
                data = json.load(f)
            stats["found"] = True
            stats["sound_configs"] = len(data.get("sound_configs", []))
            stats["sound_events"] = len(data.get("sound_events", []))
            stats["receivers"] = len(data.get("receivers", []))
            stats["simulation_configs"] = len(data.get("simulation_configs", []))
            analysis_state = data.get("analysis_state")
            if analysis_state:
                stats["analysis_cards"] = len(analysis_state.get("configs", []))
            stats["created_at"] = data.get("created_at") or None
            stats["model_name"] = data.get("model_name", "")
        except Exception:
            pass

    # Audio is model-scoped (model_dir/audio) — every file belongs to this model.
    audio_count = 0
    audio_bytes = 0
    if audio_dir.exists():
        for f in audio_dir.rglob("*"):
            if f.is_file():
                audio_count += 1
                audio_bytes += f.stat().st_size
    audio_stats = {"count": audio_count, "total_bytes": audio_bytes}
    stats["audio_files"] = audio_count
    stats["audio_size_bytes"] = audio_bytes
    stats["audio_size_formatted"] = _format_bytes(audio_bytes)

    # Walk IR files
    ir_dir = model_dir / "ir_files"
    ir_stats = _get_dir_stats(ir_dir)
    stats["ir_files"] = ir_stats["count"]
    stats["ir_size_bytes"] = ir_stats["total_bytes"]
    stats["ir_size_formatted"] = _format_bytes(ir_stats["total_bytes"])

    # Walk analysis files
    analysis_dir = model_dir / "analysis"
    stats["analysis_files"] = _get_dir_stats(analysis_dir)["count"]

    # Count simulation result files (every engine)
    results_files = _results_files(model_dir)
    stats["simulation_result_files"] = len(results_files)

    # Compute total size
    total_bytes = (
        audio_stats["total_bytes"] +
        ir_stats["total_bytes"] +
        (json_path.stat().st_size if json_path.exists() else 0)
    )
    # Add analysis file sizes
    if analysis_dir.exists():
        for f in analysis_dir.rglob("*.json"):
            if f.is_file():
                total_bytes += f.stat().st_size
    total_bytes += saved_bytes(model_dir)
    # Add simulation result sizes
    total_bytes += sum(f.stat().st_size for f in results_files)
    stats["total_size_bytes"] = total_bytes
    stats["total_size_formatted"] = _format_bytes(total_bytes)

    # Determine overall last modified time across the model dir + its audio files
    last_modified = 0.0
    if model_dir.exists():
        for f in model_dir.rglob("*"):
            if f.is_file():
                mtime = f.stat().st_mtime
                if mtime > last_modified:
                    last_modified = mtime
    stats["last_modified"] = (
        datetime.fromtimestamp(last_modified, tz=timezone.utc).isoformat()
        if last_modified > 0 else None
    )

    return stats
