"""
Isolated execution for untrusted repository code.

The worker clones customer repositories and runs their test suites. Those tests
are arbitrary code executing with the worker's privileges, so without isolation
a `process.env` read in a test file returns the database URL, the JWT signing
secret and live provider tokens. This module is the boundary that prevents that.

Two rules drive the design:

1. **Fail closed.** When the configured policy requires isolation and no runtime
   is available, execution is refused. Silently falling back to the host is the
   failure mode that turns a missing dependency into a credential leak.
2. **Deny by default.** No host environment is inherited, there is no network
   unless explicitly granted, capabilities are dropped, the root filesystem is
   read-only, and the process tree is bounded. Anything the tests need has to be
   granted deliberately.
"""

from __future__ import annotations

import asyncio
import shutil
import uuid
from dataclasses import dataclass, field
from pathlib import Path

#: Where the checkout is mounted inside the container.
WORKSPACE = "/workspace"

#: Applied to every container so orphans can be found and swept.
LABEL = "qautoai.sandbox"


class SandboxUnavailable(RuntimeError):
    """Isolation is required but no runtime could provide it."""


@dataclass
class SandboxLimits:
    memory: str = "2g"
    cpus: str = "2"
    pids: int = 512
    timeout_seconds: int = 900
    #: Docker network mode. "none" means the tests cannot reach anything —
    #: including the QAutoAI database and metadata endpoints.
    network: str = "none"


@dataclass
class SandboxResult:
    exit_code: int
    stdout: str
    stderr: str
    timed_out: bool = False
    runtime: str = "docker"
    container_id: str | None = None

    @property
    def succeeded(self) -> bool:
        return self.exit_code == 0 and not self.timed_out


@dataclass
class SandboxSpec:
    """One command to run against a checkout."""

    command: list[str]
    workdir: str = WORKSPACE
    #: Explicit allow-list. The host environment is never inherited.
    env: dict[str, str] = field(default_factory=dict)


def _safe_env(env: dict[str, str]) -> dict[str, str]:
    """
    Strip anything that looks like a QAutoAI credential.

    Defence in depth: callers are expected to pass only what the tests need, but
    a mistake there should not become an exfiltration path.
    """
    blocked_prefixes = ("QAUTOAI_", "STRIPE_", "AWS_", "GITHUB_TOKEN", "GH_TOKEN")
    return {
        key: value
        for key, value in env.items()
        if not any(key.upper().startswith(prefix) for prefix in blocked_prefixes)
    }


class DockerSandbox:
    """Runs a command in a hardened, disposable container."""

    runtime = "docker"

    def __init__(self, image: str, limits: SandboxLimits | None = None, user: str = "1000:1000"):
        self.image = image
        self.limits = limits or SandboxLimits()
        self.user = user

    @staticmethod
    def available() -> bool:
        return shutil.which("docker") is not None

    def build_command(self, spec: SandboxSpec, checkout: Path, name: str) -> list[str]:
        """
        Assemble the `docker run` invocation.

        Split out from execution so the hardening flags can be asserted in tests
        without needing a Docker daemon — a silently dropped `--network none`
        would otherwise be invisible until it mattered.
        """
        args = [
            "docker",
            "run",
            "--rm",
            "--name",
            name,
            "--label",
            LABEL,
            # No route to the host, the database, or cloud metadata endpoints.
            "--network",
            self.limits.network,
            # Drop every capability, and forbid regaining any via setuid.
            "--cap-drop",
            "ALL",
            "--security-opt",
            "no-new-privileges",
            # Never run as root inside the container.
            "--user",
            self.user,
            # Image filesystem is immutable; only the mounts below are writable.
            "--read-only",
            "--tmpfs",
            "/tmp:rw,noexec,nosuid,size=512m",
            # Playwright needs shared memory for Chromium.
            "--shm-size",
            "512m",
            # Bound CPU, memory and process count so one repository cannot
            # starve the host. Equal memory and memory-swap disables swap use.
            "--memory",
            self.limits.memory,
            "--memory-swap",
            self.limits.memory,
            "--cpus",
            self.limits.cpus,
            "--pids-limit",
            str(self.limits.pids),
            "--mount",
            f"type=bind,source={checkout},target={WORKSPACE}",
            "--workdir",
            spec.workdir,
        ]

        for key, value in sorted(_safe_env(spec.env).items()):
            args += ["--env", f"{key}={value}"]

        args.append(self.image)
        args += spec.command
        return args

    async def run(self, spec: SandboxSpec, checkout: Path) -> SandboxResult:
        name = f"qautoai-{uuid.uuid4().hex[:12]}"
        args = self.build_command(spec, checkout, name)

        process = await asyncio.create_subprocess_exec(
            *args,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            # The launcher itself gets no inherited environment either.
            env={"PATH": "/usr/bin:/bin:/usr/local/bin"},
        )

        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(), timeout=self.limits.timeout_seconds
            )
        except asyncio.TimeoutError:
            # `--rm` only fires on normal exit, so a hung container is killed
            # explicitly rather than left holding CPU and memory.
            await self._force_remove(name)
            with_timeout = SandboxResult(
                exit_code=124,
                stdout="",
                stderr=f"Sandbox exceeded {self.limits.timeout_seconds}s and was terminated.",
                timed_out=True,
                runtime=self.runtime,
                container_id=name,
            )
            return with_timeout

        return SandboxResult(
            exit_code=process.returncode or 0,
            stdout=stdout.decode("utf-8", errors="replace"),
            stderr=stderr.decode("utf-8", errors="replace"),
            runtime=self.runtime,
            container_id=name,
        )

    @staticmethod
    async def _force_remove(name: str) -> None:
        try:
            killer = await asyncio.create_subprocess_exec(
                "docker",
                "rm",
                "--force",
                name,
                stdout=asyncio.subprocess.DEVNULL,
                stderr=asyncio.subprocess.DEVNULL,
            )
            await killer.communicate()
        except OSError:
            # Nothing more we can do here; the sweep below is the backstop.
            pass

    @staticmethod
    async def sweep_orphans() -> int:
        """Remove leaked sandbox containers left by a crashed worker."""
        try:
            lister = await asyncio.create_subprocess_exec(
                "docker", "ps", "-aq", "--filter", f"label={LABEL}",
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.DEVNULL,
            )
            stdout, _ = await lister.communicate()
        except OSError:
            return 0

        ids = [line for line in stdout.decode().split() if line]
        for container_id in ids:
            await DockerSandbox._force_remove(container_id)
        return len(ids)


class HostSandbox:
    """
    No isolation: runs directly on the host.

    Only reachable when the policy is explicitly `disabled`. It exists so a
    trusted single-tenant deployment can opt out knowingly, not as a fallback.
    """

    runtime = "none"

    def __init__(self, limits: SandboxLimits | None = None):
        self.limits = limits or SandboxLimits()

    @staticmethod
    def available() -> bool:
        return True

    async def run(self, spec: SandboxSpec, checkout: Path) -> SandboxResult:
        workdir = checkout if spec.workdir == WORKSPACE else Path(spec.workdir)
        process = await asyncio.create_subprocess_exec(
            *spec.command,
            cwd=str(workdir),
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
            # Even without a container, refuse to hand over QAutoAI credentials.
            env={"PATH": "/usr/bin:/bin:/usr/local/bin", **_safe_env(spec.env)},
        )
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(), timeout=self.limits.timeout_seconds
            )
        except asyncio.TimeoutError:
            process.kill()
            # Await the reaped process so its transport closes; skipping this
            # leaves the event loop tearing down pipes after it has shut.
            try:
                await process.communicate()
            except (ProcessLookupError, ValueError):
                pass
            return SandboxResult(
                exit_code=124,
                stdout="",
                stderr=f"Command exceeded {self.limits.timeout_seconds}s and was terminated.",
                timed_out=True,
                runtime=self.runtime,
            )
        return SandboxResult(
            exit_code=process.returncode or 0,
            stdout=stdout.decode("utf-8", errors="replace"),
            stderr=stderr.decode("utf-8", errors="replace"),
            runtime=self.runtime,
        )


def select_runtime(
    policy: str,
    *,
    image: str,
    limits: SandboxLimits | None = None,
    docker_available: bool | None = None,
):
    """
    Choose a runtime for the configured policy.

    * `required`  — Docker, or refuse. The default, and the only safe setting for
      a deployment that runs code it did not write.
    * `preferred` — Docker when present, otherwise the host with a warning. For
      local development.
    * `disabled`  — host execution, chosen deliberately.

    Returns `(runtime, warning)`.
    """
    normalised = (policy or "required").strip().lower()
    has_docker = DockerSandbox.available() if docker_available is None else docker_available

    if normalised == "disabled":
        return HostSandbox(limits), (
            "Sandbox isolation is disabled. Repository test code runs directly on the host."
        )

    if has_docker:
        return DockerSandbox(image, limits), None

    if normalised == "preferred":
        return HostSandbox(limits), (
            "Docker is unavailable, so tests will run on the host without isolation. "
            "Set QAUTOAI_SANDBOX_POLICY=required to refuse instead."
        )

    raise SandboxUnavailable(
        "Sandbox isolation is required but Docker is not available. Repository code was "
        "not executed. Install Docker on the worker, or set QAUTOAI_SANDBOX_POLICY to "
        "'preferred' or 'disabled' to accept running untrusted code on the host."
    )
