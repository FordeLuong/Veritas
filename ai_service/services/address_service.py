import re
import logging
import httpx
from typing import Dict, Any, List, Optional
from ai_service.core.config import settings

logger = logging.getLogger(__name__)
DEFAULT_ADDRESS_API_URL = "https://vn-ward-migration.vercel.app/api"

VN_PROVINCES = [
    "An Giang", "Bà Rịa - Vũng Tàu", "Bắc Giang", "Bắc Kạn", "Bạc Liêu", "Bắc Ninh", "Bến Tre", "Bình Định",
    "Bình Dương", "Bình Phước", "Bình Thuận", "Cà Mau", "Cần Thơ", "Cao Bằng", "Đà Nẵng", "Đắk Lắk", 
    "Đắk Nông", "Điện Biên", "Đồng Nai", "Đồng Tháp", "Gia Lai", "Hà Giang", "Hà Nam", "Hà Nội", 
    "Hà Tĩnh", "Hải Dương", "Hải Phòng", "Hậu Giang", "Hòa Bình", "Hưng Yên", "Khánh Hòa", "Kiên Giang",
    "Kon Tum", "Lai Châu", "Lâm Đồng", "Lạng Sơn", "Lào Cai", "Long An", "Nam Định", "Nghệ An", "Ninh Bình",
    "Ninh Thuận", "Phú Thọ", "Phú Yên", "Quảng Bình", "Quảng Nam", "Quảng Ngãi", "Quảng Ninh", "Quảng Trị",
    "Sóc Trăng", "Sơn La", "Tây Ninh", "Thái Bình", "Thái Nguyên", "Thanh Hóa", "Thừa Thiên Huế", "Tiền Giang",
    "TP. Hồ Chí Minh", "TP.HCM", "TP HCM", "Thành phố Hồ Chí Minh", "Trà Vinh", "Tuyên Quang", "Vĩnh Long", 
    "Vĩnh Phúc", "Yên Bái"
]

class AddressService:
    def __init__(self):
        configured_url = (settings.ADDRESS_API_URL or "").strip()
        configured_key = (settings.ADDRESS_API_KEY or "").strip() or None

        if configured_url and not re.match(r"^https?://", configured_url, re.I):
            logger.warning(
                "ADDRESS_API_URL does not look like a URL; treating it as misplaced API key and falling back to default API URL."
            )
            if not configured_key:
                configured_key = configured_url
            configured_url = DEFAULT_ADDRESS_API_URL

        self.api_url = (configured_url or DEFAULT_ADDRESS_API_URL).rstrip("/")
        self.api_key = configured_key

    def _extract_converted_address(self, payload: Any) -> str:
        if payload is None:
            return ""

        if isinstance(payload, str):
            return payload.strip()

        if isinstance(payload, list):
            for item in payload:
                converted = self._extract_converted_address(item)
                if converted:
                    return converted
            return ""

        if not isinstance(payload, dict):
            return str(payload).strip()

        for key in ["converted_address", "address", "name", "result", "new_address", "normalized_address"]:
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()

        new_data = payload.get("new")
        if isinstance(new_data, dict):
            parts = []
            prefix = str(payload.get("prefix", "") or "").strip()
            w = str(new_data.get("w", "") or "").strip()
            d = str(new_data.get("d", "") or "").strip()
            p = str(new_data.get("p", "") or "").strip()

            if prefix:
                parts.append(prefix)
            if w and w.upper() != "N/A":
                parts.append(w)
            if d and d.upper() != "N/A":
                parts.append(d)
            if p and p.upper() != "N/A":
                parts.append(p)

            converted = ", ".join(parts).strip(" ,")
            if converted:
                return converted

        for key in ["data", "payload", "item"]:
            nested = payload.get(key)
            converted = self._extract_converted_address(nested)
            if converted:
                return converted

        return ""

    async def normalize_address(self, address: str, doc_type: str = "OTHER") -> Dict[str, Any]:
        """
        Normalize and convert an old address string to its modern counterpart using an external API.
        Specifically handles the post-2025 consolidation (3 parts -> 2 parts).
        """
        if not address:
            return {"status": "error", "message": "Empty address"}

        original = address.strip()
        
        # Pre-process: Expand common abbreviations to help the migration API
        cleaned = original
        cleaned = re.sub(r"\s*\.\s*", ", ", cleaned)
        cleaned = re.sub(r"\s*,\s*", ", ", cleaned)
        cleaned = re.sub(r"(,\s*){2,}", ", ", cleaned)
        cleaned = re.sub(r"\bTp\.?HCM\b", "Thành phố Hồ Chí Minh", cleaned, flags=re.I)
        cleaned = re.sub(r"\bQ\.(\d+)\b", r"Quận \1", cleaned, flags=re.I)
        cleaned = re.sub(r"\bP\.(\d+)\b", r"Phường \1", cleaned, flags=re.I)
        cleaned = cleaned.strip(" ,.")
        
        # If it's a cadastral document, we use the migration API
        if doc_type != "CADASTRAL" and "địa chính" not in doc_type.lower():
            return {
                "status": "skipped",
                "original_address": original,
                "converted_address": original,
                "reason": "Not a cadastral document"
            }

        try:
            async with httpx.AsyncClient(timeout=10.0) as client:
                headers = {"x-api-key": self.api_key} if self.api_key else {}
                # Use cleaned address for better API matching
                params = {"a": cleaned}
                
                logger.info(f"[Address API] Migrating: {cleaned}")
                response = await client.get(self.api_url, headers=headers, params=params)
                
                if response.status_code != 200:
                    logger.error(f"Address API Error ({response.status_code}): {response.text}")
                    return {
                        "status": "error",
                        "original_address": original,
                        "converted_address": original,
                        "error": f"API {response.status_code}"
                    }
                
                try:
                    data = response.json()
                except ValueError:
                    data = response.text

                converted = self._extract_converted_address(data)
                if not converted:
                    converted = original
                
                logger.info(f"Address Migration: '{original}' -> '{converted}'")
                
                return {
                    "status": "success" if converted != original else "no_match",
                    "original_address": original,
                    "converted_address": converted,
                    "raw_api_response": data,
                    "is_consolidated": converted != original
                }

        except Exception as e:
            logger.error(f"Address Normalization Failed: {e}")
            return {
                "status": "error",
                "original_address": original,
                "converted_address": original,
                "error": str(e)
            }

    async def ai_refine_address(self, address: str) -> str:
        """Placeholder for AI-based address refinement."""
        return address

    def extract_vietnamese_address(self, text: str) -> Optional[str]:
        """
        Identify and extract a clean Vietnamese address from a noisy text blob.
        Uses administrative markers and province anchors.
        """
        if not text:
            return None

        # 1. Định nghĩa các "điểm dừng" (Stop words) thường gặp trong Sổ đỏ
        stop_keywords = [
            r"Diện\s*tích", r"Hình\s*thức", r"Mục\s*đích", r"Nguồn\s*gốc",
            r"Thời\s*hạn", r"Sơ\s*đồ", r"Thế\s*chấp", r"Ngân\s*hàng",
            r"Hợp\s*đồng", r"Phòng\s*Công\s*chứng", r"Số\s*phát\s*hành",
            r"Giấy\s*chứng\s*nhận", r"IV\.", r"Những\s*thay\s*đổi",
            r"Xác\s*nhận\s*của\s*cơ\s*quan"
        ]

        # 2. Làm sạch text cơ bản (Normalize spacing)
        clean_text = re.sub(r'\s+', ' ', text).strip()

        # 3. Tìm vị trí kết thúc địa chỉ dựa trên Tỉnh/Thành phố
        # Chúng ta tìm Tỉnh/Thành phố xuất hiện sơm nhất sau cụm từ bắt đầu địa chỉ
        end_pos = len(clean_text)
        
        # Tìm các tỉnh thành trong text
        province_matches = []
        for province in VN_PROVINCES:
            # Case-insensitive search for province names
            for m in re.finditer(re.escape(province), clean_text, re.IGNORECASE):
                province_matches.append(m.end())
        
        if province_matches:
            # Lấy vị trí kết thúc của tỉnh thành xuất hiện đầu tiên 
            # (nhưng phải đảm bảo nó không phải là rác ở đầu chuỗi)
            # Thường địa chỉ sẽ có ít nhất 10 ký tự trước tỉnh thành
            valid_ends = [pos for pos in province_matches if pos > 5]
            if valid_ends:
                end_pos = min(valid_ends)

        # 4. Kiểm tra các stop keywords để cắt ngắn hơn nếu cần
        for kw in stop_keywords:
            m = re.search(kw, clean_text, re.IGNORECASE)
            if m and m.start() < end_pos:
                # Nếu từ khóa dừng xuất hiện trước Tỉnh thành, ta lấy vị trí đó
                end_pos = m.start()

        extracted = clean_text[:end_pos].strip()
        
        # Làm sạch các ký tự rác ở cuối (dấu phẩy, dấu chấm, gạch ngang)
        extracted = re.sub(r'[\s,.:;_\-]+$', '', extracted).strip()
        
        # Validation tối thiểu: Địa chỉ nên có ít nhất 2 dấu phẩy 
        # (Số nhà, Phường, Quận...) hoặc chứa các từ khóa hành chính
        admin_tokens = ["phường", "quận", "huyện", "thị xã", "thành phố", "tỉnh", "p.", "q.", "tp"]
        has_admin = any(token in extracted.lower() for token in admin_tokens)
        
        if len(extracted) > 5 and (has_admin or extracted.count(',') >= 1):
            return extracted
            
        return None

# Global instance
_address_service = None

def get_address_service():
    global _address_service
    if _address_service is None:
        _address_service = AddressService()
    return _address_service
