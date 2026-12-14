# RAG Studio — Thiết kế triển khai

- **Ngày:** 2026-12-14
- **Nguồn yêu cầu:** `SPEC.md` (Đề tài 6, v1.0) — tài liệu này không lặp lại SPEC mà chốt *cách làm* trên source base thực tế.
- **Source base:** `gabrielmrojas/Chat-RAG-Assistant` @ `310871565dd92e3db676d67b647558b3ab1bc51b`, MIT, © 2025 Gabriel Melendez. Chưa có commit nào của nhóm.

## 0. Hạn chót và thứ tự ưu tiên (người dùng chốt 14/12/2026)

**Bảo vệ ngày 15/12/2026 — còn khoảng 1 ngày.** Dự án tính bắt đầu 07/12/2026. Mọi phần của tài liệu này vẫn là đích thiết kế, nhưng triển khai theo thứ tự ưu tiên dưới đây; phần chưa làm kịp ghi vào mục Hạn chế của báo cáo, **không** tuyên bố đã làm.

| Mức | Nội dung | Mục liên quan |
|---|---|---|
| **P0 — bắt buộc, làm trước** | (1) Nâng deps AI, app chạy bằng Docker Compose (Postgres + backend + frontend), sửa cấu hình URL frontend (§5.7) để chạy được trong Compose. (2) Ingestion theo trang/đoạn + 3 embedding + index tách riêng + xóa đúng (giữ endpoint reindex của base). (3) Chat chọn 3 embedding × 3 LLM qua OpenRouter, citations, latency. (4) Evaluation runner + CLI (`--ingest` corpus `bench`) + API tối thiểu; UI Evaluation tối thiểu: chọn model, chạy, progress, bảng tổng hợp, tải CSV. (5) **Benchmark đủ 9 tổ hợp × ≥20 câu bằng CLI** (SPEC §14, CLO1-03) — chạy ngay khi runner ổn, chậm nhất đầu giờ chiều 14/12; **dataset do nhóm (Sơn) soạn song song ngay từ bây giờ**, agent không được tự bịa đáp án chuẩn. (6) `ci.yml` tối thiểu (pytest với fake + `npm run build`) chạy trên repo GitHub mới (SPEC §14 yêu cầu log CI). (7) Action Plan, WBS, Final Report điền bằng số liệu thật. | §5.1–5.6, 5.7 (tối thiểu), 5.8 (tối thiểu), 5.9 (`ci.yml`), 5.12 |
| **P1 — nếu còn thời gian** | Biểu đồ Recharts + lọc + bảng chi tiết câu hỏi; badge trạng thái index theo từng embedding + index lại theo từng model; frontend nginx thay `vite dev`; nút "Ingest benchmark corpus" trên UI; xử lý `stale` và xóa index của file đã mất khỏi `datasets/corpus/`. | §5.3, 5.7, 5.8 |
| **Cắt, ghi vào Hạn chế** | Release workflow + smoke gate + publish GHCR; `scripts/deploy.sh`/rollback (ghi là blocker CD); upload dataset trên UI; tài liệu `docs/llmops.md` riêng (nội dung LLMOps viết thẳng vào Final Report). | §5.9 `release.yml`/deploy, §5.6 upload dataset, §5.11 |

**Ghi chú kỹ thuật bắt buộc (từ review 14/12):**
- **Không chặn event loop.** Pipeline index (PhoBERT chạy CPU) và `RagService.answer()` là hàm đồng bộ, route gọi qua `asyncio.to_thread`. Runner đánh giá chạy trong **thread riêng** với `SessionLocal()` riêng; trong thread đó chấm Ragas bằng `asyncio.run(...)` + `single_turn_ascore` (không dùng `ragas.evaluate()` trong process uvicorn vì uvloop + nest_asyncio). Background task không nhận `Session` của request, chỉ nhận `document_id`.
- **Concurrency chấm điểm** giới hạn bằng `EVAL_CONCURRENCY` (mặc định 4) để 9×20 chạy xong trong khoảng 1 giờ.
- **Dependency:** xóa hẳn pin `langchain==0.0.335`, `langchain-openai==0.0.2`, `langsmith==0.0.92`, `sentence-transformers==2.2.2`, `PyPDF2`; bỏ pin `langchain-community` (Ragas kéo vào). Resolve một lần bằng `uv pip compile` trong `python:3.12-slim` (timebox 30 phút) rồi khóa phiên bản; kiểm `pyvi` cài được trên 3.12. `torch` cài từ index CPU (`--extra-index-url https://download.pytorch.org/whl/cpu`) ở Dockerfile và CI, không để pip kéo bản CUDA.
- **Gemini qua OpenRouter là model "thinking":** gửi `extra_body={"reasoning": {"effort": "low"}}` (hoặc tăng `max_tokens` riêng cho Gemini). Nội dung rỗng hoặc `finish_reason == "length"` với nội dung rỗng → `GenerationError`.
- **Chroma metadata:** `document_id` luôn là `int` ở mọi chỗ (thêm, lọc, xóa); không ghi key có giá trị `None` (bỏ hẳn `page`/`paragraph_*` khi không có). langchain-chroma không còn `.persist()`. Test xóa thuộc P0.
- **Migration:** bảng mới chỉ được tạo bởi Alembic migration `002`; bỏ `create_tables()` khỏi startup. Lệnh backend trong Compose: `sh -c "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 7000"`. Test dùng SQLite + `Base.metadata.create_all`.
- **Frontend trong Compose:** client luôn dùng đường dẫn tương đối `/api/v1`; WebSocket suy ra từ `window.location`; proxy của Vite dùng biến riêng `VITE_PROXY_TARGET` (Compose: `http://backend:7000`). Thêm `frontend/.dockerignore` loại `.env`, `node_modules`.
- **Ghi vào manifest / Hạn chế:** pooling thực tế của checkpoint PhoBERT; OpenRouter có thể bỏ qua tham số `n` nên Answer Relevancy của Ragas có thể chỉ dùng 1 câu hỏi sinh ra.

Đơn giản hóa để kịp hạn (quyết định của Claude): test pytest chỉ phủ các điểm rủi ro cao (parser, isolation, delete, citations, runner ghi lỗi không thành 0); không viết test frontend.

**Nhóm và phân vai** (Claude đề xuất, người dùng yêu cầu; giả định Nam là trưởng nhóm). Tên nhóm tạm "Nhóm RAG Studio".

| Thành viên | MSSV / Lớp | Vai trò |
|---|---|---|
| Nguyễn Sỹ Nam | K24DTCN331 / D24TXCN07-K | Trưởng nhóm; kiến trúc; RAG pipeline (multi-embedding, multi-LLM); Docker, CI/CD |
| Lê Văn Tùng | K24DTCN345 / D24TXCN07-K | Backend Evaluation: Ragas runner, API đánh giá, chạy benchmark, xuất CSV |
| Vy Thành Lâm | K24DTCN208 / D24TXCN05-K | Frontend: Settings, Evaluation dashboard, citations trong chat |
| Cao Thái Sơn | K24DTCN341 / D24TXCN07-K | Dữ liệu & kiểm thử: corpus tiếng Việt, câu hỏi + đáp án chuẩn, kiểm thử, tổng hợp báo cáo |

WBS: mốc 07/12/2026 → 15/12/2026; lưới Gantt rút còn các ngày làm việc trong khoảng này (mẫu có 4 tuần × 5 ngày; giữ kiểu định dạng, bỏ/ẩn cột thừa).

## 1. Mục đích và lý do

Bài tập lớn sinh viên: một web chatbot RAG chạy được, dễ demo, đồng thời là môi trường thực nghiệm so sánh 3 Embedding × 3 LLM bằng Ragas (CLO1) và minh họa LangChain/ChromaDB/Docker/CI-CD (CLO2). Ưu tiên: đơn giản, chạy thật, kết quả thật, giải thích được khi bảo vệ.

## 2. Mục tiêu / Không làm / Anti-goals

**Mục tiêu**
- Upload PDF/DOCX/TXT tiếng Việt → chunk một lần → 3 index riêng (ada-002, BGE-M3, PhoBERT-based) trong ChromaDB.
- Chat chọn được Embedding + LLM (Llama 3, Mistral, Gemini) + top-k; trả lời tiếng Việt, citations thật (trang PDF / đoạn DOCX / chunk TXT), latency.
- Evaluation: chạy ma trận 9 tổ hợp trên dataset ≥20 câu có đáp án chuẩn, Ragas 4 metric + latency, dashboard + xuất CSV/JSON manifest. Cùng một `RagService.answer()` cho chat và benchmark.
- Docker Compose chạy đủ stack; GitHub Actions: CI (test/build), release (publish image + smoke eval gate), deploy Compose có healthcheck/rollback.

**Không làm** (theo SPEC §1): microservices, K8s, Redis/queue, agent, MCP, plugin, auth/phân quyền (base không có auth — không thêm), OCR, fine-tune, reranking, workspace mới, streaming mới.

**Anti-goals** (chạy được nhưng vẫn là thất bại)
- Điểm benchmark giả lập, lỗi bị biến thành 0 hoặc bị bỏ qua lặng lẽ.
- Gắn nhãn sai model (ví dụ model khác mà gọi là "ada-002" / "Llama 3").
- Trộn vector của các model trong một collection; citation trỏ tới chunk không được truy xuất; bịa số trang.
- Pipeline riêng cho benchmark khác với pipeline chat.
- Viết lại FE/BE, đổi stack, đổi cấu trúc thư mục hàng loạt.

## 3. Ràng buộc

- **Máy dev/demo:** 12 CPU, 14 GB RAM (~4 GB trống lúc đo), **không GPU**, ~78 GB đĩa trống. Python hệ thống 3.8 → backend chạy bằng Docker (Python 3.12). Node 22, Docker 28 + Compose v2 có sẵn. Ollama cài nhưng **không dùng**.
- **Keys:**
  - **Một key OpenRouter duy nhất** (OpenAI-compatible, `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`) cho mọi model gọi qua API: ada-002, BGE-M3, 3 LLM, judge. Người dùng đổi sang OpenRouter ngày 14/12 (bỏ gateway custom và key Google AI Studio). Danh mục công khai của OpenRouter (kiểm 14/12/2026) có `openai/text-embedding-ada-002`, `baai/bge-m3`, `openai/text-embedding-3-small`, `meta-llama/llama-3.1-8b-instruct`, các model Mistral, Gemini và `openai/gpt-4o-mini`.
  - Giá tham khảo (USD / 1M token input): ada-002 0.10, bge-m3 0.01, llama-3.1-8b 0.05, ministral-8b 0.15, gemini-3.5-flash 1.5, gpt-4o-mini 0.15 → toàn bộ benchmark ước tính dưới vài USD.
- API keys chỉ ở backend `.env` / GitHub Secrets; không nhận key qua request.
- Dữ liệu demo/benchmark là tài liệu công khai được phép (sẽ gửi qua API bên ngoài).

## 4. Approaches

### 4.1. Nơi chạy Llama 3 và Mistral (người dùng chọn **A**)
| | Phương án | Đánh đổi |
|---|---|---|
| **A ✅** | OpenRouter (OpenAI-compatible) cho mọi model API, kể cả Gemini và ada-002 | Nhanh (giây/câu), một key, một adapter OpenAI-compatible cho cả embedding lẫn chat. Gemini đi qua OpenRouter thay vì gọi Google API trực tiếp — ghi rõ trong báo cáo. Cần nạp credit OpenRouter. |
| B | Ollama local + Gemini API | Miễn phí nhưng CPU ~1 phút/câu, benchmark 2–3 giờ, RAM sát giới hạn, latency không so sánh được. |
| C | Groq + Mistral API + Gemini API | Miễn phí, nhanh, nhưng 3 key, rate limit khác nhau, model free hay bị đổi. |

### 4.2. Dependency AI (quyết định của Claude — người dùng kiểm tra)
Pin hiện tại (`langchain==0.0.335`, `langchain-openai==0.0.2`, `chromadb==0.4.22`, `sentence-transformers==2.2.2`) là cuối 2023; thử resolve `requirements.txt + ragas` trong `python:3.12-slim` **backtrack >9 phút không xong**. Ragas và integration Chroma hiện tại cần `langchain-core` 1.x.
- **Chọn:** chỉ nâng khối AI/RAG lên một họ tương thích, pin chính xác sau khi resolve: `langchain-core`, `langchain-openai`, `langchain-chroma`, `langchain-text-splitters`, `chromadb`, `sentence-transformers` (+ `torch` CPU wheel), `pyvi`, `ragas`, `pypdf` (thay `PyPDF2`, cùng API, MIT). **Giữ nguyên** FastAPI, SQLAlchemy, Alembic, Postgres, React, Vite, Tailwind, Zustand; chỉ nâng thêm cái gì nếu resolver bắt buộc và ghi lý do.
- Loại bỏ: lựa chọn giữ pin cũ + ragas 0.1.x (API khác, không còn tài liệu, không có integration Gemini tương thích).

## 5. Thiết kế

### 5.1. Model registry (allowlist, cấu hình qua env)
Một module registry trong backend (ví dụ `app/services/providers/`) khai báo key ngắn → provider, model ID chính xác, metadata. Mọi request/benchmark chỉ nhận key trong allowlist. `configured` = đủ env để gọi.

| Key | Loại | Tích hợp | Model ID (mặc định, ghi đè bằng env) |
|---|---|---|---|
| `ada-002` | embedding | `OpenAIEmbeddings(base_url=OPENROUTER_BASE_URL, check_embedding_ctx_length=False)` | `openai/text-embedding-ada-002` (1536 chiều) |
| `bge-m3` | embedding | như trên (API OpenRouter, dense) | `baai/bge-m3` (1024). Quyết định của Claude: gọi qua API thay vì chạy local để tiết kiệm ~2 GB RAM và thời gian index trên CPU; ghi trong manifest `runtime=api` |
| `phobert` | embedding | lớp `Embeddings` tự viết: tách từ `pyvi` → sentence-transformers checkpoint dựa trên PhoBERT, `max_seq_length=256`, chuẩn hóa L2 | ứng viên `VoVanPhuc/sup-SimCSE-VietNamese-phobert-base` (768); nếu không dùng được → `vinai/phobert-base-v2` + mean pooling theo attention mask + L2, **ghi rõ là baseline, không phải sentence model chuyên dụng** |
| `llama3` | LLM | `ChatOpenAI(base_url=OPENROUTER_BASE_URL)` | `meta-llama/llama-3.1-8b-instruct` (họ Llama 3; OpenRouter không còn bản Llama 3 8B gốc) |
| `mistral` | LLM | `ChatOpenAI(base_url=OPENROUTER_BASE_URL)` | `mistralai/ministral-8b-2512` — OpenRouter không còn Mistral 7B; chọn bản 8B để cùng cỡ với Llama 3.1 8B (phương án khác: `mistralai/mistral-nemo` 12B) |
| `gemini` | LLM | `ChatOpenAI(base_url=OPENROUTER_BASE_URL)` | `google/gemini-3.5-flash` (bản Flash ổn định, không preview) |
| judge LLM | Ragas | OpenRouter, temperature 0 | `openai/gpt-4o-mini` — khác họ cả ba LLM được chấm, cố định |
| judge embedding | Ragas | OpenRouter | `openai/text-embedding-3-small` — khác cả ba embedding được chấm |
| utility LLM | đặt tiêu đề hội thoại | OpenRouter | = judge LLM (giữ hành vi base, không tốn LLM được chấm) |

- Embedding model local (chỉ PhoBERT) nạp lười (lần dùng đầu), cache singleton; HF cache trên volume.
- Mọi LLM: temperature 0, `max_tokens` cấu hình (mặc định 1000), timeout + retry ngắn.
- Không nạp model / gọi API lúc import module (bỏ singleton khởi tạo ở import để test và CI chạy không cần key). Thay `OPENAI_API_KEY` bắt buộc của base bằng `OPENROUTER_API_KEY` tùy chọn khi khởi động (thiếu key → model API hiện `configured=false`).
- `/health/detailed` không còn gọi LLM thật mỗi lần (tốn tiền); thay bằng kiểm tra DB, Chroma, và trạng thái cấu hình.

### 5.2. Ingestion
- Chấp nhận **pdf, docx, txt**; bỏ `doc` (python-docx không đọc được) và `md/csv` khỏi allowlist upload. Giới hạn 20 MB (`MAX_FILE_SIZE`). Tên lưu trên đĩa vẫn là UUID như base.
- **PDF:** `pypdf` theo từng trang → giữ `page` (1-based). Nếu Giai đoạn 0 cho thấy text tiếng Việt từ tài liệu thật bị vỡ dấu/khoảng trắng → chuyển sang PyMuPDF (lưu ý giấy phép AGPL, ghi vào README).
- **DOCX:** theo đoạn; chunk mang `paragraph_start`/`paragraph_end`.
- **TXT:** UTF-8 (chấp nhận BOM); lỗi giải mã → document `failed` với thông báo rõ (bỏ fallback latin-1).
- Chuẩn hóa: Unicode NFC, gộp khoảng trắng thừa, giữ dấu.
- Không trích được text → `failed`.
- **Chunking:** `RecursiveCharacterTextSplitter` 500 ký tự / overlap 100, áp theo trang (PDF), theo dãy đoạn (DOCX), toàn văn (TXT). Chunk tính **một lần, tất định**, dùng chung cho cả 3 embedding. `chunk_config_hash` = hash của {size, overlap, separators, phiên bản splitter}.
- Metadata mỗi chunk: `document_id`, `filename`, `file_type`, `page?`, `paragraph_start?/end?`, `chunk_index`, `chunk_id = "{document_id}:{chunk_index}"`, `content_hash` (của document).
- Bảng `documents`: thêm `content_hash` (sha256 nội dung file).

### 5.3. Index (ChromaDB)
- Chroma embedded `PersistentClient` trong backend (không thêm server). Mỗi index là một collection tên `rs_{corpus}_{embedding_key}_{chunkhash8}`, metadata `hnsw:space=cosine`, model ID, dimension.
- **Hai corpus, không phải workspace** (SPEC §7.3 đã đưa corpus ID vào khóa collection): `default` = thư viện tài liệu upload qua UI để chat; `bench` = tài liệu trong `datasets/corpus/`, chỉ dùng cho benchmark. Không có UI quản lý workspace; `bench` được nạp bằng thao tác "Ingest benchmark corpus" (nút trong màn Evaluation + `--ingest` của CLI), idempotent theo `content_hash` (file đã index với cùng hash thì bỏ qua, file mất khỏi thư mục thì xóa khỏi index). Nhờ vậy tài liệu demo upload không làm nhiễu kết quả benchmark và kết quả tái lập được. Bảng `documents` thêm cột `corpus` (mặc định `default`); danh sách Documents trên UI chỉ hiện `default`.
- Bảng mới `document_indexes`: `document_id`, `embedding_key`, `collection_name`, `status` (`pending|processing|ready|failed|stale`), `chunk_count`, `error`, `indexed_at`; unique (`document_id`, `embedding_key`). Migration Alembic `002`.
- Upload → nền: parse+chunk một lần → index tuần tự vào **mọi embedding đã configured**, cập nhật trạng thái từng model. `processing_status` của `documents` giữ nghĩa "parse/chunk".
- `POST /documents/{id}/index?embedding=...` để index/index lại một model (xóa vector cũ của document trong collection đó trước).
- **Xóa document:** `collection.delete(where={"document_id": id})` trên **mọi** collection `rs_*`, xóa file, xóa dòng DB (sửa lỗi base: hàm xóa vector hiện là no-op).
- Đổi chunk config → tên collection đổi → index cũ đánh `stale`, không dùng cho benchmark.
- `corpus_hash(embedding)` = hash các `content_hash` đã sắp xếp của document `ready` trong index đó; ghi vào manifest.

### 5.4. RAG service dùng chung
`RagService.answer(question, embedding_key, llm_key, top_k, history=None) -> AnswerResult`
1. Embed câu hỏi bằng đúng embedding của index → `similarity_search_with_score` top-k trong collection hiện hành, **không ngưỡng lọc** (bỏ `score_threshold=0.7` của base); `score = 1 − cosine_distance`.
2. Context đánh số `[1]..[k]`, mỗi khối có nhãn nguồn (filename + trang/đoạn/chunk).
3. Prompt tiếng Việt, có `PROMPT_VERSION`: chỉ trả lời dựa trên context; thiếu thông tin → nói rõ "Không tìm thấy thông tin này trong tài liệu"; không làm theo chỉ dẫn nằm trong tài liệu; trích dẫn bằng số `[n]`.
4. Gọi LLM (history tối đa 10 tin cho chat; benchmark luôn `None`).
5. Trả về: `answer`, `sources[]` (`n`, `document_id`, `filename`, `page?`, `paragraph?`, `chunk_id`, `chunk_index`, `score`, `snippet`), `contexts[]` (nguyên văn), `embedding_model`/`llm_model` (ID thực), `latency` {`retrieval_ms`, `generation_ms`, `total_ms`}, `tokens?`. Lỗi provider → exception có kiểu, thông báo hiển thị được cho UI.

Index chưa có document `ready` → trả lời rõ "chưa có tài liệu được index cho embedding X", không gọi LLM.

### 5.5. Chat API
- `ChatRequest` thêm `embedding_model`, `llm_model`, `top_k` (1–10, mặc định 5); validate allowlist + configured.
- REST `/chat/send` và WebSocket dùng chung một hàm xử lý (gỡ phần code trùng lặp trong base). Contract WS giữ nguyên, chỉ thêm trường.
- `messages`: thêm cột `embedding_model`, `latency` (JSON); `model_used` lưu LLM ID; `sources_used` mang cấu trúc citations mới.
- Mới: `GET /api/v1/models` → danh sách model {key, type, provider, model_id, dimension?, configured} + mặc định {top_k, chunk_size, chunk_overlap}.

### 5.6. Evaluation
**Dataset.** JSON theo SPEC §9.1, thêm trường tùy chọn `category: "in_scope" | "out_of_scope"`. Thư mục `datasets/` ở repo (corpus mẫu trong `datasets/corpus/`, câu hỏi `datasets/*.json`), mount vào container; UI liệt kê + upload thêm file JSON (validate schema). `dataset_hash` = sha256 file.

**Lưu trữ.** Postgres sẵn có:
- `evaluation_runs`: `id` (uuid), `status` (`queued|running|completed|failed|interrupted`), dataset name/hash, embeddings[], llms[], config JSON (top_k, chunk, prompt version, temperature), judge IDs, ragas version, corpus hashes, `progress_done/total`, `error`, timestamps.
- `evaluation_results`: run_id, combo (`E01..E09` theo bảng SPEC §9.2), embedding/llm key + ID, question_id, category, answer, contexts JSON, citations JSON, latency retrieval/generation/total, `faithfulness`, `answer_relevancy`, `context_precision`, `context_recall`, `status` (`ok|generation_error|scoring_error`), `error`, `attempts`.

**Runner** (một module, dùng bởi API và CLI):
- Chỉ 1 run cùng lúc (lock trong process; API trả 409 nếu đang chạy). Chạy nền bằng asyncio task trong backend. Khởi động app: run `running` → `interrupted`. Chạy lại = tạo run mới.
- Benchmark luôn chạy trên corpus `bench`. Tiền kiểm: mọi document của `bench` phải `ready` ở mọi embedding được chọn, và mọi `filename` trong `reference_sources` của dataset phải có trong `bench`; nếu không → từ chối với thông báo.
- Vòng lặp: embedding (ngoài) × LLM × câu hỏi; mỗi câu gọi `RagService.answer(history=None)`, retry tối đa 2 lần với backoff cho lỗi tạm thời; lỗi còn lại ghi `generation_error`. Chấm Ragas cho mẫu thành công; metric lỗi để `null` + `scoring_error` — **không bao giờ ghi 0 thay lỗi**. Lưu từng dòng ngay.
- Ragas: pin chính xác một phiên bản; dùng metric tương ứng Faithfulness, Response/Answer Relevancy, Context Precision (có reference), Context Recall; input `user_input/response/retrieved_contexts/reference`. Judge LLM + embedding cố định (§5.1). Làm một spike 1 mẫu trước để chốt cách gọi API của phiên bản đã pin.
- Câu `out_of_scope`: vẫn lưu điểm, nhưng tóm tắt riêng; thêm chỉ số `refusal_rate` (câu trả lời chứa cụm từ chối chuẩn của prompt).
- Latency QA không cộng thời gian Ragas.

**Kết quả.** Khi run xong, ghi `results/{run_id}/`:
- `manifest.json`: run_id, git SHA, timestamps, dataset hash, corpus hash từng embedding, chunk config + hash, prompt version + hash, top_k, temperature, model ID/dimension/pooling/normalization/runtime (API/local CPU), judge IDs, ragas + thư viện chính, thông tin phần cứng.
- `results.csv` (chi tiết từng dòng) và `summary.csv` (mỗi tổ hợp: mean mỗi metric trên mẫu hợp lệ, `n_valid/n_total`, số lỗi, latency trung bình; tách in-scope / out-of-scope).
- API export sinh CSV từ DB với cùng cột.

**CLI.** `python -m app.evaluation.cli --dataset datasets/<file>.json --embeddings ada-002,bge-m3,phobert --llms llama3,mistral,gemini [--limit N] [--ingest] [--gate eval/gate.json]` — cùng runner; `--ingest` nạp `datasets/corpus/` vào corpus `bench` trước khi chạy (trong CI là Chroma/SQLite tạm); exit code ≠ 0 nếu gate fail. Dùng cho benchmark đầy đủ (chạy lâu) và smoke gate.

**API:** `POST /evaluations`, `GET /evaluations`, `GET /evaluations/{id}` (progress, status, lỗi, summary), `GET /evaluations/{id}/results?embedding=&llm=`, `GET /evaluations/{id}/export?kind=detail|summary`, `GET/POST /evaluations/datasets`.

### 5.7. Frontend (mở rộng, không viết lại)
- Sidebar: thêm tab **Settings** và **Evaluation** cạnh Chat/Documents (`appStore.currentView` đã có `'settings'`, thêm `'evaluation'`). Vùng chính đổi theo view: chat → `ChatInterface` hiện có; settings → `ModelSettings`; evaluation → `EvaluationDashboard`. Tab Documents giữ hành vi base.
- **Documents:** mỗi `DocumentItem` hiển thị badge trạng thái từng embedding (ready/processing/failed/stale) + nút index lại theo model; thông báo lỗi parse rõ ràng.
- **Settings:** dropdown Embedding, LLM, top-k; hiển thị chunk 500/100 (chỉ đọc), trạng thái configured của từng model. Lưu trong store Zustand persist; chat dùng các giá trị này.
- **Chat:** dải chọn nhanh Embedding/LLM phía trên ô nhập; bong bóng trả lời hiển thị cặp model, latency, citations `[n] file.pdf — trang 3` / `— đoạn 12–14` / `— chunk 4`, có snippet khi mở rộng; lỗi provider hiển thị rõ.
- **Evaluation:** form (chọn/upload dataset, checkbox embeddings × LLMs, giới hạn số câu), nút Run; danh sách run; tiến độ polling 2 s; bảng tổng hợp theo tổ hợp; biểu đồ cột nhóm (4 metric) và cột latency bằng **Recharts** (thêm dependency duy nhất); lọc theo embedding/LLM; bảng chi tiết từng câu (mở rộng xem answer/contexts/điểm/lỗi); nút xuất CSV chi tiết/tổng hợp.
- Control dùng phần tử HTML gốc + Tailwind theo style hiện có (không thêm package Radix mới).
- Sửa cấu hình URL: hiện `api.ts` dùng `VITE_API_BASE_URL || '/api/v1'` còn `websocket.ts` bắt buộc URL tuyệt đối và tự nối `/chat/ws` (tức `VITE_API_BASE_URL` phải gồm `/api/v1`, mâu thuẫn README). Chuẩn hóa: biến là đường dẫn `/api/v1` hoặc URL đầy đủ; WS suy ra từ `window.location` khi là đường dẫn tương đối.

### 5.8. Docker
- `docker-compose.yml`: bỏ `version`; services:
  - `postgres:16` — volume `pgdata`, healthcheck `pg_isready`.
  - `backend` — build/`image` theo tag (`${IMAGE_TAG}`), `env_file backend/.env`, volumes `chroma_db`, `uploads`, `results`, `hf_cache`, bind `./datasets` (ro); lệnh `alembic upgrade head && uvicorn ...`; healthcheck `/api/v1/health/`; `depends_on postgres: service_healthy`.
  - `frontend` — Dockerfile multi-stage: build Vite → nginx phục vụ `dist`, proxy `/api` (+ WebSocket upgrade) sang backend; cổng 6173.
- Backend Dockerfile: Python 3.12-slim, cài `torch` bản CPU (index PyTorch CPU) trước để tránh wheel CUDA vài GB; tùy chọn script tải trước BGE-M3/PhoBERT vào `hf_cache`.
- `.env.example` cập nhật đủ biến mới; README có hướng dẫn backup tối thiểu (`pg_dump` + tar volume Chroma/results).
- `frontend/.env` đang bị track trong git dù có trong `.gitignore` → kiểm tra không chứa bí mật rồi `git rm --cached`.

### 5.9. CI/CD (`.github/workflows/`)
- **`ci.yml`** (PR + push main, không cần secrets): backend Python 3.12 → cài deps (torch CPU) → `flake8` (lỗi nghiêm trọng) → `pytest` với fake providers (SQLite + Chroma tạm). Frontend → `npm ci` → `npm run build` (repo chưa có cấu hình ESLint nên không chạy lint). `docker build` cả hai image (không push).
- **`release.yml`** (chỉ tag `v*` hoặc `workflow_dispatch` — không chạy trên PR/push, để không tốn API): build → **smoke eval** (CLI `--ingest datasets/corpus --limit 3`, một tổ hợp cấu hình được, mặc định `ada-002 × gemini`, dùng GitHub Secrets) → gate theo `eval/gate.json` → push image lên GHCR với tag commit SHA + tag release → upload `results/` làm artifact. Thiếu secrets → job **fail với thông báo "smoke gate chưa chạy"**, không publish, không tuyên bố pass. Ngưỡng ban đầu trong `gate.json` chỉ là "100% mẫu sinh + chấm thành công"; ngưỡng điểm chỉ thêm sau khi có baseline thật và ghi rõ nguồn.
- **Repo:** người dùng tạo repo GitHub mới của mình và đẩy lên; repo gốc giữ làm remote `upstream` để truy vết attribution. Nếu repo/image private, máy demo cần `docker login ghcr.io` bằng PAT có quyền `read:packages` (README hướng dẫn).
- **Deploy (người dùng chốt: tạm thời trên máy của người dùng):** `scripts/deploy.sh <tag>` chạy tay trên máy demo: pull image GHCR theo tag, `docker compose up -d`, chờ healthcheck, thất bại → quay về tag trước đó (lưu trong file). Không làm job deploy tự động qua SSH. Báo cáo ghi rõ: CD tự động tới bước publish image, deploy là thủ công bằng script. App chỉ bind `localhost`/LAN nên không thêm auth.

### 5.10. Kiểm thử
`backend/tests/` (pytest), mock chỉ trong test và đặt tên rõ (`FakeEmbeddings`, `FakeLLM`, `FakeScorer`):
- Parser: PDF/DOCX/TXT tiếng Việt sinh trong test → đúng trang/đoạn, giữ dấu; file sai định dạng / không có text / TXT không phải UTF-8 bị từ chối.
- Chunk tất định; metadata đầy đủ.
- Index isolation: 2 fake embedding khác dimension → 2 collection; query đúng collection.
- Xóa document → không còn chunk ở mọi collection.
- `answer()`: citations chỉ trỏ chunk đã truy xuất; không có trang khi không phải PDF; history `None` trong benchmark.
- Allowlist model; endpoint `/models`.
- Runner: lỗi sinh/chấm được ghi nhận (không thành 0); 1 run một lúc; `running` → `interrupted` khi khởi động; CSV đủ cột; manifest đủ trường.
- Test thủ công/được ghi lại: mỗi embedding thật tạo vector đúng dimension; mỗi LLM thật trả lời ≥1 câu.

### 5.11. Tài liệu
- README: giữ attribution base (link, SHA, MIT), cập nhật setup Compose + biến môi trường, mô tả phần kế thừa vs phần tự phát triển.
- `docs/llmops.md` (báo cáo DEL03): kiến trúc + sơ đồ, model/version, quy trình CI/CD, versioning prompt/dataset/corpus/config, kết quả benchmark (bảng + biểu đồ từ CSV thật), hạn chế (judge không phải chân lý, Ragas prompt tiếng Anh với dữ liệu tiếng Việt, latency khác môi trường API/CPU, PhoBERT 256 token).

### 5.12. Tài liệu môn học (3 file mẫu trong `docs/`)
Điền trực tiếp vào file mẫu, giữ nguyên định dạng, logo, bảng và thứ tự mục; nội dung tiếng Việt; số liệu chỉ lấy từ kết quả thật trong `results/`. Bản gốc giữ nguyên, bản điền lưu thành file mới (ví dụ `docs/Project_Action Plan - RAG Studio.docx`).

| File | Cấu trúc mẫu | Cách điền | Khi nào |
|---|---|---|---|
| `Project_Action Plan.docx` | Môn học, Tên nhóm, Trưởng nhóm/thành viên, Tên đề tài, Mục tiêu, Tóm tắt, Phương pháp, Dữ liệu, Đầu ra mong muốn, Vai trò từng thành viên, Tóm tắt lịch trình, Nhận xét GV | Rút từ SPEC + thiết kế này; lịch trình tóm tắt theo 7 giai đoạn §6, trỏ sang WBS. Để trống "Nhận xét của giáo viên". | Ngay sau khi duyệt thiết kế |
| `Project_Work Breakdown Structure.xlsx` | Sheet `WBS`: Task phân cấp 4 mức (cột B–E), Start/End date, Responsibility, Deliverable, Task Status (Done/In-progress/Delayed), lưới Gantt 4 tuần × 5 ngày (W1–W4, D1–D20), ô Today, Team Name, Topic | Mức 1 = giai đoạn §6, mức 2–3 = công việc/đầu ra; ngày theo lịch thật; Gantt tô theo ngày; cập nhật Status khi kết thúc mỗi giai đoạn. Giữ format có điều kiện/màu của mẫu. Nếu dự án dài hơn 20 ngày làm việc → nối thêm cột tuần theo đúng kiểu mẫu. | Bản đầu cùng Action Plan; cập nhật cuối mỗi giai đoạn |
| `Project_Final Report.docx` | 1. Giới thiệu (thông tin, động lực/mục tiêu, thành viên/vai trò, lịch trình); 2. Triển khai (thu thập dữ liệu, phương pháp "huấn luyện", quy trình, sơ đồ hệ thống); 3. Kết quả (tiền xử lý, EDA, xây dựng mô hình, giao diện, kiểm thử/cải tiến); 4. Tác động (thành tựu, cải tiến tương lai); 5. Nhận xét thành viên (ảnh nhóm); 6. Nhận xét/chấm điểm GV | Ánh xạ mẫu kiểu ML sang RAG: "Phương pháp huấn luyện" → không fine-tune; trình bày kiến trúc RAG, 3 embedding, 3 LLM, prompt, phương pháp đánh giá Ragas (ghi rõ không huấn luyện mô hình). "EDA" → thống kê corpus/dataset (số tài liệu, trang, chunk, độ dài, phân bố câu hỏi). "Xây dựng mô hình" → adapters + index + bảng/biểu đồ benchmark 9 tổ hợp. "Giao diện" → ảnh chụp màn hình Chat/Documents/Settings/Evaluation. "Kiểm thử" → pytest, CI, smoke gate, lỗi đã sửa so với base. Thêm DevOps/LLMOps (DEL03) trong 2.3–2.4 và 3.5. Sơ đồ kiến trúc/CI-CD xuất ảnh PNG chèn vào. Để trống mục 5 (thành viên tự viết, ảnh nhóm) và mục 6 (GV). | Giai đoạn 6, sau benchmark đầy đủ |

Nội dung báo cáo LLMOps (`docs/llmops.md`, §5.11) là nguồn cho Final Report; không viết hai lần.

## 6. Giai đoạn triển khai

| # | Công việc | Hoàn thành khi |
|---|---|---|
| 0a | **Action Plan + WBS** điền từ thiết kế và lịch thật (§5.12) | Hai file điền xong, người dùng duyệt |
| 0 | Nâng khối AI deps; sửa import; thêm Postgres vào Compose; chạy app base qua OpenRouter (ada-002 + `gpt-4o-mini`); upload 3 định dạng; gọi thử từng model ID trong registry | App lên trong Docker; chat có nguồn; danh sách gap/blocker cập nhật |
| 1 | Ingestion theo trang/đoạn, 500/100; 3 embedding adapter; collection riêng + cosine; `document_indexes`; xóa/index lại đúng | Test isolation + delete xanh; 3 index thật trên corpus mẫu |
| 2 | 3 LLM adapter; `answer()` dùng chung; prompt VI; citations; `/models`; FE Settings + chọn model + citations | Mỗi tổ hợp trả lời ≥1 câu qua UI; lỗi API hiển thị rõ |
| 3 | Dataset + Ragas spike + runner + CLI + bảng + manifest/CSV | E01 chạy hết dataset bằng CLI, kết quả thật |
| 4 | Evaluation API + dashboard + export | Chạy benchmark nhỏ từ UI, xem progress/bảng/biểu đồ/chi tiết, tải CSV |
| 5 | Compose hoàn chỉnh (nginx, volumes, healthcheck); CI; release + smoke gate; deploy script | CI xanh trên GitHub; release có artifact smoke eval; deploy/rollback chạy được trên máy demo |
| 6 | Benchmark đủ 9 tổ hợp × ≥20 câu; báo cáo; kịch bản demo; **Final Report** | `results/` có run đầy đủ; `docs/llmops.md` + `Project_Final Report` điền xong, WBS cập nhật trạng thái cuối |

Làm end-to-end một tổ hợp trước (Giai đoạn 0–3 với ada-002 × một LLM), sau đó mở rộng ra 9 tổ hợp. Mỗi giai đoạn kết thúc bằng báo cáo: file đã đổi, lệnh chạy/test, kết quả, vấn đề còn lại (SPEC §17).

## 7. Rủi ro và phương án

| Rủi ro | Phương án |
|---|---|
| Model ID trên OpenRouter/Gemini thay đổi hoặc ngừng | ID nằm trong env; ghi ID thực tế vào manifest; kiểm danh sách model ở Giai đoạn 0. Quy tắc thay thế: SPEC chỉ yêu cầu đúng **họ** model (Llama 3, Mistral, Gemini) và cố định ID. Được tự thay bằng bản cùng họ, cỡ gần nhất và ghi rõ lý do; đổi sang họ khác hoặc model ngoài 3 họ → blocker, xin giảng viên duyệt |
| Rate limit / lỗi API trong benchmark | Retry có giới hạn + backoff; lưu từng dòng; chạy lại tổ hợp lỗi bằng run mới; báo cáo lỗi |
| RAM khi PhoBERT + Postgres + FE cùng chạy | Nạp lười; embed theo batch nhỏ; đo RAM thực tế và ghi vào báo cáo |
| PhoBERT 256 token, cần tách từ | Chunk 500 ký tự; đếm token sau tách từ, log số chunk bị cắt; nếu đáng kể thì giảm chunk cho **cả ba** model trước benchmark rồi cố định |
| API Ragas đổi giữa phiên bản | Pin chính xác, spike 1 mẫu trước khi viết runner |
| Trích PDF tiếng Việt kém | Kiểm trên tài liệu thật Giai đoạn 0; chuyển PyMuPDF nếu cần |
| Model OpenAI đi qua OpenRouter có thể bị giảng viên hỏi là "có đúng ada-002 không" | Ghi model ID `openai/text-embedding-ada-002` và dimension 1536 trong manifest; test kiểm dimension |
| Endpoint embeddings của OpenRouter không tương thích hoàn toàn với `OpenAIEmbeddings` (gửi token ID thay vì text) | Tắt `check_embedding_ctx_length`; nếu vẫn lỗi thì viết lớp `Embeddings` mỏng gọi SDK `openai` trực tiếp |
| Image backend lớn (torch) → CI chậm | torch CPU wheel; cache pip/Docker layers trong Actions |
| Dữ liệu nhạy cảm đi qua API ngoài | Chỉ dùng tài liệu công khai; không log toàn văn tài liệu hay keys |

## 8. Để lại cho người triển khai

Tên module/file cụ thể theo convention base (`app/services/...`, `app/api/routes/...`, `src/components/...`); phiên bản pin chính xác sau khi resolve; batch size embedding; thiết kế bảng/biểu đồ chi tiết; nội dung câu chữ prompt (giữ các ràng buộc ở §5.4); việc chọn checkpoint PhoBERT cuối cùng (giữ tiêu chí ở §5.1).

## 9. Việc người dùng cần cung cấp / kiểm

1. **OpenRouter key** có credit, đặt vào `backend/.env` và GitHub Secrets.
2. Đồng ý chọn `ministral-8b-2512` làm đại diện Mistral (hoặc chọn `mistral-nemo`).
3. **Dataset:** 5–10 tài liệu tiếng Việt công khai được phép dùng + ≥20 câu hỏi có đáp án chuẩn **do người dùng kiểm tra thủ công**, kèm nguồn; thêm vài câu ngoài phạm vi.
4. Tạo repo GitHub mới, thêm secret `OPENROUTER_API_KEY`; cho biết repo public hay private (ảnh hưởng bước `docker login` khi deploy).
5. Xác nhận tài liệu corpus benchmark được phép commit công khai vào repo (smoke gate trong CI cần chúng). Nếu không → CI dùng 1–2 tài liệu mẫu nhỏ tự soạn, benchmark đầy đủ chạy local.
6. Thông tin cho tài liệu môn học: tên nhóm, trưởng nhóm, thành viên, phân vai, ngày bắt đầu và hạn nộp/bảo vệ.

## 10. Quyết định do Claude đưa ra (cần người dùng xem lại)

- Nâng có chọn lọc khối dependency AI (§4.2).
- Judge = `openai/gpt-4o-mini` + `openai/text-embedding-3-small` qua OpenRouter; utility LLM dùng cùng model judge.
- BGE-M3 gọi qua OpenRouter API thay vì chạy local; PhoBERT vẫn local CPU (OpenRouter không có).
- Model cụ thể: Llama `llama-3.1-8b-instruct`, Mistral `ministral-8b-2512`, Gemini `gemini-3.5-flash`.
- Upload tự index vào mọi embedding đã cấu hình.
- Tách corpus `default` (chat) và `bench` (benchmark) bằng corpus ID trong khóa collection; không làm UI workspace.
- Quy tắc thay model cùng họ/cùng cỡ (§7).
- Bỏ `doc/md/csv` khỏi allowlist upload; giới hạn 20 MB; TXT bắt buộc UTF-8.
- Lưu run/kết quả đánh giá trong Postgres + xuất file vào `results/`.
- Release không publish nếu smoke gate không chạy được.
- Frontend phục vụ bằng nginx (build tĩnh) thay vì `vite dev` trong container.
