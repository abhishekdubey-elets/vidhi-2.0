from app.models.schemas import GeneratedTest, GenerateTestsRequest, TestFramework


class AITestService:
    async def generate_tests(self, request: GenerateTestsRequest) -> list[GeneratedTest]:
        framework = request.frameworks[0] if request.frameworks else TestFramework.playwright
        return [
            GeneratedTest(
                title="Valid checkout with saved payment and coupon",
                framework=framework,
                category="functional",
                priority="high",
                code=(
                    "test('checkout with valid coupon', async ({ page }) => {"
                    " await page.goto('/checkout');"
                    " await page.getByLabel('Promo code').fill('QA20');"
                    " await page.getByRole('button', { name: 'Apply' }).click();"
                    "});"
                ),
                traceability=["coupon validation", "saved payment", "order confirmation"],
            ),
            GeneratedTest(
                title="Reject expired coupon",
                framework=framework,
                category="negative",
                priority="medium",
                code="test('expired coupon shows validation error', async ({ page }) => {});",
                traceability=["coupon validation"],
            ),
        ]

    async def summarize_failure(self, logs: str) -> dict[str, str]:
        return {
            "possible_reason": "Cart total calculation changed after promotion service update.",
            "affected_files": "cart/summary.tsx, promotions/apply_coupon.py",
            "possible_fix": "Centralize discount rounding and assert by accessible total label.",
            "logs_excerpt": logs[:500],
        }
