import express from 'express';
import cors from 'cors';
import { Kafka, Consumer, Admin, EachMessagePayload } from 'kafkajs';
import { Client as MinioClient } from 'minio';
import { config } from './config';

interface ThumbnailInfo {
  size: string;
  key: string;
  width: number;
  height: number;
  url?: string;
}

interface JobStatus {
  jobId: string;
  status: 'processing' | 'completed' | 'failed';
  thumbnails: ThumbnailInfo[];
  originalName?: string;
  error?: string;
  completedAt?: string;
}

// In-memory job status store
const jobStore = new Map<string, JobStatus>();

// MinIO client for internal operations
const minioClient = new MinioClient({
  endPoint: config.minio.endPoint,
  port: config.minio.port,
  useSSL: config.minio.useSSL,
  accessKey: config.minio.accessKey,
  secretKey: config.minio.secretKey,
});


// Kafka consumer
const kafka = new Kafka({
  clientId: config.kafka.clientId,
  brokers: config.kafka.brokers,
});

let consumer: Consumer;

function buildThumbnailUrls(thumbnails: ThumbnailInfo[]): ThumbnailInfo[] {
  return thumbnails.map((thumb) => ({
    ...thumb,
    url: `/api/thumbnail/${encodeURIComponent(thumb.key)}`,
  }));
}

async function handleCompletedMessage({ message }: EachMessagePayload): Promise<void> {
  if (!message.value) return;

  try {
    const data = JSON.parse(message.value.toString());
    const { jobId, status, thumbnails, originalName, error } = data;

    // Build proxy URLs for thumbnails
    const thumbnailsWithUrls = buildThumbnailUrls(thumbnails || []);

    const jobStatus: JobStatus = {
      jobId,
      status,
      thumbnails: thumbnailsWithUrls,
      originalName,
      error,
      completedAt: new Date().toISOString(),
    };

    jobStore.set(jobId, jobStatus);
    console.log(`Job ${jobId} status updated: ${status} (${thumbnailsWithUrls.length} thumbnails)`);
  } catch (err: any) {
    console.error('Error processing completion message:', err.message);
  }
}

// Express app
const app = express();
app.use(cors());
app.use(express.json());

// GET /status/:jobId
app.get('/status/:jobId', async (req, res) => {
  const { jobId } = req.params;
  const job = jobStore.get(jobId);

  if (!job) {
    res.json({
      jobId,
      status: 'processing',
      thumbnails: [],
    });
    return;
  }


  res.json(job);
});

// GET /jobs - list all tracked jobs
app.get('/jobs', (_req, res) => {
  const jobs = Array.from(jobStore.values()).map((job) => ({
    jobId: job.jobId,
    status: job.status,
    originalName: job.originalName,
    thumbnailCount: job.thumbnails.length,
    completedAt: job.completedAt,
  }));
  res.json(jobs);
});

// Proxy thumbnail from MinIO
app.get('/thumbnail/:key(*)', async (req, res) => {
  const fullKey = decodeURIComponent(req.params.key);
  const slashIndex = fullKey.indexOf('/');
  if (slashIndex === -1) {
    res.status(400).json({ error: 'Invalid key format' });
    return;
  }
  const bucket = fullKey.substring(0, slashIndex);
  const objectKey = fullKey.substring(slashIndex + 1);

  try {
    const stat = await minioClient.statObject(bucket, objectKey);
    res.setHeader('Content-Type', stat.metaData?.['content-type'] || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const stream = await minioClient.getObject(bucket, objectKey);
    stream.pipe(res);
  } catch (err: any) {
    console.error(`Failed to proxy thumbnail ${fullKey}:`, err.message);
    res.status(404).json({ error: 'Thumbnail not found' });
  }
});

// Health check
app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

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

  // Start Kafka consumer
  consumer = kafka.consumer({ groupId: config.kafka.groupId });
  await consumer.connect();
  await consumer.subscribe({ topic: 'media.completed', fromBeginning: false });
  console.log('Kafka consumer subscribed to media.completed');

  await consumer.run({
    eachMessage: handleCompletedMessage,
  });

  // Start HTTP server
  app.listen(config.port, () => {
    console.log(`Status service listening on port ${config.port}`);
  });
}

// Graceful shutdown
const shutdown = async () => {
  console.log('Shutting down status service...');
  await consumer?.disconnect();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
