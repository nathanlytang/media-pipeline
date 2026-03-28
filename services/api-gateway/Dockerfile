FROM node:20-alpine

WORKDIR /app

# Copy proto files
COPY proto/ /app/proto/

# Copy tsconfig base
COPY tsconfig.base.json /app/tsconfig.base.json

# Copy service
COPY services/api-gateway/package*.json ./services/api-gateway/
WORKDIR /app/services/api-gateway
RUN npm install

COPY services/api-gateway/ ./
RUN npm run build

EXPOSE 3000

CMD ["node", "dist/index.js"]
