from dataclasses import dataclass


@dataclass
class TextChunk:
    chunk_index: int
    content: str
    token_count: int
    page: int | None


def _estimate_tokens(text: str) -> int:
    # Fast approximation for multilingual content; sufficient for chunk sizing.
    return max(1, len(text) // 4)


def split_text_to_chunks(
    pages: list[tuple[int | None, str]],
    target_tokens: int = 700,
    overlap_tokens: int = 100,
) -> list[TextChunk]:
    chunks: list[TextChunk] = []
    chunk_index = 0
    for page, content in pages:
        normalized = content.replace("\r\n", "\n").strip()
        if not normalized:
            continue
        paragraphs = [part.strip() for part in normalized.split("\n\n") if part.strip()]
        current = ""
        current_tokens = 0
        for para in paragraphs:
            para_tokens = _estimate_tokens(para)
            if current and current_tokens + para_tokens > target_tokens:
                chunks.append(
                    TextChunk(
                        chunk_index=chunk_index,
                        content=current.strip(),
                        token_count=current_tokens,
                        page=page,
                    )
                )
                chunk_index += 1
                if overlap_tokens > 0 and len(current) > overlap_tokens * 4:
                    current = current[-overlap_tokens * 4 :]
                    current_tokens = _estimate_tokens(current)
                else:
                    current = ""
                    current_tokens = 0
            if current:
                current += "\n\n"
            current += para
            current_tokens += para_tokens
        if current:
            chunks.append(
                TextChunk(
                    chunk_index=chunk_index,
                    content=current.strip(),
                    token_count=current_tokens,
                    page=page,
                )
            )
            chunk_index += 1
    return chunks
