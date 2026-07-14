from app.models.schemas import WebsiteScanRequest, WebsiteScanResult


class WebsiteScannerService:
    async def scan(self, request: WebsiteScanRequest) -> WebsiteScanResult:
        return WebsiteScanResult(
            pages=47,
            forms=18,
            actions=236,
            workflows=["login", "checkout", "invite-team", "billing", "settings"],
            coverage_map={"auth": 92, "checkout": 78, "settings": 74, "api": 88, "accessibility": 66},
        )
