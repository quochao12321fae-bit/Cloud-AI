import type { MessageAttachment } from '../types';

export const ACCEPTED_MEDIA_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
] as const;

export const ACCEPTED_MEDIA_ACCEPT_ATTR =
  'image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,video/quicktime';

export const MAX_IMAGE_DIMENSION = 1600;
export const IMAGE_COMPRESSION_QUALITY = 0.85;
export const MAX_VIDEO_BYTES = 20 * 1024 * 1024; // 20 MB

function generateAttachmentId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function parseDataUrl(dataUrl: string): { mimeType: string; base64: string } {
  const match = dataUrl.match(/^data:([^;]+);base64,(.+)$/s);
  if (match) {
    return { mimeType: match[1], base64: match[2] };
  }
  const commaIdx = dataUrl.indexOf(',');
  return {
    mimeType: 'application/octet-stream',
    base64: commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl,
  };
}

export function formatMediaDuration(seconds?: number): string {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) return '';
  const totalSec = Math.round(seconds);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatShortFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function readFileAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Không thể đọc dữ liệu tệp.'));
      }
    };
    reader.onerror = () => reject(new Error('Không thể đọc dữ liệu tệp.'));
    reader.readAsDataURL(file);
  });
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không thể giải mã hình ảnh.'));
    img.src = src;
  });
}

export async function getImageDimensionsFromDataUrl(
  dataUrl: string
): Promise<{ width: number; height: number } | null> {
  if (!dataUrl || typeof Image === 'undefined') return null;
  try {
    const img = await loadHtmlImage(dataUrl);
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    if (width > 0 && height > 0) {
      return { width, height };
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Computes FLUX-compatible { width, height } (multiples of 32, ~1MP) that strictly
 * preserves the uploaded reference image's aspect ratio so subjects are never stretched or cropped.
 */
export function computeFalImageSizeForAspect(
  srcWidth: number,
  srcHeight: number
): { width: number; height: number } {
  if (!Number.isFinite(srcWidth) || !Number.isFinite(srcHeight) || srcWidth <= 0 || srcHeight <= 0) {
    return { width: 1024, height: 1024 };
  }

  const targetArea = 1024 * 1024;
  let scale = Math.sqrt(targetArea / (srcWidth * srcHeight));
  const maxSideLimit = 1344;
  const minSideLimit = 512;

  const projectedMax = Math.max(srcWidth, srcHeight) * scale;
  if (projectedMax > maxSideLimit) {
    scale = maxSideLimit / Math.max(srcWidth, srcHeight);
  }
  const projectedMin = Math.min(srcWidth, srcHeight) * scale;
  if (projectedMin < minSideLimit && Math.max(srcWidth, srcHeight) * (minSideLimit / Math.min(srcWidth, srcHeight)) <= maxSideLimit) {
    scale = minSideLimit / Math.min(srcWidth, srcHeight);
  }

  const snap32 = (v: number) => Math.max(512, Math.min(1440, Math.round(v / 32) * 32));
  return {
    width: snap32(srcWidth * scale),
    height: snap32(srcHeight * scale),
  };
}

export function closestFalAspectPreset(
  srcWidth: number,
  srcHeight: number
): 'square_hd' | 'portrait_4_3' | 'portrait_16_9' | 'landscape_4_3' | 'landscape_16_9' {
  if (!srcWidth || !srcHeight) return 'square_hd';
  const ratio = srcWidth / srcHeight;
  const candidates: Array<{
    id: 'square_hd' | 'portrait_4_3' | 'portrait_16_9' | 'landscape_4_3' | 'landscape_16_9';
    ratio: number;
  }> = [
    { id: 'square_hd', ratio: 1 },
    { id: 'portrait_4_3', ratio: 3 / 4 },
    { id: 'portrait_16_9', ratio: 9 / 16 },
    { id: 'landscape_4_3', ratio: 4 / 3 },
    { id: 'landscape_16_9', ratio: 16 / 9 },
  ];
  let best = candidates[0];
  let minDiff = Math.abs(Math.log(ratio / best.ratio));
  for (let i = 1; i < candidates.length; i++) {
    const diff = Math.abs(Math.log(ratio / candidates[i].ratio));
    if (diff < minDiff) {
      minDiff = diff;
      best = candidates[i];
    }
  }
  return best.id;
}

function canvasToDataUrl(canvas: HTMLCanvasElement, quality: number): { dataUrl: string; mimeType: string } {
  try {
    const webp = canvas.toDataURL('image/webp', quality);
    if (webp.startsWith('data:image/webp')) {
      return { dataUrl: webp, mimeType: 'image/webp' };
    }
  } catch {
    // Fallback to JPEG below
  }
  return {
    dataUrl: canvas.toDataURL('image/jpeg', quality),
    mimeType: 'image/jpeg',
  };
}

function estimateBase64Bytes(dataUrl: string): number {
  const { base64 } = parseDataUrl(dataUrl);
  return Math.floor((base64.length * 3) / 4);
}

/**
 * Resizes and compresses oversized images client-side (max 1600px, quality 0.85)
 * to keep API payloads responsive and IndexedDB usage lean.
 */
async function processImageFile(file: File): Promise<MessageAttachment> {
  const originalDataUrl = await readFileAsDataUrl(file);
  const originalMime = file.type || 'image/jpeg';

  // Keep small animated GIFs intact so animation isn't stripped
  if (originalMime === 'image/gif' && file.size <= 4 * 1024 * 1024) {
    let width: number | undefined;
    let height: number | undefined;
    try {
      const img = await loadHtmlImage(originalDataUrl);
      width = img.naturalWidth;
      height = img.naturalHeight;
    } catch {
      // Ignore dimension read errors
    }
    return {
      id: generateAttachmentId(),
      type: 'image',
      mimeType: 'image/gif',
      name: file.name || 'image.gif',
      sizeBytes: file.size,
      dataUrl: originalDataUrl,
      width,
      height,
    };
  }

  try {
    const img = await loadHtmlImage(originalDataUrl);
    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;

    let targetW = srcW;
    let targetH = srcH;
    const needsResize = srcW > MAX_IMAGE_DIMENSION || srcH > MAX_IMAGE_DIMENSION;
    if (needsResize && srcW > 0 && srcH > 0) {
      const scale = MAX_IMAGE_DIMENSION / Math.max(srcW, srcH);
      targetW = Math.max(1, Math.round(srcW * scale));
      targetH = Math.max(1, Math.round(srcH * scale));
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return {
        id: generateAttachmentId(),
        type: 'image',
        mimeType: originalMime,
        name: file.name || 'image.png',
        sizeBytes: file.size,
        dataUrl: originalDataUrl,
        width: srcW,
        height: srcH,
      };
    }

    ctx.drawImage(img, 0, 0, targetW, targetH);
    const compressed = canvasToDataUrl(canvas, IMAGE_COMPRESSION_QUALITY);
    const compressedBytes = estimateBase64Bytes(compressed.dataUrl);

    // Use compressed version if resized OR meaningfully smaller (or > 450KB original)
    const useCompressed = needsResize || compressedBytes < file.size * 0.92 || file.size > 450 * 1024;
    const finalDataUrl = useCompressed ? compressed.dataUrl : originalDataUrl;
    const finalMime = useCompressed ? compressed.mimeType : originalMime;
    const finalBytes = useCompressed ? compressedBytes : file.size;

    return {
      id: generateAttachmentId(),
      type: 'image',
      mimeType: finalMime,
      name: file.name || 'image.webp',
      sizeBytes: finalBytes,
      dataUrl: finalDataUrl,
      width: targetW,
      height: targetH,
    };
  } catch {
    return {
      id: generateAttachmentId(),
      type: 'image',
      mimeType: originalMime,
      name: file.name || 'image.png',
      sizeBytes: file.size,
      dataUrl: originalDataUrl,
    };
  }
}

/**
 * Extracts a compact poster thumbnail + duration metadata from a video File.
 */
function extractVideoMetadataAndPoster(
  file: File
): Promise<{ posterDataUrl?: string; durationSec?: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (result: {
      posterDataUrl?: string;
      durationSec?: number;
      width?: number;
      height?: number;
    }) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timeoutId);
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timeoutId = window.setTimeout(() => {
      finish({
        durationSec: Number.isFinite(video.duration) ? video.duration : undefined,
        width: video.videoWidth || undefined,
        height: video.videoHeight || undefined,
      });
    }, 4500);

    video.onloadedmetadata = () => {
      const durationSec = Number.isFinite(video.duration) ? video.duration : undefined;
      const seekTarget = durationSec && durationSec > 0.3 ? Math.min(0.6, durationSec * 0.15) : 0;
      try {
        video.currentTime = seekTarget;
      } catch {
        finish({ durationSec, width: video.videoWidth || undefined, height: video.videoHeight || undefined });
      }
    };

    video.onseeked = () => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const durationSec = Number.isFinite(video.duration) ? video.duration : undefined;
      let posterDataUrl: string | undefined;

      if (vw > 0 && vh > 0) {
        const maxSide = 320;
        const scale = Math.min(1, maxSide / Math.max(vw, vh));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          posterDataUrl = canvas.toDataURL('image/jpeg', 0.78);
        }
      }

      finish({ posterDataUrl, durationSec, width: vw || undefined, height: vh || undefined });
    };

    video.onerror = () => finish({});
    video.src = objectUrl;
  });
}

async function processVideoFile(file: File): Promise<MessageAttachment> {
  const [dataUrl, meta] = await Promise.all([
    readFileAsDataUrl(file),
    extractVideoMetadataAndPoster(file),
  ]);

  return {
    id: generateAttachmentId(),
    type: 'video',
    mimeType: file.type || 'video/mp4',
    name: file.name || 'video.mp4',
    sizeBytes: file.size,
    dataUrl,
    posterDataUrl: meta.posterDataUrl,
    durationSec: meta.durationSec,
    width: meta.width,
    height: meta.height,
  };
}

function classifyMediaFile(file: File): 'image' | 'video' | null {
  const mime = (file.type || '').toLowerCase();
  if (mime.startsWith('image/')) {
    if (
      mime === 'image/png' ||
      mime === 'image/jpeg' ||
      mime === 'image/jpg' ||
      mime === 'image/webp' ||
      mime === 'image/gif'
    ) {
      return 'image';
    }
    return 'image';
  }
  if (mime.startsWith('video/')) {
    return 'video';
  }
  const lowerName = (file.name || '').toLowerCase();
  if (/\.(png|jpe?g|webp|gif)$/.test(lowerName)) return 'image';
  if (/\.(mp4|webm|mov)$/.test(lowerName)) return 'video';
  return null;
}

export interface ProcessMediaBatchResult {
  attachments: MessageAttachment[];
  warnings: string[];
}

export async function processMediaFiles(files: File[]): Promise<ProcessMediaBatchResult> {
  const attachments: MessageAttachment[] = [];
  const warnings: string[] = [];

  for (const file of files) {
    const kind = classifyMediaFile(file);
    if (!kind) {
      warnings.push(
        `Không hỗ trợ định dạng tệp "${file.name || 'không rõ'}". Chỉ hỗ trợ ảnh (PNG, JPG, WebP, GIF) và video (MP4, WebM, MOV).`
      );
      continue;
    }

    if (kind === 'video') {
      if (file.size > MAX_VIDEO_BYTES) {
        warnings.push(
          `Video "${file.name}" vượt quá giới hạn 20MB (${formatShortFileSize(file.size)}). Vui lòng chọn tệp nhỏ hơn để đảm bảo tốc độ và lưu trữ.`
        );
        continue;
      }
      try {
        attachments.push(await processVideoFile(file));
      } catch {
        warnings.push(`Không thể xử lý video "${file.name}".`);
      }
    } else {
      try {
        attachments.push(await processImageFile(file));
      } catch {
        warnings.push(`Không thể xử lý ảnh "${file.name}".`);
      }
    }
  }

  return { attachments, warnings };
}

/**
 * Extracts evenly spaced keyframes from a video Data URL using an off-screen HTML5
 * <video> + <canvas> pipeline for Vision-only providers (Grok / OpenAI / OpenRouter / Venice).
 */
export async function extractVideoKeyframes(
  videoDataUrl: string,
  frameCount = 4
): Promise<string[]> {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    let settled = false;
    const frames: string[] = [];

    const finish = (result: string[]) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(globalTimeout);
      video.removeAttribute('src');
      video.load();
      resolve(result);
    };

    const globalTimeout = window.setTimeout(() => finish(frames), 12000);

    const captureCurrentFrame = () => {
      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (vw <= 0 || vh <= 0) return;
      const maxDim = 1024;
      const scale = Math.min(1, maxDim / Math.max(vw, vh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vw * scale));
      canvas.height = Math.max(1, Math.round(vh * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      frames.push(canvas.toDataURL('image/jpeg', 0.82));
    };

    const seekTo = (targetTime: number): Promise<void> =>
      new Promise((res) => {
        let done = false;
        const onSeeked = () => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', onSeeked);
          window.clearTimeout(t);
          res();
        };
        const t = window.setTimeout(() => {
          if (done) return;
          done = true;
          video.removeEventListener('seeked', onSeeked);
          res();
        }, 2200);
        video.addEventListener('seeked', onSeeked);
        try {
          video.currentTime = Math.max(0, targetTime);
        } catch {
          onSeeked();
        }
      });

    video.onloadedmetadata = async () => {
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 1;
      const count = Math.max(1, Math.min(6, frameCount));
      const timestamps: number[] = [];

      if (count === 1 || duration < 0.4) {
        timestamps.push(Math.min(0.2, duration * 0.5));
      } else {
        // Evenly spaced from 10% to 88% of duration to avoid black intro/outro frames
        for (let i = 0; i < count; i++) {
          const ratio = 0.1 + (0.78 * i) / (count - 1);
          timestamps.push(duration * ratio);
        }
      }

      for (const ts of timestamps) {
        if (settled) break;
        await seekTo(ts);
        captureCurrentFrame();
      }
      finish(frames);
    };

    video.onerror = () => finish(frames);
    video.src = videoDataUrl;
  });
}
