# Veritas - AI Document Intelligence Microservice

**Veritas** la he thong OCR & Trich xuat thong tin doanh nghiep (Enterprise-grade OCR Pipeline), ket hop suc manh cua **Rule-based OCR (EasyOCR)** va **Vision Language Models (Vintern-1B)**.

Toi uu hoa dac biet cho **Chung tu Ke toan** (Hoa don), **Phap ly** (Hop dong), va **Giay to Dat dai** (So do/So hong) tai Viet Nam.

---

## Tinh nang Chinh

| Tinh nang | Mo ta |
|-----------|-------|
| **Hybrid OCR Engine** | Ket hop EasyOCR (Fast Lane ~5-8s) voi Vintern VLM (Smart Fallback ~80s). Tu dong chuyen VLM khi EasyOCR confidence < 70% |
| **Enterprise Validation Engine** | 8+ rules kiem dinh logic nghiep vu cho Hoa Don, Hop Dong, So do/So hong |
| **Smart Cropping** | Cat anh thong minh theo vung thieu thong tin, giam 70% GPU Load |
| **VLM Chatbot** | Hoi dap truc tiep voi tai lieu qua Vision Language Model |
| **Document Comparison** | Doi chieu 2 tai lieu (Image/DOCX) voi Diff HTML truc quan |
| **Audit Dashboard** | Thong ke API, ti le thanh cong, do tin cay, toc do xu ly |
| **PDF/DOCX Export** | Xuat ket qua sang Searchable PDF hoac DOCX co cau truc |
| **Vector DB (Qdrant)** | Luu tru va tim kiem tai lieu da xu ly bang embedding |
| **Custom VLM Prompts** | Tuy chinh prompt VLM cho Refinement va Fallback |
| **Advanced Preprocessing** | Gaussian Blur, Adaptive Threshold, Auto-Invert, Denoise, CLAHE |
| **Anti-Hallucination** | He thong post-processing chong ao giac VLM (character/phrase/line repetition) |
| **Cadastral Documents** | Ho tro trich xuat thong tin So do/So hong (Giay chung nhan quyen su dung dat) |

---

## Kien truc Tong quan

```
                    +------------------+
                    |  Streamlit Portal |  (Frontend - Port 8501)
                    |     app.py       |
                    +--------+---------+
                             |
                         HTTP/REST
                             |
                    +--------+---------+
                    |   FastAPI Server  |  (Backend - Port 8000)
                    |   backend/main.py |
                    +--------+---------+
                             |
              +--------------+--------------+---------+
              |              |              |         |
     +--------+--+   +------+------+  +----+----+ +--+------+
     | OCR Service|   | VLM Service |  | Valid.  | | Qdrant  |
     | (EasyOCR,  |   | (Vintern-1B)|  | Service | | VectorDB|
     | Hybrid,    |   +-------------+  +---------+ +---------+
     | Vintern)   |
     +------------+
```

---

## Muc luc Wiki

- [[Kien truc He thong (Architecture)|Architecture]]
- [[Huong dan Cai dat (Installation)|Installation]]
- [[API Reference]]
- [[Giao dien Portal (Frontend)|Frontend-Portal]]
- [[OCR Pipeline]]
- [[Validation Engine]]
- [[Smart Fallback & Cropping|Smart-Fallback]]
- [[Vector Database (Qdrant)|Vector-Database]]
- [[Huong dan Mo rong (Developer Guide)|Developer-Guide]]

---

## Yeu cau He thong

- **Python**: 3.10+
- **GPU** (Khuyen nghi): NVIDIA VRAM >= 6GB cho Vintern-1B
- Neu khong co GPU, he thong tu fallback ve CPU (cham hon)

## Khoi chay nhanh

```bash
# Cai dat
python -m venv .venv
source .venv/bin/activate   # Linux/Mac
# .venv\Scripts\activate    # Windows

pip install -r requirements.txt

# Chay Backend (Terminal 1)
python run.py
# -> http://localhost:8000 (API)
# -> http://localhost:8000/docs (Swagger)

# Chay Frontend (Terminal 2)
python -m streamlit run app.py
# -> http://localhost:8501 (Portal)
```

---

## Loai tai lieu Ho tro

| Loai | Ma | Mo ta |
|------|-----|-------|
| Hoa don | `INVOICE` | Hoa don GTGT, hoa don ban hang |
| Hop dong | `CONTRACT` | Hop dong mua ban, hop dong lao dong |
| Bien lai | `RECEIPT` | Phieu thu, phieu chi, bien lai |
| CMND/CCCD | `ID_DOCUMENT` | Can cuoc cong dan, chung minh nhan dan |
| Bao cao | `REPORT` | Bao cao tai chinh, thong ke |
| Don tu | `FORM` | Don xin, to khai, phieu de nghi |
| So do/So hong | `CADASTRAL` | Giay chung nhan quyen su dung dat |

---

> **Version**: 1.3.0
> **Branch**: `develop`
> **Tech Stack**: FastAPI, Streamlit, EasyOCR, Transformers (Vintern-1B), OpenCV, Qdrant, SentenceTransformers, ReportLab
