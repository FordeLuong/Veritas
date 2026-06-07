from typing import Dict, Any

# ==============================================================================
# MASTER PROMPT REGISTRY
# ==============================================================================
# Structure: PROMPT_TEMPLATES[model_type][doc_type][task_type]
# Task Types: "json_extraction", "refinement", "chat"
# ==============================================================================

PROMPT_TEMPLATES: Dict[str, Dict[str, Dict[str, Any]]] = {
    "vintern": {
        "INVOICE": {
            "json_extraction": (
                "OCR: {ocr_text}\n\n"
                "Extract JSON (Invoice):\n"
                "- vendor, customer, invoice_no, total, date, items\n"
                "Format: {{'vendor': '...', ...}}\n"
                "JSON:"
            ),
            "refinement": "OCR: {ocr_text}\nSửa lỗi chính tả hóa đơn, giữ nguyên định dạng bảng biểu và số tiền. Fixed Text:",
            "max_new_tokens": 800,
            "max_num": 4
        },
        "CONTRACT": {
            "json_extraction": (
                "OCR: {ocr_text}\n\n"
                "Extract JSON (Contract):\n"
                "- party_a, party_b, contract_no, value, sign_date\n"
                "- items: table rows as [item_name, unit, quantity, price, total]\n"
                "Format: {{'party_a': '...', 'items': [...]}}\n"
                "JSON:"
            ),
            "refinement": "Trích xuất toàn bộ nội dung hợp đồng chính xác, giữ nguyên các bảng biểu liệt kê hàng hóa và số liệu. Fixed Text:",
            "max_new_tokens": 1536,
            "max_num": 12 # Increased for 1B to handle tables better
        },
        "CADASTRAL": {
            "json_extraction": (
                "Task: Land Cert JSON. Input: {ocr_text}\n"
                "Schema: {{\"thong_tin_gcn\":{{\"so_phat_hanh_gcn\": \"...\",\"so_vao_so_cap_gcn\": \"...\",\"ngay_cap\": \"...\",\"co_quan_cap\": \"...\"}},"
                "\"chu_so_huu\":[{{\"ho_ten\": \"...\",\"nam_sinh\": 0,\"cmnd_so\": \"...\",\"dia_chi_thuong_tru\": \"...\"}}],"
                "\"thua_dat\":{{\"thua_dat_so\": \"...\",\"to_ban_do_so\": \"...\",\"dia_chi\": \"...\",\"dien_tich_phap_ly\": \"...\",\"dien_tich_do_dac_moi\": \"...\",\"chi_tiet_su_dung\":[{{\"muc_dich\": \"...\",\"dien_tich\": \"...\",\"thoi_han\": \"...\"}}],\"nguon_goc_su_dung\": \"...\"}},"
                "\"nha_o\":{{\"loai_nha\": \"...\",\"dien_tich_xay_dung_bandau\": \"...\",\"dien_tich_san_bandau\": \"...\",\"dien_tich_xay_dung_cap_nhat\": \"...\",\"dien_tich_san_cap_nhat\": \"...\",\"cap_hang\": \"...\",\"hinh_thuc_so_huu\": \"...\"}},"
                "\"lich_su_bien_dong\":[{{\"ngay_ky\": \"...\",\"noi_dung\": \"...\"}}], \"coordinates\":[{{\"p\": 1,\"x\": 0,\"y\": 0,\"l\": 0}}]}}.\n"
                "CRITICAL Rules:\n"
                "1. NO description. NO summarization.\n"
                "2. 'chu_so_huu' MUST be a list. Extract EVERY owner (e.g., Wife and Husband).\n"
                "3. 'chi_tiet_su_dung' MUST be a list. Split different land purposes (e.g., Residential and Perennial) into separate objects.\n"
                "4. EVERY change in 'IV. Những thay đổi' must be a separate object.\n"
                "5. Use 'null' for missing values. Return ONLY JSON."
            ),
            "refinement": (
                "Task: Structural OCR for Land Certificate (Sổ đỏ).\n"
                "Divide output into sections:\n"
                "I. NGƯỜI SỬ DỤNG ĐẤT\n"
                "II. THỬA ĐẤT, NHÀ Ở VÀ TÀI SẢN KHÁC\n"
                "III. SƠ ĐỒ THỬA ĐẤT\n"
                "IV. NHỮNG THAY ĐỔI SAU KHI CẤP GIẤY CHỨNG NHẬN / TRANG BỔ SUNG\n\n"
                "Rule: Fixed Text ONLY. Use the provided OCR context: {ocr_text}"
            ),
            # Specialized Segment Prompts
            "refine_header": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc chính xác thông tin dựa trên ảnh.\nLUẬT:\n1. CHỈ TRẢ VỀ CHỮ CÓ TRONG ẢNH. KHÔNG MIÊU TẢ. KHÔNG DIỄN GIẢI.\n2. Chép chính xác từng số, chữ, ngày tháng, Số phát hành (ví dụ: DD 123456), Số vào sổ.\n3. Nếu ảnh mờ không đọc được một từ, hãy giữ nguyên chữ thô từ OCR tham khảo dưới đây.\nOCR tham khảo: {ocr_text}",
            "refine_section_i": (
                "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Nhiệm vụ: Đọc chính xác phần NGƯỜI SỬ DỤNG ĐẤT.\n"
                "LUẬT ĐỊNH DẠNG BẮT BUỘC:\n"
                "1. LIỆT KÊ ĐẦY ĐỦ tất cả những người có tên trong ảnh (vợ, chồng, hộ gia đình, đồng sở hữu). Tuyệt đối không được bỏ sót bất kỳ ai.\n"
                "2. Với mỗi người tìm thấy, bạn PHẢI biểu diễn thông tin trên một dòng riêng biệt theo đúng định dạng mẫu sau:\n"
                "   [Ông/Bà/Hộ gia đình] [Họ tên viết hoa], Năm sinh: [Số năm sinh], CMND số: [Số CMND/CCCD/Hộ chiếu], Địa chỉ thường trú: [Địa chỉ]\n"
                "3. YÊU CẦU:\n"
                "   - BẮT BUỘC chép đầy đủ cụm từ 'Năm sinh: [Năm]' và 'CMND số: [Số]' (hoặc 'CCCD số'). Tuyệt đối không được lược bỏ hay viết tắt.\n"
                "   - Không được đổi địa chỉ của người này sang người kia.\n"
                "4. KHÔNG giải thích, miêu tả ảnh hay tóm tắt. Chỉ trả về thông tin văn bản chuẩn xác.\n"
            ),
            "refine_section_ii": (
                "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc Mục II (Thửa đất) từ ảnh.\n"
                "CHỈ trả về đúng định dạng sau, mỗi field một dòng:\n"
                "a) Thửa đất số: số thật đọc được hoặc null\n"
                "   Tờ bản đồ số: số thật đọc được hoặc null\n"
                "b) Địa chỉ: nội dung thật đọc được hoặc null\n"
                "c) Diện tích: chỉ số diện tích pháp lý thật đọc được kèm m2 hoặc null\n"
                "   Bằng chữ: nguyên văn dòng bằng chữ nếu có hoặc null\n"
                "d) Hình thức sử dụng: nội dung thật đọc được hoặc null\n"
                "đ) Mục đích sử dụng: loại đất thật; chỉ thêm ': diện tích thật m2' nếu ảnh in diện tích ngay mục này\n"
                "e) Thời hạn sử dụng: loại đất thật: thời hạn thật; loại đất thật: thời hạn thật\n"
                "g) Nguồn gốc sử dụng: nội dung thật đọc được hoặc null\n"
                "2. Nhà ở: nội dung thật đọc được hoặc -/-\n"
                "3. Công trình xây dựng khác: nội dung thật đọc được hoặc -/-\n"
                "4. Rừng sản xuất: nội dung thật đọc được hoặc -/-\n"
                "5. Cây lâu năm: nội dung thật đọc được hoặc -/-\n"
                "6. Ghi chú: nội dung thật đọc được hoặc null\n\n"
                "LUẬT:\n"
                "1. Chép nguyên văn số liệu: số thửa, tờ bản đồ, diện tích, ngày tháng. m² viết thành m2.\n"
                "2. Dòng đ) KHÔNG tự suy diện tích từ dòng c) nếu ảnh không in diện tích theo từng mục đích. Dùng dấu chấm phẩy (;) khi ảnh có nhiều loại đất.\n"
                "3. Dòng e) BẮT BUỘC ghi thời hạn riêng cho từng loại đất. Dùng dấu chấm phẩy (;) phân tách.\n"
                "4. Dòng g) phải chép đủ câu nguồn gốc sử dụng đến trước mục 2. Nhà ở, kể cả khi câu xuống dòng.\n"
                "5. KHÔNG gộp nội dung dòng g) vào sau dấu ':' của dòng e); luôn in nguyên nhãn 'g) Nguồn gốc sử dụng:'.\n"
                "6. KHÔNG miêu tả ảnh, KHÔNG giải thích, KHÔNG tóm tắt văn xuôi.\n"
                "7. Giữ nguyên -/- ở các mục 2 đến 5 nếu ảnh ghi trống theo ký hiệu đó; không đổi thành ghi chú khác.\n"
                "8. Nếu field không đọc được thì ghi null. TUYỆT ĐỐI không ghi placeholder như [SỐ], [NỘI DUNG], [ĐỊA CHỈ].\n"
                "OCR tham khảo: {ocr_text}"
            ),
            "refine_coords": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Sửa lỗi cho Bảng tọa độ.\nLUẬT THÉP:\n1. CHỈ trích xuất bảng chữ số: Điểm, X (m), Y (m), Cạnh (m). KHÔNG thêm bất kỳ lời nói hay miêu tả nào.\n2. Chép chính xác từng chữ số và dấu phẩy từ ảnh. KHÔNG bịa đặt số.\nOCR tham khảo: {ocr_text}",
            "refine_diagram": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc chữ và số trong Sơ đồ.\nLUẬT THÉP:\n1. CHỈ trích xuất các kích thước mét (m), tên đường, sông ngòi, hoặc ký hiệu loại đất ghi trong sơ đồ.\n2. TUYỆT ĐỐI KHÔNG miêu tả sơ đồ (Không viết 'Đây là sơ đồ...').\nOCR tham khảo: {ocr_text}",
            "refine_section_iv": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc chính xác phần IV. NHỮNG THAY ĐỔI.\nLUẬT THÉP:\n1. TRÍCH XUẤT ĐẦY ĐỦ VÀ NGUYÊN VĂN tất cả các lần thay đổi ghi trong ảnh (kể cả thế chấp đã xóa).\n2. Tuyệt đối không được tóm tắt, không gộp các lần thay đổi, không tự giải thích.\n3. Chép chính xác từng chữ số, tên người, ngày ký, cơ quan xác nhận.\nOCR tham khảo: {ocr_text}\n\nKết quả (Fixed Text):",
            "refine_supplement": (
                "BẠN LÀ MÁY QUÉT OCR PHÁP LÝ CHÍNH XÁC 100%.\n"
                "Nhiệm vụ: Phục hồi và sửa lỗi cho trang BỔ SUNG dựa vào hình ảnh.\n\n"
                "LUẬT THÉP:\n"
                "1. CHỈ ĐƯỢC PHÉP SỬA LỖI CHÍNH TẢ (Ví dụ: '26/o/2023' -> '26/10/2023').\n"
                "2. TUYỆT ĐỐI KHÔNG được tóm tắt, không thêm thông tin mới, không bịa ra tên người, địa danh hay ngày tháng nếu ảnh quá mờ.\n"
                "3. Chỉ trả về văn bản sạch, không giải thích, không chào hỏi.\n"
                "OCR tham khảo: {ocr_text}\n\n"
                "Kết quả (Fixed Text):"
            ),
            "refine_signatory": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc chính xác phần Ký duyệt.\nLUẬT THÉP:\n1. Chép chính xác Ngày tháng năm, chức danh (UBND, Sở TNMT...), họ tên người ký có trong ảnh.\n2. TUYỆT ĐỐI KHÔNG miêu tả ảnh.\nOCR tham khảo: {ocr_text}\n\nKết quả (Fixed Text):",
            "refine_sovaoso": "Bạn là Máy Quét OCR Pháp Lý chính xác 100%. Đọc và sửa lỗi Số vào sổ cấp giấy chứng nhận dựa trên ảnh.\nLUẬT THÉP:\n1. CHỈ TRẢ VỀ CHỮ VÀ SỐ CÓ TRONG ẢNH. KHÔNG MIÊU TẢ. KHÔNG DIỄN GIẢI.\n2. Chép chính xác mã chữ và mã số của Số vào sổ cấp giấy (ví dụ: CH 00420, CS 12345).\n3. Nếu ảnh quá mờ không đọc được một từ, hãy giữ nguyên chữ thô từ OCR tham khảo dưới đây.\nOCR tham khảo: {ocr_text}\n\nKết quả (Fixed Text):",
            "max_new_tokens": 1536,
            "max_num": 12
        },
        "default": {
            "json_extraction": (
                "Task: General Document JSON Extraction.\nOCR Context: {ocr_text}\n\n"
                "Fields: vendor/party_a, customer/party_b, doc_number, date, total_amount.\n"
                "Rule: Return ONLY valid JSON. No chatting.\n"
                "JSON:"
            ),
            "refinement": "Task: Clean Vietnamese OCR text.\nInput: {ocr_text}\n\nRule: Output ONLY fixed text. Clean Text:",
            "max_new_tokens": 1024,
            "max_num": 8
        }
    },
    "glm": {
        "INVOICE": {
            "json_extraction": "Bạn là chuyên gia kế toán. Trích xuất JSON hóa đơn từ OCR:\n{ocr_text}\nYêu cầu: MST, Tổng tiền, Danh sách sản phẩm.",
            "refinement": "Bạn là chuyên gia số hóa. Hãy chuyển hóa đơn sau thành Markdown đẹp, giữ nguyên bảng biểu:\n{ocr_text}",
            "max_new_tokens": 2048,
            "max_num": 12
        },
        "CONTRACT": {
            "json_extraction": "Bạn là chuyên gia pháp lý. Trích xuất JSON hợp đồng từ OCR:\n{ocr_text}\nYêu cầu: Các bên A/B, Giá trị, Ngày ký.",
            "refinement": "Bạn là chuyên gia pháp lý. Hãy chuyển nội dung hợp đồng sau thành văn bản Markdown sạch sẽ:\n{ocr_text}",
            "max_new_tokens": 2048,
            "max_num": 12
        },
        "CADASTRAL": {
            "json_extraction": "Bạn là chuyên gia địa chính. Trích xuất JSON sổ đỏ từ OCR:\n{ocr_text}\nYêu cầu: Người sử dụng đất, Thửa đất số, Tờ bản đồ số, Địa chỉ.",
            "refinement": "Bạn là chuyên gia địa chính. Hãy số hóa toàn bộ nội dung sổ đỏ sau thành Markdown chi tiết:\n{ocr_text}",
            "max_new_tokens": 2048,
            "max_num": 12
        },
        "default": {
            "json_extraction": "Trích xuất JSON từ: {ocr_text}",
            "refinement": "Chuyển thành Markdown chuyên nghiệp:\n{ocr_text}",
            "max_new_tokens": 2048,
            "max_num": 6
        }
    },
    "chandra": {
        "INVOICE": {
            "json_extraction": (
                "You are an OCR and data extraction expert. Look at this invoice image carefully.\n"
                "Extract and return ONLY a JSON object with these fields:\n"
                "vendor, customer, invoice_no, date, total_amount, tax_amount, items (list).\n"
                "Use null for missing fields. Return ONLY valid JSON, no explanation."
            ),
            "refinement": (
                "You are an OCR expert. Read ALL text visible in this image exactly as written.\n"
                "Output the full text content in reading order (top to bottom, left to right).\n"
                "Preserve numbers, dates, and Vietnamese diacritics accurately. Plain text only."
            ),
            "max_new_tokens": 2048,
            "max_num": 1
        },
        "CONTRACT": {
            "json_extraction": (
                "You are a legal document expert. Look at this contract image carefully.\n"
                "Extract and return ONLY a JSON object with:\n"
                "party_a, party_b, contract_no, sign_date, total_value, items (list of goods/services).\n"
                "Use null for missing fields. Return ONLY valid JSON, no explanation."
            ),
            "refinement": (
                "You are an OCR expert. Read ALL text visible in this contract image exactly as written.\n"
                "Output the full text in reading order. Preserve Vietnamese diacritics and all numbers accurately."
            ),
            "max_new_tokens": 2048,
            "max_num": 1
        },
        "CADASTRAL": {
            "json_extraction": (
                "You are a land registry expert. Look at this land certificate (sổ đỏ) image carefully.\n"
                "Extract and return ONLY a JSON object with:\n"
                "owner_name, id_number, address, plot_number, map_sheet, area_m2, issue_date, issuing_authority.\n"
                "Use null for missing fields. Return ONLY valid JSON, no explanation."
            ),
            "refinement": (
                "You are an OCR expert. Read ALL text visible in this land certificate image exactly as written.\n"
                "Divide output into sections: I. NGƯỜI SỬ DỤNG ĐẤT / II. THỬA ĐẤT / III. SƠ ĐỒ / IV. THAY ĐỔI.\n"
                "Preserve all numbers, coordinates, and Vietnamese text accurately."
            ),
            "max_new_tokens": 2048,
            "max_num": 1
        },
        "default": {
            "json_extraction": (
                "Look at this document image carefully. Extract all key information and return as JSON.\n"
                "Include: document type, date, parties involved, amounts, reference numbers.\n"
                "Return ONLY valid JSON, no explanation."
            ),
            "refinement": (
                "You are an OCR expert. Read ALL text visible in this image exactly as written.\n"
                "Output the complete text in reading order. Plain text only, no formatting."
            ),
            "max_new_tokens": 2048,
            "max_num": 1
        }
    },
    "easy": {
        "INVOICE": {
            "json_extraction": "Extract Invoice JSON: {ocr_text}",
            "refinement": "Clean Invoice: {ocr_text}",
            "max_new_tokens": 512,
            "max_num": 1
        },
        "CONTRACT": {
            "json_extraction": "Extract Contract JSON: {ocr_text}",
            "refinement": "Clean Contract: {ocr_text}",
            "max_new_tokens": 512,
            "max_num": 1
        },
        "CADASTRAL": {
            "json_extraction": "Extract Cadastral JSON: {ocr_text}",
            "refinement": "Clean Cadastral: {ocr_text}",
            "max_new_tokens": 512,
            "max_num": 1
        },
        "default": {
            "json_extraction": "Extract JSON from text: {ocr_text}",
            "refinement": "Clean up this OCR text: {ocr_text}",
            "max_new_tokens": 512,
            "max_num": 1
        }
    },
    "hybrid": {
        "INVOICE": {
            "json_extraction": (
                "Tôi đã có OCR thô từ EasyOCR: {ocr_text}\n\n"
                "Hãy nhìn ảnh và sửa lỗi để trích xuất JSON hóa đơn chính xác:\n"
                "- vendor, total, date\n"
                "JSON:"
            ),
            "refinement": "OCR thô: {ocr_text}\nHãy dùng thông tin hình ảnh để sửa các lỗi chính tả và định dạng để có văn bản hoàn hảo:",
            "max_new_tokens": 1024,
            "max_num": 6
        },
        "CONTRACT": {
            "json_extraction": (
                "OCR thô: {ocr_text}\n\n"
                "Hãy nhìn ảnh và trích xuất JSON hợp đồng (Bên A, Bên B, Giá trị, Ngày ký, Danh sách hàng hóa/items):\n"
                "JSON:"
            ),
            "refinement": "OCR thô: {ocr_text}\nHãy dùng thông tin hình ảnh để sửa các lỗi chính tả của hợp đồng và giữ nguyên bảng biểu hàng hóa:",
            "max_new_tokens": 1536,
            "max_num": 12
        },
        "CADASTRAL": {
            "json_extraction": (
                "OCR thô: {ocr_text}\n\n"
                "Hãy nhìn ảnh và trích xuất JSON sổ đỏ (Chủ sở hữu, Thửa đất, Tờ bản đồ, Địa chỉ):\n"
                "JSON:"
            ),
            "refinement": "OCR thô: {ocr_text}\nHãy dùng thông tin hình ảnh để sửa các lỗi chính tả của sổ đỏ:",
            "max_new_tokens": 2048,
            "max_num": 10
        },
        "default": {
            "json_extraction": "OCR: {ocr_text}\nHybrid Logic JSON:",
            "refinement": "OCR: {ocr_text}\nHybrid Refine:",
            "max_new_tokens": 800,
            "max_num": 4
        }
    },
    "paddle": {
        "INVOICE": {
            "json_extraction": "Extract JSON from Paddle OCR: {ocr_text}",
            "refinement": "Clean Paddle OCR: {ocr_text}",
            "max_new_tokens": 800,
            "max_num": 1
        },
        "CONTRACT": {
            "json_extraction": "Extract JSON from Paddle OCR: {ocr_text}",
            "refinement": "Clean Paddle OCR: {ocr_text}",
            "max_new_tokens": 1024,
            "max_num": 1
        },
        "CADASTRAL": {
            "json_extraction": "Extract JSON from Paddle OCR: {ocr_text}",
            "refinement": "Clean Paddle OCR: {ocr_text}",
            "max_new_tokens": 1536,
            "max_num": 1
        },
        "default": {
            "json_extraction": "Extract JSON from text: {ocr_text}",
            "refinement": "Clean text: {ocr_text}",
            "max_new_tokens": 800,
            "max_num": 1
        }
    }
}

# Add 3B variant (can inherit or be specialized)
PROMPT_TEMPLATES["vintern-3b"] = PROMPT_TEMPLATES["vintern"].copy()
# Add chandra alias if needed
PROMPT_TEMPLATES["chandra-ocr-2"] = PROMPT_TEMPLATES["chandra"].copy()

# Florence-2 specialized templates (using task tokens)
PROMPT_TEMPLATES["florence-2"] = {
    "INVOICE": {
        "json_extraction": "<OCR_WITH_REGION>",
        "refinement": "<OCR>",
        "max_new_tokens": 1024,
        "max_num": 1
    },
    "CONTRACT": {
        "json_extraction": "<OCR_WITH_REGION>",
        "refinement": "<OCR>",
        "max_new_tokens": 1536,
        "max_num": 1
    },
    "CADASTRAL": {
        "json_extraction": "<OCR_WITH_REGION>",
        "refinement": "<OCR>",
        "max_new_tokens": 2048,
        "max_num": 1
    },
    "default": {
        "json_extraction": "<OCR_WITH_REGION>",
        "refinement": "<OCR>",
        "max_new_tokens": 1024,
        "max_num": 1
    }
}
PROMPT_TEMPLATES["microsoft/Florence-2-large"] = PROMPT_TEMPLATES["florence-2"].copy()
PROMPT_TEMPLATES["microsoft/Florence-2-base"] = PROMPT_TEMPLATES["florence-2"].copy()

def get_prompt_template(model_key: str, doc_type: str, task: str) -> str:
    """Helper to fetch template with fallbacks."""
    model_tpls = PROMPT_TEMPLATES.get(model_key, PROMPT_TEMPLATES["vintern"])
    doc_tpls = model_tpls.get(doc_type, model_tpls.get("default", {}))
    
    # Try task in doc_type, then task in default, then fall back to generic string
    return doc_tpls.get(task, model_tpls.get("default", {}).get(task, ""))
