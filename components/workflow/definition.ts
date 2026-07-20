import type { Edge, Node } from "reactflow";

/**
 * Pipeline definition types and pure helpers.
 *
 * Kept free of any ReactFlow *runtime* import — only type-only imports, which
 * are erased at build time. The workflow page needs `parseDefinition` and
 * `TEMPLATES` to render its sidebar, and pulling those from the canvas module
 * would drag the whole graph library into the page bundle and defeat the
 * dynamic import.
 */

export type BlockKind =
  | "trigger"
  | "browser"
  | "api"
  | "ai"
  | "security"
  | "condition"
  | "delay"
  | "notify"
  | "report";

/** Labels and grouping only; the canvas layers icons and colours on top. */
export const BLOCK_DEFAULTS: Record<BlockKind, { label: string; detail: string; group: string }> = {
  trigger: { label: "Trigger", detail: "Pull request opened", group: "Start" },
  browser: { label: "Browser suite", detail: "Cross-browser run", group: "Execute" },
  api: { label: "API contract", detail: "OpenAPI checks", group: "Execute" },
  ai: { label: "AI generation", detail: "Fill coverage gaps", group: "Execute" },
  security: { label: "Security scan", detail: "Headers and injection", group: "Execute" },
  condition: { label: "Condition", detail: "Branch on result", group: "Control" },
  delay: { label: "Retry window", detail: "Wait and retry", group: "Control" },
  notify: { label: "Notify", detail: "Alert the team", group: "Finish" },
  report: { label: "Release report", detail: "Publish summary", group: "Finish" }
};

export type PipelineNodeData = {
  kind: BlockKind;
  label: string;
  detail: string;
};

export type PipelineDefinition = {
  nodes: Node<PipelineNodeData>[];
  edges: Edge[];
};

/**
 * `MarkerType.ArrowClosed` inlined as its string value so this module needs no
 * runtime import from ReactFlow.
 */
const EDGE_DEFAULTS = {
  animated: true,
  markerEnd: { type: "arrowclosed" as const, width: 16, height: 16 },
  style: { stroke: "hsl(var(--border-strong))", strokeWidth: 1.75 }
};

/** Narrows an arbitrary stored definition to the shape the editor understands. */
export function parseDefinition(definition: Record<string, unknown> | undefined): PipelineDefinition {
  const rawNodes = Array.isArray(definition?.nodes) ? definition.nodes : [];
  const rawEdges = Array.isArray(definition?.edges) ? definition.edges : [];

  const nodes = rawNodes
    .filter((node): node is Record<string, unknown> => Boolean(node) && typeof node === "object")
    .map((node, index) => {
      const data = (node.data ?? {}) as Partial<PipelineNodeData>;
      const kind = (data.kind && data.kind in BLOCK_DEFAULTS ? data.kind : "browser") as BlockKind;
      const position = (node.position ?? {}) as { x?: number; y?: number };
      return {
        id: String(node.id ?? `node-${index}`),
        type: "pipeline",
        position: {
          x: typeof position.x === "number" ? position.x : index * 220,
          y: typeof position.y === "number" ? position.y : 0
        },
        data: {
          kind,
          label: String(data.label ?? BLOCK_DEFAULTS[kind].label),
          detail: String(data.detail ?? BLOCK_DEFAULTS[kind].detail)
        }
      } satisfies Node<PipelineNodeData>;
    });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = rawEdges
    .filter((edge): edge is Record<string, unknown> => Boolean(edge) && typeof edge === "object")
    // Drop dangling edges rather than letting ReactFlow warn about them.
    .filter((edge) => nodeIds.has(String(edge.source)) && nodeIds.has(String(edge.target)))
    .map((edge, index) => ({
      id: String(edge.id ?? `edge-${index}`),
      source: String(edge.source),
      target: String(edge.target),
      ...EDGE_DEFAULTS
    })) as Edge[];

  return { nodes, edges };
}

/** Serialises the canvas back to the minimal JSON the API stores. */
export function serializeDefinition(definition: PipelineDefinition): Record<string, unknown> {
  return {
    nodes: definition.nodes.map((node) => ({
      id: node.id,
      position: node.position,
      data: node.data
    })),
    edges: definition.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target
    }))
  };
}

export { EDGE_DEFAULTS };

/** Starting points offered when a project has no pipelines yet. */
export const TEMPLATES: {
  id: string;
  name: string;
  description: string;
  definition: PipelineDefinition;
}[] = [
  {
    id: "pr-gate",
    name: "Pull request gate",
    description: "Run browser and API suites on every pull request, then report.",
    definition: parseDefinition({
      nodes: [
        { id: "trigger-1", position: { x: 0, y: 120 }, data: { kind: "trigger", label: "Pull request", detail: "opened or synchronised" } },
        { id: "browser-1", position: { x: 240, y: 40 }, data: { kind: "browser", label: "Browser suite", detail: "Chromium, Firefox, WebKit" } },
        { id: "api-1", position: { x: 240, y: 200 }, data: { kind: "api", label: "API contract", detail: "OpenAPI checks" } },
        { id: "condition-1", position: { x: 480, y: 120 }, data: { kind: "condition", label: "All green?", detail: "Gate on failures" } },
        { id: "notify-1", position: { x: 720, y: 40 }, data: { kind: "notify", label: "Notify", detail: "Alert on failure" } },
        { id: "report-1", position: { x: 720, y: 200 }, data: { kind: "report", label: "Release report", detail: "Publish summary" } }
      ],
      edges: [
        { id: "e1", source: "trigger-1", target: "browser-1" },
        { id: "e2", source: "trigger-1", target: "api-1" },
        { id: "e3", source: "browser-1", target: "condition-1" },
        { id: "e4", source: "api-1", target: "condition-1" },
        { id: "e5", source: "condition-1", target: "notify-1" },
        { id: "e6", source: "condition-1", target: "report-1" }
      ]
    })
  },
  {
    id: "nightly",
    name: "Nightly regression",
    description: "Full regression pass with AI coverage top-up and a retry window.",
    definition: parseDefinition({
      nodes: [
        { id: "trigger-2", position: { x: 0, y: 100 }, data: { kind: "trigger", label: "Nightly", detail: "Scheduled run" } },
        { id: "ai-2", position: { x: 240, y: 100 }, data: { kind: "ai", label: "AI generation", detail: "Fill coverage gaps" } },
        { id: "browser-2", position: { x: 480, y: 20 }, data: { kind: "browser", label: "Regression suite", detail: "Full pass" } },
        { id: "delay-2", position: { x: 480, y: 180 }, data: { kind: "delay", label: "Retry window", detail: "Retry failures twice" } },
        { id: "report-2", position: { x: 720, y: 100 }, data: { kind: "report", label: "Release report", detail: "Nightly summary" } }
      ],
      edges: [
        { id: "n1", source: "trigger-2", target: "ai-2" },
        { id: "n2", source: "ai-2", target: "browser-2" },
        { id: "n3", source: "browser-2", target: "delay-2" },
        { id: "n4", source: "delay-2", target: "report-2" }
      ]
    })
  },
  {
    id: "security",
    name: "Pre-release security sweep",
    description: "Security scan gated before publishing a release report.",
    definition: parseDefinition({
      nodes: [
        { id: "trigger-3", position: { x: 0, y: 80 }, data: { kind: "trigger", label: "Release branch", detail: "Tag pushed" } },
        { id: "security-3", position: { x: 240, y: 80 }, data: { kind: "security", label: "Security scan", detail: "Headers, XSS, SQLi" } },
        { id: "condition-3", position: { x: 480, y: 80 }, data: { kind: "condition", label: "Risk gate", detail: "Block on critical" } },
        { id: "report-3", position: { x: 720, y: 80 }, data: { kind: "report", label: "Release report", detail: "Sign-off summary" } }
      ],
      edges: [
        { id: "s1", source: "trigger-3", target: "security-3" },
        { id: "s2", source: "security-3", target: "condition-3" },
        { id: "s3", source: "condition-3", target: "report-3" }
      ]
    })
  }
];
