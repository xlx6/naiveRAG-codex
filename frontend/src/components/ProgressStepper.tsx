import type { UploadJobStatus } from "../types";

const STEPS: UploadJobStatus[] = ["pending", "parsing", "chunking", "embedding", "indexing", "completed"];

const FAILED_STEP_INDEX = 5;

export const ProgressStepper = ({
  status,
  progress,
}: {
  status: UploadJobStatus | "deleted" | string;
  progress: number;
}) => {
  const activeIndex =
    status === "failed"
      ? FAILED_STEP_INDEX
      : Math.max(
          0,
          STEPS.findIndex((item) => item === status),
        );
  return (
    <div className="progress-stepper">
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${Math.max(0, Math.min(100, progress))}%` }} />
      </div>
      <div className="progress-labels">
        {STEPS.map((step, index) => (
          <span key={step} className={index <= activeIndex ? "active" : ""}>
            {step}
          </span>
        ))}
      </div>
    </div>
  );
};
