import json
import os
import re
from pathlib import Path

root = Path(os.environ["RUNNER_TEMP"])
mode = os.environ["MODE"]
report = json.loads((root / ("image-origin-" + mode + ".json")).read_text())
cases = [case for suite in report["testResults"] for case in suite["assertionResults"]]
failed = [case for case in cases if case["status"] == "failed"]
passed = [case for case in cases if case["status"] == "passed"]
assert len(cases) == report["numTotalTests"] == 5, report
assert len(cases) == len(failed) + len(passed), report
if mode == "before":
    assert int(os.environ["TEST_STATUS"]) == 1
    assert report["success"] is False and len(failed) == 1 and len(passed) == 4
    assert failed[0]["title"] == "keeps the engine image policy for a calendar room turn", failed
    messages = [re.sub(r"\x1b\[[0-9;]*m", "", message) for message in failed[0]["failureMessages"]]
    assert all(message.startswith("AssertionError:") for message in messages), messages
    assert any("expected 'person' to be 'outside'" in message for message in messages), messages
else:
    assert int(os.environ["TEST_STATUS"]) == 0
    assert report["success"] is True and not failed and len(passed) == 5
receipt = {"mode": mode, "source": os.environ["SOURCE_HEAD"],
           "passed": [case["title"] for case in passed],
           "failed": [{"title": case["title"], "messages": case["failureMessages"]} for case in failed]}
print(json.dumps(receipt, indent=2))
(root / ("image-origin-" + mode + "-receipt.json")).write_text(json.dumps(receipt, indent=2) + "\n")
