import React, { useEffect, useState } from 'react';
import { Menu } from 'lucide-react';
import { AuthUser, NavRoute, SphereState, SupportedLanguage } from './types';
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
  const [language, setLanguage] = useState<SupportedLanguage>('en');
  const [sphereState, setSphereState] = useState<SphereState>('idle');
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [autoStartVoice, setAutoStartVoice] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [dashboardRefresh, setDashboardRefresh] = useState(0);

  // Hydrate current session on load
  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.user) setUser(data.user as AuthUser);
      })
      .catch(() => {
        // Server not running yet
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
            onLanguageChange={setLanguage}
            onNavigate={setActiveRoute}
            onStartPrompt={handleStartPrompt}
            sphereState={sphereState}
          />
        );
      case 'voice':
        return (
          <VoiceMentorView
            language={language}
            onLanguageChange={setLanguage}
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
        return <SettingsView />;
      case 'interview':
        return (
          <MockInterviewView
            user={user}
            language={language}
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
            <AscendLogo size={26} />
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
            onSignInClick={() => setAuthModalOpen(true)}
            onLogout={() => void handleLogout()}
          />

          <main className="flex min-w-0 flex-1 flex-col px-1 sm:px-2">{renderCenter()}</main>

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
