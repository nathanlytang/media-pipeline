# Media Pipeline — Async Thumbnail Generator

A microservices-based async thumbnail generation pipeline using gRPC, MinIO (S3), Kafka, and Kubernetes.

## Architecture

```
↓ [React UI]
↓ [API Gateway (HTTP)]
↓ [gRPC Upload Service]
   → [MinIO raw-media]
   → [Kafka media.jobs]
↓ [Worker Service(s)]
   → [MinIO processed-media]
   → [Kafka media.completed]
↓ [Status Service]
   → [React UI polls /status/:jobId]
```

## Tech Stack

| Component        | Technology                          |
|------------------|-------------------------------------|
| UI               | React + Vite + Tailwind + shadcn/ui |
| API Gateway      | Express + multer + gRPC client      |
| Upload Service   | gRPC server + MinIO + Kafka         |
| Worker Service   | Kafka consumer + Sharp + MinIO      |
| Status Service   | Kafka consumer + Express            |
| Object Storage   | MinIO (S3-compatible)               |
| Message Queue    | Apache Kafka (KRaft mode)           |
| Orchestration    | Docker Compose / K3s (Kubernetes)   |

## Prerequisites

- **Node.js** >= 18
- **Docker**
- **K3d** (for local K3s cluster, optional)
- **kubectl** (for K8s deployment, optional)

## Quick Start — Docker Compose

```bash
cd infra
docker compose up --build
```

Services will be available at:
- **UI**: http://localhost:8080
- **API Gateway**: http://localhost:3000
- **MinIO Console**: http://localhost:9001

## Local Development (without Docker)

1. Start MinIO and Kafka locally (or via Docker Compose for infra only):
   ```bash
   cd infra
   docker compose up minio kafka
   ```

2. Install dependencies for each service:
   ```bash
   cd services/upload-service && npm install
   cd ../api-gateway && npm install
   cd ../worker-service && npm install
   cd ../status-service && npm install
   cd ../../ui && npm install
   ```

3. Run each service in separate terminals:
   ```bash
   cd services/upload-service && npm run dev
   cd services/api-gateway && npm run dev
   cd services/worker-service && npm run dev
   cd services/status-service && npm run dev
   cd ui && npm run dev
   ```

## Kubernetes (K3s) Deployment

1. Create a K3d cluster:
   ```bash
   k3d cluster create media-pipeline -p "8080:80@loadbalancer"
   ```

2. Build and import images:
   ```bash
   # From media-pipeline root
   docker build -f services/upload-service/Dockerfile -t upload-service:latest .
   docker build -f services/api-gateway/Dockerfile -t api-gateway:latest .
   docker build -f services/worker-service/Dockerfile -t worker-service:latest .
   docker build -f services/status-service/Dockerfile -t status-service:latest .
   docker build -f ui/Dockerfile -t thumbnail-ui:latest .

   k3d image import upload-service:latest api-gateway:latest worker-service:latest status-service:latest thumbnail-ui:latest -c media-pipeline
   ```

3. Apply manifests:
   ```bash
   kubectl apply -f infra/k8s/namespace.yaml
   kubectl apply -f infra/k8s/configmap.yaml
   kubectl apply -f infra/k8s/minio.yaml
   kubectl apply -f infra/k8s/kafka.yaml
   # Wait for MinIO and Kafka to be ready
   kubectl apply -f infra/k8s/upload-service.yaml
   kubectl apply -f infra/k8s/api-gateway.yaml
   kubectl apply -f infra/k8s/worker-service.yaml
   kubectl apply -f infra/k8s/status-service.yaml
   kubectl apply -f infra/k8s/ui.yaml
   kubectl apply -f infra/k8s/ingress.yaml
   ```

## Features

- **Multiple thumbnail sizes**: Small (150x150), Medium (300x300), Large (600x600)
- **Custom sizing**: Specify any width x height
- **Format conversion**: Convert to JPEG, PNG, or WebP (or keep original)
- **Batch upload**: Upload multiple images at once
- **Real-time status**: Poll-based status updates with presigned thumbnail URLs
- **Scalable workers**: Worker service scales horizontally via Kafka consumer groups

## Project Structure

```
services/
   api-gateway/         # Express HTTP → gRPC proxy
   upload-service/      # gRPC server, MinIO upload, Kafka producer
   worker-service/      # Kafka consumer, Sharp processing
   status-service/      # Kafka consumer, HTTP status endpoint
proto/
   upload.proto         # gRPC service definition
infra/
   docker-compose.yml   # Local dev orchestration
   k8s/                 # Kubernetes manifests
ui/                    # Vite + React + Tailwind + shadcn/ui
```
