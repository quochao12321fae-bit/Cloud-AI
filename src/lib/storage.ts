import { createStore, del, get, keys, set } from 'idb-keyval';
import type { AppSettings, BackupPayload, ChatSession, StorageStatus } from '../types';
import { mergeWithDefaultSettings, PROVIDER_ORDER } from './providers';

const luminaStore = createStore('lumina-ai-db', 'lumina-store');
const SETTINGS_KEY = 'app:settings';
const SESSION_PREFIX = 'session:';

export async function loadSettings(): Promise<AppSettings> {
  try {
    const saved = await get<Partial<AppSettings>>(SETTINGS_KEY, luminaStore);
    return mergeWithDefaultSettings(saved);
  } catch {
    return mergeWithDefaultSettings(null);
  }
}

export async function saveSettings(settings: AppSettings): Promise<boolean> {
  try {
    await set(SETTINGS_KEY, settings, luminaStore);
  } catch {
    return false;
  }
  try {
    window.localStorage.setItem('lumina-theme', settings.theme);
  } catch {
    // Ignore localStorage quota/privacy issues
  }
  return true;
}

export async function loadAllSessions(): Promise<ChatSession[]> {
  try {
    const allKeys = await keys(luminaStore);
    const sessionKeys = allKeys.filter(
      (k): k is string => typeof k === 'string' && k.startsWith(SESSION_PREFIX)
    );
    const loaded = await Promise.all(
      sessionKeys.map((k) => get<ChatSession>(k, luminaStore))
    );
    return loaded
      .filter((s): s is ChatSession => Boolean(s && typeof s.id === 'string' && Array.isArray(s.messages)))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } catch {
    return [];
  }
}

export async function saveSession(session: ChatSession): Promise<boolean> {
  try {
    await set(`${SESSION_PREFIX}${session.id}`, session, luminaStore);
    return true;
  } catch {
    return false;
  }
}

export async function deleteSessionById(sessionId: string): Promise<void> {
  await del(`${SESSION_PREFIX}${sessionId}`, luminaStore);
}

export async function clearAllSessions(): Promise<void> {
  const allKeys = await keys(luminaStore);
  const sessionKeys = allKeys.filter(
    (k): k is string => typeof k === 'string' && k.startsWith(SESSION_PREFIX)
  );
  await Promise.all(sessionKeys.map((k) => del(k, luminaStore)));
}

export async function requestPersistentStorage(): Promise<StorageStatus> {
  let persisted: boolean | null = null;
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (!persisted && typeof navigator.storage.persist === 'function') {
        persisted = await navigator.storage.persist();
      }
    } catch {
      persisted = null;
    }

    try {
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = await navigator.storage.estimate();
        usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
        quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
      }
    } catch {
      // Ignore estimate errors on restricted contexts
    }
  }

  return { persisted, usageBytes, quotaBytes };
}

export async function getStorageEstimate(): Promise<StorageStatus> {
  let persisted: boolean | null = null;
  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;

  if (typeof navigator !== 'undefined' && navigator.storage) {
    try {
      if (typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const estimate = await navigator.storage.estimate();
        usageBytes = typeof estimate.usage === 'number' ? estimate.usage : null;
        quotaBytes = typeof estimate.quota === 'number' ? estimate.quota : null;
      }
    } catch {
      // Ignore
    }
  }

  return { persisted, usageBytes, quotaBytes };
}

export function createBackupPayload(
  settings: AppSettings,
  sessions: ChatSession[],
  includeApiKeys = true
): BackupPayload {
  const sanitizedProviders = { ...settings.providers };
  if (!includeApiKeys) {
    for (const id of PROVIDER_ORDER) {
      sanitizedProviders[id] = { ...sanitizedProviders[id], apiKey: '' };
    }
  }

  return {
    version: 1,
    app: 'lumina-ai',
    exportedAt: Date.now(),
    settings: {
      ...settings,
      providers: sanitizedProviders,
    },
    sessions,
  };
}

export function parseBackupFile(rawText: string): {
  settings: AppSettings;
  sessions: ChatSession[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Tệp JSON không hợp lệ hoặc bị hỏng.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Cấu trúc dữ liệu sao lưu không đúng định dạng.');
  }

  const record = parsed as Record<string, unknown>;
  const settings = mergeWithDefaultSettings(
    record.settings && typeof record.settings === 'object'
      ? (record.settings as Partial<AppSettings>)
      : null
  );

  const rawSessions = Array.isArray(record.sessions) ? record.sessions : [];
  const sessions: ChatSession[] = rawSessions
    .filter(
      (item): item is ChatSession =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as ChatSession).id === 'string' &&
            Array.isArray((item as ChatSession).messages)
        )
    )
    .map((session) => ({
      id: session.id,
      title: typeof session.title === 'string' && session.title.trim() ? session.title : 'Đoạn chat',
      createdAt: typeof session.createdAt === 'number' ? session.createdAt : Date.now(),
      updatedAt: typeof session.updatedAt === 'number' ? session.updatedAt : Date.now(),
      pinned: Boolean(session.pinned),
      pinnedAt: typeof session.pinnedAt === 'number' ? session.pinnedAt : undefined,
      messages: session.messages.filter(
        (m) => m && typeof m.id === 'string' && (m.role === 'user' || m.role === 'assistant')
      ),
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt);

  return { settings, sessions };
}

export function formatBytes(bytes: number | null): string {
  if (bytes === null || Number.isNaN(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}
