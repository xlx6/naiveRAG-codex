import type { UploadJobStatus } from "../types";

const STATUS_LABELS: Record<UploadJobStatus | "deleted", string> = {
  pending: "等待中",
  parsing: "解析中",
  chunking: "切分中",
  embedding: "向量化",
  indexing: "索引中",
  completed: "已完成",
  failed: "失败",
  deleted: "已删除",
};

export const StatusPill = ({ status }: { status: UploadJobStatus | "deleted" | string }) => {
  const key = (status in STATUS_LABELS ? status : "pending") as UploadJobStatus | "deleted";
  return <span className={`status-pill ${status}`}>{STATUS_LABELS[key] ?? status}</span>;
};
