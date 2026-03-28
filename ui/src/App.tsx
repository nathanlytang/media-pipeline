import { useState, useCallback, useRef, useEffect } from 'react';
import { Upload, ImageIcon, CheckCircle2, XCircle, Loader2, X, ChevronDown } from 'lucide-react';
import { cn } from './lib/utils';
import { uploadFile, getJobStatus, type ThumbnailSize, type JobStatus, type UploadOptions } from './lib/api';

interface FileUploadJob {
  file: File;
  jobId?: string;
  status: 'pending' | 'uploading' | 'processing' | 'completed' | 'failed';
  error?: string;
  jobStatus?: JobStatus;
}

const PRESET_SIZES: { label: string; value: ThumbnailSize }[] = [
  { label: 'Small (150x150)', value: { name: 'small', width: 150, height: 150 } },
  { label: 'Medium (300x300)', value: { name: 'medium', width: 300, height: 300 } },
  { label: 'Large (600x600)', value: { name: 'large', width: 600, height: 600 } },
];

const FORMAT_OPTIONS = [
  { label: 'Keep Original', value: '' },
  { label: 'JPEG', value: 'jpeg' },
  { label: 'PNG', value: 'png' },
  { label: 'WebP', value: 'webp' },
];

export default function App() {
  const [jobs, setJobs] = useState<FileUploadJob[]>([]);
  const [selectedSizes, setSelectedSizes] = useState<ThumbnailSize[]>([
    { name: 'small', width: 150, height: 150 },
  ]);
  const [useCustomSize, setUseCustomSize] = useState(false);
  const [customWidth, setCustomWidth] = useState(200);
  const [customHeight, setCustomHeight] = useState(200);
  const [outputFormat, setOutputFormat] = useState('');
  const [isDragging, setIsDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pollingRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map());

  const togglePresetSize = (size: ThumbnailSize) => {
    setSelectedSizes((prev) => {
      const exists = prev.some((s) => s.name === size.name);
      if (exists) {
        const filtered = prev.filter((s) => s.name !== size.name);
        return filtered.length === 0 ? prev : filtered;
      }
      return [...prev, size];
    });
  };

  const getEffectiveSizes = useCallback((): ThumbnailSize[] => {
    const sizes = [...selectedSizes];
    if (useCustomSize && customWidth > 0 && customHeight > 0) {
      sizes.push({ name: 'custom', width: customWidth, height: customHeight });
    }
    return sizes.length > 0 ? sizes : [{ name: 'small', width: 150, height: 150 }];
  }, [selectedSizes, useCustomSize, customWidth, customHeight]);

  const startPolling = useCallback((jobId: string, jobIndex: number) => {
    if (pollingRef.current.has(jobId)) return;

    const interval = setInterval(async () => {
      try {
        const status = await getJobStatus(jobId);
        setJobs((prev) => {
          const updated = [...prev];
          if (updated[jobIndex]) {
            updated[jobIndex] = {
              ...updated[jobIndex],
              status: status.status === 'completed' ? 'completed' : status.status === 'failed' ? 'failed' : 'processing',
              jobStatus: status,
              error: status.error,
            };
          }
          return updated;
        });

        if (status.status === 'completed' || status.status === 'failed') {
          clearInterval(interval);
          pollingRef.current.delete(jobId);
        }
      } catch {
        // Keep polling on transient errors
      }
    }, 2000);

    pollingRef.current.set(jobId, interval);
  }, []);

  useEffect(() => {
    return () => {
      pollingRef.current.forEach((interval) => clearInterval(interval));
    };
  }, []);

  const handleFiles = useCallback(
    async (files: FileList | File[]) => {
      const fileArray = Array.from(files).filter((f) => f.type.startsWith('image/'));
      if (fileArray.length === 0) return;

      const options: UploadOptions = {
        sizes: getEffectiveSizes(),
        outputFormat,
      };

      const newJobs: FileUploadJob[] = fileArray.map((file) => ({
        file,
        status: 'pending' as const,
      }));

      const startIndex = jobs.length;
      setJobs((prev) => [...prev, ...newJobs]);

      for (let i = 0; i < fileArray.length; i++) {
        const jobIndex = startIndex + i;

        setJobs((prev) => {
          const updated = [...prev];
          updated[jobIndex] = { ...updated[jobIndex], status: 'uploading' };
          return updated;
        });

        try {
          const result = await uploadFile(fileArray[i], options);

          setJobs((prev) => {
            const updated = [...prev];
            updated[jobIndex] = {
              ...updated[jobIndex],
              jobId: result.jobId,
              status: 'processing',
            };
            return updated;
          });

          startPolling(result.jobId, jobIndex);
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : 'Upload failed';
          setJobs((prev) => {
            const updated = [...prev];
            updated[jobIndex] = {
              ...updated[jobIndex],
              status: 'failed',
              error: message,
            };
            return updated;
          });
        }
      }
    },
    [jobs.length, getEffectiveSizes, outputFormat, startPolling]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);
      handleFiles(e.dataTransfer.files);
    },
    [handleFiles]
  );

  const removeJob = (index: number) => {
    setJobs((prev) => {
      const job = prev[index];
      if (job.jobId && pollingRef.current.has(job.jobId)) {
        clearInterval(pollingRef.current.get(job.jobId));
        pollingRef.current.delete(job.jobId);
      }
      return prev.filter((_, i) => i !== index);
    });
  };

  const statusIcon = (status: FileUploadJob['status']) => {
    switch (status) {
      case 'pending':
      case 'uploading':
      case 'processing':
        return <Loader2 className="h-5 w-5 animate-spin text-blue-500" />;
      case 'completed':
        return <CheckCircle2 className="h-5 w-5 text-green-500" />;
      case 'failed':
        return <XCircle className="h-5 w-5 text-red-500" />;
    }
  };

  const statusLabel = (status: FileUploadJob['status']) => {
    switch (status) {
      case 'pending': return 'Pending';
      case 'uploading': return 'Uploading...';
      case 'processing': return 'Processing...';
      case 'completed': return 'Completed';
      case 'failed': return 'Failed';
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 to-slate-100">
      <div className="mx-auto max-w-4xl px-4 py-12">
        {/* Header */}
        <div className="mb-10 text-center">
          <div className="mb-3 flex items-center justify-center gap-3">
            <div className="rounded-xl bg-primary/10 p-3">
              <ImageIcon className="h-8 w-8 text-primary" />
            </div>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-foreground">
            Thumbnail Generator
          </h1>
          <p className="mt-2 text-muted-foreground">
            Upload images and generate thumbnails in multiple sizes and formats
          </p>
        </div>

        {/* Options Panel */}
        <div className="mb-6 rounded-xl border bg-card p-6 shadow-sm">
          <h2 className="mb-4 text-lg font-semibold">Thumbnail Options</h2>

          {/* Size Presets */}
          <div className="mb-4">
            <label className="mb-2 block text-sm font-medium text-muted-foreground">
              Sizes
            </label>
            <div className="flex flex-wrap gap-2">
              {PRESET_SIZES.map((preset) => (
                <button
                  key={preset.value.name}
                  onClick={() => togglePresetSize(preset.value)}
                  className={cn(
                    'rounded-lg border px-4 py-2 text-sm font-medium transition-colors',
                    selectedSizes.some((s) => s.name === preset.value.name)
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-foreground hover:bg-accent'
                  )}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Custom Size */}
          <div className="mb-4">
            <label className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <input
                type="checkbox"
                checked={useCustomSize}
                onChange={(e) => setUseCustomSize(e.target.checked)}
                className="rounded border-border"
              />
              Custom size
            </label>
            {useCustomSize && (
              <div className="mt-2 flex items-center gap-2">
                <input
                  type="number"
                  value={customWidth}
                  onChange={(e) => setCustomWidth(parseInt(e.target.value) || 0)}
                  min={1}
                  max={4096}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="Width"
                />
                <span className="text-muted-foreground">x</span>
                <input
                  type="number"
                  value={customHeight}
                  onChange={(e) => setCustomHeight(parseInt(e.target.value) || 0)}
                  min={1}
                  max={4096}
                  className="w-24 rounded-lg border border-border bg-background px-3 py-2 text-sm"
                  placeholder="Height"
                />
                <span className="text-sm text-muted-foreground">px</span>
              </div>
            )}
          </div>

          {/* Output Format */}
          <div>
            <label className="mb-2 block text-sm font-medium text-muted-foreground">
              Output Format
            </label>
            <div className="relative w-48">
              <select
                value={outputFormat}
                onChange={(e) => setOutputFormat(e.target.value)}
                className="w-full appearance-none rounded-lg border border-border bg-background px-3 py-2 pr-8 text-sm"
              >
                {FORMAT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            </div>
          </div>
        </div>

        {/* Drop Zone */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            'mb-8 cursor-pointer rounded-xl border-2 border-dashed p-12 text-center transition-colors',
            isDragging
              ? 'border-primary bg-primary/5'
              : 'border-border hover:border-primary/50 hover:bg-accent/50'
          )}
        >
          <Upload className="mx-auto mb-4 h-12 w-12 text-muted-foreground" />
          <p className="text-lg font-medium text-foreground">
            Drop images here or click to browse
          </p>
          <p className="mt-1 text-sm text-muted-foreground">
            Supports JPEG, PNG, WebP, GIF, TIFF
          </p>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*"
            onChange={(e) => e.target.files && handleFiles(e.target.files)}
            className="hidden"
          />
        </div>

        {/* Job List */}
        {jobs.length > 0 && (
          <div className="space-y-4">
            <h2 className="text-lg font-semibold">Uploads</h2>
            {jobs.map((job, index) => (
              <div
                key={`${job.file.name}-${index}`}
                className="rounded-xl border bg-card p-4 shadow-sm"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    {statusIcon(job.status)}
                    <div>
                      <p className="font-medium text-foreground">{job.file.name}</p>
                      <p className="text-sm text-muted-foreground">
                        {statusLabel(job.status)}
                        {job.jobId && (
                          <span className="ml-2 text-xs opacity-50">
                            Job: {job.jobId.slice(0, 8)}...
                          </span>
                        )}
                      </p>
                      {job.error && (
                        <p className="mt-1 text-sm text-red-500">{job.error}</p>
                      )}
                    </div>
                  </div>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      removeJob(index);
                    }}
                    className="rounded-lg p-1 text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>

                {/* Thumbnails */}
                {job.jobStatus?.thumbnails && job.jobStatus.thumbnails.length > 0 && (
                  <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
                    {job.jobStatus.thumbnails.map((thumb, ti) => (
                      <div key={ti} className="group relative overflow-hidden rounded-lg border bg-muted">
                        {thumb.url ? (
                          <a href={thumb.url} target="_blank" rel="noopener noreferrer">
                            <img
                              src={thumb.url}
                              alt={`${thumb.size} thumbnail`}
                              className="aspect-square w-full object-cover transition-transform group-hover:scale-105"
                            />
                          </a>
                        ) : (
                          <div className="flex aspect-square items-center justify-center">
                            <ImageIcon className="h-8 w-8 text-muted-foreground" />
                          </div>
                        )}
                        <div className="absolute bottom-0 left-0 right-0 bg-black/60 px-2 py-1 text-xs text-white">
                          {thumb.size} ({thumb.width}x{thumb.height})
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
