"""Frozen entry point for the VoxLink backend sidecar.

PyInstaller bundles this module into ``voxlink-server.exe``; the Tauri shell
spawns it on startup. Keeping the entry point separate from ``app.main`` means
the same FastAPI app is used in development (uvicorn --reload) and in the
packaged desktop build.
"""

from __future__ import annotations

import multiprocessing

import uvicorn

from app.core.config import get_settings


def main() -> None:
    settings = get_settings()
    uvicorn.run(
        "app.main:app",
        host=settings.host,
        port=settings.port,
        log_level=settings.log_level.lower(),
        # A frozen build cannot rely on the reloader's parent process.
        reload=False,
        workers=1,
    )


if __name__ == "__main__":
    # Required so a frozen Windows build never re-executes the bootstrap.
    multiprocessing.freeze_support()
    main()
