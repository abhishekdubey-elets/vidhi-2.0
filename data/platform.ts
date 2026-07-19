import {
  Activity,
  Bot,
  Boxes,
  Bug,
  ChartNoAxesCombined,
  Code2,
  Eye,
  FileSearch,
  GitPullRequest,
  Globe2,
  KanbanSquare,
  LockKeyhole,
  MessageSquareText,
  Network,
  Play,
  Radar,
  ShieldCheck,
  Sparkles,
  Workflow,
  Zap
} from "lucide-react";

export const navItems = [
  { label: "Dashboard", href: "/dashboard", icon: ChartNoAxesCombined },
  { label: "AI Generator", href: "/generator", icon: Sparkles },
  { label: "Website Scanner", href: "/scanner", icon: Globe2 },
  { label: "Executions", href: "/executions", icon: Play },
  { label: "Visual Regression", href: "/visual-regression", icon: Eye },
  { label: "API Testing", href: "/api-testing", icon: Network },
  { label: "Repository Analysis", href: "/repository-analysis", icon: Code2 },
  { label: "Pull Requests", href: "/pull-requests", icon: GitPullRequest },
  { label: "Workflow Builder", href: "/workflow", icon: Workflow },
  { label: "Reports", href: "/reports", icon: FileSearch },
  { label: "Settings", href: "/settings", icon: KanbanSquare }
];

export const features = [
  {
    title: "AI test generation",
    description: "Turn PRDs, stories, URLs, OpenAPI specs, Figma flows, videos, and screenshots into Playwright, Cypress, Selenium, and manual suites.",
    icon: Bot
  },
  {
    title: "Autonomous explorer",
    description: "Crawl routes, understand forms, map navigation, discover workflows, and build live coverage maps.",
    icon: Radar
  },
  {
    title: "Self-healing execution",
    description: "Run parallel browser, API, visual, responsive, and accessibility tests with selector repair and AI triage.",
    icon: Zap
  },
  {
    title: "Bug intelligence",
    description: "Generate reproducible bug reports with logs, screenshots, recordings, root cause hypotheses, and release risk.",
    icon: Bug
  },
  {
    title: "Enterprise workflow",
    description: "Connect GitHub, GitLab, Jira, Slack, Jenkins, Bitbucket, Azure DevOps, S3, Stripe, and MCP tools.",
    icon: Boxes
  },
  {
    title: "Security and governance",
    description: "RBAC, audit logs, API keys, usage limits, secrets isolation, security checks, and organization controls.",
    icon: ShieldCheck
  }
];

export const pipelineBlocks = [
  { title: "Trigger", subtitle: "Pull request opened", icon: GitPullRequest, tone: "cyan" },
  { title: "Browser", subtitle: "Chrome, Firefox, Safari", icon: Globe2, tone: "green" },
  { title: "API", subtitle: "OpenAPI contract tests", icon: Code2, tone: "cyan" },
  { title: "AI", subtitle: "Generate missing cases", icon: Sparkles, tone: "amber" },
  { title: "Security", subtitle: "XSS, SQLi, headers", icon: LockKeyhole, tone: "red" },
  { title: "Notify", subtitle: "Slack and Jira report", icon: MessageSquareText, tone: "green" }
];

export const roles = ["Admin", "Developer", "QA Engineer", "Manager", "Client"];
