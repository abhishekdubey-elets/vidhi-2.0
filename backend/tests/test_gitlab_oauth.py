from types import SimpleNamespace
from uuid import uuid4

from cryptography.fernet import Fernet

from app.services import gitlab_oauth


def settings_with_key(key: str):
    return SimpleNamespace(
        jwt_secret="test-secret",
        jwt_algorithm="HS256",
        gitlab_base_url="https://gitlab.example.com",
        gitlab_oauth_client_id="client-id",
        gitlab_oauth_client_secret="client-secret",
        gitlab_oauth_callback_url="https://api.example.com/api/v1/integrations/gitlab/callback",
        gitlab_webhook_url="https://api.example.com/api/v1/webhooks/gitlab",
        integration_encryption_key=key,
    )


def test_gitlab_state_and_authorization_url(monkeypatch):
    key = Fernet.generate_key().decode("ascii")
    monkeypatch.setattr(gitlab_oauth, "get_settings", lambda: settings_with_key(key))
    user_id = uuid4()
    organization_id = uuid4()

    state = gitlab_oauth.create_oauth_state(user_id, organization_id)
    url = gitlab_oauth.authorization_url(user_id, organization_id)

    assert gitlab_oauth.parse_oauth_state(state) == (user_id, organization_id)
    assert url.startswith("https://gitlab.example.com/oauth/authorize?")
    assert "scope=read_user+api" in url


def test_gitlab_webhook_token_validation():
    assert gitlab_oauth.verify_webhook_token("secret", "secret")
    assert not gitlab_oauth.verify_webhook_token("secret", "wrong")
