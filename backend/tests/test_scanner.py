import httpx

from app.services.scanner import PageParser, build_coverage_map, classify_workflows, normalize_url, response_error_message


def test_page_parser_detects_navigation_and_controls():
    parser = PageParser("https://example.com/login")
    parser.feed(
        """
        <html>
          <head><title>Login</title></head>
          <body>
            <a href="/dashboard">Dashboard</a>
            <form action="/sessions" method="post">
              <input name="email" type="email" required />
              <input name="password" type="password" />
              <select name="team"></select>
              <button type="submit">Sign in</button>
            </form>
          </body>
        </html>
        """
    )

    page = parser.page
    assert page.title == "Login"
    assert "https://example.com/dashboard" in page.links
    assert len(page.forms) == 1
    assert len(page.inputs) == 2
    assert len(page.dropdowns) == 1
    assert len(page.buttons) == 1
    assert "auth" in classify_workflows(page)
    assert "form-submission" in classify_workflows(page)


def test_coverage_map_is_calculated_from_pages():
    parser = PageParser("https://example.com/checkout")
    parser.feed('<a href="/cart">Cart</a><form><input name="coupon"><button>Apply</button></form>')
    coverage = build_coverage_map([parser.page], classify_workflows(parser.page))

    assert coverage["pages"]["percent"] == 100
    assert coverage["navigation"]["covered"] == 1
    assert coverage["forms"]["covered"] == 1
    assert "checkout" in coverage["workflows"]


def test_normalize_url_rejects_non_pages():
    assert normalize_url("mailto:test@example.com") is None
    assert normalize_url("https://example.com/app.js") is None
    assert normalize_url("https://example.com/path#section") == "https://example.com/path"


def test_response_error_message_detects_cloudflare_challenge():
    response = httpx.Response(
        403,
        headers={"server": "cloudflare", "cf-mitigated": "challenge", "content-type": "text/html"},
        request=httpx.Request("GET", "https://example.com"),
    )

    assert response_error_message(response) == "Blocked by Cloudflare or a browser verification challenge"
