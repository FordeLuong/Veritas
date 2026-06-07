# Vector Database (Qdrant)

## Tong quan

Tu phien ban 1.3.0, Veritas tich hop **Qdrant Vector Database** de luu tru va tim kiem tai lieu da trich xuat. Moi tai lieu duoc **embedding** thanh vector va luu vao Qdrant Cloud, cho phep tim kiem ngu nghia (semantic search) sau nay.

---

## Kien truc

```
Document Extraction
        |
        v
   Raw Text + Extracted Data
        |
        v
+------------------+
| SentenceTransformer |
| (all-MiniLM-L6-v2)  |
+--------+---------+
         |
    384-dim vector
         |
         v
+------------------+
|   Qdrant Cloud   |
|   Collection:    |
|   veritas_documents |
+------------------+
```

---

## Cau hinh

```python
# backend/core/config.py
QDRANT_URL = "https://...aws.cloud.qdrant.io:6333"
QDRANT_API_KEY = "..."
QDRANT_COLLECTION_NAME = "veritas_documents"
```

---

## VectorDBService

**File**: `backend/services/vector_db_service.py`

### Khoi tao
```python
class VectorDBService:
    def __init__(self):
        self.client = QdrantClient(
            url=settings.QDRANT_URL,
            api_key=settings.QDRANT_API_KEY,
        )
        self.collection_name = settings.QDRANT_COLLECTION_NAME
        self.encoder = SentenceTransformer('all-MiniLM-L6-v2')
        self._ensure_collection()
```

### Embedding Model

| Thuoc tinh | Gia tri |
|------------|---------|
| Model | `all-MiniLM-L6-v2` |
| Kich thuoc vector | 384 dimensions |
| Distance metric | Cosine |
| Ngon ngu | Multilingual (ho tro tieng Viet) |
| Toc do | Nhanh (~5ms/document) |

### Cac phuong thuc chinh

#### 1. `_ensure_collection()`
Tu dong tao collection neu chua ton tai:
```python
def _ensure_collection(self):
    collections = [c.name for c in self.client.get_collections().collections]
    if self.collection_name not in collections:
        self.client.create_collection(
            collection_name=self.collection_name,
            vectors_config=VectorParams(
                size=384,
                distance=Distance.COSINE
            )
        )
```

#### 2. `upsert_document(doc_name, doc_type, extracted_data, raw_text)`
Luu tai lieu vao Qdrant:

| Parameter | Type | Mo ta |
|-----------|------|-------|
| `doc_name` | str | Ten file goc |
| `doc_type` | str | Loai tai lieu (INVOICE, CONTRACT, ...) |
| `extracted_data` | Dict | Du lieu da trich xuat (JSON) |
| `raw_text` | str | Van ban tho tu OCR |

**Payload luu trong Qdrant**:
```json
{
  "doc_name": "invoice_001.jpg",
  "doc_type": "INVOICE",
  "extracted_data": { ... },
  "raw_text": "CONG HOA XA HOI CHU NGHIA...",
  "timestamp": "uuid1-based-timestamp"
}
```

#### 3. `search_similar(query_text, limit=5)`
Tim kiem tai lieu tuong tu theo ngu nghia:

| Parameter | Type | Mo ta |
|-----------|------|-------|
| `query_text` | str | Van ban truy van |
| `limit` | int | So ket qua toi da (mac dinh: 5) |

**Tra ve**: Danh sach tai lieu tuong tu nhat (sap xep theo cosine similarity)

---

## Tich hop vao Extraction Pipeline

Sau khi trich xuat thanh cong, tai lieu tu dong duoc luu vao Qdrant:

```python
# Trong document.py - sau khi extraction hoan tat
try:
    from backend.services.vector_db_service import VectorDBService
    vdb = VectorDBService()
    vdb.upsert_document(
        doc_name=file.filename,
        doc_type=doc_type,
        extracted_data=extracted_data,
        raw_text=full_text
    )
except Exception as e:
    print(f"Qdrant save failed (non-blocking): {e}")
```

**Luu y**: Loi Qdrant **khong lam gian doan** luong extraction chinh. Neu Qdrant khong kha dung, extraction van hoan tat binh thuong.

---

## Dependencies

```
qdrant-client>=1.7.0
sentence-transformers>=2.2.0
```

Cac thu vien nay can duoc cai dat trong `requirements.txt` de su dung tinh nang Vector DB.
