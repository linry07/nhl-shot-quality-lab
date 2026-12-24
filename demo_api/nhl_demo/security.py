"""Security middleware, path normalization, limits, and safe error responses."""

from __future__ import annotations

import json
import posixpath
import re
from typing import Any
from urllib.parse import unquote

from fastapi.responses import JSONResponse

MAX_PATH_BYTES = 512
MAX_QUERY_BYTES = 256
MAX_PREDICT_BODY_BYTES = 2048
MAX_DECODE_PASSES = 10
MAX_JSON_INT_CHARS = 32

SAFE_STATUS_MESSAGES: dict[int, str] = {
    400: "Invalid request.",
    403: "This endpoint is disabled in the public demo.",
    404: "Not found.",
    405: "Method not allowed.",
    413: "Request body too large.",
    414: "Request URI too long.",
    415: "Unsupported media type.",
    422: "Invalid request parameters.",
    429: "Too many requests.",
    500: "Internal server error.",
    503: "Service temporarily unavailable.",
}

SECURITY_HEADERS: list[tuple[bytes, bytes]] = [
    (b"x-content-type-options", b"nosniff"),
    (b"x-frame-options", b"DENY"),
    (b"referrer-policy", b"no-referrer"),
    (b"cache-control", b"no-store"),
    (b"permissions-policy", b"camera=(), microphone=(), geolocation=()"),
]

_PROTECTED_PREFIXES = (
    "/artifacts",
    "/data",
    "/src/nhl_shot_quality",
    "/backend",
    "/demo_api",
    "/nhl_demo",
    "/scripts",
    "/tests",
    "/analysis",
    "/docs",
    "/redoc",
    "/openapi.json",
    "/.git",
    "/.vercel",
    "/.env",
    "/.python-version",
    "/demo_manifest.json",
    "/pyproject.toml",
    "/requirements.txt",
)

_PROTECTED_EXTENSIONS = (
    ".sqlite",
    ".sqlite3",
    ".sqlite-wal",
    ".sqlite-shm",
    ".sqlite-journal",
    ".db",
    ".joblib",
    ".pkl",
    ".pickle",
    ".zip",
    ".csv",
    ".env",
    ".py",
    ".pyc",
    ".pyo",
    ".log",
    ".toml",
    ".md",
)

_BARE_EXTENSION_SEGMENTS = frozenset({
    "sqlite",
    "sqlite3",
    "joblib",
    "pkl",
    "pickle",
    "zip",
    "csv",
    "db",
    "env",
})


class InvalidPathError(ValueError):
    """Raised when a raw request path is malformed or contains control chars."""


def normalize_path(raw_path: str) -> str:
    """Iteratively decode and normalize request path to defeat encoding bypasses."""
    if not isinstance(raw_path, str):
        raise InvalidPathError("invalid path type")

    current = raw_path
    for _ in range(MAX_DECODE_PASSES):
        decoded = unquote(current)
        if decoded == current:
            break
        current = decoded
    else:
        # Still mutating after MAX_DECODE_PASSES -> reject excessive nested encoding.
        if unquote(current) != current:
            raise InvalidPathError("excessive percent-encoding")

    # Reject null bytes or ASCII control chars after decoding.
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in current):
        raise InvalidPathError("control character in path")

    # Normalize backslashes and collapse all repeated slashes (POSIX normpath keeps leading '//').
    current = current.replace("\\", "/")
    current = re.sub(r"/+", "/", current)
    normalized = posixpath.normpath(current)
    normalized = re.sub(r"/+", "/", normalized)
    if not normalized.startswith("/"):
        normalized = f"/{normalized}"
    if normalized != "/":
        normalized = normalized.rstrip("/") or "/"
    return normalized


def is_protected_path(norm_path: str) -> bool:
    """Return True for paths that must always return 404 (incl. bare extensions)."""
    lower = norm_path.lower()
    for prefix in _PROTECTED_PREFIXES:
        if lower == prefix or lower.startswith(f"{prefix}/"):
            return True

    # Check every path segment for hidden dotfiles, protected extensions, or bare names.
    segments = [seg for seg in lower.split("/") if seg]
    for seg in segments:
        if seg in _PROTECTED_EXTENSIONS:
            return True
        if any(seg.endswith(ext) for ext in _PROTECTED_EXTENSIONS):
            return True
        if seg.startswith(".env"):
            return True

    if len(segments) == 1 and segments[0] in _BARE_EXTENSION_SEGMENTS:
        return True

    return False


def is_historical_path(norm_path: str) -> bool:
    """Return True for /historical and any nested /historical/* path."""
    lower = norm_path.lower()
    return lower == "/historical" or lower.startswith("/historical/")


def _reject_nonfinite_json_constant(token: str) -> Any:
    raise ValueError(f"non-finite JSON constant not allowed: {token}")


def _reject_duplicate_keys(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj: dict[str, Any] = {}
    for key, value in pairs:
        if key in obj:
            raise ValueError("duplicate JSON key")
        obj[key] = value
    return obj


def _parse_bounded_int(raw: str) -> int:
    if len(raw) > MAX_JSON_INT_CHARS:
        raise ValueError("integer literal too large")
    return int(raw)


def parse_strict_json_object(raw_body: bytes) -> dict[str, Any]:
    """Parse UTF-8 JSON object rejecting NaN/Infinity, huge ints, nesting, and duplicate keys."""
    if not raw_body:
        raise ValueError("empty body")
    text = raw_body.decode("utf-8", errors="strict")
    try:
        parsed = json.loads(
            text,
            parse_constant=_reject_nonfinite_json_constant,
            parse_int=_parse_bounded_int,
            object_pairs_hook=_reject_duplicate_keys,
        )
    except (RecursionError, OverflowError) as exc:
        raise ValueError("JSON structure too deep or numeric overflow") from exc
    if not isinstance(parsed, dict):
        raise ValueError("expected JSON object")
    return parsed


def _is_json_content_type(raw_ct: str | None) -> bool:
    if not raw_ct:
        return False
    parts = [p.strip().lower() for p in raw_ct.split(";")]
    if parts[0] != "application/json":
        return False
    for param in parts[1:]:
        if not param:
            continue
        if param.startswith("charset="):
            charset = param.split("=", 1)[1].strip().strip('"')
            if charset not in ("utf-8", "utf8"):
                return False
    return True


def _merge_security_headers(raw_headers: list[tuple[bytes, bytes]]) -> list[tuple[bytes, bytes]]:
    blocked = {name for name, _ in SECURITY_HEADERS}
    kept = [(k, v) for k, v in raw_headers if k.lower() not in blocked]
    kept.extend(SECURITY_HEADERS)
    return kept


class _BodyTooLargeError(Exception):
    """Internal sentinel raised when streamed request body exceeds byte limit."""


async def _send_json_error(send, status_code: int) -> None:
    message = SAFE_STATUS_MESSAGES.get(status_code, "Request could not be completed.")
    payload = json.dumps({"detail": message}).encode("utf-8")
    headers = _merge_security_headers([
        (b"content-type", b"application/json"),
        (b"content-length", str(len(payload)).encode("ascii")),
    ])
    await send({"type": "http.response.start", "status": status_code, "headers": headers})
    await send({"type": "http.response.body", "body": payload, "more_body": False})


class DemoSecurityMiddleware:
    """Pure ASGI middleware enforcing path policy, limits, and security headers.

    Historical routes are unconditionally denied with 403. No runtime env var
    can enable historical routes in the demo service.
    """

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        raw_path: str = scope.get("path", "")
        raw_query: bytes = scope.get("query_string", b"")
        method: str = scope.get("method", "").upper()

        if len(raw_path.encode("utf-8", errors="surrogateescape")) > MAX_PATH_BYTES:
            await _send_json_error(send, 414)
            return

        if len(raw_query) > MAX_QUERY_BYTES:
            await _send_json_error(send, 414)
            return

        try:
            norm_path = normalize_path(raw_path)
        except InvalidPathError:
            await _send_json_error(send, 400)
            return

        # 1. Protected paths, docs, dotfiles, and bare extensions always return 404.
        if is_protected_path(norm_path):
            await _send_json_error(send, 404)
            return

        # 2. Historical routes are unconditionally denied (no env override allowed).
        if is_historical_path(norm_path):
            await _send_json_error(send, 403)
            return

        # 3. Strict request limits for POST /predict.
        if norm_path == "/predict" and method == "POST":
            if raw_query:
                await _send_json_error(send, 400)
                return

            headers_list: list[tuple[bytes, bytes]] = scope.get("headers", [])
            content_types = [
                v.decode("latin-1") for k, v in headers_list if k.lower() == b"content-type"
            ]
            if len(content_types) != 1 or not _is_json_content_type(content_types[0]):
                await _send_json_error(send, 415)
                return

            content_lengths = [
                v.decode("latin-1").strip()
                for k, v in headers_list
                if k.lower() == b"content-length"
            ]
            if len(content_lengths) > 1:
                await _send_json_error(send, 400)
                return
            if len(content_lengths) == 1:
                raw_cl = content_lengths[0]
                if not raw_cl.isdigit():
                    await _send_json_error(send, 400)
                    return
                if int(raw_cl) > MAX_PREDICT_BODY_BYTES:
                    await _send_json_error(send, 413)
                    return

            # Pre-read body with strict byte cap to handle chunked/spoofed requests.
            chunks: list[bytes] = []
            total = 0
            try:
                while True:
                    msg = await receive()
                    if msg["type"] == "http.disconnect":
                        return
                    chunk = msg.get("body", b"")
                    total += len(chunk)
                    if total > MAX_PREDICT_BODY_BYTES:
                        raise _BodyTooLargeError()
                    if chunk:
                        chunks.append(chunk)
                    if not msg.get("more_body", False):
                        break
            except _BodyTooLargeError:
                await _send_json_error(send, 413)
                return

            buffered_body = b"".join(chunks)
            sent_body = False

            async def _replay_receive():
                nonlocal sent_body
                if not sent_body:
                    sent_body = True
                    return {
                        "type": "http.request",
                        "body": buffered_body,
                        "more_body": False,
                    }
                return {"type": "http.disconnect"}

            receive = _replay_receive

        response_started = False

        async def _send_with_headers(message):
            nonlocal response_started
            if message["type"] == "http.response.start":
                response_started = True
                message = dict(message)
                message["headers"] = _merge_security_headers(list(message.get("headers", [])))
            await send(message)

        try:
            await self.app(scope, receive, _send_with_headers)
        except Exception:
            if not response_started:
                await _send_json_error(send, 500)
            else:
                raise


def safe_json_response(status_code: int) -> JSONResponse:
    message = SAFE_STATUS_MESSAGES.get(status_code, "Request could not be completed.")
    return JSONResponse(status_code=status_code, content={"detail": message})
