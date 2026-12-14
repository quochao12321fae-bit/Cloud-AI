import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type {
  AppSettings,
  ChatMessage,
  ChatSession,
  DiagnosticErrorInfo,
  ImageAspectRatio,
  InputMode,
  MessageAttachment,
  ProviderId,
  StorageStatus,
} from './types';
import { processMediaFiles } from './lib/mediaUtils';
import {
  clampFalStrength,
  createDefaultSettings,
  DEFAULT_FAL_STRENGTH,
  PROVIDER_ORDER,
} from './lib/providers';
import { applyDiscoveryToProvider, type DiscoveryResult } from './lib/modelDiscovery';
import {
  clearAllSessions,
  deleteSessionById,
  loadAllSessions,
  loadSettings,
  requestPersistentStorage,
  saveSession,
  saveSettings,
} from './lib/storage';
import {
  checkFastImagePrefix,
  executeUserPrompt,
  ProviderDiagnosticError,
} from './lib/aiClient';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { MessageList } from './components/MessageList';
import { ChatInput } from './components/ChatInput';
import { SettingsModal } from './components/SettingsModal';
import { ImageLightbox, type LightboxImageData } from './components/ImageLightbox';
import { ImageLibraryModal } from './components/ImageLibraryModal';
import { OfflineBanner } from './components/OfflineBanner';

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function deriveSessionTitle(text: string, attachments?: MessageAttachment[]): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned) {
    return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
  }
  if (attachments && attachments.length > 0) {
    const hasVideo = attachments.some((a) => a.type === 'video');
    const hasImage = attachments.some((a) => a.type === 'image');
    if (hasVideo && !hasImage) return 'Phân tích video';
    if (hasImage && !hasVideo) return 'Phân tích hình ảnh';
    return 'Phân tích tệp đính kèm';
  }
  return 'Đoạn chat mới';
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(() => createDefaultSettings());
  const [sessions, setSessions] = useState<ChatSession[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [imageLibraryOpen, setImageLibraryOpen] = useState(false);
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [lightboxImage, setLightboxImage] = useState<LightboxImageData | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [storageStatus, setStorageStatus] = useState<StorageStatus>({
    persisted: null,
    usageBytes: null,
    quotaBytes: null,
  });

  const showToast = useCallback((message: string) => {
    if (!message) return;
    setToastMessage(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const [inputText, setInputText] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<MessageAttachment[]>([]);
  const [isProcessingFiles, setIsProcessingFiles] = useState(false);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const dragDepthRef = useRef(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingLabel, setGeneratingLabel] = useState('Đang xử lý...');
  const abortControllerRef = useRef<AbortController | null>(null);
  const latestSettingsRef = useRef<AppSettings>(settings);
  latestSettingsRef.current = settings;

  // Hydrate settings & sessions from IndexedDB and request browser Storage Persistence
  useEffect(() => {
    let active = true;
    async function bootstrap() {
      const [loadedSettings, loadedSessions, persistedStatus] = await Promise.all([
        loadSettings(),
        loadAllSessions(),
        requestPersistentStorage(),
      ]);
      if (!active) return;
      setSettings(loadedSettings);
      latestSettingsRef.current = loadedSettings;
      setSessions(loadedSessions);
      setStorageStatus(persistedStatus);
      setHydrated(true);
    }
    void bootstrap();
    return () => {
      active = false;
    };
  }, []);

  // Sync Tailwind dark class & browser theme-color meta tag
  useEffect(() => {
    const isDark = settings.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    const metaThemeColor = document.querySelector('meta[name="theme-color"]');
    if (metaThemeColor) {
      metaThemeColor.setAttribute('content', isDark ? '#0a0a0a' : '#ffffff');
    }
  }, [settings.theme]);

  // Persist settings updates to IndexedDB
  const persistSettingsUpdate = useCallback((next: AppSettings) => {
    setSettings(next);
    latestSettingsRef.current = next;
    void saveSettings(next);
  }, []);

  const handleModelsDiscovered = useCallback(
    (providerId: ProviderId, discovery: DiscoveryResult) => {
      const current = latestSettingsRef.current;
      const updatedProvider = applyDiscoveryToProvider(current.providers[providerId], discovery);
      const next: AppSettings = {
        ...current,
        providers: {
          ...current.providers,
          [providerId]: updatedProvider,
        },
      };
      persistSettingsUpdate(next);
    },
    [persistSettingsUpdate]
  );

  const activeSession = useMemo(
    () => sessions.find((s) => s.id === activeSessionId) ?? null,
    [sessions, activeSessionId]
  );

  const hasAnyApiKey = useMemo(
    () => PROVIDER_ORDER.some((id) => Boolean(settings.providers[id].apiKey.trim())),
    [settings.providers]
  );

  const totalImageCount = useMemo(
    () =>
      sessions.reduce(
        (sum, s) => sum + s.messages.filter((m) => Boolean(m.imageDataUrl)).length,
        0
      ),
    [sessions]
  );

  const handleToggleTheme = () => {
    persistSettingsUpdate({
      ...settings,
      theme: settings.theme === 'dark' ? 'light' : 'dark',
    });
  };

  const handleSelectProvider = (providerId: ProviderId) => {
    persistSettingsUpdate({
      ...settings,
      activeProviderId: providerId,
    });
  };

  const handleChangeMode = (mode: InputMode) => {
    persistSettingsUpdate({
      ...settings,
      mode,
    });
  };

  const handleChangeAspectRatio = (aspectRatio: ImageAspectRatio) => {
    persistSettingsUpdate({
      ...settings,
      aspectRatio,
    });
  };

  const handleChangeFalStrength = (strength: number) => {
    persistSettingsUpdate({
      ...settings,
      falStrength: clampFalStrength(strength),
    });
  };

  const handleAddFiles = useCallback(
    async (files: File[]) => {
      if (!files.length) return;
      const MAX_ATTACHMENTS = 6;
      setIsProcessingFiles(true);
      try {
        const { attachments: processed, warnings } = await processMediaFiles(files);
        if (processed.length > 0) {
          setPendingAttachments((prev) => {
            const remaining = Math.max(0, MAX_ATTACHMENTS - prev.length);
            if (remaining === 0) {
              showToast(`Tối đa ${MAX_ATTACHMENTS} tệp đính kèm mỗi tin nhắn.`);
              return prev;
            }
            if (processed.length > remaining) {
              showToast(`Chỉ đính kèm tối đa ${MAX_ATTACHMENTS} tệp mỗi tin nhắn.`);
            }
            return [...prev, ...processed.slice(0, remaining)];
          });
        }
        if (warnings.length > 0) {
          showToast(warnings[0]);
        }
      } finally {
        setIsProcessingFiles(false);
      }
    },
    [showToast]
  );

  const handleRemoveAttachment = useCallback((attachmentId: string) => {
    setPendingAttachments((prev) => prev.filter((item) => item.id !== attachmentId));
  }, []);

  const handleSwitchToGemini = useCallback(() => {
    persistSettingsUpdate({
      ...latestSettingsRef.current,
      activeProviderId: 'gemini',
    });
    showToast('Đã chuyển sang Google Gemini để phân tích video gốc');
  }, [persistSettingsUpdate, showToast]);

  const handleWorkspaceDragEnter = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current += 1;
    setIsDraggingFiles(true);
  };

  const handleWorkspaceDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  const handleWorkspaceDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer?.types?.includes('Files')) return;
    e.preventDefault();
    dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
    if (dragDepthRef.current === 0) {
      setIsDraggingFiles(false);
    }
  };

  const handleWorkspaceDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    dragDepthRef.current = 0;
    setIsDraggingFiles(false);
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (dropped.length > 0) {
      void handleAddFiles(dropped);
    }
  };

  const handleNewChat = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
    setFocusMessageId(null);
    setActiveSessionId(null);
  };

  const handleSelectSession = (sessionId: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
    setFocusMessageId(null);
    setActiveSessionId(sessionId);
  };

  const handleTogglePinSession = (sessionId: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const nextPinned = !s.pinned;
        const updated: ChatSession = {
          ...s,
          pinned: nextPinned,
          pinnedAt: nextPinned ? Date.now() : undefined,
        };
        void saveSession(updated);
        return updated;
      })
    );
  };

  const handleRenameSession = (sessionId: string, newTitle: string) => {
    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== sessionId) return s;
        const updated = { ...s, title: newTitle };
        void saveSession(updated);
        return updated;
      })
    );
  };

  const handleDeleteSession = (sessionId: string) => {
    setSessions((prev) => prev.filter((s) => s.id !== sessionId));
    if (activeSessionId === sessionId) {
      setActiveSessionId(null);
      setFocusMessageId(null);
    }
    void deleteSessionById(sessionId);
  };

  const handleJumpToChat = (sessionId: string, messageId: string) => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
      setIsGenerating(false);
    }
    setImageLibraryOpen(false);
    setActiveSessionId(sessionId);
    setFocusMessageId(messageId);
    window.setTimeout(() => {
      setFocusMessageId((current) => (current === messageId ? null : current));
    }, 2400);
  };

  const handleDeleteImage = (sessionId: string, messageId: string) => {
    setSessions((prev) =>
      prev.map((session) => {
        if (session.id !== sessionId) return session;
        const updatedMessages = session.messages
          .map((msg) => {
            if (msg.id !== messageId) return msg;
            if (msg.content.trim()) {
              return { ...msg, imageDataUrl: undefined, imagePrompt: undefined };
            }
            return null;
          })
          .filter((msg): msg is ChatMessage => msg !== null);

        const updatedSession: ChatSession = {
          ...session,
          messages: updatedMessages,
        };
        void saveSession(updatedSession);
        return updatedSession;
      })
    );
    showToast('Đã xoá ảnh');
  };

  const handleImportBackup = async (nextSettings: AppSettings, nextSessions: ChatSession[]) => {
    await saveSettings(nextSettings);
    await clearAllSessions();
    await Promise.all(nextSessions.map((s) => saveSession(s)));
    setSettings(nextSettings);
    latestSettingsRef.current = nextSettings;
    setSessions(nextSessions);
    setActiveSessionId(nextSessions[0]?.id ?? null);
  };

  const handleClearAllChats = async () => {
    await clearAllSessions();
    setSessions([]);
    setActiveSessionId(null);
  };

  const handleAbort = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setIsGenerating(false);
  };

  const runPromptAgainstSession = async (
    targetSession: ChatSession,
    promptText: string,
    modeOverride?: InputMode,
    historyOverride?: ChatMessage[]
  ) => {
    const activeProvider =
      latestSettingsRef.current.providers[latestSettingsRef.current.activeProviderId];
    const effectiveMode = modeOverride ?? latestSettingsRef.current.mode;
    const effectiveHistory = historyOverride ?? targetSession.messages;
    const latestUserMsg = [...effectiveHistory].reverse().find((m) => m.role === 'user');
    const latestAttachments = latestUserMsg?.attachments || [];
    const fastImg = checkFastImagePrefix(promptText).matched;

    const hasVideoAttachment = latestAttachments.some((a) => a.type === 'video');
    const hasImageAttachment = latestAttachments.some((a) => a.type === 'image');

    const isLikelyImage =
      effectiveMode === 'image' ||
      (activeProvider.id === 'fal' && hasImageAttachment) ||
      (Boolean(activeProvider.imageOnly) && effectiveMode !== 'chat') ||
      (effectiveMode === 'auto' && fastImg);

    setGeneratingLabel(
      isLikelyImage
        ? hasImageAttachment
          ? 'Đang chỉnh sửa hình ảnh...'
          : 'Đang tạo hình ảnh...'
        : hasVideoAttachment
          ? 'Đang phân tích video...'
          : hasImageAttachment
            ? 'Đang phân tích hình ảnh...'
            : 'Đang xử lý...'
    );
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await executeUserPrompt({
        userInput: promptText,
        mode: effectiveMode,
        aspectRatio: latestSettingsRef.current.aspectRatio,
        falStrength: latestSettingsRef.current.falStrength,
        historyWithUserMessage: effectiveHistory,
        provider: activeProvider,
        allProviders: latestSettingsRef.current.providers,
        signal: controller.signal,
        onStatusChange: (label) => setGeneratingLabel(label),
        onModelsDiscovered: handleModelsDiscovered,
      });

      const assistantMessage: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: result.text,
        imageDataUrl: result.imageDataUrl,
        imagePrompt: result.imagePrompt,
        imageEndpoint: result.imageEndpoint,
        imageStrength: result.imageStrength,
        imageSizeLabel: result.imageSizeLabel,
        promptTranslatedBy: result.promptTranslatedBy,
        providerId: result.effectiveProviderId,
        modelId: result.modelId,
        fellBack: result.fellBack,
        fallbackFromModel: result.fallbackFromModel,
        attemptTrace: result.attemptTrace,
        createdAt: Date.now(),
      };

      const completedSession: ChatSession = {
        ...targetSession,
        updatedAt: Date.now(),
        messages: [...targetSession.messages, assistantMessage],
      };

      setSessions((prev) => {
        const withoutCurrent = prev.filter((s) => s.id !== completedSession.id);
        return [completedSession, ...withoutCurrent];
      });
      const savedOk = await saveSession(completedSession);
      if (!savedOk) {
        showToast('Bộ nhớ trình duyệt gần đầy — hãy xuất sao lưu hoặc xoá bớt ảnh/video cũ.');
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }

      let errorInfo: DiagnosticErrorInfo;
      if (err instanceof ProviderDiagnosticError) {
        errorInfo = err.info;
      } else {
        const raw = err instanceof Error ? err.message : String(err);
        errorInfo = {
          category: 'unknown',
          title: `Không thể kết nối tới ${activeProvider.shortName}`,
          explanation: 'Đã xảy ra lỗi không xác định trong quá trình gọi API.',
          providerName: activeProvider.name,
          rawMessage: raw,
          attempts: [],
        };
      }

      const errorMessage: ChatMessage = {
        id: generateId(),
        role: 'assistant',
        content: errorInfo.explanation,
        providerId: activeProvider.id,
        modelId: errorInfo.modelId,
        attemptTrace: errorInfo.attempts,
        error: true,
        errorInfo,
        createdAt: Date.now(),
      };

      const sessionWithError: ChatSession = {
        ...targetSession,
        updatedAt: Date.now(),
        messages: [...targetSession.messages, errorMessage],
      };

      setSessions((prev) => {
        const withoutCurrent = prev.filter((s) => s.id !== sessionWithError.id);
        return [sessionWithError, ...withoutCurrent];
      });
      await saveSession(sessionWithError);
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      setIsGenerating(false);
    }
  };

  const handleSend = async () => {
    const trimmed = inputText.trim();
    const attachmentsToSend = pendingAttachments;
    if ((!trimmed && attachmentsToSend.length === 0) || isGenerating || isProcessingFiles) return;

    const now = Date.now();
    const userMessage: ChatMessage = {
      id: generateId(),
      role: 'user',
      content: trimmed,
      attachments: attachmentsToSend.length > 0 ? attachmentsToSend : undefined,
      createdAt: now,
    };

    let targetSession: ChatSession;
    if (activeSession) {
      targetSession = {
        ...activeSession,
        updatedAt: now,
        messages: [...activeSession.messages, userMessage],
      };
    } else {
      targetSession = {
        id: generateId(),
        title: deriveSessionTitle(trimmed, attachmentsToSend),
        createdAt: now,
        updatedAt: now,
        messages: [userMessage],
      };
    }

    setInputText('');
    setPendingAttachments([]);
    setActiveSessionId(targetSession.id);
    setSessions((prev) => {
      const withoutCurrent = prev.filter((s) => s.id !== targetSession.id);
      return [targetSession, ...withoutCurrent];
    });
    void saveSession(targetSession);

    await runPromptAgainstSession(targetSession, trimmed);
  };

  const handleRetryMessage = async (errorMessageId: string) => {
    if (!activeSession || isGenerating) return;
    const errorIndex = activeSession.messages.findIndex((m) => m.id === errorMessageId);
    if (errorIndex < 0) return;

    // Find the preceding user message to retry
    let lastUserMsg: ChatMessage | null = null;
    for (let i = errorIndex - 1; i >= 0; i--) {
      if (activeSession.messages[i].role === 'user') {
        lastUserMsg = activeSession.messages[i];
        break;
      }
    }
    if (!lastUserMsg) return;

    const trimmedSession: ChatSession = {
      ...activeSession,
      updatedAt: Date.now(),
      messages: activeSession.messages.filter((m) => m.id !== errorMessageId),
    };

    setSessions((prev) => {
      const withoutCurrent = prev.filter((s) => s.id !== trimmedSession.id);
      return [trimmedSession, ...withoutCurrent];
    });
    void saveSession(trimmedSession);

    await runPromptAgainstSession(trimmedSession, lastUserMsg.content);
  };

  const handleRegenerateImage = async (targetMessage: ChatMessage) => {
    if (!activeSession || isGenerating) return;

    const msgIdx = activeSession.messages.findIndex((m) => m.id === targetMessage.id);
    let sourceUserIdx = -1;
    for (let i = msgIdx - 1; i >= 0; i--) {
      if (activeSession.messages[i].role === 'user') {
        sourceUserIdx = i;
        break;
      }
    }

    const promptToUse =
      targetMessage.imagePrompt?.trim() ||
      (sourceUserIdx >= 0 ? activeSession.messages[sourceUserIdx].content.trim() : '');
    const sourceHistory =
      sourceUserIdx >= 0 ? activeSession.messages.slice(0, sourceUserIdx + 1) : activeSession.messages;
    const hasRefImage =
      sourceUserIdx >= 0 &&
      Boolean(activeSession.messages[sourceUserIdx].attachments?.some((a) => a.type === 'image'));

    if (!promptToUse && !hasRefImage) return;

    await runPromptAgainstSession(activeSession, promptToUse, 'image', sourceHistory);
  };

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100">
      {/* Collapsible Sidebar (Desktop) & Slide-Over Drawer (Mobile) */}
      <Sidebar
        open={sidebarOpen}
        sessions={sessions}
        activeSessionId={activeSessionId}
        totalImageCount={totalImageCount}
        onCloseMobile={() => {
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setSidebarOpen(false);
          }
        }}
        onNewChat={handleNewChat}
        onOpenImageLibrary={() => setImageLibraryOpen(true)}
        onSelectSession={handleSelectSession}
        onTogglePinSession={handleTogglePinSession}
        onRenameSession={handleRenameSession}
        onDeleteSession={handleDeleteSession}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {/* Main Workspace (supports full-window Drag & Drop for images/videos) */}
      <div
        className="relative flex min-w-0 flex-1 flex-col"
        onDragEnter={handleWorkspaceDragEnter}
        onDragOver={handleWorkspaceDragOver}
        onDragLeave={handleWorkspaceDragLeave}
        onDrop={handleWorkspaceDrop}
      >
        <TopHeader
          providers={settings.providers}
          activeProviderId={settings.activeProviderId}
          theme={settings.theme}
          sidebarOpen={sidebarOpen}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onSelectProvider={handleSelectProvider}
          onToggleTheme={handleToggleTheme}
          onOpenSettings={() => setSettingsOpen(true)}
        />

        <OfflineBanner />

        <main className="flex min-h-0 flex-1 flex-col">
          <MessageList
            messages={activeSession?.messages ?? []}
            focusMessageId={focusMessageId}
            isGenerating={isGenerating}
            generatingLabel={generatingLabel}
            hasAnyApiKey={!hydrated || hasAnyApiKey}
            providers={settings.providers}
            onOpenSettings={() => setSettingsOpen(true)}
            onZoomImage={(image) => setLightboxImage(image)}
            onRetryMessage={(id) => void handleRetryMessage(id)}
            onRegenerateImage={(msg) => void handleRegenerateImage(msg)}
            onDeleteImage={(messageId) => {
              if (activeSession) handleDeleteImage(activeSession.id, messageId);
            }}
            onNotify={showToast}
          />

          <ChatInput
            value={inputText}
            mode={settings.mode}
            aspectRatio={settings.aspectRatio}
            falStrength={settings.falStrength ?? DEFAULT_FAL_STRENGTH}
            activeProviderId={settings.activeProviderId}
            activeProviderShortName={settings.providers[settings.activeProviderId].shortName}
            hasGeminiKey={Boolean(settings.providers.gemini.apiKey.trim())}
            attachments={pendingAttachments}
            isProcessingFiles={isProcessingFiles}
            isGenerating={isGenerating}
            onChange={setInputText}
            onChangeMode={handleChangeMode}
            onChangeAspectRatio={handleChangeAspectRatio}
            onChangeFalStrength={handleChangeFalStrength}
            onAddFiles={(files) => void handleAddFiles(files)}
            onRemoveAttachment={handleRemoveAttachment}
            onSwitchToGemini={handleSwitchToGemini}
            onSubmit={() => void handleSend()}
            onAbort={handleAbort}
          />
        </main>

        {/* Minimalist Drag & Drop Overlay */}
        {isDraggingFiles && (
          <div className="pointer-events-none absolute inset-3 z-40 flex flex-col items-center justify-center rounded-3xl border-2 border-dashed border-zinc-400 dark:border-zinc-500 bg-white/90 dark:bg-zinc-900/90 backdrop-blur-xs">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 shadow-sm">
              <Upload className="h-5 w-5" />
            </div>
            <p className="mt-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Thả ảnh hoặc video để đính kèm
            </p>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Hỗ trợ PNG, JPG, WebP, GIF và MP4, WebM, MOV (tối đa 20MB)
            </p>
          </div>
        )}
      </div>

      {/* Image Library Modal */}
      <ImageLibraryModal
        open={imageLibraryOpen}
        disableEscape={Boolean(lightboxImage)}
        sessions={sessions}
        providers={settings.providers}
        onClose={() => setImageLibraryOpen(false)}
        onZoomImage={(image) => setLightboxImage(image)}
        onJumpToChat={handleJumpToChat}
        onDeleteImage={handleDeleteImage}
        onNotify={showToast}
      />

      {/* Settings & Backup Modal */}
      <SettingsModal
        open={settingsOpen}
        settings={settings}
        sessions={sessions}
        storageStatus={storageStatus}
        onClose={() => setSettingsOpen(false)}
        onUpdateSettings={persistSettingsUpdate}
        onImportBackup={handleImportBackup}
        onClearAllChats={handleClearAllChats}
      />

      {/* Fullscreen Image Zoom Lightbox */}
      <ImageLightbox
        image={lightboxImage}
        onClose={() => setLightboxImage(null)}
        onNotify={showToast}
      />

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 left-1/2 z-[60] max-w-[90vw] -translate-x-1/2 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 py-2.5 text-xs font-medium text-white dark:text-zinc-900 shadow-lg text-center"
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
