FROM node:20-alpine

WORKDIR /app

# Copy tsconfig base
COPY tsconfig.base.json /app/tsconfig.base.json

# Copy service
COPY services/status-service/package*.json ./services/status-service/
WORKDIR /app/services/status-service
RUN npm install

COPY services/status-service/ ./
RUN npm run build

EXPOSE 3002

CMD ["node", "dist/index.js"]
