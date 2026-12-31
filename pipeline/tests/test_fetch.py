"""The one-ZIP pull has to live through a dropped or stalled connection. No network: the city's answer is played here."""
import io
import json
import os
import sys
import urllib.error
from datetime import datetime
from http.client import IncompleteRead

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
import run  # noqa: E402

DAY = datetime(2026, 10, 1), datetime(2026, 11, 1)
ROWS = [{"unique_key": "1"}, {"unique_key": "2"}]


def play(monkeypatch, *answers):
    """Each call to the city takes the next answer. An exception is raised, a list is sent as JSON."""
    calls, left = [], list(answers)

    def urlopen(request, timeout):
        calls.append(timeout)
        a = left.pop(0)
        if isinstance(a, Exception):
            raise a
        return io.BytesIO(json.dumps(a).encode())

    monkeypatch.setattr(run.urllib.request, "urlopen", urlopen)
    monkeypatch.setattr(run.time, "sleep", lambda s: None)
    return calls


@pytest.mark.parametrize("trouble", [
    TimeoutError("timed out"), urllib.error.URLError("no route"), ConnectionResetError("reset"), IncompleteRead(b"[{"),
    urllib.error.HTTPError("u", 503, "busy", {}, None)])
def test_one_bad_answer_is_tried_again(monkeypatch, trouble):
    calls = play(monkeypatch, trouble, ROWS)
    assert run.fetch("10453", *DAY) == ROWS
    assert len(calls) == 2


def test_it_gives_up_with_one_plain_line_and_inside_a_minute(monkeypatch, capsys):
    calls = play(monkeypatch, *[TimeoutError("timed out")] * 9)
    with pytest.raises(SystemExit) as e:
        run.fetch("10453", *DAY)
    assert e.value.code == 1
    assert "could not reach NYC Open Data" in capsys.readouterr().err
    assert len(calls) == run.TRIES and sum(calls) <= 60


def test_a_refusal_is_not_tried_again(monkeypatch, capsys):
    calls = play(monkeypatch, urllib.error.HTTPError("u", 403, "bad token", {}, None), ROWS)
    with pytest.raises(SystemExit):
        run.fetch("10453", *DAY)
    assert len(calls) == 1 and "403" in capsys.readouterr().err
