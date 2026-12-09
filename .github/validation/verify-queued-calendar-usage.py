import json
import os
import re
from pathlib import Path

mode = os.environ["MODE"]
report = json.loads((Path(os.environ["RUNNER_TEMP"]) / f"queued-calendar-{mode}.json").read_text())
assert report["numTotalTests"] == 6, report
assert report["numPendingTests"] == 0, report
assert report["numTodoTests"] == 0, report
results = [test for suite in report["testResults"] for test in suite["assertionResults"]]
target = "keeps a queued calendar call from taking the active person's usage attribution"
matches = [test for test in results if test["fullName"] == target]
assert len(matches) == 1, results
status = int(os.environ["TEST_STATUS"])
if mode == "before":
    assert status != 0, "Negative control unexpectedly passed"
    assert report["numFailedTests"] == 1 and report["numPassedTests"] == 5, report
    assert matches[0]["status"] == "failed", matches
    assert all(test["status"] == "passed" for test in results if test["fullName"] != target), results
    failure = "\n".join(matches[0]["failureMessages"])
    assert all(word in failure for word in ["owner", "routine"]), failure
    verbose = (Path(os.environ["RUNNER_TEMP"]) / f"queued-calendar-{mode}.log").read_text()
    diff = re.sub(r"\x1b\[[0-9;]*m", "", verbose)
    assert all(line in diff for line in ['-     "kind": "owner"', '+     "kind": "routine"',
                                             '+     "label": "Queued calendar call"']), diff
    assert not any(word in failure.lower() for word in ["timed out", "timeout", "enoent"]), failure
    print("Expected negative control: queued calendar delivery rebooks the active owner's usage.")
    print(failure)
else:
    assert mode == "after", mode
    assert status == 0 and report["success"], report
    assert report["numFailedTests"] == 0 and report["numPassedTests"] == 6, report
    assert all(test["status"] == "passed" for test in results), results
    print("Candidate: queued person/calendar/person usage sequence and all five existing image controls passed.")
print(json.dumps({"mode": mode, "source": os.environ["SOURCE_HEAD"], "tree": os.environ["SOURCE_TREE"],
                  "passed": report["numPassedTests"], "failed": report["numFailedTests"]}))
