import psutil
import torch
import os

def check_memory():
    print("=== System Memory Status ===")
    
    # Virtual Memory (RAM)
    vm = psutil.virtual_memory()
    print(f"Total RAM: {vm.total / (1024**3):.2f} GB")
    print(f"Available RAM: {vm.available / (1024**3):.2f} GB")
    print(f"Used RAM: {vm.percent}%")
    
    # Swap / Paging File
    swap = psutil.swap_memory()
    print(f"\n=== Paging File Status ===")
    print(f"Total Paging File: {swap.total / (1024**3):.2f} GB")
    print(f"Used Paging File: {swap.used / (1024**3):.2f} GB ({swap.percent}%)")
    print(f"Free Paging File: {swap.free / (1024**3):.2f} GB")
    
    if swap.total < 16 * (1024**3):
        print("\n[!] WARNING: Your paging file is less than 16GB. Large VLM models may fail to load on Windows.")
        print("[!] Suggestion: Increase your paging file size in Windows settings to at least 16GB or 32GB.")
    
    # GPU Memory
    if torch.cuda.is_available():
        print(f"\n=== GPU Status ===")
        for i in range(torch.cuda.device_count()):
            props = torch.cuda.get_device_properties(i)
            print(f"GPU {i}: {props.name}")
            print(f"  Total VRAM: {props.total_memory / (1024**3):.2f} GB")
            print(f"  Used VRAM: {torch.cuda.memory_allocated(i) / (1024**3):.2f} GB")
    else:
        print("\n=== GPU Status ===\nCUDA is not available.")

if __name__ == "__main__":
    check_memory()
