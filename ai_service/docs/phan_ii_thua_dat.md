# 3.2. Bóc tách Phần II - Thông tin thửa đất

## 1. Đặc điểm bài toán

Phần II của Giấy chứng nhận chứa các thông tin mô tả thửa đất và quyền sử dụng đất. Đây là nhóm dữ liệu có ý nghĩa pháp lý và nghiệp vụ cao, vì các trường như số thửa, tờ bản đồ, địa chỉ, diện tích, mục đích sử dụng và thời hạn sử dụng được dùng để xác định chính xác đối tượng đất đai trong hồ sơ.

So với thông tin chủ sở hữu, Phần II có cấu trúc tương đối rõ hơn nhưng vẫn phát sinh nhiều lỗi khi bóc tách tự động. Nguyên nhân chủ yếu đến từ việc các trường dữ liệu thường nằm gần nhau, có nhiều số liệu ngắn, nhiều ký hiệu viết tắt và có thể được trình bày thành nhiều dòng. Đặc biệt, một thửa đất có thể có nhiều mục đích sử dụng khác nhau, ví dụ một phần là đất ở, một phần là đất trồng cây lâu năm hoặc đất nuôi trồng thủy sản. Vì vậy, hệ thống không chỉ cần đọc đúng từng trường đơn lẻ mà còn phải tách đúng từng dòng chi tiết sử dụng đất.

Trong đề tài này, các trường trọng tâm của Phần II gồm số thửa đất, số tờ bản đồ, địa chỉ thửa đất, diện tích pháp lý, hình thức sử dụng, mục đích sử dụng, diện tích theo từng mục đích, thời hạn sử dụng và nguồn gốc sử dụng nếu thông tin xuất hiện rõ trên tài liệu.

## 2. Chuẩn hóa diện tích

Diện tích là một trường tưởng chừng đơn giản nhưng dễ gây lỗi trong quá trình OCR. Dữ liệu diện tích trên giấy chứng nhận có thể xuất hiện với nhiều cách viết khác nhau, chẳng hạn dùng dấu phẩy làm phần thập phân, dùng dấu chấm để phân nhóm hàng nghìn, thiếu đơn vị mét vuông hoặc bị OCR nhận nhầm ký hiệu `m2`.

Để hạn chế lỗi này, hệ thống thực hiện bước chuẩn hóa diện tích trước khi đưa vào kết quả cuối cùng. Các ký hiệu đơn vị được đưa về cùng một dạng, khoảng trắng thừa được loại bỏ và dấu phân cách số được xử lý theo quy ước thường gặp trong văn bản tiếng Việt. Với các trường hợp chỉ có một mục đích sử dụng đất, nếu dòng chi tiết chưa đọc được diện tích riêng nhưng diện tích pháp lý đã được nhận dạng, hệ thống có thể dùng diện tích pháp lý làm diện tích cho dòng chi tiết đó.

Ngoài ra, hệ thống còn có cơ chế cộng tổng diện tích từ các dòng chi tiết sử dụng đất. Khi diện tích pháp lý bị thiếu hoặc có dấu hiệu không hợp lệ, tổng diện tích từ các mục đích sử dụng có thể được dùng làm giá trị thay thế. Cách xử lý này giúp giảm tình trạng bỏ trống trường diện tích trong những tài liệu có bố cục khó đọc.

| Dạng dữ liệu diện tích | Cách xử lý |
|---|---|
| Có đơn vị `m²`, `m2` hoặc biến thể OCR | Chuẩn hóa về cùng dạng `m2` |
| Dùng dấu phẩy thập phân | Giữ theo quy ước tiếng Việt |
| Dùng dấu chấm trong số thập phân ngắn | Chuyển về dấu phẩy nếu phù hợp |
| Có nhiều dòng mục đích sử dụng | Tách diện tích theo từng dòng chi tiết |
| Thiếu diện tích tổng | Thử tính lại từ tổng các dòng chi tiết |
| Giá trị mơ hồ hoặc không giống diện tích | Giữ trạng thái cần kiểm tra hoặc ưu tiên nguồn khác đáng tin hơn |

## 3. Bóc tách mục đích sử dụng và thời hạn

Mục đích sử dụng đất và thời hạn sử dụng là hai trường quan trọng trong Phần II. Các trường này thường được ghi bằng cụm mô tả đầy đủ kèm mã loại đất trong ngoặc, ví dụ đất ở tại nông thôn, đất trồng cây lâu năm hoặc đất nuôi trồng thủy sản. Trong một số giấy chứng nhận, nhiều mục đích sử dụng được ghi trong cùng một vùng văn bản, mỗi mục đích đi kèm một diện tích và thời hạn riêng.

Hệ thống xử lý nhóm thông tin này theo hướng tách thành danh sách chi tiết. Mỗi dòng chi tiết gồm ba thành phần chính: mục đích sử dụng, diện tích tương ứng và thời hạn sử dụng. Nếu giấy chứng nhận có cả đất ở và đất trồng cây lâu năm, kết quả đầu ra sẽ gồm nhiều dòng thay vì gộp toàn bộ vào một chuỗi văn bản. Cách biểu diễn này giúp dữ liệu dễ kiểm tra hơn và phù hợp với việc tính toán, đối chiếu sau này.

Với thời hạn sử dụng, hệ thống ưu tiên nhận dạng các dạng phổ biến như "Lâu dài", "Đến ngày ..." hoặc khoảng thời gian có năm cụ thể. Đối với đất ở, nếu ngữ cảnh thể hiện rõ là đất ở nhưng thời hạn không được đọc đầy đủ, hệ thống có thể suy luận thời hạn là lâu dài. Tuy nhiên, các trường hợp suy luận này vẫn cần được kiểm chứng bằng ground truth khi đánh giá.

Ví dụ cấu trúc kết quả:

```json
{
  "thua_dat": {
    "dien_tich_phap_ly": "154,6 m2",
    "chi_tiet_su_dung": [
      {
        "muc_dich": "Đất ở tại nông thôn (ONT)",
        "dien_tich": "110 m2",
        "thoi_han": "Lâu dài"
      },
      {
        "muc_dich": "Đất trồng cây lâu năm (CLN)",
        "dien_tich": "44,6 m2",
        "thoi_han": "Đến ngày 18/07/2069"
      }
    ]
  }
}
```

## 4. Các trường dữ liệu chính của Phần II

| Trường dữ liệu | Vai trò | Cách đánh giá phù hợp |
|---|---|---|
| Số thửa đất | Xác định thửa đất trong hồ sơ địa chính | So khớp chính xác |
| Số tờ bản đồ | Xác định bản đồ chứa thửa đất | So khớp chính xác |
| Địa chỉ thửa đất | Xác định vị trí hành chính của thửa đất | So khớp sau chuẩn hóa hoặc đo lỗi ký tự |
| Diện tích pháp lý | Diện tích chính được ghi nhận trên giấy chứng nhận | So khớp số sau chuẩn hóa |
| Hình thức sử dụng | Phân biệt sử dụng riêng, chung hoặc vợ chồng | So khớp sau chuẩn hóa |
| Mục đích sử dụng | Xác định loại đất và quyền sử dụng | So khớp nội dung/mã loại đất |
| Diện tích theo mục đích | Đối chiếu với tổng diện tích pháp lý | So khớp số sau chuẩn hóa |
| Thời hạn sử dụng | Xác định thời gian được quyền sử dụng đất | So khớp chính xác hoặc sau chuẩn hóa |
| Nguồn gốc sử dụng | Bổ sung căn cứ hình thành quyền sử dụng đất | So khớp nội dung khi có ground truth |

## 5. Đánh giá kết quả

Kết quả bóc tách Phần II được đánh giá theo từng trường dữ liệu trong cấu trúc JSON. Những trường có giá trị trong ground truth sẽ được đưa vào tính Precision, Recall và F1-score. Trường nào chưa được kiểm chứng hoặc còn để trống trong ground truth sẽ không tham gia vào phép đo, nhằm tránh làm sai lệch kết quả đánh giá.

Đối với các trường định danh ngắn như số thửa đất và số tờ bản đồ, tiêu chí đánh giá phù hợp là so khớp chính xác. Với diện tích, cần đánh giá sau bước chuẩn hóa định dạng số và đơn vị đo. Với địa chỉ, mục đích sử dụng và nguồn gốc sử dụng, có thể kết hợp so khớp chính xác với đánh giá theo mức độ sai khác ký tự, vì các trường này thường dài và dễ có biến thể trình bày.

## 6. Nhận xét

Phần II là nhóm dữ liệu quan trọng nhất để xác định đặc điểm pháp lý của thửa đất. Khó khăn chính không chỉ nằm ở việc nhận dạng ký tự, mà còn nằm ở việc hiểu đúng mối quan hệ giữa mục đích sử dụng, diện tích và thời hạn. Nếu hệ thống chỉ trích xuất văn bản thô, các thông tin này dễ bị gộp sai hoặc mất liên kết với nhau.

Cách tiếp cận của đề tài là đưa Phần II về cấu trúc rõ ràng, trong đó thông tin thửa đất được tách thành các trường riêng và phần chi tiết sử dụng đất được biểu diễn dưới dạng danh sách. Cách tổ chức này giúp kết quả dễ kiểm tra, dễ đánh giá bằng ground truth và thuận tiện hơn cho các bước xử lý tiếp theo như đối chiếu diện tích, hiển thị trên giao diện hoặc xuất báo cáo.

