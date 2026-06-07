# Vietnamese Historical Administrative Mapping
# This file contains mappings for provinces, districts, and cities that have changed names or merged.

HISTORICAL_PROVINCE_MAP = {
    "Hà Tây": "Hà Nội",
    "Sông Bé": "Bình Dương",  # Can be Bình Phước, but Bình Dương is more common for business
    "Vĩnh Phú": "Vĩnh Phúc",  # Could also be Phú Thọ
    "Hà Bắc": "Bắc Ninh",    # Could also be Bắc Giang
    "Hải Hưng": "Hải Dương",  # Could also be Hưng Yên
    "Minh Hải": "Cà Mau",     # Could also be Bạc Liêu
    "Nghĩa Bình": "Bình Định", # Could also be Quảng Ngãi
    "Quảng Nam - Đà Nẵng": "Đà Nẵng",
    "Phú Khánh": "Khánh Hòa", # Could also be Phú Yên
    "Thuận Hải": "Bình Thuận", # Could also be Ninh Thuận
    "Hậu Giang": "Hậu Giang",  # Formerly Cần Thơ + Hậu Giang
    "Cần Thơ": "Thành phố Cần Thơ",
}

HISTORICAL_DISTRICT_MAP = {
    # Hà Nội
    "Từ Liêm": "Nam Từ Liêm", # Or Bắc Từ Liêm
    "Mê Linh": "Thành phố Hà Nội", # Moved from Vĩnh Phúc to Hà Nội
    # HCM
    "Quận 2": "Thành phố Thủ Đức",
    "Quận 9": "Thành phố Thủ Đức",
    "Quận Thủ Đức": "Thành phố Thủ Đức",
    # Others
    "Long Đất": "Long Điền", # Or Đất Đỏ
}

# Mapping common old unit names to new ones if applicable
UNIT_REPLACEMENTS = {
    "Xã ": "Phường ", # Common urbanization
    "Thị trấn ": "Phường ",
}

# Abbreviations often found on old documents
ADDRESS_ABBREVIATIONS = {
    "TP.": "Thành phố",
    "T.": "Tỉnh",
    "H.": "Huyện",
    "Q.": "Quận",
    "P.": "Phường",
    "X.": "Xã",
    "TT.": "Thị trấn",
}
