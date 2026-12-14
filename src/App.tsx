import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  AppSettings,
  ChatMessage,
  ChatSession,
  DiagnosticErrorInfo,
  ImageAspectRatio,
  InputMode,
  ProviderId,
  StorageStatus,
} from './types';
import { createDefaultSettings, PROVIDER_ORDER } from './lib/providers';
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

function deriveSessionTitle(text: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Đoạn chat mới';
  return cleaned.length > 48 ? `${cleaned.slice(0, 48)}…` : cleaned;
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
    modeOverride?: InputMode
  ) => {
    const activeProvider =
      latestSettingsRef.current.providers[latestSettingsRef.current.activeProviderId];
    const effectiveMode = modeOverride ?? latestSettingsRef.current.mode;
    const isLikelyImage =
      effectiveMode === 'image' ||
      (Boolean(activeProvider.imageOnly) && effectiveMode !== 'chat') ||
      (effectiveMode === 'auto' && checkFastImagePrefix(promptText).matched);

    setGeneratingLabel(isLikelyImage ? 'Đang tạo hình ảnh...' : 'Đang xử lý...');
    setIsGenerating(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      const result = await executeUserPrompt({
        userInput: promptText,
        mode: effectiveMode,
        aspectRatio: latestSettingsRef.current.aspectRatio,
        historyWithUserMessage: targetSession.messages,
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
      await saveSession(completedSession);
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
    if (!trimmed || isGenerating) return;

    const now = Date.now();
    const userMessage: ChatMessage = {
      id: generateId(),
      role: 'user',
      content: trimmed,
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
        title: deriveSessionTitle(trimmed),
        createdAt: now,
        updatedAt: now,
        messages: [userMessage],
      };
    }

    setInputText('');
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

    let promptToUse = targetMessage.imagePrompt?.trim() || '';
    if (!promptToUse) {
      const msgIdx = activeSession.messages.findIndex((m) => m.id === targetMessage.id);
      for (let i = msgIdx - 1; i >= 0; i--) {
        if (activeSession.messages[i].role === 'user') {
          promptToUse = activeSession.messages[i].content.trim();
          break;
        }
      }
    }
    if (!promptToUse) return;

    await runPromptAgainstSession(activeSession, promptToUse, 'image');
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

      {/* Main Workspace */}
      <div className="flex min-w-0 flex-1 flex-col">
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
            activeProviderId={settings.activeProviderId}
            isGenerating={isGenerating}
            onChange={setInputText}
            onChangeMode={handleChangeMode}
            onChangeAspectRatio={handleChangeAspectRatio}
            onSubmit={() => void handleSend()}
            onAbort={handleAbort}
          />
        </main>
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
