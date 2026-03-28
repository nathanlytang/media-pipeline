FROM node:20-alpine

WORKDIR /app

# Copy tsconfig base
COPY tsconfig.base.json /app/tsconfig.base.json

# Copy service
COPY services/worker-service/package*.json ./services/worker-service/
WORKDIR /app/services/worker-service
RUN npm install

COPY services/worker-service/ ./
RUN npm run build

CMD ["node", "dist/index.js"]
