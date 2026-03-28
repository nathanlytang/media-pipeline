export const config = {
  port: parseInt(process.env.PORT || '3002'),
  minio: {
    endPoint: process.env.MINIO_ENDPOINT || 'localhost',
    port: parseInt(process.env.MINIO_PORT || '9000'),
    useSSL: process.env.MINIO_USE_SSL === 'true',
    accessKey: process.env.MINIO_ACCESS_KEY || 'minioadmin',
    secretKey: process.env.MINIO_SECRET_KEY || 'minioadmin',
  },
  kafka: {
    brokers: (process.env.KAFKA_BROKERS || 'localhost:9092').split(','),
    clientId: 'status-service',
    groupId: process.env.KAFKA_GROUP_ID || 'status-group',
  },
  buckets: {
    processed: process.env.PROCESSED_BUCKET || 'processed-media',
  },
  presignedUrlExpiry: parseInt(process.env.PRESIGNED_URL_EXPIRY || '3600'),
  minioPublicUrl: process.env.MINIO_PUBLIC_URL || '',
};
