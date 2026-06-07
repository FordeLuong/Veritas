import gc
import logging
import traceback
import os
import subprocess
import time
from typing import Any, Dict, List, Optional, Union

import cv2
import numpy as np
import torch
from PIL import Image
from transformers import AutoModel, AutoTokenizer, BitsAndBytesConfig, AutoModelForCausalLM

from ai_service.core.config import settings
from ai_service.core.image_utils import clear_vram
from ai_service.core.model_registry import registry, ModelTaskType

logger = logging.getLogger(__name__)

# Suppress noisy third-party loggers
logging.getLogger("transformers").setLevel(logging.ERROR)
logging.getLogger("transformers_modules").setLevel(logging.ERROR)
logging.getLogger("huggingface_hub").setLevel(logging.ERROR)

# ---------------------------------------------------------------------------
# Shared hardware-feature cache
# ---------------------------------------------------------------------------

_supports_flash_attn: Optional[bool] = None


def check_flash_attn_support() -> bool:
    global _supports_flash_attn
    if _supports_flash_attn is None:
        if settings.USE_FLASH_ATTN_2:
            try:
                import importlib.util
                _supports_flash_attn = importlib.util.find_spec("flash_attn") is not None
                if _supports_flash_attn:
                    logger.info("Flash Attention 2 available.")
            except Exception:
                _supports_flash_attn = False
        else:
            _supports_flash_attn = False
    return _supports_flash_attn


# ==============================================================================
# ChandraManager
# ==============================================================================

class ChandraManager:
    def __init__(self, model_id: str = None):
        self.model_id = model_id or settings.CHANDRA_MODEL_ID
        self.api_key = settings.CHANDRA_API_KEY
        self.hf_token = settings.HUGGINGFACE_TOKEN
        self.model = None
        self.processor = None
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.loaded = False
        self.use_api = False
        self.engine_name = "chandra"
        self.is_gguf = False
        self.server_process = None
        self.server_url = f"http://127.0.0.1:{settings.CHANDRA_SERVER_PORT}"

    def check_local_model_exists(self) -> bool:
        import os
        models_root = os.path.abspath(
            os.path.join(os.path.dirname(os.path.dirname(__file__)), "models")
        )
        local_dir = os.path.join(models_root, self.model_id.replace("/", "_"))
        return os.path.exists(os.path.join(local_dir, "config.json"))

    def load_model(self) -> None:
        if self.loaded:
            return

        # --- PRIORITY 1: LOCAL GGUF (High Performance, Local) ---
        registry_config = registry.models.get("chandra_ocr_2")
        if registry_config and registry_config.format == "GGUF":
            try:
                self._load_gguf_model(registry_config)
                if self.loaded and self.is_gguf:
                    return
            except Exception as e:
                logger.warning(f"[Chandra] Local GGUF failed to load: {e}. Trying alternate local...")

        # --- PRIORITY 2: LOCAL TRANSFORMERS (Reliable, Local) ---
        if self.check_local_model_exists():
            logger.info(f"[Chandra] Loading {self.model_id} via Transformers on {self.device}...")
            try:
                import os
                from transformers import AutoModelForImageTextToText, AutoProcessor
                from huggingface_hub import snapshot_download

                models_root = os.path.abspath(
                    os.path.join(os.path.dirname(os.path.dirname(__file__)), "models")
                )
                os.makedirs(models_root, exist_ok=True)
                local_dir = os.path.join(models_root, self.model_id.replace("/", "_"))

                if not os.path.exists(local_dir):
                    logger.info(f"[Chandra] Downloading {self.model_id} → {local_dir}")
                    snapshot_download(
                        repo_id=self.model_id,
                        local_dir=local_dir,
                        local_dir_use_symlinks=False,
                        token=self.hf_token,
                    )

                quantization_config = None
                if self.device == "cuda":
                    try:
                        import importlib.util
                        if importlib.util.find_spec("bitsandbytes") is not None:
                            quantization_config = BitsAndBytesConfig(
                                load_in_4bit=True,
                                bnb_4bit_compute_dtype=torch.float16,
                                bnb_4bit_quant_type="nf4",
                                bnb_4bit_use_double_quant=True,
                            )
                    except Exception:
                        pass

                self.model = AutoModelForImageTextToText.from_pretrained(
                    local_dir,
                    torch_dtype=torch.float16 if self.device == "cuda" else torch.float32,
                    trust_remote_code=True,
                    quantization_config=quantization_config,
                    device_map="auto" if self.device == "cuda" else None,
                    token=self.hf_token,
                    low_cpu_mem_usage=True,
                    tie_word_embeddings=False,
                )
                if not quantization_config:
                    self.model = self.model.to(self.device)
                self.model.eval()

                self.processor = AutoProcessor.from_pretrained(
                    local_dir, trust_remote_code=True
                )
                self.loaded = True
                logger.info("[Chandra] Model loaded successfully.")
                return
            except Exception as e:
                logger.error(f"[Chandra] Local Transformers Load failed: {e}\n{traceback.format_exc()}")

        # --- PRIORITY 3: CLOUD API (Last Resort) ---
        if self.api_key and len(self.api_key) > 10:
            logger.info(f"[Chandra] No local models available → Cloud API mode.")
            self.use_api = True
            self.loaded = True
            return

        raise RuntimeError("[Chandra] No model (GGUF, Local, or Cloud) could be loaded.")

    def _load_gguf_model(self, config) -> None:
        """Start llama-server.exe for GGUF inference."""
        import requests
        from pathlib import Path

        try:
            # Resolve absolute paths from ai_service root
            # vlm_service.py is in ai_service/services/
            ai_service_root = Path(__file__).parents[1]
            
            if not settings.LLAMA_SERVER_EXE:
                raise ValueError(
                    "LLAMA_SERVER_EXE is not configured. Please set it in your .env file "
                    "(e.g., LLAMA_SERVER_EXE=D:\\AI\\llama-cpp\\llama-server.exe)"
                )
            
            model_path = (ai_service_root / config.path).resolve()
            mmproj_path = (ai_service_root / settings.CHANDRA_GGUF_MMPROJ_PATH).resolve()
            server_exe = Path(settings.LLAMA_SERVER_EXE)

            if not model_path.exists():
                raise FileNotFoundError(f"GGUF Model not found at: {model_path}")
            if not mmproj_path.exists():
                raise FileNotFoundError(f"MMPROJ not found at: {mmproj_path}")
            if not server_exe.exists():
                raise FileNotFoundError(f"Llama Server EXE not found at: {server_exe}")

            # Check if server is already running
            try:
                resp = requests.get(f"{self.server_url}/health", timeout=2)
                if resp.status_code == 200:
                    logger.info(f"[Chandra] Llama Server already running on {self.server_url}")
                    self.is_gguf = True
                    self.loaded = True
                    return
            except:
                pass

            logger.info(f"[Chandra] Starting Llama Server: {server_exe}")
            
            cmd = [
                str(server_exe),
                "-m", str(model_path),
                "--mmproj", str(mmproj_path),
                "--port", str(settings.CHANDRA_SERVER_PORT),
                "-ngl", "35", # VRAM-optimized (35 layers) for RTX 4050 (6GB)
                "-c", str(settings.CHANDRA_CONTEXT_SIZE),
            ]
            logger.info(f"[Chandra] Command: {' '.join(cmd)}")

            if getattr(settings, "LLAMA_USE_FLASH_ATTN", False):
                cmd.extend(["-fa", "on"])

            # Start process in background
            self.server_process = subprocess.Popen(
                cmd,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0
            )

            # Wait for server to be ready (increased to 120s for 4096 context context)
            max_retries = 120
            for i in range(max_retries):
                try:
                    resp = requests.get(f"{self.server_url}/health", timeout=1)
                    if resp.status_code == 200:
                        logger.info("[Chandra] Llama Server is ready.")
                        break
                except:
                    time.sleep(1)
                if i == max_retries - 1:
                    raise TimeoutError("Llama Server failed to start in time.")

            self.is_gguf = True
            self.loaded = True
            logger.info("[Chandra] GGUF Model via Llama Server loaded successfully.")
        except Exception as e:
            logger.error(f"[Chandra] GGUF Load failed: {e}")
            # Do NOT fallback to API automatically if KEY is missing or invalid
            if self.api_key and len(self.api_key) > 10:
                logger.info("[Chandra] API Key detected, falling back to Cloud.")
                self.use_api = True 
                self.loaded = True 
            else:
                logger.error("[Chandra] No valid API key for fallback.")
                raise

    def __del__(self):
        """Ensure llama-server.exe is terminated on exit."""
        if hasattr(self, "server_process") and self.server_process:
            try:
                logger.info("[Chandra] Terminating Llama Server...")
                self.server_process.terminate()
                self.server_process.wait(timeout=5)
            except Exception as e:
                logger.error(f"[Chandra] Error terminating Llama Server: {e}")
                if self.server_process:
                    self.server_process.kill()

    def run_ocr(
        self,
        image_input: Union[np.ndarray, Image.Image],
        prompt: str = "OCR exactly what you see in the image.",
        max_new_tokens: Optional[int] = None,
    ) -> str:
        """Run local Chandra OCR.

        FIX: added ``prompt`` and ``max_new_tokens`` as explicit parameters
        (they were referenced inside the function body but absent from the
        signature, causing NameError on every local call).
        """
        if not self.loaded:
            self.load_model()

        if self.use_api:
            return self.run_cloud_ocr(image_input)

        if self.is_gguf:
            return self._run_gguf_ocr(image_input, prompt, max_new_tokens)

        if isinstance(image_input, np.ndarray):
            image = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
        elif isinstance(image_input, Image.Image):
            image = image_input
        else:
            raise ValueError(f"Unsupported image type: {type(image_input)}")

        max_new_tokens = max_new_tokens or settings.VLM_MAX_NEW_TOKENS

        # FIX: prompt is now a real parameter, no longer an undefined name
        full_prompt = f"<image>\n{prompt}"
        inputs = self.processor(
            text=[full_prompt], images=[image], return_tensors="pt"
        ).to(self.device)
        if self.device == "cuda":
            inputs = {
                k: v.to(torch.float16) if v.dtype == torch.float32 else v
                for k, v in inputs.items()
            }

        with torch.no_grad():
            generated_ids = self.model.generate(
                **inputs,
                # FIX: max_new_tokens now comes from the parameter, not undefined kwargs
                max_new_tokens=max_new_tokens,
                do_sample=False,
                pad_token_id=(
                    self.processor.tokenizer.pad_token_id
                    if hasattr(self.processor, "tokenizer")
                    else None
                ),
            )

        response = self.processor.batch_decode(
            generated_ids, skip_special_tokens=True
        )[0]
        del inputs
        clear_vram()
        return response.strip()

    def _run_gguf_ocr(
        self,
        image_input: Union[np.ndarray, Image.Image],
        prompt: str,
        max_new_tokens: Optional[int] = None,
    ) -> str:
        """Inference using Native llama.cpp /completion endpoint."""
        import base64
        import io
        import requests

        if isinstance(image_input, np.ndarray):
            image = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
        else:
            image = image_input

        # Convert to base64 (RAW, no data:image/jpeg prefix for native endpoint)
        buffered = io.BytesIO()
        image.save(buffered, format="JPEG")
        img_base64 = base64.b64encode(buffered.getvalue()).decode("utf-8")

        max_new_tokens = max_new_tokens or settings.VLM_MAX_NEW_TOKENS
        
        # InternVL2 / Chandra standard prompt template for llama.cpp multimodal
        # Most GGUF builds for InternVL2 expect the chat template format
        formatted_prompt = f"<|im_start|>user\n<image>\n{prompt}<|im_end|>\n<|im_start|>assistant\n"

        payload = {
            "prompt": formatted_prompt,
            "image_data": [{"data": img_base64, "id": 0}],
            "n_predict": max_new_tokens,
            "temperature": 0.0,
            "stop": ["USER:", "ASSISTANT:", "</s>", "<|im_end|>"]
        }

        try:
            # Use native /completion for multimodal stability
            response = requests.post(
                f"{self.server_url}/completion",
                json=payload,
                timeout=180 # Vision inference takes time
            )
            response.raise_for_status()
            result = response.json().get("content", "")
            
            # Clean up VRAM after inference if possible
            clear_vram()
            
            return result.strip()
        except Exception as e:
            logger.error(f"[Chandra] GGUF Inference failed: {e}")
            # If server returned error details, try to get them
            error_msg = str(e)
            if hasattr(e, 'response') and e.response:
                error_msg += f" | Details: {e.response.text}"
            return f"Error: {error_msg}"

    def run_cloud_ocr(
        self, image_input: Union[np.ndarray, Image.Image]
    ) -> str:
        """Call datalab.to Cloud API as fallback."""
        import io
        import requests

        logger.info("[Chandra] Calling Cloud API...")

        if isinstance(image_input, np.ndarray):
            _, buf = cv2.imencode(".jpg", image_input)
            img_bytes = buf.tobytes()
        elif isinstance(image_input, Image.Image):
            buf = io.BytesIO()
            image_input.save(buf, format="JPEG")
            img_bytes = buf.getvalue()
        else:
            raise ValueError(f"Unsupported image type: {type(image_input)}")

        try:
            response = requests.post(
                "https://www.datalab.to/api/v1/ocr",
                headers={"X-API-Key": self.api_key},
                files={"file": ("image.jpg", img_bytes, "image/jpeg")},
                timeout=60,
            )
            response.raise_for_status()
            data = response.json()
            return data.get("markdown", data.get("text", ""))
        except Exception as e:
            logger.error(f"[Chandra] Cloud API failed: {e}")
            # Last resort: attempt local load (will trigger download if missing)
            self.use_api = False
            self.loaded = False
            self.load_model()
            return self.run_ocr(image_input)


# ==============================================================================
# VLMManager  (Vintern / InternVL family)
# ==============================================================================

class VLMManager:
    _verified_models: Dict[str, bool] = {}

    def __init__(self, model_id: str = None):
        self.registry_config = registry.get_active_model(ModelTaskType.DOCUMENT_EXTRACTION)

        if self.registry_config:
            self.model_id = (
                self.registry_config.path
                if self.registry_config.path
                else self.registry_config.huggingFaceRepo
            )
        else:
            self.model_id = model_id or settings.VLM_MODEL_ID

        self.model = None
        self.tokenizer = None
        self.device = "cuda" if torch.cuda.is_available() else "cpu"
        self.loaded = False
        self.hf_token = settings.HUGGINGFACE_TOKEN
        self.engine_name = "vintern-3b" if "3b" in str(self.model_id).lower() else "vintern"

    # ------------------------------------------------------------------
    # Asset verification
    # ------------------------------------------------------------------

    def verify_model_assets(self, use_path: str) -> None:
        """Verify weight shards and auto-map files exist (result is cached)."""
        if VLMManager._verified_models.get(use_path):
            return

        import json
        import os

        config_path = os.path.join(use_path, "config.json")
        if os.path.exists(config_path):
            with open(config_path) as f:
                config = json.load(f)
            for value in config.get("auto_map", {}).values():
                parts = value.split(".")
                if len(parts) >= 2:
                    filename = parts[-2].split("--")[-1] + ".py"
                    if not os.path.exists(os.path.join(use_path, filename)):
                        logger.warning(f"[VLM] Modeling file missing: {filename}")

        index_path = os.path.join(use_path, "model.safetensors.index.json")
        if os.path.exists(index_path):
            with open(index_path) as f:
                index = json.load(f)
            for shard in set(index.get("weight_map", {}).values()):
                shard_path = os.path.join(use_path, shard)
                if not os.path.exists(shard_path):
                    VLMManager._verified_models[use_path] = False
                    raise FileNotFoundError(f"[VLM] Missing weight shard: {shard_path}")

        VLMManager._verified_models[use_path] = True

    # ------------------------------------------------------------------
    # Model loading
    # ------------------------------------------------------------------

    def load_model(self) -> None:
        if self.loaded:
            return

        logger.info(f"[VLM] Loading {self.model_id} on {self.device}...")
        try:
            import os
            from huggingface_hub import snapshot_download

            models_root = os.path.abspath(
                os.path.join(os.path.dirname(os.path.dirname(__file__)), "models")
            )
            hf_cache = os.path.join(models_root, "hf_cache")
            os.makedirs(hf_cache, exist_ok=True)
            os.environ["HUGGINGFACE_HUB_CACHE"] = hf_cache
            os.environ["HF_HOME"] = hf_cache

            if os.path.exists(self.model_id):
                use_path = os.path.abspath(self.model_id)
            else:
                local_dir = os.path.join(models_root, self.model_id.replace("/", "_"))
                if not os.path.exists(os.path.join(local_dir, "config.json")):
                    logger.info(f"[VLM] Downloading {self.model_id} → {local_dir}")
                    snapshot_download(
                        repo_id=self.model_id,
                        local_dir=local_dir,
                        local_dir_use_symlinks=False,
                        token=self.hf_token,
                    )
                use_path = local_dir

            self.verify_model_assets(use_path)

            vram_gb = (
                torch.cuda.get_device_properties(0).total_memory / (1024 ** 3)
                if torch.cuda.is_available()
                else 0
            )
            logger.info(f"[VLM] GPU VRAM: {vram_gb:.2f} GB")

            is_large = any(tag in self.model_id for tag in ("1B", "3B", "7B"))
            offload_folder = os.path.join(
                models_root, "offload", self.model_id.replace("/", "_")
            )
            os.makedirs(offload_folder, exist_ok=True)

            quantization_config = None
            if self.device == "cuda" and vram_gb < 4.5:
                try:
                    import importlib.util
                    if importlib.util.find_spec("bitsandbytes") is not None:
                        logger.info("[VLM] Enabling 4-bit quantization (low-VRAM mode).")
                        quantization_config = BitsAndBytesConfig(
                            load_in_4bit=True,
                            bnb_4bit_compute_dtype=torch.float16,
                            bnb_4bit_quant_type="nf4",
                            bnb_4bit_use_double_quant=True,
                        )
                except Exception as e:
                    logger.warning(f"[VLM] Quantization setup failed: {e}")

            gc.collect()
            if torch.cuda.is_available():
                torch.cuda.empty_cache()

            attn_impl = "flash_attention_2" if check_flash_attn_support() else "eager"
            use_device_map = "auto" if (vram_gb < 3.0 or is_large) else None

            self.model = AutoModel.from_pretrained(
                use_path,
                torch_dtype=torch.float16 if self.device == "cuda" else torch.float32,
                trust_remote_code=True,
                low_cpu_mem_usage=True,
                local_files_only=True,
                quantization_config=quantization_config,
                device_map=use_device_map,
                offload_folder=offload_folder if is_large else None,
                attn_implementation=attn_impl,
                token=self.hf_token,
            )
            if use_device_map is None:
                self.model = self.model.to(self.device)

            self.tokenizer = AutoTokenizer.from_pretrained(
                use_path, trust_remote_code=True, local_files_only=True
            )
            if self.tokenizer.pad_token is None:
                self.tokenizer.pad_token = self.tokenizer.eos_token

            self.loaded = True
            logger.info("[VLM] Loaded successfully.")
        except Exception as e:
            logger.error(f"[VLM] Load failed: {e}\n{traceback.format_exc()}")
            raise

    # ------------------------------------------------------------------
    # Inference
    # ------------------------------------------------------------------

    def run_vlm(
        self,
        image_input: Union[np.ndarray, Image.Image],
        prompt: str = "Mô tả chi tiết hình ảnh này.",
        history=None,
        return_history: bool = False,
        temperature: Optional[float] = None,
        top_p: float = 0.9,
        top_k: int = 50,
        max_new_tokens: Optional[int] = None,
        repetition_penalty: Optional[float] = None,
        max_num: Optional[int] = None,
        ocr_text: Optional[str] = None,
    ) -> str:
        if not self.loaded:
            self.load_model()

        import time
        import torchvision.transforms as T
        from torchvision.transforms.functional import InterpolationMode

        temperature = temperature if temperature is not None else settings.VLM_TEMPERATURE
        max_new_tokens = max_new_tokens or settings.VLM_MAX_NEW_TOKENS
        repetition_penalty = repetition_penalty or 1.2

        t0 = time.time()

        if isinstance(image_input, np.ndarray):
            image = Image.fromarray(cv2.cvtColor(image_input, cv2.COLOR_BGR2RGB))
        elif isinstance(image_input, Image.Image):
            image = image_input
        else:
            raise ValueError(f"Unsupported image type: {type(image_input)}")

        IMAGENET_MEAN = (0.485, 0.456, 0.406)
        IMAGENET_STD = (0.229, 0.224, 0.225)

        def build_transform(input_size: int) -> T.Compose:
            return T.Compose([
                T.Lambda(lambda img: img.convert("RGB") if img.mode != "RGB" else img),
                T.Resize((input_size, input_size), interpolation=InterpolationMode.BICUBIC),
                T.ToTensor(),
                T.Normalize(mean=IMAGENET_MEAN, std=IMAGENET_STD),
            ])

        def find_closest_aspect_ratio(aspect_ratio, target_ratios, width, height, image_size):
            best_diff = float("inf")
            best = (1, 1)
            area = width * height
            for ratio in target_ratios:
                target_ar = ratio[0] / ratio[1]
                diff = abs(aspect_ratio - target_ar)
                if diff < best_diff or (
                    diff == best_diff
                    and area > 0.5 * image_size * image_size * ratio[0] * ratio[1]
                ):
                    best_diff = diff
                    best = ratio
            return best

        def dynamic_preprocess(
            image: Image.Image,
            min_num: int = 1,
            max_num: int = 6,
            image_size: int = 448,
            use_thumbnail: bool = False,
        ) -> List[Image.Image]:
            orig_w, orig_h = image.size
            aspect_ratio = orig_w / orig_h
            target_ratios = sorted(
                {
                    (i, j)
                    for n in range(min_num, max_num + 1)
                    for i in range(1, n + 1)
                    for j in range(1, n + 1)
                    if min_num <= i * j <= max_num
                },
                key=lambda x: x[0] * x[1],
            )
            best = find_closest_aspect_ratio(
                aspect_ratio, target_ratios, orig_w, orig_h, image_size
            )
            target_w = image_size * best[0]
            target_h = image_size * best[1]
            blocks = best[0] * best[1]
            resized = image.resize((target_w, target_h))
            tiles = []
            cols = target_w // image_size
            for i in range(blocks):
                col = i % cols
                row = i // cols
                box = (
                    col * image_size,
                    row * image_size,
                    (col + 1) * image_size,
                    (row + 1) * image_size,
                )
                tiles.append(resized.crop(box))
            assert len(tiles) == blocks
            if use_thumbnail and len(tiles) != 1:
                tiles.append(image.resize((image_size, image_size)))
            return tiles

        transform = build_transform(settings.VLM_IMAGE_SIZE)
        vlm_max_num = max_num or settings.VLM_MAX_NUM
        tiles = dynamic_preprocess(
            image,
            image_size=settings.VLM_IMAGE_SIZE,
            use_thumbnail=settings.VLM_USE_THUMBNAIL,
            max_num=vlm_max_num,
        )

        t_prep = time.time()
        logger.info(f"[VLM] Image slicing ({len(tiles)} tiles): {t_prep - t0:.2f}s")

        pixel_values = torch.stack([transform(t) for t in tiles])
        pixel_values = pixel_values.to(
            torch.float16 if self.device == "cuda" else torch.float32
        ).to(self.device)

        logger.info(f"[VLM] Tensor to VRAM: {time.time() - t_prep:.2f}s")

        # CRITICAL FIX: Vintern's model.chat() only auto-inserts <image> when history is None.
        # When we pass history from Redis, it skips insertion, causing AssertionError.
        # We must ALWAYS ensure <image> is in the prompt when we have pixel_values.
        if "<image>" not in prompt:
            if prompt.strip().lower() in ["ocr", "trích xuất", "trich xuat"]:
                question = (
                    "<image>\nTask: Extract all Vietnamese text and tables precisely. "
                    "Do not repeat headers or lines. Keep formatting.\n"
                    "Context: Vietnamese Cadastral Document.\nText:\n"
                )
            else:
                question = f"<image>\n{prompt}"
        else:
            question = prompt

        # Support for Hybrid OCR — Inject OCR text into template if placeholder exists
        if ocr_text:
            if "{ocr_text}" in question:
                question = question.format(ocr_text=ocr_text)
            elif "OCR" not in question:
                # Fallback: prepend context if no explicit placeholder found
                question = f"OCR: {ocr_text}\n\n{question}"

        do_sample = temperature > 0
        generation_config = dict(
            max_new_tokens=max_new_tokens,
            do_sample=do_sample,
            temperature=temperature if do_sample else 1.0,
            top_p=top_p if do_sample else 1.0,
            top_k=top_k if do_sample else 50,
            repetition_penalty=repetition_penalty,
            use_cache=True,
        )

        t_gen = time.time()
        with torch.inference_mode():
            response = self.model.chat(
                self.tokenizer,
                pixel_values,
                question,
                generation_config,
                history=history,
                return_history=return_history,
            )
        logger.info(f"[VLM] Generation: {time.time() - t_gen:.2f}s")
        logger.info(f"[VLM] Total: {time.time() - t0:.2f}s")

        del pixel_values, tiles
        if torch.cuda.is_available():
            alloc = torch.cuda.memory_allocated() / 1024 ** 2
            res = torch.cuda.memory_reserved() / 1024 ** 2
            logger.debug(f"[VRAM] Before clear: {alloc:.0f}MB alloc, {res:.0f}MB reserved")
        clear_vram()

        import re

        # 1. Single-char repetition
        m = re.search(r"([^\s\|\-\=])\1{15,}", response)
        if m:
            logger.warning(f"[VLM] Char hallucination ('{m.group(1)}'). Truncating.")
            response = response[: m.start()].strip()

        # 2. Phrase repetition
        m = re.search(r"(.{10,200}?)\1{2,}", response, re.DOTALL)
        if m:
            pattern = m.group(1)
            if len(re.sub(r"[\|\-\s\.]", "", pattern)) > 5:
                occurrences = [
                    pos.start() for pos in re.finditer(re.escape(pattern), response)
                ]
                if len(occurrences) >= 3:
                    logger.warning("[VLM] Phrase loop detected. Truncating.")
                    response = response[: occurrences[1] + len(pattern)].strip()

        # 3. Line-level repetition
        lines = response.split("\n")
        if len(lines) > 5:
            cleaned, prev = [], None
            for line in lines:
                s = line.strip()
                if s == prev and len(s) > 10:
                    logger.warning("[VLM] Line repetition. Stopping.")
                    break
                prev = s
                cleaned.append(line)
            response = "\n".join(cleaned)

        return response


# ==============================================================================
# GLMManager
# ==============================================================================

# ==============================================================================
# Singletons
# ==============================================================================

_vlm_manager_instance: Optional[VLMManager] = None
_chandra_manager_instance: Optional[ChandraManager] = None


def get_vlm_manager() -> VLMManager:
    """Factory to return the appropriate VLM manager."""
    global _vlm_manager_instance
    if _vlm_manager_instance is None:
        _vlm_manager_instance = VLMManager()
    return _vlm_manager_instance


def get_chandra_manager() -> ChandraManager:
    global _chandra_manager_instance
    if _chandra_manager_instance is None:
        _chandra_manager_instance = ChandraManager()
    return _chandra_manager_instance
