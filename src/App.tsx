import { useEffect, useState } from 'react';
import {
  Bot,
  FolderKanban,
  Globe,
  History,
  Home,
  Library,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  Repeat,
  Settings,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { api } from './lib/api';
import type { NavSection, User } from './lib/types';
import { AscendLogo } from './components/AscendLogo';
import { AuthPage } from './pages/AuthPage';
import { HomePage } from './pages/HomePage';
import { ChatPage } from './pages/ChatPage';
import { AgentsPage } from './pages/AgentsPage';
import { AgentBuilderPage } from './pages/AgentBuilderPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { TasksPage } from './pages/TasksPage';
import { ResearchPage } from './pages/ResearchPage';
import { LibraryPage } from './pages/LibraryPage';
import { AutomationsPage } from './pages/AutomationsPage';
import { TalkBackPage } from './pages/TalkBackPage';
import { HistoryPage } from './pages/HistoryPage';
import { SettingsPage } from './pages/SettingsPage';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof Home }> = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'New Chat', icon: MessageSquarePlus },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'builder', label: 'Agent Builder', icon: Wrench },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'tasks', label: 'Autonomous Tasks', icon: Zap },
  { id: 'research', label: 'Research', icon: Globe },
  { id: 'library', label: 'Library', icon: Library },
  { id: 'automations', label: 'Automations', icon: Repeat },
  { id: 'talkback', label: 'TalkBack AI', icon: Mic },
  { id: 'history', label: 'History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [active, setActive] = useState<NavSection>('home');
  const [mobileOpen, setMobileOpen] = useState(false);

  const [pendingConvId, setPendingConvId] = useState<string | null>(null);
  const [pendingAgentId, setPendingAgentId] = useState<string | null>(null);
  const [pendingTaskId, setPendingTaskId] = useState<string | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const brand = await api<{ logoUrl: string | null }>('/api/settings/brand');
        setLogoUrl(brand.logoUrl);
      } catch {
        // ignore
      }
      try {
        const res = await api<{ user: User }>('/api/auth/me');
        setUser(res.user);
      } catch {
        setUser(null);
      } finally {
        setCheckingAuth(false);
      }
    })();
  }, []);

  const logout = async () => {
    await api('/api/auth/logout', { method: 'POST' });
    setUser(null);
    setActive('home');
  };

  if (checkingAuth) {
    return (
      <div className="min-h-screen ascend-shell-bg flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm text-zinc-400">
          <AscendLogo size={26} logoUrl={logoUrl} />
          <span>Loading ASCEND...</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthPage logoUrl={logoUrl} onAuthenticated={(u) => setUser(u)} />;
  }

  const navigate = (section: NavSection) => {
    setActive(section);
    setMobileOpen(false);
  };

  const openConversation = (id: string) => {
    setPendingConvId(id);
    setActive('chat');
    setMobileOpen(false);
  };

  const launchAgent = (agentId: string) => {
    setPendingAgentId(agentId);
    setPendingConvId(null);
    setActive('chat');
    setMobileOpen(false);
  };

  const openTask = (id: string) => {
    setPendingTaskId(id);
    setActive('tasks');
    setMobileOpen(false);
  };

  return (
    <div className="min-h-screen ascend-shell-bg flex text-zinc-100">
      {/* Mobile Header */}
      <header className="lg:hidden fixed top-0 left-0 right-0 z-40 h-14 px-4 flex items-center justify-between border-b border-white/[0.06] bg-[#09090b]/90 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <AscendLogo size={24} logoUrl={logoUrl} />
          <span className="font-semibold tracking-tight text-sm">ASCEND</span>
        </div>
        <button
          type="button"
          onClick={() => setMobileOpen((v) => !v)}
          className="p-2 rounded-lg text-zinc-300 hover:bg-white/[0.06]"
          aria-label="Toggle navigation"
        >
          {mobileOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </header>

      {/* Mobile Drawer Backdrop */}
      {mobileOpen && (
        <div
          className="lg:hidden fixed inset-0 z-30 bg-black/60 backdrop-blur-xs"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`fixed lg:sticky top-0 left-0 z-40 h-screen w-[238px] shrink-0 border-r border-white/[0.06] bg-[#0b0c11]/95 backdrop-blur-md flex flex-col transition-transform duration-200 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="h-14 px-4 flex items-center gap-2.5 border-b border-white/[0.06] shrink-0">
          <AscendLogo size={24} logoUrl={logoUrl} />
          <div className="min-w-0">
            <div className="text-sm font-semibold tracking-tight text-zinc-100 leading-none">ASCEND</div>
            <div className="text-[10px] text-zinc-500 mt-0.5 truncate">Multi-Agent Platform</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = active === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.id)}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-violet-600/15 text-zinc-100 border border-violet-500/25'
                    : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.04] border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-violet-300' : 'text-zinc-500'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-white/[0.06] flex items-center justify-between gap-2 shrink-0">
          <div className="min-w-0">
            <div className="text-xs font-medium text-zinc-200 truncate">{user.name}</div>
            <div className="text-[10px] text-zinc-500 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06] cursor-pointer"
            title="Sign out"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 pt-14 lg:pt-0 overflow-y-auto h-screen">
        {active === 'home' && (
          <HomePage
            user={user}
            onNavigate={navigate}
            onOpenConversation={openConversation}
            onOpenTask={openTask}
          />
        )}
        {active === 'chat' && (
          <ChatPage
            initialConversationId={pendingConvId}
            initialAgentId={pendingAgentId}
            onClearInitial={() => {
              setPendingConvId(null);
              setPendingAgentId(null);
            }}
            onNavigate={navigate}
          />
        )}
        {active === 'agents' && <AgentsPage onLaunchAgent={launchAgent} onNavigate={navigate} />}
        {active === 'builder' && <AgentBuilderPage onNavigate={navigate} />}
        {active === 'projects' && <ProjectsPage />}
        {active === 'tasks' && (
          <TasksPage
            initialTaskId={pendingTaskId}
            onClearInitial={() => setPendingTaskId(null)}
            onNavigate={navigate}
          />
        )}
        {active === 'research' && <ResearchPage onNavigate={navigate} />}
        {active === 'library' && <LibraryPage onNavigate={navigate} />}
        {active === 'automations' && <AutomationsPage />}
        {active === 'talkback' && <TalkBackPage onNavigate={navigate} />}
        {active === 'history' && (
          <HistoryPage
            onOpenConversation={openConversation}
            onOpenTask={openTask}
            onNavigate={navigate}
          />
        )}
        {active === 'settings' && (
          <SettingsPage
            user={user}
            logoUrl={logoUrl}
            onUserUpdated={setUser}
            onLogoUpdated={setLogoUrl}
          />
        )}
      </main>
    </div>
  );
}
export default App;
