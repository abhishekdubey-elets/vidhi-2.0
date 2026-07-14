"use client";

import ReactFlow, { Background, Controls, Handle, Position, type Edge, type Node, type NodeProps } from "reactflow";
import "reactflow/dist/style.css";
import { Bot, Database, GitBranch, Mail, Play, Slack, Split, Timer } from "lucide-react";

const nodes: Node[] = [
  { id: "trigger", type: "qa", position: { x: 0, y: 80 }, data: { icon: GitBranch, label: "PR Trigger", detail: "main branch" } },
  { id: "browser", type: "qa", position: { x: 220, y: 0 }, data: { icon: Play, label: "Browser Suite", detail: "312 tests" } },
  { id: "api", type: "qa", position: { x: 220, y: 160 }, data: { icon: Database, label: "API Contract", detail: "OpenAPI sync" } },
  { id: "condition", type: "qa", position: { x: 465, y: 80 }, data: { icon: Split, label: "Risk Gate", detail: "score < 35" } },
  { id: "ai", type: "qa", position: { x: 690, y: 0 }, data: { icon: Bot, label: "AI Repair", detail: "selector heal" } },
  { id: "delay", type: "qa", position: { x: 690, y: 160 }, data: { icon: Timer, label: "Retry Window", detail: "2 retries" } },
  { id: "slack", type: "qa", position: { x: 930, y: 40 }, data: { icon: Slack, label: "Slack Alert", detail: "qa-alerts" } },
  { id: "email", type: "qa", position: { x: 930, y: 170 }, data: { icon: Mail, label: "Release Report", detail: "PDF + Jira" } }
];

const edges: Edge[] = [
  { id: "e1", source: "trigger", target: "browser", animated: true },
  { id: "e2", source: "trigger", target: "api", animated: true },
  { id: "e3", source: "browser", target: "condition" },
  { id: "e4", source: "api", target: "condition" },
  { id: "e5", source: "condition", target: "ai" },
  { id: "e6", source: "condition", target: "delay" },
  { id: "e7", source: "ai", target: "slack" },
  { id: "e8", source: "delay", target: "email" }
];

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

export function WorkflowCanvas() {
  return (
    <div className="h-[520px] overflow-hidden rounded-lg border border-border bg-[#07100f]">
      <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView>
        <Background color="rgba(255,255,255,0.18)" gap={28} />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
