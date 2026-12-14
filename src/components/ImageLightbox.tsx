import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Share2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  canShareImageFiles,
  copyImageToClipboard,
  copyTextToClipboard,
  downloadImageBlob,
  formatImageTimestamp,
  shareImageFile,
} from '../lib/imageUtils';

export interface LightboxImageData {
  url: string;
  prompt?: string;
  providerName?: string;
  modelId?: string;
  createdAt?: number;
}

interface ImageLightboxProps {
  image: LightboxImageData | null;
  onClose: () => void;
  onNotify: (message: string) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4;

export const ImageLightbox: React.FC<ImageLightboxProps> = ({ image, onClose, onNotify }) => {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [resolution, setResolution] = useState<{ w: number; h: number } | null>(null);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartScaleRef = useRef<number>(1);
  const dragStartRef = useRef<{ x: number; y: number; originX: number; originY: number } | null>(
    null
  );
  const lastTapRef = useRef<number>(0);

  const shareSupported = canShareImageFiles();

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setResolution(null);
    setCopiedPrompt(false);
  }, [image?.url]);

  useEffect(() => {
    if (!image) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === '+' || e.key === '=') {
        setScale((s) => Math.min(MAX_SCALE, Number((s + 0.5).toFixed(2))));
      }
      if (e.key === '-') {
        setScale((s) => {
          const next = Math.max(MIN_SCALE, Number((s - 0.5).toFixed(2)));
          if (next <= 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [image, onClose]);

  if (!image) return null;

  const resetZoom = () => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  };

  const toggleDoubleTapZoom = () => {
    if (scale > 1.05) {
      resetZoom();
    } else {
      setScale(2.25);
      setOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = scale;
      dragStartRef.current = null;
    } else if (e.touches.length === 1) {
      const now = Date.now();
      if (now - lastTapRef.current < 280) {
        toggleDoubleTapZoom();
        lastTapRef.current = 0;
        return;
      }
      lastTapRef.current = now;

      if (scale > 1) {
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          originX: offset.x,
          originY: offset.y,
        };
      }
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const nextScale = Math.min(
        MAX_SCALE,
        Math.max(MIN_SCALE, pinchStartScaleRef.current * (dist / pinchStartDistRef.current))
      );
      setScale(nextScale);
      if (nextScale <= 1.02) {
        setOffset({ x: 0, y: 0 });
      }
    } else if (e.touches.length === 1 && dragStartRef.current && scale > 1) {
      const dx = e.touches[0].clientX - dragStartRef.current.x;
      const dy = e.touches[0].clientY - dragStartRef.current.y;
      setOffset({
        x: dragStartRef.current.originX + dx,
        y: dragStartRef.current.originY + dy,
      });
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
    dragStartRef.current = null;
    if (scale <= 1.02) {
      resetZoom();
    }
  };

  const handleDownload = async () => {
    await downloadImageBlob(image.url, image.createdAt);
    onNotify('Đã lưu ảnh về máy');
  };

  const handleCopyImage = async () => {
    const res = await copyImageToClipboard(image.url);
    onNotify(res.message);
  };

  const handleShare = async () => {
    const res = await shareImageFile(image.url, image.prompt, image.createdAt);
    if (!res.cancelled && res.message) {
      onNotify(res.message);
    }
  };

  const handleCopyPrompt = async () => {
    if (!image.prompt) return;
    const ok = await copyTextToClipboard(image.prompt);
    if (ok) {
      setCopiedPrompt(true);
      onNotify('Đã sao chép Prompt');
      window.setTimeout(() => setCopiedPrompt(false), 1600);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-zinc-950/95 backdrop-blur-md"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Xem ảnh toàn màn hình"
    >
      {/* Top Action Bar */}
      <div
        className="flex items-center justify-between gap-2 px-3 sm:px-5 py-3 bg-gradient-to-b from-black/70 to-transparent z-10"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Zoom Controls */}
        <div className="flex items-center gap-1 rounded-xl bg-white/10 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() =>
              setScale((s) => {
                const next = Math.max(MIN_SCALE, Number((s - 0.5).toFixed(2)));
                if (next <= 1) setOffset({ x: 0, y: 0 });
                return next;
              })
            }
            disabled={scale <= MIN_SCALE}
            aria-label="Thu nhỏ"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ZoomOut className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            aria-label="Đặt lại tỷ lệ 100%"
            className="px-2 text-xs font-mono tabular-nums text-white/90 hover:text-white cursor-pointer"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setScale((s) => Math.min(MAX_SCALE, Number((s + 0.5).toFixed(2))))}
            disabled={scale >= MAX_SCALE}
            aria-label="Phóng to"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-white hover:bg-white/15 disabled:opacity-35 transition-colors cursor-pointer"
          >
            <ZoomIn className="h-4 w-4" />
          </button>
        </div>

        {/* Download / Copy / Share / Close */}
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void handleDownload()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/12 px-3 text-xs font-medium text-white backdrop-blur-md hover:bg-white/22 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Lưu ảnh</span>
          </button>

          <button
            type="button"
            onClick={() => void handleCopyImage()}
            className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/12 px-3 text-xs font-medium text-white backdrop-blur-md hover:bg-white/22 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Copy className="h-4 w-4" />
            <span className="hidden sm:inline">Sao chép</span>
          </button>

          {shareSupported && (
            <button
              type="button"
              onClick={() => void handleShare()}
              className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-white/12 px-3 text-xs font-medium text-white backdrop-blur-md hover:bg-white/22 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Share2 className="h-4 w-4" />
              <span className="hidden sm:inline">Chia sẻ</span>
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng xem ảnh"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-white/12 text-white backdrop-blur-md hover:bg-white/22 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Interactive Zoomable Viewport */}
      <div
        className="flex flex-1 items-center justify-center overflow-hidden p-3 sm:p-6 touch-none select-none"
        onClick={(e) => e.stopPropagation()}
        onDoubleClick={toggleDoubleTapZoom}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <img
          src={image.url}
          alt={image.prompt || 'Hình ảnh phóng to'}
          referrerPolicy="no-referrer"
          draggable={false}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth && el.naturalHeight) {
              setResolution({ w: el.naturalWidth, h: el.naturalHeight });
            }
          }}
          style={{
            transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})`,
          }}
          className="max-h-full max-w-full rounded-xl object-contain shadow-2xl transition-transform duration-100 ease-out will-change-transform"
        />
      </div>

      {/* Bottom Metadata & Prompt Scrim */}
      <div
        className="border-t border-white/10 bg-black/75 backdrop-blur-md px-4 sm:px-6 py-3.5 text-zinc-200 z-10"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto max-w-3xl space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {image.providerName && (
                <span className="font-medium text-zinc-200">{image.providerName}</span>
              )}
              {image.modelId && (
                <>
                  {image.providerName && <span aria-hidden="true">·</span>}
                  <span className="font-mono text-zinc-300">{image.modelId}</span>
                </>
              )}
              {resolution && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {resolution.w} × {resolution.h}
                  </span>
                </>
              )}
              {image.createdAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatImageTimestamp(image.createdAt)}
                  </span>
                </>
              )}
            </div>

            <span className="text-[11px] text-zinc-500 hidden sm:inline">
              Chạm đúp hoặc chụm 2 ngón để phóng to
            </span>
          </div>

          {image.prompt && (
            <div className="flex items-start justify-between gap-3">
              <p className="text-xs sm:text-[13px] text-zinc-300 leading-relaxed line-clamp-3">
                {image.prompt}
              </p>
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-white/10 px-2.5 text-xs font-medium text-zinc-200 hover:bg-white/20 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    <span>Đã chép</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Sao chép Prompt</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
