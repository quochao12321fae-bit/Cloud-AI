import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  CreditCard,
  Download,
  Film,
  ImageOff,
  KeyRound,
  Maximize2,
  RefreshCw,
  RotateCw,
  Settings,
  Share2,
  ShieldAlert,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  AttemptTraceEntry,
  ChatMessage,
  DiagnosticErrorInfo,
  ErrorCategory,
  MessageAttachment,
  ProviderConfig,
  ProviderId,
} from '../types';
import {
  canShareImageFiles,
  copyImageToClipboard,
  copyTextToClipboard,
  downloadImageBlob,
  shareImageFile,
} from '../lib/imageUtils';
import { formatMediaDuration, formatShortFileSize } from '../lib/mediaUtils';
import type { LightboxImageData } from './ImageLightbox';
import { MarkdownRenderer } from './MarkdownRenderer';

interface MessageListProps {
  messages: ChatMessage[];
  focusMessageId?: string | null;
  isGenerating: boolean;
  generatingLabel: string;
  hasAnyApiKey: boolean;
  providers: Record<ProviderId, ProviderConfig>;
  onOpenSettings: () => void;
  onZoomImage: (image: LightboxImageData) => void;
  onRetryMessage: (errorMessageId: string) => void;
  onRegenerateImage: (message: ChatMessage) => void;
  onDeleteImage: (messageId: string) => void;
  onNotify: (message: string) => void;
}

const ImageCard: React.FC<{
  imageUrl: string;
  prompt?: string;
  endpointUrl?: string;
  strength?: number;
  imageSizeLabel?: string;
  translatedBy?: string;
  providerId?: ProviderId;
  modelId?: string;
  createdAt: number;
  isGenerating: boolean;
  onZoom: () => void;
  onRegenerate: () => void;
  onDelete: () => void;
  onNotify: (message: string) => void;
}> = ({
  imageUrl,
  prompt,
  endpointUrl,
  strength,
  imageSizeLabel,
  translatedBy,
  providerId,
  modelId,
  createdAt,
  isGenerating,
  onZoom,
  onRegenerate,
  onDelete,
  onNotify,
}) => {
  const [failed, setFailed] = useState(false);
  const [promptExpanded, setPromptExpanded] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedImg, setCopiedImg] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const shareSupported = canShareImageFiles();
  const displayEndpoint =
    endpointUrl || (providerId === 'fal' && modelId ? `https://fal.run/${modelId}` : undefined);
  const showDirectSubtitle = Boolean(displayEndpoint || providerId === 'fal');

  const handleDownload = async () => {
    await downloadImageBlob(imageUrl, createdAt);
    onNotify('Đã lưu ảnh về máy');
  };

  const handleCopyImage = async () => {
    const result = await copyImageToClipboard(imageUrl);
    if (result.ok) {
      setCopiedImg(true);
      window.setTimeout(() => setCopiedImg(false), 1800);
    }
    onNotify(result.message);
  };

  const handleShare = async () => {
    const result = await shareImageFile(imageUrl, prompt, createdAt);
    if (!result.cancelled && result.message) {
      onNotify(result.message);
    }
  };

  const handleCopyPrompt = async () => {
    if (!prompt) return;
    const ok = await copyTextToClipboard(prompt);
    if (ok) {
      setCopiedPrompt(true);
      onNotify('Đã sao chép Prompt');
      window.setTimeout(() => setCopiedPrompt(false), 1800);
    }
  };

  if (failed) {
    return (
      <div className="flex max-w-md flex-col items-center justify-center gap-2 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/60 p-8 text-center">
        <ImageOff className="h-6 w-6 text-zinc-400" />
        <p className="text-sm text-zinc-600 dark:text-zinc-400">Không thể hiển thị hình ảnh này.</p>
        {prompt && (
          <p className="text-xs text-zinc-400 dark:text-zinc-500 line-clamp-2">{prompt}</p>
        )}
      </div>
    );
  }

  return (
    <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-zinc-200/85 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-950">
      {/* Main Image Preview */}
      <button
        type="button"
        onClick={onZoom}
        className="block w-full text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-zinc-500 cursor-zoom-in bg-zinc-100 dark:bg-zinc-900"
        aria-label="Xem ảnh lớn toàn màn hình"
      >
        <img
          src={imageUrl}
          alt={prompt || 'Hình ảnh được tạo bởi AI'}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="block w-full h-auto max-h-[500px] object-contain"
        />
      </button>

      {/* Mobile-Friendly Action Bar */}
      <div className="flex flex-wrap items-center gap-1 border-t border-zinc-200/75 dark:border-zinc-800/90 px-2.5 py-2">
        <button
          type="button"
          onClick={() => void handleDownload()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Download className="h-3.5 w-3.5 shrink-0" />
          <span>Lưu ảnh</span>
        </button>

        <button
          type="button"
          onClick={() => void handleCopyImage()}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          {copiedImg ? (
            <Check className="h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <Copy className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{copiedImg ? 'Đã chép' : 'Sao chép ảnh'}</span>
        </button>

        <button
          type="button"
          onClick={onZoom}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Maximize2 className="h-3.5 w-3.5 shrink-0" />
          <span>Xem lớn</span>
        </button>

        {shareSupported && (
          <button
            type="button"
            onClick={() => void handleShare()}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Share2 className="h-3.5 w-3.5 shrink-0" />
            <span>Chia sẻ</span>
          </button>
        )}

        <button
          type="button"
          disabled={isGenerating}
          onClick={onRegenerate}
          className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-700 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
        >
          <RefreshCw className="h-3.5 w-3.5 shrink-0" />
          <span>Tạo lại</span>
        </button>

        <div className="ml-auto flex items-center gap-1">
          {confirmDelete ? (
            <>
              <button
                type="button"
                onClick={() => {
                  onDelete();
                  setConfirmDelete(false);
                }}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-red-600 px-2.5 text-xs font-medium text-white hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="h-3.5 w-3.5" />
                <span>Xoá ảnh</span>
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                aria-label="Huỷ xoá ảnh"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/70 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label="Xoá ảnh"
              title="Xoá ảnh"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-950/50 dark:hover:text-red-400 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">Xoá</span>
            </button>
          )}
        </div>
      </div>

      {/* Direct Verification Subtitle for Fal.ai (Endpoint + Translated English Prompt) */}
      {showDirectSubtitle ? (
        <div className="border-t border-zinc-200/65 dark:border-zinc-800/80 px-3 py-2.5 bg-white/60 dark:bg-zinc-900/50 space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0 text-[11px] font-mono text-zinc-600 dark:text-zinc-400">
              {displayEndpoint && (
                <span className="truncate max-w-full select-all" title={displayEndpoint}>
                  {displayEndpoint}
                </span>
              )}
              {typeof strength === 'number' && (
                <span className="text-zinc-500 dark:text-zinc-500 whitespace-nowrap">
                  strength: {strength.toFixed(2)}
                </span>
              )}
              {imageSizeLabel && (
                <span className="text-zinc-500 dark:text-zinc-500 whitespace-nowrap">
                  {imageSizeLabel}
                </span>
              )}
            </div>

            {prompt && (
              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span>Đã chép Prompt</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Sao chép Prompt</span>
                  </>
                )}
              </button>
            )}
          </div>

          {prompt && (
            <p className="text-[11.5px] leading-relaxed text-zinc-600 dark:text-zinc-300 select-text break-words">
              <span className="font-medium text-zinc-500 dark:text-zinc-400 mr-1.5">
                {translatedBy ? `Prompt (EN · ${translatedBy}):` : 'Prompt (EN):'}
              </span>
              {prompt}
            </p>
          )}
        </div>
      ) : (
        /* Collapsible Prompt Drawer + 1-Tap Copy for other providers */
        prompt && (
          <div className="border-t border-zinc-200/65 dark:border-zinc-800/80 px-3 py-2 bg-white/50 dark:bg-zinc-900/40">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setPromptExpanded((prev) => !prev)}
                aria-expanded={promptExpanded}
                className="inline-flex items-center gap-1 rounded-full bg-zinc-200/70 dark:bg-zinc-800 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200 dark:hover:bg-zinc-700 transition-colors cursor-pointer whitespace-nowrap"
              >
                <span>Prompt</span>
                {promptExpanded ? (
                  <ChevronUp className="h-3 w-3" />
                ) : (
                  <ChevronDown className="h-3 w-3" />
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleCopyPrompt()}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
              >
                {copiedPrompt ? (
                  <>
                    <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                    <span>Đã chép Prompt</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3 w-3" />
                    <span>Sao chép Prompt</span>
                  </>
                )}
              </button>
            </div>

            {promptExpanded && (
              <p className="mt-2 text-xs leading-relaxed text-zinc-600 dark:text-zinc-300 select-text">
                {prompt}
              </p>
            )}
          </div>
        )
      )}
    </div>
  );
};

const CopyMessageButton: React.FC<{ text: string }> = ({ text }) => {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore
    }
  };

  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label="Sao chép phản hồi"
      title="Sao chép"
      className="inline-flex h-7 items-center gap-1 rounded-lg px-2 text-xs text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 transition-colors cursor-pointer"
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
          <span>Đã chép</span>
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" />
          <span>Sao chép</span>
        </>
      )}
    </button>
  );
};

const AttemptTraceLine: React.FC<{ attempts: AttemptTraceEntry[] }> = ({ attempts }) => {
  if (!attempts || attempts.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-400">
      {attempts.map((attempt, idx) => (
        <React.Fragment key={`${attempt.modelId}-${idx}`}>
          {idx > 0 && (
            <span aria-hidden="true" className="text-zinc-400 dark:text-zinc-500">
              ➔
            </span>
          )}
          <span
            className={
              attempt.outcome === 'success'
                ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                : 'text-zinc-700 dark:text-zinc-300'
            }
          >
            {attempt.modelId}{' '}
            <span className="opacity-75">({attempt.shortReason})</span>
          </span>
        </React.Fragment>
      ))}
    </div>
  );
};

function getCategoryStyle(category: ErrorCategory): {
  icon: React.ReactNode;
  containerClass: string;
  titleClass: string;
  label: string;
} {
  switch (category) {
    case 'safety':
      return {
        icon: <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
        containerClass:
          'border-amber-200/90 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/25',
        titleClass: 'text-amber-900 dark:text-amber-200',
        label: 'Kiểm duyệt an toàn',
      };
    case 'rate_limit':
      return {
        icon: <Clock className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />,
        containerClass:
          'border-amber-200/90 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20',
        titleClass: 'text-amber-900 dark:text-amber-200',
        label: 'Giới hạn / Quota',
      };
    case 'billing':
      return {
        icon: <CreditCard className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
        containerClass:
          'border-red-200/90 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/25',
        titleClass: 'text-red-900 dark:text-red-200',
        label: 'Thanh toán / Số dư',
      };
    case 'auth':
      return {
        icon: <KeyRound className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
        containerClass:
          'border-red-200/90 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/25',
        titleClass: 'text-red-900 dark:text-red-200',
        label: 'Xác thực API Key',
      };
    case 'model_unavailable':
      return {
        icon: <Ban className="h-4 w-4 shrink-0 text-zinc-700 dark:text-zinc-300" />,
        containerClass:
          'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80',
        titleClass: 'text-zinc-900 dark:text-zinc-100',
        label: 'Model không khả dụng',
      };
    case 'network':
      return {
        icon: <WifiOff className="h-4 w-4 shrink-0 text-zinc-700 dark:text-zinc-300" />,
        containerClass:
          'border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/80',
        titleClass: 'text-zinc-900 dark:text-zinc-100',
        label: 'Kết nối mạng / CORS',
      };
    default:
      return {
        icon: <AlertCircle className="h-4 w-4 shrink-0 text-red-600 dark:text-red-400" />,
        containerClass:
          'border-red-200/90 dark:border-red-900/60 bg-red-50/60 dark:bg-red-950/25',
        titleClass: 'text-red-900 dark:text-red-200',
        label: 'Lỗi API',
      };
  }
}

const DiagnosticErrorCard: React.FC<{
  fallbackText: string;
  errorInfo?: DiagnosticErrorInfo;
  isGenerating: boolean;
  onRetry: () => void;
  onOpenSettings: () => void;
}> = ({ fallbackText, errorInfo, isGenerating, onRetry, onOpenSettings }) => {
  const [showRawDetails, setShowRawDetails] = useState(false);

  const info: DiagnosticErrorInfo = errorInfo || {
    category: 'unknown',
    title: 'Yêu cầu không thành công',
    explanation: fallbackText,
    providerName: 'AI',
    rawMessage: fallbackText,
    attempts: [],
  };

  const style = getCategoryStyle(info.category);
  const showSettingsShortcut =
    info.category === 'auth' ||
    info.category === 'billing' ||
    info.category === 'model_unavailable';

  return (
    <div className={`w-full rounded-2xl border p-4 space-y-3 ${style.containerClass}`}>
      {/* Header: Icon + Status Title */}
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5">{style.icon}</div>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <h3 className={`text-sm font-semibold leading-snug ${style.titleClass}`}>
              {info.title}
            </h3>
            <span className="text-xs text-zinc-500 dark:text-zinc-400">
              {style.label}
              {info.httpStatus ? ` · HTTP ${info.httpStatus}` : ''}
            </span>
          </div>

          <p className="text-xs sm:text-[13px] leading-relaxed text-zinc-700 dark:text-zinc-300">
            {info.explanation}
          </p>

          {(info.modelId || info.endpointUrl || info.category === 'safety') && (
            <div className="mt-2 rounded-xl border border-black/10 dark:border-white/10 bg-white/75 dark:bg-zinc-950/60 px-3 py-2 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 space-y-1 break-words">
              {info.modelId && (
                <div>
                  <span className="text-zinc-400 dark:text-zinc-500">Model ID: </span>
                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {info.modelId}
                  </span>
                </div>
              )}
              {info.endpointUrl && (
                <div>
                  <span className="text-zinc-400 dark:text-zinc-500">Endpoint: </span>
                  <span>{info.endpointUrl}</span>
                </div>
              )}
              {info.rawMessage && (
                <div className="whitespace-pre-wrap text-zinc-600 dark:text-zinc-400">
                  <span className="text-zinc-400 dark:text-zinc-500">Chi tiết lỗi: </span>
                  <span>{info.rawMessage}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Attempt Trace (Lịch sử điều phối) */}
      {info.attempts && info.attempts.length > 0 && (
        <div className="border-t border-black/5 dark:border-white/10 pt-2.5 space-y-1">
          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Lịch sử điều phối
          </div>
          <AttemptTraceLine attempts={info.attempts} />
        </div>
      )}

      {/* Action Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-black/5 dark:border-white/10 pt-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={isGenerating}
            onClick={onRetry}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-zinc-900 dark:bg-zinc-100 px-3 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 disabled:opacity-40 transition-colors cursor-pointer whitespace-nowrap"
          >
            <RotateCw className="h-3.5 w-3.5" />
            <span>Thử lại</span>
          </button>

          {showSettingsShortcut && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-zinc-300/80 dark:border-zinc-700 bg-white/80 dark:bg-zinc-900/70 px-3 text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-white dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Settings className="h-3.5 w-3.5" />
              <span>Cài đặt &amp; Sao lưu</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setShowRawDetails((prev) => !prev)}
          aria-expanded={showRawDetails}
          className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-xs font-medium text-zinc-500 hover:bg-black/5 hover:text-zinc-800 dark:text-zinc-400 dark:hover:bg-white/5 dark:hover:text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span>Xem chi tiết kỹ thuật</span>
          {showRawDetails ? (
            <ChevronUp className="h-3.5 w-3.5" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5" />
          )}
        </button>
      </div>

      {/* Collapsible Raw Technical Details */}
      {showRawDetails && (
        <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white/85 dark:bg-zinc-950/80 p-3 text-[11px] font-mono text-zinc-700 dark:text-zinc-300 space-y-1.5 overflow-x-auto">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1">
            <div>
              <span className="text-zinc-400 dark:text-zinc-500">Nhà cung cấp: </span>
              <span>{info.providerName}</span>
            </div>
            {info.modelId && (
              <div>
                <span className="text-zinc-400 dark:text-zinc-500">Model: </span>
                <span>{info.modelId}</span>
              </div>
            )}
            {info.endpointUrl && (
              <div className="sm:col-span-2">
                <span className="text-zinc-400 dark:text-zinc-500">Endpoint URL: </span>
                <span>{info.endpointUrl}</span>
              </div>
            )}
            {info.httpStatus !== undefined && (
              <div>
                <span className="text-zinc-400 dark:text-zinc-500">HTTP Status: </span>
                <span className="tabular-nums">{info.httpStatus}</span>
              </div>
            )}
            {info.blockReason && (
              <div>
                <span className="text-zinc-400 dark:text-zinc-500">blockReason: </span>
                <span>{info.blockReason}</span>
              </div>
            )}
            {info.finishReason && (
              <div>
                <span className="text-zinc-400 dark:text-zinc-500">finishReason: </span>
                <span>{info.finishReason}</span>
              </div>
            )}
            {info.safetyCategories && info.safetyCategories.length > 0 && (
              <div className="sm:col-span-2">
                <span className="text-zinc-400 dark:text-zinc-500">Safety Categories: </span>
                <span>{info.safetyCategories.join(', ')}</span>
              </div>
            )}
          </div>

          {info.rawMessage && (
            <div className="border-t border-zinc-200/70 dark:border-zinc-800 pt-1.5 whitespace-pre-wrap break-words text-zinc-600 dark:text-zinc-400">
              {info.rawMessage}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

const ResponseMetadataBar: React.FC<{
  msg: ChatMessage;
  providerName?: string;
}> = ({ msg, providerName }) => {
  const [showTrace, setShowTrace] = useState(false);
  const hasTrace = Boolean(msg.fellBack && msg.attemptTrace && msg.attemptTrace.length > 1);

  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400 dark:text-zinc-500">
        {msg.content && <CopyMessageButton text={msg.content} />}

        {(providerName || msg.modelId) && (
          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] select-none">
            {providerName && <span className="font-sans text-xs">{providerName}</span>}
            {providerName && msg.modelId && <span aria-hidden="true">·</span>}
            {msg.modelId && <span>{msg.modelId}</span>}
            {msg.fellBack && (
              <>
                <span aria-hidden="true">•</span>
                {hasTrace ? (
                  <button
                    type="button"
                    onClick={() => setShowTrace((prev) => !prev)}
                    className="font-sans text-xs text-amber-600 dark:text-amber-400 hover:underline underline-offset-2 cursor-pointer"
                    title="Xem lịch sử tự động hạ cấp model"
                  >
                    tự động hạ cấp
                  </button>
                ) : (
                  <span className="font-sans text-xs text-amber-600 dark:text-amber-400">
                    tự động hạ cấp
                  </span>
                )}
              </>
            )}
          </div>
        )}
      </div>

      {showTrace && msg.attemptTrace && (
        <div className="rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/80 dark:bg-zinc-900/60 px-3 py-2">
          <AttemptTraceLine attempts={msg.attemptTrace} />
        </div>
      )}
    </div>
  );
};

export const MessageList: React.FC<MessageListProps> = ({
  messages,
  focusMessageId,
  isGenerating,
  generatingLabel,
  hasAnyApiKey,
  providers,
  onOpenSettings,
  onZoomImage,
  onRetryMessage,
  onRegenerateImage,
  onDeleteImage,
  onNotify,
}) => {
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusMessageId) {
      const targetEl = document.getElementById(`msg-${focusMessageId}`);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, isGenerating, focusMessageId]);

  if (messages.length === 0 && !isGenerating) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center px-4 pb-16 text-center">
        <div className="mb-5 overflow-hidden rounded-2xl shadow-md ring-1 ring-black/10 dark:ring-white/10 bg-[#0a0a0a]">
          <img
            src="./icons/icon-192.png"
            alt="Lumina AI"
            referrerPolicy="no-referrer"
            className="h-16 w-16 object-cover block"
          />
        </div>

        <h1 className="max-w-md text-2xl sm:text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 [text-wrap:balance]">
          Tôi có thể giúp gì cho bạn?
        </h1>

        {!hasAnyApiKey && (
          <button
            type="button"
            onClick={onOpenSettings}
            className="mt-6 inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/70 px-4 text-sm font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Settings className="h-4 w-4" />
            <span>Thêm API Key để bắt đầu</span>
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 sm:px-6 pt-4 pb-10 space-y-7">
        {messages.map((msg) => {
          if (msg.role === 'user') {
            const attachments = msg.attachments || [];
            return (
              <div
                id={`msg-${msg.id}`}
                key={msg.id}
                className="flex flex-col items-end gap-2"
              >
                {attachments.length > 0 && (
                  <div
                    className={`flex flex-wrap justify-end gap-2 max-w-[85%] sm:max-w-[78%]`}
                  >
                    {attachments.map((att: MessageAttachment) =>
                      att.type === 'image' ? (
                        <button
                          key={att.id}
                          type="button"
                          onClick={() =>
                            onZoomImage({
                              url: att.dataUrl,
                              prompt: att.name,
                              createdAt: msg.createdAt,
                            })
                          }
                          aria-label={`Xem lớn ${att.name}`}
                          className="group relative overflow-hidden rounded-2xl border border-zinc-200/85 dark:border-zinc-700/80 bg-zinc-100 dark:bg-zinc-900 cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500"
                        >
                          <img
                            src={att.dataUrl}
                            alt={att.name}
                            className={`block object-cover ${
                              attachments.length === 1
                                ? 'max-h-72 max-w-[280px] sm:max-w-xs'
                                : 'h-32 w-32 sm:h-36 sm:w-36'
                            }`}
                          />
                        </button>
                      ) : (
                        <div
                          key={att.id}
                          className="w-full max-w-xs sm:max-w-sm overflow-hidden rounded-2xl border border-zinc-200/85 dark:border-zinc-700/80 bg-zinc-950"
                        >
                          <video
                            src={att.dataUrl}
                            poster={att.posterDataUrl}
                            controls
                            playsInline
                            preload="metadata"
                            className="block max-h-64 w-full bg-black object-contain"
                          />
                          <div className="flex items-center justify-between gap-2 px-3 py-1.5 text-[11px] text-zinc-300 bg-zinc-900/95">
                            <span className="inline-flex items-center gap-1.5 min-w-0">
                              <Film className="h-3 w-3 shrink-0 text-zinc-400" />
                              <span className="truncate">{att.name}</span>
                            </span>
                            <span className="font-mono tabular-nums text-zinc-400 shrink-0">
                              {att.durationSec
                                ? formatMediaDuration(att.durationSec)
                                : formatShortFileSize(att.sizeBytes)}
                            </span>
                          </div>
                        </div>
                      )
                    )}
                  </div>
                )}

                {msg.content.trim() && (
                  <div className="max-w-[85%] sm:max-w-[78%] rounded-3xl bg-zinc-100 dark:bg-zinc-800 px-5 py-3 text-[15px] leading-relaxed text-zinc-900 dark:text-zinc-100 whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                )}
              </div>
            );
          }

          const providerName = msg.providerId ? providers[msg.providerId]?.shortName : undefined;
          const isHighlighted = focusMessageId === msg.id;

          return (
            <div
              id={`msg-${msg.id}`}
              key={msg.id}
              className={`group flex flex-col items-start gap-2.5 rounded-2xl transition-colors ${
                isHighlighted ? 'ring-2 ring-zinc-400/70 dark:ring-zinc-500/70 p-2 -m-2' : ''
              }`}
            >
              {msg.error ? (
                <DiagnosticErrorCard
                  fallbackText={msg.content}
                  errorInfo={msg.errorInfo}
                  isGenerating={isGenerating}
                  onRetry={() => onRetryMessage(msg.id)}
                  onOpenSettings={onOpenSettings}
                />
              ) : (
                <>
                  {msg.imageDataUrl && (
                    <ImageCard
                      imageUrl={msg.imageDataUrl}
                      prompt={msg.imagePrompt}
                      endpointUrl={msg.imageEndpoint}
                      strength={msg.imageStrength}
                      imageSizeLabel={msg.imageSizeLabel}
                      translatedBy={msg.promptTranslatedBy}
                      providerId={msg.providerId}
                      modelId={msg.modelId}
                      createdAt={msg.createdAt}
                      isGenerating={isGenerating}
                      onZoom={() =>
                        onZoomImage({
                          url: msg.imageDataUrl!,
                          prompt: msg.imagePrompt,
                          providerName,
                          modelId: msg.modelId,
                          createdAt: msg.createdAt,
                        })
                      }
                      onRegenerate={() => onRegenerateImage(msg)}
                      onDelete={() => onDeleteImage(msg.id)}
                      onNotify={onNotify}
                    />
                  )}

                  {msg.content && (
                    <div className="w-full min-w-0">
                      <MarkdownRenderer content={msg.content} />
                    </div>
                  )}

                  <ResponseMetadataBar msg={msg} providerName={providerName} />
                </>
              )}
            </div>
          );
        })}

        {isGenerating && (
          <div className="flex items-center gap-3 py-1 text-sm text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1" aria-hidden="true">
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 dark:bg-zinc-500 animate-bounce [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 dark:bg-zinc-500 animate-bounce [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 rounded-full bg-zinc-400 dark:bg-zinc-500 animate-bounce" />
            </span>
            <span>{generatingLabel}</span>
          </div>
        )}

        <div ref={bottomRef} className="h-2" />
      </div>
    </div>
  );
};
