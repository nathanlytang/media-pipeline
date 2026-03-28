import express from 'express';
import cors from 'cors';
import multer from 'multer';
import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';
import path from 'path';
import http from 'http';
import { config } from './config';

const app = express();
app.use(cors());
app.use(express.json());

const upload = multer({ storage: multer.memoryStorage() });

// Load gRPC proto
const PROTO_PATH = path.resolve(__dirname, '../../../proto/upload.proto');
const packageDefinition = protoLoader.loadSync(PROTO_PATH, {
  keepCase: false,
  longs: String,
  enums: String,
  defaults: true,
  oneofs: true,
});
const uploadProto = grpc.loadPackageDefinition(packageDefinition).upload as any;

// gRPC client
const grpcClient = new uploadProto.UploadService(
  config.uploadServiceHost,
  grpc.credentials.createInsecure()
);

// POST /upload - accepts multipart file upload
app.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      res.status(400).json({ error: 'No file provided' });
      return;
    }

    const file = req.file;

    // Parse optional thumbnail options from body
    let sizes: Array<{ name: string; width: number; height: number }> = [];
    if (req.body.sizes) {
      try {
        sizes = JSON.parse(req.body.sizes);
      } catch {
        sizes = [];
      }
    }
    const outputFormat = req.body.outputFormat || '';

    // Stream file to gRPC upload service
    const call = grpcClient.uploadFile(
      (err: Error | null, response: any) => {
        if (err) {
          console.error('gRPC upload error:', err);
          res.status(500).json({ error: 'Upload failed', details: err.message });
          return;
        }
        res.json({
          jobId: response.jobId,
          status: response.status,
        });
      }
    );

    // Send metadata first
    call.write({
      metadata: {
        originalName: file.originalname,
        mimeType: file.mimetype,
        sizes,
        outputFormat,
      },
    });

    // Send file data in chunks (64KB)
    const CHUNK_SIZE = 64 * 1024;
    for (let i = 0; i < file.buffer.length; i += CHUNK_SIZE) {
      const chunk = file.buffer.subarray(i, i + CHUNK_SIZE);
      call.write({ chunk });
    }

    call.end();
  } catch (err: any) {
    console.error('Upload endpoint error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /status/:jobId - proxy to status service
app.get('/status/:jobId', async (req, res) => {
  try {
    const url = `${config.statusServiceUrl}/status/${req.params.jobId}`;
    const proxyReq = http.get(url, (proxyRes) => {
      let data = '';
      proxyRes.on('data', (chunk) => (data += chunk));
      proxyRes.on('end', () => {
        try {
          const parsed = JSON.parse(data);
          res.json(parsed);
        } catch {
          res.status(502).json({ error: 'Invalid response from status service' });
        }
      });
    });
    proxyReq.on('error', (err) => {
      console.error('Status proxy error:', err);
      res.status(502).json({ error: 'Status service unavailable' });
    });
  } catch (err: any) {
    console.error('Status endpoint error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// GET /thumbnail/* - proxy thumbnail images from status service
app.get('/thumbnail/:key(*)', (req, res) => {
  const thumbnailUrl = `${config.statusServiceUrl}/thumbnail/${req.params.key}`;
  const proxyReq = http.get(thumbnailUrl, (proxyRes) => {
    res.setHeader('Content-Type', proxyRes.headers['content-type'] || 'image/jpeg');
    res.setHeader('Cache-Control', proxyRes.headers['cache-control'] || 'public, max-age=3600');
    proxyRes.pipe(res);
  });
  proxyReq.on('error', (err) => {
    console.error('Thumbnail proxy error:', err);
    res.status(502).json({ error: 'Thumbnail unavailable' });
  });
});

// Health check
app.get('/healthz', (_req, res) => {
  res.json({ status: 'ok' });
});

app.listen(config.port, () => {
  console.log(`API Gateway listening on port ${config.port}`);
});
