from uuid import uuid4

import jwt

from app.auth.security import create_access_token, hash_password, verify_password
from app.core.config import get_settings


def test_password_hash_verification():
    encoded = hash_password("correct horse battery staple")

    assert encoded.startswith("pbkdf2_sha256$")
    assert verify_password("correct horse battery staple", encoded)
    assert not verify_password("wrong password", encoded)
    assert not verify_password("correct horse battery staple", None)


def test_create_access_token_contains_identity_claims():
    settings = get_settings()
    user_id = uuid4()
    organization_id = uuid4()

    token, expires_at = create_access_token(user_id, organization_id, "admin")
    decoded = jwt.decode(
        token,
        settings.jwt_secret,
        algorithms=[settings.jwt_algorithm],
        audience=settings.jwt_audience,
    )

    assert decoded["sub"] == str(user_id)
    assert decoded["org_id"] == str(organization_id)
    assert decoded["role"] == "admin"
    assert expires_at.timestamp() > decoded["iat"]
