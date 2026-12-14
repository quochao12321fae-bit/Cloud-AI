import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown, Moon, PanelLeft, Settings, Sun } from 'lucide-react';
import type { ProviderConfig, ProviderId, ThemeMode } from '../types';
import { PROVIDER_ORDER } from '../lib/providers';

interface TopHeaderProps {
  providers: Record<ProviderId, ProviderConfig>;
  activeProviderId: ProviderId;
  theme: ThemeMode;
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onSelectProvider: (id: ProviderId) => void;
  onToggleTheme: () => void;
  onOpenSettings: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  providers,
  activeProviderId,
  theme,
  sidebarOpen,
  onToggleSidebar,
  onSelectProvider,
  onToggleTheme,
  onOpenSettings,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const activeProvider = providers[activeProviderId];

  return (
    <header className="sticky top-0 z-20 flex h-14 shrink-0 items-center justify-between px-3 sm:px-4 bg-white/85 dark:bg-zinc-900/85 backdrop-blur-md">
      <div className="flex items-center gap-1.5 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label={sidebarOpen ? 'Đóng thanh bên' : 'Mở thanh bên'}
          aria-expanded={sidebarOpen}
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
        >
          <PanelLeft className="h-5 w-5" />
        </button>

        {/* Active Provider Dropdown */}
        <div className="relative" ref={dropdownRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((prev) => !prev)}
            aria-haspopup="listbox"
            aria-expanded={menuOpen}
            className="inline-flex h-10 items-center gap-1.5 rounded-xl px-3 text-[15px] font-semibold tracking-tight text-zinc-900 hover:bg-zinc-100 dark:text-zinc-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span>{activeProvider.name}</span>
            <ChevronDown
              className={`h-4 w-4 text-zinc-500 dark:text-zinc-400 transition-transform duration-150 ${
                menuOpen ? 'rotate-180' : ''
              }`}
            />
          </button>

          {menuOpen && (
            <div
              role="listbox"
              aria-label="Chọn nhà cung cấp AI"
              className="absolute left-0 top-full mt-1.5 w-72 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-1.5 shadow-lg shadow-black/5 dark:shadow-black/30 z-40"
            >
              {PROVIDER_ORDER.map((id) => {
                const provider = providers[id];
                const isSelected = id === activeProviderId;
                const hasKey = Boolean(provider.apiKey.trim());

                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectProvider(id);
                      setMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-900 dark:text-zinc-100'
                        : 'text-zinc-700 hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800/60'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{provider.name}</span>
                        {!hasKey && (
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500 whitespace-nowrap">
                            Chưa có key
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-xs font-mono text-zinc-500 dark:text-zinc-400 truncate">
                        {provider.imageOnly ? `${provider.imageModel} · Tạo ảnh` : provider.chatModel}
                      </div>
                    </div>
                    {isSelected && (
                      <Check className="h-4 w-4 text-zinc-900 dark:text-zinc-100 shrink-0" />
                    )}
                  </button>
                );
              })}

              <div className="my-1 border-t border-zinc-100 dark:border-zinc-800" />
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onOpenSettings();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer"
              >
                <Settings className="h-3.5 w-3.5" />
                <span>Cấu hình API Key &amp; Model</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Right: Dark / Light theme toggle */}
      <button
        type="button"
        onClick={onToggleTheme}
        aria-label={theme === 'dark' ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
        className="inline-flex h-10 w-10 items-center justify-center rounded-xl text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100 transition-colors cursor-pointer shrink-0"
      >
        {theme === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>
    </header>
  );
};
