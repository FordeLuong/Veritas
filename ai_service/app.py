# Fix for absolute imports when running from inside the ai_service directory
import os
import sys
current_dir = os.path.dirname(os.path.abspath(__file__))
parent_dir = os.path.dirname(current_dir)
if parent_dir not in sys.path:
    sys.path.insert(0, parent_dir)
if current_dir not in sys.path:
    sys.path.insert(0, current_dir)

# Now it should be safe to import our local modules
try:
    from ai_service.core.prompts import PROMPT_TEMPLATES
except ImportError:
    # Last ditch attempt for direct imports
    import sys
    sys.path.append(current_dir)

import streamlit as st
import pandas as pd
import json
import base64
import requests
from io import BytesIO

# AI Service API Configuration
API_BASE_URL = "http://localhost:8000/api/v1"

# ==============================================================================
# CONFIG & SETUP
# ==============================================================================
st.set_page_config(
    page_title="OCR Portal",
    layout="wide",
    initial_sidebar_state="expanded"
)

# Helper function to decode base64 images from API
def decode_image(b64_str):
    return base64.b64decode(b64_str)

# ==============================================================================
# SIDEBAR
# ==============================================================================
with st.sidebar:
    st.header("Configuration")
    st.subheader("OCR Engine")
    # Engine Mapping
    engine_options = {
        "Vintern VLM": "vintern_vlm",
        "Chandra OCR 2": "chandra",
        "Florence-2 (Large)": "florence_2_large",
        "Florence-2 (Base)": "florence_2_base",
        "GLM-OCR": "glm",
        "Paddle OCR (Standalone)": "paddle",
        "Hybrid OCR": "hybrid",
        "EasyOCR": "easyocr"
    }
    selected_name = st.selectbox("Select Engine", list(engine_options.keys()), index=2)
    selected_engine = engine_options[selected_name]
    
    st.subheader("Functional Mode")
    processing_modes = {
        "Full Extraction (Text + JSON)": "extract",
        "OCR Only (Raw Text - Fast)": "extract/ocr",
        "JSON Only (Structured - Smart)": "extract/json"
    }
    selected_mode_name = st.selectbox("Select Functionality", list(processing_modes.keys()), index=0)
    selected_mode_path = processing_modes[selected_mode_name]
    
    st.divider()
    enable_preprocess = st.checkbox("Enable Image Pre-processing", value=True, help="Áp dụng lọc nhiễu (Denoise) và cân bằng sáng (CLAHE) trước khi đưa vào OCR/VLM.")
    enable_refine = st.checkbox("VLM Context Refinement", value=True, help="Sử dụng VLM để sửa lỗi chính tả và ngữ cảnh từ OCR truyền thống.")
    
    with st.expander("Advanced Preprocessing"):
        use_blur = st.checkbox("Gaussian Blur", value=False)
        blur_k = st.select_slider("Blur Kernel", options=[3, 5, 7, 9], value=5, disabled=not use_blur)
        
        st.divider()
        use_adaptive = st.checkbox("Adaptive Threshold", value=False, help="Giải quyết vấn đề ánh sáng không đều (bị lóa, bóng gương).")
        adapt_block = st.slider("Block Size (Càng lớn càng nét)", 3, 51, 11, 2, disabled=not use_adaptive)
        adapt_c = st.slider("C Constant (Tăng để giảm nhiễu)", -5, 15, 2, 1, disabled=not use_adaptive)
        
        st.divider()
        use_invert = st.checkbox("Auto-Invert (B&W)", value=False, help="Tự động chuyển chữ trắng nền đen thành chữ đen nền trắng.")

    st.subheader("Validation Rules")
    min_confidence = st.slider("Min Confidence", 0.0, 1.0, 0.5, 0.05)
    
    st.divider()
    with st.expander("VLM Prompts Configuration"):
        custom_refine = st.text_area(
            "Refinement Prompt", 
            value="Correct the spelling of this OCR text based on the image.\nOCR: {raw_ocr_text}\nFixed Text:",
            help="Sử dụng {raw_ocr_text} làm placeholder cho văn bản OCR thô."
        )
        custom_fallback = st.text_area(
            "Smart Fallback Prompt", 
            value="Trích xuất JSON cho các trường: {fields_str}\nDựa trên OCR: {raw_text}\nChỉ trả về JSON thuần túy, không định dạng markdown, không giải thích thêm",
            help="Sử dụng {fields_str} và {raw_text} làm placeholders."
        )
        
    with st.sidebar.expander("Fine-tune VLM Prompts"):
        st.info("Cấu chỉnh Prompt riêng cho từng model & tài liệu.")
        from ai_service.core.prompts import PROMPT_TEMPLATES
        
        # Select model and type to edit
        col1, col2 = st.columns(2)
        with col1:
            category = st.selectbox("Model", list(PROMPT_TEMPLATES.keys()), key="vlm_cat")
        with col2:
            dtype = st.selectbox("Doc Type", ["INVOICE", "CONTRACT", "CADASTRAL", "default"], key="vlm_dtype")
        
        model_tpls = PROMPT_TEMPLATES.get(category, PROMPT_TEMPLATES["vintern"])
        tpl = model_tpls.get(dtype, model_tpls.get("default", {}))
        
        # Get actual content
        json_val = tpl.get("json_extraction", model_tpls.get("default", {}).get("json_extraction", ""))
        refine_val = tpl.get("refinement", model_tpls.get("default", {}).get("refinement", ""))
        
        new_json_tpl = st.text_area(f"JSON Prompt ({category} @ {dtype})", value=json_val, height=150)
        new_refine_tpl = st.text_area(f"Refinement Prompt ({category} @ {dtype})", value=refine_val, height=100)
        
        c_num1, c_num2 = st.columns(2)
        with c_num1:
            nt = tpl.get("max_new_tokens", model_tpls.get("default", {}).get("max_new_tokens", 800))
            new_tokens = st.number_input("Max New Tokens", 128, 4096, int(nt), 128, key=f"nt_{category}_{dtype}")
        with c_num2:
            mn = tpl.get("max_num", model_tpls.get("default", {}).get("max_num", 4))
            new_num = st.number_input("Max Tiles (Resolution)", 1, 24, int(mn), 1, key=f"mn_{category}_{dtype}")

        if st.button("Apply Template (Session)"):
            if dtype not in PROMPT_TEMPLATES[category]:
                PROMPT_TEMPLATES[category][dtype] = {}
            PROMPT_TEMPLATES[category][dtype]["json_extraction"] = new_json_tpl
            PROMPT_TEMPLATES[category][dtype]["refinement"] = new_refine_tpl
            PROMPT_TEMPLATES[category][dtype]["max_new_tokens"] = new_tokens
            PROMPT_TEMPLATES[category][dtype]["max_num"] = new_num
            st.success(f"Đã cập nhật prompt & params cho {category} - {dtype}!")

    st.divider()
    st.subheader("Generation Params (VLM)")
    gen_max_tokens = st.slider("Max new tokens", 128, 4096, 2048, 128)
    gen_temperature = st.slider("Temperature", 0.0, 1.0, 0.7, 0.1)
    gen_top_p = st.slider("Top-p (nucleus sampling)", 0.0, 1.0, 0.9, 0.05)
    gen_top_k = st.slider("Top-k", 1, 100, 50, 1)
    gen_repetition_penalty = st.slider("Repetition penalty", 1.0, 2.0, 1.1, 0.1)

    st.divider()
    # Check Backend Status
    try:
        res = requests.get("http://localhost:8000/", timeout=5)
        if res.status_code == 200:
            st.success("API Connected")
        else:
            st.warning("API Connected (Non-200)")
    except requests.exceptions.ReadTimeout:
        st.warning("API is Loading Models...")
    except requests.exceptions.ConnectionError:
        st.error("API Disconnected")
        st.stop()
        
# ==============================================================================
# STYLING & CUSTOM CSS
# ==============================================================================
st.markdown("""
<style>
    @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;600;700&family=Inter:wght@300;400;500;600&display=swap');

    :root {
        --primary-gradient: linear-gradient(135deg, #6366f1 0%, #a855f7 100%);
        --accent-gradient: linear-gradient(135deg, #f43f5e 0%, #fb923c 100%);
        --surface-color: #1e1e2e;
        --bg-color: #0f172a;
        --card-bg: rgba(30, 41, 59, 0.7);
        --text-main: #f8fafc;
        --text-muted: #94a3b8;
    }

    .main { 
        background-color: var(--bg-color); 
        color: var(--text-main);
        font-family: 'Inter', sans-serif;
    }
    
    h1, h2, h3, .stMetric label {
        font-family: 'Outfit', sans-serif !important;
        font-weight: 700 !important;
        background: var(--primary-gradient);
        -webkit-background-clip: text;
        -webkit-text-fill-color: transparent;
    }

    .stMetric { 
        background: var(--card-bg); 
        backdrop-filter: blur(10px);
        padding: 20px; 
        border-radius: 16px; 
        border: 1px solid rgba(255,255,255,0.1);
        box-shadow: 0 4px 15px rgba(0,0,0,0.3);
        transition: transform 0.2s ease;
    }
    .stMetric:hover { transform: translateY(-5px); }

    .st-emotion-cache-1vt458s { 
        background-color: rgba(15, 23, 42, 0.95); 
        border-right: 1px solid rgba(255,255,255,0.05); 
    }

    div.stButton > button:first-child { 
        background: var(--primary-gradient);
        color: white; 
        font-weight: 600; 
        border: none; 
        border-radius: 12px;
        padding: 0.5rem 2rem;
        box-shadow: 0 4px 15px rgba(99, 102, 241, 0.4);
        transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
        text-transform: uppercase;
        letter-spacing: 0.5px;
    }
    div.stButton > button:first-child:hover {
        opacity: 0.9;
        transform: scale(1.02);
        box-shadow: 0 6px 20px rgba(99, 102, 241, 0.6);
    }

    .full-text-box { 
        background: var(--surface-color); 
        padding: 24px; 
        border-radius: 16px; 
        border-left: 6px solid #6366f1;
        font-family: 'Monaco', 'Consolas', monospace; 
        color: #e2e8f0; 
        line-height: 1.6; 
        max-height: 500px; 
        overflow-y: auto;
        box-shadow: inset 0 2px 10px rgba(0,0,0,0.5);
    }

    .status-badge { 
        padding: 6px 12px; 
        border-radius: 8px; 
        font-weight: 600; 
        font-size: 0.85em;
        display: inline-block;
        margin-bottom: 8px;
    }
    .badge-success { background: rgba(34, 197, 94, 0.1); color: #4ade80; border: 1px solid rgba(34, 197, 94, 0.2); }
    .badge-warning { background: rgba(245, 158, 11, 0.1); color: #fbbf24; border: 1px solid rgba(245, 158, 11, 0.2); }

    .stTabs [data-baseweb="tab-list"] {
        gap: 12px;
        background-color: transparent;
    }
    .stTabs [data-baseweb="tab"] {
        height: 50px;
        white-space: pre-wrap;
        background-color: var(--card-bg);
        border-radius: 12px 12px 0px 0px;
        color: var(--text-muted);
        border: 1px solid rgba(255,255,255,0.05);
        padding: 0 24px;
        transition: all 0.2s ease;
    }
    .stTabs [aria-selected="true"] {
        background: var(--primary-gradient) !important;
        color: white !important;
        border: none !important;
    }

    /* --- HISTORY PAGE STYLING --- */
    .search-container {
        background: white;
        border-radius: 12px;
        padding: 8px 16px;
        display: flex;
        align-items: center;
        gap: 12px;
        box-shadow: 0 4px 15px rgba(0,0,0,0.1);
        margin-bottom: 2rem;
        color: #334155;
    }

    .search-filter {
        border-right: 1px solid #e2e8f0;
        padding-right: 12px;
        font-weight: 500;
        display: flex;
        align-items: center;
        gap: 4px;
        cursor: pointer;
    }

    .search-input-box {
        flex-grow: 1;
        border: none !important;
        outline: none !important;
        font-size: 1rem;
        padding: 8px;
        color: #334155;
    }

    .search-btn {
        background: var(--primary-gradient);
        width: 40px;
        height: 40px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: white;
        cursor: pointer;
        transition: transform 0.2s;
    }
    .search-btn:hover { transform: scale(1.05); }

    .history-card {
        background: white;
        border-radius: 12px;
        border: 1px solid #e2e8f0;
        overflow: hidden;
        margin-bottom: 1rem;
    }

    .history-table {
        width: 100%;
        border-collapse: collapse;
        color: #334155;
    }

    .history-table th {
        background: #f8fafc;
        padding: 12px 16px;
        text-align: left;
        font-weight: 600;
        border-bottom: 1px solid #e2e8f0;
        color: #64748b;
    }

    .history-table td {
        padding: 16px;
        border-bottom: 1px solid #f1f5f9;
        vertical-align: middle;
    }

    .btn-action {
        padding: 6px 12px;
        border-radius: 6px;
        font-size: 0.85rem;
        font-weight: 500;
        cursor: pointer;
        border: none;
        transition: opacity 0.2s;
        margin-right: 8px;
    }

    .btn-detail { background: #1e293b; color: white; }
    .btn-extract { background: #ef4444; color: white; }
    .btn-action:hover { opacity: 0.85; }

    [data-testid="stHeader"] {
        background: rgba(0,0,0,0) !important;
    }
</style>
""", unsafe_allow_html=True)

# ==============================================================================
# MAIN PAGE
# ==============================================================================
st.markdown("""
<div style="background: var(--primary-gradient); padding: 2rem; border-radius: 20px; margin-bottom: 2rem; box-shadow: 0 10px 30px rgba(99, 102, 241, 0.2);">
    <h1 style="color: white; margin: 0; font-size: 2.5rem;">📜 Cadastral Intelligence</h1>
    <p style="color: rgba(255,255,255,0.8); margin-top: 0.5rem; font-size: 1.1rem;">AI-Powered Land Certificate Digitization & Analysis System</p>
</div>
""", unsafe_allow_html=True)

# Top-level application tabs
tab_extract, tab_address, tab_chat, tab_history, tab_compare, tab_preprocess, tab_audit = st.tabs([
    "Trích xuất & Số hóa", 
    "Chuyển đổi Địa chỉ",
    "Trợ lý AI (VLM)", 
    "Truy vết lịch sử",
    "Đối chiếu Hồ sơ", 
    "Tiền xử lý Ảnh",
    "Thống kê & Quản trị"
])

# ==========================================================
# TAB 1: EXTRACTION & DIGITIZATION
# ==========================================================
with tab_extract:
    st.header("Tải lên Tài liệu")
    uploaded_file = st.file_uploader("Upload Document (Image/PDF/DOCX)", type=['png', 'jpg', 'jpeg', 'pdf', 'docx'], key="main_upload")

    if uploaded_file is not None:
        # Reset state if a new file is uploaded
        if "current_doc_name" not in st.session_state or st.session_state.current_doc_name != uploaded_file.name:
            st.session_state.current_doc_name = uploaded_file.name
            st.session_state.extraction_data = None
            st.session_state.validation_data = None
            st.session_state.vlm_chat_history = []
            st.session_state.file_bytes = uploaded_file.getvalue()

        if st.button("Process Document"):
            with st.spinner("Đang chạy luồng OCR & Trích xuất..."):
                try:
                    # Step 1: Extract API Call
                    files = {"file": (uploaded_file.name, st.session_state.file_bytes, uploaded_file.type)}
                    data = {
                        "engine": selected_engine, 
                        "refine": enable_refine, 
                        "preprocess": enable_preprocess,
                        "use_blur": use_blur,
                        "blur_kernel": blur_k,
                        "use_adaptive": use_adaptive,
                        "adaptive_block_size": adapt_block,
                        "adaptive_c": adapt_c,
                        "use_invert": use_invert,
                        "custom_refine_prompt": custom_refine,
                        "custom_fallback_prompt": custom_fallback
                    }
                    res_ext = requests.post(f"{API_BASE_URL}/document/{selected_mode_path}", files=files, data=data, timeout=600)
                    
                    if res_ext.status_code == 200:
                        st.session_state.extraction_data = res_ext.json()
                        st.success(f"Xử lý '{selected_mode_name}' thành công!")
                        
                        # Step 2: Validate API Call (Only if JSON is present)
                        ext_data = st.session_state.extraction_data
                        if "extracted_data" in ext_data and ext_data["extracted_data"]:
                            val_payload = {
                                "document_type": ext_data["document_type"],
                                "extracted_data": ext_data["extracted_data"],
                                "min_confidence": min_confidence,
                                "doc_name": uploaded_file.name,
                                "engine": selected_engine,
                                "inference_time": ext_data["processing_time"]
                            }
                            
                            with st.spinner("Đang xác thực thông tin..."):
                                res_val = requests.post(f"{API_BASE_URL}/document/validate", json=val_payload, timeout=600)
                                if res_val.status_code == 200:
                                    st.session_state.validation_data = res_val.json()["validation"]
                                else:
                                    st.error(f"Lỗi Validation: {res_val.text}")
                        else:
                            st.session_state.validation_data = None # Reset validation for OCR-only mode
                    else:
                        st.error(f"Lỗi API: {res_ext.text}")
                        
                except Exception as e:
                    st.error(f"Lỗi hệ thống: {e}")
                    
        # Render the Results if available
        if st.session_state.extraction_data is not None: # validation_data can be None in OCR mode
            data = st.session_state.extraction_data
            val = st.session_state.validation_data
            
            col_left, col_right = st.columns([1, 1])
            
            with col_left:
                st.subheader("Bản gốc & Kết quả OCR")
                # Show Base64 processed image from API backend
                processed_b64 = data.get("images", {}).get("processed_b64")
                if processed_b64:
                    st.image(decode_image(processed_b64), width='stretch', caption=f"Engine: {data.get('ocr', {}).get('engine', 'Unknown')} | Time: {data.get('ocr', {}).get('inference_time_ms', 0)}ms")
                
                # ✨ NEW: Show Paddle Heatmap if available
                heatmap_b64 = data.get("ocr", {}).get("heatmap_b64")
                if heatmap_b64:
                    st.divider()
                    st.subheader("Paddle Detection Heatmap")
                    st.image(decode_image(heatmap_b64), width='stretch', caption="Probability Map (DBNet)")
                
                if "ocr" in data:
                    with st.expander("Xem văn bản trích xuất", expanded=(selected_mode_path == "extract/ocr")):
                        ocr_engine = data.get("ocr", {}).get("engine", "").lower()
                        full_text = data["ocr"]["full_text"]
                        st.markdown(f'<div class="full-text-box">{full_text}</div>', unsafe_allow_html=True)
                else:
                    st.info("Chế độ JSON Only không trả về văn bản thô.")

            with col_right:
                # Latencies (Show in all modes if available)
                if "latency_breakdown_ms" in data:
                    st.markdown("---")
                    st.markdown("### Thời gian xử lý hệ thống")
                    lats = data["latency_breakdown_ms"]
                    metrics_map = [
                        ("Tiền xử lý", "preprocessing"),
                        ("Phân loại", "classification"),
                        ("OCR Engine", "ocr_engine"),
                        ("Refinement", "refinement"),
                        ("Trích xuất", "field_extraction"),
                        ("AI Fallback", "ai_fallback"),
                        ("Tổng cộng", "total")
                    ]
                    
                    # Responsive column layout
                    cols = st.columns(len(metrics_map))
                    for i, (label, key) in enumerate(metrics_map):
                        with cols[i]:
                            # Convert ms to seconds for better readability
                            val_ms = lats.get(key, 0)
                            val_s = val_ms / 1000.0
                            st.metric(label, f"{val_s:.2f} s")
                    st.markdown("---")

                # Results conditional rendering
                ext_dict = data.get("extracted_data")
                if ext_dict and isinstance(ext_dict, dict):
                    if data.get("document_type") == "CADASTRAL":
                        # CADASTRAL DASHBOARD
                        st.markdown(f"### <span class='status-badge badge-success'>✓ Verified Certificate</span>", unsafe_allow_html=True)
                        st.subheader("Dashboard Kết quả (AI Insights)")
                        
                        m1, m2, m3 = st.columns(3)
                        
                        # Handle recursive value access for confidence wrappers
                        def get_val(d, keys, default="N/A"):
                            curr = d
                            for k in keys:
                                if isinstance(curr, dict):
                                    # If the field itself is wrapped in {"value": ...} and the key isn't here
                                    if "value" in curr and k not in curr:
                                        curr = curr["value"]
                                    if isinstance(curr, dict):
                                        curr = curr.get(k, {})
                                    else:
                                        return default
                                else:
                                    return default
                            
                            # ✨ NEW: Handle Address Object {"dia_chi_goc": ..., "dia_chi_moi": ...}
                            if isinstance(curr, dict) and "dia_chi_moi" in curr:
                                return curr["dia_chi_moi"]
                            
                            # Handle standard confidence wrappers
                            if isinstance(curr, dict) and "value" in curr:
                                return curr["value"]
                                
                            return curr if curr and not isinstance(curr, dict) else default

                        owner_data = get_val(ext_dict, ["chu_so_huu"], [])
                        # Chấp nhận cả list chủ sở hữu hoặc single owner
                        if isinstance(owner_data, list) and len(owner_data) > 0:
                            owner = owner_data[0].get("ho_ten", "N/A")
                        else:
                            owner = get_val(ext_dict, ["chu_so_huu", "ho_ten"])
                        parcel = get_val(ext_dict, ["thua_dat", "thua_dat_so"])
                        
                        # Prioritize new area from Section IV if available
                        area_new = get_val(ext_dict, ["thua_dat", "dien_tich_do_dac_moi"])
                        area_legal = get_val(ext_dict, ["thua_dat", "dien_tich_phap_ly"])
                        area = area_new if area_new != "N/A" else area_legal
                        
                        m1.metric("Chủ sở hữu", owner)
                        m2.metric("Số thửa/tờ", f"Thửa {parcel}")
                        m3.metric("Diện tích", area)

                        # Detailed Tabs
                        d_tabs = st.tabs([
                            "👤 Định danh", "🏠 Thửa đất & Nhà", "🔄 Biến động", "📍 Tọa độ (ECC)", "🛠️ Raw JSON"
                        ])

                        with d_tabs[0]:
                            st.write("### Thông tin Giấy chứng nhận & Chủ sở hữu")
                            st.json(ext_dict.get("thong_tin_gcn", {}))
                            st.json(ext_dict.get("chu_so_huu", {}))

                        with d_tabs[1]:
                            st.write("### Chi tiết Thửa đất & Tài sản")
                            st.json(ext_dict.get("thua_dat", {}))
                            st.json(ext_dict.get("nha_o", {}))

                        with d_tabs[2]:
                            st.write("### Lịch sử Biến động & Thế chấp")
                            history_raw = ext_dict.get("lich_su_bien_dong", [])
                            # Handle both flat list and nested {"value": [...]}
                            history = history_raw["value"] if isinstance(history_raw, dict) and "value" in history_raw else history_raw
                            if history and isinstance(history, list):
                                st.table(history)
                            else:
                                st.info("Không có dữ liệu biến động.")

                        with d_tabs[3]:
                            st.write("### Bảng liệt kê tọa độ góc ranh")
                            coords_raw = ext_dict.get("bang_toa_do_goc_ranh", {})
                            segments = coords_raw.get("segments", [])
                            
                            if segments:
                                st.success("Tìm thấy bảng tọa độ (Định dạng Segments)")
                                # Hiển thị dataframe cho segments
                                seg_df = pd.DataFrame(segments)
                                # Rename columns for better UI
                                seg_df.columns = ["Từ", "Đến", "X1", "Y1", "X2", "Y2", "Cạnh (OCR)", "Cạnh (Tính)", "Sai số (m)"]
                                st.dataframe(seg_df, width='stretch')
                                
                                # 🗺️ TÍCH HỢP BẢN ĐỒ LEAFLET
                                wgs_pos = ext_dict.get("thua_dat", {}).get("wgs84_pos")
                                if wgs_pos:
                                    st.divider()
                                    st.write("### Vị trí trên bản đồ địa chính")
                                    lat, lng = wgs_pos["lat"], wgs_pos["lng"]
                                    st.markdown(f"🌍 **Tọa độ địa lý:** `{lat}, {lng}`")
                                    
                                    leaflet_html = f"""
                                    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
                                    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
                                    <div id="map" style="height: 400px; border-radius: 12px; border: 2px solid rgba(255,255,255,0.1);"></div>
                                    <script>
                                        var map = L.map('map').setView([{lat}, {lng}], 17);
                                        L.tileLayer('https://{{s}}.tile.openstreetmap.org/{{z}}/{{x}}/{{y}}.png', {{
                                            attribution: '© OpenStreetMap'
                                        }}).addTo(map);
                                        L.marker([{lat}, {lng}]).addTo(map)
                                            .bindPopup('<b>Vị trí thửa đất</b><br>Tọa độ: {lat}, {lng}')
                                            .openPopup();
                                    </script>
                                    """
                                    st.components.v1.html(leaflet_html, height=420)
                            else:
                                st.warning("Không tìm thấy bảng tọa độ hoặc dữ liệu cạnh.")
                        with d_tabs[4]:
                            st.json(ext_dict)

                    else:
                        # GENERIC DASHBOARD (Fallover)
                        st.subheader("Results Dashboard")
                        st.info(f"Type: **{data.get('document_type', 'N/A')}**")
                        g_tabs = st.tabs(["Table View", "JSON View", "Line Items"])
                        with g_tabs[0]:
                            df_data = []
                            for k, v in ext_dict.items():
                                if k == "line_items": continue
                                val_v = v.get("value") if isinstance(v, dict) else v
                                if not isinstance(val_v, (dict, list)):
                                    df_data.append({"Field": k, "Value": str(val_v)})
                            if df_data: st.dataframe(pd.DataFrame(df_data), width='stretch')
                            else: st.info("No simple fields. Check JSON View.")
                        with g_tabs[1]:
                            st.json(ext_dict)
                        with g_tabs[2]:
                            line_items_data = ext_dict.get("line_items", {})
                            items_list = line_items_data.get("value", []) if isinstance(line_items_data, dict) else []
                            if items_list: st.dataframe(pd.DataFrame(items_list), width='stretch')
                            else: st.info("No line items detected.")

                    # Common Footer for Results
                    summary = ext_dict.get("consultation_summary", {}).get("value") if isinstance(ext_dict.get("consultation_summary"), dict) else None
                    if summary:
                        st.markdown("### Tư vấn (Vector Ready)")
                        st.info(summary)

                    # Extraction Table
                    df_data = []
                    for k, v in ext_dict.items():
                        if k in ["line_items", "images", "ocr"]:
                            continue
                        
                        # Robustly extract value and confidence
                        if isinstance(v, dict) and 'value' in v:
                            f_v = v['value']
                            conf = v.get('confidence', 1.0)
                        else:
                            f_v = v
                            conf = 1.0
                            
                        # Format value for display
                        if isinstance(f_v, (dict, list)):
                            f_v_str = f"{len(f_v)} items" if isinstance(f_v, list) else "Structured Data"
                        else:
                            f_v_str = str(f_v) if f_v is not None else ""

                        df_data.append({
                            "Truong du lieu": k,
                            "Gia tri": f_v_str,
                            "Do tin cay": f"{conf*100:.1f}%"
                        })
                    if df_data:
                        st.dataframe(pd.DataFrame(df_data), width='stretch')

                    # Line Items Table (if available)
                    line_items_data = ext_dict.get("line_items", {})
                    items_list = line_items_data.get("value", [])
                    if items_list and len(items_list) > 0:
                        st.subheader(f"Bang chi tiet hang hoa ({line_items_data.get('count', 0)} dong)")
                        items_df = pd.DataFrame(items_list)
                        
                        # Styling function
                        def highlight_math_errors(row):
                            try:
                                # Use internal names for logic
                                qty = float(row["quantity"]) if "quantity" in row and row["quantity"] is not None else 0
                                price = float(row["unit_price"]) if "unit_price" in row and row["unit_price"] is not None else 0
                                total = float(row["line_total"]) if "line_total" in row and row["line_total"] is not None else 0
                                is_err = row.get("is_math_error", False) if hasattr(row, 'get') else False
                                if is_err or (abs((qty * price) - total) > (total * 0.01 + 10) and total > 0):
                                    return ['background-color: rgba(255, 0, 0, 0.2)'] * len(row)
                            except:
                                pass
                            return [''] * len(row)

                        styled_df = items_df.style.apply(highlight_math_errors, axis=1)
                        st.dataframe(styled_df, width='stretch')
                        items_sum = line_items_data.get("sum")
                        if items_sum:
                            st.metric("Tong cong (Line Items)", f"{items_sum:,.0f}")
                else:
                    st.info("Chế độ OCR Only không trả về dữ liệu cấu trúc JSON.")
                
# ==========================================================
# TAB: ADDRESS CONVERSION
# ==========================================================
with tab_address:
    st.header("Chuyển đổi Địa chỉ Hành chính")
    st.markdown("Chuyển đổi tên địa danh cũ/lịch sử sang địa giới hành chính hiện đại (2024-2025).")
    
    with st.expander("Hướng dẫn & Ví dụ", expanded=True):
        st.write("""
        Hệ thống sử dụng **Qdrant Vector DB** chứa hơn 11,000 đơn vị hành chính qua các thời kỳ:
        - **Hà Tây** -> Hà Nội
        - **Sông Bé** -> Bình Dương/Bình Phước
        - **Hà Bắc** -> Bắc Ninh/Bắc Giang
        - Các xã/phường sáp nhập tại TP.HCM, Hà Nội...
        """)
        st.code("Ví dụ: Xã Hòa Thạch, Huyện Quốc Oai, Tỉnh Hà Tây", language="text")

    addr_input = st.text_input("Nhập địa chỉ cần chuyển đổi:", placeholder="VD: 123 Đường ABC, Xã Hòa Thạch, Huyện Quốc Oai, Tỉnh Hà Tây")
    use_ai_refine = st.checkbox("Sử dụng AI Refinement (VLM)", value=False, help="Sử dụng LLM để xử lý các trường hợp phức tạp hơn nếu đối chiếu logic thất bại.")
    
    if st.button("Chuyển đổi ngay", width='stretch'):
        if not addr_input:
            st.warning("Vui lòng nhập địa chỉ.")
        else:
            with st.spinner("Đang truy vấn Graph địa giới..."):
                try:
                    payload = {"address": addr_input, "ai_refine": use_ai_refine}
                    res_addr = requests.post(f"{API_BASE_URL}/address/convert", json=payload, timeout=30)
                    
                    if res_addr.status_code == 200:
                        addr_data = res_addr.json()
                        
                        st.success("Chuyển đổi thành công!")
                        
                        c1, c2 = st.columns(2)
                        with c1:
                            st.markdown("### Địa chỉ Gốc")
                            st.info(addr_data["original_address"])
                        with c2:
                            st.markdown("### Địa chỉ Hiện tại")
                            st.success(addr_data["converted_address"])
                        
                        if addr_data.get("changes_detected"):
                            st.markdown("### Các thay đổi phát hiện")
                            for change in addr_data["changes_detected"]:
                                st.write(f"- {change}")
                        else:
                            st.info("Không phát hiện thay đổi hành chính lớn (Địa chỉ có thể đã là hiện đại).")
                            
                    else:
                        st.error(f"Lỗi API: {res_addr.text}")
                except Exception as e:
                    st.error(f"Lỗi kết nối: {e}")

# ==========================================================
# TAB 2: VLM CHATBOT
# ==========================================================
with tab_chat:
    st.header(f"Trợ lý AI ({selected_name})")
    st.info(f"Trò chuyện trực tiếp với {selected_name} về nội dung tài liệu đang mở.")
    
    if "extraction_data" not in st.session_state or st.session_state.extraction_data is None:
        st.warning("Vui lòng tải lên tài liệu ở tab 'Trích xuất & Số hóa' trước.")
    else:
        file_name = st.session_state.get("current_doc_name", "Tài liệu")
        st.markdown(f"**Đang phân tích:** `{file_name}`")

        if "vlm_chat_history" not in st.session_state:
            st.session_state.vlm_chat_history = []
        
        # Display chat messages
        for message in st.session_state.vlm_chat_history:
            with st.chat_message(message["role"]):
                st.markdown(message["content"])
                
        # Chat input
        if prompt := st.chat_input("Hỏi VLM về tài liệu này..."):
            with st.chat_message("user"):
                st.markdown(prompt)
                
            # Build Context History
            formatted_history = []
            user_msg = None
            for msg in st.session_state.vlm_chat_history:
                if msg["role"] == "user":
                    user_msg = msg["content"]
                elif msg["role"] == "assistant" and user_msg is not None:
                    formatted_history.append((user_msg, msg["content"]))
                    user_msg = None
            
            st.session_state.vlm_chat_history.append({"role": "user", "content": prompt})
            
            with st.chat_message("assistant"):
                with st.spinner("Đang kết nối đến API VLM..."):
                    try:
                        files = {"file": (file_name, st.session_state.file_bytes, uploaded_file.type)}
                        data = {
                            "prompt": prompt,
                            "history": json.dumps(formatted_history),
                            "engine": selected_engine,
                            "temperature": gen_temperature,
                            "top_p": gen_top_p,
                            "top_k": gen_top_k,
                            "repetition_penalty": gen_repetition_penalty,
                            "max_new_tokens": gen_max_tokens
                        }
                        
                        res_chat = requests.post(f"{API_BASE_URL}/vlm/chat", files=files, data=data, timeout=600)
                        if res_chat.status_code == 200:
                            response_text = res_chat.json()["response"]
                            st.markdown(response_text)
                            st.session_state.vlm_chat_history.append({"role": "assistant", "content": response_text})
                        else:
                            st.error(f"Lỗi VLM API: {res_chat.text}")
                    except Exception as e:
                        st.error(f"Không thể gọi VLM API: {e}")

# ==========================================================
# TAB: HISTORY TRACKING
# ==========================================================
with tab_history:
    st.markdown('<div style="height: 1rem;"></div>', unsafe_allow_html=True)
    
    h_sub_tabs = st.tabs(["Hợp đồng", "Hóa đơn", "Giấy tờ địa chính"])
    
    with h_sub_tabs[0]:
        st.info("Tính năng đang được phát triển cho Hợp đồng.")
        
    with h_sub_tabs[1]:
        st.info("Tính năng đang được phát triển cho Hóa đơn.")
        
    with h_sub_tabs[2]:
        # Search Bar UI matching the image
        st.markdown("""
        <div class="search-container">
            <div class="search-filter">Số tờ/thửa <span style="font-size: 0.7em;">▼</span></div>
            <div class="search-filter">Số GCN <span style="font-size: 0.7em;">▼</span></div>
            <div class="search-filter">Chủ sở hữu <span style="font-size: 0.7em;">▼</span></div>
            <input type="text" class="search-input-box" placeholder="Nhập từ khóa tìm kiếm (Số tờ, số thửa, tên...)" id="hist_search_input">
            <div class="search-btn">🔍</div>
        </div>
        """, unsafe_allow_html=True)
        
        # Logic to fetch data
        col_s1, col_s2, col_s3 = st.columns([1, 1, 4])
        with col_s1:
            search_type = st.selectbox("Lọc theo", ["Tất cả", "Số tờ/thửa", "Số GCN", "Chủ sở hữu"], label_visibility="collapsed")
        with col_s3:
            search_query = st.text_input("Tìm kiếm lịch sử Giấy tờ địa chính", placeholder="Nhập thông tin cần tìm...", label_visibility="collapsed")
        
        if st.button("Tìm kiếm", key="btn_hist_search"):
            with st.spinner("Đang truy vấn lịch sử từ Qdrant..."):
                try:
                    params = {"doc_type": "CADASTRAL", "limit": 20}
                    if search_query:
                        params["q"] = search_query
                    
                    res_h = requests.get(f"{API_BASE_URL}/document/history", params=params)
                    if res_h.status_code == 200:
                        st.session_state.history_data = res_h.json()["data"]
                    else:
                        st.error("Không thể lấy lịch sử từ máy chủ.")
                except Exception as e:
                    st.error(f"Lỗi kết nối: {e}")
        
        # Display Table
        hist_list = st.session_state.get("history_data", [])
        
        if hist_list:
            # Prepare data for display
            display_data = []
            for item in hist_list:
                ext = item.get("extracted_data", {})
                
                # Owner
                owner_raw = ext.get("chu_so_huu", {})
                if isinstance(owner_raw, list) and len(owner_raw) > 0:
                    owner_name = owner_raw[0].get("ho_ten", "N/A")
                elif isinstance(owner_raw, dict):
                    owner_name = owner_raw.get("ho_ten", "N/A")
                else:
                    owner_name = "N/A"
                
                # GCN
                gcn_no = ext.get("thong_tin_gcn", {}).get("so_phat_hanh", "N/A")
                if gcn_no == "N/A":
                    gcn_no = ext.get("thong_tin_chung", {}).get("so_phat_hanh_gcn", "N/A")
                
                # Address & Area from Parcel
                parcel = ext.get("thua_dat", {})
                addr = parcel.get("dia_chi", "N/A")
                if isinstance(addr, dict): addr = addr.get("dia_chi_moi", addr.get("dia_chi_goc", "N/A"))
                
                area = parcel.get("dien_tich_do_dac_moi")
                if not area or area == "N/A":
                    area = parcel.get("dien_tich_phap_ly", "N/A")
                
                land_type = parcel.get("muc_dich_su_dung", "N/A")
                
                display_data.append({
                    "Số GCN": gcn_no,
                    "Chủ sở hữu": owner_name,
                    "Địa chỉ": addr,
                    "Diện tích": area,
                    "Loại đất": land_type,
                    "raw": item
                })
            
            # Custom Table Rendering
            st.markdown('<div class="history-card">', unsafe_allow_html=True)
            head_cols = ["Số GCN", "Chủ sở hữu", "Địa chỉ", "Diện tích", "Loại đất", "Hành động"]
            
            # Start Table
            table_html = f"""
            <table class="history-table">
                <thead>
                    <tr>
                        {"".join([f"<th>{h}</th>" for h in head_cols])}
                    </tr>
                </thead>
                <tbody>
            """
            
            for i, row in enumerate(display_data):
                table_html += f"""
                    <tr>
                        <td>{row['Số GCN']}</td>
                        <td>{row['Chủ sở hữu']}</td>
                        <td style="max-width: 250px;">{row['Địa chỉ']}</td>
                        <td>{row['Diện tích']}</td>
                        <td>{row['Loại đất']}</td>
                        <td>
                            <button class="btn-action btn-detail" onclick="console.log('view_{i}')">Xem chi tiết</button>
                            <button class="btn-action btn-extract" onclick="console.log('extract_{i}')">Trích lục</button>
                        </td>
                    </tr>
                """
            
            table_html += "</tbody></table></div>"
            st.markdown(table_html, unsafe_allow_html=True)
            
            # Since buttons in HTML don't trigger Streamlit actions easily without extra JS/Components,
            # I'll add a simple selectbox for 'In-depth View' below the table for now.
            st.divider()
            selected_doc = st.selectbox("Chọn hồ sơ để xem chi tiết đầy đủ:", 
                                       options=range(len(display_data)), 
                                       format_func=lambda x: f"{display_data[x]['Số GCN']} - {display_data[x]['Chủ sở hữu']}")
            
            if st.button("Mở hồ sơ"):
                st.session_state.extraction_data = display_data[selected_doc]["raw"]
                st.session_state.current_doc_name = display_data[selected_doc]["raw"].get("doc_name", "Lịch sử")
                st.info(f"Đã mở hồ sơ: {display_data[selected_doc]['Số GCN']}. Quay lại tab 'Trích xuất' để xem chi tiết.")
        else:
            st.info("Chưa có dữ liệu lịch sử tìm kiếm.")

# ==========================================================
# TAB 4: DOCUMENT COMPARISON
# ==========================================================
with tab_compare:
    st.header("Đối chiếu Hồ sơ")
    st.markdown("So sánh nội dung thông qua Compare API.")
    
    c1, c2 = st.columns(2)
    with c1:
        file_a = st.file_uploader("Nguồn A (Image/DOCX)", type=['png', 'jpg', 'jpeg', 'docx'], key="file_a")
    with c2:
        file_b = st.file_uploader("Nguồn B (Image/DOCX)", type=['png', 'jpg', 'jpeg', 'docx'], key="file_b")
        
    if file_a and file_b:
        if st.button("So sánh A vs B qua API", use_container_width=True):
            st.divider()
            with st.spinner("Đang gửi yêu cầu đối chiếu lên Server..."):
                try:
                    files = {
                        "file_a": (file_a.name, file_a.getvalue(), file_a.type),
                        "file_b": (file_b.name, file_b.getvalue(), file_b.type)
                    }
                    data = {"ocr_engine": selected_engine}
                    res_comp = requests.post(f"{API_BASE_URL}/document/compare", files=files, data=data, timeout=600)
                    
                    if res_comp.status_code == 200:
                        comp_data = res_comp.json()
                        type_a, type_b = comp_data["source_a"]["type"], comp_data["source_b"]["type"]
                        text_a, text_b = comp_data["source_a"]["raw_text"], comp_data["source_b"]["raw_text"]
                        
                        st.write(f"**Nguồn A ({type_a})** vs **Nguồn B ({type_b})**")
                        st.components.v1.html(comp_data["diff_html"], height=600, scrolling=True)
                        
                        with st.expander("Xem văn bản thô (Raw Text)"):
                            st.text("--- NGUỒN A ---")
                            st.text(text_a)
                            st.text("--- NGUỒN B ---")
                            st.text(text_b)
                    else:
                        st.error(f"Lỗi API: {res_comp.text}")
                except Exception as e:
                    st.error(f"Lỗi kết nối: {e}")

# ==========================================================
# TAB 5: IMAGE PREPROCESSING
# ==========================================================
with tab_preprocess:
    st.header("Thanh công cụ Tiền xử lý Ảnh")
    st.markdown("Tinh chỉnh các thuật toán xử lý ảnh số trước khi đưa hồ sơ vào OCR/VLM.")
    
    col_ctrl, col_view = st.columns([1, 2])
    
    with col_ctrl:
        st.subheader("Tải ảnh & Cấu hình")
        prep_img_file = st.file_uploader("Chọn ảnh cần xử lý", type=['png', 'jpg', 'jpeg'], key="prep_upload")
        
        st.divider()
        st.write("### Các bước xử lý")
        
        p_denoise = st.checkbox("Denoise (Lọc nhiễu)", value=True, help="Khử nhiễu hột từ scanner.")
        p_clahe = st.checkbox("CLAHE (Cân bằng sáng)", value=True, help="Tăng độ tương phản ranh giới chữ.")
        p_sharpen = st.checkbox("Sharpen (Làm nét)", value=False)
        p_deskew = st.checkbox("Deskew (Chống nghiêng)", value=False)
        p_binarize = st.checkbox("Binarize (Nhị phân)", value=False)
        
        st.divider()
        p_blur = st.checkbox("Gaussian Blur (Làm mờ)", value=False)
        p_blur_k = st.select_slider("Blur Kernel", options=[3, 5, 7, 9], value=5, disabled=not p_blur, key="p_blur_k")
        
        st.divider()
        p_adapt = st.checkbox("Adaptive Thresh (Ngưỡng thích nghi)", value=False)
        p_block = st.slider("Block Size", 3, 51, 11, 2, disabled=not p_adapt, key="p_block")
        p_c = st.slider("C Value", -5, 15, 2, 1, disabled=not p_adapt, key="p_c")
        
        st.divider()
        p_invert = st.checkbox("Auto-Invert (Đảo ngược màu)", value=False)
        
        if st.button("Áp dụng xử lý ✨", use_container_width=True):
            if not prep_img_file:
                st.warning("Vui lòng tải ảnh lên trước.")
            else:
                with st.spinner("Đang chạy thuật toán..."):
                    try:
                        # Prepare steps list
                        active_steps = []
                        if p_denoise: active_steps.append("denoise")
                        if p_clahe: active_steps.append("clahe")
                        if p_sharpen: active_steps.append("sharpen")
                        if p_deskew: active_steps.append("deskew")
                        if p_binarize: active_steps.append("binarize")
                        
                        files = {"file": (prep_img_file.name, prep_img_file.getvalue(), prep_img_file.type)}
                        data = {
                            "steps": ",".join(active_steps),
                            "use_blur": p_blur,
                            "blur_kernel": p_blur_k,
                            "use_adaptive": p_adapt,
                            "adaptive_block_size": p_block,
                            "adaptive_c": p_c,
                            "use_invert": p_invert
                        }
                        
                        res_p = requests.post(f"{API_BASE_URL}/image/preprocess", files=files, data=data, timeout=30)
                        
                        if res_p.status_code == 200:
                            st.session_state.prep_result = res_p.json()
                            st.success("Đã xử lý xong!")
                        else:
                            st.error(f"Lỗi: {res_p.text}")
                    except Exception as pe:
                        st.error(f"Lỗi kết nối API: {pe}")
    
    with col_view:
        if prep_img_file:
            st.subheader("So sánh kết quả")
            c_orig, c_proc = st.columns(2)
            
            with c_orig:
                st.write("**Bản gốc**")
                st.image(prep_img_file.getvalue(), use_container_width=True)
            
            with c_proc:
                st.write("**Đã qua xử lý**")
                if "prep_result" in st.session_state:
                    p_data = st.session_state.prep_result
                    st.image(decode_image(p_data["image_b64"]), use_container_width=True)
                    
                    st.info(f"Các bước đã áp dụng: `{', '.join(p_data.get('applied_steps', []))}`")
                    st.write(f"Size: `{p_data.get('original_shape')}` ➔ `{p_data.get('processed_shape')}`")
                else:
                    st.info("Nhấn 'Áp dụng xử lý' để xem kết quả.")
        else:
            st.info("Hãy tải một bức ảnh lên để thấy sự khác biệt.")

# ==========================================================
# TAB 4: AUDIT & METRICS
# ==========================================================
with tab_audit:
    st.header("Thống kê & Quản trị API")
    if st.button("Làm mới Metrics"):
        pass

    try:
        res_metrics = requests.get(f"{API_BASE_URL}/metrics", timeout=600)
        if res_metrics.status_code == 200:
            data_metrics = res_metrics.json()
            metrics = data_metrics["metrics"]
            
            c1, c2, c3, c4 = st.columns(4)
            c1.metric("Tổng SL Đã Xử Lý", metrics["total_processed"])
            c2.metric("Tỷ lệ Thành Công", f"{metrics['success_rate']}%")
            c3.metric("Độ Tin Cậy (Avg)", f"{metrics['avg_confidence']*100:.1f}%")
            c4.metric("Tốc độ TB (giây)", f"{metrics['avg_inference_time']}s")
            
            st.divider()
            st.subheader("Nhật ký Hệ thống (Server Logs)")
            logs = data_metrics["logs"]
            if logs:
                st.dataframe(pd.DataFrame(logs), width='stretch')
            else:
                st.info("Chưa có sự kiện nào.")
        else:
            st.error("Không thể lấy Metrics từ API.")
    except Exception as e:
        st.error(f"Lỗi kết nối Server API: {e}")

# Footer
st.markdown("---")
st.caption("| Client-Side Streamlit Portal | v2.0.0 (API Driven)")
