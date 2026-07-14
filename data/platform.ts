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

export const dashboardStats = [
  { label: "Total tests", value: "18,426", delta: "+14.2%", tone: "green" },
  { label: "Pass rate", value: "96.8%", delta: "+3.1%", tone: "green" },
  { label: "Coverage", value: "84%", delta: "+9.4%", tone: "cyan" },
  { label: "Flaky tests", value: "23", delta: "-31%", tone: "amber" },
  { label: "Mean runtime", value: "8m 42s", delta: "-18%", tone: "green" },
  { label: "Risk score", value: "Low", delta: "12/100", tone: "cyan" }
] as const;

export const recentRuns = [
  { id: "RUN-2417", suite: "Checkout regression", branch: "release/2.8", status: "Passed", duration: "6m 18s", browser: "Chrome" },
  { id: "RUN-2416", suite: "Auth smoke", branch: "main", status: "Failed", duration: "2m 04s", browser: "Firefox" },
  { id: "RUN-2415", suite: "API contract", branch: "main", status: "Passed", duration: "1m 48s", browser: "API" },
  { id: "RUN-2414", suite: "Mobile visual", branch: "feature/cart", status: "Review", duration: "9m 33s", browser: "Safari" }
];

export const aiSuggestions = [
  "Add negative tests for coupon stacking and expired promotion windows.",
  "Prioritize checkout, billing, and invite flows for the next release.",
  "Repair 11 selectors by anchoring to accessible names instead of CSS classes.",
  "Investigate increased LCP on product detail pages after image carousel changes."
];

export const pipelineBlocks = [
  { title: "Trigger", subtitle: "Pull request opened", icon: GitPullRequest, tone: "cyan" },
  { title: "Browser", subtitle: "Chrome, Firefox, Safari", icon: Globe2, tone: "green" },
  { title: "API", subtitle: "OpenAPI contract tests", icon: Code2, tone: "cyan" },
  { title: "AI", subtitle: "Generate missing cases", icon: Sparkles, tone: "amber" },
  { title: "Security", subtitle: "XSS, SQLi, headers", icon: LockKeyhole, tone: "red" },
  { title: "Notify", subtitle: "Slack and Jira report", icon: MessageSquareText, tone: "green" }
];

export const coverageData = [
  { name: "Auth", value: 92 },
  { name: "Billing", value: 86 },
  { name: "Checkout", value: 78 },
  { name: "Settings", value: 74 },
  { name: "API", value: 88 },
  { name: "A11y", value: 66 }
];

export const trendData = [
  { name: "Mon", passed: 420, failed: 18, flaky: 9 },
  { name: "Tue", passed: 460, failed: 12, flaky: 7 },
  { name: "Wed", passed: 488, failed: 16, flaky: 8 },
  { name: "Thu", passed: 510, failed: 9, flaky: 5 },
  { name: "Fri", passed: 536, failed: 7, flaky: 4 },
  { name: "Sat", passed: 380, failed: 5, flaky: 3 },
  { name: "Sun", passed: 392, failed: 6, flaky: 3 }
];

export const roles = ["Admin", "Developer", "QA Engineer", "Manager", "Client"];
