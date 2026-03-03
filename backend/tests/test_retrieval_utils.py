from app.services.retrieval import normalize_query, rrf_fuse


def test_normalize_query() -> None:
    assert normalize_query("  hello   world  ") == "hello world"
    assert normalize_query("   ") == ""


def test_rrf_fuse_scores() -> None:
    lst1 = [
        {"chunk_id": "a", "content": "A"},
        {"chunk_id": "b", "content": "B"},
    ]
    lst2 = [
        {"chunk_id": "b", "content": "B2"},
        {"chunk_id": "a", "content": "A2"},
    ]
    merged = rrf_fuse([lst1, lst2], k=1)
    assert {item["chunk_id"] for item in merged} == {"a", "b"}
    assert merged[0]["score"] >= merged[1]["score"]
