import json

import httpx

from knot_rag import drafts
from knot_rag.generation.providers.base import LLMRequest
from knot_rag.generation.providers.openai_compatible import OpenAICompatibleProvider


def test_partial_json_becomes_readable_sentences():
    raw = '{"claims":[{"text":"TCP ba\\u011flant\\u0131 kurar.","sources":[1]},{"text":"Sonra veri \\"akar\\"'
    assert drafts.readable(raw) == 'TCP bağlantı kurar.\n\nSonra veri "akar"'
    assert drafts.readable('{"claims":[{"text":"Yar\\u01') == "Yar"
    assert drafts.readable('{"cla') == ""


def test_streamed_answer_is_reported_while_it_arrives_and_returned_whole():
    pieces = ['{"claims":[{"text":"Bir', ' iki","sources":[1]}]}']
    lines = [f"data: {json.dumps({'choices': [{'delta': {'content': p}, 'finish_reason': None}]})}" for p in pieces]
    lines.append(f"data: {json.dumps({'choices': [{'delta': {}, 'finish_reason': 'stop'}]})}")
    body = "\n\n".join([*lines, "data: [DONE]", ""])
    sent, seen = {}, []

    def handler(request):
        sent.update(json.loads(request.content))
        return httpx.Response(200, content=body.encode())

    provider = OpenAICompatibleProvider(
        "http://127.0.0.1:1/v1", "m", client=httpx.Client(transport=httpx.MockTransport(handler)), reasoning_effort="low"
    )
    result = provider.complete(LLMRequest(system="s", user="u", on_text=seen.append))
    assert result.text == "".join(pieces) and result.finish_reason == "stop"
    assert seen == [pieces[0], "".join(pieces)]
    assert sent["stream"] is True and sent["reasoning_effort"] == "low"
