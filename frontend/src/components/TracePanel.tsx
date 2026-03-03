import type { QaDebugTrace, TraceCandidate } from "../types";

const sectionTitle = (key: "vector" | "keyword" | "rrf" | "rerank") => {
  if (key === "vector") return "向量召回";
  if (key === "keyword") return "关键词召回";
  if (key === "rrf") return "RRF 融合";
  return "重排结果";
};

const CandidateTable = ({ rows }: { rows: TraceCandidate[] }) => {
  if (!rows.length) {
    return <div className="trace-empty">暂无结果</div>;
  }
  return (
    <div className="trace-table-wrap">
      <table className="trace-table">
        <thead>
          <tr>
            <th>#</th>
            <th>文档</th>
            <th>分数</th>
            <th>片段</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((item) => (
            <tr key={`${item.source}-${item.chunk_id}`}>
              <td>{item.rank}</td>
              <td>
                {item.doc_name}
                {item.page ? ` p.${item.page}` : ""}
              </td>
              <td>{item.score.toFixed(3)}</td>
              <td>{item.snippet}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export const TracePanel = ({
  trace,
  activeSection,
  onSectionChange,
}: {
  trace: QaDebugTrace | null;
  activeSection: "vector" | "keyword" | "rrf" | "rerank";
  onSectionChange: (section: "vector" | "keyword" | "rrf" | "rerank") => void;
}) => {
  return (
    <section className="card trace-panel">
      <div className="trace-header">
        <h3>问答中间状态</h3>
        <small>{trace ? `查询: ${trace.normalized_query}` : "开启调试后可查看"}</small>
      </div>
      <div className="trace-tabs">
        {(["vector", "keyword", "rrf", "rerank"] as const).map((section) => (
          <button
            key={section}
            type="button"
            className={activeSection === section ? "active" : ""}
            onClick={() => onSectionChange(section)}
          >
            {sectionTitle(section)}
          </button>
        ))}
      </div>
      {trace ? (
        <>
          {activeSection === "vector" ? <CandidateTable rows={trace.vector_candidates} /> : null}
          {activeSection === "keyword" ? <CandidateTable rows={trace.keyword_candidates} /> : null}
          {activeSection === "rrf" ? <CandidateTable rows={trace.rrf_candidates} /> : null}
          {activeSection === "rerank" ? <CandidateTable rows={trace.rerank_candidates} /> : null}
        </>
      ) : (
        <div className="trace-empty">当前未记录中间态。提问时开启“调试模式”即可查看。</div>
      )}
    </section>
  );
};
