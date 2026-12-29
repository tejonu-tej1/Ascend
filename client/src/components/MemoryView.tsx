import React, { useCallback, useEffect, useState } from 'react';
import {
  Brain,
  Check,
  Edit3,
  Mic,
  Plus,
  Save,
  Trash2,
  UserCheck,
  AlertCircle,
  Lock,
} from 'lucide-react';
import {
  AuthUser,
  MemoryCategory,
  MemoryItem,
  StudentProfile,
  SupportedLanguage,
  LANGUAGE_OPTIONS,
} from '../types';

interface MemoryViewProps {
  user: AuthUser | null;
  language: SupportedLanguage;
  onRequestSignIn: () => void;
}

const CATEGORIES: { id: MemoryCategory | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'goal', label: 'Goals' },
  { id: 'skill', label: 'Skills' },
  { id: 'preference', label: 'Preferences' },
  { id: 'conversation', label: 'Conversations' },
  { id: 'result', label: 'Results' },
];

const ONBOARDING_STEPS: {
  key: 'course' | 'year' | 'interests' | 'skills' | 'goal';
  question: string;
  placeholder: string;
}[] = [
  {
    key: 'course',
    question: 'What course or degree are you currently pursuing?',
    placeholder: 'e.g. B.Tech Computer Science',
  },
  {
    key: 'year',
    question: 'Which year or semester are you in?',
    placeholder: 'e.g. 3rd year',
  },
  {
    key: 'interests',
    question: 'Which areas interest you most? (comma-separated)',
    placeholder: 'e.g. Backend engineering, AI apps, data analytics',
  },
  {
    key: 'skills',
    question: 'What skills do you already have? (comma-separated)',
    placeholder: 'e.g. Python, SQL, HTML/CSS',
  },
  {
    key: 'goal',
    question: 'What career goal or target role are you working toward?',
    placeholder: 'e.g. Full-stack software engineer internship',
  },
];

export const MemoryView: React.FC<MemoryViewProps> = ({
  user,
  language,
  onRequestSignIn,
}) => {
  const [profile, setProfile] = useState<StudentProfile>({
    course: '',
    year: '',
    interests: [],
    skills: [],
    goal: '',
  });
  const [interestsText, setInterestsText] = useState('');
  const [skillsText, setSkillsText] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileSavedMsg, setProfileSavedMsg] = useState<string | null>(null);

  // Guided voice/text onboarding wizard
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardInput, setWizardInput] = useState('');
  const [isListeningWizard, setIsListeningWizard] = useState(false);

  // Memories CRUD
  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [filterCategory, setFilterCategory] = useState<MemoryCategory | 'all'>('all');
  const [newCategory, setNewCategory] = useState<MemoryCategory>('goal');
  const [newContent, setNewContent] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editContent, setEditContent] = useState('');
  const [editCategory, setEditCategory] = useState<MemoryCategory>('goal');
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const [pRes, mRes] = await Promise.all([
        fetch('/api/profile'),
        fetch('/api/memories'),
      ]);
      if (pRes.ok) {
        const pData = (await pRes.json()) as { profile: StudentProfile };
        setProfile(pData.profile);
        setInterestsText((pData.profile.interests || []).join(', '));
        setSkillsText((pData.profile.skills || []).join(', '));
      }
      if (mRes.ok) {
        const mData = (await mRes.json()) as { memories: MemoryItem[] };
        setMemories(mData.memories || []);
      }
    } catch {
      setError('Unable to load your profile and memories from the server.');
    }
  }, [user]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleSaveProfile = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setSavingProfile(true);
    setProfileSavedMsg(null);
    setError(null);

    try {
      const res = await fetch('/api/profile', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          course: profile.course,
          year: profile.year,
          interests: interestsText,
          skills: skillsText,
          goal: profile.goal,
        }),
      });
      const data = (await res.json()) as { profile?: StudentProfile; error?: string };
      if (!res.ok || !data.profile) throw new Error(data.error || 'Failed to save profile.');
      setProfile(data.profile);
      setInterestsText(data.profile.interests.join(', '));
      setSkillsText(data.profile.skills.join(', '));
      setProfileSavedMsg('Profile saved — Ascend will now use this context in conversations.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const applyWizardStep = () => {
    const stepDef = ONBOARDING_STEPS[wizardStep];
    const value = wizardInput.trim();
    if (value) {
      if (stepDef.key === 'interests') setInterestsText(value);
      else if (stepDef.key === 'skills') setSkillsText(value);
      else setProfile((prev) => ({ ...prev, [stepDef.key]: value }));
    }

    if (wizardStep + 1 < ONBOARDING_STEPS.length) {
      const nextStep = ONBOARDING_STEPS[wizardStep + 1];
      setWizardStep(wizardStep + 1);
      setWizardInput(
        nextStep.key === 'interests'
          ? interestsText
          : nextStep.key === 'skills'
            ? skillsText
            : profile[nextStep.key] || ''
      );
    } else {
      setWizardOpen(false);
      setWizardStep(0);
      setWizardInput('');
      setProfileSavedMsg('Review your answers below, then click Save profile.');
    }
  };

  const startVoiceForWizard = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
      webkitSpeechRecognition?: new () => {
        lang: string;
        interimResults: boolean;
        onresult: ((ev: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
        onend: (() => void) | null;
        onerror: (() => void) | null;
        start: () => void;
      };
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setError('Speech recognition is unavailable in this browser. Type your answer instead.');
      return;
    }

    const langOpt = LANGUAGE_OPTIONS.find((l) => l.code === language) ?? LANGUAGE_OPTIONS[0];
    const rec = new Ctor();
    rec.lang = langOpt.speechCode;
    rec.interimResults = false;
    setIsListeningWizard(true);

    rec.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript || '';
      if (text) setWizardInput(text);
    };
    rec.onerror = () => setIsListeningWizard(false);
    rec.onend = () => setIsListeningWizard(false);
    rec.start();
  };

  const handleAddMemory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newContent.trim()) return;
    setError(null);
    try {
      const res = await fetch('/api/memories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: newCategory, content: newContent.trim(), source: 'manual' }),
      });
      const data = (await res.json()) as { memory?: MemoryItem; error?: string };
      if (!res.ok || !data.memory) throw new Error(data.error || 'Could not add memory.');
      setMemories((prev) => [data.memory!, ...prev]);
      setNewContent('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add memory.');
    }
  };

  const handleSaveEditMemory = async (id: string) => {
    if (!editContent.trim()) return;
    setError(null);
    try {
      const res = await fetch(`/api/memories/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ category: editCategory, content: editContent.trim() }),
      });
      const data = (await res.json()) as { memory?: MemoryItem; error?: string };
      if (!res.ok || !data.memory) throw new Error(data.error || 'Could not update memory.');
      setMemories((prev) => prev.map((m) => (m.id === id ? data.memory! : m)));
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update memory.');
    }
  };

  const handleDeleteMemory = async (id: string) => {
    setError(null);
    try {
      const res = await fetch(`/api/memories/${id}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete memory.');
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete memory.');
    }
  };

  const handleClearAllMemories = async () => {
    if (!window.confirm('Delete ALL saved memories? This cannot be undone.')) return;
    setError(null);
    try {
      const res = await fetch('/api/memories', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not clear memories.');
      setMemories([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear memories.');
    }
  };

  if (!user) {
    return (
      <div className="mx-auto flex w-full max-w-[680px] flex-1 flex-col justify-center py-8">
        <div className="glass-panel rounded-[26px] p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-violet-400/30 bg-violet-500/15">
            <Lock className="h-6 w-6 text-violet-300" />
          </div>
          <h1 className="mt-4 text-[24px] font-bold text-white">Sign in to manage Memory & Onboarding</h1>
          <p className="mx-auto mt-2 max-w-[460px] text-[14px] leading-relaxed text-ascend-muted">
            Your course, year, interests, skills, goals, and saved memories are private to your account.
            You can view, edit, or delete everything at any time.
          </p>
          <button
            type="button"
            onClick={onRequestSignIn}
            className="voice-orb-btn mt-6 inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-[14px] font-semibold text-white"
          >
            <span>Sign in or create account</span>
          </button>
        </div>
      </div>
    );
  }

  const filteredMemories =
    filterCategory === 'all'
      ? memories
      : memories.filter((m) => m.category === filterCategory);

  const currentWizard = ONBOARDING_STEPS[wizardStep];

  return (
    <div className="mx-auto flex w-full max-w-[860px] flex-1 flex-col gap-5 py-3">
      <div>
        <h1 className="text-[24px] font-bold text-white">Memory & Onboarding</h1>
        <p className="mt-1 text-[13.5px] text-ascend-muted">
          Ascend remembers your goals and background only with your control — edit or delete anything below.
        </p>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-2xl border border-rose-400/30 bg-rose-500/10 p-3.5 text-[13px] text-rose-200">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Onboarding & Student Profile */}
      <section className="glass-panel rounded-[24px] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <UserCheck className="h-5 w-5 text-sky-300" />
            <div>
              <h2 className="text-[17px] font-semibold text-white">Student Profile (Onboarding)</h2>
              <p className="text-[12.5px] text-ascend-muted">
                Review and edit your details anytime.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              setWizardStep(0);
              setWizardInput(profile.course || '');
              setWizardOpen((prev) => !prev);
            }}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] font-medium text-sky-200"
          >
            <Mic className="h-3.5 w-3.5" />
            <span>{wizardOpen ? 'Close guide' : 'Fill by voice or text'}</span>
          </button>
        </div>

        {wizardOpen && (
          <div className="mt-4 rounded-2xl border border-violet-400/30 bg-violet-500/10 p-4">
            <p className="text-[11.5px] font-medium uppercase tracking-wider text-violet-200">
              Step {wizardStep + 1} of {ONBOARDING_STEPS.length}
            </p>
            <p className="mt-1.5 text-[15px] font-medium text-white">{currentWizard.question}</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={wizardInput}
                onChange={(e) => setWizardInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') applyWizardStep();
                }}
                placeholder={currentWizard.placeholder}
                className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-[#121329]/80 px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
              />
              <button
                type="button"
                onClick={startVoiceForWizard}
                className={`glass-pill inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] ${
                  isListeningWizard ? 'border-cyan-400/50 text-cyan-200' : 'text-[#dce0f5]'
                }`}
              >
                <Mic className="h-4 w-4" />
                <span>{isListeningWizard ? 'Listening…' : 'Speak'}</span>
              </button>
              <button
                type="button"
                onClick={applyWizardStep}
                className="voice-orb-btn rounded-xl px-4 py-2 text-[13px] font-semibold text-white"
              >
                {wizardStep + 1 === ONBOARDING_STEPS.length ? 'Review answers' : 'Next'}
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSaveProfile} className="mt-5 grid grid-cols-1 gap-3.5 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Course</label>
            <input
              type="text"
              value={profile.course}
              onChange={(e) => setProfile((p) => ({ ...p, course: e.target.value }))}
              placeholder="e.g. B.Tech CSE"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Year</label>
            <input
              type="text"
              value={profile.year}
              onChange={(e) => setProfile((p) => ({ ...p, year: e.target.value }))}
              placeholder="e.g. 3rd year"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Interests (comma-separated)</label>
            <input
              type="text"
              value={interestsText}
              onChange={(e) => setInterestsText(e.target.value)}
              placeholder="AI, Web Dev, Data Science"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Skills (comma-separated)</label>
            <input
              type="text"
              value={skillsText}
              onChange={(e) => setSkillsText(e.target.value)}
              placeholder="Python, SQL, React"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1 block text-[12px] text-[#c8cde3]">Career goal</label>
            <input
              type="text"
              value={profile.goal}
              onChange={(e) => setProfile((p) => ({ ...p, goal: e.target.value }))}
              placeholder="e.g. Land a backend engineering internship next summer"
              className="w-full rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 sm:col-span-2">
            <span className="text-[12.5px] text-emerald-300">{profileSavedMsg}</span>
            <button
              type="submit"
              disabled={savingProfile}
              className="voice-orb-btn inline-flex items-center gap-2 rounded-full px-5 py-2 text-[13px] font-semibold text-white disabled:opacity-60"
            >
              <Save className="h-4 w-4" />
              <span>{savingProfile ? 'Saving…' : 'Save profile'}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Memory Manager */}
      <section className="glass-panel rounded-[24px] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Brain className="h-5 w-5 text-violet-300" />
            <div>
              <h2 className="text-[17px] font-semibold text-white">Saved Memories</h2>
              <p className="text-[12.5px] text-ascend-muted">
                {memories.length} {memories.length === 1 ? 'item' : 'items'} remembered by Ascend
              </p>
            </div>
          </div>

          {memories.length > 0 && (
            <button
              type="button"
              onClick={handleClearAllMemories}
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 bg-rose-500/10 px-3 py-1.5 text-[12px] font-medium text-rose-200 hover:bg-rose-500/20"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Delete all</span>
            </button>
          )}
        </div>

        {/* Add memory form */}
        <form onSubmit={handleAddMemory} className="mt-4 flex flex-wrap gap-2">
          <select
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as MemoryCategory)}
            aria-label="Memory category"
            className="rounded-xl border border-white/12 bg-[#14152b] px-3 py-2 text-[13px] text-white focus:border-violet-400/60 focus:outline-none"
          >
            <option value="goal">Goal</option>
            <option value="skill">Skill</option>
            <option value="preference">Preference</option>
            <option value="conversation">Conversation</option>
            <option value="result">Result</option>
          </select>
          <input
            type="text"
            value={newContent}
            onChange={(e) => setNewContent(e.target.value)}
            placeholder="Add something Ascend should remember…"
            className="min-w-[200px] flex-1 rounded-xl border border-white/12 bg-white/[0.045] px-3.5 py-2 text-[14px] text-white placeholder-[#7d84a6] focus:border-violet-400/60 focus:outline-none"
          />
          <button
            type="submit"
            disabled={!newContent.trim()}
            className="glass-pill inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] font-medium text-white disabled:opacity-40"
          >
            <Plus className="h-4 w-4 text-sky-300" />
            <span>Add</span>
          </button>
        </form>

        {/* Filter pills */}
        <div className="mt-4 flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setFilterCategory(c.id)}
              className={`rounded-full px-3 py-1 text-[12px] font-medium transition ${
                filterCategory === c.id
                  ? 'bg-violet-500/35 text-white border border-violet-400/40'
                  : 'bg-white/[0.04] text-ascend-muted border border-white/10 hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        {/* Memory list */}
        <div className="mt-4 space-y-2.5">
          {filteredMemories.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-white/12 p-5 text-center text-[13px] text-ascend-dim">
              No saved memories in this category yet.
            </p>
          ) : (
            filteredMemories.map((m) => (
              <div
                key={m.id}
                className="flex flex-col gap-2 rounded-2xl border border-white/[0.09] bg-white/[0.04] p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                {editingId === m.id ? (
                  <div className="flex flex-1 flex-wrap items-center gap-2">
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as MemoryCategory)}
                      className="rounded-lg border border-white/15 bg-[#14152b] px-2.5 py-1.5 text-[12px] text-white"
                    >
                      <option value="goal">Goal</option>
                      <option value="skill">Skill</option>
                      <option value="preference">Preference</option>
                      <option value="conversation">Conversation</option>
                      <option value="result">Result</option>
                    </select>
                    <input
                      type="text"
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="min-w-[180px] flex-1 rounded-lg border border-white/15 bg-[#14152b] px-3 py-1.5 text-[13.5px] text-white focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => void handleSaveEditMemory(m.id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/25 px-3 py-1.5 text-[12px] text-emerald-200 hover:bg-emerald-500/35"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>Save</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="rounded-lg px-2.5 py-1.5 text-[12px] text-ascend-muted hover:text-white"
                    >
                      Cancel
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="min-w-0 flex-1">
                      <span className="inline-block rounded-full border border-violet-400/25 bg-violet-500/15 px-2 py-0.5 text-[10.5px] font-medium capitalize text-violet-200">
                        {m.category}
                      </span>
                      <p className="mt-1.5 text-[14px] text-[#e8ebfb]">{m.content}</p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(m.id);
                          setEditContent(m.content);
                          setEditCategory(m.category);
                        }}
                        aria-label="Edit memory"
                        className="rounded-lg p-2 text-ascend-muted hover:bg-white/10 hover:text-white"
                      >
                        <Edit3 className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMemory(m.id)}
                        aria-label="Delete memory"
                        className="rounded-lg p-2 text-ascend-muted hover:bg-rose-500/15 hover:text-rose-200"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
};
