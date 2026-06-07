# -*- coding: utf-8 -*-
import json
from pathlib import Path


BASE = Path("ai_service/data/ground_truth/redbook")
AUTH = "CHI NHÁNH VĂN PHÒNG ĐĂNG KÝ ĐẤT ĐAI SỐ 7"


CORRECTIONS = {
    "CN_737_CD.json": {
        "gcn": {"so_phat_hanh": "AA 00595196", "so_vao_so_cap": "CN 737", "ngay_ky_cap": "19/08/2025", "co_quan_cap": AUTH},
        "owners": [{"ho_ten": "VŨ THỊ HÀ", "nam_sinh": None, "cmnd_so": "031172005782", "dia_chi_thuong_tru": None}],
        "land": {
            "thua_dat_so": "500",
            "to_ban_do_so": "241",
            "dia_chi": "Thôn Đông Ngũ, xã Đông Ngũ, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "79 m2",
            "hinh_thuc_su_dung": "Sử dụng riêng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "79 m2", "thoi_han": "Lâu dài"}],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_738_739_740_TN.json": {
        "gcn": {"so_phat_hanh": "AA 00595372", "so_vao_so_cap": "CN 738", "ngay_ky_cap": "11/08/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "NGUYỄN XUÂN HỢP", "nam_sinh": None, "cmnd_so": "031076000660", "dia_chi_thuong_tru": None},
            {"ho_ten": "LOAN THỊ LÝ", "nam_sinh": None, "cmnd_so": "022181003246", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "118",
            "to_ban_do_so": "53",
            "dia_chi": "Thôn Hà Dong Bắc, xã Hải Lạng, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "154,6 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [
                {"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "110 m2", "thoi_han": "Lâu dài"},
                {"muc_dich": "Đất trồng cây lâu năm (CLN)", "dien_tich": "44,6 m2", "thoi_han": "Đến ngày 18/07/2069"},
            ],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_741_742_TN.json": {
        "gcn": {"so_phat_hanh": "AA 00595303", "so_vao_so_cap": "CN 741", "ngay_ky_cap": "15/08/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "LÊ VĂN CƯỜNG", "nam_sinh": None, "cmnd_so": "022068001602", "dia_chi_thuong_tru": None},
            {"ho_ten": "HÀ NGỌC HỒI", "nam_sinh": None, "cmnd_so": "022171001295", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "151",
            "to_ban_do_so": "339",
            "dia_chi": "Thôn Thác Bưởi 1, xã Tiên Yên, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "219,5 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "219,5 m2", "thoi_han": "Lâu dài"}],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_743_CD.json": {
        "gcn": {"so_phat_hanh": "AA 00595306", "so_vao_so_cap": "CN 743", "ngay_ky_cap": "15/08/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "PHẠM VĂN MẠNH", "nam_sinh": None, "cmnd_so": "031061005814", "dia_chi_thuong_tru": None},
            {"ho_ten": "PHẠM THỊ MÃO", "nam_sinh": None, "cmnd_so": "031163007967", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "520",
            "to_ban_do_so": "250",
            "dia_chi": "Thôn Đông Ngũ, xã Đông Ngũ, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "2651,9 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [
                {"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "400 m2", "thoi_han": "Lâu dài"},
                {"muc_dich": "Đất trồng cây lâu năm (CLN)", "dien_tich": "2251,9 m2", "thoi_han": "Đến ngày 01/07/2064"},
            ],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_745_746_TN.json": {
        "gcn": {"so_phat_hanh": "AA 00595286", "so_vao_so_cap": "CN 745", "ngay_ky_cap": "13/08/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "LÝ VĂN NAM", "nam_sinh": None, "cmnd_so": "020080000911", "dia_chi_thuong_tru": None},
            {"ho_ten": "LƯU THỊ MÚI", "nam_sinh": None, "cmnd_so": "022186007213", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "25",
            "to_ban_do_so": "34",
            "dia_chi": "Thôn Bình Minh, xã Hải Lạng, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "5087,6 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất nuôi trồng thủy sản (NTS)", "dien_tich": "5087,6 m2", "thoi_han": "Đến ngày 01/01/2042"}],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_749_750_TN.json": {
        "gcn": {"so_phat_hanh": "AA 00595259", "so_vao_so_cap": "CN 749", "ngay_ky_cap": "20/08/2025", "co_quan_cap": AUTH},
        "owners": [{"ho_ten": "HOÀNG THỊ THỦY", "nam_sinh": None, "cmnd_so": "022185006200", "dia_chi_thuong_tru": None}],
        "land": {
            "thua_dat_so": "934",
            "to_ban_do_so": "283",
            "dia_chi": "Thôn Đồng Nam, xã Đông Ngũ, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "118,8 m2",
            "hinh_thuc_su_dung": "Sử dụng riêng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "118,8 m2", "thoi_han": "Lâu dài"}],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_761_ST.json": {
        "gcn": {"so_phat_hanh": "AA 00595274", "so_vao_so_cap": "CN 761", "ngay_ky_cap": "19/08/2025", "co_quan_cap": AUTH},
        "owners": [{"ho_ten": "NGUYỄN THỊ TRÍ", "nam_sinh": None, "cmnd_so": "022136000389", "dia_chi_thuong_tru": None}],
        "land": {
            "thua_dat_so": "484",
            "to_ban_do_so": "251",
            "dia_chi": "Thôn Đông Thắng, xã Đông Ngũ, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "535,5 m2",
            "hinh_thuc_su_dung": "Sử dụng riêng",
            "chi_tiet_su_dung": [
                {"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "400 m2", "thoi_han": "Lâu dài"},
                {"muc_dich": "Đất trồng cây lâu năm (CLN)", "dien_tich": "135,5 m2", "thoi_han": "Đến ngày 01/07/2064"},
            ],
        },
        "house": {"loai_nha": "Nhà ở độc lập", "dien_tich_san_cu": "63,3 m2", "hinh_thuc_so_huu": "Sở hữu riêng"},
    },
    "CN_768_769_TN.json": {
        "gcn": {"so_phat_hanh": "AA 00595270", "so_vao_so_cap": "CN 768", "ngay_ky_cap": "26/08/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "ĐỖ THANH DIỆN", "nam_sinh": None, "cmnd_so": "024059770533", "dia_chi_thuong_tru": None},
            {"ho_ten": "NGUYỄN THỊ MINH", "nam_sinh": None, "cmnd_so": "031163007936", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "861",
            "to_ban_do_so": "403",
            "dia_chi": "Thôn Hội Phố, xã Đông Ngũ, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "430,4 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [
                {"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "200 m2", "thoi_han": "Lâu dài"},
                {"muc_dich": "Đất trồng cây lâu năm (CLN)", "dien_tich": "230,4 m2", "thoi_han": "Đến ngày 01/07/2064"},
            ],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_780_781_TN_CN.json": {
        "gcn": {"so_phat_hanh": "AA 00595427", "so_vao_so_cap": "CN 780", "ngay_ky_cap": "25/07/2025", "co_quan_cap": AUTH},
        "owners": [
            {"ho_ten": "TĂNG VĂN HOÀNG", "nam_sinh": None, "cmnd_so": "031077006256", "dia_chi_thuong_tru": None},
            {"ho_ten": "HOÀNG THỊ PHÙNG", "nam_sinh": None, "cmnd_so": "022177001479", "dia_chi_thuong_tru": None},
        ],
        "land": {
            "thua_dat_so": "43",
            "to_ban_do_so": "59",
            "dia_chi": "Thôn Hà Dong Nam, xã Hải Lạng, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "155,83 m2",
            "hinh_thuc_su_dung": "Sử dụng chung của vợ và chồng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "155,83 m2", "thoi_han": "Lâu dài"}],
        },
        "house": {"loai_nha": "-/-"},
    },
    "CN_784_TA.json": {
        "gcn": {"so_phat_hanh": "AA 00595206", "so_vao_so_cap": "CN 784", "ngay_ky_cap": "21/08/2025", "co_quan_cap": AUTH},
        "owners": [{"ho_ten": "LÊ VĂN DUY", "nam_sinh": None, "cmnd_so": "022089004006", "dia_chi_thuong_tru": None}],
        "land": {
            "thua_dat_so": "768",
            "to_ban_do_so": "351",
            "dia_chi": "Thôn Đồng Châu, xã Tiên Yên, tỉnh Quảng Ninh",
            "dien_tich_phap_ly": "72,7 m2",
            "hinh_thuc_su_dung": "Sử dụng riêng",
            "chi_tiet_su_dung": [{"muc_dich": "Đất ở tại nông thôn (ONT)", "dien_tich": "72,7 m2", "thoi_han": "Lâu dài"}],
        },
        "house": {"loai_nha": "-/-"},
    },
}


def apply() -> None:
    for filename, correction in CORRECTIONS.items():
        path = BASE / filename
        data = json.loads(path.read_text(encoding="utf-8"))
        gt = data["ground_truth"]
        gt["thong_tin_gcn"].update(correction["gcn"])
        gt["chu_so_huu"] = correction["owners"]
        gt["thua_dat"].update(correction["land"])
        gt["nha_o"].update(correction["house"])
        data["label_status"] = "manual_checked_draft"
        data["label_source"] = "visual_check_pdf_pages"
        data["_review"]["required"] = True
        data["_review"]["notes"] = "Manually checked against rendered PDF page image for core fields. Review remaining non-core fields if needed."
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    index_path = BASE / "index.json"
    index = json.loads(index_path.read_text(encoding="utf-8"))
    for sample in index.get("samples", []):
        sample["label_status"] = "manual_checked_draft"
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    apply()
    print(f"updated {len(CORRECTIONS)} files")
