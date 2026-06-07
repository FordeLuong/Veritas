import sys
from dataclasses import asdict
try:
    from pymongo import MongoClient
except ImportError:
    print("Error: pymongo library not found. Please install it using: pip install pymongo")
    sys.exit(1)
try:
    from vietnam_provinces import Ward as NewWard, WardCode
    from vietnam_provinces.legacy import Ward as OldWard
except ImportError:
    print("Error: vietnam-provinces library not found. Please install it using: pip install vietnam-provinces")
    sys.exit(1)
# Configuration
MONGO_URI = "mongodb://localhost:27017/"
DB_NAME = "province_db"
MAPPING_COLLECTION = "ward_mapping"
def generate_mapping():
    client = MongoClient(MONGO_URI)
    db = client[DB_NAME]
    mapping_col = db[MAPPING_COLLECTION]
    # Clear existing mapping if needed
    # mapping_col.delete_many({})
    print(f"Starting to generate mapping in {DB_NAME}.{MAPPING_COLLECTION}...")
    count = 0
    # Iterate through all legacy (old) wards
    for old_ward in OldWard.iter_all():
        old_data = asdict(old_ward)
        
        # Find corresponding new ward(s)
        # Note: search_from_legacy returns a list of WardWithLegacy objects
        # Each WardWithLegacy has .ward (the new ward) and .source_code (the old code)
        matches = NewWard.search_from_legacy(code=old_ward.code)
        
        if not matches:
            # This ward might be unchanged or not mapped
            # Let's try to find it by code in the new data directly
            try:
                new_ward = NewWard.from_code(WardCode(old_ward.code))
                mapping_doc = {
                    "old_code": old_ward.code,
                    "old_name": old_ward.name,
                    "new_code": new_ward.code,
                    "new_name": new_ward.name,
                    "status": "unchanged"
                }
            except ValueError:
                print(f"Warning: Could not find mapping for old ward: {old_ward.name} ({old_ward.code})")
                continue
        else:
            # Usually one old ward maps to exactly one new ward (even if multiple old map to the same one)
            match = matches[0]
            new_ward = match.ward
            mapping_doc = {
                "old_code": old_ward.code,
                "old_name": old_ward.name,
                "new_code": new_ward.code,
                "new_name": new_ward.name,
                "status": "merged/updated"
            }
        # Upsert into MongoDB
        mapping_col.update_one(
            {"old_code": mapping_doc["old_code"]},
            {"$set": mapping_doc},
            upsert=True
        )
        count += 1
        if count % 1000 == 0:
            print(f"Processed {count} wards...")
    print(f"Finished! Total {count} mappings created.")
if __name__ == "__main__":
    generate_mapping()