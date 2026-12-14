export type ProviderId = 'gemini' | 'grok' | 'openai' | 'openrouter' | 'fal' | 'venice';

export type InputMode = 'auto' | 'chat' | 'image';

export type ImageAspectRatio = '1:1' | '3:4' | '9:16' | '4:3' | '16:9';

export type ThemeMode = 'light' | 'dark';

export interface DiscoveredModelEntry {
  id: string;
  enabled: boolean;
  tierScore: number;
}

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  shortName: string;
  baseUrl: string;
  keyPrefixHint: string;
  apiKey: string;
  chatModel: string;
  imageModel: string;
  defaultChatModel: string;
  defaultImageModel: string;
  imageOnly?: boolean;
  discoveredChatModels?: DiscoveredModelEntry[];
  discoveredImageModels?: DiscoveredModelEntry[];
  preferredChatModel?: string;
  preferredImageModel?: string;
  lastScannedAt?: number;
  scannedKeyFingerprint?: string;
}

export type ErrorCategory =
  | 'safety'
  | 'rate_limit'
  | 'billing'
  | 'auth'
  | 'model_unavailable'
  | 'network'
  | 'unknown';

export interface AttemptTraceEntry {
  modelId: string;
  outcome: 'success' | 'error';
  httpStatus?: number;
  shortReason: string;
  category?: ErrorCategory;
}

export interface DiagnosticErrorInfo {
  category: ErrorCategory;
  title: string;
  explanation: string;
  providerName: string;
  modelId?: string;
  endpointUrl?: string;
  httpStatus?: number;
  finishReason?: string;
  blockReason?: string;
  safetyCategories?: string[];
  rawMessage: string;
  stoppedToSaveCredits?: boolean;
  attempts: AttemptTraceEntry[];
}

export interface MessageAttachment {
  id: string;
  type: 'image' | 'video';
  mimeType: string;
  name: string;
  sizeBytes: number;
  dataUrl: string;
  posterDataUrl?: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  attachments?: MessageAttachment[];
  imageDataUrl?: string;
  imagePrompt?: string;
  imageEndpoint?: string;
  imageStrength?: number;
  imageSizeLabel?: string;
  promptTranslatedBy?: string;
  providerId?: ProviderId;
  modelId?: string;
  fellBack?: boolean;
  fallbackFromModel?: string;
  attemptTrace?: AttemptTraceEntry[];
  error?: boolean;
  errorInfo?: DiagnosticErrorInfo;
  createdAt: number;
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: number;
  updatedAt: number;
  pinned?: boolean;
  pinnedAt?: number;
  messages: ChatMessage[];
}

export interface AppSettings {
  providers: Record<ProviderId, ProviderConfig>;
  activeProviderId: ProviderId;
  theme: ThemeMode;
  mode: InputMode;
  aspectRatio: ImageAspectRatio;
  falStrength?: number;
}

export interface BackupPayload {
  version: 1;
  app: 'lumina-ai';
  exportedAt: number;
  settings: AppSettings;
  sessions: ChatSession[];
}

export interface StorageStatus {
  persisted: boolean | null;
  usageBytes: number | null;
  quotaBytes: number | null;
}
