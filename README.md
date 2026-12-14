<div align="center">
  <h1>RAG Studio</h1>
  <img src="./images/logo.png" alt="Logo" width="60" height="60"/>
</div>

<p align="center">
  Hệ thống hỏi đáp tài liệu nội bộ (RAG) tiếng Việt, có trích dẫn nguồn và bộ benchmark so sánh
  3 embedding × 3 LLM bằng Ragas.<br/>
  <i>A Vietnamese document-QA RAG assistant with citations and a Ragas benchmark over 3 embeddings × 3 LLMs.</i>
</p>

<p align="center">
  <img src="./images/Chat.png" alt="Chat Screenshot" width="600"/>
</p>

## RAG Studio là gì?

RAG Studio là đồ án môn học (đề tài 6, xem `SPEC.md`) mở rộng từ mã nguồn mở
[Chat-RAG-Assistant](https://github.com/gabrielmrojas/Chat-RAG-Assistant). Người dùng tải tài liệu
(PDF/DOCX/TXT), hỏi đáp bằng tiếng Việt, nhận câu trả lời kèm trích dẫn `[n]` (file, trang/đoạn).
Điểm khác biệt: mỗi tài liệu có thể được index bằng nhiều mô hình embedding (mỗi mô hình một
collection ChromaDB riêng) và có thể chạy benchmark chấm điểm bằng Ragas cho 9 tổ hợp
embedding × LLM.

## Tính năng

- Chat RAG qua WebSocket/HTTP, prompt tiếng Việt, chỉ trả lời từ ngữ cảnh, từ chối khi không có thông tin.
- Trích dẫn nguồn (file, trang PDF / đoạn DOCX / chunk) hiển thị trong giao diện chat.
- Upload tài liệu PDF, DOCX, TXT (tối đa 20 MB); chunk 500 ký tự, overlap 100.
- 3 embedding (OpenAI ada-002, BGE-M3, PhoBERT local) và 3 LLM (Llama 3.1 8B, Ministral 8B, Gemini Flash); chọn model trong giao diện (model selector + Model Settings).
- Mỗi embedding có collection ChromaDB riêng, không trộn vector khác chiều.
- Benchmark: runner Ragas (faithfulness, answer relevancy, context precision, context recall) + latency, chạy bằng CLI hoặc màn hình Evaluation, xuất CSV/manifest.
- Docker Compose (Postgres + backend + frontend) và CI GitHub Actions.

## Kiến trúc

![Kiến trúc](docs/diagrams/architecture.png)

- **Frontend:** React 18 + TypeScript, Vite, Tailwind, Zustand (`frontend/`, cổng 6173).
- **Backend:** FastAPI, LangChain, ChromaDB, SQLAlchemy + Alembic (`backend/`, cổng 7000).
- **Model:** mọi LLM và embedding API đi qua OpenRouter bằng một khóa `OPENROUTER_API_KEY`; PhoBERT chạy local (sentence-transformers, CPU).
- **PostgreSQL:** metadata tài liệu, hội thoại, các lần chạy đánh giá.

Luồng CI (chỉ gồm những gì có trong `.github/workflows/ci.yml`):

![CI](docs/diagrams/cicd.png)

Nguồn sơ đồ: `docs/diagrams/architecture.mmd`, `docs/diagrams/cicd.mmd`.

## Quick start (Docker Compose)

Yêu cầu: Docker + Docker Compose, một khóa OpenRouter.

```bash
cp backend/.env.example backend/.env
# mở backend/.env, điền OPENROUTER_API_KEY=...
docker compose up -d --build
```

Lưu ý:
- `ALLOWED_ORIGINS` phải là **danh sách JSON**, ví dụ `["http://localhost:6173"]` (docker-compose.yml đã đặt sẵn cho `6173` và `5173`).
- `backend/.env` là tùy chọn trong Compose nhưng không có `OPENROUTER_API_KEY` thì các model API không dùng được (PhoBERT local vẫn index được).
- Không commit `backend/.env`.

Địa chỉ sau khi chạy:

| Dịch vụ | URL |
|---|---|
| Giao diện web | http://localhost:6173 |
| Backend API | http://localhost:7000 (Swagger: http://localhost:7000/docs) |
| Health check | http://localhost:7000/api/v1/health/ |
| PostgreSQL | chỉ trong mạng Compose (`postgres:5432`, db `chatrag_db`) |

Backend tự chạy `alembic upgrade head` khi khởi động. Dữ liệu nằm trong các volume `pgdata`, `chroma_db`,
`uploads`, `hf_cache` (cache model PhoBERT); `./results` và `./datasets` được mount vào container.
Lần đầu dùng PhoBERT sẽ tải model từ Hugging Face.

## Các model được hỗ trợ

Khai báo trong `backend/app/services/providers/registry.py`; ID mặc định trong `backend/app/core/config.py` (ghi đè qua biến môi trường tương ứng, ví dụ `BGEM3_MODEL_ID`).

| Loại | Key | Model ID | Chạy ở | Số chiều |
|---|---|---|---|---|
| Embedding | `ada-002` | `openai/text-embedding-ada-002` | OpenRouter | 1536 |
| Embedding | `bge-m3` (mặc định) | `baai/bge-m3` | OpenRouter | 1024 |
| Embedding | `phobert` | `VoVanPhuc/sup-SimCSE-VietNamese-phobert-base` | local CPU | 768 |
| LLM | `llama3` | `meta-llama/llama-3.1-8b-instruct` | OpenRouter | - |
| LLM | `mistral` | `mistralai/ministral-8b-2512` | OpenRouter | - |
| LLM | `gemini` (mặc định) | `google/gemini-3.5-flash` | OpenRouter | - |

Judge của Ragas: LLM `openai/gpt-4o-mini`, embedding `openai/text-embedding-3-small` (cũng qua OpenRouter).

## Chạy benchmark

Bộ dữ liệu: `datasets/corpus/` (6 tài liệu tiếng Việt) và `datasets/questions.json` (35 câu in-scope + 5 câu out-of-scope). Định dạng và lưu ý chi tiết: [`datasets/README.md`](datasets/README.md).

**CLI** (trong container backend):

```bash
docker compose exec backend python -m app.evaluation.cli \
  --dataset datasets/questions.json \
  --embeddings ada-002,bge-m3,phobert \
  --llms llama3,mistral,gemini \
  --ingest
# tùy chọn: --limit N (chỉ N câu đầu), --top-k 5 (mặc định)
```

`--ingest` index trước `datasets/corpus` vào corpus `bench` cho các embedding được chọn. Lệnh in bảng tóm tắt theo combo khi xong.

**Giao diện:** mở tab Evaluation, chọn bộ dữ liệu, các embedding và LLM rồi bắt đầu; xem tiến độ, bảng điểm tổng hợp và tải CSV. (Index corpus qua `POST /api/v1/evaluations/ingest` nếu chưa chạy bằng CLI.)

**Kết quả** ghi vào `results/<run_id>/` (trên máy host nhờ mount `./results`):

- `manifest.json`: cấu hình run, phiên bản prompt/model, ghi chú.
- `results.csv`: một dòng cho mỗi (câu hỏi, combo) với câu trả lời, contexts, điểm, latency, lỗi.
- `summary.csv`: trung bình theo combo và loại câu hỏi (`n_valid`/`n_total`, 4 metric, latency, `refusal_rate`).

Điểm của metric lỗi là rỗng (không phải 0) và không tính vào trung bình.

## Kiểm thử và CI

```bash
cd backend
pip install -r requirements.txt   # cần pytest, flake8
pytest -q -W ignore
```

Workflow `.github/workflows/ci.yml` chạy trên mỗi push và pull request: job `backend` (flake8 lỗi cú pháp/undefined name + pytest), job `frontend` (`npm ci`, `npm run build`), job `docker-build` (build image backend và frontend, sau hai job trên).

## Kế thừa vs tự phát triển

**Kế thừa từ Chat-RAG-Assistant** (base commit `310871565dd92e3db676d67b647558b3ab1bc51b`, MIT, © 2025 Gabriel Melendez): khung FastAPI + React, giao diện chat/sidebar, upload tài liệu, ChromaDB + PostgreSQL, WebSocket chat, scripts Windows.

**Nhóm phát triển thêm:**
- Registry model và adapter embedding/LLM qua OpenRouter, PhoBERT local.
- Cô lập index theo embedding (mỗi embedding một collection ChromaDB riêng).
- Hàm `answer()` dùng chung (chat và benchmark), prompt tiếng Việt có phiên bản, citations, đo latency.
- Pipeline xử lý PDF/DOCX/TXT có thông tin trang/đoạn.
- Evaluation runner (Ragas), CLI, xuất CSV/manifest, API và dashboard tối thiểu.
- Bộ dữ liệu benchmark và corpus tiếng Việt.
- Docker Compose với Postgres, healthcheck, volume; CI GitHub Actions.

## Hạn chế

- Không có workflow release/GHCR/smoke-gate và không có script deploy/rollback: triển khai chỉ là chạy Docker Compose thủ công trên máy demo.
- Không có chức năng upload bộ dữ liệu trên giao diện; dataset nằm trong `datasets/`.
- Dashboard Evaluation chỉ là bảng và danh sách run (không có biểu đồ Recharts; `recharts` chưa được cài). Danh sách tài liệu chỉ hiển thị một `embedding_model` mỗi tài liệu, chưa có badge trạng thái index theo từng embedding hay nút index lại theo model.
- OpenRouter bỏ qua tham số `n`, nên metric answer relevancy của Ragas chỉ dùng 1 câu hỏi sinh ra thay vì 3 (ghi trong manifest).
- PhoBERT cắt đầu vào ở 256 token (`MAX_SEQ_LENGTH`), pooling theo checkpoint thực tế (thường là mean pooling), nên chunk dài có thể bị mất phần cuối.
- Gemini được gọi qua OpenRouter, không phải API Google trực tiếp.
- Điểm Ragas là điểm của LLM judge, không phải chân lý; prompt nội bộ của Ragas bằng tiếng Anh nên có thể lệch với dữ liệu tiếng Việt.
- Latency khác biệt giữa model qua API (mạng + hàng đợi nhà cung cấp) và model local trên CPU, nên không so sánh trực tiếp được.
- DOCX: bảng không được parse, chỉ đoạn văn.
- Câu hỏi và đáp án benchmark do AI soạn, cần người rà soát (`datasets/REVIEW.md`) trước khi dùng số liệu.
- Một số tài liệu trong corpus đã cũ hoặc là bản dự thảo (xem `datasets/README.md`).

## Phát triển local (không dùng Docker)

Backend (Python 3.12, PostgreSQL 13+): tạo database `chatrag_db`, `cp backend/.env.example backend/.env` và chỉnh `DATABASE_URL`, `OPENROUTER_API_KEY`, `ALLOWED_ORIGINS` (danh sách JSON), rồi:

```bash
cd backend
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --host 0.0.0.0 --port 7000 --reload
```

Frontend (Node 20): `cd frontend && npm install && npm run dev -- --host --port 6173` (proxy API tới backend qua `VITE_PROXY_TARGET`, mặc định `http://localhost:7000`). Trên Windows có thể dùng `scripts\setup.bat`, `start-backend.bat`, `start-frontend.bat`, `start-all.bat` (kế thừa từ base repo, chưa kiểm thử lại cho RAG Studio; các script này vẫn dùng backend cổng 8000, trong khi Compose và proxy frontend mặc định dùng 7000).

Triển khai: xem `docs/deployment.md` (hướng dẫn gốc không dùng Docker).

## License

MIT License (giữ nguyên từ dự án gốc). Xem `LICENSE`.
