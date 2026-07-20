"use client";

import * as React from "react";
import ReactFlow, {
  addEdge,
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type ReactFlowInstance
} from "reactflow";
import "reactflow/dist/style.css";
import {
  Bell,
  Bot,
  FlaskConical,
  GitPullRequest,
  Globe2,
  Network,
  Shield,
  Split,
  Timer,
  Trash2,
  type LucideIcon
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

import {
  BLOCK_DEFAULTS,
  EDGE_DEFAULTS,
  type BlockKind,
  type PipelineDefinition,
  type PipelineNodeData
} from "@/components/workflow/definition";

/** Presentation layer over the shared block metadata. */
const BLOCK_ICONS: Record<BlockKind, { icon: LucideIcon; tone: string }> = {
  trigger: { icon: GitPullRequest, tone: "text-accent bg-accent/10" },
  browser: { icon: Globe2, tone: "text-primary bg-primary/10" },
  api: { icon: Network, tone: "text-info bg-info/10" },
  ai: { icon: Bot, tone: "text-chart-3 bg-chart-3/10" },
  security: { icon: Shield, tone: "text-danger bg-danger/10" },
  condition: { icon: Split, tone: "text-warning bg-warning/10" },
  delay: { icon: Timer, tone: "text-muted-foreground bg-surface-3" },
  notify: { icon: Bell, tone: "text-chart-5 bg-chart-5/10" },
  report: { icon: FlaskConical, tone: "text-success bg-success/10" }
};

export const BLOCKS = Object.fromEntries(
  (Object.keys(BLOCK_DEFAULTS) as BlockKind[]).map((kind) => [
    kind,
    { ...BLOCK_DEFAULTS[kind], ...BLOCK_ICONS[kind] }
  ])
) as Record<BlockKind, { label: string; detail: string; group: string; icon: LucideIcon; tone: string }>;


/**
 * Editable pipeline canvas.
 *
 * A pipeline's stored `definition` is a free-form JSON object; the shape this
 * editor reads and writes is defined in `./definition`, which stays free of
 * ReactFlow runtime imports so the page can load it without the graph library.
 */

function PipelineNode({ data, selected }: NodeProps<PipelineNodeData>) {
  const block = BLOCKS[data.kind] ?? BLOCKS.browser;
  const Icon = block.icon;
  const isTrigger = data.kind === "trigger";

  return (
    <div
      className={cn(
        "w-48 rounded-lg border bg-surface-1 p-3 shadow-sm transition-all duration-150",
        selected ? "border-primary shadow-ring-primary" : "border-border hover:shadow-md"
      )}
    >
      {/* A trigger starts the pipeline, so it takes no inbound connection. */}
      {!isTrigger ? (
        <Handle
          type="target"
          position={Position.Left}
          className="!size-2.5 !border-2 !border-surface-1 !bg-border-strong"
        />
      ) : null}

      <div className="flex items-center gap-2.5">
        <span className={cn("grid size-7 shrink-0 place-items-center rounded-md", block.tone)}>
          <Icon className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-medium">{data.label}</p>
          <p className="truncate text-2xs text-subtle-foreground">{data.detail}</p>
        </div>
      </div>

      <Handle
        type="source"
        position={Position.Right}
        className="!size-2.5 !border-2 !border-surface-1 !bg-primary"
      />
    </div>
  );
}

const nodeTypes = { pipeline: PipelineNode };

/** Left-to-right layered layout, used by the auto-arrange control. */
function autoLayout(nodes: Node<PipelineNodeData>[], edges: Edge[]): Node<PipelineNodeData>[] {
  const incoming = new Map<string, number>();
  nodes.forEach((node) => incoming.set(node.id, 0));
  edges.forEach((edge) => incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1));

  const depth = new Map<string, number>();
  const queue = nodes.filter((node) => (incoming.get(node.id) ?? 0) === 0).map((node) => node.id);
  queue.forEach((id) => depth.set(id, 0));

  const remaining = new Map(incoming);
  while (queue.length > 0) {
    const current = queue.shift()!;
    edges
      .filter((edge) => edge.source === current)
      .forEach((edge) => {
        depth.set(edge.target, Math.max(depth.get(edge.target) ?? 0, (depth.get(current) ?? 0) + 1));
        const left = (remaining.get(edge.target) ?? 1) - 1;
        remaining.set(edge.target, left);
        if (left === 0) queue.push(edge.target);
      });
  }

  const rowCursor = new Map<number, number>();
  return nodes.map((node) => {
    // Nodes inside a cycle never reach the queue; they land in column 0.
    const column = depth.get(node.id) ?? 0;
    const row = rowCursor.get(column) ?? 0;
    rowCursor.set(column, row + 1);
    return { ...node, position: { x: column * 240, y: row * 120 } };
  });
}

export function WorkflowCanvas({
  definition,
  onChange,
  readOnly = false,
  height = 520
}: {
  definition: PipelineDefinition;
  onChange?: (definition: PipelineDefinition) => void;
  readOnly?: boolean;
  height?: number;
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<PipelineNodeData>(definition.nodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(definition.edges);
  const [instance, setInstance] = React.useState<ReactFlowInstance | null>(null);
  const [selectedId, setSelectedId] = React.useState<string | null>(null);

  // Reset when a different pipeline is loaded into the editor.
  React.useEffect(() => {
    setNodes(definition.nodes);
    setEdges(definition.edges);
  }, [definition, setNodes, setEdges]);

  const onChangeRef = React.useRef(onChange);
  onChangeRef.current = onChange;

  React.useEffect(() => {
    onChangeRef.current?.({ nodes, edges });
  }, [nodes, edges]);

  const onConnect = React.useCallback(
    (connection: Connection) => {
      // A block connecting to itself is never a valid pipeline step.
      if (connection.source === connection.target) return;
      setEdges((current) => addEdge({ ...connection, ...EDGE_DEFAULTS }, current));
    },
    [setEdges]
  );

  const addBlock = React.useCallback(
    (kind: BlockKind) => {
      const block = BLOCKS[kind];
      const id = `${kind}-${Date.now().toString(36)}`;
      // Drop new blocks into the centre of the current viewport.
      const center = instance?.screenToFlowPosition
        ? instance.screenToFlowPosition({ x: window.innerWidth / 2, y: window.innerHeight / 2 })
        : { x: 120 + nodes.length * 40, y: 120 };

      setNodes((current) => [
        ...current,
        { id, type: "pipeline", position: center, data: { kind, label: block.label, detail: block.detail } }
      ]);
    },
    [instance, nodes.length, setNodes]
  );

  const removeSelected = React.useCallback(() => {
    if (!selectedId) return;
    setNodes((current) => current.filter((node) => node.id !== selectedId));
    setEdges((current) =>
      current.filter((edge) => edge.source !== selectedId && edge.target !== selectedId)
    );
    setSelectedId(null);
  }, [selectedId, setNodes, setEdges]);

  const arrange = React.useCallback(() => {
    setNodes((current) => autoLayout(current, edges));
    window.setTimeout(() => instance?.fitView({ padding: 0.2, duration: 300 }), 30);
  }, [edges, instance, setNodes]);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (readOnly) return;
    if ((event.key === "Delete" || event.key === "Backspace") && selectedId) {
      event.preventDefault();
      removeSelected();
    }
  };

  const grouped = React.useMemo(() => {
    const map = new Map<string, BlockKind[]>();
    (Object.keys(BLOCKS) as BlockKind[]).forEach((kind) => {
      const group = BLOCKS[kind].group;
      map.set(group, [...(map.get(group) ?? []), kind]);
    });
    return Array.from(map.entries());
  }, []);

  return (
    <div className="flex flex-col gap-3 lg:flex-row">
      {!readOnly ? (
        <div className="shrink-0 lg:w-44">
          <p className="mb-2 text-2xs font-semibold uppercase tracking-wider text-subtle-foreground">
            Blocks
          </p>
          <div className="space-y-3">
            {grouped.map(([group, kinds]) => (
              <div key={group}>
                <p className="mb-1 text-2xs text-subtle-foreground">{group}</p>
                <div className="flex flex-wrap gap-1.5 lg:flex-col">
                  {kinds.map((kind) => {
                    const block = BLOCKS[kind];
                    const Icon = block.icon;
                    return (
                      <button
                        key={kind}
                        type="button"
                        onClick={() => addBlock(kind)}
                        className="inline-flex items-center gap-2 rounded-md border border-border bg-surface-2 px-2 py-1.5 text-2xs font-medium transition hover:border-border-strong hover:bg-surface-3"
                      >
                        <span className={cn("grid size-5 place-items-center rounded", block.tone)}>
                          <Icon className="size-3" aria-hidden />
                        </span>
                        {block.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5 border-t border-border pt-3">
            <Button variant="secondary" size="xs" className="w-full" onClick={arrange}>
              <Network />
              Auto arrange
            </Button>
            <Button
              variant="danger-ghost"
              size="xs"
              className="w-full"
              onClick={removeSelected}
              disabled={!selectedId}
            >
              <Trash2 />
              Delete block
            </Button>
          </div>
        </div>
      ) : null}

      <div
        className="min-w-0 flex-1 overflow-hidden rounded-lg border border-border bg-surface-2"
        style={{ height }}
        onKeyDown={onKeyDown}
        tabIndex={-1}
      >
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={readOnly ? undefined : onNodesChange}
          onEdgesChange={readOnly ? undefined : onEdgesChange}
          onConnect={readOnly ? undefined : onConnect}
          onInit={setInstance}
          onSelectionChange={({ nodes: selection }) => setSelectedId(selection[0]?.id ?? null)}
          nodeTypes={nodeTypes}
          fitView
          minZoom={0.2}
          maxZoom={1.8}
          proOptions={{ hideAttribution: true }}
          nodesDraggable={!readOnly}
          nodesConnectable={!readOnly}
          elementsSelectable={!readOnly}
          deleteKeyCode={null}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="hsl(var(--border))" />
          <Controls
            showInteractive={false}
            className="!rounded-md !border !border-border !bg-surface-1 !shadow-sm [&>button]:!border-border [&>button]:!bg-surface-1 [&>button]:!fill-current [&>button]:!text-muted-foreground hover:[&>button]:!bg-surface-3"
          />
          <MiniMap
            pannable
            zoomable
            className="!rounded-md !border !border-border !bg-surface-1"
            maskColor="hsl(var(--surface-3) / 0.6)"
            nodeColor="hsl(var(--primary))"
          />
        </ReactFlow>
      </div>
    </div>
  );
}
