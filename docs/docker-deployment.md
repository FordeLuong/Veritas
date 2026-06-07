# Docker Deployment

Tài liệu này mô tả cách chạy Veritas bằng Docker Compose. Stack gồm `frontend`, `backend-bff`, `ai-service`, `mongodb` và `redis`.

## Chuẩn bị

Yêu cầu tối thiểu:

- Docker Desktop hoặc Docker Engine có Docker Compose v2.
- Nếu chạy AI Service bằng GPU NVIDIA: cài NVIDIA driver và NVIDIA Container Toolkit.
- Qdrant Cloud API key nếu muốn bật lưu trữ và tìm kiếm vector.

Tạo file môi trường:

```powershell
Copy-Item .env.docker.example .env
```

Sau đó chỉnh `.env` nếu cần:

- `JWT_SECRET`, `JWT_REFRESH_SECRET`: đổi sang chuỗi bí mật riêng.
- `QDRANT_URL`, `QDRANT_API_KEY`: điền khi dùng Qdrant Cloud.
- `GOOGLE_API_KEY`: điền khi dùng Gemini chat fallback/RAG.
- `HUGGINGFACE_TOKEN`: điền nếu model HuggingFace cần token.

## Chạy CPU/default

```powershell
docker compose up --build
```

Các URL chính:

- Frontend: `http://localhost:3000`
- Backend BFF: `http://localhost:5000`
- AI Service: `http://localhost:8000`
- MongoDB: `localhost:27017`
- Redis: `localhost:6379`

## Chạy với GPU NVIDIA

```powershell
docker compose -f docker-compose.yml -f docker-compose.gpu.yml up --build
```

Kiểm tra container AI có nhìn thấy GPU:

```powershell
docker compose exec ai-service python -c "import torch; print(torch.cuda.is_available()); print(torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'CPU')"
```

## Kiểm tra health

```powershell
docker compose ps
docker compose logs -f backend-bff
docker compose logs -f ai-service
```

Endpoint health:

- Backend: `http://localhost:5000/healthz`
- AI Service: `http://localhost:8000/`

## Lưu ý quan trọng

- `ai_service/requirements.docker.txt` là requirements riêng cho container. Không dùng trực tiếp `ai_service/requirements.txt` vì file đó chứa nhiều package phục vụ máy phát triển cục bộ và có thể không phù hợp Linux container.
- Thư mục `ai_service/models` được mount vào container để model cache không bị mất sau mỗi lần rebuild.
- Thư mục `backend/public` được mount để giữ file upload giữa các lần restart.
- Docker Compose mặc định không bật GPU. Muốn bật GPU, dùng thêm `docker-compose.gpu.yml`.
