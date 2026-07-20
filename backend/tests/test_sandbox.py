import asyncio
import shutil
from pathlib import Path

import pytest

from app.services.sandbox import (
    LABEL,
    WORKSPACE,
    DockerSandbox,
    HostSandbox,
    SandboxLimits,
    SandboxSpec,
    SandboxUnavailable,
    select_runtime,
)

IMAGE = "example/playwright:test"


def command_for(spec: SandboxSpec, limits: SandboxLimits | None = None) -> list[str]:
    sandbox = DockerSandbox(IMAGE, limits)
    return sandbox.build_command(spec, Path("/checkout"), "qautoai-test")


# -- Policy: the fail-closed decision --------------------------------------


def test_required_policy_refuses_to_run_without_docker():
    """The whole point: a missing runtime must not silently downgrade."""
    with pytest.raises(SandboxUnavailable) as exc:
        select_runtime("required", image=IMAGE, docker_available=False)

    assert "not executed" in str(exc.value)
    assert "QAUTOAI_SANDBOX_POLICY" in str(exc.value), "the error should say how to opt out"


def test_required_policy_uses_docker_when_available():
    runtime, warning = select_runtime("required", image=IMAGE, docker_available=True)

    assert isinstance(runtime, DockerSandbox)
    assert warning is None


def test_preferred_policy_falls_back_to_the_host_but_warns():
    runtime, warning = select_runtime("preferred", image=IMAGE, docker_available=False)

    assert isinstance(runtime, HostSandbox)
    assert "without isolation" in warning


def test_disabled_policy_runs_on_the_host_and_says_so():
    runtime, warning = select_runtime("disabled", image=IMAGE, docker_available=True)

    assert isinstance(runtime, HostSandbox)
    assert "disabled" in warning.lower()


def test_unknown_policy_is_treated_as_required():
    """An unrecognised value must not become an accidental opt-out."""
    with pytest.raises(SandboxUnavailable):
        select_runtime("nonsense", image=IMAGE, docker_available=False)


# -- Container hardening ---------------------------------------------------


def test_container_has_no_network_by_default():
    """Without this, tests can reach the database and metadata endpoints."""
    args = command_for(SandboxSpec(command=["npx", "playwright", "test"]))

    assert "--network" in args
    assert args[args.index("--network") + 1] == "none"


def test_container_drops_capabilities_and_forbids_privilege_escalation():
    args = command_for(SandboxSpec(command=["true"]))

    assert args[args.index("--cap-drop") + 1] == "ALL"
    assert args[args.index("--security-opt") + 1] == "no-new-privileges"


def test_container_runs_as_a_non_root_user():
    args = command_for(SandboxSpec(command=["true"]))
    user = args[args.index("--user") + 1]

    assert user not in {"0", "root", "0:0"}


def test_container_filesystem_is_read_only_with_a_scoped_tmpfs():
    args = command_for(SandboxSpec(command=["true"]))

    assert "--read-only" in args
    tmpfs = args[args.index("--tmpfs") + 1]
    assert tmpfs.startswith("/tmp:")
    assert "noexec" in tmpfs and "nosuid" in tmpfs


def test_container_bounds_memory_cpu_and_process_count():
    args = command_for(SandboxSpec(command=["true"]), SandboxLimits(memory="1g", cpus="1", pids=64))

    assert args[args.index("--memory") + 1] == "1g"
    # Equal memory-swap disables swap, so the memory cap cannot be sidestepped.
    assert args[args.index("--memory-swap") + 1] == "1g"
    assert args[args.index("--cpus") + 1] == "1"
    assert args[args.index("--pids-limit") + 1] == "64"


def test_container_is_removed_and_labelled_for_sweeping():
    args = command_for(SandboxSpec(command=["true"]))

    assert "--rm" in args
    assert args[args.index("--label") + 1] == LABEL


def test_checkout_is_mounted_at_the_workspace_path():
    args = command_for(SandboxSpec(command=["true"]))
    mount = args[args.index("--mount") + 1]

    assert f"target={WORKSPACE}" in mount
    assert "source=" in mount


def test_command_runs_after_the_image_argument():
    args = command_for(SandboxSpec(command=["npx", "playwright", "test"]))
    image_index = args.index(IMAGE)

    assert args[image_index + 1 :] == ["npx", "playwright", "test"]


# -- Credential containment ------------------------------------------------


def test_qautoai_credentials_are_never_passed_into_the_container():
    """A test file calling process.env must not find the signing secret."""
    args = command_for(
        SandboxSpec(
            command=["true"],
            env={
                "QAUTOAI_JWT_SECRET": "super-secret",
                "QAUTOAI_DATABASE_URL": "postgresql://user:pw@host/db",
                "STRIPE_SECRET_KEY": "sk_live_x",
                "AWS_SECRET_ACCESS_KEY": "aws-secret",
                "CI": "true",
            },
        )
    )
    joined = " ".join(args)

    assert "super-secret" not in joined
    assert "postgresql://" not in joined
    assert "sk_live_x" not in joined
    assert "aws-secret" not in joined
    # Benign variables still get through.
    assert "CI=true" in args


def test_host_runtime_also_strips_credentials():
    """Opting out of containers must not mean opting out of credential hygiene."""
    from app.services.sandbox import _safe_env

    cleaned = _safe_env({"QAUTOAI_JWT_SECRET": "x", "GITHUB_TOKEN": "y", "NODE_ENV": "test"})

    assert cleaned == {"NODE_ENV": "test"}


# -- Behaviour -------------------------------------------------------------


def test_host_sandbox_reports_a_timeout_rather_than_hanging():
    sandbox = HostSandbox(SandboxLimits(timeout_seconds=1))
    python = shutil.which("python") or shutil.which("python3")
    if python is None:
        pytest.skip("no python interpreter available to spawn")

    result = asyncio.run(
        sandbox.run(SandboxSpec(command=[python, "-c", "import time; time.sleep(30)"]), Path("."))
    )

    assert result.timed_out is True
    assert result.exit_code == 124
    assert result.succeeded is False


def test_host_sandbox_reports_a_successful_command():
    sandbox = HostSandbox(SandboxLimits(timeout_seconds=30))
    python = shutil.which("python") or shutil.which("python3")
    if python is None:
        pytest.skip("no python interpreter available to spawn")

    result = asyncio.run(
        sandbox.run(SandboxSpec(command=[python, "-c", "print('hello')"]), Path("."))
    )

    assert result.succeeded is True
    assert "hello" in result.stdout


def test_docker_availability_reflects_the_host():
    assert DockerSandbox.available() == (shutil.which("docker") is not None)
