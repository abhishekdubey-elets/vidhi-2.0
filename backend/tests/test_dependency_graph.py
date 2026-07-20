from app.services.dependency_graph import build_dependency_graph


def test_resolves_relative_typescript_imports():
    graph = build_dependency_graph({
        "app/checkout/page.tsx": 'import { Cart } from "./cart";\nimport Button from "../ui/button";',
        "app/checkout/cart.tsx": "export const Cart = () => null;",
        "app/ui/button.tsx": "export default function Button() { return null; }",
    })

    assert graph.imports["app/checkout/page.tsx"] == {"app/checkout/cart.tsx", "app/ui/button.tsx"}
    assert graph.imported_by["app/checkout/cart.tsx"] == {"app/checkout/page.tsx"}


def test_resolves_index_files_and_alias_imports():
    graph = build_dependency_graph({
        "src/app/page.tsx": 'import { api } from "@/lib/api";\nimport { Card } from "./widgets";',
        "src/lib/api/index.ts": "export const api = {};",
        "src/app/widgets/index.tsx": "export const Card = () => null;",
    }, alias_roots=("", "src"))

    assert graph.imports["src/app/page.tsx"] == {"src/lib/api/index.ts", "src/app/widgets/index.tsx"}


def test_bare_package_imports_are_unresolved_not_invented():
    """A third-party import must not become a graph edge."""
    graph = build_dependency_graph({
        "app/page.tsx": 'import React from "react";\nimport { z } from "zod";',
    })

    assert graph.imports["app/page.tsx"] == set()
    assert graph.unresolved["app/page.tsx"] == {"react", "zod"}


def test_resolves_python_absolute_and_relative_imports():
    graph = build_dependency_graph({
        "app/api/routes.py": "from app.services.scanner import scan\nfrom .deps import guard",
        "app/services/scanner.py": "def scan(): ...",
        "app/api/deps.py": "def guard(): ...",
    })

    assert graph.imports["app/api/routes.py"] == {"app/services/scanner.py", "app/api/deps.py"}


def test_require_and_dynamic_import_are_detected():
    graph = build_dependency_graph({
        "app/a.js": 'const b = require("./b");\nconst c = await import("./c");',
        "app/b.js": "module.exports = {};",
        "app/c.js": "export default {};",
    })

    assert graph.imports["app/a.js"] == {"app/b.js", "app/c.js"}


def test_dependents_are_transitive_and_depth_limited():
    graph = build_dependency_graph({
        "a.ts": 'import "./b";',
        "b.ts": 'import "./c";',
        "c.ts": 'import "./d";',
        "d.ts": "export const d = 1;",
    })

    # d <- c <- b <- a
    assert graph.dependents_of("d.ts", max_depth=3) == {"c.ts": 1, "b.ts": 2, "a.ts": 3}
    assert graph.dependents_of("d.ts", max_depth=1) == {"c.ts": 1}


def test_import_cycle_terminates():
    graph = build_dependency_graph({
        "a.ts": 'import "./b";',
        "b.ts": 'import "./a";',
    })

    assert graph.dependents_of("a.ts", max_depth=5) == {"b.ts": 1}


def test_serialised_graph_reports_counts_and_unresolved():
    graph = build_dependency_graph({
        "a.ts": 'import "./b";\nimport "lodash";',
        "b.ts": "export const b = 1;",
    })
    payload = graph.to_dict()

    assert payload["edges"] == [{"source": "a.ts", "target": "b.ts"}]
    assert payload["node_count"] == 2
    assert payload["unresolved"]["a.ts"] == ["lodash"]
