from app.utils.chunking import split_text_to_chunks


def test_split_text_to_chunks_basic() -> None:
    pages = [(1, "第一段。\n\n第二段。\n\n第三段。")]
    chunks = split_text_to_chunks(pages, target_tokens=2, overlap_tokens=1)
    assert len(chunks) >= 2
    assert chunks[0].page == 1
    assert all(chunk.token_count > 0 for chunk in chunks)


def test_split_text_to_chunks_skip_empty_pages() -> None:
    pages = [(1, "   "), (2, "\n\n"), (3, "有效文本")]
    chunks = split_text_to_chunks(pages)
    assert len(chunks) == 1
    assert chunks[0].page == 3
