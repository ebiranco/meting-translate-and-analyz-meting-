"""WASAPI audio router.

Captures microphone and system audio on Windows 10 through ``sounddevice``
(PortAudio / WASAPI shared mode) and tracks the routes that forward audio to a
speaker, a virtual cable or an in-process buffer.

Two invariants matter for correctness:

* **No feedback loops.** Playing TTS to the physical speakers while capturing
  "system" audio from the very same output endpoint re-captures our own voice,
  producing an endless transcribe -> translate -> speak loop. ``start_route``
  rejects that combination with ``ValueError`` and a message that tells the
  operator how to fix the routing.
* **Graceful degradation.** ``load()`` never raises when ``sounddevice`` is not
  installed: the router reports ``available=False`` and a human-readable
  ``detail`` so ``/api/v1/health`` can mark this capability as degraded while
  the rest of the app keeps working.

The router itself does not open PortAudio streams yet. It is the bookkeeping
layer the pipeline drives; ``pump()`` is a pass-through tap so STT and level
meters can observe frames without buffering or mutating them.
"""

from __future__ import annotations

from collections.abc import AsyncIterator, Callable, Mapping
from typing import Any

from app.adapters.base import AdapterDescriptor, AdapterUnavailableError, AudioRouter
from app.core.config import Settings
from app.domain.models import (
    AudioDevicesResponse,
    AudioFrame,
    AudioRoute,
    DeviceInfo,
    DeviceKind,
    ProviderLocation,
    VoiceMeeterDevice,
    VoiceMeeterStatus,
)

WASAPI_DESCRIPTOR = AdapterDescriptor(
    id="wasapi",
    name="WASAPI audio router",
    location=ProviderLocation.LOCAL,
    cpu_capable=True,
)

#: Substrings (case-insensitive) that identify a loopback capture endpoint.
LOOPBACK_MARKERS = ("stereo mix", "cable output", "loopback", "what u hear")

#: Substrings (case-insensitive) that identify a VoiceMeeter / VB-Audio endpoint.
VOICEMEETER_MARKERS = ("voicemeeter", "vb-audio", "vb audio")

#: Substrings that identify a Bluetooth Hands-Free (HFP) endpoint.
HANDS_FREE_MARKERS = ("hands-free", "hands free", "bthhfenum", "hfp")

#: Injectable device source: returns one mapping per endpoint.
DeviceProvider = Callable[[], list[Mapping[str, Any]]]

_DEFAULT_FRAME_SAMPLE_RATE = 16_000


def _as_int(value: Any, default: int, *, minimum: int, maximum: int) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    if number <= 0:  # missing/placeholder metadata, not a clamp target
        return default
    return min(max(number, minimum), maximum)


def _clean_name(name: str) -> str:
    """Collapse CR/LF and repeated whitespace from Windows endpoint names."""
    return " ".join(str(name).replace("\r", " ").replace("\n", " ").split())


def _normalise_name(name: str) -> str:
    return _clean_name(name).casefold()


def _same_device_name(left: str, right: str) -> bool:
    """Match duplicate host-API entries, including MME's truncated names."""
    if left == right:
        return True
    shorter, longer = sorted((left, right), key=len)
    return len(shorter) >= 16 and longer.startswith(shorter)


def _dedupe_devices(devices: list[DeviceInfo]) -> list[DeviceInfo]:
    """Collapse one physical endpoint exposed through MME/DirectSound/WASAPI.

    Preference order: OS default, 48 kHz (the pipeline's target), then the
    endpoint with more channels. This keeps the picker and the VoiceMeeter
    status readable on machines that enumerate every host API.
    """
    unique: list[DeviceInfo] = []
    for device in devices:
        key = _normalise_name(device.name)
        match_index = next(
            (
                index
                for index, existing in enumerate(unique)
                if _same_device_name(_normalise_name(existing.name), key)
            ),
            None,
        )
        if match_index is None:
            unique.append(device)
            continue

        match = unique[match_index]
        prefer_new_rate = device.sample_rate == 48_000 and match.sample_rate != 48_000
        unique[match_index] = match.model_copy(
            update={
                "id": device.id if prefer_new_rate else match.id,
                "name": device.name if len(device.name) > len(match.name) else match.name,
                "channels": max(match.channels, device.channels),
                "sample_rate": (
                    48_000
                    if (prefer_new_rate or match.sample_rate == 48_000)
                    else device.sample_rate
                ),
                "is_default": match.is_default or device.is_default,
                "is_loopback": match.is_loopback or device.is_loopback,
            }
        )
    return unique


def _hardware_signature(name: str) -> str:
    """Return the trailing ``(hardware)`` label of an endpoint name, if any.

    ``"Speakers (Realtek(R) Audio)"`` and ``"Stereo Mix (Realtek(R) Audio)"``
    describe the same physical adapter; the trailing label is what identifies
    the endpoint family, independent of the render/capture role prefix.
    """
    start = name.rfind("(")
    end = name.rfind(")")
    if start < 0 or end <= start:
        return ""
    return _normalise_name(name[start + 1 : end])


def _same_endpoint(left: str, right: str) -> bool:
    if not left.strip() or not right.strip():
        return False
    if _normalise_name(left) == _normalise_name(right):
        return True
    left_signature = _hardware_signature(left)
    right_signature = _hardware_signature(right)
    return bool(left_signature) and left_signature == right_signature


def _looks_like_loopback(name: str) -> bool:
    lowered = name.casefold()
    return any(marker in lowered for marker in LOOPBACK_MARKERS)


class WasapiAudioRouter(AudioRouter):
    """Device discovery and route bookkeeping for Windows WASAPI endpoints."""

    def __init__(
        self,
        settings: Settings | None = None,
        device_provider: DeviceProvider | None = None,
    ) -> None:
        super().__init__(WASAPI_DESCRIPTOR)
        self._settings = settings
        self._device_provider = device_provider
        self._sounddevice: Any | None = None
        self._routes: dict[str, AudioRoute] = {}
        #: Whether a working device backend exists (PortAudio or an injected provider).
        self.available = False
        #: Human-readable reason when ``available`` is False (or degraded).
        self.detail: str | None = None

    # --- lifecycle ---------------------------------------------------------

    async def load(self) -> None:
        """Attach the device backend. Missing ``sounddevice`` degrades, never raises."""
        if self.is_loaded:
            return

        if self._device_provider is not None:
            # Tests and alternate backends supply the device list directly.
            self._sounddevice = None
            self.available = True
            self.detail = None
            await super().load()
            return

        try:
            import sounddevice as sounddevice  # noqa: PLC0415 - heavy, lazy by design
        except ImportError:
            self._sounddevice = None
            self.available = False
            self.detail = "sounddevice not installed"
        except Exception as exc:  # PortAudio DLL failure must not kill startup.
            self._sounddevice = None
            self.available = False
            self.detail = f"sounddevice unavailable: {exc}"
        else:
            self._sounddevice = sounddevice
            try:
                sounddevice.query_devices()
            except Exception as exc:
                self.available = False
                self.detail = f"WASAPI device enumeration failed: {exc}"
            else:
                self.available = True
                self.detail = None
        await super().load()

    async def unload(self) -> None:
        """Stop every tracked route. Safe before ``load()`` and when called twice."""
        self._routes.clear()
        await super().unload()

    # --- devices -----------------------------------------------------------

    async def list_inputs(self) -> list[str]:
        return [device.name for device in (await self.devices()).inputs]

    async def list_outputs(self) -> list[str]:
        return [device.name for device in (await self.devices()).outputs]

    async def devices(self) -> AudioDevicesResponse:
        """Split raw endpoints into inputs, outputs and loopback captures."""
        raw = self._raw_devices()
        inputs: list[DeviceInfo] = []
        outputs: list[DeviceInfo] = []
        loopback: list[DeviceInfo] = []

        for entry in raw:
            name = _clean_name(entry.get("name") or "")
            if not name:
                continue
            is_loopback = bool(entry.get("is_loopback")) or _looks_like_loopback(name)
            kind = str(entry.get("kind") or "input").strip().casefold()
            if kind not in {"input", "output"}:
                kind = "input"
            device = DeviceInfo(
                id=str(entry.get("id") or name),
                name=name,
                kind=DeviceKind.LOOPBACK if is_loopback else DeviceKind(kind),
                channels=_as_int(entry.get("channels"), 1, minimum=1, maximum=64),
                sample_rate=_as_int(
                    entry.get("samplerate"),
                    _DEFAULT_FRAME_SAMPLE_RATE,
                    minimum=8_000,
                    maximum=192_000,
                ),
                is_default=bool(entry.get("is_default")),
                is_loopback=is_loopback,
            )
            if is_loopback:
                loopback.append(device)
            elif device.kind is DeviceKind.INPUT:
                inputs.append(device)
            else:
                outputs.append(device)

        return AudioDevicesResponse(
            inputs=_dedupe_devices(inputs),
            outputs=_dedupe_devices(outputs),
            loopback=_dedupe_devices(loopback),
            available=self.available,
            detail=self.detail,
        )

    async def voicemeeter_status(self) -> VoiceMeeterStatus:
        """Report whether VoiceMeeter / VB-Audio endpoints are present.

        The endpoint metadata is enough to confirm detection and the endpoint
        sample rate. It cannot tell whether the Windows Hands-Free profile is
        disabled, so that field remains ``None`` and the guide is authoritative.
        """
        response = await self.devices()
        endpoints = [*response.inputs, *response.outputs, *response.loopback]
        matches = [
            device
            for device in endpoints
            if any(marker in device.name.casefold() for marker in VOICEMEETER_MARKERS)
        ]
        hands_free = sorted(
            {
                device.name
                for device in endpoints
                if any(marker in device.name.casefold() for marker in HANDS_FREE_MARKERS)
            }
        )

        if not matches:
            detail = response.detail or (
                "VoiceMeeter / VB-Audio virtual endpoints were not detected. "
                "Install VoiceMeeter Banana and reboot, then check again."
            )
            return VoiceMeeterStatus(
                detected=False,
                detail=detail,
                hands_free_disabled=False if hands_free else None,
                hands_free_devices=hands_free,
            )

        joined = " ".join(device.name.casefold() for device in matches)
        if "banana" in joined:
            driver = "Voicemeeter Banana"
        elif "potato" in joined:
            driver = "Voicemeeter Potato"
        elif "voicemeeter" in joined:
            driver = "Voicemeeter"
        else:
            driver = "VB-Audio Virtual Cable"

        rates = [device.sample_rate for device in matches if device.sample_rate > 0]
        sample_rate = 48_000 if 48_000 in rates else (max(rates) if rates else None)
        locked = bool(rates) and all(rate == 48_000 for rate in rates)

        return VoiceMeeterStatus(
            detected=True,
            driver=driver,
            devices=[
                VoiceMeeterDevice(
                    name=device.name,
                    kind=device.kind,
                    sample_rate=device.sample_rate,
                    is_loopback=device.is_loopback,
                )
                for device in matches
            ],
            sample_rate=sample_rate,
            sample_rate_locked=locked,
            target_sample_rate=48_000,
            hands_free_disabled=False if hands_free else None,
            hands_free_devices=hands_free,
            detail=(
                f"Detected {len(matches)} virtual endpoint(s) at "
                f"{'48 kHz' if locked else 'mixed sample rates'}. "
                "Keep every VoiceMeeter endpoint at 48 kHz for AirPods."
            ),
        )

    # --- routing -----------------------------------------------------------

    async def start_route(self, route: AudioRoute) -> None:
        """Track a route, refusing the system-capture -> speaker feedback loop."""
        if not self.available:
            raise AdapterUnavailableError(self.detail or "WASAPI audio router is not available")
        self._guard_feedback(route)
        self._routes[route.id] = route

    async def stop_route(self, route_id: str) -> None:
        """Forget a route. Unknown ids are ignored so shutdown is always safe."""
        self._routes.pop(route_id, None)

    async def pump(self, frames: AsyncIterator[AudioFrame]) -> AsyncIterator[AudioFrame]:
        """Pass frames through unchanged: no buffering, no copies, no reordering."""
        async for frame in frames:
            yield frame

    @property
    def routes(self) -> dict[str, AudioRoute]:
        """Snapshot of the active routes keyed by route id."""
        return dict(self._routes)

    # --- internals ---------------------------------------------------------

    def _guard_feedback(self, route: AudioRoute) -> None:
        """Reject ``system`` capture into the speaker endpoint that feeds it.

        Capturing system audio means recording everything the speaker render
        endpoint plays. Sending the translated voice back to that same endpoint
        would re-capture our own TTS output forever. Playing to a different
        output device, a virtual cable or an in-memory buffer is always fine.
        """
        if route.source != "system" or route.sink != "speaker":
            return

        output_device = self._settings.audio_output_device if self._settings else None
        loopback_device = self._settings.audio_loopback_device if self._settings else None
        if not output_device or not loopback_device:
            return
        if not _same_endpoint(output_device, loopback_device):
            return

        raise ValueError(
            f"route {route.id!r} would create an audio feedback loop: sink='speaker' "
            f"plays into {output_device!r}, which is the same endpoint that "
            f"source='system' captures through {loopback_device!r}. "
            "Route the translated voice to 'virtual-cable' or 'buffer', or select a "
            "different output device."
        )

    def _raw_devices(self) -> list[Mapping[str, Any]]:
        if self._device_provider is not None:
            try:
                return list(self._device_provider())
            except Exception as exc:  # a flaky provider must not break the UI
                self.detail = f"device enumeration failed: {exc}"
                return []
        if self._sounddevice is None or not self.available:
            return []
        try:
            raw = self._sounddevice.query_devices()
            default_input, default_output = self._sounddevice.default.device
        except Exception as exc:
            self.detail = f"WASAPI device enumeration failed: {exc}"
            return []

        devices: list[Mapping[str, Any]] = []
        for index, entry in enumerate(raw):
            channels_in = int(entry.get("max_input_channels") or 0)
            channels_out = int(entry.get("max_output_channels") or 0)
            devices.append(
                {
                    "id": str(index),
                    "name": str(entry.get("name") or f"Device {index}"),
                    "kind": "input" if channels_in >= channels_out else "output",
                    "channels": max(channels_in, channels_out, 1),
                    "samplerate": int(entry.get("default_samplerate") or 0),
                    "is_default": index in {default_input, default_output},
                    "is_loopback": False,
                }
            )
        return devices
