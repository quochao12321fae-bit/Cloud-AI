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
  fal: ['fal-ai/flux/dev', 'fal-ai/flux/schnell', 'fal-ai/flux-lora', 'fal-ai/flux-pro/v1.1'],
  venice: ['flux-dev', 'fluently-xl'],
};

export const DEFAULT_FALLBACK_TIERS: Record<
  ProviderId,
  { chat: string[]; image: string[] }
> = {
  gemini: {
    chat: [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-lite',
    ],
    image: [
      'gemini-2.5-flash-image',
      'gemini-2.5-flash-image-preview',
      'gemini-2.0-flash-preview-image-generation',
      'imagen-4.0-generate-001',
      'imagen-3.0-generate-002',
    ],
  },
  grok: {
    chat: ['grok-3', 'grok-3-mini', 'grok-2-vision-1212', 'grok-2-1212'],
    image: ['grok-2-image-1212', 'grok-imagine-image-2.0'],
  },
  openrouter: {
    chat: [
      'google/gemini-2.5-flash',
      'openai/gpt-4o',
      'anthropic/claude-3.7-sonnet',
      'google/gemini-2.0-flash-001',
    ],
    image: [
      'google/gemini-2.5-flash-image-preview',
      'google/gemini-2.5-flash-image',
      'openai/gpt-image-1',
    ],
  },
  openai: {
    chat: ['gpt-4.1', 'gpt-4o', 'gpt-4o-mini'],
    image: ['gpt-image-1', 'dall-e-3'],
  },
  fal: {
    chat: [],
    image: ['fal-ai/flux/dev', 'fal-ai/flux/schnell', 'fal-ai/flux-pro/v1.1'],
  },
  venice: {
    chat: ['llama-3.3-70b', 'mistral-31-24b', 'llama-3.2-3b'],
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
      chatModel: 'gemini-2.5-flash',
      imageModel: 'gemini-2.5-flash-image',
      defaultChatModel: 'gemini-2.5-flash',
      defaultImageModel: 'gemini-2.5-flash-image',
    },
    grok: {
      id: 'grok',
      name: 'xAI Grok',
      shortName: 'Grok',
      baseUrl: 'https://api.x.ai/v1',
      keyPrefixHint: 'xai-...',
      apiKey: '',
      chatModel: 'grok-3',
      imageModel: 'grok-2-image-1212',
      defaultChatModel: 'grok-3',
      defaultImageModel: 'grok-2-image-1212',
    },
    openrouter: {
      id: 'openrouter',
      name: 'OpenRouter',
      shortName: 'OpenRouter',
      baseUrl: 'https://openrouter.ai/api/v1',
      keyPrefixHint: 'sk-or-...',
      apiKey: '',
      chatModel: 'google/gemini-2.5-flash',
      imageModel: 'google/gemini-2.5-flash-image-preview',
      defaultChatModel: 'google/gemini-2.5-flash',
      defaultImageModel: 'google/gemini-2.5-flash-image-preview',
    },
    openai: {
      id: 'openai',
      name: 'OpenAI',
      shortName: 'OpenAI',
      baseUrl: 'https://api.openai.com/v1',
      keyPrefixHint: 'sk-...',
      apiKey: '',
      chatModel: 'gpt-4o',
      imageModel: 'gpt-image-1',
      defaultChatModel: 'gpt-4o',
      defaultImageModel: 'gpt-image-1',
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

export const DEFAULT_FAL_STRENGTH = 0.65;
export const MIN_FAL_STRENGTH = 0.35;
export const MAX_FAL_STRENGTH = 0.85;

export function clampFalStrength(value?: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return DEFAULT_FAL_STRENGTH;
  }
  const clamped = Math.min(MAX_FAL_STRENGTH, Math.max(MIN_FAL_STRENGTH, value));
  return Math.round(clamped * 100) / 100;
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
    falStrength: DEFAULT_FAL_STRENGTH,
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

  const falStrength = clampFalStrength(partial.falStrength);

  return {
    providers: mergedProviders,
    activeProviderId,
    theme,
    mode,
    aspectRatio,
    falStrength,
  };
}
