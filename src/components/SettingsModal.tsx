import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Database,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Pin,
  RefreshCw,
  RotateCcw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AppSettings,
  ChatSession,
  DiscoveredModelEntry,
  ProviderConfig,
  ProviderId,
  StorageStatus,
} from '../types';
import {
  parseMultiApiKeys,
  PROVIDER_IMAGE_PRESETS,
  PROVIDER_ORDER,
} from '../lib/providers';
import {
  applyDiscoveryToProvider,
  discoverProviderModels,
  getKeyFingerprint,
} from '../lib/modelDiscovery';
import {
  createBackupPayload,
  formatBytes,
  getStorageEstimate,
  parseBackupFile,
} from '../lib/storage';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  sessions: ChatSession[];
  storageStatus: StorageStatus;
  onClose: () => void;
  onUpdateSettings: (next: AppSettings) => void;
  onImportBackup: (nextSettings: AppSettings, nextSessions: ChatSession[]) => Promise<void>;
  onClearAllChats: () => Promise<void>;
}

type SettingsTab = 'api' | 'backup';

function formatScanTime(timestamp?: number): string {
  if (!timestamp) return '';
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

interface ModelListSectionProps {
  label: string;
  models: DiscoveredModelEntry[];
  preferredModelId?: string;
  onToggleModel: (modelId: string) => void;
  onPinModel: (modelId: string) => void;
}

const ModelListSection: React.FC<ModelListSectionProps> = ({
  label,
  models,
  preferredModelId,
  onToggleModel,
  onPinModel,
}) => {
  const [expanded, setExpanded] = useState(false);
  const visibleModels = expanded ? models : models.slice(0, 8);
  const hiddenCount = Math.max(0, models.length - visibleModels.length);
  const enabledCount = models.filter((m) => m.enabled).length;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
        <span className="font-medium">
          {label} ({enabledCount}/{models.length})
        </span>
        <span>Cao ➔ Thấp · Chạm để bật/tắt, ghim để ưu tiên</span>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {visibleModels.map((entry, idx) => {
          const isPinned = preferredModelId === entry.id;
          return (
            <div
              key={entry.id}
              className={`inline-flex items-center rounded-lg border text-[11px] font-mono transition-colors ${
                entry.enabled
                  ? isPinned
                    ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900'
                    : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-800 dark:text-zinc-200'
                  : 'border-zinc-200/60 dark:border-zinc-800/80 bg-transparent text-zinc-400 dark:text-zinc-600 line-through'
              }`}
            >
              <button
                type="button"
                onClick={() => onToggleModel(entry.id)}
                title={entry.enabled ? 'Tắt model khỏi chuỗi dự phòng' : 'Bật lại model này'}
                className="inline-flex items-center gap-1 px-2 py-1 cursor-pointer"
              >
                <span className="opacity-55 tabular-nums">#{idx + 1}</span>
                <span>{entry.id}</span>
              </button>

              {entry.enabled && (
                <button
                  type="button"
                  onClick={() => onPinModel(entry.id)}
                  aria-label={isPinned ? 'Bỏ ghim model ưu tiên' : `Ghim ${entry.id} làm model ưu tiên`}
                  title={isPinned ? 'Bỏ ghim model ưu tiên' : 'Ghim làm model ưu tiên hàng đầu'}
                  className={`inline-flex h-6 w-6 items-center justify-center rounded-r-md border-l transition-colors cursor-pointer ${
                    isPinned
                      ? 'border-white/20 dark:border-zinc-900/20 text-white dark:text-zinc-900'
                      : 'border-zinc-200/80 dark:border-zinc-800 text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
                  }`}
                >
                  <Pin className={`h-3 w-3 ${isPinned ? 'fill-current' : ''}`} />
                </button>
              )}
            </div>
          );
        })}

        {hiddenCount > 0 && (
          <button
            type="button"
            onClick={() => setExpanded(true)}
            className="inline-flex items-center rounded-lg border border-dashed border-zinc-300 dark:border-zinc-700 px-2.5 py-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
          >
            +{hiddenCount} model nữa
          </button>
        )}

        {expanded && models.length > 8 && (
          <button
            type="button"
            onClick={() => setExpanded(false)}
            className="inline-flex items-center rounded-lg px-2 py-1 text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
          >
            Thu gọn
          </button>
        )}
      </div>
    </div>
  );
};

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  settings,
  sessions,
  storageStatus,
  onClose,
  onUpdateSettings,
  onImportBackup,
  onClearAllChats,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('api');
  const [pasteInput, setPasteInput] = useState('');
  const [selectedAddProvider, setSelectedAddProvider] = useState<ProviderId | 'auto'>('auto');
  const [pasteFeedback, setPasteFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [revealedKeys, setRevealedKeys] = useState<Record<ProviderId, boolean>>({
    gemini: false,
    grok: false,
    openai: false,
    openrouter: false,
    fal: false,
    venice: false,
  });

  const [scanningMap, setScanningMap] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [scanNoticeMap, setScanNoticeMap] = useState<
    Partial<Record<ProviderId, { type: 'success' | 'error'; message: string }>>
  >({});

  const [includeKeysInExport, setIncludeKeysInExport] = useState(true);
  const [backupFeedback, setBackupFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [confirmClearChats, setConfirmClearChats] = useState(false);
  const [liveStorage, setLiveStorage] = useState<StorageStatus>(storageStatus);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const latestSettingsRef = useRef<AppSettings>(settings);
  latestSettingsRef.current = settings;

  useEffect(() => {
    setLiveStorage(storageStatus);
  }, [storageStatus]);

  useEffect(() => {
    if (!open) return;
    setPasteFeedback(null);
    setBackupFeedback(null);
    setConfirmClearChats(false);

    void getStorageEstimate().then(setLiveStorage);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const totalImages = sessions.reduce(
    (sum, s) => sum + s.messages.filter((m) => Boolean(m.imageDataUrl)).length,
    0
  );

  const scanProvider = async (providerId: ProviderId, explicitConfig?: ProviderConfig) => {
    const targetConfig = explicitConfig || latestSettingsRef.current.providers[providerId];
    if (targetConfig.imageOnly) {
      return;
    }
    if (!targetConfig.apiKey.trim()) {
      setScanNoticeMap((prev) => ({
        ...prev,
        [providerId]: { type: 'error', message: 'Hãy nhập API Key trước khi quét.' },
      }));
      return;
    }

    setScanningMap((prev) => ({ ...prev, [providerId]: true }));
    setScanNoticeMap((prev) => ({ ...prev, [providerId]: undefined }));

    try {
      const discovery = await discoverProviderModels(targetConfig);
      const currentSettings = latestSettingsRef.current;
      const updatedProvider = applyDiscoveryToProvider(
        currentSettings.providers[providerId],
        discovery
      );
      const nextSettings: AppSettings = {
        ...currentSettings,
        providers: {
          ...currentSettings.providers,
          [providerId]: updatedProvider,
        },
      };
      latestSettingsRef.current = nextSettings;
      onUpdateSettings(nextSettings);

      setScanNoticeMap((prev) => ({
        ...prev,
        [providerId]: {
          type: 'success',
          message: `Đã quét ${discovery.chatModels.length} model chat · ${discovery.imageModels.length} model ảnh.`,
        },
      }));
    } catch (err) {
      setScanNoticeMap((prev) => ({
        ...prev,
        [providerId]: {
          type: 'error',
          message: err instanceof Error ? err.message : 'Quét model thất bại.',
        },
      }));
    } finally {
      setScanningMap((prev) => ({ ...prev, [providerId]: false }));
    }
  };

  const handleAutoDetectKeys = () => {
    if (!pasteInput.trim()) {
      setPasteFeedback({
        type: 'error',
        message: 'Vui lòng dán ít nhất một API Key trước khi nhận diện.',
      });
      return;
    }

    const { detected, unknown } = parseMultiApiKeys(pasteInput, selectedAddProvider);
    if (detected.length === 0) {
      setPasteFeedback({
        type: 'error',
        message:
          'Không nhận diện được định dạng khóa hợp lệ (AIza..., xai-..., sk-or-..., sk-..., uuid:secret). Hãy chọn thủ công nhà cung cấp bên cạnh (ví dụ Venice AI hoặc Fal.ai).',
      });
      return;
    }

    const nextProviders = { ...settings.providers };
    for (const item of detected) {
      nextProviders[item.providerId] = {
        ...nextProviders[item.providerId],
        apiKey: item.apiKey,
      };
    }

    const currentHasKey = Boolean(nextProviders[settings.activeProviderId].apiKey.trim());
    const nextActiveId = currentHasKey ? settings.activeProviderId : detected[0].providerId;

    const nextSettings: AppSettings = {
      ...settings,
      providers: nextProviders,
      activeProviderId: nextActiveId,
    };
    latestSettingsRef.current = nextSettings;
    onUpdateSettings(nextSettings);

    const detectedNames = detected.map((d) => nextProviders[d.providerId].name).join(', ');
    const unknownNote =
      unknown.length > 0 ? ` (bỏ qua ${unknown.length} chuỗi không khớp tiền tố)` : '';
    const scannable = detected.filter((item) => !nextProviders[item.providerId].imageOnly);

    setPasteInput('');
    setPasteFeedback({
      type: 'success',
      message:
        scannable.length > 0
          ? `Đã lưu API Key cho: ${detectedNames}${unknownNote}. Đang tự động quét model...`
          : `Đã lưu API Key cho: ${detectedNames}${unknownNote}.`,
    });

    // Automatically scan models for every newly added scannable key in parallel
    for (const item of scannable) {
      void scanProvider(item.providerId, nextProviders[item.providerId]);
    }
  };

  const updateProviderField = (
    providerId: ProviderId,
    field: 'apiKey' | 'chatModel' | 'imageModel',
    value: string
  ) => {
    const target = settings.providers[providerId];
    const updatedProvider: ProviderConfig = {
      ...target,
      [field]: value,
    };
    if (field === 'apiKey' && !value.trim()) {
      updatedProvider.discoveredChatModels = undefined;
      updatedProvider.discoveredImageModels = undefined;
      updatedProvider.preferredChatModel = undefined;
      updatedProvider.preferredImageModel = undefined;
      updatedProvider.lastScannedAt = undefined;
      updatedProvider.scannedKeyFingerprint = undefined;
    }
    const nextSettings: AppSettings = {
      ...settings,
      providers: {
        ...settings.providers,
        [providerId]: updatedProvider,
      },
    };
    latestSettingsRef.current = nextSettings;
    onUpdateSettings(nextSettings);
  };

  const handleApiKeyBlur = (providerId: ProviderId) => {
    const provider = latestSettingsRef.current.providers[providerId];
    if (provider.imageOnly) return;
    const trimmed = provider.apiKey.trim();
    if (trimmed.length < 12 || scanningMap[providerId]) return;
    const fp = getKeyFingerprint(trimmed);
    if (provider.scannedKeyFingerprint !== fp) {
      void scanProvider(providerId, provider);
    }
  };

  const toggleDiscoveredModel = (
    providerId: ProviderId,
    kind: 'chat' | 'image',
    modelId: string
  ) => {
    const provider = settings.providers[providerId];
    const listKey = kind === 'chat' ? 'discoveredChatModels' : 'discoveredImageModels';
    const prefKey = kind === 'chat' ? 'preferredChatModel' : 'preferredImageModel';
    const modelField = kind === 'chat' ? 'chatModel' : 'imageModel';

    const currentList = provider[listKey] || [];
    const nextList = currentList.map((m) =>
      m.id === modelId ? { ...m, enabled: !m.enabled } : m
    );

    const toggledEntry = nextList.find((m) => m.id === modelId);
    let nextPreferred = provider[prefKey];
    if (toggledEntry && !toggledEntry.enabled && nextPreferred === modelId) {
      nextPreferred = undefined;
    }
    const topEnabled = nextList.find((m) => m.enabled)?.id;

    const updatedProvider: ProviderConfig = {
      ...provider,
      [listKey]: nextList,
      [prefKey]: nextPreferred,
      [modelField]: nextPreferred || topEnabled || provider[modelField],
    };

    onUpdateSettings({
      ...settings,
      providers: {
        ...settings.providers,
        [providerId]: updatedProvider,
      },
    });
  };

  const pinDiscoveredModel = (
    providerId: ProviderId,
    kind: 'chat' | 'image',
    modelId: string
  ) => {
    const provider = settings.providers[providerId];
    const listKey = kind === 'chat' ? 'discoveredChatModels' : 'discoveredImageModels';
    const prefKey = kind === 'chat' ? 'preferredChatModel' : 'preferredImageModel';
    const modelField = kind === 'chat' ? 'chatModel' : 'imageModel';

    const isCurrentlyPinned = provider[prefKey] === modelId;
    const nextPreferred = isCurrentlyPinned ? undefined : modelId;
    const topEnabled = (provider[listKey] || []).find((m) => m.enabled)?.id;

    const updatedProvider: ProviderConfig = {
      ...provider,
      [prefKey]: nextPreferred,
      [modelField]: nextPreferred || topEnabled || provider[modelField],
    };

    onUpdateSettings({
      ...settings,
      providers: {
        ...settings.providers,
        [providerId]: updatedProvider,
      },
    });
  };

  const resetProviderModels = (providerId: ProviderId) => {
    const target = settings.providers[providerId];
    onUpdateSettings({
      ...settings,
      providers: {
        ...settings.providers,
        [providerId]: {
          ...target,
          chatModel: target.defaultChatModel,
          imageModel: target.defaultImageModel,
          preferredChatModel: undefined,
          preferredImageModel: undefined,
        },
      },
    });
  };

  const handleExportJson = () => {
    try {
      const payload = createBackupPayload(settings, sessions, includeKeysInExport);
      const blob = new Blob([JSON.stringify(payload, null, 2)], {
        type: 'application/json;charset=utf-8',
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().slice(0, 10);
      link.href = url;
      link.download = `lumina-ai-backup-${dateStr}.json`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setBackupFeedback({
        type: 'success',
        message: `Đã xuất ${sessions.length} đoạn chat và cấu hình thành tệp JSON.`,
      });
    } catch {
      setBackupFeedback({
        type: 'error',
        message: 'Không thể tạo tệp sao lưu JSON.',
      });
    }
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const { settings: importedSettings, sessions: importedSessions } = parseBackupFile(text);
      await onImportBackup(importedSettings, importedSessions);
      const refreshedStorage = await getStorageEstimate();
      setLiveStorage(refreshedStorage);
      setBackupFeedback({
        type: 'success',
        message: `Đã khôi phục thành công ${importedSessions.length} đoạn chat và cấu hình.`,
      });
    } catch (err) {
      setBackupFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Nhập dữ liệu thất bại.',
      });
    }
  };

  const handleClearChatsConfirm = async () => {
    await onClearAllChats();
    setConfirmClearChats(false);
    const refreshedStorage = await getStorageEstimate();
    setLiveStorage(refreshedStorage);
    setBackupFeedback({
      type: 'success',
      message: 'Đã xóa toàn bộ lịch sử trò chuyện.',
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-3 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-zinc-200/80 dark:border-zinc-800 px-5 py-4">
          <h2
            id="settings-modal-title"
            className="text-base font-semibold text-zinc-900 dark:text-zinc-100"
          >
            Cài đặt &amp; Sao lưu
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cài đặt"
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Segmented Tabs */}
        <div className="border-b border-zinc-200/80 dark:border-zinc-800 px-5 py-2.5">
          <div className="inline-flex rounded-xl bg-zinc-100 dark:bg-zinc-800 p-1">
            <button
              type="button"
              onClick={() => setActiveTab('api')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'api'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>API Key &amp; Model</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('backup')}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                activeTab === 'backup'
                  ? 'bg-white dark:bg-zinc-700 text-zinc-900 dark:text-zinc-100 shadow-xs'
                  : 'text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              <Database className="h-3.5 w-3.5" />
              <span>Sao lưu &amp; Lưu trữ</span>
            </button>
          </div>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-5">
          {activeTab === 'api' ? (
            <div className="space-y-6">
              {/* Quick Multi-Key Paste & Auto-Detection */}
              <div>
                <label
                  htmlFor="multi-key-paste"
                  className="block text-sm font-medium text-zinc-900 dark:text-zinc-100"
                >
                  Dán nhanh nhiều API Key (tự động nhận diện &amp; quét model)
                </label>
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                  Dán một hoặc nhiều khóa (mỗi dòng một khóa). Tự nhận diện:{' '}
                  <span className="font-mono">AIza</span> (Gemini),{' '}
                  <span className="font-mono">xai-</span> (Grok),{' '}
                  <span className="font-mono">sk-or-</span> (OpenRouter),{' '}
                  <span className="font-mono">sk-</span> (OpenAI),{' '}
                  <span className="font-mono">uuid:secret</span> (Fal.ai). Với Venice AI hoặc khóa
                  tùy chỉnh, chọn thủ công nhà cung cấp bên dưới.
                </p>

                <textarea
                  id="multi-key-paste"
                  rows={3}
                  value={pasteInput}
                  onChange={(e) => setPasteInput(e.target.value)}
                  placeholder={'AIzaSy...\nxai-...\nxxxxxxxx-xxxx:yyyyyyyy (Fal.ai)\nVenice API Key...'}
                  className="mt-2.5 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3.5 py-2.5 font-mono text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:border-zinc-400 dark:focus:border-zinc-500 focus:outline-none"
                />

                <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
                  <select
                    aria-label="Chọn nhà cung cấp cho API Key"
                    value={selectedAddProvider}
                    onChange={(e) =>
                      setSelectedAddProvider(e.target.value as ProviderId | 'auto')
                    }
                    className="h-9 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 px-3 text-xs font-medium text-zinc-800 dark:text-zinc-200 focus:border-zinc-400 dark:focus:border-zinc-500 focus:outline-none cursor-pointer"
                  >
                    <option value="auto">Tự động nhận diện</option>
                    {PROVIDER_ORDER.map((pid) => (
                      <option key={pid} value={pid}>
                        {settings.providers[pid].name}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handleAutoDetectKeys}
                    className="inline-flex h-9 items-center gap-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>
                      {selectedAddProvider === 'auto'
                        ? 'Nhận diện & Lưu'
                        : `Lưu cho ${settings.providers[selectedAddProvider].shortName}`}
                    </span>
                  </button>

                  {pasteFeedback && (
                    <span
                      className={`text-xs ${
                        pasteFeedback.type === 'success'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {pasteFeedback.message}
                    </span>
                  )}
                </div>
              </div>

              {/* Per-Provider Configuration & Discovered Models */}
              <div className="divide-y divide-zinc-200/80 dark:divide-zinc-800 border-t border-zinc-200/80 dark:border-zinc-800">
                {PROVIDER_ORDER.map((id) => {
                  const provider = settings.providers[id];
                  const isRevealed = revealedKeys[id];
                  const isScanning = Boolean(scanningMap[id]);
                  const scanNotice = scanNoticeMap[id];
                  const hasKey = Boolean(provider.apiKey.trim());
                  const isCustomModels =
                    provider.chatModel !== provider.defaultChatModel ||
                    provider.imageModel !== provider.defaultImageModel ||
                    Boolean(provider.preferredChatModel) ||
                    Boolean(provider.preferredImageModel);

                  const discoveredChat = provider.discoveredChatModels || [];
                  const discoveredImage = provider.discoveredImageModels || [];

                  return (
                    <div key={id} className="py-5 first:pt-5 last:pb-1 space-y-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm">
                          <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                            {provider.name}
                          </span>
                          <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                            ·
                          </span>
                          <span className="font-mono text-xs text-zinc-400 dark:text-zinc-500">
                            {provider.keyPrefixHint}
                          </span>
                        </div>

                        <div className="flex items-center gap-3 text-xs">
                          <span
                            className={
                              hasKey
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-zinc-400 dark:text-zinc-500'
                            }
                          >
                            {hasKey ? 'Đã lưu khóa' : 'Chưa cấu hình'}
                          </span>
                          {provider.lastScannedAt && (
                            <span className="text-[11px] font-mono tabular-nums text-zinc-400 dark:text-zinc-500">
                              Quét {formatScanTime(provider.lastScannedAt)}
                            </span>
                          )}
                          {isCustomModels && (
                            <button
                              type="button"
                              onClick={() => resetProviderModels(id)}
                              className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors cursor-pointer"
                              title="Khôi phục Model ID mặc định"
                            >
                              <RotateCcw className="h-3 w-3" />
                              <span>Mặc định</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* API Key input + Quét model button */}
                      <div className="flex items-center gap-2">
                        <div className="relative flex flex-1 items-center">
                          <input
                            type={isRevealed ? 'text' : 'password'}
                            value={provider.apiKey}
                            onChange={(e) => updateProviderField(id, 'apiKey', e.target.value)}
                            onBlur={() => handleApiKeyBlur(id)}
                            placeholder={`API Key (${provider.keyPrefixHint})`}
                            autoComplete="off"
                            spellCheck={false}
                            className="h-10 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 pl-3.5 pr-10 font-mono text-xs text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:border-zinc-400 dark:focus:border-zinc-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedKeys((prev) => ({ ...prev, [id]: !prev[id] }))
                            }
                            aria-label={isRevealed ? 'Ẩn API Key' : 'Hiện API Key'}
                            className="absolute right-1.5 inline-flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                          >
                            {isRevealed ? (
                              <EyeOff className="h-4 w-4" />
                            ) : (
                              <Eye className="h-4 w-4" />
                            )}
                          </button>
                        </div>

                        {!provider.imageOnly && (
                          <button
                            type="button"
                            disabled={!hasKey || isScanning}
                            onClick={() => void scanProvider(id)}
                            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/80 px-3.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                          >
                            <RefreshCw className={`h-3.5 w-3.5 ${isScanning ? 'animate-spin' : ''}`} />
                            <span>{isScanning ? 'Đang quét...' : 'Quét model'}</span>
                          </button>
                        )}
                      </div>

                      {scanNotice && (
                        <p
                          className={`text-xs ${
                            scanNotice.type === 'success'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          {scanNotice.message}
                        </p>
                      )}

                      {/* Quick-select Image Model Presets (Fal.ai FLUX / Venice AI) */}
                      {PROVIDER_IMAGE_PRESETS[id] && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                            Chọn nhanh Image Model
                            {provider.imageOnly ? ' (chuyên tạo ảnh không kiểm duyệt)' : ''}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {PROVIDER_IMAGE_PRESETS[id]!.map((presetModel) => {
                              const isSelected = provider.imageModel === presetModel;
                              return (
                                <button
                                  key={presetModel}
                                  type="button"
                                  onClick={() => updateProviderField(id, 'imageModel', presetModel)}
                                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors cursor-pointer ${
                                    isSelected
                                      ? 'border-zinc-900 dark:border-zinc-100 bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 font-medium'
                                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                                  }`}
                                >
                                  {presetModel}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {/* Discovered Ranked Chat & Image Model Lists */}
                      {(discoveredChat.length > 0 || discoveredImage.length > 0) && (
                        <div className="space-y-3 rounded-xl bg-zinc-50/80 dark:bg-zinc-950/60 border border-zinc-200/70 dark:border-zinc-800/80 p-3">
                          {discoveredChat.length > 0 && (
                            <ModelListSection
                              label="Chat Models khả dụng"
                              models={discoveredChat}
                              preferredModelId={provider.preferredChatModel}
                              onToggleModel={(mId) => toggleDiscoveredModel(id, 'chat', mId)}
                              onPinModel={(mId) => pinDiscoveredModel(id, 'chat', mId)}
                            />
                          )}
                          {discoveredImage.length > 0 && (
                            <ModelListSection
                              label="Image Models khả dụng"
                              models={discoveredImage}
                              preferredModelId={provider.preferredImageModel}
                              onToggleModel={(mId) => toggleDiscoveredModel(id, 'image', mId)}
                              onPinModel={(mId) => pinDiscoveredModel(id, 'image', mId)}
                            />
                          )}
                        </div>
                      )}

                      {/* Manual Fallback / Override Model IDs */}
                      <div
                        className={`grid grid-cols-1 ${
                          provider.imageOnly ? '' : 'sm:grid-cols-2'
                        } gap-3`}
                      >
                        {!provider.imageOnly && (
                          <div>
                            <label
                              htmlFor={`${id}-chat-model`}
                              className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                            >
                              Chat Model mặc định
                            </label>
                            <input
                              id={`${id}-chat-model`}
                              type="text"
                              value={provider.chatModel}
                              onChange={(e) => updateProviderField(id, 'chatModel', e.target.value)}
                              spellCheck={false}
                              className="h-9 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:border-zinc-400 dark:focus:border-zinc-500 focus:outline-none"
                            />
                          </div>
                        )}

                        <div>
                          <label
                            htmlFor={`${id}-image-model`}
                            className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1"
                          >
                            {provider.imageOnly
                              ? 'Model ID (tùy chỉnh hoặc chọn preset ở trên)'
                              : 'Image Model mặc định'}
                          </label>
                          <input
                            id={`${id}-image-model`}
                            type="text"
                            value={provider.imageModel}
                            onChange={(e) => updateProviderField(id, 'imageModel', e.target.value)}
                            spellCheck={false}
                            className="h-9 w-full rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-950 px-3 font-mono text-xs text-zinc-900 dark:text-zinc-100 focus:border-zinc-400 dark:focus:border-zinc-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Storage Durability Summary */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Bộ nhớ ngoại tuyến (IndexedDB)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-y border-zinc-200/80 dark:border-zinc-800 py-4 text-sm">
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">Lưu trữ bền bỉ</div>
                    <div className="mt-1 font-medium text-zinc-900 dark:text-zinc-100">
                      {liveStorage.persisted === true
                        ? 'Đã bảo vệ'
                        : liveStorage.persisted === false
                          ? 'Tiêu chuẩn'
                          : 'Đang hoạt động'}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">Dung lượng đã dùng</div>
                    <div className="mt-1 font-medium font-mono tabular-nums text-zinc-900 dark:text-zinc-100">
                      {formatBytes(liveStorage.usageBytes)}
                      {liveStorage.quotaBytes ? ` / ${formatBytes(liveStorage.quotaBytes)}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-zinc-500 dark:text-zinc-400">Dữ liệu hiện có</div>
                    <div className="mt-1 font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                      {sessions.length} đoạn chat · {totalImages} ảnh
                    </div>
                  </div>
                </div>
              </div>

              {/* Export / Import JSON */}
              <div className="space-y-3.5">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    Sao lưu &amp; Khôi phục (.json)
                  </h3>
                  <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400 leading-relaxed">
                    Xuất toàn bộ lịch sử trò chuyện, hình ảnh đã tạo, danh sách model đã quét và cấu
                    hình để chuyển sang thiết bị khác hoặc lưu trữ an toàn.
                  </p>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeKeysInExport}
                    onChange={(e) => setIncludeKeysInExport(e.target.checked)}
                    className="h-4 w-4 rounded border-zinc-300 accent-zinc-900 dark:accent-zinc-100"
                  />
                  <span>Bao gồm các API Key trong tệp xuất</span>
                </label>

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="inline-flex h-10 items-center gap-2 rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Download className="h-4 w-4" />
                    <span>Xuất dữ liệu (.json)</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 px-4 text-xs font-medium text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <Upload className="h-4 w-4" />
                    <span>Nhập dữ liệu (.json)</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleImportFileChange}
                    className="hidden"
                  />
                </div>

                {backupFeedback && (
                  <p
                    className={`text-xs ${
                      backupFeedback.type === 'success'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {backupFeedback.message}
                  </p>
                )}
              </div>

              {/* Danger Zone: Bulk Clear */}
              <div className="border-t border-zinc-200/80 dark:border-zinc-800 pt-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      Xoá lịch sử trò chuyện
                    </div>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      Xoá tất cả đoạn chat và ảnh cục bộ (giữ nguyên API Key và danh sách model).
                    </p>
                  </div>

                  {confirmClearChats ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleClearChatsConfirm}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-medium text-white hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        Xác nhận xoá tất cả
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearChats(false)}
                        className="inline-flex h-9 items-center rounded-xl border border-zinc-200 dark:border-zinc-700 px-3 text-xs font-medium text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                      >
                        Huỷ
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={sessions.length === 0}
                      onClick={() => setConfirmClearChats(true)}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-medium text-white hover:bg-red-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer whitespace-nowrap"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Xoá tất cả đoạn chat</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-zinc-200/80 dark:border-zinc-800 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 items-center rounded-xl bg-zinc-900 dark:bg-zinc-100 px-4 text-xs font-medium text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
          >
            Xong
          </button>
        </div>
      </div>
    </div>
  );
};
