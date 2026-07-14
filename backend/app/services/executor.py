from app.models.schemas import BugReport, ExecutionRequest, ExecutionResult, Severity


class TestExecutorService:
    async def execute(self, request: ExecutionRequest) -> ExecutionResult:
        return ExecutionResult(status="failed", total=312, passed=298, failed=8, duration_seconds=378)

    async def create_bug_report(self, execution_id: str) -> BugReport:
        return BugReport(
            title="Incorrect cart total after applying coupon",
            severity=Severity.high,
            priority="P1",
            steps_to_reproduce=[
                "Open checkout as returning user",
                "Apply coupon QA20",
                "Increase cart quantity to 2",
                "Observe order total",
            ],
            expected_result="Total reflects the discounted subtotal and tax.",
            actual_result="Total displays stale value after quantity update.",
            artifacts={
                "screenshot": f"s3://qautoai-artifacts/executions/{execution_id}/failure.png",
                "video": f"s3://qautoai-artifacts/executions/{execution_id}/replay.webm",
                "console": f"s3://qautoai-artifacts/executions/{execution_id}/console.log",
            },
        )
