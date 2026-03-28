import { Kafka, Consumer, Producer, Admin, EachMessagePayload } from 'kafkajs';
import { Client as MinioClient } from 'minio';
import sharp from 'sharp';
import { Readable } from 'stream';
import { config } from './config';

interface ThumbnailSize {
  name: string;
  width: number;
  height: number;
}

interface JobMessage {
  jobId: string;
  inputKey: string;
  originalName: string;
  mimeType: string;
  sizes: ThumbnailSize[];
  outputFormat: string;
}

interface ThumbnailResult {
  size: string;
  key: string;
  width: number;
  height: number;
}

const PRESET_SIZES: Record<string, { width: number; height: number }> = {
  small: { width: 150, height: 150 },
  medium: { width: 300, height: 300 },
  large: { width: 600, height: 600 },
};

// MinIO client
const minioClient = new MinioClient({
  endPoint: config.minio.endPoint,
  port: config.minio.port,
  useSSL: config.minio.useSSL,
  accessKey: config.minio.accessKey,
  secretKey: config.minio.secretKey,
});

// Kafka
const kafka = new Kafka({
  clientId: config.kafka.clientId,
  brokers: config.kafka.brokers,
});

let consumer: Consumer;
let producer: Producer;

async function streamToBuffer(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

function resolveSize(size: ThumbnailSize): { name: string; width: number; height: number } {
  if (size.name !== 'custom' && PRESET_SIZES[size.name]) {
    return {
      name: size.name,
      width: PRESET_SIZES[size.name].width,
      height: PRESET_SIZES[size.name].height,
    };
  }
  return { name: size.name, width: size.width, height: size.height };
}

function getOutputFormat(
  requestedFormat: string,
  originalMime: string
): { format: keyof sharp.FormatEnum; ext: string } {
  const formatMap: Record<string, { format: keyof sharp.FormatEnum; ext: string }> = {
    webp: { format: 'webp', ext: '.webp' },
    jpeg: { format: 'jpeg', ext: '.jpg' },
    jpg: { format: 'jpeg', ext: '.jpg' },
    png: { format: 'png', ext: '.png' },
  };

  if (requestedFormat && formatMap[requestedFormat.toLowerCase()]) {
    return formatMap[requestedFormat.toLowerCase()];
  }

  // Keep original format
  const mimeMap: Record<string, { format: keyof sharp.FormatEnum; ext: string }> = {
    'image/jpeg': { format: 'jpeg', ext: '.jpg' },
    'image/png': { format: 'png', ext: '.png' },
    'image/webp': { format: 'webp', ext: '.webp' },
    'image/gif': { format: 'gif', ext: '.gif' },
    'image/tiff': { format: 'tiff', ext: '.tiff' },
  };

  return mimeMap[originalMime] || { format: 'jpeg', ext: '.jpg' };
}

async function processJob(job: JobMessage): Promise<void> {
  console.log(`Processing job ${job.jobId}...`);

  // Parse bucket and key from inputKey (format: "bucket/key")
  const slashIndex = job.inputKey.indexOf('/');
  const bucket = job.inputKey.substring(0, slashIndex);
  const objectKey = job.inputKey.substring(slashIndex + 1);

  // Download raw file from MinIO
  const stream = await minioClient.getObject(bucket, objectKey);
  const fileBuffer = await streamToBuffer(stream);

  const thumbnails: ThumbnailResult[] = [];
  const outputFmt = getOutputFormat(job.outputFormat, job.mimeType);

  for (const sizeSpec of job.sizes) {
    const size = resolveSize(sizeSpec);

    try {
      const resizedBuffer = await sharp(fileBuffer)
        .resize(size.width, size.height, { fit: 'cover' })
        .toFormat(outputFmt.format)
        .toBuffer();

      const outputKey = `${job.jobId}-${size.name}${outputFmt.ext}`;

      await minioClient.putObject(
        config.buckets.processed,
        outputKey,
        resizedBuffer,
        resizedBuffer.length
      );

      thumbnails.push({
        size: size.name,
        key: `${config.buckets.processed}/${outputKey}`,
        width: size.width,
        height: size.height,
      });

      console.log(`  Generated thumbnail: ${size.name} (${size.width}x${size.height})`);
    } catch (err: any) {
      console.error(`  Error generating ${size.name} thumbnail:`, err.message);
    }
  }

  // Publish completion event
  const completionMessage = {
    jobId: job.jobId,
    status: thumbnails.length > 0 ? 'completed' : 'failed',
    thumbnails,
    originalName: job.originalName,
    error: thumbnails.length === 0 ? 'All thumbnail generations failed' : undefined,
  };

  await producer.send({
    topic: 'media.completed',
    messages: [
      {
        key: job.jobId,
        value: JSON.stringify(completionMessage),
      },
    ],
  });

  console.log(`Job ${job.jobId} completed with ${thumbnails.length} thumbnails`);
}

async function handleMessage({ message }: EachMessagePayload): Promise<void> {
  if (!message.value) return;

  const MAX_RETRIES = 3;
  const job: JobMessage = JSON.parse(message.value.toString());

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      await processJob(job);
      return;
    } catch (err: any) {
      if (attempt < MAX_RETRIES) {
        await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
      } else {
        await producer.send({
          topic: 'media.completed',
          messages: [
            {
              key: job.jobId,
              value: JSON.stringify({
                jobId: job.jobId,
                status: 'failed',
                error: err.message,
              }),
            },
          ],
        });
      }
    }
  }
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

  // Connect producer
  producer = kafka.producer();
  await producer.connect();
  console.log('Kafka producer connected');

  // Connect consumer
  consumer = kafka.consumer({ groupId: config.kafka.groupId });
  await consumer.connect();
  await consumer.subscribe({ topic: 'media.jobs', fromBeginning: false });
  console.log('Kafka consumer subscribed to media.jobs');

  await consumer.run({
    eachMessage: handleMessage,
  });

  console.log('Worker service running...');
}

// Graceful shutdown
const shutdown = async () => {
  console.log('Shutting down worker...');
  await consumer?.disconnect();
  await producer?.disconnect();
  process.exit(0);
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
