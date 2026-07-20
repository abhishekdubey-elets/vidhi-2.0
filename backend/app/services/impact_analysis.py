"""
Semantic impact analysis for a set of changed files.

Turns "these paths changed" into "this is what it means", by combining three
signals: what each file *is* (route, component, API handler, model, …), what
transitively imports it (from the dependency graph), and which product concerns
its path and contents touch (auth, payments, caching, …).

Every conclusion carries the evidence that produced it. Nothing is asserted
without a concrete reason, because this output drives which tests run and what
gets posted onto a pull request — a confident guess here becomes a wrong review
comment on someone's PR.
"""

from __future__ import annotations

import re
from dataclasses import asdict, dataclass, field

from app.services.dependency_graph import DependencyGraph

# -- File classification ---------------------------------------------------

FileKind = str  # route | page | component | api | model | service | hook | util | test | config | style | unknown

TEST_MARKERS = (".test.", ".spec.", "__tests__/", "/tests/", "tests/", "e2e/", "cypress/")
CONFIG_MARKERS = (
    "package.json",
    "tsconfig",
    "next.config",
    "tailwind.config",
    "docker-compose",
    "dockerfile",
    "requirements.txt",
    "alembic.ini",
    ".env",
    "pyproject.toml",
)


def classify_file(path: str) -> FileKind:
    """Classify by path convention. Order matters — tests win over everything."""
    # Leading slash so a top-level directory matches the same `/dir/` patterns
    # as a nested one: "components/x.tsx" and "src/components/x.tsx" both hit.
    lowered = f"/{path.lower().lstrip('/')}"

    if any(marker in lowered for marker in TEST_MARKERS):
        return "test"
    if any(marker in lowered for marker in CONFIG_MARKERS):
        return "config"
    if lowered.endswith((".css", ".scss", ".sass")):
        return "style"

    # Framework API handlers before generic route detection.
    if "/api/" in lowered or lowered.startswith("api/"):
        return "api"
    if re.search(r"(^|/)(routes?|router)\.py$", lowered) or "/routes/" in lowered:
        return "api"

    if re.search(r"(^|/)(page|layout|template)\.(tsx?|jsx?)$", lowered):
        return "route"
    if "/pages/" in lowered or lowered.startswith("pages/"):
        return "route"

    if re.search(r"(^|/)models?\.py$", lowered) or "/models/" in lowered or "/schemas" in lowered:
        return "model"
    if "/services/" in lowered or "/workers/" in lowered:
        return "service"
    if "/hooks/" in lowered or re.search(r"(^|/)use-[\w-]+\.(tsx?|jsx?)$", lowered):
        return "hook"
    if "/components/" in lowered:
        return "component"
    if "/lib/" in lowered or "/util/" in lowered or "/utils/" in lowered or "/helpers/" in lowered:
        return "util"

    return "unknown"


# -- Product concerns ------------------------------------------------------

# Each concern is (path signals, content signals). A path hit is strong
# evidence; a content hit alone is weaker and recorded as such.
CONCERNS: dict[str, tuple[tuple[str, ...], tuple[str, ...]]] = {
    "authentication": (
        ("auth", "login", "signup", "session", "password", "jwt", "oauth"),
        ("signin", "authenticate", "access_token", "bearer", "credential"),
    ),
    "authorization": (
        ("permission", "role", "rbac", "policy", "guard"),
        ("require_roles", "has_permission", "is_admin", "forbidden", "unauthorized"),
    ),
    "payments": (
        ("payment", "checkout", "billing", "invoice", "subscription", "stripe", "cart", "order"),
        ("charge", "refund", "coupon", "discount", "tax", "currency", "price"),
    ),
    "database": (
        ("model", "migration", "alembic", "schema", "repository"),
        ("select(", "insert(", "session.execute", "commit()", "create_engine"),
    ),
    "caching": (
        ("cache", "redis", "memo"),
        ("cache_key", "invalidate", "ttl", "revalidate"),
    ),
    "configuration": (
        ("config", "settings", ".env", "environment"),
        ("getenv", "process.env", "BaseSettings"),
    ),
    "api_contract": (
        ("api", "endpoint", "openapi", "swagger"),
        ("@router.", "fetch(", "axios", "httpx"),
    ),
    "security": (
        ("security", "crypto", "encrypt", "signature", "webhook"),
        ("hmac", "sha256", "fernet", "verify_signature", "sanitiz"),
    ),
}


def detect_concerns(path: str, source: str | None) -> dict[str, list[str]]:
    """Concern -> the evidence strings that triggered it."""
    lowered_path = path.lower()
    lowered_source = (source or "").lower()
    found: dict[str, list[str]] = {}

    for concern, (path_signals, content_signals) in CONCERNS.items():
        evidence: list[str] = []
        for signal in path_signals:
            if signal in lowered_path:
                evidence.append(f"path contains '{signal}'")
        if source:
            for signal in content_signals:
                if signal.lower() in lowered_source:
                    evidence.append(f"references '{signal}'")
        if evidence:
            # Cap so a file mentioning "price" fifty times cannot dominate.
            found[concern] = evidence[:4]

    return found


# -- Risk ------------------------------------------------------------------

# Weight per file kind: changing a model or API contract is riskier than a style.
KIND_RISK: dict[FileKind, int] = {
    "model": 30,
    "api": 28,
    "service": 24,
    "route": 20,
    "hook": 16,
    "component": 14,
    "config": 26,
    "util": 12,
    "style": 4,
    "test": 2,
    "unknown": 10,
}

CONCERN_RISK: dict[str, int] = {
    "payments": 30,
    "authentication": 26,
    "authorization": 24,
    "security": 24,
    "database": 20,
    "api_contract": 16,
    "configuration": 14,
    "caching": 10,
}


@dataclass
class ImpactedFile:
    path: str
    kind: FileKind
    change_type: str  # direct | dependent
    depth: int  # 0 for directly changed
    concerns: dict[str, list[str]] = field(default_factory=dict)
    risk: int = 0
    reasons: list[str] = field(default_factory=list)


@dataclass
class ImpactAnalysis:
    changed_files: list[str]
    impacted: list[ImpactedFile]
    concerns: dict[str, list[str]]
    risk_score: int
    risk_band: str
    summary: str
    counts: dict[str, int]
    dependency_graph: dict

    def to_dict(self) -> dict:
        return {
            "changed_files": self.changed_files,
            "impacted": [asdict(item) for item in self.impacted],
            "concerns": self.concerns,
            "risk_score": self.risk_score,
            "risk_band": self.risk_band,
            "summary": self.summary,
            "counts": self.counts,
            "dependency_graph": self.dependency_graph,
        }


def _band(score: int) -> str:
    if score >= 70:
        return "high"
    if score >= 35:
        return "medium"
    return "low"


def _summarise(
    changed: list[str],
    impacted: list[ImpactedFile],
    concerns: dict[str, list[str]],
    band: str,
) -> str:
    """A factual sentence, derived only from what was actually detected."""
    if not changed:
        return "No source changes were detected in this event."

    parts = [
        f"{len(changed)} changed {'file' if len(changed) == 1 else 'files'}",
    ]
    dependents = [item for item in impacted if item.change_type == "dependent"]
    if dependents:
        parts.append(f"{len(dependents)} dependent {'module' if len(dependents) == 1 else 'modules'}")

    kinds = sorted({item.kind for item in impacted if item.change_type == "direct" and item.kind != "unknown"})
    if kinds:
        parts.append(f"touching {', '.join(kinds)}")

    sentence = "Detected " + "; ".join(parts) + "."
    if concerns:
        named = ", ".join(sorted(concerns)[:4])
        sentence += f" Concerns raised: {named}."
    sentence += f" Overall regression risk assessed as {band}."
    return sentence


def analyze_impact(
    changed_files: list[str],
    graph: DependencyGraph,
    contents: dict[str, str] | None = None,
    *,
    max_depth: int = 3,
) -> ImpactAnalysis:
    """
    Produce the impact analysis for a change set.

    `contents` is optional: without it, classification and concerns fall back to
    path signals alone. The result is correspondingly less specific, and says so
    through the evidence attached to each finding rather than by pretending to
    the same confidence.
    """
    contents = contents or {}
    changed = sorted({path.replace("\\", "/") for path in changed_files if path})

    impacted: dict[str, ImpactedFile] = {}

    # Directly changed files.
    for path in changed:
        kind = classify_file(path)
        concerns = detect_concerns(path, contents.get(path))
        reasons = ["file was modified in this change set"]
        if kind != "unknown":
            reasons.append(f"classified as {kind}")
        impacted[path] = ImpactedFile(
            path=path,
            kind=kind,
            change_type="direct",
            depth=0,
            concerns=concerns,
            reasons=reasons,
        )

    # Files that transitively import something that changed.
    for path in changed:
        for dependent, depth in graph.dependents_of(path, max_depth=max_depth).items():
            existing = impacted.get(dependent)
            if existing and existing.change_type == "direct":
                continue  # a direct change outranks being a dependent
            if existing and existing.depth <= depth:
                continue
            kind = classify_file(dependent)
            impacted[dependent] = ImpactedFile(
                path=dependent,
                kind=kind,
                change_type="dependent",
                depth=depth,
                concerns=detect_concerns(dependent, contents.get(dependent)),
                reasons=[f"imports {path} ({depth} hop{'s' if depth != 1 else ''} away)"],
            )

    # Score. Direct changes carry full weight; dependents decay with distance.
    aggregate_concerns: dict[str, list[str]] = {}
    for item in impacted.values():
        base = KIND_RISK.get(item.kind, 10)
        concern_weight = max((CONCERN_RISK.get(c, 0) for c in item.concerns), default=0)
        if item.change_type == "direct":
            item.risk = min(100, base + concern_weight)
        else:
            item.risk = max(1, int((base + concern_weight) / (item.depth + 1)))
        if concern_weight:
            item.reasons.append(
                f"touches {max(item.concerns, key=lambda c: CONCERN_RISK.get(c, 0))}"
            )
        for concern, evidence in item.concerns.items():
            aggregate_concerns.setdefault(concern, [])
            for entry in evidence:
                marker = f"{item.path}: {entry}"
                if marker not in aggregate_concerns[concern]:
                    aggregate_concerns[concern].append(marker)

    ordered = sorted(impacted.values(), key=lambda item: (-item.risk, item.path))

    if ordered:
        # Highest single risk anchors the score; breadth nudges it upward, so a
        # wide but shallow change cannot outrank one critical model edit.
        top = ordered[0].risk
        breadth = min(25, len(ordered) * 2)
        risk_score = min(100, top + breadth)
    else:
        risk_score = 0

    band = _band(risk_score)
    counts = {
        "changed": len(changed),
        "impacted": len(ordered),
        "direct": sum(1 for item in ordered if item.change_type == "direct"),
        "dependent": sum(1 for item in ordered if item.change_type == "dependent"),
    }
    for kind in set(item.kind for item in ordered):
        counts[f"kind_{kind}"] = sum(1 for item in ordered if item.kind == kind)

    return ImpactAnalysis(
        changed_files=changed,
        impacted=ordered,
        concerns={k: v[:6] for k, v in sorted(aggregate_concerns.items())},
        risk_score=risk_score,
        risk_band=band,
        summary=_summarise(changed, ordered, aggregate_concerns, band),
        counts=counts,
        dependency_graph=graph.to_dict(),
    )
