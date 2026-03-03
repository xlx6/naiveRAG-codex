import type { ChunkSourceResponse, Citation } from "../types";

const ChunkCard = ({
  title,
  content,
  index,
  page,
  tokenCount,
}: {
  title: string;
  content: string;
  index: number;
  page?: number | null;
  tokenCount: number;
}) => (
  <article className="chunk-card">
    <header>
      <strong>{title}</strong>
      <small>
        chunk #{index} · {tokenCount} tokens {page ? `· p.${page}` : ""}
      </small>
    </header>
    <p>{content}</p>
  </article>
);

export const CitationSourceDrawer = ({
  open,
  citation,
  source,
  loading,
  onClose,
}: {
  open: boolean;
  citation: Citation | null;
  source: ChunkSourceResponse | null;
  loading: boolean;
  onClose: () => void;
}) => {
  return (
    <aside className={`citation-drawer ${open ? "open" : ""}`}>
      <div className="drawer-head">
        <div>
          <h3>引用原文</h3>
          {citation ? (
            <small>
              {citation.doc_name} {citation.page ? `p.${citation.page}` : ""} · score {citation.score.toFixed(3)}
            </small>
          ) : null}
        </div>
        <button type="button" onClick={onClose}>
          关闭
        </button>
      </div>
      {!open ? null : loading ? (
        <div className="drawer-loading">加载原文中...</div>
      ) : source ? (
        <div className="drawer-body">
          {source.prev_chunks.map((item) => (
            <ChunkCard
              key={item.chunk_id}
              title="前文"
              content={item.content}
              index={item.chunk_index}
              page={item.page}
              tokenCount={item.token_count}
            />
          ))}
          <ChunkCard
            title="命中片段"
            content={source.chunk.content}
            index={source.chunk.chunk_index}
            page={source.chunk.page}
            tokenCount={source.chunk.token_count}
          />
          {source.next_chunks.map((item) => (
            <ChunkCard
              key={item.chunk_id}
              title="后文"
              content={item.content}
              index={item.chunk_index}
              page={item.page}
              tokenCount={item.token_count}
            />
          ))}
        </div>
      ) : (
        <div className="drawer-loading">未找到原文内容。</div>
      )}
    </aside>
  );
};
