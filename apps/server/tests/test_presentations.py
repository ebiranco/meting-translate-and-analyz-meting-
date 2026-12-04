"""Presentation parsing tests: Markdown, plain text and Word, all offline."""

from __future__ import annotations

import io

import pytest
from fastapi.testclient import TestClient

from app.main import app


@pytest.fixture()
def client() -> TestClient:
    with TestClient(app) as test_client:
        yield test_client


def test_markdown_headings_and_bullets(client: TestClient) -> None:
    markdown = (
        "# Quarterly review\n\n"
        "## Revenue\n\n"
        "We grew 18% quarter over quarter.\n\n"
        "- Enterprise renewals\n"
        "- New logos\n\n"
        "## Roadmap\n\n"
        "Ship the offline translator in Q3.\n"
    )
    response = client.post(
        "/api/v1/presentations/parse",
        files={"file": ("review.md", markdown.encode("utf-8"), "text/markdown")},
    )

    assert response.status_code == 200, response.text
    body = response.json()

    assert body["format"] == "md"
    assert body["filename"] == "review.md"
    assert body["title"] == "Quarterly review"
    assert [section["title"] for section in body["sections"]] == [
        "Quarterly review",
        "Revenue",
        "Roadmap",
    ]

    revenue = body["sections"][1]
    assert revenue["keyPoints"] == ["Enterprise renewals", "New logos"]
    assert revenue["wordCount"] > 0
    assert revenue["budgetSeconds"] >= 15
    assert revenue["startSeconds"] == body["sections"][0]["budgetSeconds"]

    roadmap = body["sections"][2]
    assert roadmap["startSeconds"] == revenue["startSeconds"] + revenue["budgetSeconds"]
    assert body["estimatedMinutes"] >= 1


def test_plain_text_always_yields_a_section(client: TestClient) -> None:
    response = client.post(
        "/api/v1/presentations/parse",
        files={"file": ("notes.txt", b"Just a short note about the agenda.", "text/plain")},
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["format"] == "txt"
    assert len(body["sections"]) == 1
    assert body["sections"][0]["body"] == "Just a short note about the agenda."


def test_docx_headings_become_sections(client: TestClient) -> None:
    docx = pytest.importorskip("docx")
    document = docx.Document()
    document.add_heading("Demo day", level=1)
    document.add_heading("Problem", level=2)
    document.add_paragraph("Meetings lose context across languages.")
    document.add_heading("Solution", level=2)
    document.add_paragraph("Translate speech in place, on CPU.")
    buffer = io.BytesIO()
    document.save(buffer)

    response = client.post(
        "/api/v1/presentations/parse",
        files={
            "file": (
                "demo.docx",
                buffer.getvalue(),
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )

    assert response.status_code == 200, response.text
    body = response.json()
    assert body["format"] == "docx"
    assert [section["title"] for section in body["sections"]] == [
        "Demo day",
        "Problem",
        "Solution",
    ]


def test_rejects_unsupported_and_empty_uploads(client: TestClient) -> None:
    bad = client.post(
        "/api/v1/presentations/parse",
        files={"file": ("slides.key", b"binary", "application/octet-stream")},
    )
    assert bad.status_code == 400
    assert "Unsupported" in bad.json()["detail"]

    empty = client.post(
        "/api/v1/presentations/parse",
        files={"file": ("talk.md", b"", "text/markdown")},
    )
    assert empty.status_code == 400
