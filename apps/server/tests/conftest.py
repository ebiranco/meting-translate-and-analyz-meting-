"""Test bootstrap: make ``app`` importable when pytest runs from the repo root.

Tests must never touch the developer's real database, so ``VOXLINK_DATABASE_URL``
is pointed at a throwaway SQLite file inside pytest's temp directory *before*
``app.main`` is imported (settings are cached on first use).
"""

from __future__ import annotations

import os
import sys
import tempfile
from pathlib import Path

SERVER_ROOT = Path(__file__).resolve().parents[1]
if str(SERVER_ROOT) not in sys.path:
    sys.path.insert(0, str(SERVER_ROOT))

_TEST_DB = Path(tempfile.mkdtemp(prefix="voxlink-tests-")) / "test.db"
os.environ.setdefault("VOXLINK_ENVIRONMENT", "test")
os.environ["VOXLINK_DATABASE_URL"] = f"sqlite:///{_TEST_DB.as_posix()}"
