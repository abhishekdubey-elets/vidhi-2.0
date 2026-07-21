import {
  Boxes,
  Code2,
  Cpu,
  Eye,
  FileBarChart,
  GitPullRequest,
  LayoutDashboard,
  Network,
  Play,
  Plug,
  Settings,
  Sparkles,
  Stethoscope,
  Workflow
} from "lucide-react";
import type { LucideIcon } from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: LucideIcon;
  /** Shown in the command palette and sidebar tooltips. */
  description: string;
  /** Extra terms the command palette should match on. */
  keywords?: string[];
  shortcut?: string;
};

export type NavSection = {
  label: string;
  items: NavItem[];
};

/**
 * Grouped so the sidebar reads as a workflow — design tests, connect source,
 * run them, then automate — rather than an alphabetical list of CRUD screens.
 */
export const navSections: NavSection[] = [
  {
    label: "Overview",
    items: [
      {
        label: "Dashboard",
        href: "/dashboard",
        icon: LayoutDashboard,
        description: "Quality metrics, trends and recent activity",
        keywords: ["home", "metrics", "overview", "summary"],
        shortcut: "G then D"
      }
    ]
  },
  {
    label: "Author",
    items: [
      {
        label: "AI Generator",
        href: "/generator",
        icon: Sparkles,
        description: "Generate test cases from natural language requirements",
        keywords: ["ai", "generate", "llm", "openai", "scenarios"],
        shortcut: "G then A"
      },
      {
        label: "API Testing",
        href: "/api-testing",
        icon: Network,
        description: "Import an OpenAPI specification and generate contract tests",
        keywords: ["openapi", "swagger", "rest", "endpoints", "contract"],
        shortcut: "G then P"
      }
    ]
  },
  {
    label: "Source",
    items: [
      {
        label: "Repositories",
        href: "/repository-analysis",
        icon: Code2,
        description: "Analyse a connected repository for routes, components and APIs",
        keywords: ["github", "gitlab", "repo", "code", "analysis", "stack"],
        shortcut: "G then R"
      },
      {
        label: "Pull Requests",
        href: "/pull-requests",
        icon: GitPullRequest,
        description: "Open pull requests across connected repositories",
        keywords: ["pr", "merge", "review", "branch"]
      }
    ]
  },
  {
    label: "Quality",
    items: [
      {
        label: "Pipelines",
        href: "/pipelines",
        icon: Workflow,
        description: "Automated runs triggered by repository events",
        keywords: ["pipeline", "run", "ci", "plan", "timeline", "webhook", "automated"]
      },
      {
        label: "Executions",
        href: "/executions",
        icon: Play,
        description: "Test run history, pass rates and durations",
        keywords: ["runs", "ci", "results", "history", "jobs"],
        shortcut: "G then E"
      },
      {
        label: "Visual Regression",
        href: "/visual-regression",
        icon: Eye,
        description: "Screenshot baselines and visual diffs",
        keywords: ["screenshot", "diff", "baseline", "pixel", "snapshot"]
      },
      {
        label: "Release Reports",
        href: "/reports",
        icon: FileBarChart,
        description: "Release readiness, risk scores and quality summaries",
        keywords: ["release", "report", "risk", "readiness", "sign off"]
      }
    ]
  },
  {
    label: "Automate",
    items: [
      {
        label: "Workflow",
        href: "/workflow",
        icon: Workflow,
        description: "Define QA pipelines that run on repository events",
        keywords: ["pipeline", "automation", "trigger", "ci", "builder"]
      },
      {
        label: "Integrations",
        href: "/integrations",
        icon: Plug,
        description: "Connect GitHub, GitLab and other providers",
        keywords: ["github", "gitlab", "connect", "oauth", "webhook", "app"]
      }
    ]
  },
  {
    label: "System",
    items: [
      {
        label: "Workers",
        href: "/workers",
        icon: Cpu,
        description: "Worker health, queue depth and job throughput",
        keywords: ["worker", "queue", "jobs", "heartbeat", "supervisor", "infrastructure", "health", "dead letter"]
      },
      {
        label: "Diagnostics",
        href: "/diagnostics",
        icon: Stethoscope,
        description: "End-to-end health of every subsystem the pipeline depends on",
        keywords: ["diagnostics", "health", "status", "docker", "redis", "sandbox", "github app", "database", "openai"]
      }
    ]
  },
  {
    label: "Workspace",
    items: [
      {
        label: "Projects",
        href: "/projects",
        icon: Boxes,
        description: "Create and manage projects in this organization",
        keywords: ["project", "workspace", "create", "manage"]
      },
      {
        label: "Settings",
        href: "/settings",
        icon: Settings,
        description: "Organization, members, and connection settings",
        keywords: ["preferences", "team", "members", "account", "config"],
        shortcut: "G then S"
      }
    ]
  }
];

/** Flat list for the command palette and breadcrumb lookups. */
export const navItems: NavItem[] = navSections.flatMap((section) => section.items);

export function findNavItem(pathname: string): NavItem | undefined {
  return navItems.find((item) => pathname === item.href || pathname.startsWith(`${item.href}/`));
}

export function findNavSection(pathname: string): NavSection | undefined {
  return navSections.find((section) =>
    section.items.some((item) => pathname === item.href || pathname.startsWith(`${item.href}/`))
  );
}
