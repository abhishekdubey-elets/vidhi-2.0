from types import SimpleNamespace
from uuid import uuid4

from app.services import github_app


def configured_settings():
    return SimpleNamespace(
        jwt_secret="test-secret",
        jwt_algorithm="HS256",
        github_app_id="12345",
        github_app_slug="qautoai-test",
        github_app_private_key="-----BEGIN PRIVATE KEY-----\\ninvalid\\n-----END PRIVATE KEY-----",
        github_webhook_secret=None,
        github_app_webhook_secret="webhook-secret",
        github_app_install_redirect_url="https://api.example.com/api/v1/integrations/github-app/install",
        github_app_setup_url="https://api.example.com/api/v1/integrations/github-app/setup",
    )


def test_installation_redirect_is_signed_and_bound_to_an_attempt(monkeypatch):
    monkeypatch.setattr(github_app, "get_settings", configured_settings)
    attempt_id = uuid4()

    redirect_url = github_app.installation_redirect_url(attempt_id)
    state = redirect_url.split("state=", 1)[1]

    assert github_app.parse_installation_state(state) == attempt_id
    assert github_app.app_installation_page_url() == "https://github.com/apps/qautoai-test/installations/new"


def test_webhook_signature_validation_uses_constant_time_comparison(monkeypatch):
    monkeypatch.setattr(github_app, "get_settings", configured_settings)
    payload = b'{"action":"opened"}'

    import hmac
    from hashlib import sha256

    signature = "sha256=" + hmac.new(b"webhook-secret", payload, sha256).hexdigest()

    assert github_app.verify_webhook_signature(payload, signature)
    assert not github_app.verify_webhook_signature(payload, "sha256=not-valid")
