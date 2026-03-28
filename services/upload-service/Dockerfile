FROM node:20-alpine

WORKDIR /app

# Copy proto files
COPY proto/ /app/proto/

# Copy tsconfig base
COPY tsconfig.base.json /app/tsconfig.base.json

# Copy service
COPY services/upload-service/package*.json ./services/upload-service/
WORKDIR /app/services/upload-service
RUN npm install

COPY services/upload-service/ ./
RUN npm run build

EXPOSE 50051

CMD ["node", "dist/index.js"]
