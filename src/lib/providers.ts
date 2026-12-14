import type {
  AppSettings,
  DiscoveredModelEntry,
  ProviderConfig,
  ProviderId,
} from '../types';

export const PROVIDER_ORDER: ProviderId[] = ['gemini', 'grok', 'openai', 'openrouter'];

export const DEFAULT_FALLBACK_TIERS: Record<
  ProviderId,
  { chat: string[]; image: string[] }
> = {
  gemini: {
    chat: [
      'gemini-4-hydrogen',
      'gemini-4-neon',
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-lite',
    ],
    image: [
      'gemini-nano-banana-3',
      'gemini-nano-banana-2.1',
      'gemini-2.5-flash-image',
      'imagen-3.0-generate-002',
    ],
  },
  grok: {
    chat: ['grok-4.7', 'grok-4.3', 'grok-3', 'grok-3-mini', 'grok-2-1212'],
    image: ['grok-imagine-image-2.0', 'grok-2-image-1212'],
  },
  openrouter: {
    chat: [
      'google/gemini-4-hydrogen',
      'google/gemini-4-neon',
      'openai/gpt-6-luna',
      'x-ai/grok-4.7',
      'google/gemini-2.5-flash',
    ],
    image: [
      'google/gemini-nano-banana-3',
      'google/gemini-nano-banana-2.1',
      'openai/gpt-image-2.5-flare',
    ],
  },
  openai: {
    chat: ['gpt-6-luna', 'gpt-5', 'gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    image: ['gpt-image-2.5-flare', 'gpt-image-1', 'dall-e-3'],
  },
};

export function createDefaultProviders(): Record<ProviderId, ProviderConfig> {
  return {
    gemini: {
      id: 'gemini',
      name: 'Google Gemini',
      shortName: 'Gemini',
      baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
      keyPrefixHint: 'AIza...',
      apiKey: '',
      chatModel: 'gemini-4-neon',
      imageModel: 'gemini-nano-banana-3',
      defaultChatModel: 'gemini-4-neon',
      defaultImageModel: 'gemini-nano-banana-3',
    },
    grok: {
      id: 'grok',
      name: 'xAI Grok',
      shortName: 'Grok',
      baseUrl: 'https://api.x.ai/v1',
      keyPrefixHint: 'xai-...',
      apiKey: '',
      chatModel: 'grok-4.7',
      imageModel: 'grok-imagine-image-2.0',
      defaultChatModel: 'grok-4.7',
      defaultImageModel: 'grok-imagine-image-2.0',
    },
    openrouter: {
      id: 'openrouter',
      name: 'OpenRouter',
      shortName: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      keyPrefixHint: 'sk-or-...',
      apiKey: '',
      chatModel: 'google/gemini-4-neon',
      imageModel: 'google/gemini-nano-banana-2.1',
      defaultChatModel: 'google/gemini-4-neon',
      defaultImageModel: 'google/gemini-nano-banana-2.1',
    },
    openai: {
      id: 'openai',
      name: 'OpenAI',
      shortName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      keyPrefixHint: 'sk-...',
      apiKey: '',
      chatModel: 'gpt-6-luna',
      imageModel: 'gpt-image-2.5-flare',
      defaultChatModel: 'gpt-6-luna',
      defaultImageModel: 'gpt-image-2.5-flare',
    },
  };
}

export function createDefaultSettings(): AppSettings {
  let theme: 'light' | 'dark' = 'light';
  if (typeof window !== 'undefined') {
    const saved = window.localStorage.getItem('lumina-theme');
    if (saved === 'dark' || saved === 'light') {
      theme = saved;
    } else if (window.matchMedia('(prefers-color-scheme: dark)').matches) {
      theme = 'dark';
    }
  }
  return {
    providers: createDefaultProviders(),
    activeProviderId: 'gemini',
    theme,
    mode: 'auto',
  };
}

/**
 * Auto-detect AI provider from API key prefix.
 * Order matters: 'sk-or-' (OpenRouter) must be matched before 'sk-' (OpenAI).
 */
export function detectProviderFromKey(rawKey: string): ProviderId | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('xai-')) return 'grok';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('sk-')) return 'openai';
  return null;
}

export interface ParsedApiKeysResult {
  detected: Array<{ providerId: ProviderId; apiKey: string }>;
  unknown: string[];
}

export function parseMultiApiKeys(rawText: string): ParsedApiKeysResult {
  const detectedMap = new Map<ProviderId, string>();
  const unknown: string[] = [];

  const tokens = rawText
    .split(/[\r\n,;\s]+/)
    .map((part) => part.trim())
    .filter(Boolean);

  for (const token of tokens) {
    const candidate = token
      .replace(/^[A-Za-z0-9_]+=/, '')
      .replace(/^["']|["']$/g, '')
      .trim();

    if (!candidate) continue;

    const providerId = detectProviderFromKey(candidate);
    if (providerId) {
      detectedMap.set(providerId, candidate);
    } else if (candidate.length >= 6) {
      unknown.push(candidate);
    }
  }

  const detected = Array.from(detectedMap.entries()).map(([providerId, apiKey]) => ({
    providerId,
    apiKey,
  }));

  return { detected, unknown };
}

function sanitizeDiscoveredList(raw: unknown): DiscoveredModelEntry[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const cleaned = raw
    .filter(
      (item): item is DiscoveredModelEntry =>
        Boolean(item && typeof item === 'object' && typeof (item as DiscoveredModelEntry).id === 'string')
    )
    .map((item) => ({
      id: item.id.trim(),
      enabled: typeof item.enabled === 'boolean' ? item.enabled : true,
      tierScore: typeof item.tierScore === 'number' ? item.tierScore : 0,
    }))
    .filter((item) => Boolean(item.id));
  return cleaned;
}

export function mergeWithDefaultSettings(partial?: Partial<AppSettings> | null): AppSettings {
  const defaults = createDefaultSettings();
  if (!partial) return defaults;

  const mergedProviders = createDefaultProviders();
  if (partial.providers) {
    for (const id of PROVIDER_ORDER) {
      const saved = partial.providers[id];
      if (saved) {
        mergedProviders[id] = {
          ...mergedProviders[id],
          apiKey: typeof saved.apiKey === 'string' ? saved.apiKey : '',
          chatModel:
            typeof saved.chatModel === 'string' && saved.chatModel.trim()
              ? saved.chatModel.trim()
              : mergedProviders[id].defaultChatModel,
          imageModel:
            typeof saved.imageModel === 'string' && saved.imageModel.trim()
              ? saved.imageModel.trim()
              : mergedProviders[id].defaultImageModel,
          discoveredChatModels: sanitizeDiscoveredList(saved.discoveredChatModels),
          discoveredImageModels: sanitizeDiscoveredList(saved.discoveredImageModels),
          preferredChatModel:
            typeof saved.preferredChatModel === 'string' && saved.preferredChatModel.trim()
              ? saved.preferredChatModel.trim()
              : undefined,
          preferredImageModel:
            typeof saved.preferredImageModel === 'string' && saved.preferredImageModel.trim()
              ? saved.preferredImageModel.trim()
              : undefined,
          lastScannedAt: typeof saved.lastScannedAt === 'number' ? saved.lastScannedAt : undefined,
          scannedKeyFingerprint:
            typeof saved.scannedKeyFingerprint === 'string'
              ? saved.scannedKeyFingerprint
              : undefined,
        };
      }
    }
  }

  const activeProviderId: ProviderId =
    partial.activeProviderId && PROVIDER_ORDER.includes(partial.activeProviderId)
      ? partial.activeProviderId
      : defaults.activeProviderId;

  const theme = partial.theme === 'dark' || partial.theme === 'light' ? partial.theme : defaults.theme;
  const mode =
    partial.mode === 'auto' || partial.mode === 'chat' || partial.mode === 'image'
      ? partial.mode
      : defaults.mode;

  return {
    providers: mergedProviders,
    activeProviderId,
    theme,
    mode,
  };
}
