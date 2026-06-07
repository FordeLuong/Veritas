import easyocr
import os

print("--- Pre-downloading EasyOCR Models (English, Vietnamese) ---")
try:
    # This will trigger the download of the detection and recognition models
    reader = easyocr.Reader(['vi', 'en'], gpu=False)
    print("Successfully downloaded/initialized EasyOCR models for 'vi' and 'en'.")
except Exception as e:
    print(f"Error downloading models: {e}")

print("\n--- Pre-downloading PaddleOCR Models ---")
try:
    from paddleocr import PaddleOCR
    # This triggers the download for PaddleOCR
    ocr = PaddleOCR(use_angle_cls=True, lang='vi', use_gpu=False)
    print("Successfully downloaded/initialized PaddleOCR models for 'vi'.")
except Exception as e:
    print(f"Error downloading PaddleOCR models: {e}")
