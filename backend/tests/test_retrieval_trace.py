from app.services.retrieval import RetrievalService


class _DummyQwenClient:
    def embed(self, texts, text_type="query"):  # noqa: ANN001
        return [[0.1, 0.2, 0.3]]

    def rerank(self, query, candidates):  # noqa: ANN001
        return list(reversed(candidates))


class _DummyChromaService:
    def query(self, kb_id, embedding, top_n=40):  # noqa: ANN001
        return [
            {
                "chunk_id": f"vector-{idx}",
                "content": f"vector content {idx}",
                "score": 1.0 - idx * 0.01,
                "doc_id": f"doc-{idx}",
                "doc_name": f"doc-{idx}.txt",
                "page": None,
                "source": "vector",
            }
            for idx in range(6)
        ]


def test_retrieve_with_trace_structure_and_limits() -> None:
    service = RetrievalService()
    service.qwen = _DummyQwenClient()
    service.chroma = _DummyChromaService()
    service._keyword_recall = lambda db, kb_id, query, top_n=40: [  # noqa: E731
        {
            "chunk_id": f"keyword-{idx}",
            "content": f"keyword content {idx}",
            "score": 0.5,
            "doc_id": f"doc-k-{idx}",
            "doc_name": f"doc-k-{idx}.txt",
            "page": None,
            "source": "keyword",
        }
        for idx in range(6)
    ]

    contexts, trace = service.retrieve_with_trace(db=None, kb_id="kb-1", query="test", top_k=3, trace_limit=2)
    assert len(contexts) == 3
    assert trace["normalized_query"] == "test"
    assert len(trace["vector_candidates"]) == 2
    assert len(trace["keyword_candidates"]) == 2
    assert len(trace["rrf_candidates"]) == 2
    assert len(trace["rerank_candidates"]) == 2
    assert {"chunk_id", "doc_name", "snippet", "score", "rank", "source"} <= set(
        trace["vector_candidates"][0].keys()
    )
