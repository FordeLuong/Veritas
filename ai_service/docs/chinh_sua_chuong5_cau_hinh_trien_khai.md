# Chỉnh sửa đoạn mô tả cấu hình triển khai Chương 5

## Đoạn thay thế

Chương này trình bày quy trình cài đặt, cấu hình và triển khai hệ thống Veritas từ tầng hạ tầng phần cứng đến giao diện người dùng cuối. Hệ thống được thiết kế theo kiến trúc ba tầng gồm Frontend, Backend BFF và AI Microservice, trong đó các quyết định kỹ thuật được xây dựng dựa trên ràng buộc tài nguyên GPU khi vận hành các mô hình OCR/VLM cục bộ.

Trong thiết kế mục tiêu, hệ thống hướng tới cấu hình GPU phổ thông tối thiểu khoảng 6 GB VRAM, ví dụ RTX 4050 hoặc RTX 3060, nhằm đáp ứng yêu cầu xử lý kết hợp giữa OCR truyền thống và mô hình thị giác-ngôn ngữ. Tuy nhiên, quá trình phát triển và kiểm thử hiện tại được thực hiện trên một máy khác với cấu hình thấp hơn, cụ thể là GPU RTX 3050 4 GB VRAM. Vì vậy, một số chiến lược như lazy loading mô hình, giới hạn số request đồng thời, giảm số tile khi inference và dọn bộ nhớ GPU sau xử lý được sử dụng để đảm bảo hệ thống vẫn có thể chạy trong điều kiện tài nguyên hạn chế.

## Caption Hình 5.1

[HÌNH: Hình 5.1. Kiến trúc triển khai tổng thể hệ thống Veritas: 3-tier gồm Frontend (Next.js), Backend BFF (Node.js/Express) và AI Microservice (FastAPI), kết nối với MongoDB, Redis và Qdrant Cloud. Cấu hình GPU trong hình thể hiện môi trường triển khai mục tiêu; môi trường phát triển có thể thay đổi tùy máy thử nghiệm.]

## Mục 5.1.2 - Môi trường phần mềm và container hóa

### Nhận xét nhanh

Đoạn cũ chưa đúng hoàn toàn với project hiện tại. Repository hiện tại chỉ có Dockerfile cho Backend BFF, chưa có `docker-compose.yml`, chưa có Dockerfile riêng cho `ai_service` và `frontend`, nên không nên viết rằng toàn bộ hệ thống đã được đóng gói thành 5 container độc lập và quản lý bằng Docker Compose.

Dockerfile Backend cũng khác với đoạn mô tả cũ: project đang dùng `node:20-slim` cho cả builder và runtime, `WORKDIR /server`, cài dependencies bằng `npm install`, runtime cài `ffmpeg`, `libx264-dev`, `libx265-dev`, `wget`, sau đó tải MongoDB Database Tools bằng file `.deb`. Vì vậy phần code Dockerfile trong báo cáo cần mô tả theo trạng thái hiện tại, hoặc ghi rõ Docker Compose là phương án triển khai đề xuất.

### Đoạn thay thế đề xuất

5.1.2. Môi trường phần mềm và container hóa

Ở trạng thái hiện tại, hệ thống Veritas được phát triển theo kiến trúc nhiều dịch vụ, trong đó Backend BFF đã có cấu hình Dockerfile phục vụ quá trình đóng gói và triển khai. Các thành phần còn lại gồm Frontend Next.js, AI Microservice FastAPI, MongoDB, Redis và Qdrant Cloud được cấu hình để có thể tách thành các dịch vụ độc lập khi triển khai production. Tuy nhiên, trong giai đoạn phát triển và kiểm thử hiện tại, repository chưa định nghĩa đầy đủ file `docker-compose.yml` cho toàn bộ stack; vì vậy Docker Compose được xem là phương án triển khai mục tiêu thay vì trạng thái đã hoàn thiện.

Backend BFF sử dụng Docker multi-stage build nhằm tách quá trình build TypeScript và môi trường runtime. Ở stage build, mã nguồn Node.js/Express được cài đặt dependencies và biên dịch sang thư mục `dist`. Ở stage runtime, image chỉ giữ lại các thành phần cần thiết để chạy server, đồng thời bổ sung các công cụ hệ thống như FFmpeg và MongoDB Database Tools để hỗ trợ xử lý file đa phương tiện và sao lưu dữ liệu.

```dockerfile
FROM node:20-slim AS builder

WORKDIR /server

COPY package*.json ./
RUN npm install

COPY . .
RUN npm run build

FROM node:20-slim

WORKDIR /server

RUN apt-get update && apt-get install -y \
    ffmpeg \
    libx264-dev \
    libx265-dev \
    wget \
    && rm -rf /var/lib/apt/lists/*

RUN wget https://fastdl.mongodb.org/tools/db/mongodb-database-tools-debian12-x86_64-100.9.4.deb && \
    apt-get install -y ./mongodb-database-tools-*.deb && \
    rm mongodb-database-tools-*.deb

ENV FFMPEG_PATH=/usr/bin/ffmpeg
ENV FFPROBE_PATH=/usr/bin/ffprobe

COPY --from=builder /server/package*.json ./
RUN npm install --omit=dev --ignore-scripts

COPY --from=builder /server/dist ./dist
COPY --from=builder /server/public ./public
COPY --from=builder /server/swaggerConfig.js ./

EXPOSE 5000
CMD ["node", "dist/server.js"]
```

Trong phương án triển khai production, toàn bộ hệ thống có thể được tổ chức bằng Docker Compose với các dịch vụ chính: `frontend`, `backend-bff`, `ai-service`, `mongodb` và `redis`. Khi triển khai AI Service trong container có sử dụng GPU, host cần cài NVIDIA Container Toolkit và cấu hình GPU passthrough cho container AI Service. Phần này hiện nên được trình bày như một định hướng triển khai, không phải cấu hình đã tồn tại đầy đủ trong repository hiện tại.

```yaml
services:
  ai-service:
    build: ./ai_service
    ports:
      - "8000:8000"
    environment:
      - CUDA_VISIBLE_DEVICES=0

  backend-bff:
    build: ./backend
    ports:
      - "5000:5000"
    depends_on:
      - redis
      - mongodb

  frontend:
    build: ./frontend
    ports:
      - "3000:3000"
    depends_on:
      - backend-bff

  mongodb:
    image: mongo:7
    ports:
      - "27017:27017"

  redis:
    image: redis:7
    ports:
      - "6379:6379"
```

Cách viết này phản ánh đúng trạng thái hiện tại của project: Backend đã có Dockerfile thực tế, còn Docker Compose toàn stack và GPU passthrough là phương án triển khai mục tiêu cần bổ sung khi chuyển sang môi trường production.
