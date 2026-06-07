import os
import sys

# Add project root to sys.path
sys.path.append(os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from ai_service.services.vector_db_service import get_vector_db
import logging

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

def seed_data():
    vdb = get_vector_db()
    
    units = [
        # Provinces
        {"name": "Hà Tây", "level": "PROVINCE", "successor": "Hà Nội", "is_current": False},
        {"name": "Sông Bé", "level": "PROVINCE", "successor": "Bình Dương", "is_current": False},
        {"name": "Hà Bắc", "level": "PROVINCE", "successor": "Bắc Ninh", "is_current": False},
        {"name": "Vĩnh Phú", "level": "PROVINCE", "successor": "Vĩnh Phúc", "is_current": False},
        {"name": "Hải Hưng", "level": "PROVINCE", "successor": "Hải Dương", "is_current": False},
        
        # Districts
        {"name": "Từ Liêm", "level": "DISTRICT", "parent": "Hà Nội", "successor": "Nam Từ Liêm", "is_current": False},
        {"name": "Quận 2", "level": "DISTRICT", "parent": "Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
        {"name": "Quận 9", "level": "DISTRICT", "parent": "Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
        {"name": "Quận Thủ Đức", "level": "DISTRICT", "parent": "Hồ Chí Minh", "successor": "Thành phố Thủ Đức", "is_current": False},
        
        # Current major cities
        {"name": "Hà Nội", "level": "PROVINCE", "is_current": True},
        {"name": "Hồ Chí Minh", "level": "PROVINCE", "is_current": True},
        {"name": "Bình Dương", "level": "PROVINCE", "is_current": True},
        {"name": "Bắc Ninh", "level": "PROVINCE", "is_current": True},
        {"name": "Vĩnh Phúc", "level": "PROVINCE", "is_current": True},
        {"name": "Hải Dương", "level": "PROVINCE", "is_current": True},
        {"name": "Thành phố Thủ Đức", "level": "DISTRICT", "parent": "Hồ Chí Minh", "is_current": True},
        {"name": "Nam Từ Liêm", "level": "DISTRICT", "parent": "Hà Nội", "is_current": True},
        {"name": "Bắc Từ Liêm", "level": "DISTRICT", "parent": "Hà Nội", "is_current": True},
    ]
    
    logger.info(f"Seeding {len(units)} administrative units into Qdrant...")
    for unit in units:
        vdb.upsert_admin_unit(**unit)
    logger.info("Seeding completed.")

if __name__ == "__main__":
    seed_data()
