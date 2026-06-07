# ==============================================================================
# 0. FIELD KEYWORD ANCHORS (for Smart Cropping)
# ==============================================================================

FIELD_KEYWORDS = {
    "invoice_number": ["số hóa đơn", "số hd", "invoice no", "invoice number", "ký hiệu", "serial"],
    "date": ["ngày", "date", "tháng", "năm"],
    "vendor": ["đơn vị bán", "người bán", "seller", "vendor", "nhà cung cấp", "công ty"],
    "tax_code": ["mã số thuế", "mst", "tax code"],
    "vat_rate": ["thuế suất", "vat rate", "tax rate"],
    "vat_amount": ["tiền thuế", "vat amount"],
    "total_amount": ["tổng cộng tiền", "tổng tiền", "grand total", "total amount", "thành tiền"],
    "contract_number": ["số hợp đồng", "số hđ", "contract no", "contract number"],
    "party_a": ["bên a", "party a", "bên bán"],
    "party_b": ["bên b", "party b", "bên mua"],
    "duration": ["thời hạn", "duration", "hiệu lực", "effective"],
    "contract_value": ["tổng giá trị", "giá trị hợp đồng", "contract value", "total value"],
    "subtotal": ["cộng tiền hàng", "tiền hàng chưa thuế", "subtotal", "cộng thành tiền"],
    "amount_in_words": ["bằng chữ", "số tiền bằng chữ", "in words"],
    "parcel_number": ["thửa đất số", "thửa đất", "số thửa"],
    "map_sheet_number": ["tờ bản đồ số", "tờ bản đồ"],
    "parcel_address": ["địa chỉ thửa đất", "địa chỉ"],
    "owner_name": ["ông", "bà", "người sử dụng đất", "chủ sở hữu"],
}

# ==============================================================================
# 1. CLASSIFICATION LOGIC KEYWORDS
# ==============================================================================

INVOICE_KEYWORDS = [
    "hóa đơn", "hoá đơn", "invoice", "hóa đơn gtgt", "hóa đơn giá trị gia tăng",
    "mã số thuế", "mst", "tax code", "tiền thuế", "vat", "thuế suất",
    "tổng cộng tiền thanh toán", "tổng tiền", "thành tiền", "đơn giá",
    "số hóa đơn", "invoice number", "ký hiệu", "serial",
]

CONTRACT_KEYWORDS = [
    "hợp đồng", "contract", "agreement", "bên a", "bên b", "party a", "party b",
    "điều khoản", "clause", "terms", "hiệu lực", "effective date",
    "thời hạn", "duration", "ký kết", "signed", "cam kết", "obligation",
    "phạt vi phạm", "penalty", "thanh lý", "liquidation",
    "giấy ủy quyền", "power of attorney", "hợp đồng mua bán", "điều 1", "bên bán", "bên mua",
    "hợp đồng mua bán hàng hóa", "đại diện bên a", "đại diện bên b", "cộng hòa xã hội chủ nghĩa việt nam",
]

RECEIPT_KEYWORDS = [
    "biên lai", "receipt", "phiếu thu", "phiếu chi", "payment receipt",
    "xác nhận thanh toán", "payment confirmation", "tiền mặt", "cash",
    "chuyển khoản", "bank transfer",
]

ID_KEYWORDS = [
    "căn cước công dân", "cccd", "cmnd", "chứng minh nhân dân",
    "identity card", "id card", "passport", "hộ chiếu",
    "giấy phép lái xe", "driver license", "ngày sinh", "date of birth",
    "quê quán", "place of origin", "thường trú", "permanent address",
]

REPORT_KEYWORDS = [
    "báo cáo", "report", "tổng kết", "summary", "kết quả", "result",
    "thống kê", "statistics", "phân tích", "analysis", "đánh giá", "assessment",
]

FORM_KEYWORDS = [
    "đơn xin", "application", "mẫu đơn", "form", "tờ khai", "declaration",
    "đăng ký", "registration", "phiếu đề nghị", "request form",
]

CADASTRAL_KEYWORDS = [
    "giấy chứng nhận", "quyền sử dụng đất", "nhà ở", "tài sản khác gắn liền với đất",
    "số thửa", "thửa đất số", "tờ bản đồ số", "diện tích", "hình thức sử dụng",
    "mục đích sử dụng", "thời hạn sử dụng", "nguồn gốc sử dụng", "sổ đỏ", "sổ hồng",
    "sơ đồ thửa đất", "chủ sở hữu", "địa chỉ thửa đất", "diện tích xây dựng",
    "diện tích sàn", "cấp (hạng) nhà ở", "số phát hành", "số vào sổ cấp",
]
