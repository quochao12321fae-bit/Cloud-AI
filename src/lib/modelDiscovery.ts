import type { DiscoveredModelEntry, ProviderConfig, ProviderId } from '../types';
import { DEFAULT_FALLBACK_TIERS } from './providers';

export interface DiscoveryResult {
  chatModels: DiscoveredModelEntry[];
  imageModels: DiscoveredModelEntry[];
  scannedAt: number;
  keyFingerprint: string;
}

/**
 * Generates a short non-secret fingerprint for an API key to detect key changes without storing plaintext separately.
 */
export function getKeyFingerprint(apiKey: string): string {
  const trimmed = apiKey.trim();
  if (!trimmed) return '';
  const prefix = trimmed.slice(0, 6);
  const suffix = trimmed.slice(-4);
  return `${prefix}..${suffix}#${trimmed.length}`;
}

export function needsModelScan(provider: ProviderConfig): boolean {
  if (provider.id === 'fal') return false;
  const key = provider.apiKey.trim();
  if (!key) return false;
  const fp = getKeyFingerprint(key);
  if (!provider.lastScannedAt) return true;
  if (provider.scannedKeyFingerprint !== fp) return true;
  return false;
}

const EXCLUDED_NON_CHAT_REGEX =
  /(?:^|[-/_])(embed|embedding|text-embedding|whisper|tts|audio|speech|transcribe|transcription|moderation|realtime|babbage|davinci|curie|ada|rerank|veo|sora|aqa|tuning|bisociat|computer-use|search-preview|robotics|native-audio|dialog|live|lyria|chirp|bison|gecko|gemini-1\.0|pro-vision)(?:$|[-/_0-9.])/i;

const IMAGE_MODEL_REGEX =
  /(?:imagen|nano-banana|banana|imagine|dall-e|gpt-image|flux|stable-diffusion|sdxl|sd3|recraft|ideogram|midjourney|seedream|imagen-|-image(?:$|[-/_0-9.])|\/image)/i;

function extractVersionScore(id: string): number {
  const match = id.match(/(?:gemini|grok|gpt|claude|imagen|o|llama|deepseek|qwen)[-_/]?(\d+(?:\.\d+)?)/i);
  if (!match) return 0;
  const parsed = parseFloat(match[1]);
  return Number.isFinite(parsed) ? Math.min(parsed, 20) * 25 : 0;
}

function rankGeminiChatModel(id: string): number {
  const lower = id.toLowerCase();
  let score = 100 + extractVersionScore(lower);

  if (lower === 'gemini-4-hydrogen' || lower.startsWith('gemini-4-hydrogen')) {
    score = 1000;
  } else if (lower.includes('hydrogen')) {
    score = 970;
  } else if (lower.includes('gemini-4') && lower.includes('pro')) {
    score = 940;
  } else if (lower === 'gemini-4-neon' || lower.startsWith('gemini-4-neon')) {
    score = 860;
  } else if (lower.includes('pro')) {
    score = 780 + extractVersionScore(lower);
  } else if (lower.includes('neon')) {
    score = 760;
  } else if (lower.includes('flash-lite') || lower.includes('flash-8b') || lower.includes('lite')) {
    score = 420 + extractVersionScore(lower);
  } else if (lower.includes('flash')) {
    score = 620 + extractVersionScore(lower);
  }

  // Prefer stable aliases slightly over dated/experimental snapshots within the same tier
  if (lower.includes('exp') || lower.includes('experimental')) score -= 18;
  if (lower.includes('preview')) score -= 8;
  if (/-\d{3}$/.test(lower) || /-\d{2}-\d{2}/.test(lower)) score -= 6;
  if (lower.includes('latest')) score += 4;
  if (lower.includes('thinking')) score += 10;

  return Math.round(score);
}

function rankGeminiImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gemini-nano-banana-3' || lower.startsWith('gemini-nano-banana-3')) return 1000;
  if (lower === 'gemini-nano-banana-2.1' || lower.startsWith('gemini-nano-banana-2.1')) return 920;
  if (lower.includes('nano-banana')) return 860 + extractVersionScore(lower);
  if (lower.includes('banana')) return 840;
  if (lower.includes('gemini') && lower.includes('image')) {
    return 780 + extractVersionScore(lower) - (lower.includes('preview') ? 10 : 0);
  }
  if (lower.includes('imagen')) {
    let score = 680 + extractVersionScore(lower);
    if (lower.includes('ultra')) score += 40;
    if (lower.includes('fast')) score -= 25;
    return Math.round(score);
  }
  return 500;
}

function rankGrokChatModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'grok-4.7' || lower.startsWith('grok-4.7')) return 1000;
  if (lower === 'grok-4.3' || lower.startsWith('grok-4.3')) return 920;
  if (lower.includes('grok-4')) {
    let score = 860 + extractVersionScore(lower);
    if (lower.includes('mini') || lower.includes('fast') || lower.includes('lite')) score -= 80;
    if (lower.includes('heavy') || lower.includes('pro')) score += 30;
    return Math.round(score);
  }
  if (lower === 'grok-3' || (lower.startsWith('grok-3') && !lower.includes('mini'))) {
    return lower.includes('fast') ? 760 : 800;
  }
  if (lower.includes('grok-3-mini')) return 680;
  if (lower.includes('grok-2')) return 520;
  return 400 + Math.round(extractVersionScore(lower));
}

function rankGrokImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'grok-imagine-image-2.0' || lower.startsWith('grok-imagine-image-2')) return 1000;
  if (lower.includes('grok-imagine')) return 880 + Math.round(extractVersionScore(lower));
  if (lower.includes('image')) return 720 + Math.round(extractVersionScore(lower));
  return 500;
}

function rankOpenAIChatModel(id: string): number {
  const lower = id.toLowerCase();
  let score = 450 + extractVersionScore(lower);

  if (lower === 'gpt-6-luna' || lower.startsWith('gpt-6')) score = 1000;
  else if (lower.startsWith('gpt-5')) score = 920;
  else if (lower.includes('o3-pro') || lower.includes('o1-pro') || lower.includes('pro')) score = 890;
  else if (/^o[345]/.test(lower) && !lower.includes('mini')) score = 850;
  else if (lower.startsWith('gpt-4.5')) score = 830;
  else if (lower.startsWith('gpt-4.1') && !lower.includes('mini') && !lower.includes('nano')) score = 800;
  else if (lower.startsWith('gpt-4o') && !lower.includes('mini')) score = 760;
  else if (lower.startsWith('o1') && !lower.includes('mini')) score = 740;
  else if (lower.includes('mini') || lower.includes('nano') || lower.includes('lite')) {
    score = 520 + extractVersionScore(lower);
  } else if (lower.startsWith('gpt-3.5')) {
    score = 300;
  }

  if (lower.includes('nano')) score -= 45;
  if (lower.includes('mini')) score -= 25;
  if (/\d{4}-\d{2}-\d{2}/.test(lower)) score -= 8;

  return Math.round(score);
}

function rankOpenAIImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'gpt-image-2.5-flare' || lower.startsWith('gpt-image-2.5')) return 1000;
  if (lower.startsWith('gpt-image-2')) return 940;
  if (lower.startsWith('gpt-image-1')) return 860;
  if (lower.includes('gpt-image')) return 820;
  if (lower.includes('dall-e-3')) return 760;
  if (lower.includes('dall-e-2')) return 600;
  return 500;
}

function rankOpenRouterChatModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes('gemini-4-hydrogen')) return 1000;
  if (lower.includes('gpt-6-luna')) return 985;
  if (lower.includes('grok-4.7')) return 975;
  if (lower.includes('gemini-4-neon')) return 950;
  if (lower.includes('claude-4') || lower.includes('claude-opus-4')) return 940;
  if (lower.includes('grok-4.3')) return 920;

  let score = 500 + extractVersionScore(lower);
  if (lower.includes('opus') || lower.includes('pro') || lower.includes('flagship') || lower.includes('max')) {
    score += 180;
  } else if (lower.includes('sonnet') || lower.includes('flash') || lower.includes('gpt-5') || lower.includes('gpt-4o')) {
    score += 110;
  }
  if (lower.includes('mini') || lower.includes('lite') || lower.includes('nano') || lower.includes('haiku') || lower.includes('small')) {
    score -= 90;
  }
  if (lower.endsWith(':free')) score -= 35;

  return Math.round(score);
}

function rankOpenRouterImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower.includes('nano-banana-3')) return 1000;
  if (lower.includes('nano-banana-2.1')) return 940;
  if (lower.includes('gpt-image-2.5')) return 920;
  if (lower.includes('grok-imagine-image-2')) return 900;
  if (lower.includes('nano-banana') || lower.includes('gpt-image')) return 860;
  if (lower.includes('flux-pro') || lower.includes('flux.1-pro') || lower.includes('imagen-4')) return 820;
  if (lower.includes('imagen') || lower.includes('dall-e-3') || lower.includes('flux')) return 750;
  return 550;
}

function rankVeniceChatModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'llama-3.3-70b') return 1000;
  if (lower.includes('405b') || lower.includes('deepseek-r1') || lower.includes('qwen-2.5-vl')) return 920;
  if (lower.includes('70b') || lower.includes('72b') || lower.includes('mistral-31')) return 860;
  if (lower.includes('32b') || lower.includes('24b')) return 760;
  return 600 + Math.round(extractVersionScore(lower));
}

function rankVeniceImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'flux-dev' || lower === 'flux-dev-uncensored') return 1000;
  if (lower === 'fluently-xl') return 920;
  if (lower.includes('flux')) return 880;
  if (lower.includes('xl') || lower.includes('sdxl') || lower.includes('pony') || lower.includes('lustify')) return 800;
  return 650;
}

function rankFalImageModel(id: string): number {
  const lower = id.toLowerCase();
  if (lower === 'fal-ai/flux/dev') return 1000;
  if (lower === 'fal-ai/flux-pro/v1.1') return 960;
  if (lower === 'fal-ai/flux/schnell') return 900;
  if (lower.includes('flux')) return 850;
  return 700;
}

export function scoreModel(providerId: ProviderId, modelId: string, kind: 'chat' | 'image'): number {
  if (providerId === 'gemini') {
    return kind === 'image' ? rankGeminiImageModel(modelId) : rankGeminiChatModel(modelId);
  }
  if (providerId === 'grok') {
    return kind === 'image' ? rankGrokImageModel(modelId) : rankGrokChatModel(modelId);
  }
  if (providerId === 'openai') {
    return kind === 'image' ? rankOpenAIImageModel(modelId) : rankOpenAIChatModel(modelId);
  }
  if (providerId === 'fal') {
    return kind === 'image' ? rankFalImageModel(modelId) : 0;
  }
  if (providerId === 'venice') {
    return kind === 'image' ? rankVeniceImageModel(modelId) : rankVeniceChatModel(modelId);
  }
  return kind === 'image' ? rankOpenRouterImageModel(modelId) : rankOpenRouterChatModel(modelId);
}

function mergeWithPreviousToggleStates(
  fresh: DiscoveredModelEntry[],
  previous?: DiscoveredModelEntry[]
): DiscoveredModelEntry[] {
  if (!previous || previous.length === 0) return fresh;
  const prevMap = new Map(previous.map((item) => [item.id, item.enabled]));
  return fresh.map((item) => ({
    ...item,
    enabled: prevMap.has(item.id) ? Boolean(prevMap.get(item.id)) : true,
  }));
}

async function discoverGeminiModels(
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<{ chatIds: string[]; imageIds: string[] }> {
  const apiKey = provider.apiKey.trim();
  const rawModels: Array<{ name?: string; supportedGenerationMethods?: string[] }> = [];
  let pageToken = '';

  for (let page = 0; page < 3; page++) {
    const query = new URLSearchParams({ key: apiKey, pageSize: '200' });
    if (pageToken) query.set('pageToken', pageToken);
    const url = `${provider.baseUrl}/models?${query.toString()}`;
    const res = await fetch(url, { method: 'GET', signal });

    if (!res.ok) {
      let detail = '';
      try {
        const errJson = await res.json();
        detail = errJson?.error?.message || '';
      } catch {
        // ignore
      }
      throw new Error(
        res.status === 400 || res.status === 401 || res.status === 403
          ? `API Key Google Gemini không hợp lệ hoặc bị từ chối.${detail ? ` (${detail})` : ''}`
          : `Không thể quét model từ Gemini (HTTP ${res.status}).`
      );
    }

    const data = await res.json();
    if (Array.isArray(data?.models)) {
      rawModels.push(...data.models);
    }
    if (typeof data?.nextPageToken === 'string' && data.nextPageToken) {
      pageToken = data.nextPageToken;
    } else {
      break;
    }
  }

  const chatSet = new Set<string>();
  const imageSet = new Set<string>();

  for (const model of rawModels) {
    if (typeof model?.name !== 'string') continue;
    const id = model.name.replace(/^models\//, '').trim();
    if (!id) continue;

    const lower = id.toLowerCase();
    if (EXCLUDED_NON_CHAT_REGEX.test(lower)) continue;

    const methods = Array.isArray(model.supportedGenerationMethods)
      ? model.supportedGenerationMethods
      : [];

    const isImage =
      lower.includes('imagen') || lower.includes('banana') || lower.includes('image');

    if (isImage) {
      imageSet.add(id);
      continue;
    }

    if (methods.includes('generateContent')) {
      chatSet.add(id);
    }
  }

  return {
    chatIds: Array.from(chatSet),
    imageIds: Array.from(imageSet),
  };
}

async function discoverOpenAICompatibleModels(
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<{ chatIds: string[]; imageIds: string[] }> {
  const headers: Record<string, string> = {
    Authorization: `Bearer ${provider.apiKey.trim()}`,
  };
  if (provider.id === 'openrouter') {
    if (typeof window !== 'undefined' && window.location?.origin) {
      headers['HTTP-Referer'] = window.location.origin;
    }
    headers['X-Title'] = 'Lumina AI';
  }

  const res = await fetch(`${provider.baseUrl}/models`, {
    method: 'GET',
    headers,
    signal,
  });

  if (!res.ok) {
    let detail = '';
    try {
      const errJson = await res.json();
      detail = errJson?.error?.message || errJson?.message || '';
    } catch {
      // ignore
    }
    throw new Error(
      res.status === 401 || res.status === 403
        ? `API Key ${provider.name} không hợp lệ hoặc không có quyền truy cập.${detail ? ` (${detail})` : ''}`
        : `Không thể quét model từ ${provider.name} (HTTP ${res.status}).`
    );
  }

  const data = await res.json();
  const list: Array<{
    id?: string;
    type?: string;
    architecture?: { output_modalities?: string[]; modality?: string };
  }> = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];

  const chatSet = new Set<string>();
  const imageSet = new Set<string>();

  for (const item of list) {
    if (typeof item?.id !== 'string') continue;
    const id = item.id.trim();
    if (!id) continue;
    const lower = id.toLowerCase();

    if (EXCLUDED_NON_CHAT_REGEX.test(lower)) continue;

    const outputModalities = item.architecture?.output_modalities;
    const modalityStr = item.architecture?.modality || '';
    const hasImageModality =
      item.type === 'image' ||
      (Array.isArray(outputModalities) && outputModalities.includes('image')) ||
      modalityStr.includes('->image');

    const isImage =
      IMAGE_MODEL_REGEX.test(lower) ||
      hasImageModality ||
      (provider.id === 'venice' && /(?:fluently|pony|lustify|hidream|sd35|wai-illustrious)/i.test(lower));

    if (isImage) {
      imageSet.add(id);
      continue;
    }

    // For OpenAI, keep standard chat LLM families (gpt-, o1, o3, o4, chatgpt-)
    if (provider.id === 'openai') {
      if (!/^(gpt-|o[1-9]|chatgpt-)/i.test(lower)) continue;
    }

    chatSet.add(id);
  }

  // For OpenRouter's very large catalog (300+ models), keep the top-ranked curated slice so Settings stays crisp and fast
  const maxChat = provider.id === 'openrouter' ? 24 : 40;
  const maxImage = provider.id === 'openrouter' ? 16 : 20;

  const sortedChat = Array.from(chatSet)
    .sort((a, b) => scoreModel(provider.id, b, 'chat') - scoreModel(provider.id, a, 'chat') || a.localeCompare(b))
    .slice(0, maxChat);

  const sortedImage = Array.from(imageSet)
    .sort((a, b) => scoreModel(provider.id, b, 'image') - scoreModel(provider.id, a, 'image') || a.localeCompare(b))
    .slice(0, maxImage);

  return { chatIds: sortedChat, imageIds: sortedImage };
}

/**
 * Fetches live models for a provider's API key, filters out non-chat/image endpoints,
 * and sorts them from highest tier to lowest tier.
 */
export async function discoverProviderModels(
  provider: ProviderConfig,
  signal?: AbortSignal
): Promise<DiscoveryResult> {
  if (!provider.apiKey.trim()) {
    throw new Error(`Chưa có API Key cho ${provider.name}.`);
  }

  // Fal.ai does not expose a generic /models list; use curated FLUX presets directly
  if (provider.id === 'fal') {
    const presetIds = Array.from(
      new Set([provider.imageModel, ...DEFAULT_FALLBACK_TIERS.fal.image].filter(Boolean))
    );
    const rankedImage: DiscoveredModelEntry[] = presetIds
      .map((id) => ({
        id,
        enabled: true,
        tierScore: scoreModel('fal', id, 'image'),
      }))
      .sort((a, b) => b.tierScore - a.tierScore);
    return {
      chatModels: [],
      imageModels: rankedImage,
      scannedAt: Date.now(),
      keyFingerprint: getKeyFingerprint(provider.apiKey),
    };
  }

  let chatIds: string[] = [];
  let imageIds: string[] = [];

  if (provider.id === 'gemini') {
    const res = await discoverGeminiModels(provider, signal);
    chatIds = res.chatIds;
    imageIds = res.imageIds;
  } else if (provider.id === 'venice') {
    // Venice exposes /models (chat) and /models?type=image (image models)
    const [baseRes, imgOnlyRes] = await Promise.allSettled([
      discoverOpenAICompatibleModels(provider, signal),
      (async () => {
        const res = await fetch(`${provider.baseUrl}/models?type=image`, {
          method: 'GET',
          headers: { Authorization: `Bearer ${provider.apiKey.trim()}` },
          signal,
        });
        if (!res.ok) return [] as string[];
        const data = await res.json();
        const items: Array<{ id?: string }> = Array.isArray(data?.data) ? data.data : [];
        return items.map((m) => (typeof m?.id === 'string' ? m.id.trim() : '')).filter(Boolean);
      })(),
    ]);

    if (baseRes.status === 'fulfilled') {
      chatIds = baseRes.value.chatIds;
      imageIds = [...baseRes.value.imageIds];
    } else {
      throw baseRes.reason;
    }

    if (imgOnlyRes.status === 'fulfilled') {
      const merged = new Set([...imageIds, ...imgOnlyRes.value]);
      imageIds = Array.from(merged);
    }
  } else {
    const res = await discoverOpenAICompatibleModels(provider, signal);
    chatIds = res.chatIds;
    imageIds = res.imageIds;
  }

  const rankedChat: DiscoveredModelEntry[] = chatIds
    .map((id) => ({
      id,
      enabled: true,
      tierScore: scoreModel(provider.id, id, 'chat'),
    }))
    .sort((a, b) => b.tierScore - a.tierScore || a.id.localeCompare(b.id));

  const rankedImage: DiscoveredModelEntry[] = imageIds
    .map((id) => ({
      id,
      enabled: true,
      tierScore: scoreModel(provider.id, id, 'image'),
    }))
    .sort((a, b) => b.tierScore - a.tierScore || a.id.localeCompare(b.id));

  const isSameKey = provider.scannedKeyFingerprint === getKeyFingerprint(provider.apiKey);

  return {
    chatModels: isSameKey
      ? mergeWithPreviousToggleStates(rankedChat, provider.discoveredChatModels)
      : rankedChat,
    imageModels: isSameKey
      ? mergeWithPreviousToggleStates(rankedImage, provider.discoveredImageModels)
      : rankedImage,
    scannedAt: Date.now(),
    keyFingerprint: getKeyFingerprint(provider.apiKey),
  };
}

/**
 * Resolves the exact ordered model execution queue (high-tier to low-tier) for a provider.
 * Respects pinned starting model, enabled/disabled toggles, and default tier fallback list.
 */
export function resolveModelQueue(
  provider: ProviderConfig,
  kind: 'chat' | 'image'
): string[] {
  const queue: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (id?: string) => {
    const trimmed = id?.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    queue.push(trimmed);
  };

  const discovered =
    kind === 'chat' ? provider.discoveredChatModels : provider.discoveredImageModels;
  const preferred =
    kind === 'chat' ? provider.preferredChatModel : provider.preferredImageModel;
  const manualModel = kind === 'chat' ? provider.chatModel : provider.imageModel;

  const hasDiscovered = Array.isArray(discovered) && discovered.length > 0;
  const disabledSet = new Set(
    (discovered || []).filter((m) => !m.enabled).map((m) => m.id)
  );

  // 1. User's pinned preferred starting model always goes first (unless explicitly disabled)
  if (preferred && !disabledSet.has(preferred)) {
    pushUnique(preferred);
  }

  // 2. If discovered models exist for this key, follow their high-to-low ranked order
  if (hasDiscovered) {
    const enabledDiscovered = discovered.filter((m) => m.enabled);
    for (const item of enabledDiscovered) {
      pushUnique(item.id);
    }
    // Also include manualModel if user edited it to a custom ID not in disabledSet
    if (manualModel && !disabledSet.has(manualModel) && !discovered.some((m) => m.id === manualModel)) {
      pushUnique(manualModel);
    }
  } else {
    // 3. No scan results yet: try manualModel first, then step down default tier list
    pushUnique(manualModel);
    const defaultTiers = DEFAULT_FALLBACK_TIERS[provider.id]?.[kind] || [];
    for (const fallbackId of defaultTiers) {
      pushUnique(fallbackId);
    }
  }

  // Ultimate safeguard if user disabled every discovered model
  if (queue.length === 0) {
    pushUnique(manualModel || (kind === 'chat' ? provider.defaultChatModel : provider.defaultImageModel));
  }

  return queue;
}

/**
 * Applies discovery results onto a ProviderConfig, selecting the highest-ranked model
 * if the previous model is not present in the discovered catalog.
 */
export function applyDiscoveryToProvider(
  provider: ProviderConfig,
  result: DiscoveryResult
): ProviderConfig {
  const nextPreferredChat =
    provider.preferredChatModel &&
    result.chatModels.some((m) => m.id === provider.preferredChatModel)
      ? provider.preferredChatModel
      : undefined;

  const nextPreferredImage =
    provider.preferredImageModel &&
    result.imageModels.some((m) => m.id === provider.preferredImageModel)
      ? provider.preferredImageModel
      : undefined;

  const topEnabledChat = result.chatModels.find((m) => m.enabled)?.id;
  const topEnabledImage = result.imageModels.find((m) => m.enabled)?.id;

  return {
    ...provider,
    discoveredChatModels: result.chatModels,
    discoveredImageModels: result.imageModels,
    preferredChatModel: nextPreferredChat,
    preferredImageModel: nextPreferredImage,
    chatModel: nextPreferredChat || topEnabledChat || provider.chatModel,
    imageModel: nextPreferredImage || topEnabledImage || provider.imageModel,
    lastScannedAt: result.scannedAt,
    scannedKeyFingerprint: result.keyFingerprint,
  };
}
