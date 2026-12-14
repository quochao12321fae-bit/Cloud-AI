import type {
  AppSettings,
  DiscoveredModelEntry,
  ImageAspectRatio,
  ProviderConfig,
  ProviderId,
} from '../types';

export const PROVIDER_ORDER: ProviderId[] = [
  'gemini',
  'grok',
  'openai',
  'openrouter',
  'fal',
  'venice',
];

export const ASPECT_RATIO_OPTIONS: Array<{
  id: ImageAspectRatio;
  label: string;
  shortLabel: string;
  falImageSize: 'square_hd' | 'portrait_4_3' | 'portrait_16_9' | 'landscape_4_3' | 'landscape_16_9';
  width: number;
  height: number;
}> = [
  { id: '1:1', label: '1:1 Vuông', shortLabel: '1:1', falImageSize: 'square_hd', width: 1024, height: 1024 },
  { id: '3:4', label: '3:4 Dọc', shortLabel: '3:4', falImageSize: 'portrait_4_3', width: 896, height: 1152 },
  { id: '9:16', label: '9:16 Dọc', shortLabel: '9:16', falImageSize: 'portrait_16_9', width: 768, height: 1344 },
  { id: '4:3', label: '4:3 Ngang', shortLabel: '4:3', falImageSize: 'landscape_4_3', width: 1152, height: 896 },
  { id: '16:9', label: '16:9 Ngang', shortLabel: '16:9', falImageSize: 'landscape_16_9', width: 1344, height: 768 },
];

export const PROVIDER_IMAGE_PRESETS: Partial<Record<ProviderId, string[]>> = {
  fal: ['fal-ai/flux/dev', 'fal-ai/flux/schnell', 'fal-ai/flux-pro/v1.1'],
  venice: ['flux-dev', 'fluently-xl'],
};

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
  fal: {
    chat: [],
    image: ['fal-ai/flux/dev', 'fal-ai/flux/schnell', 'fal-ai/flux-pro/v1.1'],
  },
  venice: {
    chat: ['llama-3.3-70b', 'llama-3.2-3b'],
    image: ['flux-dev', 'fluently-xl'],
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
    fal: {
      id: 'fal',
      name: 'Fal.ai (FLUX)',
      shortName: 'Fal.ai',
      baseUrl: 'https://fal.run',
      keyPrefixHint: 'uuid:secret',
      apiKey: '',
      chatModel: '',
      imageModel: 'fal-ai/flux/dev',
      defaultChatModel: '',
      defaultImageModel: 'fal-ai/flux/dev',
      imageOnly: true,
    },
    venice: {
      id: 'venice',
      name: 'Venice AI',
      shortName: 'Venice',
      baseUrl: 'https://api.venice.ai/api/v1',
      keyPrefixHint: 'Venice Key',
      apiKey: '',
      chatModel: 'llama-3.3-70b',
      imageModel: 'flux-dev',
      defaultChatModel: 'llama-3.3-70b',
      defaultImageModel: 'flux-dev',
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
    aspectRatio: '1:1',
  };
}

/**
 * Auto-detect AI provider from API key prefix or structure.
 * Order matters: 'sk-or-' (OpenRouter) before 'sk-' (OpenAI); 'uuid:secret' colon pattern -> Fal.ai.
 */
export function detectProviderFromKey(rawKey: string): ProviderId | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('xai-')) return 'grok';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('sk-')) return 'openai';
  if (/^[A-Za-z0-9_-]{4,}:[A-Za-z0-9_.-]{6,}$/.test(key)) return 'fal';
  return null;
}

export interface ParsedApiKeysResult {
  detected: Array<{ providerId: ProviderId; apiKey: string }>;
  unknown: string[];
}

export function parseMultiApiKeys(
  rawText: string,
  forcedProviderId?: ProviderId | 'auto'
): ParsedApiKeysResult {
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

    if (forcedProviderId && forcedProviderId !== 'auto') {
      detectedMap.set(forcedProviderId, candidate);
      continue;
    }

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
  return raw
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
}

const VALID_ASPECT_RATIOS = new Set<ImageAspectRatio>(['1:1', '3:4', '9:16', '4:3', '16:9']);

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
            mergedProviders[id].imageOnly
              ? ''
              : typeof saved.chatModel === 'string' && saved.chatModel.trim()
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
  const aspectRatio: ImageAspectRatio =
    partial.aspectRatio && VALID_ASPECT_RATIOS.has(partial.aspectRatio)
      ? partial.aspectRatio
      : defaults.aspectRatio;

  return {
    providers: mergedProviders,
    activeProviderId,
    theme,
    mode,
    aspectRatio,
  };
}
