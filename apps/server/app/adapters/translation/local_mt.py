"""Offline phrase-table machine translation plus an opt-in cloud translator.

The local adapter is deliberately a *phrase and word table*, not a neural model:
it needs no weights, no download and no GPU, and it returns the exact same
output for the same input on every machine. That makes it a safe default for
the CPU-only target machine and a reliable fallback for the cloud adapter.

Behaviour contract
------------------
* Supported languages: ``de``, ``en``, ``es``, ``fr``, ``it``, ``pt``.
* Longest-match substitution over the phrase table (up to five source tokens).
  Unknown tokens are copied through unchanged, so an unsupported language pair
  or a sentence with no known terms returns the source text untouched.
* ``"auto"`` (or an empty tag) is resolved to ``en``.
* Region subtags are ignored: ``pt-BR`` -> ``pt``.
* Leading and trailing punctuation of each matched span is preserved and the
  replacement is capitalised when the span starts a sentence.
* Whitespace inside the utterance is normalised to single spaces.

``CloudMtAdapter`` posts a small JSON document to a remote MT endpoint and
falls back to the local adapter on *any* failure. API keys are never logged and
never appear in error messages.
"""

from __future__ import annotations

import logging
import re
import time
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any, Protocol

from app.adapters.base import (
    AdapterDescriptor,
    AdapterUnavailableError,
    TranslationAdapter,
)
from app.core.config import Settings, get_settings
from app.domain.models import ProviderLocation, TranslationRequest, TranslationResult

logger = logging.getLogger(__name__)

SUPPORTED_LANGUAGES: tuple[str, ...] = ("de", "en", "es", "fr", "it", "pt")
"""BCP-47 primary subtags the local table can translate."""

_MAX_SPAN_LIMIT = 5
"""Longest phrase (in source tokens) the table can match in one step."""


# --- Phrase / word table ---------------------------------------------------
# Each entry is (concept, {language: surface form}). Both full sentences and
# single words live in the same table: the longest match wins at runtime, so
# "good morning" is never translated word by word.
_CONCEPTS: tuple[tuple[str, dict[str, str]], ...] = (
    # Greetings and courtesy -------------------------------------------------
    (
        "greeting.morning",
        {
            "en": "good morning",
            "pt": "bom dia",
            "es": "buenos días",
            "fr": "bonjour",
            "de": "guten morgen",
            "it": "buongiorno",
        },
    ),
    (
        "greeting.afternoon",
        {
            "en": "good afternoon",
            "pt": "boa tarde",
            "es": "buenas tardes",
            "fr": "bon après-midi",
            "de": "guten tag",
            "it": "buon pomeriggio",
        },
    ),
    (
        "greeting.hello",
        {
            "en": "hello",
            "pt": "olá",
            "es": "hola",
            "fr": "salut",
            "de": "hallo",
            "it": "ciao",
        },
    ),
    (
        "greeting.goodbye",
        {
            "en": "goodbye",
            "pt": "adeus",
            "es": "adiós",
            "fr": "au revoir",
            "de": "auf wiedersehen",
            "it": "arrivederci",
        },
    ),
    (
        "courtesy.thanks",
        {
            "en": "thank you",
            "pt": "obrigado",
            "es": "gracias",
            "fr": "merci",
            "de": "danke",
            "it": "grazie",
        },
    ),
    (
        "courtesy.welcome",
        {
            "en": "you're welcome",
            "pt": "de nada",
            "es": "de nada",
            "fr": "de rien",
            "de": "bitte schön",
            "it": "prego",
        },
    ),
    (
        "courtesy.excuse",
        {
            "en": "excuse me",
            "pt": "com licença",
            "es": "disculpe",
            "fr": "excusez-moi",
            "de": "entschuldigung",
            "it": "mi scusi",
        },
    ),
    (
        "courtesy.sorry",
        {
            "en": "sorry",
            "pt": "desculpe",
            "es": "lo siento",
            "fr": "désolé",
            "de": "entschuldigung",
            "it": "scusa",
        },
    ),
    (
        "courtesy.please",
        {
            "en": "please",
            "pt": "por favor",
            "es": "por favor",
            "fr": "s'il vous plaît",
            "de": "bitte",
            "it": "per favore",
        },
    ),
    (
        "courtesy.yes",
        {"en": "yes", "pt": "sim", "es": "sí", "fr": "oui", "de": "ja", "it": "sì"},
    ),
    (
        "courtesy.no",
        {"en": "no", "pt": "não", "es": "no", "fr": "non", "de": "nein", "it": "no"},
    ),
    # Meeting phrases --------------------------------------------------------
    (
        "meeting.how_are_you",
        {
            "en": "how are you",
            "pt": "como você está",
            "es": "cómo estás",
            "fr": "comment allez-vous",
            "de": "wie geht es ihnen",
            "it": "come stai",
        },
    ),
    (
        "meeting.start",
        {
            "en": "let's start the meeting",
            "pt": "vamos começar a reunião",
            "es": "empecemos la reunión",
            "fr": "commençons la réunion",
            "de": "beginnen wir die besprechung",
            "it": "iniziamo la riunione",
        },
    ),
    (
        "meeting.notes",
        {
            "en": "meeting notes",
            "pt": "notas da reunião",
            "es": "notas de la reunión",
            "fr": "notes de réunion",
            "de": "besprechungsnotizen",
            "it": "note della riunione",
        },
    ),
    (
        "meeting.action_item",
        {
            "en": "action item",
            "pt": "item de ação",
            "es": "tarea pendiente",
            "fr": "point d'action",
            "de": "aufgabe",
            "it": "punto d'azione",
        },
    ),
    (
        "meeting.next_steps",
        {
            "en": "next steps",
            "pt": "próximos passos",
            "es": "próximos pasos",
            "fr": "prochaines étapes",
            "de": "nächste schritte",
            "it": "prossimi passi",
        },
    ),
    (
        "meeting.see_you_later",
        {
            "en": "see you later",
            "pt": "até logo",
            "es": "hasta luego",
            "fr": "à bientôt",
            "de": "bis später",
            "it": "a dopo",
        },
    ),
    (
        "meeting.see_you_tomorrow",
        {
            "en": "see you tomorrow",
            "pt": "até amanhã",
            "es": "hasta mañana",
            "fr": "à demain",
            "de": "bis morgen",
            "it": "a domani",
        },
    ),
    (
        "meeting.understand_not",
        {
            "en": "i don't understand",
            "pt": "não entendo",
            "es": "no entiendo",
            "fr": "je ne comprends pas",
            "de": "ich verstehe nicht",
            "it": "non capisco",
        },
    ),
    (
        "meeting.repeat",
        {
            "en": "can you repeat that",
            "pt": "pode repetir",
            "es": "puedes repetirlo",
            "fr": "pouvez-vous répéter",
            "de": "können sie das wiederholen",
            "it": "puoi ripetere",
        },
    ),
    # Meeting vocabulary ----------------------------------------------------
    (
        "term.meeting",
        {
            "en": "meeting",
            "pt": "reunião",
            "es": "reunión",
            "fr": "réunion",
            "de": "besprechung",
            "it": "riunione",
        },
    ),
    (
        "term.project",
        {
            "en": "project",
            "pt": "projeto",
            "es": "proyecto",
            "fr": "projet",
            "de": "projekt",
            "it": "progetto",
        },
    ),
    (
        "term.deadline",
        {
            "en": "deadline",
            "pt": "prazo",
            "es": "fecha límite",
            "fr": "date limite",
            "de": "frist",
            "it": "scadenza",
        },
    ),
    (
        "term.budget",
        {
            "en": "budget",
            "pt": "orçamento",
            "es": "presupuesto",
            "fr": "budget",
            "de": "budget",
            "it": "budget",
        },
    ),
    (
        "term.team",
        {
            "en": "team",
            "pt": "equipe",
            "es": "equipo",
            "fr": "équipe",
            "de": "team",
            "it": "squadra",
        },
    ),
    (
        "term.client",
        {
            "en": "client",
            "pt": "cliente",
            "es": "cliente",
            "fr": "client",
            "de": "kunde",
            "it": "cliente",
        },
    ),
    (
        "term.report",
        {
            "en": "report",
            "pt": "relatório",
            "es": "informe",
            "fr": "rapport",
            "de": "bericht",
            "it": "rapporto",
        },
    ),
    (
        "term.question",
        {
            "en": "question",
            "pt": "pergunta",
            "es": "pregunta",
            "fr": "question",
            "de": "frage",
            "it": "domanda",
        },
    ),
    (
        "term.answer",
        {
            "en": "answer",
            "pt": "resposta",
            "es": "respuesta",
            "fr": "réponse",
            "de": "antwort",
            "it": "risposta",
        },
    ),
    (
        "term.today",
        {
            "en": "today",
            "pt": "hoje",
            "es": "hoy",
            "fr": "aujourd'hui",
            "de": "heute",
            "it": "oggi",
        },
    ),
    (
        "term.tomorrow",
        {
            "en": "tomorrow",
            "pt": "amanhã",
            "es": "mañana",
            "fr": "demain",
            "de": "morgen",
            "it": "domani",
        },
    ),
    (
        "term.yesterday",
        {
            "en": "yesterday",
            "pt": "ontem",
            "es": "ayer",
            "fr": "hier",
            "de": "gestern",
            "it": "ieri",
        },
    ),
    (
        "term.week",
        {
            "en": "week",
            "pt": "semana",
            "es": "semana",
            "fr": "semaine",
            "de": "woche",
            "it": "settimana",
        },
    ),
    (
        "term.work",
        {
            "en": "work",
            "pt": "trabalho",
            "es": "trabajo",
            "fr": "travail",
            "de": "arbeit",
            "it": "lavoro",
        },
    ),
    (
        "term.time",
        {"en": "time", "pt": "tempo", "es": "tiempo", "fr": "temps", "de": "zeit", "it": "tempo"},
    ),
    (
        "term.problem",
        {
            "en": "problem",
            "pt": "problema",
            "es": "problema",
            "fr": "problème",
            "de": "problem",
            "it": "problema",
        },
    ),
    (
        "term.good",
        {"en": "good", "pt": "bom", "es": "bueno", "fr": "bon", "de": "gut", "it": "buono"},
    ),
    (
        "term.now",
        {
            "en": "now",
            "pt": "agora",
            "es": "ahora",
            "fr": "maintenant",
            "de": "jetzt",
            "it": "adesso",
        },
    ),
    (
        "term.later",
        {
            "en": "later",
            "pt": "depois",
            "es": "luego",
            "fr": "plus tard",
            "de": "später",
            "it": "dopo",
        },
    ),
)


# --- Tokenisation ----------------------------------------------------------

_TOKEN_RE = re.compile(r"\S+")
_TOKEN_PARTS_RE = re.compile(
    r"^(?P<prefix>[¿¡\"'«(\[]*)(?P<core>.*?)(?P<suffix>[.,!?;:…\"'»)\]]*)$",
    re.DOTALL,
)


@dataclass(frozen=True, slots=True)
class _Token:
    """One whitespace-delimited token split into punctuation and core."""

    raw: str
    prefix: str
    core: str
    suffix: str


def _tokenize(text: str) -> list[_Token]:
    tokens: list[_Token] = []
    for raw in _TOKEN_RE.findall(text):
        parts = _TOKEN_PARTS_RE.match(raw)
        if parts is None:  # pragma: no cover - the regex matches empty strings
            tokens.append(_Token(raw=raw, prefix="", core=raw.casefold(), suffix=""))
            continue
        core = _normalise(parts.group("core"))
        tokens.append(
            _Token(
                raw=raw,
                prefix=parts.group("prefix"),
                core=core,
                suffix=parts.group("suffix"),
            )
        )
    return tokens


def _normalise(word: str) -> str:
    """Casefold a token core so lookups ignore case and curly apostrophes."""
    return word.casefold().replace("\u2019", "'").strip()


def _key(text: str) -> tuple[str, ...]:
    """Normalised lookup key for a table phrase; punctuation tokens are dropped."""
    return tuple(token.core for token in _tokenize(text) if token.core)


def _ends_sentence(text: str, current: bool) -> bool:
    stripped = text.rstrip()
    if not stripped:
        return current
    return stripped[-1] in ".!?"


def _apply_case(replacement: str, *, sentence_start: bool) -> str:
    if sentence_start and replacement:
        return replacement[0].upper() + replacement[1:]
    return replacement


# --- Indices ---------------------------------------------------------------

_INDEX: dict[tuple[str, str], dict[tuple[str, ...], str]] = {}
_MAX_SPAN: dict[tuple[str, str], int] = {}
_SOURCE_TERMS: dict[str, frozenset[str]] = {}

for _language in SUPPORTED_LANGUAGES:
    _SOURCE_TERMS[_language] = frozenset(
        key[0]
        for _concept, _forms in _CONCEPTS
        if _language in _forms
        for key in (_key(_forms[_language]),)
        if len(key) == 1
    )

for _source in SUPPORTED_LANGUAGES:
    for _target in SUPPORTED_LANGUAGES:
        if _source == _target:
            continue
        _pair: dict[tuple[str, ...], str] = {}
        for _concept, _forms in _CONCEPTS:
            if _source not in _forms or _target not in _forms:
                continue
            _pair[_key(_forms[_source])] = _forms[_target].casefold()
        _INDEX[(_source, _target)] = _pair
        _MAX_SPAN[(_source, _target)] = min(
            _MAX_SPAN_LIMIT, max((len(key) for key in _pair), default=1)
        )

# --- Language tags ---------------------------------------------------------


def normalize_language(tag: str | None) -> str:
    """Return the lower-case primary subtag of a BCP-47 style tag."""
    if not tag:
        return ""
    return tag.strip().lower().replace("_", "-").split("-", 1)[0]


def resolve_language(tag: str | None) -> str:
    """Resolve ``"auto"``/empty tags to English, as documented in the module docstring."""
    primary = normalize_language(tag)
    if not primary or primary == "auto":
        return "en"
    return primary


# --- Local adapter ---------------------------------------------------------

TranslateFn = Callable[[str, str, str], str]


class LocalMtAdapter(TranslationAdapter):
    """Deterministic offline translator backed by a phrase and word table.

    ``translate_fn(text, source, target) -> str`` replaces the table when given,
    which lets callers plug in a real MT engine behind the same adapter without
    changing the pipeline.

    ``request.context`` is *not* used to alter the output. Only the last
    ``settings.translation_max_context`` items are read, and they are reduced to
    known source-language terms exposed through :attr:`last_context_hint` - a
    documented hook for a future disambiguation step.
    """

    def __init__(
        self,
        settings: Settings | None = None,
        translate_fn: TranslateFn | None = None,
    ) -> None:
        super().__init__(
            AdapterDescriptor(
                id="local-mt",
                name="Local phrase MT",
                location=ProviderLocation.LOCAL,
                languages=list(SUPPORTED_LANGUAGES),
            )
        )
        self._settings = settings if settings is not None else get_settings()
        self._translate_fn = translate_fn
        self.last_context_hint: list[str] = []

    # -- lifecycle ----------------------------------------------------------
    async def load(self) -> None:
        """No resources to allocate; kept for the common adapter lifecycle."""
        self._loaded = True

    async def unload(self) -> None:
        """Release nothing; safe to call twice or before :meth:`load`."""
        self._loaded = False
        self.last_context_hint = []

    # -- configuration ------------------------------------------------------
    @property
    def max_context(self) -> int:
        value = getattr(self._settings, "translation_max_context", 0)
        try:
            return max(0, int(value))
        except (TypeError, ValueError):  # pragma: no cover - defensive
            return 0

    # -- translation --------------------------------------------------------
    async def translate(self, request: TranslationRequest) -> TranslationResult:
        started = time.perf_counter()
        source = resolve_language(request.source_language)
        target = resolve_language(request.target_language)
        self.last_context_hint = self._collect_context_hint(request.context, source)

        if self._translate_fn is not None:
            translated = self._translate_fn(request.text, source, target)
        else:
            translated = self.translate_text(request.text, source, target)

        return TranslationResult(
            segment_id=request.segment_id,
            source_language=source,
            target_language=target,
            source_text=request.text,
            translated_text=translated,
            latency_ms=(time.perf_counter() - started) * 1000.0,
            engine="local-mt",
        )

    async def translate_batch(self, requests: list[TranslationRequest]) -> list[TranslationResult]:
        """Translate in order; the table is stateless so this is a simple loop."""
        return [await self.translate(request) for request in requests]

    def translate_text(self, text: str, source: str, target: str) -> str:
        """Longest-match table substitution; unmatched text passes through."""
        if not text.strip() or source == target:
            return text
        index = _INDEX.get((source, target))
        if not index:
            return text

        tokens = _tokenize(text)
        max_span = max(1, _MAX_SPAN.get((source, target), 1))
        rendered: list[str] = []
        sentence_start = True
        position = 0

        while position < len(tokens):
            token = tokens[position]
            if not token.core:
                rendered.append(token.raw)
                position += 1
                continue

            match: tuple[str, int] | None = None
            span = min(max_span, len(tokens) - position)
            while span > 1:
                key = tuple(item.core for item in tokens[position : position + span])
                if all(key):
                    replacement = index.get(key)
                    if replacement is not None:
                        match = (replacement, span)
                        break
                span -= 1
            if match is None:
                replacement = index.get((token.core,))
                if replacement is not None:
                    match = (replacement, 1)

            if match is None:
                rendered.append(token.raw)
                sentence_start = _ends_sentence(token.raw, sentence_start)
                position += 1
                continue

            replacement, length = match
            last = tokens[position + length - 1]
            phrase = _apply_case(replacement, sentence_start=sentence_start)
            rendered.append(f"{token.prefix}{phrase}{last.suffix}")
            sentence_start = _ends_sentence(last.suffix, sentence_start)
            position += length

        return " ".join(rendered)

    # -- context ------------------------------------------------------------
    def _collect_context_hint(self, context: Sequence[str], source: str) -> list[str]:
        """Reduce the context window to known source terms; never affects output."""
        if self.max_context <= 0 or not context:
            return []
        window = list(context)[-self.max_context :]
        vocabulary = _SOURCE_TERMS.get(source, frozenset())
        hint: list[str] = []
        seen: set[str] = set()
        for item in window:
            for token in _tokenize(item):
                if token.core and token.core in vocabulary and token.core not in seen:
                    seen.add(token.core)
                    hint.append(token.core)
        return hint


# --- Cloud adapter ---------------------------------------------------------


class _HttpResponse(Protocol):
    def raise_for_status(self) -> None:
        """Raise when the response carries an error status."""

    def json(self) -> Any:
        """Decode the JSON body."""


class _HttpClient(Protocol):
    async def post(
        self,
        url: str,
        *,
        json: dict[str, Any],
        headers: dict[str, str],
        timeout: float,  # noqa: ASYNC109 - mirrors httpx's per-request timeout kwarg
    ) -> _HttpResponse:
        """POST a JSON document and return the response."""


ClientFactory = Callable[[], _HttpClient]
"""Builds an HTTP client. Tests inject a fake with an async ``post`` method."""


class CloudMtAdapter(TranslationAdapter):
    """Opt-in remote translator that always degrades to :class:`LocalMtAdapter`.

    The cloud path is only usable when both a base URL and an API key are
    configured - :meth:`load` raises :class:`AdapterUnavailableError` otherwise so
    the registry can report the capability as degraded without blocking startup.

    Every request is a single JSON POST of ``{text, source, target, model}`` with
    the key in the ``Authorization`` header. The key is never logged and never
    included in an exception message. Any failure (missing client library,
    timeout, HTTP error, malformed body) falls back to the local adapter with
    engine ``"local-mt-fallback"``.

    ``client_factory`` may be supplied to inject a client; when it is, the
    adapter does not close it because the caller owns its lifetime.
    """

    def __init__(
        self,
        local: LocalMtAdapter,
        base_url: str | None = None,
        api_key: str | None = None,
        model: str = "voxlink-mt",
        timeout: float = 20.0,
        client_factory: ClientFactory | None = None,
    ) -> None:
        super().__init__(
            AdapterDescriptor(
                id="cloud-mt",
                name="Cloud MT",
                location=ProviderLocation.CLOUD,
                languages=list(SUPPORTED_LANGUAGES),
            )
        )
        self.local = local
        self._base_url = (base_url or "").strip().rstrip("/") or None
        self._api_key = (api_key or "").strip() or None
        self._model = model
        self._timeout = float(timeout)
        self._client_factory = client_factory

    # -- lifecycle ----------------------------------------------------------
    @property
    def is_configured(self) -> bool:
        return self._base_url is not None and self._api_key is not None

    async def load(self) -> None:
        """Validate credentials. Raises when the cloud path is not configured."""
        if not self.is_configured:
            raise AdapterUnavailableError(
                "cloud translation requires both a base URL and an API key"
            )
        self._loaded = True

    async def unload(self) -> None:
        """Mark unloaded; clients are per-request so there is nothing to close."""
        self._loaded = False

    # -- translation --------------------------------------------------------
    async def translate(self, request: TranslationRequest) -> TranslationResult:
        started = time.perf_counter()
        source = resolve_language(request.source_language)
        target = resolve_language(request.target_language)

        try:
            translated = await self._request_remote(request.text, source, target)
        except Exception as exc:  # noqa: BLE001 - any failure must degrade, not crash
            logger.warning(
                "cloud translation failed (%s); falling back to local MT",
                type(exc).__name__,
            )
            result = await self.local.translate(request)
            return result.model_copy(
                update={
                    "engine": "local-mt-fallback",
                    "latency_ms": (time.perf_counter() - started) * 1000.0,
                }
            )

        return TranslationResult(
            segment_id=request.segment_id,
            source_language=source,
            target_language=target,
            source_text=request.text,
            translated_text=translated,
            latency_ms=(time.perf_counter() - started) * 1000.0,
            engine="cloud-mt",
        )

    async def translate_batch(self, requests: list[TranslationRequest]) -> list[TranslationResult]:
        """Translate one request at a time so a single failure only degrades itself."""
        return [await self.translate(request) for request in requests]

    # -- transport ----------------------------------------------------------
    def _endpoint(self) -> str:
        base = self._base_url or ""
        if base.endswith("/translate"):
            return base
        return f"{base}/translate"

    async def _request_remote(self, text: str, source: str, target: str) -> str:
        if not self.is_configured:
            raise AdapterUnavailableError("cloud translation is not configured")

        import httpx  # local import: the offline adapter must work without httpx

        payload = {"text": text, "source": source, "target": target, "model": self._model}
        headers = {
            "Authorization": f"Bearer {self._api_key}",
            "Content-Type": "application/json",
            "Accept": "application/json",
        }

        owned = self._client_factory is None
        client = httpx.AsyncClient() if owned else self._client_factory()
        try:
            response = await client.post(
                self._endpoint(),
                json=payload,
                headers=headers,
                timeout=self._timeout,
            )
            response.raise_for_status()
            return _extract_translated_text(response.json())
        finally:
            if owned:
                aclose = getattr(client, "aclose", None)
                if aclose is not None:
                    await aclose()


def _extract_translated_text(payload: Any) -> str:
    """Read ``translated_text`` from a cloud response, rejecting empty bodies."""
    if not isinstance(payload, dict):
        raise ValueError("cloud translation response is not a JSON object")
    value = payload.get("translated_text")
    if not isinstance(value, str) or not value.strip():
        raise ValueError("cloud translation response has no translated_text")
    return value
