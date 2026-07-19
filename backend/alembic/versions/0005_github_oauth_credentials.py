"""Add encrypted integration credentials.

Revision ID: 0005_github_oauth_credentials
Revises: 0004_local_auth
Create Date: 2026-07-19
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005_github_oauth_credentials"
down_revision: str | None = "0004_local_auth"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("integrations", sa.Column("encrypted_credentials", sa.Text()))


def downgrade() -> None:
    op.drop_column("integrations", "encrypted_credentials")
