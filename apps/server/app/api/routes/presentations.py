"""Presentation upload + parse endpoint.

The upload is parsed in a worker thread and discarded; nothing is persisted, so
a deck never lingers in a temp directory.
"""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, File, HTTPException, UploadFile

from app.domain.models import PresentationDocument
from app.services.presentations import (
    MAX_UPLOAD_BYTES,
    PresentationTooLargeError,
    UnsupportedPresentationError,
    parse_presentation,
)

router = APIRouter(prefix="/presentations", tags=["presentations"])


@router.post(
    "/parse",
    response_model=PresentationDocument,
    summary="Parse an uploaded deck into sections with time budgets",
)
async def parse_upload(file: UploadFile = File(...)) -> PresentationDocument:
    filename = (file.filename or "presentation.txt").strip()
    data = await file.read()

    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="That file is larger than the 12 MB limit.")
    if not data:
        raise HTTPException(status_code=400, detail="The uploaded file is empty.")

    try:
        return await asyncio.to_thread(parse_presentation, filename, data)
    except UnsupportedPresentationError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    except PresentationTooLargeError as error:
        raise HTTPException(status_code=413, detail=str(error)) from error
    except Exception as error:  # noqa: BLE001 - corrupt uploads are user errors
        raise HTTPException(
            status_code=400,
            detail=f"Could not read '{filename}'. The file may be corrupt or password protected.",
        ) from error
    finally:
        await file.close()


__all__ = ["router"]
