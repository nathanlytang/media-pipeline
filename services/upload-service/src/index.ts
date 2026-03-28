import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Client as MinioClient } from 'minio';
import { Kafka, Producer, Admin } from 'kafkajs';
import { config } from './config';

const PROTO_PATH = path.resolve(__dirname, '../../../proto/upload.proto');

// Load proto
const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});

const uploadProto = grpc.loadPackageDefinition(packageDefinition).upload as any;

// MinIO client
const minioClient = new MinioClient({
  endPoint: config.minio.endPoint,
  port: config.minio.port,
  useSSL: config.minio.useSSL,
  accessKey: config.minio.accessKey,
  secretKey: config.minio.secretKey,
});

// Kafka producer
const kafka = new Kafka({
  clientId: config.kafka.clientId,
  brokers: config.kafka.brokers,
});

let producer: Producer;

async function ensureBuckets(): Promise<void> {
  for (const bucket of [config.buckets.raw, config.buckets.processed]) {
    const exists = await minioClient.bucketExists(bucket);
    if (!exists) {
      await minioClient.makeBucket(bucket);
      console.log(`Created bucket: ${bucket}`);
    }
  }
}

interface ThumbnailSize {
  name: string;
  width: number;
  height: number;
}

interface FileMetadata {
  originalName: string;
  mimeType: string;
  sizes: ThumbnailSize[];
  outputFormat: string;
}

const DEFAULT_SIZES: ThumbnailSize[] = [
  { name: 'small', width: 150, height: 150 },
];

function handleUploadFile(
  call: grpc.ServerReadableStream<any, any>,
  callback: grpc.sendUnaryData<any>
): void {
  let metadata: FileMetadata | null = null;
  const chunks: Buffer[] = [];

  call.on('data', (request: any) => {
    if (request.data === 'metadata') {
      metadata = request.metadata;
    } else if (request.data === 'chunk') {
      chunks.push(request.chunk);
    }
  });

  call.on('end', async () => {
    try {
      if (!metadata) {
        callback({
          code: grpc.status.INVALID_ARGUMENT,
          message: 'No metadata received',
        });
        return;
      }

      const jobId = uuidv4();
      const fileBuffer = Buffer.concat(chunks);
      const ext = path.extname(metadata.originalName) || '.jpg';
      const objectKey = `${jobId}${ext}`;

      // Upload raw file to MinIO
      await minioClient.putObject(
        config.buckets.raw,
        objectKey,
        fileBuffer,
        fileBuffer.length,
        { 'Content-Type': metadata.mimeType }
      );
      console.log(`Uploaded raw file: ${config.buckets.raw}/${objectKey}`);

      // Determine sizes
      const sizes =
        metadata.sizes && metadata.sizes.length > 0
          ? metadata.sizes
          : DEFAULT_SIZES;

      // Publish Kafka job
      const jobMessage = {
        jobId,
        inputKey: `${config.buckets.raw}/${objectKey}`,
        originalName: metadata.originalName,
        mimeType: metadata.mimeType,
        sizes: sizes.map((s: ThumbnailSize) => ({
          name: s.name,
          width: s.width,
          height: s.height,
        })),
        outputFormat: metadata.outputFormat || '',
      };

      await producer.send({
        topic: 'media.jobs',
        messages: [
          {
            key: jobId,
            value: JSON.stringify(jobMessage),
          },
        ],
      });
      console.log(`Published job: ${jobId}`);

      callback(null, { jobId, status: 'uploaded' });
    } catch (err: any) {
      console.error('Upload error:', err);
      callback({
        code: grpc.status.INTERNAL,
        message: err.message || 'Internal error',
      });
    }
  });

  call.on('error', (err: Error) => {
    console.error('Stream error:', err);
  });
}

async function ensureTopics(): Promise<void> {
  const admin: Admin = kafka.admin();
  await admin.connect();
  const topics = await admin.listTopics();
  const needed = ['media.jobs', 'media.completed'].filter((t) => !topics.includes(t));
  if (needed.length > 0) {
    await admin.createTopics({
      topics: needed.map((topic) => ({ topic, numPartitions: 1, replicationFactor: 1 })),
    });
    console.log(`Created Kafka topics: ${needed.join(', ')}`);
  }
  await admin.disconnect();
}

async function main(): Promise<void> {
  // Ensure Kafka topics exist
  await ensureTopics();

  // Connect Kafka producer
  producer = kafka.producer();
  await producer.connect();
  console.log('Kafka producer connected');

  // Ensure MinIO buckets exist
  await ensureBuckets();

  // Start gRPC server
  const server = new grpc.Server();
  server.addService(uploadProto.UploadService.service, {
    uploadFile: handleUploadFile,
  });

  const port = config.grpcPort;
  server.bindAsync(
    `0.0.0.0:${port}`,
    grpc.ServerCredentials.createInsecure(),
    (err, boundPort) => {
      if (err) {
        console.error('Failed to bind gRPC server:', err);
        process.exit(1);
      }
      console.log(`Upload service (gRPC) listening on port ${boundPort}`);
    }
  );
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
