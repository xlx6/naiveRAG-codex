# Qwen RAG Knowledge Base

完整前后端知识库系统，支持上传 `Markdown / PDF(文本型) / TXT`，异步入库并通过自然语言问答检索内容。

## Tech Stack

- Backend: FastAPI + SQLAlchemy + Celery + Redis
- Frontend: React + Vite + TypeScript + TanStack Query
- Metadata DB: PostgreSQL
- Vector DB: Chroma
- Model Provider: Qwen (`text-embedding-v4`, `qwen3.5-plus`)
- Deployment: Docker Compose

## Features

- 单租户账号登录 (`/auth/login`, `/auth/refresh`, `/auth/me`)
- 知识库 CRUD 与软删除
- 文档上传、异步解析切分、向量化与入库
- 任务进度查询、失败重试
- 混合检索（向量+关键词）+ RRF 融合 + Qwen 重排
- 多轮会话问答（支持 SSE 流式）+ 引用片段
- 问答调试中间态（向量召回、关键词召回、RRF、重排）
- 文档切分状态与 chunk 列表查看
- 引用点击后查看 chunk 原文与上下文
- 90 天审计日志查询

## Quick Start (Docker)

1. 复制环境变量:
   - `cp .env.example .env`（Windows PowerShell: `Copy-Item .env.example .env`）
2. 修改 `.env`，填入 `DASHSCOPE_API_KEY`。
3. 启动:
   - `docker compose up --build`
4. 访问:
   - Frontend: `http://localhost:5173`
   - API Docs: `http://localhost:8000/docs`

默认管理员账号可通过 `.env` 配置，默认值：
- `admin / admin123456`

## Frontend Routes

- `/kbs`：知识库列表
- `/kbs/{kb_id}/chat`：聊天工作台（主入口）
- `/kbs/{kb_id}/docs`：文档入库台（上传、任务、切分）
- `/kbs/{kb_id}`：自动重定向到 `/kbs/{kb_id}/chat`
- `/audits`：审计日志

## Local Development

### Backend

```bash
cd backend
set DATABASE_URL=sqlite:///./local.db
set DASHSCOPE_API_KEY=your_key
set INGESTION_RUN_MODE=inline
set CHROMA_MODE=local
set CHROMA_LOCAL_PATH=./chroma_data
set PYTHONPATH=%cd%
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Worker:

```bash
cd backend
set INGESTION_RUN_MODE=inline
set PYTHONPATH=%cd%
celery -A app.tasks.worker.celery_app worker --pool=solo --loglevel=INFO
```

说明：
- 本地无 Redis/Celery 时，建议 `INGESTION_RUN_MODE=inline`，无需启动 Worker。
- 本地无 Chroma 服务时，建议 `CHROMA_MODE=local`，使用本地持久化向量库。
- 生产或高并发场景请使用默认 `INGESTION_RUN_MODE=celery` 并启动 Worker。

### Frontend

```bash
cd frontend
npm run dev
```

## Non-Docker Testing

后端（单元 + 集成）：

```bash
cd backend
set PYTHONPATH=%cd%
pytest -q
python -m compileall app
```

前端（Lint + Build）：

```bash
cd frontend
npm run lint
npm run build
```

## API Summary (`/api/v1`)

- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`
- `POST /kbs`
- `GET /kbs`
- `GET /kbs/{kb_id}`
- `PATCH /kbs/{kb_id}`
- `DELETE /kbs/{kb_id}`
- `POST /kbs/{kb_id}/documents:upload`
- `GET /kbs/{kb_id}/documents`
- `DELETE /documents/{doc_id}`
- `GET /jobs/{job_id}`
- `POST /jobs/{job_id}/retry`
- `POST /kbs/{kb_id}/qa`
- `GET /documents/{doc_id}/chunks`
- `GET /chunks/{chunk_id}`
- `GET /conversations`
- `GET /conversations/{conversation_id}/messages`
- `GET /audits`
- `GET /health/live`
- `GET /health/ready`

## Upload To GitHub

### 1) 首次上传（新仓库）

1. 在 GitHub 创建一个空仓库（不要勾选 README/.gitignore/license）。
2. 在本地项目目录执行：

```bash
cd C:\Users\Burning\Desktop\RAG
git branch --show-current
git remote add origin https://github.com/<your_name>/<your_repo>.git
git push -u origin main
git push -u origin feat/ui-observability-citation-source
git push origin --tags
```

说明：
- `main` 是基线版本，`feat/ui-observability-citation-source` 是当前功能分支。
- `.env` 已被 `.gitignore` 忽略，不会被上传。

### 2) 后续更新

```bash
cd C:\Users\Burning\Desktop\RAG
git add .
git commit -m "feat: your update message"
git push
```

### 3) 如果 remote 已存在（报错 `remote origin already exists`）

```bash
git remote -v
git remote set-url origin https://github.com/<your_name>/<your_repo>.git
git push -u origin <your_branch>
```

### 4) HTTPS 认证失败（需要 Token）

- GitHub 已不支持账号密码直接 push。
- 需使用 Personal Access Token（PAT）作为密码。

## Notes

- PDF 首版仅支持文本型 PDF，不包含 OCR。
- 向量模型默认 `text-embedding-v4`，维度 `1024`。
- 检索默认向量召回 40 + 关键词召回 40，再融合重排输出前若干上下文。
- `POST /kbs/{kb_id}/qa` 支持 `debug=true` 返回检索中间态。
