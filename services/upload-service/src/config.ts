export const config = {
  grpcPort: process.env.GRPC_PORT || '50051',
  minio: {
    endPoint: process.env.MINIO_ENDPOINT || 'localhost',
    port: parseInt(process.env.MINIO_PORT || '9000'),
    useSSL: process.env.MINIO_USE_SSL === 'true',
    accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
    secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
  },
  kafka: {
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'upload-service',
  },
  buckets: {
    raw: process.env.RAW_BUCKET || 'raw-media',
    processed: process.env.PROCESSED_BUCKET || 'processed-media',
  },
};
