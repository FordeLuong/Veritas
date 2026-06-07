import os
import sys

# Add project root to sys.path
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from ai_service.services.vector_db_service import get_vector_db
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def seed_comprehensive_data():
    vdb = get_vector_db()
    
    # Major Historical Transitions in Vietnam Administrative Geography
    units = [
        # --- PROVINCE MERGERS & SPLITS ---
        
        # The 2008 Merger (64 -> 63 provinces)
        {"name": "Hà Tây", "level": "PROVINCE", "successor": "Hà Nội", "is_current": False},
        
        # The 1996-1997 Big Splits
        {"name": "Sông Bé", "level": "PROVINCE", "successor": "Bình Dương", "is_current": False}, # Split into Bình Dương & Bình Phước
        {"name": "Hà Bắc", "level": "PROVINCE", "successor": "Bắc Ninh", "is_current": False},  # Split into Bắc Ninh & Bắc Giang
        {"name": "Vĩnh Phú", "level": "PROVINCE", "successor": "Vĩnh Phúc", "is_current": False}, # Split into Vĩnh Phúc & Phú Thọ
        {"name": "Hải Hưng", "level": "PROVINCE", "successor": "Hải Dương", "is_current": False}, # Split into Hải Dương & Hưng Yên
        {"name": "Bắc Thái", "level": "PROVINCE", "successor": "Thái Nguyên", "is_current": False}, # Split into Thái Nguyên & Bắc Kạn
        {"name": "Minh Hải", "level": "PROVINCE", "successor": "Cà Mau", "is_current": False},   # Split into Cà Mau & Bạc Liêu
        {"name": "Quảng Nam - Đà Nẵng", "level": "PROVINCE", "successor": "Đà Nẵng", "is_current": False}, 
        
        # The 1989-1991 Splits
        {"name": "Cửu Long", "level": "PROVINCE", "successor": "Vĩnh Long", "is_current": False}, # Split into Vĩnh Long & Trà Vinh
        {"name": "Nghĩa Bình", "level": "PROVINCE", "successor": "Bình Định", "is_current": False}, # Split into Bình Định & Quảng Ngãi
        {"name": "Phú Khánh", "level": "PROVINCE", "successor": "Khánh Hòa", "is_current": False}, # Split into Khánh Hòa & Phú Yên
        {"name": "Thuận Hải", "level": "PROVINCE", "successor": "Bình Thuận", "is_current": False}, # Split into Bình Thuận & Ninh Thuận
        {"name": "Hậu Giang", "level": "PROVINCE", "successor": "Cần Thơ", "is_current": False}, # Old Hậu Giang (1976-1991)
        
        # The 2004 Cần Thơ Split
        {"name": "Cần Thơ", "level": "PROVINCE", "successor": "Thành phố Cần Thơ", "is_current": False}, # Old Cần Thơ province
        
        # --- MODERN TARGETS (is_current=True) ---
        {"name": "Hà Nội", "level": "PROVINCE", "is_current": True},
        {"name": "Thành phố Hồ Chí Minh", "level": "PROVINCE", "is_current": True},
        {"name": "Bình Dương", "level": "PROVINCE", "is_current": True},
        {"name": "Bình Phước", "level": "PROVINCE", "is_current": True},
        {"name": "Bắc Ninh", "level": "PROVINCE", "is_current": True},
        {"name": "Bắc Giang", "level": "PROVINCE", "is_current": True},
        {"name": "Vĩnh Phúc", "level": "PROVINCE", "is_current": True},
        {"name": "Phú Thọ", "level": "PROVINCE", "is_current": True},
        {"name": "Hải Dương", "level": "PROVINCE", "is_current": True},
        {"name": "Hưng Yên", "level": "PROVINCE", "is_current": True},
        {"name": "Thanh Hóa", "level": "PROVINCE", "is_current": True},
        {"name": "Đà Nẵng", "level": "PROVINCE", "is_current": True},
        {"name": "Quảng Nam", "level": "PROVINCE", "is_current": True},
        {"name": "Khánh Hòa", "level": "PROVINCE", "is_current": True},
        {"name": "Thành phố Cần Thơ", "level": "PROVINCE", "is_current": True},
        {"name": "Thành phố Thủ Đức", "level": "DISTRICT", "parent": "Thành phố Hồ Chí Minh", "is_current": True},
        
        # --- DISTRICT CHANGES ---
        {"name": "Từ Liêm", "level": "DISTRICT", "parent": "Hà Nội", "successor": "Nam Từ Liêm", "is_current": False},
        {"name": "Quận 2", "level": "DISTRICT", "parent": "Thành phố Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
        {"name": "Quận 9", "level": "DISTRICT", "parent": "Thành phố Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
        {"name": "Quận Thủ Đức", "level": "DISTRICT", "parent": "Thành phố Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
    ]
    
    logger.info(f"Seeding COMPREHENSIVE {len(units)} units into Qdrant...")
    for unit in units:
        vdb.upsert_admin_unit(**unit)
    logger.info("Comprehensive seeding completed.")

if __name__ == "__main__":
    seed_comprehensive_data()
