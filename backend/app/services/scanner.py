from __future__ import annotations

from collections import deque
from dataclasses import dataclass, field
from html.parser import HTMLParser
from urllib.parse import urldefrag, urljoin, urlparse

import httpx


BROWSER_HEADERS = {
    "accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    "accept-language": "en-US,en;q=0.9",
    "cache-control": "no-cache",
    "user-agent": (
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36"
    ),
}
INTERACTIVE_INPUT_TYPES = {"button", "submit", "reset", "checkbox", "radio", "file", "image"}
WORKFLOW_KEYWORDS = {
    "auth": ("login", "signin", "signup", "register", "password", "logout", "account"),
    "checkout": ("cart", "checkout", "payment", "order", "billing", "shipping"),
    "search": ("search", "filter", "query"),
    "profile": ("profile", "settings", "preferences", "team", "invite"),
    "content": ("create", "edit", "upload", "download", "delete"),
}
STATIC_SUFFIXES = (
    ".css",
    ".js",
    ".mjs",
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".svg",
    ".ico",
    ".pdf",
    ".zip",
    ".mp4",
    ".webm",
    ".woff",
    ".woff2",
)


@dataclass
class PageScan:
    url: str
    title: str | None = None
    links: set[str] = field(default_factory=set)
    forms: list[dict] = field(default_factory=list)
    buttons: list[dict] = field(default_factory=list)
    dropdowns: list[dict] = field(default_factory=list)
    inputs: list[dict] = field(default_factory=list)
    headings: list[str] = field(default_factory=list)


class PageParser(HTMLParser):
    def __init__(self, base_url: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.page = PageScan(url=base_url)
        self._current_form: dict | None = None
        self._current_button: dict | None = None
        self._current_heading: str | None = None
        self._in_title = False
        self._title_chunks: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attributes = {key.lower(): value or "" for key, value in attrs}

        if tag == "title":
            self._in_title = True
            return

        if tag in {"h1", "h2"}:
            self._current_heading = ""
            return

        if tag == "a" and attributes.get("href"):
            normalized = normalize_url(urljoin(self.base_url, attributes["href"]))
            if normalized:
                self.page.links.add(normalized)
            return

        if tag == "form":
            self._current_form = {
                "action": normalize_url(urljoin(self.base_url, attributes.get("action", ""))) or self.base_url,
                "method": (attributes.get("method") or "get").lower(),
                "inputs": [],
                "buttons": [],
                "dropdowns": [],
            }
            self.page.forms.append(self._current_form)
            return

        if tag in {"input", "textarea"}:
            input_type = (attributes.get("type") or ("textarea" if tag == "textarea" else "text")).lower()
            control = {
                "tag": tag,
                "type": input_type,
                "name": attributes.get("name") or attributes.get("id") or "",
                "label": attributes.get("aria-label") or attributes.get("placeholder") or "",
                "required": "required" in attributes,
            }
            self.page.inputs.append(control)
            if self._current_form is not None:
                self._current_form["inputs"].append(control)
            if tag == "input" and input_type in INTERACTIVE_INPUT_TYPES:
                self._add_button(attributes, input_type)
            return

        if tag == "button":
            self._add_button(attributes, attributes.get("type") or "button")
            self._current_button = self.page.buttons[-1]
            return

        if tag == "select":
            dropdown = {
                "name": attributes.get("name") or attributes.get("id") or "",
                "label": attributes.get("aria-label") or "",
                "required": "required" in attributes,
            }
            self.page.dropdowns.append(dropdown)
            if self._current_form is not None:
                self._current_form["dropdowns"].append(dropdown)
            return

        role = attributes.get("role", "").lower()
        if role in {"button", "combobox", "menu", "menuitem"}:
            if role == "combobox":
                self.page.dropdowns.append({"name": attributes.get("id", ""), "label": attributes.get("aria-label", ""), "required": False})
            else:
                self._add_button(attributes, role)

    def handle_endtag(self, tag: str) -> None:
        if tag == "title":
            self._in_title = False
            title = " ".join("".join(self._title_chunks).split())
            self.page.title = title or None
            return
        if tag == "form":
            self._current_form = None
            return
        if tag == "button":
            self._current_button = None
            return
        if tag in {"h1", "h2"} and self._current_heading is not None:
            heading = " ".join(self._current_heading.split())
            if heading:
                self.page.headings.append(heading)
            self._current_heading = None

    def handle_data(self, data: str) -> None:
        if self._in_title:
            self._title_chunks.append(data)
        if self._current_button is not None:
            text = " ".join(data.split())
            if text:
                self._current_button["text"] = text
        if self._current_heading is not None:
            self._current_heading += data

    def _add_button(self, attributes: dict[str, str], button_type: str) -> None:
        button = {
            "type": button_type,
            "name": attributes.get("name") or attributes.get("id") or "",
            "text": attributes.get("aria-label") or attributes.get("value") or "",
        }
        self.page.buttons.append(button)
        if self._current_form is not None:
            self._current_form["buttons"].append(button)


def normalize_url(url: str) -> str | None:
    if not url:
        return None
    url, _fragment = urldefrag(url.strip())
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        return None
    if parsed.path.lower().endswith(STATIC_SUFFIXES):
        return None
    return parsed._replace(query="", fragment="").geturl().rstrip("/") or parsed.geturl()


def same_origin(url: str, origin: str) -> bool:
    parsed = urlparse(url)
    root = urlparse(origin)
    return parsed.scheme == root.scheme and parsed.netloc == root.netloc


def response_error_message(response: httpx.Response) -> str:
    server = response.headers.get("server", "").lower()
    mitigated = response.headers.get("cf-mitigated", "").lower()
    content_type = response.headers.get("content-type", "unknown content type")

    if response.status_code == 403 and (mitigated == "challenge" or "cloudflare" in server):
        return "Blocked by Cloudflare or a browser verification challenge"
    if response.status_code in {401, 403}:
        return "Access denied by the target site"
    if response.status_code == 429:
        return "Rate limited by the target site"
    if response.status_code >= 400:
        return f"HTTP {response.status_code} from target site"
    return f"Skipped non-HTML response ({content_type})"


def classify_workflows(page: PageScan) -> set[str]:
    haystack = " ".join(
        [
            urlparse(page.url).path,
            page.title or "",
            " ".join(page.headings),
            " ".join(form.get("action", "") for form in page.forms),
            " ".join(control.get("name", "") + " " + control.get("label", "") for control in page.inputs),
            " ".join(button.get("text", "") + " " + button.get("name", "") for button in page.buttons),
        ]
    ).lower()
    workflows = {name for name, keywords in WORKFLOW_KEYWORDS.items() if any(keyword in haystack for keyword in keywords)}
    if page.forms:
        workflows.add("form-submission")
    if page.dropdowns:
        workflows.add("selection")
    return workflows


def build_coverage_map(pages: list[PageScan], workflows: set[str]) -> dict:
    total_pages = max(len(pages), 1)
    pages_with_forms = sum(1 for page in pages if page.forms)
    pages_with_buttons = sum(1 for page in pages if page.buttons)
    pages_with_dropdowns = sum(1 for page in pages if page.dropdowns)
    pages_with_navigation = sum(1 for page in pages if page.links)

    return {
        "pages": {"covered": len(pages), "total": len(pages), "percent": 100 if pages else 0},
        "navigation": {"covered": pages_with_navigation, "total": total_pages, "percent": round((pages_with_navigation / total_pages) * 100)},
        "forms": {"covered": pages_with_forms, "total": total_pages, "percent": round((pages_with_forms / total_pages) * 100)},
        "buttons": {"covered": pages_with_buttons, "total": total_pages, "percent": round((pages_with_buttons / total_pages) * 100)},
        "dropdowns": {"covered": pages_with_dropdowns, "total": total_pages, "percent": round((pages_with_dropdowns / total_pages) * 100)},
        "workflows": sorted(workflows),
    }


class WebsiteScanner:
    async def scan(self, url: str, max_pages: int = 50, max_depth: int = 4) -> dict:
        start_url = normalize_url(url)
        if start_url is None:
            raise ValueError("URL must be an HTTP or HTTPS page")

        visited: set[str] = set()
        queue: deque[tuple[str, int]] = deque([(start_url, 0)])
        pages: list[PageScan] = []
        edges: set[tuple[str, str]] = set()
        errors: list[dict] = []

        async with httpx.AsyncClient(
            follow_redirects=True,
            timeout=httpx.Timeout(12.0),
            headers=BROWSER_HEADERS,
        ) as client:
            while queue and len(visited) < max_pages:
                current, depth = queue.popleft()
                if current in visited or depth > max_depth or not same_origin(current, start_url):
                    continue
                visited.add(current)

                try:
                    response = await client.get(current)
                    content_type = response.headers.get("content-type", "")
                    if response.status_code >= 400:
                        errors.append({"url": current, "status": response.status_code, "message": response_error_message(response)})
                        continue
                    if "text/html" not in content_type:
                        errors.append({"url": current, "status": response.status_code, "message": response_error_message(response)})
                        continue
                except httpx.HTTPError as exc:
                    errors.append({"url": current, "message": str(exc)})
                    continue

                parser = PageParser(str(response.url))
                parser.feed(response.text)
                page = parser.page
                page.url = normalize_url(str(response.url)) or current
                pages.append(page)

                for link in sorted(page.links):
                    if same_origin(link, start_url):
                        edges.add((page.url, link))
                        if link not in visited and len(visited) + len(queue) < max_pages:
                            queue.append((link, depth + 1))

        workflows = set().union(*(classify_workflows(page) for page in pages)) if pages else set()
        nodes = [
            {
                "id": page.url,
                "label": page.title or urlparse(page.url).path or "/",
                "url": page.url,
                "forms": len(page.forms),
                "buttons": len(page.buttons),
                "dropdowns": len(page.dropdowns),
                "workflows": sorted(classify_workflows(page)),
            }
            for page in pages
        ]

        return {
            "status": "completed_with_errors" if errors else "completed",
            "pages_crawled": len(pages),
            "forms_detected": sum(len(page.forms) for page in pages),
            "buttons_detected": sum(len(page.buttons) for page in pages),
            "dropdowns_detected": sum(len(page.dropdowns) for page in pages),
            "workflows_detected": len(workflows),
            "user_flow_graph": {
                "nodes": nodes,
                "edges": [{"source": source, "target": target} for source, target in sorted(edges)],
            },
            "application_map": {
                "root_url": start_url,
                "pages": [
                    {
                        "url": page.url,
                        "title": page.title,
                        "headings": page.headings,
                        "forms": page.forms,
                        "buttons": page.buttons,
                        "dropdowns": page.dropdowns,
                        "outbound_links": sorted(link for link in page.links if same_origin(link, start_url)),
                    }
                    for page in pages
                ],
            },
            "coverage_map": build_coverage_map(pages, workflows),
            "errors": errors,
        }
