import React from 'react';
import {
  Home,
  Mic,
  MessageSquareCode,
  Trophy,
  Map,
  FileBarChart2,
  Brain,
  Settings,
  X,
  LogIn,
  LogOut,
  User,
} from 'lucide-react';
import { AuthUser, NavRoute } from '../types';
import { AVATAR_PRESETS } from '../lib/settings';
import { AscendLogo } from './AscendLogo';

interface SidebarProps {
  activeRoute: NavRoute;
  onSelect: (route: NavRoute) => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user: AuthUser | null;
  displayName?: string;
  avatarId?: string;
  avatarPhotoUrl?: string;
  onSignInClick: () => void;
  onLogout: () => void;
}

const NAV_ITEMS: { id: NavRoute; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'voice', label: 'Voice Mentor', icon: Mic },
  { id: 'interview', label: 'Mock Interview', icon: MessageSquareCode },
  { id: 'skills', label: 'Skill Quest', icon: Trophy },
  { id: 'roadmap', label: 'Roadmap', icon: Map },
  { id: 'reports', label: 'Reports', icon: FileBarChart2 },
  { id: 'memory', label: 'Memory', icon: Brain },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export const Sidebar: React.FC<SidebarProps> = ({
  activeRoute,
  onSelect,
  mobileOpen,
  onCloseMobile,
  user,
  displayName,
  avatarId,
  avatarPhotoUrl,
  onSignInClick,
  onLogout,
}) => {
  const handleSelect = (id: NavRoute) => {
    onSelect(id);
    onCloseMobile();
  };

  const shownName = (displayName || user?.name || '').trim();
  const initials = shownName
    ? shownName
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => w[0]?.toUpperCase() ?? '')
        .join('')
    : '';
  const avatarPreset = AVATAR_PRESETS.find((a) => a.id === avatarId) ?? AVATAR_PRESETS[0];

  return (
    <>
      {/* Mobile backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        className={`glass-panel fixed inset-y-3 left-3 z-40 flex w-[232px] flex-col rounded-[26px] p-5 transition-transform duration-200 lg:static lg:inset-auto lg:h-full lg:w-[228px] lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-[115%]'
        }`}
        aria-label="Primary navigation"
      >
        {/* Brand header */}
        <div className="mb-8 flex items-center justify-between px-1 pt-1">
          <button
            type="button"
            onClick={() => handleSelect('home')}
            className="text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 rounded-lg"
          >
            <AscendLogo size={36} />
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-ascend-muted hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Nav list */}
        <nav className="flex flex-1 flex-col gap-1.5">
          {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
            const isActive = activeRoute === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelect(id)}
                className={`group flex w-full items-center gap-3 rounded-[14px] px-3.5 py-2.5 text-left text-[15px] font-medium transition-all duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-violet-400/70 ${
                  isActive
                    ? 'nav-item-active text-white'
                    : 'border border-transparent text-[#c8cde3] hover:bg-white/[0.06] hover:text-white'
                }`}
                aria-current={isActive ? 'page' : undefined}
              >
                <Icon
                  className={`h-[17px] w-[17px] shrink-0 transition-colors ${
                    isActive ? 'text-sky-300' : 'text-[#8e95b5] group-hover:text-violet-300'
                  }`}
                />
                <span>{label}</span>
              </button>
            );
          })}
        </nav>

        {/* Auth footer */}
        <div className="mt-4 border-t border-white/[0.08] pt-3.5">
          {user ? (
            <div className="flex items-center justify-between gap-2 px-1">
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${avatarPreset.gradient} text-[11px] font-bold text-white`}
                >
                  {avatarPhotoUrl ? (
                    <img
                      src={avatarPhotoUrl}
                      alt="Profile photo"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    initials || <User className="h-4 w-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[13px] font-medium text-white">
                    {shownName || user.name}
                  </p>
                  <p className="truncate text-[10.5px] text-ascend-dim">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onLogout}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-lg p-1.5 text-ascend-muted hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {(shownName || avatarPhotoUrl) && (
                <div className="flex items-center gap-2 px-1">
                  <div
                    className={`flex h-7 w-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gradient-to-br ${avatarPreset.gradient} text-[11px] font-bold text-white`}
                  >
                    {avatarPhotoUrl ? (
                      <img
                        src={avatarPhotoUrl}
                        alt="Profile photo"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      initials || <User className="h-3.5 w-3.5" />
                    )}
                  </div>
                  <p className="truncate text-[13px] font-medium text-white">
                    {shownName || 'Profile'}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={onSignInClick}
                className="glass-pill flex w-full items-center justify-center gap-2 rounded-xl py-2 text-[13px] font-medium text-[#e5e8f8]"
              >
                <LogIn className="h-4 w-4 text-sky-300" />
                <span>Sign in</span>
              </button>
            </div>
          )}
          <p className="mt-3 px-1 text-[11px] leading-relaxed text-ascend-dim">
            From career confusion to career clarity.
          </p>
        </div>
      </aside>
    </>
  );
};
