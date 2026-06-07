import torch
import sys

print(f"Python Version: {sys.version}")
print("-" * 30)

# Check Torch GPU
cuda_available = torch.cuda.is_available()
print(f"1. Torch CUDA Available: {cuda_available}")
if cuda_available:
    print(f"   Device Name: {torch.cuda.get_device_name(0)}")
    print(f"   CUDA Version: {torch.version.cuda}")
    print(f"   Memory allocated: {torch.cuda.memory_allocated(0) / 1024**2:.2f} MB")
else:
    print("   [!] Torch is running on CPU. VLM extraction will be slow.")

# Check Paddle GPU
try:
    import paddle
    paddle_gpu = paddle.is_compiled_with_cuda()
    print(f"2. Paddle CUDA Available: {paddle_gpu}")
    if not paddle_gpu:
        print("   [!] Paddle is running on CPU. OCR will be slower.")
except ImportError:
    print("2. Paddle not installed.")

# Check BitsAndBytes (For 4-bit)
try:
    import bitsandbytes
    print("3. bitsandbytes (4-bit quant) installed: Yes")
except ImportError:
    print("3. bitsandbytes (4-bit quant) installed: No (VLM will need more VRam)")
