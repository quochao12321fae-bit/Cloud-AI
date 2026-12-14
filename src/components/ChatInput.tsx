import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  Check,
  ChevronDown,
  Film,
  Loader2,
  Plus,
  Ratio,
  Square,
  X,
} from 'lucide-react';
import type {
  ImageAspectRatio,
  InputMode,
  MessageAttachment,
  ProviderId,
} from '../types';
import { ASPECT_RATIO_OPTIONS } from '../lib/providers';
import {
  ACCEPTED_MEDIA_ACCEPT_ATTR,
  formatMediaDuration,
  formatShortFileSize,
} from '../lib/mediaUtils';
import { checkFastImagePrefix } from '../lib/aiClient';

interface ChatInputProps {
  value: string;
  mode: InputMode;
  aspectRatio: ImageAspectRatio;
  falStrength: number;
  activeProviderId: ProviderId;
  activeProviderShortName: string;
  hasGeminiKey: boolean;
  attachments: MessageAttachment[];
  isProcessingFiles: boolean;
  isGenerating: boolean;
  onChange: (value: string) => void;
  onChangeMode: (mode: InputMode) => void;
  onChangeAspectRatio: (ratio: ImageAspectRatio) => void;
  onChangeFalStrength: (strength: number) => void;
  onAddFiles: (files: File[]) => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onSwitchToGemini: () => void;
  onSubmit: () => void;
  onAbort: () => void;
}

const MODE_OPTIONS: Array<{ id: InputMode; label: string }> = [
  { id: 'auto', label: 'Auto' },
  { id: 'chat', label: 'Chat' },
  { id: 'image', label: 'Tạo ảnh' },
];

export const ChatInput: React.FC<ChatInputProps> = ({
  value,
  mode,
  aspectRatio,
  falStrength,
  activeProviderId,
  activeProviderShortName,
  hasGeminiKey,
  attachments,
  isProcessingFiles,
  isGenerating,
  onChange,
  onChangeMode,
  onChangeAspectRatio,
  onChangeFalStrength,
  onAddFiles,
  onRemoveAttachment,
  onSwitchToGemini,
  onSubmit,
  onAbort,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const ratioMenuRef = useRef<HTMLDivElement>(null);
  const [ratioMenuOpen, setRatioMenuOpen] = useState(false);

  // Auto-expand textarea cleanly up to 180px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }, [value]);

  // Close aspect ratio menu on outside click or Escape
  useEffect(() => {
    if (!ratioMenuOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (ratioMenuRef.current && !ratioMenuRef.current.contains(e.target as Node)) {
        setRatioMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRatioMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [ratioMenuOpen]);

  const canSend =
    (Boolean(value.trim()) || attachments.length > 0) && !isGenerating && !isProcessingFiles;

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (canSend) {
        onSubmit();
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items || items.length === 0) return;

    const pastedMedia: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (
        item.kind === 'file' &&
        (item.type.startsWith('image/') || item.type.startsWith('video/'))
      ) {
        const file = item.getAsFile();
        if (file) pastedMedia.push(file);
      }
    }

    if (pastedMedia.length > 0) {
      e.preventDefault();
      onAddFiles(pastedMedia);
    }
  };

  const handleFileInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selected.length > 0) {
      onAddFiles(selected);
    }
  };

  const hasAttachedImage = attachments.some((a) => a.type === 'image');
  const hasAttachedVideo = attachments.some((a) => a.type === 'video');
  const isFalI2I = activeProviderId === 'fal' && hasAttachedImage;
  const showGeminiVideoSwitch =
    hasAttachedVideo && activeProviderId !== 'gemini' && hasGeminiKey && mode !== 'image';

  const showAspectRatio =
    !isFalI2I &&
    (mode === 'image' ||
      (activeProviderId === 'fal' && mode !== 'chat') ||
      (mode === 'auto' && checkFastImagePrefix(value).matched));

  const activeRatioObj =
    ASPECT_RATIO_OPTIONS.find((opt) => opt.id === aspectRatio) || ASPECT_RATIO_OPTIONS[0];

  const placeholder =
    hasAttachedImage && (mode === 'image' || activeProviderId === 'fal')
      ? 'Mô tả chỉnh sửa hoặc phong cách mới cho ảnh đính kèm...'
      : activeProviderId === 'fal' && mode !== 'chat'
        ? 'Mô tả hình ảnh muốn tạo bằng Fal.ai (FLUX)...'
        : mode === 'image'
          ? 'Mô tả hình ảnh bạn muốn tạo...'
          : mode === 'chat'
            ? 'Nhập tin nhắn...'
            : 'Nhắn tin, dán ảnh hoặc mô tả ảnh muốn vẽ...';

  return (
    <div className="shrink-0 bg-gradient-to-t from-white via-white to-white/0 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-900/0 px-3 sm:px-6 pb-[max(1rem,env(safe-area-inset-bottom))] pt-2">
      <div className="mx-auto w-full max-w-3xl">
        <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/85 shadow-sm focus-within:border-zinc-400 dark:focus-within:border-zinc-500 transition-colors">
          {/* Compact Horizontal Attachment Preview Strip */}
          {(attachments.length > 0 || isProcessingFiles) && (
            <div className="px-4 pt-3 pb-1 space-y-2">
              <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="relative h-15 w-15 shrink-0 overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-900 group"
                    title={att.name}
                  >
                    {att.type === 'image' ? (
                      <img
                        src={att.dataUrl}
                        alt={att.name}
                        className="h-full w-full object-cover block"
                      />
                    ) : (
                      <div className="relative h-full w-full flex items-center justify-center bg-zinc-900 text-zinc-200">
                        {att.posterDataUrl ? (
                          <img
                            src={att.posterDataUrl}
                            alt={att.name}
                            className="h-full w-full object-cover opacity-80 block"
                          />
                        ) : (
                          <Film className="h-5 w-5 text-zinc-400" />
                        )}
                        <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-0.5 bg-black/75 px-1 py-0.5 text-[10px] font-mono tabular-nums text-white leading-none">
                          <Film className="h-2.5 w-2.5 shrink-0" />
                          <span className="truncate">
                            {att.durationSec
                              ? formatMediaDuration(att.durationSec)
                              : formatShortFileSize(att.sizeBytes)}
                          </span>
                        </div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onRemoveAttachment(att.id)}
                      aria-label={`Xoá ${att.name}`}
                      className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded-full bg-zinc-950/85 text-white hover:bg-black transition-colors cursor-pointer shadow-xs"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </div>
                ))}

                {isProcessingFiles && (
                  <div className="flex h-15 w-15 shrink-0 items-center justify-center rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-100/80 dark:bg-zinc-900/60 text-zinc-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </div>
                )}
              </div>

              {/* Subtle 1-tap switch to Gemini for native video analysis */}
              {showGeminiVideoSwitch && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                  <span>
                    {activeProviderShortName} sẽ phân tích 4 khung hình trích từ video.
                  </span>
                  <button
                    type="button"
                    onClick={onSwitchToGemini}
                    className="font-medium text-zinc-900 dark:text-zinc-100 underline underline-offset-2 hover:opacity-75 transition-opacity cursor-pointer whitespace-nowrap"
                  >
                    Chuyển sang Gemini (xem video gốc)
                  </button>
                </div>
              )}
            </div>
          )}

          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            placeholder={placeholder}
            aria-label="Nhập nội dung trò chuyện hoặc yêu cầu tạo ảnh"
            className="block max-h-[180px] min-h-[48px] w-full resize-none bg-transparent px-5 pt-3.5 pb-1.5 text-[15px] leading-relaxed text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100 dark:placeholder:text-zinc-500 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
              {/* Minimalist '+' File Attachment Button */}
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={ACCEPTED_MEDIA_ACCEPT_ATTR}
                onChange={handleFileInputChange}
                className="hidden"
                aria-hidden="true"
              />
              <button
                type="button"
                disabled={isGenerating}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Đính kèm ảnh hoặc video"
                title="Đính kèm ảnh hoặc video (hỗ trợ Ctrl+V & kéo thả)"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-zinc-200/90 dark:border-zinc-700/80 bg-white/80 dark:bg-zinc-900/70 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-700 dark:hover:text-zinc-100 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4 stroke-[2]" />
              </button>

              {/* Compact Mode segmented pill */}
              <div
                role="radiogroup"
                aria-label="Chế độ xử lý"
                className="inline-flex items-center rounded-full bg-zinc-200/75 dark:bg-zinc-900/75 p-0.5"
              >
                {MODE_OPTIONS.map((opt) => {
                  const active = mode === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => onChangeMode(opt.id)}
                      className={`rounded-full px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs'
                          : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              {/* Compact Fal.ai Image-to-Image strength control (0.35 - 0.85, default 0.65) */}
              {isFalI2I && (
                <div
                  className="inline-flex h-7 items-center gap-2 rounded-full border border-zinc-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900/80 px-2.5 text-[11px] text-zinc-700 dark:text-zinc-300"
                  title="Độ mạnh chỉnh sửa Image-to-Image (0.35 giữ ảnh gốc nhiều hơn, 0.85 biến đổi mạnh hơn). Tỷ lệ khung hình tự khớp theo ảnh gốc."
                >
                  <span className="font-medium whitespace-nowrap">I2I</span>
                  <span className="text-zinc-300 dark:text-zinc-700" aria-hidden="true">
                    ·
                  </span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer">
                    <span className="text-zinc-500 dark:text-zinc-400">Strength</span>
                    <input
                      type="range"
                      min={0.35}
                      max={0.85}
                      step={0.05}
                      value={falStrength}
                      onChange={(e) => onChangeFalStrength(parseFloat(e.target.value))}
                      aria-label="Mức độ biến đổi ảnh (Strength)"
                      className="h-1 w-14 sm:w-16 accent-zinc-900 dark:accent-zinc-100 cursor-pointer"
                    />
                    <span className="font-mono tabular-nums font-medium text-zinc-900 dark:text-zinc-100 w-7 text-right">
                      {falStrength.toFixed(2)}
                    </span>
                  </label>
                </div>
              )}

              {/* Compact Aspect Ratio selector when generating images */}
              {showAspectRatio && (
                <div className="relative" ref={ratioMenuRef}>
                  <button
                    type="button"
                    onClick={() => setRatioMenuOpen((prev) => !prev)}
                    aria-haspopup="listbox"
                    aria-expanded={ratioMenuOpen}
                    aria-label="Chọn tỷ lệ khung hình ảnh"
                    title={`Tỷ lệ ảnh: ${activeRatioObj.label}`}
                    className="inline-flex h-7 items-center gap-1 rounded-full border border-zinc-200/90 dark:border-zinc-700 bg-white dark:bg-zinc-900/80 px-2.5 text-xs font-medium text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Ratio className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400 shrink-0" />
                    <span className="font-mono text-[11px]">{activeRatioObj.shortLabel}</span>
                    <ChevronDown
                      className={`h-3 w-3 text-zinc-400 transition-transform duration-150 ${
                        ratioMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>

                  {ratioMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Tỷ lệ khung hình ảnh"
                      className="absolute bottom-full left-0 mb-1.5 w-40 rounded-2xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 p-1 shadow-xl shadow-black/10 dark:shadow-black/40 z-30"
                    >
                      {ASPECT_RATIO_OPTIONS.map((opt) => {
                        const selected = opt.id === aspectRatio;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              onChangeAspectRatio(opt.id);
                              setRatioMenuOpen(false);
                            }}
                            className={`flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-colors cursor-pointer ${
                              selected
                                ? 'bg-zinc-100 dark:bg-zinc-800 font-medium text-zinc-900 dark:text-zinc-100'
                                : 'text-zinc-600 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60'
                            }`}
                          >
                            <span>{opt.label}</span>
                            {selected && <Check className="h-3.5 w-3.5 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Send / Abort button */}
            {isGenerating ? (
              <button
                type="button"
                onClick={onAbort}
                aria-label="Dừng tạo phản hồi"
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300 transition-colors cursor-pointer shrink-0"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSubmit}
                disabled={!canSend}
                aria-label="Gửi"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors shrink-0 ${
                  canSend
                    ? 'bg-zinc-900 text-white hover:bg-zinc-700 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300 cursor-pointer'
                    : 'bg-zinc-200 text-zinc-400 dark:bg-zinc-700 dark:text-zinc-500 cursor-not-allowed'
                }`}
              >
                <ArrowUp className="h-4 w-4 stroke-[2.25]" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
