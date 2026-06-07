# Bóc tách thông tin chủ sở hữu trên Giấy chứng nhận

## 1. Đặc điểm bài toán

Thông tin chủ sở hữu là một trong những nhóm dữ liệu quan trọng nhất trên Giấy chứng nhận quyền sử dụng đất, quyền sở hữu nhà ở và tài sản khác gắn liền với đất. Nhóm thông tin này thường xuất hiện ở phần đầu của giấy chứng nhận, dùng để xác định cá nhân, hộ gia đình hoặc tổ chức có quyền sử dụng đất và sở hữu tài sản gắn liền với đất.

Trong thực tế, phần thông tin chủ sở hữu không phải lúc nào cũng được trình bày theo một mẫu cố định. Một giấy chứng nhận có thể đứng tên một cá nhân, hai vợ chồng đồng sở hữu, hộ gia đình hoặc tổ chức. Bên cạnh đó, cách ghi thông tin giữa các mẫu giấy chứng nhận cũng có thể khác nhau về bố cục, xuống dòng, khoảng cách chữ và chất lượng in ấn. Vì vậy, nếu chỉ áp dụng một mẫu trích xuất cố định thì hệ thống dễ bỏ sót hoặc gộp sai thông tin giữa các chủ thể.

Đối với đề tài này, hệ thống tập trung trích xuất các thông tin chính của chủ sở hữu gồm họ tên, năm sinh, số CMND/CCCD và địa chỉ thường trú khi các thông tin này xuất hiện rõ trên tài liệu. Kết quả trích xuất được chuẩn hóa về dạng dữ liệu có cấu trúc để thuận tiện cho việc lưu trữ, hiển thị và đánh giá.

## 2. Các tình huống cần xử lý

Trong quá trình xử lý sổ đỏ/sổ hồng, hệ thống cần nhận diện được một số tình huống phổ biến. Trường hợp đơn giản nhất là giấy chứng nhận chỉ có một cá nhân đứng tên, thường được thể hiện bằng các cụm từ như "Ông" hoặc "Bà" đi kèm họ tên và thông tin định danh. Trường hợp phức tạp hơn là vợ chồng đồng sở hữu, trong đó thông tin của hai người có thể nằm trên hai dòng riêng biệt hoặc được trình bày liên tiếp trong cùng một vùng văn bản.

Ngoài ra, một số giấy chứng nhận có thể ghi nhận chủ thể là hộ gia đình, thường bắt đầu bằng các cụm như "Hộ ông", "Hộ bà" hoặc "Hộ gia đình". Trong trường hợp này, hệ thống ưu tiên trích xuất thông tin người đại diện được ghi trên giấy chứng nhận. Với các trường hợp là tổ chức hoặc doanh nghiệp, hệ thống có thể ghi nhận tên chủ thể nếu thông tin xuất hiện rõ trong tài liệu, tuy nhiên đây chưa phải nhóm trọng tâm chính của bộ ground truth hiện tại.

| Dạng chủ sở hữu | Dấu hiệu thường gặp | Kết quả xử lý |
|---|---|---|
| Cá nhân đứng tên | Xuất hiện một chủ thể dạng "Ông" hoặc "Bà" | Trích xuất một chủ sở hữu |
| Vợ chồng đồng sở hữu | Xuất hiện cả "Ông" và "Bà" hoặc hai dòng họ tên liên tiếp | Trích xuất hai chủ sở hữu |
| Hộ gia đình | Xuất hiện "Hộ ông", "Hộ bà" hoặc "Hộ gia đình" | Trích xuất người đại diện nếu có |
| Tổ chức | Có tên công ty, đơn vị hoặc thông tin pháp nhân | Trích xuất tên tổ chức nếu đọc được |

## 3. Phương pháp xử lý

Hệ thống xử lý thông tin chủ sở hữu theo hướng kết hợp giữa nhận dạng ký tự quang học, phân tích vùng văn bản và tách thông tin dựa trên các dấu hiệu ngữ nghĩa. Trước hết, tài liệu đầu vào được nhận dạng nội dung từ ảnh hoặc PDF. Sau đó, hệ thống tìm các vùng văn bản có khả năng chứa thông tin chủ sở hữu thông qua các từ khóa đặc trưng như "Ông", "Bà", "Năm sinh", "CMND", "CCCD" và "Địa chỉ thường trú".

Sau khi xác định được vùng thông tin phù hợp, hệ thống tiếp tục chia nội dung thành từng chủ sở hữu riêng biệt. Việc chia tách này đặc biệt cần thiết trong trường hợp giấy chứng nhận có nhiều người cùng đứng tên. Mỗi chủ sở hữu sau đó được trích xuất các trường thông tin cơ bản như họ tên, năm sinh, số giấy tờ tùy thân và địa chỉ thường trú.

Ở bước cuối, kết quả được làm sạch nhằm giảm các lỗi thường gặp của OCR, chẳng hạn sai dấu tiếng Việt, thừa khoảng trắng, nhầm ký tự trong chuỗi số hoặc lặp lại nội dung. Các bản ghi trùng lặp cũng được loại bỏ để đảm bảo danh sách chủ sở hữu đầu ra ngắn gọn và nhất quán.

## 4. Đánh giá kết quả

Kết quả bóc tách thông tin chủ sở hữu được đánh giá ở mức từng trường dữ liệu. Cách đánh giá này phù hợp hơn so với việc chỉ đánh giá toàn bộ văn bản, vì mỗi trường có mức độ quan trọng và đặc điểm lỗi khác nhau. Ví dụ, họ tên cần chú ý đến dấu tiếng Việt, trong khi số CMND/CCCD yêu cầu khớp chính xác từng chữ số.

| Trường dữ liệu | Cách đánh giá phù hợp | Ý nghĩa |
|---|---|---|
| Họ tên chủ sở hữu | So khớp sau chuẩn hóa hoặc đo lỗi ký tự/từ | Đánh giá khả năng nhận dạng tên tiếng Việt |
| Năm sinh | So khớp chính xác | Kiểm tra thông tin định danh cơ bản |
| Số CMND/CCCD | So khớp chính xác | Sai một chữ số có thể dẫn đến nhầm danh tính |
| Địa chỉ thường trú | So khớp sau chuẩn hóa hoặc đo lỗi ký tự | Địa chỉ thường dài và dễ có biến thể viết tắt |

Trong phạm vi đề tài, các chỉ số Precision, Recall và F1-score được sử dụng để đánh giá mức độ đúng, đủ của các trường thông tin đã trích xuất. Những trường chưa có dữ liệu chuẩn hoặc chưa được kiểm chứng thủ công sẽ không được đưa vào phép đo, giúp kết quả đánh giá phản ánh đúng phạm vi dữ liệu hiện có.

## 5. Nhận xét

Việc bóc tách thông tin chủ sở hữu trên sổ đỏ/sổ hồng có độ khó cao hơn so với các biểu mẫu cố định thông thường, do số lượng chủ thể và cách trình bày có thể thay đổi giữa các tài liệu. Cách tiếp cận của đề tài không phụ thuộc hoàn toàn vào một khuôn mẫu duy nhất, mà kết hợp giữa nhận dạng văn bản, từ khóa định hướng và chuẩn hóa hậu xử lý.

Nhờ đó, hệ thống có thể xử lý được các trường hợp phổ biến như cá nhân đứng tên, vợ chồng đồng sở hữu và hộ gia đình. Tuy nhiên, với các tài liệu có ảnh mờ, chữ viết tay khó đọc hoặc thông tin bị che khuất, kết quả vẫn cần được kiểm tra lại thủ công để đảm bảo độ tin cậy trước khi sử dụng trong các nghiệp vụ quan trọng.

