import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, Ratio, Square } from 'lucide-react';
import type { ImageAspectRatio, InputMode, ProviderId } from '../types';
import { ASPECT_RATIO_OPTIONS } from '../lib/providers';
import { checkFastImagePrefix } from '../lib/aiClient';

interface ChatInputProps {
  value: string;
  mode: InputMode;
  aspectRatio: ImageAspectRatio;
  activeProviderId: ProviderId;
  isGenerating: boolean;
  onChange: (value: string) => void;
  onChangeMode: (mode: InputMode) => void;
  onChangeAspectRatio: (ratio: ImageAspectRatio) => void;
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
  activeProviderId,
  isGenerating,
  onChange,
  onChangeMode,
  onChangeAspectRatio,
  onSubmit,
  onAbort,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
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

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (!isGenerating && value.trim()) {
        onSubmit();
      }
    }
  };

  const showAspectRatio =
    mode === 'image' ||
    (activeProviderId === 'fal' && mode !== 'chat') ||
    (mode === 'auto' && checkFastImagePrefix(value).matched);

  const activeRatioObj =
    ASPECT_RATIO_OPTIONS.find((opt) => opt.id === aspectRatio) || ASPECT_RATIO_OPTIONS[0];

  const placeholder =
    activeProviderId === 'fal' && mode !== 'chat'
      ? 'Mô tả hình ảnh muốn tạo bằng Fal.ai (FLUX)...'
      : mode === 'image'
        ? 'Mô tả hình ảnh bạn muốn tạo...'
        : mode === 'chat'
          ? 'Nhập tin nhắn...'
          : 'Nhắn tin hoặc mô tả ảnh muốn vẽ...';

  const canSend = Boolean(value.trim()) && !isGenerating;

  return (
    <div className="shrink-0 bg-gradient-to-t from-white via-white to-white/0 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-900/0 px-3 sm:px-6 pb-4 pt-2">
      <div className="mx-auto w-full max-w-3xl">
        <div className="rounded-3xl border border-zinc-200/90 dark:border-zinc-700/80 bg-zinc-50 dark:bg-zinc-800/85 shadow-sm focus-within:border-zinc-400 dark:focus-within:border-zinc-500 transition-colors">
          <textarea
            ref={textareaRef}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={placeholder}
            aria-label="Nhập nội dung trò chuyện hoặc yêu cầu tạo ảnh"
            className="block max-h-[180px] min-h-[48px] w-full resize-none bg-transparent px-5 pt-3.5 pb-1.5 text-[15px] leading-relaxed text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100 dark:placeholder:text-zinc-500 focus:outline-none"
          />

          <div className="flex items-center justify-between gap-2 px-3 pb-2.5 pt-1">
            <div className="flex flex-wrap items-center gap-1.5 min-w-0">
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
