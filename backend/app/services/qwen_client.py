import json
from typing import Any

from openai import OpenAI
from tenacity import retry, stop_after_attempt, wait_exponential

from app.core.config import get_settings


class QwenClient:
    def __init__(self) -> None:
        settings = get_settings()
        self.settings = settings
        self._chat_client = OpenAI(
            api_key=settings.dascope_api_key,
            base_url=settings.qwen_chat_base_url,
            timeout=settings.qwen_timeout_seconds,
        )
        self._embed_client = OpenAI(
            api_key=settings.dascope_api_key,
            base_url=settings.qwen_embed_base_url,
            timeout=settings.qwen_timeout_seconds,
        )

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=1, max=8))
    def embed(self, texts: list[str], text_type: str = "document", dimensions: int | None = None) -> list[list[float]]:
        if not texts:
            return []
        payload: dict[str, Any] = {
            "model": self.settings.qwen_embed_model,
            "input": texts,
        }
        if dimensions is None:
            dimensions = self.settings.qwen_embed_dimensions
        if dimensions:
            payload["dimensions"] = dimensions
        # text_type may not be available in compatible endpoint; ignore failures by fallback call.
        if text_type:
            payload["extra_body"] = {"text_type": text_type}
        try:
            resp = self._embed_client.embeddings.create(**payload)
        except Exception:
            payload.pop("extra_body", None)
            resp = self._embed_client.embeddings.create(**payload)
        return [item.embedding for item in resp.data]

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=1, max=8))
    def answer(
        self, messages: list[dict[str, str]], context_chunks: list[dict[str, Any]], stream: bool = False
    ) -> Any:
        context_block = "\n\n".join(
            [f"[{idx + 1}] {chunk['content']}" for idx, chunk in enumerate(context_chunks)]
        )
        history = "\n".join([f"{m['role']}: {m['content']}" for m in messages])
        prompt = (
            "你是知识库问答助手。只能根据提供的上下文回答，不确定时明确说不知道。"
            "引用时使用[编号]标记，且不要编造来源。\n\n"
            f"上下文:\n{context_block}\n\n"
            f"对话历史:\n{history}\n"
        )
        return self._chat_client.responses.create(
            model=self.settings.qwen_chat_model,
            input=prompt,
            stream=stream,
        )

    @retry(stop=stop_after_attempt(3), wait=wait_exponential(multiplier=1, min=1, max=8))
    def rerank(self, query: str, candidates: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not candidates:
            return []
        payload = [
            {"index": idx, "content": item["content"][:1200], "score_hint": round(item.get("score", 0.0), 5)}
            for idx, item in enumerate(candidates)
        ]
        prompt = (
            "你是检索重排器。输入问题和候选段落，请输出JSON数组，按相关性降序，"
            "格式: [{\"index\":0,\"score\":0.98}]。仅输出JSON。\n\n"
            f"问题: {query}\n候选: {json.dumps(payload, ensure_ascii=False)}"
        )
        try:
            resp = self._chat_client.responses.create(
                model=self.settings.qwen_chat_model,
                input=prompt,
            )
            text = resp.output_text.strip()
            ranked = json.loads(text)
            order = [int(item["index"]) for item in ranked if "index" in item]
            output: list[dict[str, Any]] = []
            for idx in order:
                if 0 <= idx < len(candidates):
                    output.append(candidates[idx])
            # Backfill if model skipped some items.
            for item in candidates:
                if item not in output:
                    output.append(item)
            return output
        except Exception:
            return sorted(candidates, key=lambda item: item.get("score", 0.0), reverse=True)
