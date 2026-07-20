from datetime import datetime, timezone
from uuid import uuid4

from sqlalchemy import MetaData

from app.db.models import Screenshot
from app.models.schemas import ScreenshotRead


def build_screenshot(metadata: dict) -> Screenshot:
    """A transient ORM instance — no session or database required."""
    stamp = datetime(2024, 5, 1, 12, 0, tzinfo=timezone.utc)
    return Screenshot(
        id=uuid4(),
        execution_id=uuid4(),
        storage_url="https://storage.example.com/run/shot.png",
        diff_score=1.5,
        metadata_json=metadata,
        created_at=stamp,
        updated_at=stamp,
    )


def test_screenshot_class_metadata_is_sqlalchemy_table_metadata():
    """
    Documents why `ScreenshotRead` cannot declare a plain `metadata` field:
    the name is already taken by SQLAlchemy on every declarative class, so
    `from_attributes` validation would read the table registry instead of the
    JSONB column.
    """
    assert isinstance(Screenshot.metadata, MetaData)


def test_screenshot_read_validates_a_row_that_has_metadata():
    """
    Regression: this raised a ValidationError — surfacing as a 500 from
    GET /projects/{id}/screenshots — for every row once the table was non-empty.
    """
    payload = {"viewport": "1280x720", "browser": "chromium"}

    model = ScreenshotRead.model_validate(build_screenshot(payload))

    assert model.metadata_json == payload
    assert model.storage_url == "https://storage.example.com/run/shot.png"
    assert model.diff_score == 1.5


def test_screenshot_read_serialises_metadata_under_its_wire_name():
    """The column is exposed as `metadata`, matching ProjectInputSourceRead."""
    payload = {"viewport": "390x844"}

    dumped = ScreenshotRead.model_validate(build_screenshot(payload)).model_dump(by_alias=True)

    assert dumped["metadata"] == payload
    assert "metadata_json" not in dumped


def test_screenshot_read_accepts_an_empty_metadata_object():
    """The column defaults to `{}`, which must stay valid."""
    assert ScreenshotRead.model_validate(build_screenshot({})).metadata_json == {}
