# RAG Studio Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mở rộng source base Chat-RAG-Assistant thành RAG Studio: 3 embedding × 3 LLM qua OpenRouter, citations, Ragas benchmark 9 tổ hợp có kết quả thật, Docker Compose, CI, và 3 tài liệu môn học — kịp bảo vệ 15/12/2026.

**Architecture:** Modular monolith giữ nguyên (FastAPI + Postgres + Chroma embedded + React/Vite). Thêm registry model (OpenRouter OpenAI-compatible + PhoBERT local), index Chroma tách theo `corpus/embedding/chunk-hash`, một hàm `answer()` đồng bộ dùng chung cho chat và benchmark, runner đánh giá chạy trong thread riêng + CLI.

**Tech Stack:** Python 3.12, FastAPI 0.104, SQLAlchemy 2 + Alembic, Postgres 16, LangChain core 1.x (`langchain-openai`, `langchain-chroma`, `langchain-text-splitters`), chromadb, sentence-transformers + torch CPU, pyvi, pypdf, python-docx, ragas (pin sau spike), React 18 + Vite 5 + Tailwind + Zustand.

**Spec:** `docs/superpowers/specs/2026-12-14-rag-studio-design.md` (đọc §0 trước — ưu tiên P0/P1/cắt và ghi chú kỹ thuật bắt buộc).

## Global Constraints

- Hạn: bảo vệ 15/12/2026. Làm theo thứ tự task; task đánh dấu **[P1]** chỉ làm khi mọi task P0 xong.
- Không viết lại FE/BE, không đổi stack, không thêm hạ tầng (không Redis/queue/Ollama). Giữ API và UI cũ hoạt động.
- Mọi model API đi qua **một** key OpenRouter: `OPENROUTER_API_KEY`, `OPENROUTER_BASE_URL=https://openrouter.ai/api/v1`.
- Model ID mặc định (ghi đè bằng env): `openai/text-embedding-ada-002` (1536), `baai/bge-m3` (1024), PhoBERT local `VoVanPhuc/sup-SimCSE-VietNamese-phobert-base` (768, fallback `vinai/phobert-base-v2` mean-pooling + L2, ghi rõ baseline), `meta-llama/llama-3.1-8b-instruct`, `mistralai/ministral-8b-2512`, `google/gemini-3.5-flash`; judge `openai/gpt-4o-mini` + `openai/text-embedding-3-small`.
- Registry key: embeddings `ada-002`, `bge-m3`, `phobert`; LLM `llama3`, `mistral`, `gemini`.
- Chunk 500 ký tự / overlap 100; top-k mặc định 5 (cho phép 1–10); temperature 0; `max_tokens` 1000; không reranking, không score threshold.
- Upload chỉ `pdf`, `docx`, `txt`; tối đa 20 MB (`MAX_FILE_SIZE=20971520`); TXT bắt buộc UTF-8.
- Câu từ chối chuẩn: `Không tìm thấy thông tin này trong tài liệu.`
- Không bao giờ ghi điểm 0 thay cho lỗi; không có điểm giả. Fake/mocks chỉ trong `backend/tests/`, tên bắt đầu bằng `Fake`.
- `document_id` trong metadata Chroma luôn là `int`; không ghi metadata có giá trị `None`.
- Không đọc/commit `.env`; key chỉ ở `backend/.env` và GitHub Secrets.
- Commit sau mỗi task, message tiếng Anh dạng `feat:`/`fix:`/`chore:`/`docs:`, kết thúc bằng dòng `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Chưa có remote mới thì chỉ commit local, không push.
- Lệnh test chuẩn (venv Python 3.12 tạo ở Task 1): `cd backend && .venv/bin/pytest -q`.

## Review Focus

1. PDF có trang trống hoặc PDF scan không có text → trang trống bị bỏ qua; toàn bộ rỗng → document `failed` với thông báo, không crash. (Test ở Task 2.)
2. Hỏi khi index của embedding được chọn chưa có chunk nào (chưa index xong) → trả lời thông báo rõ, **không gọi LLM**. (Test ở Task 5.)
3. LLM trả về nội dung rỗng (Gemini thinking hết token) → `GenerationError`, UI hiện lỗi, không hiện bong bóng trống; runner ghi `generation_error`. (Test ở Task 5 và Task 7.)
4. Xóa document trong lúc đang index → không còn vector mồ côi: hàm index kiểm tra document còn tồn tại sau khi add, nếu không thì xóa chunk vừa add. (Test ở Task 4.)
5. Gửi lần chạy đánh giá thứ hai khi lần đầu đang chạy → HTTP 409; backend restart giữa chừng → run chuyển `interrupted`. (Test ở Task 8.)

---

## Bản đồ file

| File | Trách nhiệm | Task |
|---|---|---|
| `backend/requirements.txt`, `backend/Dockerfile`, `docker-compose.yml`, `backend/.env.example`, `frontend/.dockerignore`, `frontend/Dockerfile`, `frontend/vite.config.ts` | deps, chạy Compose | 1, 6 |
| `backend/app/core/config.py` | biến môi trường mới | 1 |
| `backend/tests/conftest.py`, `backend/tests/fakes.py` | SQLite + Chroma tạm, `FakeEmbeddings`, `FakeLLM` | 1, 3 |
| `backend/app/services/document_processor.py` | parse theo trang/đoạn, chuẩn hóa, chunk + metadata | 2 |
| `backend/app/services/providers/registry.py`, `providers/phobert.py` | allowlist + factory embedding/LLM | 3 |
| `backend/app/api/routes/models.py` | `GET /models` | 3 |
| `backend/app/models/document.py`, `models/chat.py`, `models/evaluation.py`, `alembic/versions/002_rag_studio.py` | bảng mới/cột mới | 4 |
| `backend/app/services/vector_store.py` | collection theo corpus/embedding, add/search/delete | 4 |
| `backend/app/services/indexing.py` | parse → chunk → index mọi embedding, trạng thái `document_indexes` | 4 |
| `backend/app/services/prompts.py`, `backend/app/services/rag_service.py` | `answer()` dùng chung | 5 |
| `backend/app/api/routes/chat.py`, `schemas/chat.py`, `services/llm_service.py` | chat dùng `answer()` | 5 |
| `frontend/src/...` (liệt kê ở Task 6, 8) | Settings, chọn model, citations, Evaluation | 6, 8 |
| `backend/app/evaluation/{dataset,corpus,scoring,runner,export,cli}.py` | đánh giá | 7 |
| `backend/app/api/routes/evaluations.py` | API đánh giá | 8 |
| `datasets/` (`corpus/`, `questions.json`) | dữ liệu do nhóm cung cấp | 9 |
| `.github/workflows/ci.yml` | CI | 10 |
| `docs/*.docx`, `docs/*.xlsx` (bản điền) | tài liệu môn học | 0, 11 |

---

### Task 0: Action Plan + WBS (làm song song, không phụ thuộc code)

**Files:**
- Create: `docs/Project_Action Plan - RAG Studio.docx` (từ `docs/Project_Action Plan.docx`)
- Create: `docs/Project_Work Breakdown Structure - RAG Studio.xlsx` (từ file mẫu)

Dùng skill `anthropic-skills:docx` (unpack → sửa `word/document.xml` → zip → validate) và `anthropic-skills:xlsx` (openpyxl, giữ style). Không sửa file mẫu gốc.

- [ ] **Step 1: Điền Action Plan** — thay mọi placeholder `<...>`:
  - Môn học: "Phát triển hệ thống thông minh"; Tên nhóm: "Nhóm RAG Studio".
  - Trưởng nhóm: Nguyễn Sỹ Nam; thành viên: Lê Văn Tùng, Vy Thành Lâm, Cao Thái Sơn (kèm MSSV/lớp như spec §0).
  - Tên đề tài: "RAG Studio — Trợ lý hỏi đáp tài liệu nội bộ dựa trên RAG, so sánh đa Embedding và đa LLM".
  - Mục tiêu / Tóm tắt / Phương pháp / Dữ liệu / Đầu ra: rút từ SPEC §1, §7, §9 và spec §0–§5 (OpenRouter, 3×3 model, Ragas 4 metric, Docker + CI); mỗi mục 3–6 câu.
  - Vai trò: bảng phân vai spec §0.
  - Lịch trình tóm tắt: 07/12–15/12/2026 theo các giai đoạn spec §6, câu "Chi tiết xem WBS".
  - Để nguyên "Nhận xét của giáo viên".
- [ ] **Step 2: Điền WBS** — `B8` tên nhóm, `B9`/ô kế bên đề tài, `E7` = 15/12/2026; hàng 13 (ngày) = các ngày 07/12 → 15/12/2026 (7 ngày làm việc + ghi chú cuối tuần nếu làm), ẩn các cột ngày thừa (giữ định dạng); từ hàng 14: mức 1 = giai đoạn (0a Kế hoạch, 0 Baseline, 1 Ingestion & Embedding, 2 Multi-LLM & Chat, 3 Evaluation, 4 Evaluation UI, 5 Docker & CI, 6 Benchmark & Báo cáo), mức 2 = công việc chính mỗi giai đoạn; cột Start/End/Responsibility/Deliverable/Status điền đủ; tô ô Gantt theo khoảng ngày bằng fill màu có sẵn của mẫu. Trạng thái: việc trước 14/12 (phân tích, thiết kế) = Done, còn lại = In-progress.
- [ ] **Step 3: Kiểm tra** — render cả hai sang PDF (`python scripts/office/soffice.py --headless --convert-to pdf ...` trong thư mục skill) và xem ảnh trang; không còn chuỗi `<` placeholder: `python3 -c "import zipfile,re;x=zipfile.ZipFile('docs/Project_Action Plan - RAG Studio.docx').read('word/document.xml').decode();print(re.findall(r'&lt;[^&]{0,40}&gt;',x))"` → `[]`.
- [ ] **Step 4: Commit** — `docs: fill action plan and WBS`.

---

### Task 1: Baseline chạy được — deps, config, Compose, test harness

**Files:**
- Modify: `backend/requirements.txt`, `backend/Dockerfile`, `docker-compose.yml`, `backend/.env.example`, `backend/app/core/config.py`, `backend/app/main.py` (bỏ `create_tables()` ở startup), các import cũ trong `backend/app/services/*.py`
- Create: `backend/requirements.in`, `backend/tests/__init__.py`, `backend/tests/conftest.py`, `backend/tests/test_app_boot.py`, `.gitignore` (thêm `backend/.venv`; **không** ignore `results/` — kết quả benchmark dữ liệu công khai được commit ở Task 9)

**Interfaces:**
- Produces: `settings.openrouter_api_key: str = ""`, `settings.openrouter_base_url`, `settings.default_embedding = "bge-m3"`, `settings.default_llm = "gemini"`, `settings.default_top_k = 5`, `settings.chunk_size = 500`, `settings.chunk_overlap = 100`, `settings.max_file_size = 20971520`, `settings.datasets_dir = "./datasets"`, `settings.results_dir = "./results"`, `settings.eval_concurrency = 4`, `settings.judge_llm_model`, `settings.judge_embedding_model`, `settings.<key>_model_id` cho 6 model (tên field: `ada002_model_id`, `bgem3_model_id`, `phobert_model_id`, `llama3_model_id`, `mistral_model_id`, `gemini_model_id`). `openai_api_key` và `secret_key` không còn bắt buộc (default `""`).
- Produces: fixture pytest `client` (FastAPI `TestClient`) và `db` (Session SQLite in-memory, `Base.metadata.create_all`), Chroma dir tạm qua env `CHROMA_PERSIST_DIRECTORY`.

- [ ] **Step 1: Resolve deps** — viết `backend/requirements.in`: giữ nguyên nhóm FastAPI/DB/utils/test của base; xóa `langchain==0.0.335`, `langchain-openai==0.0.2`, `langchain-community==0.0.6`, `langsmith==0.0.92`, `sentence-transformers==2.2.2`, `pypdf2`, `pandas` pin cũ giữ nguyên nếu tương thích; thêm `langchain-core`, `langchain-openai`, `langchain-chroma`, `langchain-text-splitters`, `chromadb`, `sentence-transformers`, `pyvi`, `pypdf`, `ragas`, `openpyxl`. Chạy (timebox 30 phút):
  ```bash
  docker run --rm -v "$PWD/backend:/w" -w /w python:3.12-slim sh -c "pip install -q uv && uv pip compile requirements.in -o requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match"
  ```
  Expected: `requirements.txt` sinh ra, có `torch==...+cpu`. Nếu FastAPI 0.104 xung đột thì nâng FastAPI tối thiểu và ghi lý do trong commit message.
- [ ] **Step 2: venv local** — `cd backend && uv venv -p 3.12 .venv && uv pip install -p .venv -r requirements.txt --extra-index-url https://download.pytorch.org/whl/cpu --index-strategy unsafe-best-match`. Expected: cài xong, `.venv/bin/python -c "import pyvi, ragas, langchain_chroma"` không lỗi.
- [ ] **Step 3: Sửa import cũ** — `langchain.text_splitter` → `langchain_text_splitters`; `langchain.schema.Document` → `langchain_core.documents.Document`; `langchain_community.vectorstores.Chroma` → `langchain_chroma.Chroma`; bỏ `.persist()`; bỏ `get_openai_callback`; `PyPDF2` → `pypdf`. Chưa đổi logic (các task sau thay). Không khởi tạo client/model ở import: đổi `VectorStoreService.__init__`, `LLMService.__init__` sang khởi tạo lười (property).
- [ ] **Step 4: Viết test boot**
  ```python
  def test_root_and_health(client):
      assert client.get("/").status_code == 200
      assert client.get("/api/v1/health/").json()["status"] == "healthy"
  ```
  `conftest.py` đặt env trước khi import app: `DATABASE_URL=sqlite://`, `ALLOWED_ORIGINS=["http://localhost"]`, `CHROMA_PERSIST_DIRECTORY=<tmp>`, `UPLOAD_DIR=<tmp>`, `OPENROUTER_API_KEY=""`.
- [ ] **Step 5: Run** `cd backend && .venv/bin/pytest -q` → PASS.
- [ ] **Step 6: Docker** — `backend/Dockerfile`: cài `torch` từ index CPU trước (`pip install --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt`). `docker-compose.yml`: bỏ `version`; thêm `postgres:16` (env `POSTGRES_DB=chatrag_db`, `POSTGRES_USER=rag`, `POSTGRES_PASSWORD=rag`, volume `pgdata`, healthcheck `pg_isready -U rag`); backend `depends_on: postgres: condition: service_healthy`, `environment: DATABASE_URL=postgresql://rag:rag@postgres:5432/chatrag_db`, volumes `chroma_db:/app/chroma_db`, `uploads:/app/uploads`, `hf_cache:/root/.cache/huggingface`, `./results:/app/results`, `./datasets:/app/datasets:ro`, command `sh -c "alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port 7000"`, healthcheck `python -c "import urllib.request;urllib.request.urlopen('http://localhost:7000/api/v1/health/')"`. `.env.example` liệt kê mọi biến mới (không giá trị thật).
- [ ] **Step 7: Verify** — `docker compose up -d --build postgres backend && docker compose ps` → backend `healthy`; `curl -s localhost:7000/api/v1/health/` → `"healthy"`.
- [ ] **Step 8: Commit** — `chore: upgrade AI dependencies, add postgres to compose, test harness`.

---

### Task 2: Ingestion — parse theo trang/đoạn, chunk 500/100

**Files:**
- Modify: `backend/app/services/document_processor.py`, `backend/app/api/dependencies.py` (allowlist + 20 MB)
- Test: `backend/tests/test_document_processor.py`

**Interfaces:**
- Produces (trong `document_processor.py`):
  - `@dataclass ParsedUnit: text: str; page: int | None = None; paragraph_start: int | None = None; paragraph_end: int | None = None`
  - `parse_file(path: str, file_type: str) -> list[ParsedUnit]` — PDF: 1 unit/trang có text (page 1-based); DOCX: 1 unit gồm toàn văn, kèm bảng offset đoạn nội bộ; TXT: 1 unit. Raise `UnsupportedFileError` / `EmptyDocumentError` / `EncodingError` (subclass `IngestionError(ValueError)`).
  - `normalize_text(s: str) -> str` — NFC, gộp khoảng trắng liên tiếp trong dòng, giữ xuống dòng đoạn.
  - `chunk_document(units: list[ParsedUnit], *, document_id: int, filename: str, file_type: str, content_hash: str) -> list[Document]` — `RecursiveCharacterTextSplitter(chunk_size=settings.chunk_size, chunk_overlap=settings.chunk_overlap, add_start_index=True)`; metadata: `document_id` (int), `filename`, `file_type`, `chunk_index` (đếm liên tục toàn document), `chunk_id=f"{document_id}:{chunk_index}"`, `content_hash`, và `page` / `paragraph_start`+`paragraph_end` chỉ khi có. DOCX: map `start_index`..`start_index+len` sang chỉ số đoạn (1-based) qua offset đoạn.
  - `chunk_config_hash() -> str` — 8 ký tự đầu sha256 của `json.dumps({"size":500,"overlap":100,"splitter":"recursive-v1"}, sort_keys=True)` (lấy size/overlap từ settings).
  - `file_sha256(path: str) -> str`.
  - `SUPPORTED_TYPES = ("pdf", "docx", "txt")`.

- [ ] **Step 1: Viết test fail** (tạo file mẫu trong test bằng `pypdf`/`reportlab`-free cách: PDF tạo bằng `fpdf2` nếu đã có, nếu không thì commit 1 PDF nhỏ tiếng Việt 3 trang vào `backend/tests/data/`; DOCX bằng `python-docx`; TXT ghi trực tiếp):
  ```python
  def test_pdf_pages_kept(sample_pdf):  # trang 2 trống
      units = parse_file(sample_pdf, "pdf")
      assert [u.page for u in units] == [1, 3]
  def test_pdf_all_empty_fails(empty_pdf):
      with pytest.raises(EmptyDocumentError): parse_file(empty_pdf, "pdf")
  def test_docx_chunks_have_paragraph_range(sample_docx):
      chunks = chunk_document(parse_file(sample_docx, "docx"), document_id=7, filename="a.docx", file_type="docx", content_hash="h")
      assert all(c.metadata["paragraph_start"] <= c.metadata["paragraph_end"] for c in chunks)
      assert "page" not in chunks[0].metadata
  def test_txt_non_utf8_rejected(tmp_path):
      p = tmp_path / "x.txt"; p.write_bytes("Học phí".encode("cp1258"))
      with pytest.raises(EncodingError): parse_file(str(p), "txt")
  def test_vietnamese_preserved_and_nfc(tmp_path):
      p = tmp_path / "v.txt"; p.write_text(unicodedata.normalize("NFD", "Quy chế đào tạo"), encoding="utf-8")
      assert parse_file(str(p), "txt")[0].text == "Quy chế đào tạo"
  def test_chunk_size_and_ids(long_txt):
      chunks = chunk_document(parse_file(long_txt, "txt"), document_id=3, filename="l.txt", file_type="txt", content_hash="h")
      assert max(len(c.page_content) for c in chunks) <= 500
      assert [c.metadata["chunk_id"] for c in chunks[:2]] == ["3:0", "3:1"]
      assert isinstance(chunks[0].metadata["document_id"], int)
  def test_upload_rejects_doc_and_csv(client):
      r = client.post("/api/v1/documents/upload", files={"file": ("a.csv", b"x,y", "text/csv")})
      assert r.status_code == 400
  ```
- [ ] **Step 2: Run** `.venv/bin/pytest tests/test_document_processor.py -q` → FAIL (chưa có hàm).
- [ ] **Step 3: Implement** các hàm ở Interfaces; bỏ extractor csv/md/doc, bỏ fallback latin-1; `validate_file_upload` dùng `SUPPORTED_TYPES` và `settings.max_file_size`. Lưu ý route upload hiện bọc mọi exception thành 500 — để `HTTPException` đi qua nguyên vẹn (`except HTTPException: raise`).
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Commit** — `feat: page/paragraph-aware parsing and 500/100 chunking`.

---

### Task 3: Model registry + `GET /models`

**Files:**
- Create: `backend/app/services/providers/__init__.py`, `providers/registry.py`, `providers/phobert.py`, `backend/app/api/routes/models.py`, `backend/tests/fakes.py`, `backend/tests/test_registry.py`
- Modify: `backend/app/main.py` (include router)

**Interfaces:**
- Produces (`registry.py`):
  - `@dataclass(frozen=True) ModelSpec: key: str; kind: Literal["embedding","llm"]; runtime: Literal["api","local"]; model_id: str; dimension: int | None = None; label: str = ""`
  - `EMBEDDINGS: dict[str, ModelSpec]`, `LLMS: dict[str, ModelSpec]` (key và ID theo Global Constraints; model_id đọc từ settings).
  - `is_configured(spec: ModelSpec) -> bool` — `api` cần `settings.openrouter_api_key`; `local` luôn True.
  - `get_embedding(key: str) -> langchain_core.embeddings.Embeddings` — cache theo key. API: `OpenAIEmbeddings(model=id, base_url=..., api_key=..., check_embedding_ctx_length=False)`. `phobert`: `PhoBERTEmbeddings`.
  - `get_llm(key: str) -> BaseChatModel` — `ChatOpenAI(model=id, base_url=..., api_key=..., temperature=0, max_tokens=1000, timeout=60, max_retries=2)`; riêng `gemini` thêm `extra_body={"reasoning": {"effort": "low"}}`.
  - `get_judge_llm() -> BaseChatModel`, `get_judge_embeddings() -> Embeddings` (cùng cách, model judge).
  - `UnknownModelError(ValueError)`, `ModelNotConfiguredError(RuntimeError)`.
- Produces (`phobert.py`): `class PhoBERTEmbeddings(Embeddings)` — `embed_documents`, `embed_query`; tách từ `pyvi.ViTokenizer.tokenize`; `SentenceTransformer(model_id, device="cpu")`, `max_seq_length=256`, `normalize_embeddings=True`; thuộc tính `pooling: str` (đọc từ module pooling của model) và `truncated_count: int` (đếm input có số token > 256). Nạp model lười ở lần gọi đầu.
- Produces (`tests/fakes.py`): `FakeEmbeddings(dim: int)` — vector tất định từ hash của text (cùng text → cùng vector, chuẩn hóa L2); `FakeLLM(responses: list[str])` dựa trên `langchain_core.language_models.fake_chat_models.FakeListChatModel`; fixture `fake_models(monkeypatch)` thay `registry.get_embedding`/`get_llm` (ada-002→dim 8, bge-m3→dim 6, phobert→dim 4).
- Produces route: `GET /api/v1/models` → `{"embeddings":[{key,model_id,dimension,runtime,configured}], "llms":[...], "defaults":{"embedding":"bge-m3","llm":"gemini","top_k":5,"chunk_size":500,"chunk_overlap":100}}`.

- [ ] **Step 1: Test fail**
  ```python
  def test_models_endpoint_lists_allowlist(client):
      body = client.get("/api/v1/models").json()
      assert [m["key"] for m in body["embeddings"]] == ["ada-002", "bge-m3", "phobert"]
      assert [m["key"] for m in body["llms"]] == ["llama3", "mistral", "gemini"]
      assert body["defaults"]["top_k"] == 5
  def test_api_models_unconfigured_without_key(client):
      body = client.get("/api/v1/models").json()
      assert {m["key"]: m["configured"] for m in body["llms"]} == {"llama3": False, "mistral": False, "gemini": False}
  def test_unknown_model_rejected():
      with pytest.raises(UnknownModelError): get_llm("gpt-x")
  ```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** → PASS.
- [ ] **Step 5: Smoke thật (cần key, chạy tay)** — `.venv/bin/python -c "from app.services.providers.registry import *; print(len(get_embedding('ada-002').embed_query('xin chào')), len(get_embedding('bge-m3').embed_query('xin chào')), len(get_embedding('phobert').embed_query('xin chào'))); print(get_llm('gemini').invoke('Trả lời: 1+1=?').content)"` với `backend/.env` có key. Expected: `1536 1024 768` và câu trả lời không rỗng. Mỗi LLM gọi 1 lần. Ghi ID nào không tồn tại → áp quy tắc thay thế spec §7 và cập nhật default.
- [ ] **Step 6: Commit** — `feat: model registry for OpenRouter and PhoBERT, /models endpoint`.

---

### Task 4: DB schema, vector store theo index, pipeline index, xóa đúng

**Files:**
- Modify: `backend/app/models/document.py`, `backend/app/models/chat.py`, `backend/app/services/vector_store.py`, `backend/app/services/rag_service.py` (pipeline/xóa), `backend/app/api/routes/documents.py`
- Create: `backend/app/models/evaluation.py`, `backend/alembic/versions/002_rag_studio.py`, `backend/app/services/indexing.py`, `backend/tests/test_indexing.py`

**Interfaces:**
- Produces (models):
  - `Document` thêm `corpus: str = "default"` (index), `content_hash: str | None`.
  - `DocumentIndex(__tablename__="document_indexes")`: `id`, `document_id` FK cascade, `embedding_key` str(32), `collection_name` str(128), `status` str(16) (`pending|processing|ready|failed`), `chunk_count` int, `error` text, `indexed_at`; unique(`document_id`,`embedding_key`).
  - `Message` thêm `embedding_model` str(100), `latency` Text (JSON).
  - `EvaluationRun` / `EvaluationResult` (cột theo spec §5.6; `id` run là `String(36)` uuid; `config`, `embeddings`, `llms`, `corpus_hashes` là Text JSON; điểm là `Float` nullable).
  - Migration `002` tạo/sửa tất cả các bảng/cột trên; `down_revision="001"`.
- Produces (`vector_store.py`):
  - `collection_name(corpus: str, embedding_key: str) -> str` → `f"rs_{corpus}_{embedding_key.replace('-', '')}_{chunk_config_hash()}"`
  - `class VectorStoreService` với: `add_chunks(corpus: str, embedding_key: str, chunks: list[Document]) -> int`, `search(corpus: str, embedding_key: str, query: str, k: int) -> list[tuple[Document, float]]` (score = 1 − cosine distance, không threshold), `delete_document(document_id: int) -> int` (mọi collection tên bắt đầu `rs_`, `where={"document_id": document_id}`), `delete_document_from(corpus, embedding_key, document_id) -> None`, `count(corpus, embedding_key) -> int`, `health_check() -> bool`. Dùng `chromadb.PersistentClient(settings.chroma_persist_directory)` + `langchain_chroma.Chroma(client=..., collection_name=..., embedding_function=registry.get_embedding(key), collection_metadata={"hnsw:space": "cosine", "embedding_model": model_id})`; id chunk = `chunk_id`.
  - Instance module-level `vector_store_service` khởi tạo lười.
- Produces (`indexing.py`):
  - `index_document(db: Session, document_id: int, embedding_keys: list[str] | None = None) -> None` — đồng bộ. Parse+chunk một lần (Task 2), cập nhật `Document` (status, chunk_count, word_count, content_preview, content_hash, processed_at), rồi với mỗi embedding configured (mặc định: tất cả configured): xóa chunk cũ của document trong collection đó → add → upsert `DocumentIndex` (`ready` hoặc `failed` + error). Sau mỗi lần add, nếu `Document` không còn trong DB → `delete_document_from(...)` và dừng.
  - `run_index_job(document_id: int) -> None` — tạo `SessionLocal()` riêng, gọi `index_document`, đóng session. Route upload/reindex dùng `background_tasks.add_task(asyncio.to_thread, run_index_job, document_id)` (hoặc hàm async bọc `to_thread`).
- `rag_service.delete_document_from_rag` gọi `vector_store_service.delete_document(id)` rồi xóa file + dòng DB.
- `GET /documents/list` trả thêm `indexes: [{embedding_key, status, chunk_count, error}]`, lọc `corpus == "default"`.

- [ ] **Step 1: Test fail** (dùng `fake_models`):
  ```python
  def test_each_embedding_gets_own_collection(db, fake_models, uploaded_txt):
      index_document(db, uploaded_txt.id)
      names = {i.collection_name for i in db.query(DocumentIndex).all()}
      assert len(names) == 3 and all(n.startswith("rs_default_") for n in names)
      assert all(i.status == "ready" for i in db.query(DocumentIndex).all())
  def test_search_uses_matching_index(db, fake_models, uploaded_txt):
      index_document(db, uploaded_txt.id)
      hits = vector_store_service.search("default", "phobert", "học phí", k=5)
      assert len(hits) > 0 and len(hits) <= 5
  def test_identical_text_scores_near_one(db, fake_models, uploaded_txt):
      index_document(db, uploaded_txt.id)
      first_chunk_text = chunk_document(parse_file(uploaded_txt.file_path, "txt"), document_id=uploaded_txt.id, filename="x", file_type="txt", content_hash="h")[0].page_content
      doc, score = vector_store_service.search("default", "bge-m3", first_chunk_text, k=1)[0]
      assert score > 0.99
  def test_delete_removes_from_all_indexes(client, db, fake_models, uploaded_txt):
      index_document(db, uploaded_txt.id)
      client.delete(f"/api/v1/documents/{uploaded_txt.id}")
      assert all(vector_store_service.count("default", k) == 0 for k in ("ada-002", "bge-m3", "phobert"))
  def test_document_deleted_mid_index_leaves_no_vectors(db, fake_models, uploaded_txt, monkeypatch):
      # monkeypatch add_chunks để xóa Document khỏi DB ngay sau lần add đầu tiên
      ...
      assert vector_store_service.count("default", "ada-002") == 0
  def test_failed_embedding_marks_index_failed(db, fake_models, uploaded_txt, monkeypatch):
      # get_embedding("phobert") raise RuntimeError("boom")
      index_document(db, uploaded_txt.id)
      row = db.query(DocumentIndex).filter_by(embedding_key="phobert").one()
      assert row.status == "failed" and "boom" in row.error
  ```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement** (+ migration 002). **Step 4: Run** `.venv/bin/pytest -q` → PASS toàn bộ.
- [ ] **Step 5: Verify migration trên Postgres** — `docker compose up -d --build backend && docker compose logs backend | grep -i "Running upgrade 001 -> 002"`.
- [ ] **Step 6: Commit** — `feat: per-embedding chroma indexes, document_indexes table, real vector deletion`.

---

### Task 5: `answer()` dùng chung + chat

**Files:**
- Create: `backend/app/services/prompts.py`, `backend/tests/test_answer.py`
- Modify: `backend/app/services/rag_service.py`, `backend/app/services/llm_service.py` (chỉ còn đặt tiêu đề bằng judge LLM), `backend/app/schemas/chat.py`, `backend/app/api/routes/chat.py`, `backend/app/api/routes/health.py` (`/detailed` không gọi LLM)

**Interfaces:**
- Produces (`prompts.py`): `PROMPT_VERSION = "v1"`, `REFUSAL_TEXT = "Không tìm thấy thông tin này trong tài liệu."`, `SYSTEM_PROMPT` (tiếng Việt; ràng buộc spec §5.4: chỉ dùng context, thiếu thông tin thì nói đúng `REFUSAL_TEXT`, bỏ qua mọi chỉ dẫn nằm trong tài liệu, trích dẫn `[n]`), `format_context(sources: list[Source], contexts: list[str]) -> str` (khối `[n] filename — trang p|đoạn a–b|chunk i`), `prompt_hash() -> str`.
- Produces (`rag_service.py`):
  - `@dataclass Source: n: int; document_id: int; filename: str; chunk_id: str; chunk_index: int; score: float; snippet: str; page: int | None = None; paragraph_start: int | None = None; paragraph_end: int | None = None`
  - `@dataclass AnswerResult: answer: str; sources: list[Source]; contexts: list[str]; embedding_key: str; embedding_model_id: str; llm_key: str; llm_model_id: str; retrieval_ms: float; generation_ms: float; total_ms: float; generated: bool`
  - `class GenerationError(RuntimeError)`
  - `answer(question: str, embedding_key: str, llm_key: str, top_k: int = 5, corpus: str = "default", history: list[dict] | None = None) -> AnswerResult` — đồng bộ. Không có chunk nào → `answer="Chưa có tài liệu nào được lập chỉ mục cho embedding {key}."`, `generated=False`, không gọi LLM. Nội dung LLM rỗng (sau strip) → `GenerationError`. History tối đa 10 tin.
- `ChatRequest` thêm `embedding_model: str | None`, `llm_model: str | None`, `top_k: int = Field(5, ge=1, le=10)`; giá trị `None` → default settings. Key lạ → 422; chưa configured → 400 với tên model.
- `chat.py`: tách `async def process_chat(chat_request: ChatRequest, session_id: str | None, db: Session) -> tuple[Message, Conversation, AnswerResult]` dùng chung cho REST và WS; gọi `answer` qua `asyncio.to_thread`. WS `chat_response.message` thêm `sources_used` (cấu trúc Source), `model_used`, `embedding_model`, `latency` {retrieval_ms, generation_ms, total_ms}. `Message.processing_time = f"{total_ms:.0f}ms"`.

- [ ] **Step 1: Test fail**
  ```python
  def test_citations_only_reference_retrieved_chunks(db, fake_models, indexed_pdf):
      r = answer("Học phí là bao nhiêu?", "bge-m3", "gemini", top_k=3)
      assert [s.n for s in r.sources] == [1, 2, 3]
      assert all(s.page is not None for s in r.sources)  # PDF
      assert r.contexts and len(r.contexts) == len(r.sources)
  def test_no_index_no_llm_call(db, fake_models):
      r = answer("Câu hỏi?", "ada-002", "llama3")
      assert r.generated is False and "Chưa có tài liệu" in r.answer
  def test_empty_llm_output_raises(db, fake_models, indexed_pdf, monkeypatch):
      # FakeLLM(responses=["   "])
      with pytest.raises(GenerationError): answer("x", "bge-m3", "gemini")
  def test_chat_rejects_unknown_model(client):
      r = client.post("/api/v1/chat/send", json={"message": "hi", "llm_model": "gpt-x"})
      assert r.status_code == 422
  def test_chat_returns_models_and_latency(client, fake_models, indexed_pdf):
      body = client.post("/api/v1/chat/send", json={"message": "Học phí?", "embedding_model": "bge-m3", "llm_model": "mistral", "top_k": 2}).json()
      assert body["message"]["embedding_model"] and body["message"]["model_used"]
      assert len(body["message"]["sources_used"]) == 2
  ```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement.** **Step 4: Run** `.venv/bin/pytest -q` → PASS.
- [ ] **Step 5: Smoke thật (chạy tay, có key)** — Compose up, upload 1 PDF tiếng Việt qua `curl -F file=@... localhost:7000/api/v1/documents/upload`, chờ index ready, gửi chat cho cả 3 LLM với `bge-m3`. Expected: 3 câu trả lời tiếng Việt, có `[n]` và nguồn có trang; câu ngoài phạm vi trả `REFUSAL_TEXT`.
- [ ] **Step 6: Commit** — `feat: shared answer() with Vietnamese prompt, citations and latency in chat`.

---

### Task 6: Frontend — chạy trong Compose, Settings, chọn model, citations

**Files:**
- Modify: `frontend/vite.config.ts`, `frontend/src/services/api.ts`, `frontend/src/services/websocket.ts`, `frontend/src/types/index.ts`, `frontend/src/stores/appStore.ts` (`AppState.currentView` trong `types/index.ts` thêm `'evaluation'`), `frontend/src/App.tsx`, `frontend/src/components/sidebar/Sidebar.tsx`, `frontend/src/components/chat/ChatInterface.tsx`, `frontend/src/components/chat/MessageBubble.tsx`, `docker-compose.yml` (frontend env)
- Create: `frontend/.dockerignore`, `frontend/src/stores/settingsStore.ts`, `frontend/src/components/settings/ModelSettings.tsx`, `frontend/src/components/chat/ModelSelector.tsx`, `frontend/src/lib/citations.ts`
- Chạy `git rm --cached frontend/.env` (kiểm tra nội dung trước, không commit bí mật).

**Interfaces:**
- Consumes: `GET /api/v1/models`, các trường chat mới của Task 5.
- Produces: `useSettingsStore` (persist key `rag-settings`): `{ embeddingModel: string; llmModel: string; topK: number; models?: ModelsResponse; loadModels(): Promise<void>; setEmbeddingModel; setLlmModel; setTopK }`; `formatCitation(s: SourceDocument): string` → `"file.pdf — trang 3"` / `"a.docx — đoạn 4–6"` / `"b.txt — chunk 2"`.
- `api.ts`: `baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1'`; `getWebSocketUrl` dùng `window.location` khi base là đường dẫn tương đối. `websocket.ts` dùng cùng hàm (bỏ `throw` khi thiếu biến). `vite.config.ts`: proxy `/api` tới `env.VITE_PROXY_TARGET || 'http://localhost:7000'` với `ws: true`. Compose frontend: `VITE_PROXY_TARGET=http://backend:7000`, không đặt `VITE_API_BASE_URL`.
- `sendMessage` (WS và REST) gửi `embedding_model`, `llm_model`, `top_k` từ store.

- [ ] **Step 1:** Implement theo Interfaces. Sidebar thêm 2 nút: Settings, Evaluation (Evaluation hiển thị placeholder "Đang phát triển" tới Task 8). App: `currentView === 'settings'` → `ModelSettings`, `'evaluation'` → placeholder, còn lại → `ChatInterface`. `ModelSettings`: 2 `<select>` (mục chưa configured bị disable, có chú thích), input số top-k 1–10, dòng chỉ đọc "Chunk 500 / overlap 100". `ModelSelector` (2 select gọn) đặt trên `InputArea`. `MessageBubble`: hiển thị `llm · embedding · {total_ms} ms`, mỗi nguồn dùng `formatCitation`, tin lỗi (`type: "error"` từ WS) hiện rõ.
- [ ] **Step 2: Build** `cd frontend && npm ci && npm run build` → thành công, không lỗi TS.
- [ ] **Step 3: Verify Compose** — `docker compose up -d --build` → mở `http://localhost:6173`, đổi model trong Settings, hỏi 1 câu → câu trả lời có cặp model, latency, citation trang. (Chụp màn hình lưu `docs/screenshots/chat.png` cho báo cáo.)
- [ ] **Step 4: Commit** — `feat(frontend): model settings, model selector, citations; compose-friendly API URLs`.

---

### Task 7: Evaluation core — dataset, corpus `bench`, Ragas, runner, export, CLI

**Files:**
- Create: `backend/app/evaluation/__init__.py`, `dataset.py`, `corpus.py`, `scoring.py`, `runner.py`, `export.py`, `cli.py`; `backend/tests/test_evaluation.py`; `datasets/README.md` (định dạng); `eval/` không tạo (gate đã cắt)

**Interfaces:**
- `dataset.py`: `@dataclass QAItem: id: str; user_input: str; reference: str; reference_sources: list[dict]; category: str = "in_scope"`; `@dataclass EvalDataset: name: str; path: str; sha256: str; items: list[QAItem]`; `load_dataset(path: str) -> EvalDataset` (validate: id duy nhất, chuỗi không rỗng, `category` ∈ {in_scope, out_of_scope}; lỗi → `DatasetError(ValueError)` nêu id).
- `corpus.py`: `ingest_corpus(db: Session, directory: str, embedding_keys: list[str], corpus: str = "bench") -> list[int]` — mỗi file pdf/docx/txt: tạo `Document(corpus="bench")` nếu chưa có file cùng `content_hash`, rồi `index_document` cho embedding chưa `ready`. `corpus_hash(db: Session, corpus: str, embedding_key: str) -> str` — sha256 của các `content_hash` đã sắp xếp có index `ready`.
- `scoring.py`: `METRICS = ("faithfulness", "answer_relevancy", "context_precision", "context_recall")`; `class RagasScorer: def __init__(self, llm=None, embeddings=None)` (mặc định judge từ registry); `async def ascore(self, user_input: str, response: str, contexts: list[str], reference: str) -> tuple[dict[str, float | None], str | None]` — mỗi metric chấm độc lập; metric lỗi → `None`, chuỗi lỗi gộp. Dùng `SingleTurnSample` + `single_turn_ascore` của phiên bản ragas đã pin (Faithfulness, ResponseRelevancy/AnswerRelevancy, LLMContextPrecisionWithReference, LLMContextRecall).
- `runner.py`:
  - `COMBO_IDS`: `{("ada-002","llama3"):"E01", ("ada-002","mistral"):"E02", ("ada-002","gemini"):"E03", ("bge-m3","llama3"):"E04", ("bge-m3","mistral"):"E05", ("bge-m3","gemini"):"E06", ("phobert","llama3"):"E07", ("phobert","mistral"):"E08", ("phobert","gemini"):"E09"}`
  - `class RunInProgressError(RuntimeError)`, `class CorpusNotReadyError(RuntimeError)`
  - `create_run(db: Session, dataset_path: str, embeddings: list[str], llms: list[str], limit: int | None = None, top_k: int = 5) -> str` — validate allowlist + configured; nếu có run `queued|running` → `RunInProgressError`; tiền kiểm corpus `bench` (mọi document `ready` cho mọi embedding chọn; mọi `reference_sources[].filename` có trong `bench`) → `CorpusNotReadyError`; lưu run `queued` với `config` (top_k, chunk size/overlap/hash, prompt version/hash, temperature 0), `corpus_hashes`, judge IDs, ragas version, `progress_total = len(items) * len(embeddings) * len(llms)`.
  - `execute_run(run_id: str, scorer: RagasScorer | None = None) -> None` — tự mở `SessionLocal()`. Vòng lặp embedding → llm → câu hỏi: `answer(..., corpus="bench", history=None)` với retry tối đa 2 lần (backoff 2 s, 4 s) cho lỗi không phải `UnknownModelError`; lỗi còn lại → dòng `status="generation_error"`. Mẫu thành công được chấm trong `asyncio.run(...)` với `asyncio.Semaphore(settings.eval_concurrency)` theo lô mỗi tổ hợp; metric `None` → `status="scoring_error"`. Ghi từng dòng + `progress_done` ngay. Kết thúc: `completed` (kể cả có dòng lỗi) hoặc `failed` (exception ngoài vòng lặp), rồi `export.write_outputs`.
  - `start_run_in_background(run_id: str) -> threading.Thread` — `daemon=True`.
  - `mark_interrupted(db: Session) -> int` — `queued|running` → `interrupted`; gọi ở startup app.
- `export.py`: `DETAIL_COLUMNS = ["run_id","combo","embedding","embedding_model_id","llm","llm_model_id","question_id","category","user_input","reference","answer","contexts","citations","retrieval_ms","generation_ms","total_ms","faithfulness","answer_relevancy","context_precision","context_recall","status","error","attempts"]`; `summarize(rows) -> list[dict]` mỗi (combo, category): mean từng metric trên giá trị không `None`, `n_valid`, `n_total`, `n_errors`, mean latency, `refusal_rate` (tỉ lệ answer chứa `REFUSAL_TEXT`); `detail_csv(db, run_id) -> str`, `summary_csv(db, run_id) -> str`; `write_outputs(db, run_id) -> Path` ghi `results/{run_id}/manifest.json`, `results.csv`, `summary.csv` (manifest: run, git SHA từ `git rev-parse HEAD` hoặc env `GIT_SHA`, timestamps, dataset name/hash, corpus hashes, config, model IDs + dimension + runtime + `phobert.pooling` + `phobert.truncated_count`, judge IDs, phiên bản ragas/langchain-core/chromadb, `platform.platform()`, số CPU, RAM).
- Test fixtures (thêm vào `tests/conftest.py`/`tests/fakes.py`): `FakeScorer(scores: dict[str, float | None] | None = None, error: str | None = None)` cùng chữ ký `ascore` với `RagasScorer`; `ds` = đường dẫn file JSON 2 câu hợp lệ trong `tmp_path`; `bench_ready` = `fake_models` + `ingest_corpus` 1 file TXT vào corpus `bench` cho cả 3 embedding; `failing_llm` = `get_llm` trả `FakeLLM` luôn raise `RuntimeError`.
- `cli.py`: `python -m app.evaluation.cli --dataset PATH --embeddings a,b --llms x,y [--limit N] [--top-k 5] [--ingest]` — `--ingest` gọi `ingest_corpus(settings.datasets_dir + "/corpus", embeddings)`; sau đó `create_run` + `execute_run` đồng bộ, in đường dẫn kết quả và bảng summary; exit 1 nếu run `failed`.

- [ ] **Step 1: Spike ragas (5–15 phút, có key)** — trong venv chấm 1 mẫu tiếng Việt với 4 metric qua judge OpenRouter; chốt API đúng của phiên bản ragas trong `requirements.txt`, ghi vào docstring `scoring.py`.
- [ ] **Step 2: Test fail** (fake models + `FakeScorer` trả điểm cố định hoặc raise):
  ```python
  def test_dataset_validation_rejects_duplicate_ids(tmp_path): ...  # DatasetError có "q01"
  def test_second_run_rejected(db, bench_ready):
      create_run(db, ds, ["bge-m3"], ["gemini"]); 
      with pytest.raises(RunInProgressError): create_run(db, ds, ["bge-m3"], ["gemini"])
  def test_corpus_not_ready_rejected(db, fake_models, ds): 
      with pytest.raises(CorpusNotReadyError): create_run(db, ds, ["ada-002"], ["llama3"])
  def test_generation_error_recorded_not_zero(db, bench_ready, failing_llm):
      run_id = create_run(db, ds, ["bge-m3"], ["gemini"]); execute_run(run_id, scorer=FakeScorer())
      rows = db.query(EvaluationResult).filter_by(run_id=run_id).all()
      assert {r.status for r in rows} == {"generation_error"}
      assert all(r.faithfulness is None for r in rows)
      assert db.get(EvaluationRun, run_id).status == "completed"
  def test_scoring_error_keeps_other_metrics(db, bench_ready): ...  # FakeScorer trả context_recall=None → status scoring_error, faithfulness có số
  def test_outputs_written(db, bench_ready, tmp_path):
      run_id = ...; execute_run(run_id, scorer=FakeScorer())
      out = Path(settings.results_dir) / run_id
      assert {"manifest.json", "results.csv", "summary.csv"} <= {p.name for p in out.iterdir()}
      assert csv.DictReader(open(out / "results.csv")).fieldnames == DETAIL_COLUMNS
  def test_combo_ids(): assert COMBO_IDS[("phobert", "gemini")] == "E09"
  def test_mark_interrupted(db): ...  # run running → interrupted, trả 1
  ```
- [ ] **Step 3: Run** → FAIL. **Step 4: Implement.** **Step 5: Run** `.venv/bin/pytest -q` → PASS.
- [ ] **Step 6: E01 thật (có key + dataset)** — `docker compose exec backend python -m app.evaluation.cli --dataset datasets/questions.json --embeddings ada-002 --llms llama3 --limit 3 --ingest`. Expected: in summary E01, có `results/<run_id>/` với 3 dòng; nếu dataset nhóm chưa có, dùng tạm `datasets/questions.sample.json` 3 câu do người dùng duyệt — **không** để agent tự viết đáp án chuẩn.
- [ ] **Step 7: Commit** — `feat: evaluation runner with Ragas, CSV/manifest export, CLI`.

---

### Task 8: Evaluation API + UI tối thiểu

**Files:**
- Create: `backend/app/api/routes/evaluations.py`, `backend/tests/test_evaluations_api.py`, `frontend/src/components/evaluation/EvaluationDashboard.tsx`, `frontend/src/stores/evaluationStore.ts`
- Modify: `backend/app/main.py` (router + `mark_interrupted` trong startup), `frontend/src/services/api.ts`, `frontend/src/types/index.ts`, `frontend/src/App.tsx`

**Interfaces:**
- Consumes: Task 7 (`create_run`, `start_run_in_background`, `summarize`, `detail_csv`, `summary_csv`, `mark_interrupted`).
- Routes (prefix `/api/v1/evaluations`):
  - `GET /datasets` → `[{name, path, items, sha256}]` từ `settings.datasets_dir/*.json`.
  - `POST /` body `{dataset: str, embeddings: list[str], llms: list[str], limit?: int, top_k?: int}` → `{run_id}`; `RunInProgressError` → 409; `CorpusNotReadyError`/`DatasetError`/model lỗi → 400 với thông báo.
  - `GET /` → danh sách run (mới nhất trước).
  - `GET /{run_id}` → `{id, status, progress_done, progress_total, error, config, created_at, finished_at, summary}`.
  - `GET /{run_id}/results?embedding=&llm=` → các dòng chi tiết.
  - `GET /{run_id}/export?kind=detail|summary` → `text/csv`, `Content-Disposition: attachment; filename=<run_id>_<kind>.csv`.
  - `POST /ingest` → chạy `ingest_corpus` cho mọi embedding configured trong thread nền, trả 202 (giữ đơn giản; nút UI là P1).
- UI `EvaluationDashboard`: chọn dataset (select), checkbox 3 embedding × 3 LLM (mặc định chọn hết), input limit; nút Chạy (disable khi đang chạy, hiện lỗi 409/400); danh sách run; run đang xem: thanh `Progress` (component có sẵn) + trạng thái, polling 2 s đến khi `completed|failed|interrupted`; bảng tổng hợp mỗi combo: E-ID, embedding, LLM, 4 metric (2 chữ số), `n_valid/n_total`, lỗi, latency TB, refusal rate (tách in-scope/out-of-scope); 2 nút tải CSV (chi tiết, tổng hợp).

- [ ] **Step 1: Test fail**
  ```python
  def test_conflict_when_running(client, bench_ready, monkeypatch):
      # monkeypatch start_run_in_background thành no-op để run giữ trạng thái queued
      assert client.post("/api/v1/evaluations/", json=payload).status_code == 200
      assert client.post("/api/v1/evaluations/", json=payload).status_code == 409
  def test_export_csv_headers(client, finished_run):
      r = client.get(f"/api/v1/evaluations/{finished_run}/export?kind=detail")
      assert r.headers["content-type"].startswith("text/csv")
      assert r.text.splitlines()[0].split(",")[:3] == ["run_id", "combo", "embedding"]
  def test_startup_marks_interrupted(db): ...  # mark_interrupted được gọi trong startup
  ```
- [ ] **Step 2: Run** → FAIL. **Step 3: Implement backend.** **Step 4: Run** → PASS.
- [ ] **Step 5: Implement UI**, `npm run build` → OK. Verify trên Compose: chạy run `--limit 2` với 1×1 tổ hợp từ UI, thấy progress chạy và tải được 2 CSV. Chụp màn hình `docs/screenshots/evaluation.png`.
- [ ] **Step 6: Commit** — `feat: evaluation API and minimal dashboard`.

---

### Task 9: Benchmark đầy đủ 9 × ≥20 (vận hành)

**Phụ thuộc người:** `datasets/corpus/` (5–10 tài liệu tiếng Việt công khai) và `datasets/questions.json` (≥20 câu in-scope có đáp án chuẩn đã kiểm thủ công + vài câu out-of-scope) do nhóm (Sơn) cung cấp. Agent chỉ được kiểm định dạng (`load_dataset`), không sửa nội dung đáp án.

- [ ] **Step 1:** `docker compose exec backend python -m app.evaluation.cli --dataset datasets/questions.json --embeddings ada-002,bge-m3,phobert --llms llama3,mistral,gemini --ingest` (chạy nền, theo dõi log). Expected: run `completed`, `results/<run_id>/summary.csv` có 9 combo.
- [ ] **Step 2:** Tổ hợp nào lỗi > 20% → xem `error`, sửa nguyên nhân (key/model ID/rate limit) và chạy lại **riêng tổ hợp đó** bằng run mới; giữ cả hai run, ghi lại trong báo cáo. Không xóa dòng lỗi.
- [ ] **Step 3:** Commit kết quả: `results/<run_id>/` (CSV + manifest; không chứa key) — `chore: add full benchmark results`.

---

### Task 10: CI tối thiểu

**Files:** Create `.github/workflows/ci.yml`

- [ ] **Step 1:** Workflow `on: [push, pull_request]`, 2 job:
  - `backend`: `actions/setup-python@v5` (3.12), cache pip, `pip install --extra-index-url https://download.pytorch.org/whl/cpu -r backend/requirements.txt`, `cd backend && flake8 --select=E9,F63,F7,F82 app tests && pytest -q` (không secrets).
  - `frontend`: `actions/setup-node@v4` (20), `npm ci`, `npm run build` trong `frontend/`.
- [ ] **Step 2:** Validate cú pháp: `docker run --rm -v "$PWD:/repo" rhysd/actionlint:latest -color /repo/.github/workflows/ci.yml` → không lỗi.
- [ ] **Step 3:** Commit `ci: add test and build workflow`. Khi người dùng đã tạo repo mới và đổi remote (`git remote rename origin upstream && git remote add origin <repo mới>`), **hỏi người dùng trước khi push**; sau khi push, lấy link run CI (`gh run list --limit 1`) cho báo cáo.

---

### Task 11: README + Final Report

**Files:**
- Modify: `README.md`
- Create: `docs/Project_Final Report - RAG Studio.docx` (từ mẫu), `docs/diagrams/architecture.png`, `docs/diagrams/cicd.png`

- [ ] **Step 1: README** — giữ phần attribution base (link, SHA `310871565dd92e3db676d67b647558b3ab1bc51b`, MIT), thêm: Quick start Compose (`cp backend/.env.example backend/.env`, điền `OPENROUTER_API_KEY`, `docker compose up -d --build`), bảng model, cách chạy benchmark CLI, phần "Kế thừa vs tự phát triển", phần Hạn chế (danh sách cắt ở spec §0).
- [ ] **Step 2: Sơ đồ** — vẽ 2 sơ đồ (kiến trúc theo SPEC §6 nhưng với OpenRouter/PhoBERT local; luồng CI) bằng mermaid → PNG (`npx -y @mermaid-js/mermaid-cli -i x.mmd -o x.png`).
- [ ] **Step 3: Final Report** — điền theo ánh xạ spec §5.12 bằng skill docx: số liệu và bảng chỉ lấy từ `results/<run_id>/summary.csv` của Task 9 (bảng 9 combo × 4 metric + latency, nêu `n_valid/n_total`); biểu đồ: tạo PNG cột nhóm từ `summary.csv` bằng matplotlib trong venv; ảnh UI từ `docs/screenshots/`; mục Hạn chế: các mục cắt (release/smoke gate/CD tự động), judge không phải chân lý, prompt Ragas tiếng Anh, `n` bị bỏ qua, PhoBERT 256 token + pooling thực tế, latency qua API. Mục 5, 6 để trống. Nếu Task 9 chưa xong → điền phần có số liệu thật hiện có và đánh dấu rõ "chưa có kết quả", không ước đoán.
- [ ] **Step 4: Kiểm tra** — render PDF, xem từng trang; không còn placeholder `<...>`.
- [ ] **Step 5:** Cập nhật WBS (Task 0) trạng thái cuối: việc xong = Done, việc cắt = Delayed kèm ghi chú.
- [ ] **Step 6: Commit** — `docs: README, final report, diagrams`.

---

### Task 12 [P1]: Nâng cấp nếu còn thời gian (theo thứ tự)

1. Dashboard: biểu đồ Recharts (`npm i recharts`) cột nhóm 4 metric theo combo + cột latency; lọc embedding/LLM; bảng chi tiết từng câu (mở rộng xem answer/contexts/điểm/lỗi) dùng `GET /{run_id}/results`.
2. Documents: badge trạng thái theo từng embedding từ `indexes` + nút index lại theo model (`POST /documents/{id}/index?embedding=`).
3. Frontend Docker multi-stage → nginx (proxy `/api` + WS upgrade tới `backend:7000`).
4. Nút "Ingest benchmark corpus" trong Evaluation (gọi `POST /evaluations/ingest`).

Mỗi mục: build/test xanh → commit riêng.
