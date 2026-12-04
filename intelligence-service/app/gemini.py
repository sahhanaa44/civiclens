"""Minimal Gemini REST client. The API key is read from the environment and never leaves the server."""
import json
import httpx
from . import config

def configured():
    return bool(config.GEMINI_API_KEY)

def _endpoint():
    return f"https://generativelanguage.googleapis.com/v1beta/models/{config.GEMINI_MODEL}:generateContent"

def generate_json(prompt, image_b64=None, mime=None):
    parts = [{"text": prompt}]
    if image_b64:
        parts.append({"inline_data": {"mime_type": mime or "image/jpeg", "data": image_b64}})
    body = {"contents": [{"parts": parts}], "generationConfig": {"responseMimeType": "application/json", "temperature": 0.1}}
    r = httpx.post(_endpoint(), json=body, headers={"x-goog-api-key": config.GEMINI_API_KEY}, timeout=config.GEMINI_TIMEOUT)
    r.raise_for_status()
    text = r.json()["candidates"][0]["content"]["parts"][0]["text"]
    text = text.strip().removeprefix("```json").removesuffix("```").strip()
    return json.loads(text)
