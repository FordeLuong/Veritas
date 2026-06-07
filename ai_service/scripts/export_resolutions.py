import sys, os
from pymongo import MongoClient

# --- THỦ THUẬT ĐỂ TƯƠNG THÍCH BẢN CŨ ---
# Nếu bản trong venv quá cũ, chúng ta mượn tạm cấu trúc mapping từ bản global của bạn (nếu có)
GLOBAL_SITE_PACKAGES = r"C:\Users\vandu\AppData\Roaming\Python\Python313\site-packages"
if GLOBAL_SITE_PACKAGES not in sys.path:
    sys.path.append(GLOBAL_SITE_PACKAGES)

try:
    from vietnam_provinces import Ward as NewWard, Province as NewProvince
    # Thử import trực tiếp bảng mapping từ file bí mật của thư viện
    from vietnam_provinces._ward_conversion_2025 import OLD_TO_NEW as WARD_MAPPING
except ImportError:
    print("Error: Thư viện vietnam-provinces bản mới nhất không tìm thấy.")
    print("Mẹo: Mình sẽ thử dùng bản cũ nhưng bạn nên dùng bản Python 3.12+ để có Nghị quyết chuẩn nhất.")
    sys.exit(1)

# --- CONFIGURATION ---
MONGO_URI = "mongodb://localhost:27017/"
DB_NAME = "administrative_db"
COL_MAPPING = "resolution_mappings"

def export_to_mongodb():
    client = MongoClient(MONGO_URI)
    db = client[DB_NAME]
    col = db[COL_MAPPING]

    col.delete_many({})
    print(f"[*] Đang trích xuất dữ liệu Nghị quyết 2025 từ thư viện (Version: {getattr(sys.modules['vietnam_provinces'], '__version__', 'Unknown')})...")

    entries = []

    # 1. Trích xuất mapping Xã (Dùng bảng WARD_MAPPING chúng ta vừa import được)
    for old_code, entry in WARD_MAPPING.items():
        mapping_item = {
            "type": "ward",
            "old_code": old_code,
            "new_units": [
                {"code": nw.code, "province_code": nw.province_code} for nw in entry.new_wards
            ]
        }
        entries.append(mapping_item)

    # Insert vào MongoDB
    if entries:
        col.insert_many(entries)
        print(f"[!] Thành công! Đã nhập {len(entries)} quy tắc Nghị quyết vào bảng '{COL_MAPPING}'.")
    else:
        print("[!] Không tìm thấy quy tắc Nghị quyết nào để xuất.")

    col.create_index([("old_code", 1), ("type", 1)])

if __name__ == "__main__":
    export_to_mongodb()
