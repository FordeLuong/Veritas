### 5.1.2. Môi trường phần mềm và Container hóa

Hệ thống Veritas được triển khai theo hướng container hóa nhằm chuẩn hóa môi trường chạy giữa các máy phát triển và môi trường triển khai. Thay vì cài đặt thủ công toàn bộ thư viện trên máy host, các thành phần chính của hệ thống được đóng gói thành các container Docker độc lập và được điều phối bằng Docker Compose.

Về môi trường hệ điều hành, các container của hệ thống sử dụng nền tảng Linux. AI Microservice được xây dựng trên image `python:3.11-slim-bookworm`, Backend BFF sử dụng `node:20-slim`, còn Frontend sử dụng `node:22-slim` để tương thích với Next.js và pnpm phiên bản mới. Cách tiếp cận này giúp hạn chế sự khác biệt giữa các hệ điều hành host như Windows, Ubuntu hoặc các bản phân phối Linux khác, vì môi trường runtime thực tế đã được đóng gói bên trong container.

Đối với AI Microservice, các thư viện Python phục vụ OCR và mô hình thị giác-ngôn ngữ được quản lý trong file `requirements.docker.txt`. File này được tách riêng khỏi môi trường phát triển cục bộ để tránh đưa vào container những thư viện không cần thiết. Các thư viện quan trọng gồm FastAPI, Uvicorn, PyTorch CUDA, torchvision, Transformers, EasyOCR, PaddleOCR, PaddlePaddle GPU, OpenCV, Qdrant Client và các thư viện xử lý tài liệu như PyMuPDF, python-docx, ReportLab. Ngoài ra, container AI còn cài đặt một số gói hệ thống như `ffmpeg`, `poppler-utils`, `libgl1` và `libglib2.0-0` để hỗ trợ xử lý ảnh, PDF và OCR.

Dockerfile của AI Service được thiết kế theo hướng tối giản, chỉ cài các thư viện cần thiết cho quá trình chạy FastAPI:

```dockerfile
FROM python:3.11-slim-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg git libgl1 libglib2.0-0 libgomp1 poppler-utils \
    && rm -rf /var/lib/apt/lists/*

COPY ai_service/requirements.docker.txt ./ai_service/requirements.docker.txt
RUN python -m pip install --upgrade pip setuptools wheel \
    && python -m pip install --prefer-binary -r ./ai_service/requirements.docker.txt

COPY ai_service ./ai_service

EXPOSE 8000
CMD ["uvicorn", "ai_service.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
```

Backend BFF được đóng gói bằng Dockerfile nhiều giai đoạn. Giai đoạn đầu dùng để cài đặt dependency và biên dịch TypeScript sang JavaScript. Giai đoạn runtime chỉ giữ lại mã đã build, dependency production và các công cụ cần thiết như `ffmpeg` và MongoDB Database Tools. Cách tách biệt này giúp container chạy ổn định hơn và tránh phụ thuộc vào môi trường TypeScript trong quá trình vận hành.

```dockerfile
FROM node:20-slim AS builder
WORKDIR /server

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

FROM node:20-slim
WORKDIR /server

RUN apt-get update && apt-get install -y ffmpeg wget \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /server/package*.json ./
RUN npm install --omit=dev --ignore-scripts

COPY --from=builder /server/dist ./dist
COPY --from=builder /server/public ./public

EXPOSE 5000
CMD ["node", "dist/server.js"]
```

Frontend được build bằng Node.js và pnpm. Do dự án sử dụng Next.js phiên bản mới, container Frontend dùng `node:22-slim`. Quá trình build tạo ra thư mục `.next`, sau đó container runtime khởi chạy ứng dụng bằng lệnh `pnpm start` trên cổng `3000`.

Toàn bộ hệ thống được điều phối bằng Docker Compose với 5 service chính: `frontend`, `backend-bff`, `ai-service`, `mongodb` và `redis`. Các service cùng nằm trong internal network `veritas-net`, cho phép chúng gọi nhau bằng tên service thay vì địa chỉ IP cố định.

```yaml
services:
  frontend:
    ports:
      - "3000:3000"
    depends_on:
      backend-bff:
        condition: service_healthy

  backend-bff:
    ports:
      - "5000:5000"
    environment:
      MONGO_URI: mongodb://mongodb:27017/veritas
      REDIS_URL: redis://redis:6379
      AI_SERVICE_URL: http://ai-service:8000
    depends_on:
      mongodb:
        condition: service_healthy
      redis:
        condition: service_healthy
      ai-service:
        condition: service_started

  ai-service:
    ports:
      - "8000:8000"

  mongodb:
    image: mongo:7
    ports:
      - "27017:27017"

  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"

networks:
  veritas-net:
    driver: bridge
```

Đối với môi trường có GPU NVIDIA, hệ thống sử dụng thêm file `docker-compose.gpu.yml` để bật GPU passthrough cho AI Service. Cách tách file này giúp hệ thống vẫn có thể chạy trên máy không có GPU, đồng thời cho phép bật GPU khi triển khai trên máy có NVIDIA driver và NVIDIA Container Toolkit.

```yaml
services:
  ai-service:
    gpus: all
    environment:
      NVIDIA_VISIBLE_DEVICES: all
      NVIDIA_DRIVER_CAPABILITIES: compute,utility
      CUDA_VISIBLE_DEVICES: 0
```

Nhờ cách tổ chức này, Veritas có thể được triển khai nhất quán trên nhiều môi trường khác nhau. Các thành phần dữ liệu như MongoDB, Redis, thư mục model cache của AI Service và thư mục upload của Backend được quản lý bằng Docker volume hoặc bind mount, giúp dữ liệu không bị mất khi container được rebuild hoặc restart.
