"""Presentation extraction for the teleprompter.

Turns an uploaded PDF, Word document, Markdown file or plain text into a stable
``PresentationDocument``: an ordered list of sections, each with its own body,
key points and speaking-time budget.

Deliberately dependency-light: ``pypdf`` and ``python-docx`` are the only third
party readers, Markdown is parsed by hand, and nothing is ever written to disk.
Everything here is synchronous and CPU bound, so the route wraps it in
``asyncio.to_thread``.
"""

from __future__ import annotations

import io
import re
from dataclasses import dataclass, field

from app.domain.models import (
    PresentationDocument,
    PresentationFormat,
    PresentationSection,
)

WORDS_PER_MINUTE = 150
MAX_CHARS = 200_000
MIN_SECTION_SECONDS = 15
MAX_UPLOAD_BYTES = 12 * 1024 * 1024

SUPPORTED_SUFFIXES = {
    ".pdf": PresentationFormat.PDF,
    ".docx": PresentationFormat.DOCX,
    ".md": PresentationFormat.MD,
    ".markdown": PresentationFormat.MD,
    ".txt": PresentationFormat.TXT,
}

HEADING_LINE = re.compile(r"^(#{1,6})\s+(.*\S)\s*$")
BULLET_LINE = re.compile(r"^\s*(?:[-*+•]|\d+[.)])\s+(.*\S)\s*$")
CONTROL_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class UnsupportedPresentationError(ValueError):
    """Raised for a file type the parser cannot read."""


class PresentationTooLargeError(ValueError):
    """Raised when an upload exceeds :data:`MAX_UPLOAD_BYTES`."""


@dataclass
class Block:
    """One normalised unit of source text before section assembly."""

    kind: str  # "heading" | "bullet" | "para"
    text: str
    level: int = 0


@dataclass
class SectionBuilder:
    title: str
    level: int
    body: list[str] = field(default_factory=list)
    key_points: list[str] = field(default_factory=list)


def clean_text(value: str) -> str:
    """Strip control characters and collapse runs of whitespace."""
    return re.sub(r"\s+", " ", CONTROL_CHARS.sub(" ", value)).strip()


def format_for(filename: str) -> PresentationFormat:
    lower = filename.lower()
    for suffix, presentation_format in SUPPORTED_SUFFIXES.items():
        if lower.endswith(suffix):
            return presentation_format
    raise UnsupportedPresentationError(
        "Unsupported file type. Upload a PDF, Word (.docx), Markdown or plain text file."
    )


def word_count(text: str) -> int:
    return len(re.findall(r"\w+", text, flags=re.UNICODE))


# --------------------------------------------------------------------------
# Format readers
# --------------------------------------------------------------------------


def blocks_from_markdown(text: str) -> list[Block]:
    blocks: list[Block] = []
    paragraph: list[str] = []

    def flush() -> None:
        if paragraph:
            joined = clean_text(" ".join(paragraph))
            if joined:
                blocks.append(Block(kind="para", text=joined))
            paragraph.clear()

    for raw in text.splitlines():
        line = raw.rstrip()
        if not line.strip():
            flush()
            continue
        heading = HEADING_LINE.match(line)
        if heading:
            flush()
            blocks.append(
                Block(
                    kind="heading",
                    text=clean_text(heading.group(2)),
                    level=len(heading.group(1)),
                )
            )
            continue
        bullet = BULLET_LINE.match(line)
        if bullet:
            flush()
            blocks.append(Block(kind="bullet", text=clean_text(bullet.group(1))))
            continue
        paragraph.append(line.strip())

    flush()
    return blocks


def blocks_from_text(text: str) -> list[Block]:
    """Plain text: blank-line separated paragraphs; a short first line is a title."""
    blocks: list[Block] = []
    for chunk in re.split(r"\n\s*\n", text):
        paragraph = clean_text(" ".join(chunk.splitlines()))
        if not paragraph:
            continue
        blocks.append(Block(kind="para", text=paragraph))
    return blocks


def blocks_from_pdf(data: bytes) -> list[Block]:
    from pypdf import PdfReader

    reader = PdfReader(io.BytesIO(data))
    blocks: list[Block] = []
    for page in reader.pages:
        text = page.extract_text() or ""
        for raw in text.splitlines():
            line = clean_text(raw)
            if not line:
                continue
            looks_like_heading = (
                len(line) <= 80
                and not line.endswith((".", ",", ";", ":"))
                and not line[0].islower()
                and word_count(line) <= 12
            )
            blocks.append(
                Block(kind="heading" if looks_like_heading else "para", text=line, level=2)
            )
    return blocks


def blocks_from_docx(data: bytes) -> list[Block]:
    from docx import Document

    document = Document(io.BytesIO(data))
    blocks: list[Block] = []
    for paragraph in document.paragraphs:
        text = clean_text(paragraph.text)
        if not text:
            continue
        style = (paragraph.style.name if paragraph.style is not None else "") or ""
        lowered = style.lower()
        if lowered.startswith("heading"):
            digits = re.findall(r"\d+", lowered)
            level = int(digits[0]) if digits else 2
            blocks.append(Block(kind="heading", text=text, level=max(1, min(6, level))))
        elif "list" in lowered or "bullet" in lowered:
            blocks.append(Block(kind="bullet", text=text))
        else:
            blocks.append(Block(kind="para", text=text))
    return blocks


# --------------------------------------------------------------------------
# Assembly
# --------------------------------------------------------------------------


def _fallback_title(filename: str) -> str:
    stem = filename.rsplit(".", 1)[0].replace("_", " ").replace("-", " ").strip()
    return stem.title() if stem else "Untitled presentation"


def build_sections(blocks: list[Block], filename: str) -> tuple[str, list[SectionBuilder]]:
    """Group blocks into sections. Headings start a section, bullets become points."""
    builders: list[SectionBuilder] = []
    doc_title = ""
    current: SectionBuilder | None = None

    for block in blocks:
        if block.kind == "heading":
            if not doc_title:
                doc_title = block.text
                if block.level <= 1:
                    # A level-1 heading is the deck title, not a section of its own.
                    current = SectionBuilder(title=doc_title, level=1)
                    builders.append(current)
                    continue
            current = SectionBuilder(title=block.text, level=block.level)
            builders.append(current)
            continue

        if current is None:
            current = SectionBuilder(title="Overview", level=2)
            builders.append(current)

        if block.kind == "bullet":
            current.key_points.append(block.text)
            current.body.append(block.text)
        else:
            current.body.append(block.text)

    if not builders and blocks:
        body = " ".join(block.text for block in blocks)
        builders.append(SectionBuilder(title=doc_title or _fallback_title(filename), body=[body]))

    if not builders:
        builders.append(SectionBuilder(title=_fallback_title(filename), body=[]))

    return doc_title or _fallback_title(filename), builders


def build_document(
    filename: str,
    presentation_format: PresentationFormat,
    blocks: list[Block],
) -> PresentationDocument:
    title, builders = build_sections(blocks, filename)

    sections: list[PresentationSection] = []
    cursor_seconds = 0
    total_words = 0

    for index, builder in enumerate(builders):
        body = clean_text(" ".join(builder.body))
        words = word_count(body) + word_count(builder.title)
        total_words += words
        budget = max(MIN_SECTION_SECONDS, round(words / WORDS_PER_MINUTE * 60))
        sections.append(
            PresentationSection(
                id=f"section-{index}",
                title=builder.title or f"Section {index + 1}",
                level=builder.level,
                body=body,
                key_points=builder.key_points,
                word_count=words,
                budget_seconds=budget,
                start_seconds=cursor_seconds,
            )
        )
        cursor_seconds += budget

    estimated_minutes = max(1, -(-total_words // WORDS_PER_MINUTE)) if total_words else 0

    return PresentationDocument(
        filename=filename,
        format=presentation_format,
        title=title,
        sections=sections,
        word_count=total_words,
        estimated_minutes=estimated_minutes,
    )


def parse_presentation(filename: str, data: bytes) -> PresentationDocument:
    """Parse an upload into sections. Raises ``ValueError`` subclasses on failure."""
    if len(data) > MAX_UPLOAD_BYTES:
        raise PresentationTooLargeError("That file is larger than the 12 MB limit.")

    presentation_format = format_for(filename)

    if presentation_format is PresentationFormat.PDF:
        blocks = blocks_from_pdf(data)
    elif presentation_format is PresentationFormat.DOCX:
        blocks = blocks_from_docx(data)
    else:
        text = data.decode("utf-8", errors="replace")[:MAX_CHARS]
        blocks = (
            blocks_from_markdown(text)
            if presentation_format is PresentationFormat.MD
            else blocks_from_text(text)
        )

    # Bound the total payload even for pathological PDFs.
    remaining = MAX_CHARS
    bounded: list[Block] = []
    for block in blocks:
        if remaining <= 0:
            break
        value = block.text[:remaining]
        remaining -= len(value)
        bounded.append(Block(kind=block.kind, text=value, level=block.level))

    return build_document(filename, presentation_format, bounded)


__all__ = [
    "MAX_UPLOAD_BYTES",
    "PresentationTooLargeError",
    "UnsupportedPresentationError",
    "build_document",
    "build_sections",
    "format_for",
    "parse_presentation",
    "word_count",
]
