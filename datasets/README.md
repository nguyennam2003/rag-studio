# Bộ dữ liệu benchmark RAG Studio

- `corpus/`: 6 tài liệu tiếng Việt công khai (3 PDF, 2 DOCX, 1 TXT, khoảng 111 trang). Nguồn và ngày truy cập: `corpus/SOURCES.md`.
- `questions.json`: 35 câu hỏi `in_scope` và 5 câu `out_of_scope`.
- `REVIEW.md`: bảng cho người rà soát (câu hỏi, đáp án, file, trang, trích dẫn nguyên văn).

## Định dạng `questions.json`

Mảng JSON; mỗi phần tử:

```json
{"id":"q01","user_input":"Câu hỏi?","reference":"Đáp án chuẩn ngắn gọn",
 "reference_sources":[{"filename":"x.pdf","page":3}],"category":"in_scope"}
```

- `id`: duy nhất. `category`: `in_scope` hoặc `out_of_scope`.
- `reference_sources`: với PDF có `page` (số trang vật lý, đánh số từ 1); với DOCX/TXT chỉ có `filename`. Rỗng với câu `out_of_scope`.
- Câu `out_of_scope`: `reference` = "Không tìm thấy thông tin này trong tài liệu." (đo khả năng từ chối; báo cáo riêng).

## Cách chạy

Đặt thư mục `datasets/` vào `settings.datasets_dir`, rồi:

```
# trong backend, ví dụ (xem Task 7/8 của kế hoạch)
python -m app.evaluation.cli --dataset datasets/questions.json --limit 2
```
hoặc dùng màn hình Evaluation (POST `/api/v1/evaluations/ingest` để index corpus `bench`, sau đó tạo run).

## Lưu ý quan trọng

Toàn bộ câu hỏi và đáp án chuẩn do AI soạn từ văn bản trích xuất. Mỗi trích dẫn đã được máy kiểm tra có xuất hiện đúng trang/file, nhưng **một thành viên nhóm (Sơn) PHẢI rà soát thủ công** theo `REVIEW.md` (đáp án có đúng và đủ không, câu hỏi có tự nhiên và không mơ hồ không) trước khi dùng số liệu cho báo cáo.

Rủi ro đã biết:
- Trang 1-2 của `tt08_...pdf` là ảnh scan (không có text); nội dung bắt đầu ở trang 3. Trang phụ thuộc cách parser đếm trang PDF.
- Số trang là trang PDF vật lý, không phải số in trên trang văn bản.
- Một số tài liệu có nội dung gần nhau (Thông tư 08, quy định ĐH Cần Thơ, Thông tư 40, quy chế rèn luyện): câu hỏi đã ghi rõ văn bản/trường để tránh mơ hồ, nhưng retrieval vẫn có thể lẫn giữa các tài liệu.
- `hcmue_...docx` là bản dự thảo; `nd81_...docx` là văn bản đã bị thay thế (NĐ 238/2025/NĐ-CP): đủ dùng cho benchmark nhưng không phản ánh quy định hiện hành.
