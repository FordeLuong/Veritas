# 3.3. Bóc tách Phần III và IV - Tọa độ VN-2000 và lịch sử biến động

## 1. Đặc điểm bài toán

Phần III và Phần IV của Giấy chứng nhận có đặc điểm khác biệt so với hai phần trước. Nếu Phần I tập trung vào chủ sở hữu và Phần II tập trung vào thông tin thửa đất, thì Phần III thường chứa sơ đồ thửa đất, bảng tọa độ góc ranh và thông tin hình học của thửa. Phần IV hoặc trang bổ sung ghi nhận các thay đổi pháp lý phát sinh sau khi cấp giấy chứng nhận, chẳng hạn thế chấp, xóa thế chấp, chuyển nhượng, thừa kế, thay đổi diện tích hoặc điều chỉnh thông tin.

Hai nhóm dữ liệu này có độ khó cao vì vừa chứa nhiều số liệu chính xác, vừa có nhiều nội dung văn bản tự do. Với bảng tọa độ, chỉ cần sai một chữ số cũng có thể làm sai vị trí điểm hoặc sai hình dạng thửa đất. Với trang biến động, nội dung có thể được đánh máy, đóng dấu, ký xác nhận hoặc ghi bổ sung qua nhiều thời điểm khác nhau, khiến OCR khó tách ranh giới giữa các sự kiện.

Trong phạm vi đề tài, hệ thống tập trung trích xuất hệ tọa độ, danh sách điểm góc ranh, tọa độ X/Y, chiều dài cạnh nếu có, lịch sử biến động và trạng thái thế chấp tổng hợp.

## 2. Bóc tách bảng tọa độ VN-2000

Bảng tọa độ góc ranh là một trong những phần khó xử lý nhất của sổ đỏ/sổ hồng. Dữ liệu trong bảng chủ yếu là số, các cột thường nằm sát nhau và dễ bị ảnh hưởng bởi đường kẻ bảng, con dấu, chữ ký hoặc chất lượng scan. Một lỗi phổ biến là OCR đọc thiếu dấu phân tách hoặc gộp các số ở hai cột gần nhau thành một chuỗi khó diễn giải.

Để xử lý vấn đề này, hệ thống không chỉ đọc văn bản theo dòng thông thường mà còn có bước nhận diện riêng vùng bảng tọa độ. Khi phát hiện vùng có các dấu hiệu như "tọa độ", "VN-2000", "X(m)", "Y(m)", "cạnh" hoặc nhiều chuỗi số dài theo dạng tọa độ, hệ thống ưu tiên tách vùng này để đọc lại với chiến lược phù hợp hơn cho dữ liệu số.

Sau khi có văn bản OCR, hệ thống lọc các giá trị theo đặc trưng của tọa độ VN-2000. Các giá trị có dạng tọa độ được phân loại theo khoảng giá trị thường gặp: một nhóm tương ứng với tọa độ X có giá trị lớn hơn một triệu, nhóm còn lại tương ứng với tọa độ Y có giá trị trong khoảng vài trăm nghìn. Cách lọc này giúp loại bỏ các số không liên quan như số thứ tự, số trang, diện tích hoặc năm cấp giấy.

Kết quả cuối cùng được đưa về cấu trúc gồm hệ tọa độ và danh sách điểm chi tiết:

```json
{
  "bang_toa_do_goc_ranh": {
    "he_toa_do": "VN-2000",
    "diem_chi_tiet": [
      {
        "diem": "1",
        "x": "2359626.22",
        "y": "473892.18",
        "canh": "12.5"
      }
    ]
  }
}
```

## 3. Kiểm tra và làm sạch tọa độ

Sau khi trích xuất được các điểm tọa độ, hệ thống thực hiện bước kiểm tra nhằm phát hiện các lỗi bất thường. Trước hết, mỗi điểm phải có đủ tọa độ X và Y hợp lệ. Nếu bảng chỉ đọc được dưới ba điểm, kết quả được xem là chưa đủ để tạo thành hình thửa đất và cần được kiểm tra lại.

Với các điểm có chiều dài cạnh, hệ thống có thể tính khoảng cách giữa hai điểm liên tiếp và so sánh với chiều dài cạnh được đọc từ bảng. Nếu độ lệch lớn, kết quả được đánh dấu là có khả năng sai do OCR đọc nhầm chữ số hoặc thiếu dấu thập phân. Một số lỗi thường gặp như nhầm chiều dài cạnh `310` thành `3,10` cũng được xử lý bằng cách thử lại các cách hiểu hợp lý hơn.

Ngoài ra, hệ thống còn loại bỏ các điểm bị trùng lặp dựa trên tọa độ gần giống nhau. Việc này giúp tránh tình trạng cùng một điểm bị đọc nhiều lần do vùng bảng được quét lặp hoặc OCR nhận diện trùng dòng.

| Dạng lỗi thường gặp | Cách xử lý |
|---|---|
| Thiếu điểm tọa độ | Đánh dấu chưa đủ dữ liệu nếu dưới 3 điểm |
| Lẫn số thứ tự vào tọa độ | Lọc theo khoảng giá trị tọa độ hợp lệ |
| Nhầm dấu phân cách số | Chuẩn hóa lại định dạng số |
| Sai chiều dài cạnh | Đối chiếu với khoảng cách tính từ hai điểm liên tiếp |
| Điểm bị lặp | Loại trùng theo tọa độ gần giống nhau |
| Không đọc được bảng bằng OCR thường | Thử đọc lại vùng bảng tọa độ đã được cắt riêng |

## 4. Bóc tách trang biến động

Trang biến động là phần ghi nhận lịch sử thay đổi của giấy chứng nhận sau thời điểm cấp. Nội dung ở phần này thường không theo một mẫu cố định. Một trang có thể chứa nhiều sự kiện được ghi ở các thời điểm khác nhau, mỗi sự kiện gồm nội dung thay đổi, căn cứ pháp lý, ngày xác nhận, chữ ký và con dấu của cơ quan đăng ký đất đai.

Để xử lý nhóm dữ liệu này, hệ thống sử dụng các mốc ngày tháng làm điểm neo để chia văn bản thành các sự kiện riêng. Sau đó, nội dung từng sự kiện được làm sạch để loại bỏ các phần ít liên quan như tiêu đề chức vụ, chữ ký, thông tin cơ quan hoặc các dòng lặp do OCR. Những đoạn còn lại được kiểm tra bằng các từ khóa nghiệp vụ như thế chấp, xóa đăng ký thế chấp, giải chấp, chuyển nhượng, tặng cho, thừa kế, đăng ký biến động, đính chính hoặc cấp đổi.

Kết quả được biểu diễn dưới dạng danh sách lịch sử biến động, trong đó mỗi phần tử gồm ngày ký và nội dung đã được tóm gọn:

```json
{
  "lich_su_bien_dong": [
    {
      "ngay_ky": "28/02/2017",
      "noi_dung": "Thế chấp tại ngân hàng theo hợp đồng ..."
    },
    {
      "ngay_ky": "26/03/2018",
      "noi_dung": "Xóa đăng ký thế chấp hoàn toàn"
    }
  ]
}
```

## 5. Suy luận trạng thái thế chấp

Bên cạnh việc lưu lại từng sự kiện biến động, hệ thống còn tổng hợp trạng thái thế chấp hiện tại của giấy chứng nhận. Trạng thái này được suy luận từ chuỗi lịch sử biến động. Nếu trong lịch sử có sự kiện thế chấp nhưng sau đó xuất hiện sự kiện xóa đăng ký thế chấp hoặc giải chấp, trạng thái được xem là đã xóa thế chấp. Nếu chỉ có sự kiện thế chấp mà chưa có sự kiện xóa tương ứng, trạng thái được xem là đang thế chấp. Nếu không tìm thấy dấu hiệu liên quan đến thế chấp, trạng thái được xem là không có thông tin thế chấp.

Việc suy luận này giúp người dùng nhanh chóng nắm được trạng thái pháp lý quan trọng của tài sản mà không cần đọc toàn bộ phần biến động. Tuy nhiên, vì đây là trường tổng hợp từ nội dung OCR, kết quả vẫn cần được kiểm chứng khi sử dụng trong các nghiệp vụ có yêu cầu pháp lý cao.

| Dữ liệu đầu vào | Trạng thái tổng hợp |
|---|---|
| Có thế chấp, sau đó có xóa thế chấp hoặc giải chấp | Đã xóa thế chấp |
| Có thế chấp, chưa thấy xóa thế chấp | Đang thế chấp |
| Không có từ khóa thế chấp | Không có thông tin thế chấp |
| Nội dung mờ hoặc OCR không đủ tin cậy | Cần kiểm tra thủ công |

## 6. Đánh giá kết quả

Đối với bảng tọa độ, các trường cần đánh giá gồm hệ tọa độ, số hiệu điểm, tọa độ X, tọa độ Y và chiều dài cạnh nếu có. Tọa độ là dữ liệu số nên cần được đánh giá sau bước chuẩn hóa định dạng. Với các giá trị X/Y, tiêu chí phù hợp là so khớp số trong một ngưỡng sai lệch nhỏ thay vì chỉ so sánh chuỗi văn bản thô.

Đối với trang biến động, các trường chính gồm ngày ký và nội dung biến động. Ngày ký nên được đánh giá bằng so khớp chính xác sau chuẩn hóa định dạng ngày. Nội dung biến động có thể đánh giá bằng mức độ sai khác ký tự hoặc đánh giá theo loại sự kiện nghiệp vụ, ví dụ thế chấp, xóa thế chấp, chuyển nhượng, thừa kế hoặc thay đổi thông tin.

| Nhóm dữ liệu | Trường đánh giá | Cách đánh giá phù hợp |
|---|---|---|
| Tọa độ | Hệ tọa độ | So khớp chính xác |
| Tọa độ | Điểm, X, Y | So khớp số sau chuẩn hóa |
| Tọa độ | Chiều dài cạnh | So khớp số và đối chiếu hình học |
| Biến động | Ngày ký | So khớp chính xác sau chuẩn hóa ngày |
| Biến động | Nội dung | So khớp nội dung hoặc phân loại sự kiện |
| Tổng hợp | Trạng thái thế chấp | So khớp nhãn trạng thái |

Trong bộ ground truth hiện tại, các trường tọa độ và lịch sử biến động chỉ nên đưa vào tính F1 khi đã được kiểm tra thủ công. Nếu các trường này còn để trống hoặc chưa đủ tin cậy, chúng không nên tham gia vào phép đo chính để tránh làm sai lệch kết quả thực nghiệm.

## 7. Nhận xét

Phần III và Phần IV là hai phần có độ phức tạp cao trong pipeline trích xuất sổ đỏ/sổ hồng. Phần III đòi hỏi khả năng đọc chính xác dữ liệu số và kiểm tra tính hợp lý hình học của thửa đất. Phần IV lại đòi hỏi khả năng xử lý văn bản tự do, tách sự kiện theo thời gian và suy luận trạng thái nghiệp vụ từ chuỗi biến động.

Cách tiếp cận của đề tài là kết hợp OCR, nhận diện vùng đặc thù, chuẩn hóa dữ liệu số, lọc theo ngữ cảnh và kiểm tra hậu xử lý. Điều này giúp hệ thống không chỉ trích xuất văn bản thô mà còn đưa dữ liệu về cấu trúc có thể kiểm tra, đánh giá và sử dụng trong ứng dụng.

