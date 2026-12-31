"""Minimal client for the local Ollama server with schema-constrained output."""
import json
import os
from urllib.request import Request, urlopen

MODEL = os.getenv("ASSESSMENT_OLLAMA_MODEL", "")
URL = os.getenv("ASSESSMENT_OLLAMA_URL", "http://127.0.0.1:11434").rstrip("/")


class ModelUnavailable(RuntimeError):
    pass


def obj(**properties):
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def text(limit):
    """A bounded string: without a limit a small model can repeat itself until the output is cut off."""
    return {"type": "string", "maxLength": limit}


def ask(system, content, schema, *, temperature=0.0, seed=7, tokens=900):
    """Return the parsed JSON object, or raise ModelUnavailable. Content is JSON encoded, never concatenated."""
    if not MODEL:
        raise ModelUnavailable("No model configured")
    for attempt in range(2):
        try:
            return _complete(system, content, schema, max(temperature, 0.3 * attempt), seed + attempt, tokens)
        except (ValueError, KeyError, TypeError) as error:
            # Unusable output is worth one more try with other sampling.
            failure = error
        except OSError as error:
            raise ModelUnavailable(type(error).__name__) from error
    raise ModelUnavailable("Unusable output") from failure


def _complete(system, content, schema, temperature, seed, tokens):
    request = Request(URL + "/api/chat", headers={"Content-Type": "application/json"}, data=json.dumps({
        "model": MODEL, "format": schema, "stream": False, "think": False, "keep_alive": "10m",
        "options": {"temperature": temperature, "seed": seed, "num_predict": tokens, "num_ctx": 8192},
        "messages": [{"role": "system", "content": system},
                     {"role": "user", "content": json.dumps(content, ensure_ascii=False)}],
    }).encode())
    with urlopen(request, timeout=240) as response:
        completion = json.load(response)
    if completion.get("done_reason") == "length":
        raise ValueError("Truncated output")
    result = json.loads(completion["message"]["content"])
    if not isinstance(result, dict):
        raise ValueError("Unexpected output")
    return result
