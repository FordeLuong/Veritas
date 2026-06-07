import time
import requests
import os

API_URL = "http://localhost:8000/api/v1/document/extract"
TEST_IMAGE = "ai_service/test/temp_chunks/chunk_0.png" # Path relative to project root

def run_benchmark():
    if not os.path.exists(TEST_IMAGE):
        print(f"Test image not found at {TEST_IMAGE}. Please ensure a test image exists.")
        return

    print(f"Starting benchmark on {TEST_IMAGE}...")
    
    # Warmer call
    requests.post(API_URL, files={"file": ("chunk_0.png", open(TEST_IMAGE, "rb"), "image/png")}, data={"engine": "hybrid", "refine": "true"})
    
    start_time = time.time()
    res = requests.post(API_URL, files={"file": ("chunk_0.png", open(TEST_IMAGE, "rb"), "image/png")}, data={"engine": "hybrid", "refine": "true"})
    end_time = time.time()
    
    if res.status_code == 200:
        data = res.json()
        print("\n--- Latency Results ---")
        print(f"Total Wall Time: {round(end_time - start_time, 2)}s")
        print(f"API Total Latency: {data['latency_breakdown_ms']['total']}ms")
        print(f"  - Preprocessing: {data['latency_breakdown_ms']['preprocessing']}ms")
        print(f"  - OCR Engine: {data['latency_breakdown_ms']['ocr_engine']}ms")
        print(f"  - Refinement: {data['latency_breakdown_ms']['refinement']}ms")
        print(f"  - AI Fallback: {data['latency_breakdown_ms']['ai_fallback']}ms")
        print("\nOptimization Check:")
        print(f"  - Applied Steps: {data['latency_breakdown_ms'].get('applied_steps', 'N/A')}")
    else:
        print(f"API Error: {res.status_code} - {res.text}")

if __name__ == "__main__":
    run_benchmark()
