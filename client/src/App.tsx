import React, { useCallback, useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { AuthUser, NavRoute, SphereState, SupportedLanguage } from './types';
import {
  applyAppearance,
  AscendSettings,
  DEFAULT_SETTINGS,
  getChatStorageKey,
  getSettingsStorageKey,
  getTtsPaceKey,
  getTtsSpeakerKey,
  loadSettings,
  saveSettings,
} from './lib/settings';
import { StarfieldBackground } from './components/StarfieldBackground';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { RightPanel } from './components/RightPanel';
import { VoiceMentorView } from './components/VoiceMentorView';
import { MemoryView } from './components/MemoryView';
import { MockInterviewView } from './components/MockInterviewView';
import { ReportsView } from './components/ReportsView';
import { SkillQuestView } from './components/SkillQuestView';
import { RoadmapView } from './components/RoadmapView';
import { SettingsView } from './components/SettingsView';
import { AuthModal } from './components/AuthModal';
import { AscendLogo } from './components/AscendLogo';

export const App: React.FC = () => {
  const [activeRoute, setActiveRoute] = useState<NavRoute>('home');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [settings, setSettings] = useState<AscendSettings>(() => loadSettings(null));
  const [settingsScope, setSettingsScope] = useState<string>('guest');
  const [language, setLanguage] = useState<SupportedLanguage>(() => loadSettings(null).language);
  const [sphereState, setSphereState] = useState<SphereState>('idle');
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);
  const [chatResetToken, setChatResetToken] = useState(0);
  const [backendOffline, setBackendOffline] = useState(false);
  const activeUserId = user?.id ?? null;

  // Reload per-user settings whenever the signed-in account changes (login/logout/switch)
  useEffect(() => {
    const scopeKey = activeUserId ?? 'guest';
    const scoped = loadSettings(activeUserId);
    setSettings(scoped);
    setSettingsScope(scopeKey);
    setLanguage(scoped.language);
    applyAppearance(scoped.appearance);
  }, [activeUserId]);

  // Apply appearance immediately, persist to the active user's scope, & watch system theme
  useEffect(() => {
    const scopeKey = activeUserId ?? 'guest';
    if (settingsScope !== scopeKey) return;
    applyAppearance(settings.appearance);
    saveSettings(settings, activeUserId);
    if (settings.appearance.theme !== 'system' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const handler = () => applyAppearance(settings.appearance);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [settings, settingsScope, activeUserId]);

  const handleUpdateSettings = useCallback(
    (patch: {
      profile?: Partial<AscendSettings['profile']>;
      appearance?: Partial<AscendSettings['appearance']>;
      language?: AscendSettings['language'];
      voice?: Partial<AscendSettings['voice']>;
      interview?: Partial<AscendSettings['interview']>;
    }) => {
      setSettings((prev) => ({
        profile: { ...prev.profile, ...patch.profile },
        appearance: { ...prev.appearance, ...patch.appearance },
        language: patch.language ?? prev.language,
        voice: { ...prev.voice, ...patch.voice },
        interview: { ...prev.interview, ...patch.interview },
      }));
      if (patch.language) {
        setLanguage(patch.language);
      }
    },
    []
  );

  const handleLanguageChange = useCallback((nextLang: SupportedLanguage) => {
    setLanguage(nextLang);
    if (nextLang === 'en' || nextLang === 'te') {
      setSettings((prev) => ({ ...prev, language: nextLang }));
    }
  }, []);

  const handleClearChatHistory = useCallback(() => {
    try {
      window.localStorage.removeItem(getChatStorageKey(activeUserId));
      window.localStorage.removeItem(`ascend_recent_chats:${activeUserId ?? 'guest'}`);
    } catch {
      // ignore storage errors
    }
    if (activeUserId) {
      void fetch('/api/chats', { method: 'DELETE' }).catch(() => {
        // Best-effort clear; UI resets immediately
      });
    }
    setChatResetToken((n) => n + 1);
  }, [activeUserId]);

  const handleResetSettings = useCallback(() => {
    try {
      window.localStorage.removeItem(getSettingsStorageKey(activeUserId));
      window.localStorage.removeItem(getTtsPaceKey(activeUserId));
      window.localStorage.removeItem(getTtsSpeakerKey(activeUserId));
    } catch {
      // ignore storage errors
    }
    setSettings(DEFAULT_SETTINGS);
    setLanguage(DEFAULT_SETTINGS.language);
    applyAppearance(DEFAULT_SETTINGS.appearance);
  }, [activeUserId]);

  // Hydrate current session on load and surface a clear banner if backend is unreachable
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => {
        setBackendOffline(false);
        return r.ok ? r.json() : null;
      })
      .then((data) => {
        if (data?.user) setUser(data.user as AuthUser);
      })
      .catch(() => {
        setBackendOffline(true);
      });
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
    } finally {
      setUser(null);
      setDashboardRefresh((n) => n + 1);
    }
  };

  const handleStartPrompt = (prompt: string, openVoice = false) => {
    setPendingPrompt(prompt || null);
    setAutoStartVoice(openVoice && !prompt);
    setActiveRoute('voice');
  };

  const renderCenter = () => {
    switch (activeRoute) {
      case 'home':
        return (
          <HomeView
            language={language}
            onLanguageChange={handleLanguageChange}
            onNavigate={setActiveRoute}
            onStartPrompt={handleStartPrompt}
            sphereState={sphereState}
          />
        );
      case 'voice':
        return (
          <VoiceMentorView
            key={activeUserId ?? 'guest'}
            userId={activeUserId}
            language={language}
            onLanguageChange={handleLanguageChange}
            voiceEnabled={settings.voice.enabled}
            voiceVolume={settings.voice.volume}
            voiceSpeed={settings.voice.speed}
            onVoiceSpeedChange={(speed) => handleUpdateSettings({ voice: { speed } })}
            chatResetToken={chatResetToken}
            initialPrompt={pendingPrompt}
            autoStartVoice={autoStartVoice}
            onConsumeInitialPrompt={() => {
              setPendingPrompt(null);
              setAutoStartVoice(false);
            }}
            onSphereStateChange={setSphereState}
          />
        );
      case 'memory':
        return (
          <MemoryView
            user={user}
            language={language}
            onRequestSignIn={() => setAuthModalOpen(true)}
          />
        );
      case 'settings':
        return (
          <SettingsView
            userId={activeUserId}
            settings={settings}
            onUpdate={handleUpdateSettings}
            onClearChatHistory={handleClearChatHistory}
            onResetSettings={handleResetSettings}
          />
        );
      case 'interview':
        return (
          <MockInterviewView
            key={activeUserId ?? 'guest'}
            user={user}
            language={settings.interview.language}
            defaultRole={settings.interview.defaultRole}
            defaultTotalQuestions={settings.interview.totalQuestions}
            voiceEnabledSetting={settings.voice.enabled}
            voiceVolume={settings.voice.volume}
            voiceSpeed={settings.voice.speed}
            liveCaptionsEnabled={settings.interview.liveCaptions}
            onViewReports={() => {
              setDashboardRefresh((n) => n + 1);
              setActiveRoute('reports');
            }}
          />
        );
      case 'reports':
        return (
          <ReportsView
            user={user}
            onRequestSignIn={() => setAuthModalOpen(true)}
            onStartInterview={() => setActiveRoute('interview')}
          />
        );
      case 'skills':
        return (
          <SkillQuestView
            user={user}
            onProgressChanged={() => setDashboardRefresh((n) => n + 1)}
          />
        );
      case 'roadmap':
        return (
          <RoadmapView
            user={user}
            refreshToken={dashboardRefresh}
            onNavigate={setActiveRoute}
          />
        );
    }
  };

  return (
    <div className="ascend-backdrop relative flex min-h-screen w-full overflow-x-hidden text-ascend-text">
      <StarfieldBackground />

      {/* Outer glass frame */}
      <div className="relative z-10 mx-auto flex min-h-screen w-full max-w-[1600px] flex-col p-3 sm:p-4 lg:p-5">
        {/* Mobile top bar */}
        <header className="glass-panel mb-3 flex items-center justify-between rounded-[18px] px-4 py-3 lg:hidden">
          <button
            type="button"
            onClick={() => setActiveRoute('home')}
            className="focus:outline-none"
          >
            <AscendLogo size={32} />
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            className="rounded-xl p-2 text-[#dce0f5] hover:bg-white/10"
          >
            <Menu className="h-5 w-5" />
          </button>
        </header>

        {/* Main 3-column workspace (Sidebar | Center | Right Panel) */}
        <div className="flex flex-1 flex-col gap-4 lg:flex-row lg:gap-5">
          <Sidebar
            activeRoute={activeRoute}
            onSelect={setActiveRoute}
            mobileOpen={mobileMenuOpen}
            onCloseMobile={() => setMobileMenuOpen(false)}
            user={user}
            displayName={settings.profile.displayName}
            avatarId={settings.profile.avatar}
            avatarPhotoUrl={settings.profile.photoUrl}
            onSignInClick={() => setAuthModalOpen(true)}
            onLogout={() => void handleLogout()}
          />

          <main className="flex min-w-0 flex-1 flex-col px-1 sm:px-2">
            {backendOffline && (
              <div
                role="alert"
                className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-2.5 text-[13px] text-amber-100"
              >
                <span>
                  Cannot reach the backend server right now. Check that it is running and retry.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    fetch('/api/health')
                      .then((r) => {
                        if (r.ok) setBackendOffline(false);
                      })
                      .catch(() => setBackendOffline(true));
                  }}
                  className="rounded-full border border-amber-300/40 px-3 py-1 text-[12px] font-medium hover:bg-amber-400/20"
                >
                  Retry
                </button>
              </div>
            )}
            {renderCenter()}
          </main>

          {activeRoute === 'home' && (
            <RightPanel
              user={user}
              refreshToken={dashboardRefresh}
              onNavigate={setActiveRoute}
            />
          )}
        </div>
      </div>

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(u) => {
          setUser(u);
          setDashboardRefresh((n) => n + 1);
        }}
      />
    </div>
  );
};
export default App;
