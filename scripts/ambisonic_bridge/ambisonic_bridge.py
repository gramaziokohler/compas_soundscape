"""
Ambisonic bridge: browser (WebSocket) -> ASIO device (e.g. Dante Virtual Soundcard).

Browsers cannot open ASIO drivers, and on Windows Dante Virtual Soundcard (DVS)
only exposes stereo pairs in WDM mode. This helper receives the app's
multichannel ambisonic send (Settings -> Rendering -> Output = "Local ASIO
bridge") over a localhost WebSocket and plays it to an ASIO device, so all
16 channels reach Dante -> Holophonix sample-aligned.

    browser AudioWorklet --ws://127.0.0.1:8765--> DriftBuffer --> ASIO (DVS TX 1-16)

The browser's audio clock and the ASIO device clock are independent, so the
buffer runs an adaptive-rate resampler that keeps its fill level at a target
latency instead of drifting into under/overruns.

Usage (Windows, DVS in ASIO mode):
    py -m venv .venv && .venv\\Scripts\\pip install -r requirements.txt
    .venv\\Scripts\\python ambisonic_bridge.py --list
    .venv\\Scripts\\python ambisonic_bridge.py --device "Dante" --record show.wav

Protocol (browser -> bridge):
    text   {"type": "hello", "channels": 16, "sampleRate": 48000, "order": 3}
    binary Float32 little-endian, interleaved frames (frames x channels)
Protocol (bridge -> browser):
    text   {"type": "ready", "device": ..., "deviceChannels": ..., "channels": ..., "sampleRate": ...}
    text   {"type": "stats", "bufferMs": ..., "underruns": ..., "driftPpm": ...}
    text   {"type": "error", "message": ...}
"""

from __future__ import annotations

import os

# Windows pip wheels of sounddevice (>= 0.5.1) ship an ASIO-enabled PortAudio
# that is only loaded when this variable exists BEFORE the import.
os.environ.setdefault("SD_ENABLE_ASIO", "1")

import argparse  # noqa: E402
import asyncio  # noqa: E402
import json  # noqa: E402
import queue  # noqa: E402
import threading  # noqa: E402
import wave  # noqa: E402

import numpy as np  # noqa: E402
import sounddevice as sd  # noqa: E402
from websockets.asyncio.server import ServerConnection, serve  # noqa: E402

# ─── Defaults ────────────────────────────────────────────────────────────────

DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8765
DEFAULT_TARGET_MS = 40.0  # jitter-buffer latency the resampler steers towards
BUFFER_SECONDS = 2.0  # ring-buffer capacity
STATS_INTERVAL_SEC = 2.0
DEFAULT_ORIGINS = [
    "https://soundisblue.com",
    "https://www.soundisblue.com",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
]

# Drift controller: rate offset per unit of relative fill error, its clamp, and
# per-callback smoothing (slow, so network chunking never modulates pitch).
# Typical clock drift is < 100 ppm.
DRIFT_GAIN = 0.002
DRIFT_MAX = 0.002  # ±2000 ppm
DRIFT_SMOOTHING = 0.002  # ~2.5 s time constant at ~190 callbacks/s: ignores chunk sawtooth

# 24-bit WAV recording; split before the 4 GB RIFF limit.
WAV_SAMPLE_BYTES = 3
WAV_MAX_BYTES = 3_900_000_000


# ─── Drift-compensating ring buffer ──────────────────────────────────────────


class DriftBuffer:
    """Ring buffer written in network chunks, read by the audio callback with
    linear-interpolation resampling whose rate tracks the fill level."""

    def __init__(self, channels: int, sample_rate: int, target_ms: float) -> None:
        self.channels = channels
        self.capacity = int(sample_rate * BUFFER_SECONDS)
        self.target = max(1, int(sample_rate * target_ms / 1000))
        self.data = np.zeros((self.capacity, channels), dtype=np.float32)
        self.write_pos = 0  # absolute frame index
        self.read_pos = 0.0  # absolute, fractional
        self.ratio = 1.0
        self.primed = False
        self.underruns = 0
        self.lock = threading.Lock()

    def fill(self) -> float:
        return self.write_pos - self.read_pos

    def write(self, frames: np.ndarray) -> None:
        n = len(frames)
        if n == 0:
            return
        if n > self.capacity:
            frames = frames[-self.capacity:]
            n = self.capacity
        with self.lock:
            start = self.write_pos % self.capacity
            first = min(n, self.capacity - start)
            self.data[start:start + first] = frames[:first]
            if first < n:
                self.data[: n - first] = frames[first:]
            self.write_pos += n
            # Overrun: drop the oldest audio rather than read overwritten data.
            if self.write_pos - self.read_pos > self.capacity - 2:
                self.read_pos = float(self.write_pos - self.target)

    def read(self, out: np.ndarray) -> None:
        n = len(out)
        with self.lock:
            fill = self.write_pos - self.read_pos
            if not self.primed:
                if fill < self.target:
                    out.fill(0)
                    return
                self.primed = True

            error = (fill - self.target) / self.target
            wanted = 1.0 + float(np.clip(error * DRIFT_GAIN, -DRIFT_MAX, DRIFT_MAX))
            self.ratio += (wanted - self.ratio) * DRIFT_SMOOTHING

            if fill < n * self.ratio + 2:
                out.fill(0)
                self.primed = False
                self.underruns += 1
                return

            pos = self.read_pos + np.arange(n) * self.ratio
            i0 = np.floor(pos).astype(np.int64)
            frac = (pos - i0).astype(np.float32)[:, None]
            a = self.data[i0 % self.capacity]
            b = self.data[(i0 + 1) % self.capacity]
            out[:] = a + (b - a) * frac
            self.read_pos += n * self.ratio

    def reset(self) -> None:
        with self.lock:
            self.read_pos = float(self.write_pos)
            self.primed = False
            self.ratio = 1.0


# ─── Optional 24-bit WAV recorder (off the audio thread) ─────────────────────


class WavRecorder:
    def __init__(self, path: str, channels: int, sample_rate: int) -> None:
        self.base, ext = os.path.splitext(path)
        self.ext = ext or ".wav"
        self.channels = channels
        self.sample_rate = sample_rate
        self.queue: queue.Queue[np.ndarray | None] = queue.Queue(maxsize=2000)
        self.dropped = 0
        self.thread = threading.Thread(target=self._run, daemon=True)
        self.thread.start()

    def push(self, block: np.ndarray) -> None:
        try:
            self.queue.put_nowait(block.copy())
        except queue.Full:
            self.dropped += 1

    def close(self) -> None:
        self.queue.put(None)
        self.thread.join(timeout=5)

    def _open(self, index: int) -> wave.Wave_write:
        path = f"{self.base}{'' if index == 0 else f'_{index:03d}'}{self.ext}"
        print(f"[bridge] Recording {self.channels} ch -> {path}")
        wav = wave.open(path, "wb")
        wav.setnchannels(self.channels)
        wav.setsampwidth(WAV_SAMPLE_BYTES)
        wav.setframerate(self.sample_rate)
        return wav

    def _run(self) -> None:
        index, written = 0, 0
        wav = self._open(index)
        while True:
            block = self.queue.get()
            if block is None:
                break
            ints = (np.clip(block, -1.0, 1.0 - 1.0 / 8388608) * 8388607).astype("<i4")
            payload = ints.view(np.uint8).reshape(-1, 4)[:, :WAV_SAMPLE_BYTES].tobytes()
            if written + len(payload) > WAV_MAX_BYTES:
                wav.close()
                index, written = index + 1, 0
                wav = self._open(index)
            wav.writeframes(payload)
            written += len(payload)
        wav.close()


# ─── ASIO output ─────────────────────────────────────────────────────────────


def list_devices() -> None:
    hostapis = sd.query_hostapis()
    print("Output devices (use --device <index> or a name fragment):")
    for index, device in enumerate(sd.query_devices()):
        if device["max_output_channels"] <= 0:
            continue
        api = hostapis[device["hostapi"]]["name"]
        print(f"  [{index:>3}] {api:<22} {device['max_output_channels']:>3} ch  {device['name']}")
    if not any(h["name"] == "ASIO" for h in hostapis):
        print("\nNo ASIO host API found. Install sounddevice >= 0.5.1 with pip (not conda),")
        print("and make sure no other portaudio.dll is on PATH.")


def find_output_device(spec: str | None, channels: int) -> int:
    hostapis = sd.query_hostapis()
    devices = list(enumerate(sd.query_devices()))

    def is_asio(device: dict) -> bool:
        return hostapis[device["hostapi"]]["name"] == "ASIO"

    if spec is not None and spec.isdigit():
        return int(spec)

    wide = [(i, d) for i, d in devices if d["max_output_channels"] >= channels]
    fragment = (spec or "dante").lower()
    matches = [(i, d) for i, d in wide if fragment in d["name"].lower()]
    for candidates in ([m for m in matches if is_asio(m[1])], matches,
                       [w for w in wide if is_asio(w[1])] if spec is None else []):
        if candidates:
            return candidates[0][0]
    raise RuntimeError(
        f"No output device matching {spec or 'Dante (ASIO)'!r} with >= {channels} channels. "
        "Run with --list. Is Dante Virtual Soundcard in ASIO mode?"
    )


class AsioOutput:
    """One PortAudio output stream fed by a DriftBuffer (reopened on format change)."""

    def __init__(self, args: argparse.Namespace) -> None:
        self.args = args
        self.stream: sd.OutputStream | None = None
        self.buffer: DriftBuffer | None = None
        self.recorder: WavRecorder | None = None
        self.format: tuple[int, int] | None = None
        self.device_name = ""
        self.device_channels = 0

    def ensure(self, channels: int, sample_rate: int) -> None:
        if self.format == (channels, sample_rate) and self.stream is not None:
            self.buffer.reset()  # new client: start from an empty buffer
            return
        self.close()

        device = find_output_device(self.args.device, channels)
        info = sd.query_devices(device)
        self.device_name = info["name"]
        self.device_channels = int(info["max_output_channels"])

        extra = None
        first = self.args.first_channel - 1
        if first > 0 and hasattr(sd, "AsioSettings"):
            extra = sd.AsioSettings(channel_selectors=list(range(first, first + channels)))

        self.buffer = DriftBuffer(channels, sample_rate, self.args.target_ms)
        if self.args.record:
            self.recorder = WavRecorder(self.args.record, channels, sample_rate)

        def callback(outdata, _frames, _time, status):
            if status.output_underflow:
                self.buffer.underruns += 1
            self.buffer.read(outdata)
            if self.recorder is not None:
                self.recorder.push(outdata)

        self.stream = sd.OutputStream(
            device=device,
            channels=channels,
            samplerate=sample_rate,
            dtype="float32",
            latency="low",
            extra_settings=extra,
            callback=callback,
        )
        self.stream.start()
        self.format = (channels, sample_rate)
        print(f"[bridge] Output: {self.device_name} ({self.device_channels} ch), "
              f"{channels} ch @ {sample_rate} Hz from channel {self.args.first_channel}")

    def close(self) -> None:
        if self.stream is not None:
            self.stream.stop()
            self.stream.close()
            self.stream = None
        if self.recorder is not None:
            self.recorder.close()
            self.recorder = None
        self.format = None


# ─── WebSocket server ────────────────────────────────────────────────────────


async def send_json(websocket: ServerConnection, payload: dict) -> None:
    await websocket.send(json.dumps(payload))


async def stats_loop(websocket: ServerConnection, output: AsioOutput) -> None:
    while True:
        await asyncio.sleep(STATS_INTERVAL_SEC)
        buffer = output.buffer
        if buffer is None:
            continue
        stats = {
            "type": "stats",
            "bufferMs": round(buffer.fill() / output.format[1] * 1000, 1),
            "underruns": buffer.underruns,
            "driftPpm": round((buffer.ratio - 1.0) * 1e6),
        }
        print(f"[bridge] buffer {stats['bufferMs']} ms, drift {stats['driftPpm']} ppm, "
              f"underruns {stats['underruns']}")
        await send_json(websocket, stats)


def make_handler(output: AsioOutput):
    async def handler(websocket: ServerConnection) -> None:
        print(f"[bridge] Client connected ({websocket.request.headers.get('Origin')})")
        channels = 0
        stats_task: asyncio.Task | None = None
        try:
            async for message in websocket:
                if isinstance(message, str):
                    hello = json.loads(message)
                    if hello.get("type") != "hello":
                        continue
                    channels = int(hello["channels"])
                    try:
                        output.ensure(channels, int(hello["sampleRate"]))
                    except Exception as error:  # report device errors to the UI
                        print(f"[bridge] {error}")
                        await send_json(websocket, {"type": "error", "message": str(error)})
                        channels = 0
                        continue
                    await send_json(websocket, {
                        "type": "ready",
                        "device": output.device_name,
                        "deviceChannels": output.device_channels,
                        "channels": channels,
                        "sampleRate": output.format[1],
                    })
                    if stats_task is None:
                        stats_task = asyncio.create_task(stats_loop(websocket, output))
                elif channels and output.buffer is not None:
                    frames = np.frombuffer(message, dtype="<f4")
                    output.buffer.write(frames.reshape(-1, channels))
        finally:
            if stats_task is not None:
                stats_task.cancel()
            if output.buffer is not None:
                output.buffer.reset()  # play silence until the next client
            print("[bridge] Client disconnected")

    return handler


async def main_async(args: argparse.Namespace) -> None:
    output = AsioOutput(args)
    origins = args.allow_origin or DEFAULT_ORIGINS
    async with serve(make_handler(output), args.host, args.port, origins=origins,
                     max_size=None, compression=None) as server:
        print(f"[bridge] Listening on ws://{args.host}:{args.port} (origins: {', '.join(origins)})")
        print("[bridge] In the app: Settings -> Rendering -> Output = Local ASIO bridge. Ctrl+C to stop.")
        try:
            await server.serve_forever()
        finally:
            output.close()


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--list", action="store_true", help="list output devices and exit")
    parser.add_argument("--device", help="device index or name fragment (default: first Dante ASIO device)")
    parser.add_argument("--first-channel", type=int, default=1,
                        help="first device channel to write (1-based, ASIO only)")
    parser.add_argument("--target-ms", type=float, default=DEFAULT_TARGET_MS,
                        help="jitter-buffer latency in ms (raise if you hear dropouts)")
    parser.add_argument("--record", help="also record the stream to this 24-bit WAV file")
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--allow-origin", action="append",
                        help="allowed page origin (repeatable; default: soundisblue.com + localhost:3000)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    if args.list:
        list_devices()
        return
    try:
        asyncio.run(main_async(args))
    except KeyboardInterrupt:
        print("\n[bridge] Stopped")


if __name__ == "__main__":
    main()
