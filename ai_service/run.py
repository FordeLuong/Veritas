"""
Run the AI OCR service with a single command:
    python run.py
"""
import uvicorn
import sys
import os

# Thêm thư mục gốc của project (Veritas) vào path để nhận diện package 'ai_service'
current_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(current_dir)
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)
if __name__ == "__main__":
    uvicorn.run(
        "ai_service.main:app",
        host="0.0.0.0",
        port=8000,
        reload=False,
    )
