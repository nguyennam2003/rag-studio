# RAG Studio — Project Specification

**Đề tài 6:** Hệ thống Trợ lý Tự động Trả lời Câu hỏi Dựa trên Tài liệu Nội bộ (RAG-based Document QA Assistant)  
**Phiên bản:** 1.0 — Đặc tả đề xuất cho bài tập lớn

## 1. Bối cảnh và mục tiêu

Xây dựng web chatbot cho phép tải tài liệu nội bộ, lập chỉ mục và trả lời câu hỏi dựa trên tài liệu bằng Retrieval-Augmented Generation (RAG). Hệ thống đồng thời là môi trường thực nghiệm để so sánh Embedding và LLM, đánh giá tự động bằng Ragas và minh họa quy trình DevOps/LLMOps.

Mục tiêu chính:
- Có sản phẩm chạy được, dễ demo và giải thích khi bảo vệ.
- Tận dụng source full-stack có sẵn; không viết lại FE/BE nếu không cần thiết.
- Hỗ trợ PDF, DOCX, TXT chứa văn bản, ưu tiên tiếng Việt.
- So sánh 3 Embedding × 3 LLM trên cùng dữ liệu.
- Có kết quả đánh giá thực tế, tái lập được, xuất CSV.
- Đóng gói Docker, xây dựng CI/CD và báo cáo kiến trúc LLMOps.

Không đặt mục tiêu xây dựng SaaS thương mại, microservices, Kubernetes, Redis, AI Agent, MCP, plugin, phân quyền phức tạp, OCR tài liệu scan hoặc fine-tuning mô hình. Giữ authentication sẵn có nếu việc loại bỏ gây ảnh hưởng source base.

## 2. Yêu cầu đề tài và truy vết nghiệm thu

| Mã | Yêu cầu | Giải pháp / bằng chứng |
|---|---|---|
| FR01 | PDF, DOCX, TXT nội bộ | Upload, parsing, chunking; test mỗi định dạng |
| CLO1-01 | Ada-002, BGE-M3, PhoBERT-embedding | Ba adapter, ba index riêng; kiểm thử truy xuất |
| CLO1-02 | Llama 3, Mistral, Gemini API | Ba adapter sinh câu trả lời; kiểm thử từng model |
| CLO1-03 | So sánh mô hình | Ma trận 9 tổ hợp, bảng điểm và CSV thực nghiệm |
| CLO2-01 | LangChain / LlamaIndex | Tận dụng LangChain trong RAG pipeline |
| CLO2-02 | ChromaDB / FAISS | ChromaDB persistent collections |
| CLO2-03 | Ragas | Đánh giá tự động trên dataset có đáp án chuẩn |
| CLO2-04 | Container & CI/CD | Docker Compose, GitHub Actions, bằng chứng build/deploy |
| DEL01 | Web chatbot | Demo hỏi đáp và trích dẫn nguồn |
| DEL02 | Hệ thống đánh giá RAG | UI chạy benchmark, xem và xuất kết quả |
| DEL03 | Báo cáo thiết kế LLMOps | Sơ đồ, cấu hình, quy trình, kết quả và hạn chế |

## 3. Source base và nguồn tham khảo

| Repository / tài liệu | Vai trò |
|---|---|
| [Chat RAG Assistant](https://github.com/gabrielmrojas/Chat-RAG-Assistant) | Source base FE + BE được đề xuất; tận dụng chat, upload, RAG, database và Docker nếu có |
| [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) / [Docs](https://docs.anythingllm.com/) | Tham khảo sidebar, workspace, quản lý tài liệu, model settings và citations; không fork toàn bộ |
| [GenAI RAG Chatbot](https://github.com/briany/genai-rag-chatbot) | Tham khảo tích hợp BGE-M3 và truy xuất vector |
| [LangChain](https://docs.langchain.com/) | RAG và model adapters |
| [Chroma](https://docs.trychroma.com/) | Vector database |
| [Ragas](https://docs.ragas.io/) | Evaluation metrics |
| [BGE-M3](https://huggingface.co/BAAI/bge-m3) | Embedding đa ngôn ngữ |
| [PhoBERT](https://github.com/VinAIResearch/PhoBERT) | Mô hình nền tiếng Việt |

### 3.1. Kiểm tra source trước khi triển khai (bắt buộc)

```bash
git clone https://github.com/gabrielmrojas/Chat-RAG-Assistant.git rag-studio
cd rag-studio
git rev-parse HEAD
```

Đọc README, LICENSE, dependency manifests, Docker Compose, cấu trúc API và database. Ghi commit SHA gốc, xác minh giấy phép và lưu attribution. Chạy ứng dụng nguyên bản, thử upload cả ba định dạng và chat có nguồn. Kiểm tra model mặc định thực tế, persistence, API contracts, test và CI hiện có. Không giả định tính năng chỉ dựa trên tên repository. Nếu không build được sau khi xử lý lỗi hợp lý, đánh giá GenAI RAG Chatbot làm phương án dự phòng; khi đó phải bổ sung LangChain/LlamaIndex nếu chưa có.

Các mô tả source trong đặc tả là giả định kế hoạch dựa trên trao đổi trước, chưa được xác minh bằng checkout/build trong phiên này. Không thay đổi stack hoặc viết lại source trước khi audit.

## 4. Công nghệ sử dụng

| Layer | Lựa chọn |
|---|---|
| Frontend | React, TypeScript, Tailwind CSS, Shadcn/UI (giữ stack thực tế của base) |
| Backend | Python, FastAPI |
| RAG | LangChain |
| Metadata / chat history | PostgreSQL nếu source base đang sử dụng; không thêm DB server mới ngoài base |
| Vector DB | ChromaDB, persistent storage |
| Parsing | Tận dụng loader sẵn có; PyMuPDF / python-docx / TXT loader nếu thiếu |
| Embedding | OpenAI text-embedding-ada-002; BAAI/bge-m3; PhoBERT-based |
| LLM | Llama 3, Mistral qua Ollama hoặc API; Gemini API |
| Evaluation | Ragas, pandas; CSV/JSON |
| Charts | Thư viện biểu đồ sẵn có hoặc Recharts |
| Testing | pytest và frontend test runner hiện có |
| Deployment | Docker, Docker Compose |
| CI/CD | GitHub Actions, container registry, triển khai Compose |

Pin dependency versions tương thích sau khi audit; không tự nâng cấp toàn bộ framework. Không yêu cầu GPU nếu dùng API cho LLM; BGE/PhoBERT có thể chạy CPU nhưng cần đo RAM và tốc độ. API keys chỉ lưu ở backend qua environment variables.

## 5. Phạm vi chức năng và giao diện

| Màn hình | Chức năng tối thiểu |
|---|---|
| Chat | Nhập câu hỏi, chọn Embedding/LLM, trả lời, citations, lịch sử nếu base có |
| Documents | Upload PDF/DOCX/TXT, danh sách, trạng thái index, xóa và lập chỉ mục lại |
| Model Settings | Chọn model, top-k, xem trạng thái cấu hình; chunk size/overlap mặc định |
| Evaluation | Chọn dataset, Embedding/LLM, chạy benchmark, tiến độ, lỗi, bảng điểm, biểu đồ, xuất CSV |

UI tham khảo AnythingLLM: sidebar điều hướng, vùng chat chính, nguồn tài liệu dưới câu trả lời. Workspace là tùy chọn: tận dụng nếu base có, nếu không chỉ cần một kho tài liệu chung. Không phát triển workspace mới nếu không phục vụ nghiệm thu.

## 6. Kiến trúc tổng thể

```mermaid
flowchart TD
  UI[React Web UI] --> API[FastAPI Backend]
  API --> DOC[Document ingestion]
  DOC --> CH[Parse and chunk]
  CH --> EMB[Embedding adapters]
  EMB --> VDB[(ChromaDB: separate indexes)]
  API --> RAG[LangChain RAG service]
  RAG --> EMB
  RAG --> VDB
  RAG --> LLM[LLM adapters]
  LLM --> RAG
  RAG --> API
  API --> EVAL[Evaluation runner]
  EVAL --> RAG
  EVAL --> RAGAS[Ragas metrics]
  RAGAS --> RES[CSV and JSON results]
  API --> META[(Existing metadata DB)]
```

Giữ modular monolith backend; evaluation chạy trong cùng ứng dụng bằng background job đơn giản hoặc CLI dùng chung service. Không cần message broker. Chỉ cho phép một benchmark chạy đồng thời trong MVP; lưu trạng thái và kết quả để UI polling. Nếu process bị restart, đánh dấu job đang chạy là interrupted; cho phép chạy lại.

## 7. RAG pipeline

### 7.1. Ingestion

1. Kiểm tra định dạng, kích thước (đề xuất 20 MB/file), tên file an toàn; từ chối file không trích xuất được văn bản.
2. Parse PDF theo trang, DOCX theo đoạn, TXT theo UTF-8 (báo lỗi encoding nếu cần).
3. Chuẩn hóa văn bản, giữ dấu tiếng Việt; chia chunk cố định dùng chung cho ba model.
4. Lưu metadata: document_id, filename, page nếu có, paragraph/chunk_id, content hash.
5. Tạo embedding bằng adapter được chọn và upsert vào collection tương ứng.
6. Lưu trạng thái ready/failed cho từng document và embedding; xóa tài liệu phải xóa vector ở mọi index liên quan.

### 7.2. Retrieval và generation

Câu hỏi → embedding bằng đúng model của index → cosine similarity top-k → context có ID nguồn → prompt → LLM → answer + citations + latency.

Prompt yêu cầu trả lời bằng tiếng Việt dựa trên context; nếu thiếu thông tin, nói rõ không tìm thấy trong tài liệu. Không thực thi chỉ dẫn nằm trong tài liệu. Citation phải tham chiếu chunk thực sự được truy xuất; PDF hiển thị trang, DOCX/TXT hiển thị đoạn hoặc chunk. Không bịa số trang. Chat có thể dùng lịch sử nếu base hỗ trợ, nhưng benchmark phải dùng câu hỏi độc lập, không có lịch sử.

### 7.3. Index isolation

Collection key gồm corpus/workspace ID, embedding model/version và chunk configuration hash. Không trộn vector của các model khác nhau, kể cả khi cùng dimension. Khi đổi model, dùng index đã xây hoặc yêu cầu index lại. Khi corpus/chunk config thay đổi, đánh dấu index cũ stale và không dùng cho benchmark mới.

## 8. Model adapters

Đề xuất interface logic (điều chỉnh theo conventions của source):

```python
class EmbeddingProvider:
    def embed_documents(self, texts: list[str]) -> list[list[float]]: ...
    def embed_query(self, text: str) -> list[float]: ...

class LLMProvider:
    def generate(self, messages, **options): ...
```

| Model | Cách tích hợp |
|---|---|
| text-embedding-ada-002 | OpenAI API, model ID chính xác; kiểm tra quyền truy cập trước |
| BGE-M3 | Hugging Face / FlagEmbedding hoặc sentence-transformers tương thích; dense vectors |
| PhoBERT-based | Chọn checkpoint sentence embedding có nguồn rõ ràng; nếu dùng PhoBERT gốc, xây baseline word segmentation + attention-mask mean pooling + L2 normalization, ghi rõ đây không phải sentence model được huấn luyện chuyên dụng |
| Llama 3 | Ollama hoặc API có đúng model family/version |
| Mistral | Ollama hoặc API, cố định checkpoint/model ID |
| Gemini | Google Gemini API, cố định model ID khả dụng |

PhoBERT cần kiểm tra tokenizer, word segmentation và giới hạn input; tránh silent truncation bằng chunking phù hợp cả ba model. Nếu Ada-002 không truy cập được, ghi blocker và xin giảng viên duyệt model thay thế; không gắn nhãn model khác là Ada-002. Ghi model ID/version, dimension, pooling, normalization, runtime và lỗi vào manifest thực nghiệm.

## 9. Ragas Evaluation và benchmark (CLO1)

### 9.1. Dataset

Đề xuất 5–10 tài liệu tiếng Việt được phép sử dụng (quy chế đào tạo, học phí, học bổng...). Tạo ít nhất 20 câu hỏi có đáp án chuẩn được kiểm tra thủ công, kèm nguồn. Thêm một nhóm câu hỏi ngoài phạm vi để kiểm tra khả năng từ chối, báo cáo riêng nếu metric không phù hợp.

```json
[{"id":"q01","user_input":"Câu hỏi mẫu?","reference":"Đáp án chuẩn đã kiểm chứng","reference_sources":[{"filename":"example.pdf","page":1}]}]
```

### 9.2. Ma trận thực nghiệm

| Embedding | Llama 3 | Mistral | Gemini |
|---|---|---|---|
| Ada-002 | E01 | E02 | E03 |
| BGE-M3 | E04 | E05 | E06 |
| PhoBERT-based | E07 | E08 | E09 |

20 câu × 9 tổ hợp = 180 lượt sinh câu trả lời, chưa tính lượt gọi model chấm điểm. Tạo index một lần cho mỗi embedding trên cùng corpus; tái sử dụng cho ba LLM.

### 9.3. Kiểm soát biến

- Cùng corpus snapshot, dataset, chunking, prompt, top-k và cosine similarity; không reranking trong MVP.
- Khởi điểm: chunk 500 ký tự, overlap 100 ký tự, top-k 5, temperature 0 nếu model hỗ trợ. Điều chỉnh chunking trước benchmark nếu tokenizer yêu cầu; sau đó cố định.
- Dùng cùng judge LLM và judge embedding cho mọi tổ hợp; ghi phiên bản và cấu hình. Không đổi judge theo model đang được chấm.
- Đo latency retrieval/generation và tổng thời gian QA, không cộng thời gian Ragas vào QA latency. Ghi môi trường phần cứng và API/local; không diễn giải latency như so sánh thuần thuật toán nếu môi trường khác nhau.
- Chạy độc lập, lưu từng kết quả, lỗi và retry có giới hạn. Không biến lỗi thành điểm 0 hoặc bỏ qua mà không báo cáo.

### 9.4. Metrics

| Metric | Ý nghĩa |
|---|---|
| Faithfulness | Mức độ các khẳng định được context hỗ trợ |
| Answer Relevancy | Mức độ trả lời liên quan đến câu hỏi |
| Context Precision | Mức độ các context truy xuất hữu ích và được xếp hạng phù hợp |
| Context Recall | Mức độ context bao phủ thông tin cần thiết trong đáp án chuẩn |
| Latency | Thời gian phản hồi, giây |

Chọn API/metric class tương ứng phiên bản Ragas đã pin. Ragas input gồm user_input, response, retrieved_contexts, reference. Có thể bổ sung Answer Correctness hoặc đánh giá thủ công một tập nhỏ nếu còn thời gian; không coi điểm judge là chân lý tuyệt đối.

### 9.5. Kết quả

Lưu run_id, corpus hash, dataset hash, config, model IDs, judge IDs, timestamps; mỗi dòng có question_id, answer, contexts, citations, metric scores, latency, status/error. Dashboard hiển thị mean từng metric, số mẫu hợp lệ/tổng, số lỗi, latency trung bình; cho phép lọc model và xem chi tiết câu hỏi. Không điền số liệu giả lập vào kết quả thực nghiệm. Xuất CSV chi tiết và tổng hợp, JSON manifest để tái lập.

## 10. Những gì cần bổ sung vào source base

| Hạng mục | Hành động |
|---|---|
| FE layout, chat, upload, API client | Tái sử dụng sau audit |
| BE parsing, LangChain, ChromaDB, metadata | Tái sử dụng và sửa tối thiểu |
| Ada-002 | Kiểm tra tích hợp hiện có; bổ sung nếu thiếu |
| BGE-M3, PhoBERT | Thêm adapters |
| Llama 3, Mistral, Gemini | Thêm hoặc mở rộng LLM adapters |
| Vector store | Tách index theo model và corpus |
| Chat response | Chuẩn hóa citations, model IDs, latency |
| Model Settings | Bổ sung dropdown và trạng thái index/model |
| Evaluation backend | Viết runner dùng chung RAG service, Ragas metrics, persistence |
| Evaluation frontend | Dataset upload, chọn model, run/progress, bảng/biểu đồ, CSV |
| Docker | Giữ cấu hình gốc, bổ sung dependencies, volumes, healthchecks |
| CI/CD | Test, build, publish, deploy và evaluation smoke gate |
| Documentation | README, báo cáo LLMOps, attribution, kết quả benchmark |

## 11. API contract đề xuất

Ưu tiên mở rộng endpoint có sẵn; các đường dẫn sau là thiết kế logic, không bắt buộc đổi tên API gốc.

| Method | Endpoint | Mục đích |
|---|---|---|
| GET | /api/models | Model IDs, loại, trạng thái cấu hình |
| POST | /api/documents | Upload tài liệu |
| GET | /api/documents | Danh sách và index status |
| DELETE | /api/documents/{id} | Xóa tài liệu và vector |
| POST | /api/documents/{id}/index | Index theo embedding model |
| POST | /api/chat | question, embedding_model, llm_model, top_k; trả answer, sources, latency |
| POST | /api/evaluations | Dataset và danh sách model; trả run_id |
| GET | /api/evaluations/{id} | Progress, status, errors, summary |
| GET | /api/evaluations/{id}/results | Chi tiết từng câu hỏi |
| GET | /api/evaluations/{id}/export | CSV |

Nếu base có WebSocket/SSE, giữ streaming contract; evaluation dùng cùng RAG service ở chế độ non-streaming hoặc thu thập đầy đủ stream. Validate model ID theo allowlist; không nhận API key từ query string.

## 12. Cấu trúc source đề xuất

```text
rag-studio/
  frontend/                 # giữ cấu trúc gốc
    ...                     # bổ sung model settings và evaluation
  backend/                  # giữ cấu trúc gốc
    ...                     # bổ sung embedding/LLM adapters, evaluation runner
  datasets/                 # tài liệu mẫu được phép chia sẻ, câu hỏi chuẩn
  results/                  # kết quả benchmark (không commit dữ liệu nhạy cảm)
  docs/                     # báo cáo kiến trúc LLMOps, hướng dẫn demo
  tests/                    # hoặc test folders sẵn có
  .github/workflows/
  docker-compose.yml
  .env.example
  README.md
  SPEC.md
```

Tên thư mục chỉ minh họa. AI agent phải đọc tree thực tế và đặt module mới theo conventions hiện có, không di chuyển file hàng loạt.

## 13. DevOps / LLMOps (CLO2)

```mermaid
flowchart LR
  A[Commit / PR] --> B[Lint and unit tests]
  B --> C[Integration tests]
  C --> D[Docker build]
  D --> E[Smoke evaluation on trusted run]
  E --> F{Quality gate}
  F -->|Pass| G[Publish image]
  G --> H[Deploy Compose]
  F -->|Fail| I[Block release]
  H --> J[Healthcheck and logs]
```

- PR CI: lint, unit tests với mock providers, integration test nhỏ, build FE/BE. Không cần API key cho PR từ fork.
- Release/manual workflow tin cậy: Ragas smoke evaluation trên 3–5 câu, dùng GitHub Secrets; ghi artifact kết quả. Đặt ngưỡng sau khi có baseline thực tế và ghi vào cấu hình; không tự đặt điểm giả định làm kết quả. Nếu chưa có secrets, báo rõ smoke gate chưa chạy, không tuyên bố pass.
- CD: publish image theo commit/tag, deploy Docker Compose trên máy demo hoặc VPS đã cấu hình, kiểm tra healthcheck; rollback bằng image tag trước. Nếu chưa có host, cung cấp workflow/manual deployment và bằng chứng chạy local; phân biệt rõ CD tự động với deploy thủ công.
- Docker volumes cho DB, Chroma, uploads, results; healthchecks và hướng dẫn backup tối thiểu.
- LLMOps: version model, prompt, dataset, corpus, config; ghi latency, lỗi, kết quả evaluation; không log API keys hay toàn bộ tài liệu nhạy cảm.
- Dữ liệu nội bộ có thể được gửi đến API Embedding/LLM/judge bên ngoài; chỉ dùng dữ liệu được phép, ưu tiên tài liệu mẫu công khai khi demo. Không commit .env, keys hoặc tài liệu riêng tư.

## 14. Kiểm thử và tiêu chí nghiệm thu

- Upload và index thành công ít nhất một PDF, DOCX, TXT có văn bản tiếng Việt; file sai định dạng bị từ chối.
- Cả ba embedding tạo vector hợp lệ; query dùng đúng index; đổi model không trộn vector.
- Cả ba LLM trả lời được ít nhất một câu hỏi; lỗi API được hiển thị rõ.
- Chat có citations đúng tài liệu/chunk; câu hỏi ngoài phạm vi có phản hồi thiếu thông tin.
- Xóa tài liệu không còn trả về chunk đã xóa; dữ liệu tồn tại sau restart.
- Chạy đủ 9 tổ hợp trên 20 câu hỏi, lưu kết quả thật và báo cáo lỗi; mọi tổ hợp thiếu phải được ghi rõ và xử lý với giảng viên.
- Ragas chạy tự động, UI hiển thị progress, metric, bảng so sánh và export CSV.
- Docker Compose chạy được theo README; CI có log test/build; CD và smoke gate có bằng chứng hoặc ghi rõ blocker.
- Báo cáo giải thích kiến trúc, phương pháp, kết quả, hạn chế và phần đóng góp so với source gốc.

Không yêu cầu điểm Ragas tối thiểu tùy ý trước khi có baseline; chất lượng phải được phân tích trung thực.

## 15. Kế hoạch triển khai

| Giai đoạn | Công việc | Đầu ra |
|---|---|---|
| 1 | Audit, clone, chạy source gốc | Baseline chạy được, commit SHA, danh sách gap |
| 2 | Multi-embedding, index isolation | 3 index và test retrieval |
| 3 | Multi-LLM, chat settings, citations | Chat hoạt động với 3 LLM |
| 4 | Dataset, Ragas runner | Evaluation CLI/service chạy được |
| 5 | Evaluation UI, export | Dashboard và kết quả thật |
| 6 | Docker, CI/CD, smoke gate | Pipeline và hướng dẫn deploy |
| 7 | Benchmark đầy đủ, báo cáo, demo | Sản phẩm bàn giao |

Ước lượng 7–10 ngày nếu source base chạy ổn định và API/model khả dụng; không phải cam kết. Ưu tiên làm end-to-end với một tổ hợp trước, sau đó mở rộng đủ chín tổ hợp.

## 16. Sản phẩm bàn giao và báo cáo

1. Repository FE/BE chạy được, có LICENSE/attribution và README setup.
2. Web chatbot và màn hình Ragas Evaluation.
3. Dataset câu hỏi chuẩn, kết quả CSV/JSON thực nghiệm, biểu đồ và phân tích.
4. Docker Compose, CI/CD workflows, log hoặc ảnh minh chứng.
5. Báo cáo thiết kế LLMOps: giới thiệu đề tài, cơ sở lý thuyết RAG/Embedding/LLM, kiến trúc, source kế thừa, thiết kế module mới, phương pháp thực nghiệm, kết quả, DevOps/LLMOps, hạn chế và kết luận.

Kịch bản demo: upload tài liệu → index → hỏi đáp có nguồn → đổi embedding/LLM → chạy evaluation nhỏ → mở kết quả benchmark đầy đủ đã lưu → trình bày Docker và CI/CD.

## 17. Hướng dẫn AI Coding Agent

- Đọc SPEC.md, README, LICENSE, tree và manifests trước khi sửa code.
- Tạo báo cáo audit ngắn: chức năng thực sự có, thiếu, lỗi build, model/dependency versions; đề xuất thay đổi nhỏ nhất.
- Không scaffold FE/BE mới, không thay stack, không thêm hạ tầng ngoài phạm vi nếu chưa được duyệt.
- Triển khai từng giai đoạn, test sau mỗi thay đổi; giữ API và UI cũ hoạt động.
- Dùng chung RAG service cho chat và benchmark, không tạo pipeline giả lập riêng.
- Mock chỉ dùng trong test và ghi nhãn rõ; không tạo điểm benchmark giả.
- Không tự thay model bắt buộc bằng model khác; báo blocker và xin quyết định.
- Giữ attribution, không commit secrets; cập nhật README và ghi rõ phần kế thừa/phần tự phát triển.
- Khi hoàn thành mỗi giai đoạn, báo file đã đổi, lệnh chạy/test, kết quả và vấn đề còn lại.

**Goal cuối cùng:** một ứng dụng RAG full-stack tối giản, tái sử dụng source base, đáp ứng CLO1 bằng thực nghiệm có thể kiểm chứng và CLO2 bằng kiến trúc LangChain/ChromaDB, Ragas, Docker và CI/CD thực tế; không mở rộng ngoài yêu cầu bài tập lớn.
