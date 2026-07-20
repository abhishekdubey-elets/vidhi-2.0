import { Bot, GitBranch, Globe2, LayoutDashboard, Network, ShieldCheck } from "lucide-react";

/**
 * Landing-page feature copy.
 *
 * Each entry describes a capability that is actually implemented and reachable
 * in the product today. Claims for things the backend does not do — OCR, Figma
 * and video ingestion, self-healing selectors, Jira/Slack/Jenkins/S3
 * integrations — were removed rather than presented as shipped.
 *
 * The in-app navigation lives in `data/navigation.ts`.
 */
export const features = [
  {
    title: "AI test generation",
    description:
      "Turn a requirement, user story or defect report into functional, regression, smoke, negative and boundary cases for Playwright, Cypress, Selenium, Jest or manual execution.",
    icon: Bot
  },
  {
    title: "Website scanner",
    description:
      "Crawl same-origin pages to map navigation, forms, buttons, dropdowns and workflows, then track coverage against that baseline across scans.",
    icon: Globe2
  },
  {
    title: "API contract testing",
    description:
      "Import an OpenAPI or Swagger document and generate a success path, request validation, negative input and authentication case for every operation.",
    icon: Network
  },
  {
    title: "Repository analysis",
    description:
      "Connect GitHub or GitLab to index a branch's routes, components, API endpoints and existing test files, and track open pull requests.",
    icon: GitBranch
  },
  {
    title: "Execution and release reporting",
    description:
      "Record every run with pass rates, durations and browser coverage, then publish release reports with risk scores and executive summaries.",
    icon: LayoutDashboard
  },
  {
    title: "Organization controls",
    description:
      "Role-based access across admin, manager, QA engineer and developer, with encrypted provider credentials and signed inbound webhooks.",
    icon: ShieldCheck
  }
];
