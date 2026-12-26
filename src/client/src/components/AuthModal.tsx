import React, { useState } from 'react';
import { Moon, ShieldCheck, Sparkles, Sun, X } from 'lucide-react';
import { ALLERGEN_VALUES, CITIES, DIET_VALUES, type UserProfile } from '../../../shared/types';
import { api } from '../api';

interface AuthScreenProps {
  onAuthenticated: (token: string, user: UserProfile) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onAuthenticated,
  theme,
  onToggleTheme,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [city, setCity] = useState<string>('Bengaluru');
  const [diet, setDiet] = useState<string>('veg');
  const [allergens, setAllergens] = useState<string[]>([]);
  const [budget, setBudget] = useState<number>(500);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const toggleAllergen = (a: string) =>
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email, password);
        onAuthenticated(res.token, res.user);
      } else {
        const res = await api.signup({
          email,
          password,
          name,
          city,
          diet,
          allergens,
          default_budget: budget,
        });
        onAuthenticated(res.token, res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDemo = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.login('demo@twiggy.in', 'demo1234');
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleFreshEval = async () => {
    setError('');
    setLoading(true);
    try {
      const res = await api.createEvalToken({
        diet,
        allergens,
        city,
        budget,
        name: `Test User (${diet})`,
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create test profile');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 bg-[radial-gradient(ellipse_at_top,_rgba(249,115,22,0.14),_transparent_58%),#f8f7f4] dark:bg-[radial-gradient(ellipse_at_top,_rgba(249,115,22,0.16),_transparent_55%),#0c0d10] transition-colors">
      <button
        type="button"
        onClick={onToggleTheme}
        className="absolute top-4 right-4 inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 shadow-sm hover:bg-zinc-50 dark:border-white/10 dark:bg-white/5 dark:text-zinc-200 dark:hover:bg-white/10 transition"
        title="Switch light / dark theme"
      >
        {theme === 'dark' ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-zinc-600" />}
        {theme === 'dark' ? 'Light' : 'Dark'}
      </button>

      <div className="w-full max-w-md rounded-3xl border border-zinc-200/80 bg-white/95 dark:border-white/10 dark:bg-[#12141a]/95 backdrop-blur-xl p-7 shadow-xl shadow-zinc-200/60 dark:shadow-2xl dark:shadow-black/50">
        <div className="flex items-center gap-3 mb-6">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 flex items-center justify-center shadow-lg shadow-orange-500/25">
            <Sparkles className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="font-display text-2xl font-extrabold text-zinc-900 dark:text-white tracking-tight">
              Twiggy Genie
            </h1>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">Safe AI food ordering · Powered by MCP</p>
          </div>
        </div>

        {/* One-click Demo */}
        <button
          type="button"
          onClick={handleDemo}
          disabled={loading}
          className="w-full mb-4 rounded-xl bg-gradient-to-r from-orange-500 to-amber-500 px-4 py-2.5 text-sm font-semibold text-white hover:brightness-105 transition shadow-lg shadow-orange-500/20 disabled:opacity-60"
        >
          Instant Demo Login (Veg · No Peanut · Bengaluru)
        </button>

        <div className="flex rounded-xl bg-zinc-100 dark:bg-white/[0.04] p-1 mb-5">
          <button
            type="button"
            onClick={() => setMode('login')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === 'login'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/10 dark:text-white dark:shadow-none'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('signup')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition ${
              mode === 'signup'
                ? 'bg-white text-zinc-900 shadow-sm dark:bg-white/10 dark:text-white dark:shadow-none'
                : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          {mode === 'signup' && (
            <input
              type="text"
              required
              placeholder="Full name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:border-orange-500 focus:bg-white dark:focus:bg-black/40 focus:outline-none"
            />
          )}
          <input
            type="email"
            required
            placeholder="Email address"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:border-orange-500 focus:bg-white dark:focus:bg-black/40 focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={mode === 'signup' ? 6 : 1}
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3.5 py-2.5 text-sm text-zinc-900 dark:text-white placeholder-zinc-400 dark:placeholder-zinc-500 focus:border-orange-500 focus:bg-white dark:focus:bg-black/40 focus:outline-none"
          />

          {mode === 'signup' && (
            <div className="space-y-3 pt-1">
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">City</label>
                  <select
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-[#0e1015] px-3 py-2 text-xs text-zinc-900 dark:text-white focus:border-orange-500 focus:outline-none"
                  >
                    {CITIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Diet</label>
                  <select
                    value={diet}
                    onChange={(e) => setDiet(e.target.value)}
                    className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-[#0e1015] px-3 py-2 text-xs text-zinc-900 dark:text-white focus:border-orange-500 focus:outline-none"
                  >
                    {DIET_VALUES.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1.5">
                  Allergens (hard-blocked in code)
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGEN_VALUES.map((a) => {
                    const active = allergens.includes(a);
                    return (
                      <button
                        type="button"
                        key={a}
                        onClick={() => toggleAllergen(a)}
                        className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition ${
                          active
                            ? 'bg-rose-100 border-rose-300 text-rose-800 dark:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-200'
                            : 'bg-zinc-50 border-zinc-200 text-zinc-600 hover:text-zinc-900 dark:bg-white/[0.03] dark:border-white/10 dark:text-zinc-400 dark:hover:text-zinc-200'
                        }`}
                      >
                        {a.replace('_', ' ')}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
                  Default budget (₹)
                </label>
                <input
                  type="number"
                  min={100}
                  max={50000}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value) || 500)}
                  className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3 py-2 text-xs text-zinc-900 dark:text-white focus:border-orange-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-200">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl border border-zinc-200 bg-zinc-900 text-white hover:bg-zinc-800 dark:border-white/10 dark:bg-white/10 dark:hover:bg-white/15 px-4 py-2.5 text-sm font-semibold transition disabled:opacity-60"
          >
            {loading ? 'Please wait...' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <div className="mt-5 pt-4 border-t border-zinc-200 dark:border-white/8 flex items-center justify-between text-[11px] text-zinc-500">
          <span className="inline-flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            Zero-trust MCP guardrails
          </span>
          <button
            type="button"
            onClick={handleFreshEval}
            disabled={loading}
            className="text-orange-600 hover:text-orange-500 dark:text-orange-400 dark:hover:text-orange-300 font-medium"
          >
            Fresh Eval Token →
          </button>
        </div>
      </div>
    </div>
  );
};

interface ProfileModalProps {
  user: UserProfile;
  onClose: () => void;
  onUpdated: (user: UserProfile) => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({ user, onClose, onUpdated }) => {
  const [city, setCity] = useState(user.city);
  const [address, setAddress] = useState(user.address);
  const [diet, setDiet] = useState(user.diet);
  const [allergens, setAllergens] = useState<string[]>(user.allergens);
  const [budget, setBudget] = useState(user.default_budget);
  const [saving, setSaving] = useState(false);

  const toggleAllergen = (a: string) =>
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateProfile({
        city,
        address,
        diet: diet as UserProfile['diet'],
        allergens,
        default_budget: budget,
      });
      onUpdated(res.user);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 dark:bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white dark:border-white/10 dark:bg-[#14161d] p-5 shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-lg font-bold text-zinc-900 dark:text-white">Safety & Delivery Profile</h2>
          <button type="button" onClick={onClose} className="text-zinc-400 hover:text-zinc-700 dark:hover:text-white">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3.5">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">City</label>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3 py-2 text-xs text-zinc-900 dark:text-white"
              >
                {CITIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Diet</label>
              <select
                value={diet}
                onChange={(e) => setDiet(e.target.value as UserProfile['diet'])}
                className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3 py-2 text-xs text-zinc-900 dark:text-white"
              >
                {DIET_VALUES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">Delivery Address</label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3 py-2 text-xs text-zinc-900 dark:text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1.5">
              Blocked Allergens
            </label>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGEN_VALUES.map((a) => {
                const active = allergens.includes(a);
                return (
                  <button
                    type="button"
                    key={a}
                    onClick={() => toggleAllergen(a)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium border transition ${
                      active
                        ? 'bg-rose-100 border-rose-300 text-rose-800 dark:bg-rose-500/20 dark:border-rose-500/40 dark:text-rose-200'
                        : 'bg-zinc-50 border-zinc-200 text-zinc-600 dark:bg-white/[0.03] dark:border-white/10 dark:text-zinc-400'
                    }`}
                  >
                    {a.replace('_', ' ')}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase tracking-wider text-zinc-500 mb-1">
              Default Budget (₹)
            </label>
            <input
              type="number"
              min={50}
              max={100000}
              value={budget}
              onChange={(e) => setBudget(Number(e.target.value) || 500)}
              className="w-full rounded-xl border border-zinc-200 bg-zinc-50 dark:border-white/10 dark:bg-black/30 px-3 py-2 text-xs text-zinc-900 dark:text-white"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl px-4 py-2 text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-xl bg-orange-500 px-4 py-2 text-xs font-semibold text-white hover:bg-orange-400 disabled:opacity-60"
            >
              {saving ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
