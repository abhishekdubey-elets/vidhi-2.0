"use client";

import * as React from "react";
import ReactFlow, {
  Background,
  BackgroundVariant,
  Controls,
  Handle,
  MiniMap,
  Position,
  type Edge,
  type Node,
  type NodeProps
} from "reactflow";
import "reactflow/dist/style.css";
import { FileText, MousePointerClick, SquareStack } from "lucide-react";
import { cn } from "@/lib/utils";
import type { ScanFlowEdge, ScanFlowNode } from "@/lib/api/types";

/**
 * Renders the crawler's `user_flow_graph` as a navigable diagram.
 *
 * Node positions are computed with a breadth-first layering from the root URL,
 * because the backend stores topology only — it emits no coordinates.
 */

type GraphNodeData = {
  label: string;
  url: string;
  forms: number;
  buttons: number;
  dropdowns: number;
  workflows: string[];
  depth: number;
  isRoot: boolean;
};

const COLUMN_WIDTH = 280;
const ROW_HEIGHT = 132;

function layout(nodes: ScanFlowNode[], edges: ScanFlowEdge[], rootUrl?: string) {
  const adjacency = new Map<string, string[]>();
  edges.forEach((edge) => {
    const list = adjacency.get(edge.source) ?? [];
    list.push(edge.target);
    adjacency.set(edge.source, list);
  });

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const depths = new Map<string, number>();

  // Prefer the declared root; fall back to the first node the crawl recorded.
  const root = (rootUrl && byId.has(rootUrl) ? rootUrl : undefined) ?? nodes[0]?.id;
  if (root) {
    const queue: [string, number][] = [[root, 0]];
    depths.set(root, 0);
    while (queue.length > 0) {
      const [current, depth] = queue.shift()!;
      (adjacency.get(current) ?? []).forEach((target) => {
        if (depths.has(target) || !byId.has(target)) return;
        depths.set(target, depth + 1);
        queue.push([target, depth + 1]);
      });
    }
  }

  // Pages unreachable from the root still deserve a column of their own.
  const maxDepth = Math.max(0, ...Array.from(depths.values()));
  nodes.forEach((node) => {
    if (!depths.has(node.id)) depths.set(node.id, maxDepth + 1);
  });

  const rowCursor = new Map<number, number>();

  const flowNodes: Node<GraphNodeData>[] = nodes.map((node) => {
    const depth = depths.get(node.id) ?? 0;
    const row = rowCursor.get(depth) ?? 0;
    rowCursor.set(depth, row + 1);

    return {
      id: node.id,
      type: "scanPage",
      position: { x: depth * COLUMN_WIDTH, y: row * ROW_HEIGHT },
      data: {
        label: node.label || node.url,
        url: node.url,
        forms: node.forms,
        buttons: node.buttons,
        dropdowns: node.dropdowns,
        workflows: node.workflows ?? [],
        depth,
        isRoot: node.id === root
      }
    };
  });

  const nodeIds = new Set(nodes.map((node) => node.id));
  const flowEdges: Edge[] = edges
    // Guard against edges pointing at pages that were never crawled.
    .filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target))
    .map((edge, index) => ({
      id: `${edge.source}->${edge.target}-${index}`,
      source: edge.source,
      target: edge.target,
      animated: false,
      style: { stroke: "hsl(var(--border-strong))", strokeWidth: 1.5 }
    }));

  return { flowNodes, flowEdges };
}

function ScanPageNode({ data, selected }: NodeProps<GraphNodeData>) {
  return (
    <div
      className={cn(
        "w-56 rounded-lg border bg-surface-1 p-3 shadow-sm transition-shadow",
        selected ? "border-primary shadow-ring-primary" : "border-border hover:shadow-md",
        data.isRoot && "border-primary/50"
      )}
    >
      <Handle type="target" position={Position.Left} className="!size-2 !border-0 !bg-border-strong" />

      <div className="flex items-center gap-1.5">
        {data.isRoot ? (
          <span className="shrink-0 rounded bg-primary/12 px-1.5 py-0.5 text-[0.5625rem] font-semibold uppercase tracking-wide text-primary">
            Root
          </span>
        ) : null}
        <p className="min-w-0 truncate text-xs font-medium" title={data.label}>
          {data.label}
        </p>
      </div>
      <p className="mt-0.5 truncate text-2xs text-subtle-foreground" title={data.url}>
        {data.url}
      </p>

      <div className="mt-2 flex items-center gap-2.5 text-2xs text-muted-foreground">
        <span className="inline-flex items-center gap-1" title={`${data.forms} forms`}>
          <FileText className="size-3" aria-hidden />
          {data.forms}
        </span>
        <span className="inline-flex items-center gap-1" title={`${data.buttons} buttons`}>
          <MousePointerClick className="size-3" aria-hidden />
          {data.buttons}
        </span>
        <span className="inline-flex items-center gap-1" title={`${data.dropdowns} dropdowns`}>
          <SquareStack className="size-3" aria-hidden />
          {data.dropdowns}
        </span>
      </div>

      {data.workflows.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {data.workflows.slice(0, 3).map((workflow) => (
            <span
              key={workflow}
              className="rounded bg-accent/10 px-1.5 py-0.5 text-[0.5625rem] font-medium text-accent"
            >
              {workflow}
            </span>
          ))}
          {data.workflows.length > 3 ? (
            <span className="text-[0.5625rem] text-subtle-foreground">+{data.workflows.length - 3}</span>
          ) : null}
        </div>
      ) : null}

      <Handle type="source" position={Position.Right} className="!size-2 !border-0 !bg-border-strong" />
    </div>
  );
}

const nodeTypes = { scanPage: ScanPageNode };

export function NavigationGraph({
  nodes,
  edges,
  rootUrl,
  onSelectPage,
  height = 520
}: {
  nodes: ScanFlowNode[];
  edges: ScanFlowEdge[];
  rootUrl?: string;
  onSelectPage?: (url: string) => void;
  height?: number;
}) {
  const { flowNodes, flowEdges } = React.useMemo(
    () => layout(nodes, edges, rootUrl),
    [nodes, edges, rootUrl]
  );

  return (
    <div
      className="overflow-hidden rounded-lg border border-border bg-surface-2"
      style={{ height }}
    >
      <ReactFlow
        nodes={flowNodes}
        edges={flowEdges}
        nodeTypes={nodeTypes}
        fitView
        minZoom={0.15}
        maxZoom={1.6}
        proOptions={{ hideAttribution: true }}
        onNodeClick={(_, node) => onSelectPage?.(node.id)}
        nodesDraggable
        nodesConnectable={false}
        elementsSelectable
      >
        <Background variant={BackgroundVariant.Dots} gap={22} size={1} color="hsl(var(--border))" />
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
  );
}
