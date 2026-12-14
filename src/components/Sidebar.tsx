import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  Images,
  MessageSquare,
  MoreVertical,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatSession } from '../types';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface SidebarProps {
  open: boolean;
  sessions: ChatSession[];
  activeSessionId: string | null;
  totalImageCount: number;
  onCloseMobile: () => void;
  onNewChat: () => void;
  onOpenImageLibrary: () => void;
  onSelectSession: (sessionId: string) => void;
  onTogglePinSession: (sessionId: string) => void;
  onRenameSession: (sessionId: string, newTitle: string) => void;
  onDeleteSession: (sessionId: string) => void;
  onOpenSettings: () => void;
}

interface SessionGroup {
  id: string;
  label: string;
  isPinnedGroup?: boolean;
  items: ChatSession[];
}

function normalizeSearchText(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd');
}

function groupSessions(sessions: ChatSession[]): SessionGroup[] {
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfLast7Days = startOfToday - 7 * 24 * 60 * 60 * 1000;

  const pinned: ChatSession[] = [];
  const today: ChatSession[] = [];
  const last7Days: ChatSession[] = [];
  const older: ChatSession[] = [];

  for (const s of sessions) {
    if (s.pinned) {
      pinned.push(s);
    } else if (s.updatedAt >= startOfToday) {
      today.push(s);
    } else if (s.updatedAt >= startOfLast7Days) {
      last7Days.push(s);
    } else {
      older.push(s);
    }
  }

  pinned.sort((a, b) => (b.pinnedAt ?? b.updatedAt) - (a.pinnedAt ?? a.updatedAt));

  const groups: SessionGroup[] = [];
  if (pinned.length) groups.push({ id: 'pinned', label: 'Đã ghim', isPinnedGroup: true, items: pinned });
  if (today.length) groups.push({ id: 'today', label: 'Hôm nay', items: today });
  if (last7Days.length) groups.push({ id: '7days', label: '7 ngày qua', items: last7Days });
  if (older.length) groups.push({ id: 'older', label: 'Cũ hơn', items: older });
  return groups;
}

interface MenuPosition {
  sessionId: string;
  top: number;
  left: number;
}

export const Sidebar: React.FC<SidebarProps> = ({
  open,
  sessions,
  activeSessionId,
  totalImageCount,
  onCloseMobile,
  onNewChat,
  onOpenImageLibrary,
  onSelectSession,
  onTogglePinSession,
  onRenameSession,
  onDeleteSession,
  onOpenSettings,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<MenuPosition | null>(null);
  const [showIOSInstallGuide, setShowIOSInstallGuide] = useState(false);

  const editInputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();

  // Filter sessions by title or message content (including image prompts) in real time
  const filteredSessions = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) return sessions;
    const normQuery = normalizeSearchText(q);
    return sessions.filter((session) => {
      if (normalizeSearchText(session.title).includes(normQuery)) return true;
      return session.messages.some(
        (m) =>
          (m.content && normalizeSearchText(m.content).includes(normQuery)) ||
          (m.imagePrompt && normalizeSearchText(m.imagePrompt).includes(normQuery))
      );
    });
  }, [sessions, searchQuery]);

  const groupedSessions = useMemo(() => groupSessions(filteredSessions), [filteredSessions]);

  const activeMenuSession = useMemo(
    () => (openMenu ? sessions.find((s) => s.id === openMenu.sessionId) ?? null : null),
    [openMenu, sessions]
  );

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  // Close floating action menu on outside click, scroll, or Escape
  useEffect(() => {
    if (!openMenu) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpenMenu(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    const handleScrollOrResize = () => setOpenMenu(null);

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [openMenu]);

  const openActionMenu = (sessionId: string, e: React.MouseEvent<HTMLButtonElement>) => {
    e.stopPropagation();
    setConfirmDeleteId(null);

    if (openMenu?.sessionId === sessionId) {
      setOpenMenu(null);
      return;
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const menuWidth = 168;
    const menuHeight = 136;
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;

    const top =
      rect.bottom + menuHeight + 8 > viewportH
        ? Math.max(8, rect.top - menuHeight - 4)
        : rect.bottom + 4;

    const left = Math.min(
      Math.max(8, rect.right - menuWidth),
      viewportW - menuWidth - 8
    );

    setOpenMenu({ sessionId, top, left });
  };

  const startRename = (session: ChatSession) => {
    setOpenMenu(null);
    setConfirmDeleteId(null);
    setEditingId(session.id);
    setEditingTitle(session.title);
  };

  const commitRename = () => {
    if (!editingId) return;
    const trimmed = editingTitle.trim();
    if (trimmed) {
      onRenameSession(editingId, trimmed);
    }
    setEditingId(null);
    setEditingTitle('');
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const handleSelect = (sessionId: string) => {
    if (editingId === sessionId) return;
    setConfirmDeleteId(null);
    setOpenMenu(null);
    onSelectSession(sessionId);
    onCloseMobile();
  };

  const sidebarContent = (
    <div className="flex h-full w-[272px] flex-col bg-zinc-50 dark:bg-zinc-950 border-r border-zinc-200/80 dark:border-zinc-800/80">
      {/* Sidebar Brand Header */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 px-3.5 border-b border-zinc-200/60 dark:border-zinc-800/70">
        <img
          src="./icons/icon-192.png"
          alt="Lumina AI"
          referrerPolicy="no-referrer"
          className="h-7 w-7 rounded-lg object-cover bg-[#0a0a0a] ring-1 ring-black/10 dark:ring-white/10 shrink-0"
        />
        <span className="text-sm font-semibold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap truncate">
          Lumina AI
        </span>
      </div>

      {/* Top Actions: New Chat + Image Library + Quick Search */}
      <div className="p-3 space-y-2">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="flex h-10 w-full items-center gap-2.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3.5 text-sm font-medium text-zinc-900 dark:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span>Đoạn chat mới</span>
        </button>

        {/* Image Library Button */}
        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onOpenImageLibrary();
            onCloseMobile();
          }}
          className="flex h-10 w-full items-center justify-between gap-2 rounded-xl px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <Images className="h-4 w-4 shrink-0 text-zinc-500 dark:text-zinc-400" />
            <span className="truncate">Thư viện ảnh</span>
          </span>
          <span className="inline-flex min-w-[22px] items-center justify-center rounded-md bg-zinc-200/80 dark:bg-zinc-800 px-1.5 py-0.5 text-[11px] font-mono tabular-nums text-zinc-600 dark:text-zinc-300 shrink-0">
            {totalImageCount}
          </span>
        </button>

        {/* Compact Quick Search Input */}
        <div className="relative pt-0.5">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Tìm kiếm đoạn chat..."
            aria-label="Tìm kiếm đoạn chat"
            className="h-9 w-full rounded-xl border border-zinc-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-900/80 pl-8.5 pr-8 text-xs text-zinc-900 placeholder:text-zinc-400 dark:text-zinc-100 dark:placeholder:text-zinc-500 focus:border-zinc-400 dark:focus:border-zinc-600 focus:outline-none transition-colors"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Xoá từ khoá tìm kiếm"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Middle: Grouped Chat Sessions */}
      <nav
        aria-label="Lịch sử trò chuyện"
        onScroll={() => {
          if (openMenu) setOpenMenu(null);
        }}
        className="flex-1 overflow-y-auto px-2.5 pb-4 space-y-5"
      >
        {groupedSessions.length === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-zinc-400 dark:text-zinc-500">
            {searchQuery.trim()
              ? 'Không tìm thấy đoạn chat phù hợp'
              : 'Chưa có cuộc trò chuyện nào'}
          </div>
        ) : (
          groupedSessions.map((group) => (
            <div key={group.id}>
              <div className="flex items-center gap-1.5 px-2.5 pb-1.5 text-xs font-medium text-zinc-400 dark:text-zinc-500">
                {group.isPinnedGroup && <Pin className="h-3 w-3 shrink-0" />}
                <span>{group.label}</span>
              </div>
              <ul className="space-y-0.5">
                {group.items.map((session) => {
                  const isActive = session.id === activeSessionId;
                  const isEditing = editingId === session.id;
                  const isConfirmingDelete = confirmDeleteId === session.id;
                  const isMenuOpen = openMenu?.sessionId === session.id;

                  return (
                    <li key={session.id} className="group relative">
                      {isEditing ? (
                        <div className="flex items-center gap-1 rounded-xl bg-white dark:bg-zinc-900 px-2.5 py-1.5 border border-zinc-400 dark:border-zinc-600">
                          <input
                            ref={editInputRef}
                            type="text"
                            value={editingTitle}
                            onChange={(e) => setEditingTitle(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') commitRename();
                              if (e.key === 'Escape') cancelRename();
                            }}
                            onBlur={commitRename}
                            aria-label="Đổi tên đoạn chat"
                            className="min-w-0 flex-1 bg-transparent text-sm text-zinc-900 dark:text-zinc-100 focus:outline-none"
                          />
                          <button
                            type="button"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={commitRename}
                            aria-label="Lưu tên mới"
                            className="inline-flex h-6 w-6 items-center justify-center rounded-md text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 cursor-pointer"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : isConfirmingDelete ? (
                        <div className="flex min-h-[40px] items-center justify-between gap-2 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 px-2.5 py-1.5">
                          <span className="text-xs font-medium text-red-700 dark:text-red-300 truncate">
                            Xoá đoạn chat này?
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                onDeleteSession(session.id);
                                setConfirmDeleteId(null);
                              }}
                              className="inline-flex h-7 items-center rounded-lg bg-red-600 px-2 text-xs font-medium text-white hover:bg-red-700 transition-colors cursor-pointer"
                            >
                              Xoá
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              aria-label="Huỷ xoá"
                              className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-200/80 dark:text-zinc-400 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div
                          role="button"
                          tabIndex={0}
                          onClick={() => handleSelect(session.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              handleSelect(session.id);
                            }
                          }}
                          className={`flex min-h-[40px] w-full items-center justify-between gap-1.5 rounded-xl px-2.5 py-1.5 text-sm transition-colors cursor-pointer ${
                            isActive || isMenuOpen
                              ? 'bg-zinc-200/75 dark:bg-zinc-800/90 text-zinc-900 dark:text-zinc-100 font-medium'
                              : 'text-zinc-700 hover:bg-zinc-200/50 dark:text-zinc-300 dark:hover:bg-zinc-900'
                          }`}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            {session.pinned ? (
                              <Pin className="h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400" />
                            ) : (
                              <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
                            )}
                            <span className="truncate">{session.title}</span>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => openActionMenu(session.id, e)}
                            aria-label="Tuỳ chọn đoạn chat"
                            aria-haspopup="menu"
                            aria-expanded={isMenuOpen}
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-zinc-300/60 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-700 dark:hover:text-zinc-100 transition-opacity cursor-pointer ${
                              isActive || isMenuOpen
                                ? 'opacity-100'
                                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100'
                            }`}
                          >
                            <MoreVertical className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ))
        )}
      </nav>

      {/* Bottom: PWA Install (when available) + Settings & Backup */}
      <div className="border-t border-zinc-200/80 dark:border-zinc-800/80 p-2.5 space-y-1">
        {!isInstalled && isInstallable && (
          <button
            type="button"
            onClick={() => void install()}
            className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Cài đặt ứng dụng</span>
          </button>
        )}

        {!isInstalled && !isInstallable && isIOS && (
          <button
            type="button"
            onClick={() => setShowIOSInstallGuide(true)}
            className="flex h-10 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Cài lên màn hình chính</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => {
            setOpenMenu(null);
            onOpenSettings();
            onCloseMobile();
          }}
          className="flex h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-medium text-zinc-700 hover:bg-zinc-200/60 hover:text-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800/80 dark:hover:text-zinc-100 transition-colors cursor-pointer whitespace-nowrap"
        >
          <Settings className="h-4 w-4 shrink-0" />
          <span>Cài đặt &amp; Sao lưu</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside
        className={`hidden md:block shrink-0 overflow-hidden transition-[width] duration-200 ease-out ${
          open ? 'w-[272px]' : 'w-0'
        }`}
        aria-hidden={!open}
      >
        <div className="h-full w-[272px]">{sidebarContent}</div>
      </aside>

      {/* Mobile slide-over drawer */}
      <div
        className={`fixed inset-0 z-30 md:hidden transition-opacity duration-200 ${
          open ? 'pointer-events-auto opacity-100' : 'pointer-events-none opacity-0'
        }`}
        aria-hidden={!open}
      >
        <div
          className="absolute inset-0 bg-black/40 backdrop-blur-[2px]"
          onClick={onCloseMobile}
        />
        <aside
          className={`relative z-10 h-full w-[272px] transition-transform duration-200 ease-out ${
            open ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {sidebarContent}
        </aside>
      </div>

      {/* Floating 3-dot Chat Action Menu */}
      {openMenu && activeMenuSession && (
        <div
          ref={menuRef}
          role="menu"
          style={{ top: openMenu.top, left: openMenu.left }}
          className="fixed z-50 w-42 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1 shadow-xl shadow-black/10 dark:shadow-black/40"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onTogglePinSession(activeMenuSession.id);
              setOpenMenu(null);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            {activeMenuSession.pinned ? (
              <>
                <PinOff className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>Bỏ ghim</span>
              </>
            ) : (
              <>
                <Pin className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span>Ghim</span>
              </>
            )}
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => startRename(activeMenuSession)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Pencil className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
            <span>Đổi tên</span>
          </button>

          <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpenMenu(null);
              setConfirmDeleteId(activeMenuSession.id);
            }}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50 transition-colors cursor-pointer"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>Xoá</span>
          </button>
        </div>
      )}

      {/* iOS Safari Install Guide Modal */}
      {showIOSInstallGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          onClick={() => setShowIOSInstallGuide(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-6 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-semibold text-zinc-900 dark:text-zinc-100">
              Cài đặt trên iPhone / iPad
            </h3>
            <ol className="mt-3 space-y-2 text-sm text-zinc-600 dark:text-zinc-300 list-decimal pl-5">
              <li>
                Chạm vào nút <strong>Chia sẻ</strong> trên thanh công cụ Safari.
              </li>
              <li>
                Cuộn xuống và chọn <strong>Thêm vào MH chính</strong> (Add to Home Screen).
              </li>
              <li>
                Nhấn <strong>Thêm</strong> để sử dụng như ứng dụng độc lập.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSInstallGuide(false)}
              className="mt-5 h-10 w-full rounded-xl bg-zinc-900 dark:bg-zinc-100 text-sm font-medium text-white dark:text-zinc-900 hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors cursor-pointer"
            >
              Đã hiểu
            </button>
          </div>
        </div>
      )}
    </>
  );
};
