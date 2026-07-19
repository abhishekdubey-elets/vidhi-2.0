from types import SimpleNamespace
from uuid import uuid4

from cryptography.fernet import Fernet

from app.services import github_oauth


def settings_with_key(key: str):
    return SimpleNamespace(
        jwt_secret="test-secret",
        jwt_algorithm="HS256",
        github_oauth_client_id="client-id",
        github_oauth_client_secret="client-secret",
        github_oauth_callback_url="http://localhost:8000/api/v1/integrations/github/callback",
        integration_encryption_key=key,
    )


def test_credentials_are_encrypted_and_decrypted(monkeypatch):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(github_oauth, "get_settings", lambda: settings_with_key(key))

    encrypted = github_oauth.encrypt_credentials({"access_token": "sensitive-token", "scope": "repo"})

    assert "sensitive-token" not in encrypted
    assert github_oauth.decrypt_credentials(encrypted) == {"access_token": "sensitive-token", "scope": "repo"}


def test_oauth_state_round_trip_and_authorization_url(monkeypatch):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(github_oauth, "get_settings", lambda: settings_with_key(key))
    user_id = uuid4()
    organization_id = uuid4()

    state = github_oauth.create_oauth_state(user_id, organization_id)
    url = github_oauth.authorization_url(user_id, organization_id)

    assert github_oauth.parse_oauth_state(state) == (user_id, organization_id)
    assert "client_id=client-id" in url
    assert "state=" in url
