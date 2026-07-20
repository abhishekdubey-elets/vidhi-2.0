"""
Module dependency graph for a checked-out repository.

Answers the question the impact engine depends on: *if this file changed, what
else is affected?* Built by parsing import statements and resolving them against
the real file tree, so an edge only exists when one file genuinely imports
another. Unresolvable imports (bare package names, aliases we cannot map) are
recorded separately rather than guessed at — a fabricated edge would silently
widen the blast radius and cause the wrong tests to run.

Deliberately dependency-free and synchronous: it operates on a
`{path: contents}` mapping so it can be unit tested without a clone, and reused
by both the worker and the analysis API.
"""

from __future__ import annotations

import re
from collections import deque
from dataclasses import dataclass, field
from posixpath import normpath

# import x from "./y"  |  import "./y"  |  export … from "./y"
JS_IMPORT = re.compile(
    r"""(?:^|\n)\s*(?:import|export)\s+(?:[^'"]*?\sfrom\s+)?['"](?P<target>[^'"]+)['"]""",
    re.MULTILINE,
)
# require("./y")  |  import("./y")
JS_REQUIRE = re.compile(r"""(?:require|import)\s*\(\s*['"](?P<target>[^'"]+)['"]\s*\)""")

# from a.b import c  |  import a.b
PY_FROM = re.compile(r"""(?:^|\n)\s*from\s+(?P<target>[.\w]+)\s+import\s""", re.MULTILINE)
PY_IMPORT = re.compile(r"""(?:^|\n)\s*import\s+(?P<target>[.\w]+)""", re.MULTILINE)

JS_EXTENSIONS = (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs")
# Order matters: a bare "./x" should prefer x.ts over x/index.ts.
JS_RESOLUTION_SUFFIXES = (
    "",
    ".ts",
    ".tsx",
    ".js",
    ".jsx",
    ".mjs",
    ".cjs",
    "/index.ts",
    "/index.tsx",
    "/index.js",
    "/index.jsx",
)

MAX_TRAVERSAL_NODES = 5_000


@dataclass
class DependencyGraph:
    """Forward and reverse adjacency over repository-relative paths."""

    # file -> files it imports
    imports: dict[str, set[str]] = field(default_factory=dict)
    # file -> files that import it
    imported_by: dict[str, set[str]] = field(default_factory=dict)
    # imports we could not resolve to a file in the tree, kept for transparency
    unresolved: dict[str, set[str]] = field(default_factory=dict)

    @property
    def files(self) -> set[str]:
        return set(self.imports) | set(self.imported_by)

    def dependents_of(self, path: str, max_depth: int = 3) -> dict[str, int]:
        """
        Files that transitively import `path`, mapped to their hop distance.

        Depth-limited because blast radius decays: a file six hops from the
        change is rarely worth pulling into a targeted run, and unbounded
        traversal on a large monorepo is slow enough to matter in a webhook.
        """
        return self._traverse(self.imported_by, path, max_depth)

    def dependencies_of(self, path: str, max_depth: int = 3) -> dict[str, int]:
        """Files `path` transitively imports."""
        return self._traverse(self.imports, path, max_depth)

    @staticmethod
    def _traverse(adjacency: dict[str, set[str]], start: str, max_depth: int) -> dict[str, int]:
        seen: dict[str, int] = {}
        queue: deque[tuple[str, int]] = deque([(start, 0)])

        while queue:
            current, depth = queue.popleft()
            if depth >= max_depth or len(seen) >= MAX_TRAVERSAL_NODES:
                continue
            for neighbour in adjacency.get(current, ()):  # cycles are safe: `seen` gates re-entry
                if neighbour == start or neighbour in seen:
                    continue
                seen[neighbour] = depth + 1
                queue.append((neighbour, depth + 1))

        return seen

    def to_dict(self) -> dict:
        """JSON-serialisable form for persistence and the graph API."""
        edges = [
            {"source": source, "target": target}
            for source, targets in sorted(self.imports.items())
            for target in sorted(targets)
        ]
        return {
            "nodes": sorted(self.files),
            "edges": edges,
            "node_count": len(self.files),
            "edge_count": len(edges),
            "unresolved": {k: sorted(v) for k, v in sorted(self.unresolved.items()) if v},
        }


def _normalise(path: str) -> str:
    return path.replace("\\", "/").lstrip("./") if path.startswith("./") else path.replace("\\", "/")


def _resolve_relative_js(importer: str, target: str, known: set[str]) -> str | None:
    """Resolve a relative JS/TS specifier against the real file tree."""
    base = importer.rsplit("/", 1)[0] if "/" in importer else ""
    joined = normpath(f"{base}/{target}") if base else normpath(target)
    if joined.startswith(".."):
        return None
    for suffix in JS_RESOLUTION_SUFFIXES:
        candidate = f"{joined}{suffix}"
        if candidate in known:
            return candidate
    return None


def _resolve_aliased_js(target: str, known: set[str], alias_roots: tuple[str, ...]) -> str | None:
    """
    Resolve `@/foo/bar` style aliases.

    tsconfig paths are not parsed; instead the specifier is tried against the
    conventional source roots. A miss returns None and is recorded as
    unresolved rather than being force-matched onto a plausible file.
    """
    stripped = target[2:] if target.startswith("@/") else target
    for root in alias_roots:
        prefix = f"{root}/" if root else ""
        for suffix in JS_RESOLUTION_SUFFIXES:
            candidate = f"{prefix}{stripped}{suffix}"
            if candidate in known:
                return candidate
    return None


def _resolve_python(importer: str, target: str, known: set[str]) -> str | None:
    """Map a dotted Python module to a file, handling explicit relative imports."""
    if target.startswith("."):
        base = importer.rsplit("/", 1)[0] if "/" in importer else ""
        up = len(target) - len(target.lstrip("."))
        remainder = target[up:].replace(".", "/")
        parts = base.split("/") if base else []
        # A single leading dot is "this package"; each extra dot climbs one level.
        climb = up - 1
        if climb > len(parts):
            return None
        parts = parts[: len(parts) - climb] if climb else parts
        joined = "/".join([p for p in parts if p] + ([remainder] if remainder else []))
    else:
        joined = target.replace(".", "/")

    for suffix in (".py", "/__init__.py"):
        candidate = f"{joined}{suffix}"
        if candidate in known:
            return candidate
    return None


def build_dependency_graph(
    contents: dict[str, str],
    *,
    alias_roots: tuple[str, ...] = ("", "src", "app", "backend"),
) -> DependencyGraph:
    """
    Build the graph from a `{repository_relative_path: file_contents}` mapping.

    Only files present in `contents` become nodes, so the graph is always a
    faithful view of what was actually read — a partially fetched tree yields a
    smaller graph, never an invented one.
    """
    graph = DependencyGraph()
    known = set(contents)

    for path, source in contents.items():
        if not source:
            continue

        normalised = _normalise(path)
        targets: set[str] = set()
        unresolved: set[str] = set()

        if normalised.endswith(JS_EXTENSIONS):
            specifiers = {m.group("target") for m in JS_IMPORT.finditer(source)}
            specifiers |= {m.group("target") for m in JS_REQUIRE.finditer(source)}
            for specifier in specifiers:
                if specifier.startswith("."):
                    resolved = _resolve_relative_js(normalised, specifier, known)
                elif specifier.startswith("@/") or specifier.startswith("~/"):
                    resolved = _resolve_aliased_js(specifier, known, alias_roots)
                else:
                    # Bare specifier: a third-party package, not a repo file.
                    resolved = None
                if resolved and resolved != normalised:
                    targets.add(resolved)
                elif not resolved:
                    unresolved.add(specifier)

        elif normalised.endswith(".py"):
            specifiers = {m.group("target") for m in PY_FROM.finditer(source)}
            specifiers |= {m.group("target") for m in PY_IMPORT.finditer(source)}
            for specifier in specifiers:
                resolved = _resolve_python(normalised, specifier, known)
                if resolved and resolved != normalised:
                    targets.add(resolved)
                elif not resolved:
                    unresolved.add(specifier)
        else:
            continue

        if targets:
            graph.imports.setdefault(normalised, set()).update(targets)
            for target in targets:
                graph.imported_by.setdefault(target, set()).add(normalised)
        else:
            graph.imports.setdefault(normalised, set())

        if unresolved:
            graph.unresolved.setdefault(normalised, set()).update(unresolved)

    return graph
