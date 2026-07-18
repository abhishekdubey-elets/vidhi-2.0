"use client";

import ReactFlow, { Background, Controls, Handle, Position, type Edge, type Node, type NodeProps } from "reactflow";
import "reactflow/dist/style.css";
import { Bot, Database, GitBranch, Mail, Play, Slack, Split, Timer } from "lucide-react";

const iconMap = { Bot, Database, GitBranch, Mail, Play, Slack, Split, Timer };

function QaNode({ data }: NodeProps) {
  const Icon = data.icon;
  return (
    <div className="w-44 rounded-lg border border-border bg-[#091413] p-3 shadow-soft">
      <Handle type="target" position={Position.Left} className="!bg-primary" />
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-md bg-primary/12 text-primary">
          <Icon className="h-4 w-4" />
        </span>
        <div>
          <div className="text-sm font-medium">{data.label}</div>
          <div className="text-xs text-muted-foreground">{data.detail}</div>
        </div>
      </div>
      <Handle type="source" position={Position.Right} className="!bg-primary" />
    </div>
  );
}

const nodeTypes = { qa: QaNode };

export function WorkflowCanvas({ definition }: { definition: { nodes?: Node[]; edges?: Edge[] } }) {
  const nodes = (definition.nodes ?? []).map((node) => ({
    ...node,
    type: "qa",
    data: {
      ...node.data,
      icon: iconMap[(node.data?.icon as keyof typeof iconMap) ?? "Play"] ?? Play
    }
  }));
  const edges = definition.edges ?? [];

  return (
    <div className="h-[520px] overflow-hidden rounded-lg border border-border bg-[#07100f]">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView>
        <Background color="rgba(255,255,255,0.18)" gap={28} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
