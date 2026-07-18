"""Add local user authentication.

Revision ID: 0004_local_auth
Revises: 0003_project_input_sources
Create Date: 2026-07-18
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0004_local_auth"
down_revision: str | None = "0003_project_input_sources"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("users", sa.Column("password_hash", sa.Text()))


def downgrade() -> None:
    op.drop_column("users", "password_hash")
