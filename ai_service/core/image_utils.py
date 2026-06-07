import cv2
import numpy as np
import logging
import traceback
from typing import List, Dict, Any, Optional

logger = logging.getLogger(__name__)


def decode_image_from_bytes(file_bytes: bytes) -> np.ndarray:
    """
    Decode image bytes (JPEG/PNG) to a BGR numpy array (OpenCV format).
    Handles EXIF orientation and falls back to raw OpenCV decoding.
    """
    from PIL import Image, ImageOps
    import io
    try:
        pil_img = Image.open(io.BytesIO(file_bytes)).convert("RGB")
        pil_img = ImageOps.exif_transpose(pil_img)
        return cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
    except Exception:
        logger.error(f"Failed to decode image: {traceback.format_exc()}")
        nparr = np.frombuffer(file_bytes, np.uint8)
        return cv2.imdecode(nparr, cv2.IMREAD_COLOR)

def clear_vram():
    """Explicitly release GPU memory and trigger garbage collection."""
    import torch
    import gc
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()

def encode_image_to_base64(image: np.ndarray) -> str:
    """Encode OpenCV BGR image to base64 string (JPEG format)."""
    import base64
    _, buffer = cv2.imencode('.jpg', image, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
    return base64.b64encode(buffer).decode('utf-8')

def extract_pdf_data(file_bytes: bytes, dpi: int = 200) -> Dict[str, Any]:
    """
    Extract both text and images from all pages of a PDF using PyMuPDF (fitz).
    Returns: {"text": str, "images": List[np.ndarray]}
    """
    import fitz
    import numpy as np
    import cv2
    
    text_content = []
    images = []
    try:
        doc = fitz.open(stream=file_bytes, filetype="pdf")
        for i in range(len(doc)):
            page = doc[i]
            # 1. Text extraction
            page_text = page.get_text().strip()
            if page_text:
                text_content.append(page_text)
            
            # 2. Page rendering (always helpful for layout/tables)
            pix = page.get_pixmap(dpi=dpi)
            img = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.h, pix.w, 3)
            img = cv2.cvtColor(img, cv2.COLOR_RGB2BGR)
            images.append(img)
            
        doc.close()
    except Exception as e:
        logger.error(f"Failed to extract PDF data: {e}")
        
    return {"text": "\n".join(text_content), "images": images}

def extract_docx_data(file_bytes: bytes) -> Dict[str, Any]:
    """
    Extract raw text and images from a DOCX file.
    Returns: {"text": str, "images": List[np.ndarray]}
    """
    import docx
    import io
    from PIL import Image
    
    text_content = []
    images = []
    try:
        doc = docx.Document(io.BytesIO(file_bytes))
        # 1. Text extraction
        for para in doc.paragraphs:
            if para.text.strip():
                text_content.append(para.text)
        
        # 2. Image extraction (from document internal structure)
        for rel in doc.part.rels.values():
            if "image" in rel.target_ref:
                image_bytes = rel.target_part.blob
                pil_img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
                img = cv2.cvtColor(np.array(pil_img), cv2.COLOR_RGB2BGR)
                images.append(img)
                
    except Exception as e:
        logger.error(f"Failed to extract DOCX data: {e}")
        
    return {"text": "\n".join(text_content), "images": images}
