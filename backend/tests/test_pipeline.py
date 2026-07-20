import asyncio

from app.services.pipeline import (
    CANCELLED,
    COMPLETED,
    FAILED,
    InMemoryRecorder,
    PipelineContext,
    PipelineStep,
    StepCancelled,
    run_pipeline,
)


def step(name, *, fails=False, optional=False, cleanup=False, records=None, cancels=False):
    async def handler(context: PipelineContext):
        if records is not None:
            records.append(name)
        if cancels:
            raise StepCancelled("stopped by operator")
        if fails:
            raise RuntimeError(f"{name} blew up")
        context.set(name, "done")
        return {"ran": name}

    return PipelineStep(name=name, handler=handler, optional=optional, cleanup=cleanup)


def run(steps, recorder=None, context=None):
    recorder = recorder or InMemoryRecorder()
    context = context or PipelineContext(plan_id="plan-1")
    return asyncio.run(run_pipeline(steps, context, recorder)), recorder, context


def test_runs_every_step_in_order():
    order = []
    result, recorder, _ = run([step("a", records=order), step("b", records=order), step("c", records=order)])

    assert result.status == COMPLETED
    assert result.succeeded
    assert order == ["a", "b", "c"]
    assert recorder.order == ["a", "b", "c"]


def test_steps_hand_state_to_each_other():
    async def produce(context):
        context.set("checkout", "/tmp/repo")
        return None

    async def consume(context):
        assert context.get("checkout") == "/tmp/repo"
        return {"seen": context.get("checkout")}

    result, recorder, _ = run([
        PipelineStep("clone", produce),
        PipelineStep("analyse", consume),
    ])

    assert result.succeeded
    assert recorder.records["analyse"]["output"] == {"seen": "/tmp/repo"}


def test_failure_aborts_the_remaining_sequence():
    order = []
    result, _, _ = run([
        step("clone", records=order),
        step("analyse", fails=True, records=order),
        step("execute", records=order),
    ])

    assert result.status == FAILED
    assert result.failed == "analyse"
    assert "analyse blew up" in result.error
    assert order == ["clone", "analyse"], "execute must not run after a failed clone/analyse"
    assert "execute" in result.skipped


def test_optional_step_failure_does_not_abort_the_run():
    order = []
    result, _, _ = run([
        step("clone", records=order),
        step("post_comment", fails=True, optional=True, records=order),
        step("finalise", records=order),
    ])

    assert result.status == COMPLETED
    assert order == ["clone", "post_comment", "finalise"]


def test_cleanup_runs_even_after_a_failure():
    """A leaked checkout or sandbox is exactly what teardown must prevent."""
    order = []
    result, _, _ = run([
        step("clone", records=order),
        step("execute", fails=True, records=order),
        step("publish", records=order),
        step("cleanup", cleanup=True, records=order),
    ])

    assert result.status == FAILED
    assert "cleanup" in order, "teardown must run despite the failure"
    assert "publish" not in order


def test_completed_steps_are_not_repeated_on_resume():
    """Re-running must not clone twice or post a duplicate PR comment."""
    order = []
    recorder = InMemoryRecorder(already_completed={"clone", "analyse"})

    result, _, _ = run(
        [step("clone", records=order), step("analyse", records=order), step("execute", records=order)],
        recorder=recorder,
    )

    assert result.status == COMPLETED
    assert order == ["execute"]
    assert set(result.skipped) == {"clone", "analyse"}


def test_resume_after_a_failure_continues_from_the_failed_step():
    order = []
    first, recorder, _ = run([step("clone", records=order), step("execute", fails=True, records=order)])
    assert first.status == FAILED

    # Second attempt: clone already succeeded, so only execute is retried.
    order.clear()
    second, _, _ = run(
        [step("clone", records=order), step("execute", records=order)],
        recorder=InMemoryRecorder(already_completed={"clone"}),
    )

    assert second.status == COMPLETED
    assert order == ["execute"]


def test_cancellation_between_steps_stops_the_run_without_failing_it():
    order = []
    recorder = InMemoryRecorder(cancel_after=1)

    result, _, _ = run(
        [step("a", records=order), step("b", records=order), step("c", records=order)],
        recorder=recorder,
    )

    assert result.status == CANCELLED
    assert result.failed is None
    assert order == ["a"]


def test_handler_can_cancel_the_run_itself():
    order = []
    result, _, _ = run([
        step("a", records=order),
        step("b", cancels=True, records=order),
        step("c", records=order),
    ])

    assert result.status == CANCELLED
    assert result.failed is None
    assert "c" not in order


def test_cleanup_still_runs_after_cancellation():
    order = []
    result, _, _ = run([
        step("a", cancels=True, records=order),
        step("teardown", cleanup=True, records=order),
    ])

    assert result.status == CANCELLED
    assert "teardown" in order


def test_each_step_records_status_and_duration():
    result, recorder, _ = run([step("a"), step("b", fails=True)])

    assert recorder.records["a"]["status"] == COMPLETED
    assert recorder.records["a"]["duration_ms"] >= 0
    assert recorder.records["b"]["status"] == FAILED
    assert "blew up" in recorder.records["b"]["error"]
    assert result.duration_ms >= 0


def test_failure_is_returned_not_raised():
    """The worker loop must never crash because one repository event failed."""
    result, _, _ = run([step("boom", fails=True)])

    assert result.status == FAILED
    assert result.error is not None


def test_context_collects_log_lines_for_a_failed_step():
    _, _, context = run([step("boom", fails=True)])

    assert any(level == "error" and "boom" in message for level, message in context.logs)


def test_empty_pipeline_is_a_successful_no_op():
    result, _, _ = run([])

    assert result.status == COMPLETED
    assert result.completed == []
