"""Live transcription pipeline.

Bridges the STT adapter's async stream to the WebSocket route: turns transcript
segments into wire events, translates finals, and persists them (with their
translation) when the client attached a session id.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator

from app.adapters.base import STTAdapter, TranslationAdapter
from app.db import repository
from app.domain.models import (
    AudioFrame,
    StreamEvent,
    TranscriptSegment,
    TranslationPayload,
    TranslationRequest,
    TranslationResult,
)


def _event(segment: TranscriptSegment) -> StreamEvent:
    return StreamEvent(
        type="final" if segment.is_final else "partial",
        segment_id=segment.id,
        text=segment.text,
        language=segment.language,
        start_ms=segment.start_ms,
        end_ms=segment.end_ms,
        confidence=segment.confidence,
    )


class LiveTranscriber:
    """Consume audio frames and emit ``StreamEvent`` objects."""

    def __init__(
        self,
        stt: STTAdapter,
        *,
        language: str | None = None,
        target_language: str | None = None,
        session_id: str | None = None,
        translator: TranslationAdapter | None = None,
        context_window: int = 3,
    ) -> None:
        self.stt = stt
        self.language = language
        self.target_language = target_language
        self.session_id = session_id
        self.translator = translator
        self.context_window = max(0, context_window)
        self._context: list[str] = []

    async def translate(self, segment: TranscriptSegment) -> TranslationPayload | None:
        if (
            self.translator is None
            or not self.target_language
            or self.target_language == "auto"
            or segment.language == self.target_language
        ):
            return None
        request = TranslationRequest(
            text=segment.text,
            source_language=segment.language or "auto",
            target_language=self.target_language,
            context=list(self._context[-self.context_window :]),
            segment_id=segment.id,
        )
        try:
            if not self.translator.is_loaded:
                await self.translator.load()
            result = await self.translator.translate(request)
        except Exception:  # noqa: BLE001 - translation must never kill the stream
            return None
        self._remember(segment.text)
        return TranslationPayload(
            target_language=result.target_language,
            text=result.translated_text,
            engine=result.engine,
            latency_ms=result.latency_ms,
        )

    def _remember(self, text: str) -> None:
        if self.context_window <= 0:
            return
        self._context.append(text)
        if len(self._context) > self.context_window:
            del self._context[: -self.context_window]

    def _persist(self, segment: TranscriptSegment, translation: TranslationResult | None) -> None:
        if not self.session_id:
            return
        repository.add_segment(
            self.session_id,
            text=segment.text,
            language=segment.language,
            start_ms=segment.start_ms,
            end_ms=segment.end_ms,
            speaker=segment.speaker,
            confidence=segment.confidence,
            translation=translation,
        )

    async def run(self, frames: AsyncIterator[AudioFrame]) -> AsyncIterator[StreamEvent]:
        """Yield ``partial`` then ``final`` events for the whole audio stream."""
        async for segment in self.stt.stream(frames, language=self.language):
            event = _event(segment)
            if segment.is_final:
                payload = await self.translate(segment)
                event.translation = payload
                translation_result = (
                    TranslationResult(
                        segment_id=segment.id,
                        source_language=segment.language,
                        target_language=payload.target_language,
                        source_text=segment.text,
                        translated_text=payload.text,
                        latency_ms=payload.latency_ms,
                        engine=payload.engine,
                    )
                    if payload is not None
                    else None
                )
                await asyncio.to_thread(self._persist, segment, translation_result)
            yield event


__all__ = ["LiveTranscriber"]
