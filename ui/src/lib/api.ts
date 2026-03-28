const API_BASE = '/api';

export interface ThumbnailSize {
  name: string;
  width: number;
  height: number;
}

export interface UploadOptions {
  sizes: ThumbnailSize[];
  outputFormat: string;
}

export interface UploadResponse {
  jobId: string;
  status: string;
}

export interface ThumbnailInfo {
  size: string;
  key: string;
  width: number;
  height: number;
  url?: string;
}

export interface JobStatus {
  jobId: string;
  status: 'processing' | 'completed' | 'failed';
  thumbnails: ThumbnailInfo[];
  originalName?: string;
  error?: string;
  completedAt?: string;
}

export async function uploadFile(
  file: File,
  options: UploadOptions
): Promise<UploadResponse> {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('sizes', JSON.stringify(options.sizes));
  if (options.outputFormat) {
    formData.append('outputFormat', options.outputFormat);
  }

  const response = await fetch(`${API_BASE}/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Upload failed' }));
    throw new Error(err.error || 'Upload failed');
  }

  return response.json();
}

export async function getJobStatus(jobId: string): Promise<JobStatus> {
  const response = await fetch(`${API_BASE}/status/${jobId}`);

  if (!response.ok) {
    throw new Error('Failed to fetch job status');
  }

  return response.json();
}
