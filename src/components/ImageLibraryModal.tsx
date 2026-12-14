import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  ImageOff,
  Images,
  Maximize2,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession, ProviderConfig, ProviderId } from '../types';
import {
  canShareImageFiles,
  downloadImageBlob,
  formatImageTimestamp,
  shareImageFile,
} from '../lib/imageUtils';
import type { LightboxImageData } from './ImageLightbox';

export interface GalleryImageItem {
  sessionId: string;
  sessionTitle: string;
  messageId: string;
  imageDataUrl: string;
  imagePrompt?: string;
  providerId?: ProviderId;
  modelId?: string;
  createdAt: number;
}

interface ImageLibraryModalProps {
  open: boolean;
  disableEscape?: boolean;
  sessions: ChatSession[];
  providers: Record<ProviderId, ProviderConfig>;
  onClose: () => void;
  onZoomImage: (image: LightboxImageData) => void;
  onJumpToChat: (sessionId: string, messageId: string) => void;
  onDeleteImage: (sessionId: string, messageId: string) => void;
  onNotify: (message: string) => void;
}

const GalleryCard: React.FC<{
  item: GalleryImageItem;
  providerLabel: string;
  onZoom: () => void;
  onJump: () => void;
  onDelete: () => void;
  onNotify: (message: string) => void;
}> = ({ item, providerLabel, onZoom, onJump, onDelete, onNotify }) => {
  const [failed, setFailed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const shareSupported = canShareImageFiles();

  const handleDownload = async () => {
    await downloadImageBlob(item.imageDataUrl, item.createdAt);
    onNotify('Đã lưu ảnh về máy');
  };

  const handleShare = async () => {
    const res = await shareImageFile(item.imageDataUrl, item.imagePrompt, item.createdAt);
    if (!res.cancelled && res.message) {
      onNotify(res.message);
    }
  };

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-white dark:bg-zinc-900/70 transition-colors hover:border-zinc-300 dark:hover:border-zinc-700">
      {/* Thumbnail preview */}
      <div className="relative aspect-square w-full overflow-hidden bg-zinc-100 dark:bg-zinc-950">
        {failed ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 p-4 text-center text-zinc-400">
            <ImageOff className="h-6 w-6" />
            <span className="text-xs">Không thể tải ảnh</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onZoom}
            aria-label="Xem ảnh lớn toàn màn hình"
            className="block h-full w-full cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500"
          >
            <img
              src={item.imageDataUrl}
              alt={item.imagePrompt || item.sessionTitle || 'Ảnh do AI tạo'}
              referrerPolicy="no-referrer"
              loading="lazy"
              onError={() => setFailed(true)}
              className="h-full w-full object-cover transition-transform duration-200 ease-out group-hover:scale-[1.02]"
            />
          </button>
        )}

        {!failed && (
          <div className="absolute right-2 top-2 flex items-center gap-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity">
            <button
              type="button"
              onClick={() => void handleDownload()}
              aria-label="Lưu ảnh về máy"
              title="Lưu ảnh"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900/75 text-white backdrop-blur-sm hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onZoom}
              aria-label="Xem lớn toàn màn hình"
              title="Xem lớn"
              className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-zinc-900/75 text-white backdrop-blur-sm hover:bg-zinc-900 transition-colors cursor-pointer"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Metadata & Action bar */}
      <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300 truncate">
            <span className="font-medium truncate">{providerLabel}</span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
              ·
            </span>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500 shrink-0">
              {formatImageTimestamp(item.createdAt)}
            </span>
          </div>

          <p className="text-xs text-zinc-500 dark:text-zinc-400 line-clamp-1">
            {item.imagePrompt || item.sessionTitle}
          </p>
        </div>

        {/* Bottom quick actions */}
        <div className="flex items-center justify-between gap-1 border-t border-zinc-100 dark:border-zinc-800/90 pt-2">
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={onJump}
              title={`Đi tới đoạn chat: ${item.sessionTitle}`}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <ExternalLink className="h-3.5 w-3.5 shrink-0" />
              <span>Xem chat</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDownload()}
              aria-label="Lưu ảnh"
              title="Lưu ảnh"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
            </button>

            {shareSupported && (
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="Chia sẻ ảnh"
                title="Chia sẻ"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer"
              >
                <Share2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {confirmDelete ? (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => {
                  onDelete();
                  setConfirmDelete(false);
                }}
                aria-label="Xác nhận xoá ảnh"
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-2 text-xs font-medium text-white hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Xoá</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                aria-label="Huỷ xoá ảnh"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Xoá ảnh"
              title="Xoá ảnh"
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:text-zinc-500 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </article>
  );
};

export const ImageLibraryModal: React.FC<ImageLibraryModalProps> = ({
  open,
  disableEscape = false,
  sessions,
  providers,
  onClose,
  onZoomImage,
  onJumpToChat,
  onDeleteImage,
  onNotify,
}) => {
  const images = useMemo<GalleryImageItem[]>(() => {
    const collected: GalleryImageItem[] = [];
    for (const session of sessions) {
      for (const msg of session.messages) {
        if (msg.imageDataUrl) {
          collected.push({
            sessionId: session.id,
            sessionTitle: session.title,
            messageId: msg.id,
            imageDataUrl: msg.imageDataUrl,
            imagePrompt: msg.imagePrompt,
            providerId: msg.providerId,
            modelId: msg.modelId,
            createdAt: msg.createdAt,
          });
        }
      }
    }
    return collected.sort((a, b) => b.createdAt - a.createdAt);
  }, [sessions]);

  useEffect(() => {
    if (!open || disableEscape) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, disableEscape, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="image-library-title"
    >
      <div
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <Images className="h-5 w-5 text-zinc-700 dark:text-zinc-300 shrink-0" />
            <h2
              id="image-library-title"
              className="text-base font-semibold text-zinc-900 dark:text-zinc-100 truncate"
            >
              Thư viện ảnh
            </h2>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
              ·
            </span>
            <span className="text-xs font-mono tabular-nums text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
              {images.length} ảnh
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng thư viện ảnh"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content Grid */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {images.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center py-16 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400 dark:text-zinc-500">
                <Images className="h-6 w-6" />
              </div>
              <p className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                Chưa có hình ảnh nào được tạo
              </p>
              <p className="mt-1 max-w-xs text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                Hãy dùng chế độ Tạo ảnh hoặc gõ &ldquo;vẽ ...&rdquo; trong cuộc trò chuyện. Tất cả
                ảnh sẽ tự động lưu vào đây.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {images.map((item) => {
                const providerShort = item.providerId
                  ? providers[item.providerId]?.shortName
                  : 'AI';
                const modelLabel = item.modelId
                  ? `${providerShort} (${item.modelId})`
                  : providerShort;

                return (
                  <GalleryCard
                    key={`${item.sessionId}:${item.messageId}`}
                    item={item}
                    providerLabel={modelLabel}
                    onZoom={() =>
                      onZoomImage({
                        url: item.imageDataUrl,
                        prompt: item.imagePrompt,
                        providerName: providerShort,
                        modelId: item.modelId,
                        createdAt: item.createdAt,
                      })
                    }
                    onJump={() => onJumpToChat(item.sessionId, item.messageId)}
                    onDelete={() => onDeleteImage(item.sessionId, item.messageId)}
                    onNotify={onNotify}
                  />
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
