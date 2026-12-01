"""Adapter interfaces and the registry.

Import from here rather than from the individual modules.
"""

from app.adapters.base import (
    AdapterDescriptor,
    AudioRouter,
    BaseAdapter,
    STTAdapter,
    TranslationAdapter,
    TTSAdapter,
)
from app.adapters.registry import (
    AdapterAlreadyRegisteredError,
    AdapterNotFoundError,
    AdapterRegistry,
)

__all__ = [
    "AdapterAlreadyRegisteredError",
    "AdapterDescriptor",
    "AdapterNotFoundError",
    "AdapterRegistry",
    "AudioRouter",
    "BaseAdapter",
    "STTAdapter",
    "TTSAdapter",
    "TranslationAdapter",
]
