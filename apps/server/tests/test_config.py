"""Settings path resolution.

The launcher creates ``apps/server/.env`` from the example, so a wrong
``VOXLINK_DATABASE_URL`` there must fail loudly in CI rather than at first
startup on a user's machine.
"""

from __future__ import annotations

from pathlib import Path

from app.core.config import Settings


def test_relative_sqlite_url_resolves_against_data_dir(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        data_dir=tmp_path,
        models_dir=tmp_path,
        database_url="sqlite:///./voxlink.db",
    )

    assert settings.resolved_database_url == f"sqlite:///{(tmp_path / 'voxlink.db').as_posix()}"


def test_nested_relative_sqlite_url_keeps_only_one_data_segment(tmp_path: Path) -> None:
    # Regression: the example env used to say ``./data/voxlink.db``, which
    # resolved to ``<data_dir>/data/voxlink.db`` and crashed on startup.
    settings = Settings(
        _env_file=None,
        data_dir=tmp_path / "data",
        models_dir=tmp_path / "models",
        database_url="sqlite:///./voxlink.db",
    )

    expected = (tmp_path / "data" / "voxlink.db").as_posix()
    assert settings.resolved_database_url == f"sqlite:///{expected}"


def test_ensure_directories_creates_a_nested_database_parent(tmp_path: Path) -> None:
    settings = Settings(
        _env_file=None,
        data_dir=tmp_path / "data",
        models_dir=tmp_path / "models",
        database_url="sqlite:///./nested/voxlink.db",
    )

    settings.ensure_directories()

    assert (tmp_path / "data" / "nested").is_dir()
    assert (tmp_path / "models").is_dir()


def test_absolute_sqlite_url_is_not_rewritten(tmp_path: Path) -> None:
    url = f"sqlite:///{(tmp_path / 'custom.db').as_posix()}"
    settings = Settings(_env_file=None, data_dir=tmp_path, database_url=url)

    assert settings.resolved_database_url == url


def test_memory_sqlite_url_is_left_alone() -> None:
    settings = Settings(_env_file=None, database_url="sqlite://")

    assert settings.resolved_database_url == "sqlite://"
