"""Cereb (commit 0006): the reasoning opens with the configured words, on the real server's code.

The prompt ends with the words when thinking is on, a request turns them off, and a bad value is refused."""
import pytest

from serve import server


def service(prefix=""):
    svc = object.__new__(server.Service)
    svc.reasoning_prefix = prefix
    return svc


def test_the_configured_words_open_the_reasoning_unless_the_request_says_otherwise():
    svc = service("Je pense.")
    assert svc.reasoning_prefix_for(None) == "Je pense."
    assert svc.reasoning_prefix_for({}) == "Je pense."
    assert svc.reasoning_prefix_for({"reasoning_prefix": ""}) == ""
    assert svc.reasoning_prefix_for({"reasoning_prefix": "Bon."}) == "Bon."


def test_a_bad_prefix_is_refused():
    with pytest.raises(ValueError, match="string"):
        service().reasoning_prefix_for({"reasoning_prefix": 3})
    with pytest.raises(ValueError, match="limited"):
        service().reasoning_prefix_for({"reasoning_prefix": "x" * (server.REASONING_PREFIX_MAX + 1)})


def test_prefilled_ids_are_the_prompt_and_remember_their_words():
    ids = server.PrefilledIds([1, 2, 3], "Je pense.")
    assert ids == [1, 2, 3] and ids.reasoning_prefix == "Je pense."
