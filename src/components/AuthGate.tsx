import { useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, KeyRound, Lock, ShieldAlert, ShieldCheck, UserCheck } from 'lucide-react';
import { apiRequest, setAuthToken } from '../api.ts';
import { isEnglishFullName, type AuthUser } from '../types.ts';
import { GOV_EMBLEM_SRC } from './Header.tsx';

interface AuthGateProps {
  onSuccess: (user: AuthUser) => void;
  onBackHome: () => void;
}

export function AuthGate({ onSuccess, onBackHome }: AuthGateProps) {
  const [tab, setTab] = useState<'login' | 'first_entry' | 'activate'>('login');
  const [needsSetup, setNeedsSetup] = useState(false);
  const [checkingStatus, setCheckingStatus] = useState(true);

  const [loginForm, setLoginForm] = useState({ game_id: '', password: '' });
  const [firstEntryForm, setFirstEntryForm] = useState({
    full_name: '',
    game_id: '',
    password: '',
    confirm_password: '',
  });
  const [activateForm, setActivateForm] = useState({
    game_id: '',
    activation_code: '',
    password: '',
    confirm_password: '',
  });
  const [setupForm, setSetupForm] = useState({
    game_id: '',
    full_name: 'Nasser NasFar',
    title: 'وسيط المملكة — رئيس مؤسسة وسيط المملكة',
    password: '',
    confirm_password: '',
  });

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    apiRequest<{ needsFirstRunSetup: boolean }>('/api/auth/bootstrap-status')
      .then((res) => setNeedsSetup(res.needsFirstRunSetup))
      .catch(() => {})
      .finally(() => setCheckingStatus(false));
  }, []);

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(loginForm),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'فشل تسجيل الدخول.';
      if (msg.includes('أول دخول للموظف')) {
        setTab('first_entry');
        setFirstEntryForm((prev) => ({
          ...prev,
          game_id: loginForm.game_id,
          password: loginForm.password,
          confirm_password: loginForm.password,
        }));
      }
      setError(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleFirstEntry = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isEnglishFullName(firstEntryForm.full_name)) {
      setError('يجب كتابة الاسم بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    if (firstEntryForm.password !== firstEntryForm.confirm_password) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/first-entry', {
        method: 'POST',
        body: JSON.stringify({
          full_name: firstEntryForm.full_name,
          game_id: firstEntryForm.game_id,
          password: firstEntryForm.password,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إتمام الدخول الأول.');
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (activateForm.password !== activateForm.confirm_password) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/activate', {
        method: 'POST',
        body: JSON.stringify({
          game_id: activateForm.game_id,
          activation_code: activateForm.activation_code,
          password: activateForm.password,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تفعيل الحساب.');
    } finally {
      setLoading(false);
    }
  };

  const handleBootstrap = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isEnglishFullName(setupForm.full_name)) {
      setError('يجب كتابة الاسم بالإنجليزية بصيغة FirstName LastName مثال: Nasser NasFar');
      return;
    }
    if (setupForm.password !== setupForm.confirm_password) {
      setError('كلمتا المرور غير متطابقتين.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        body: JSON.stringify({
          game_id: setupForm.game_id,
          full_name: setupForm.full_name,
          title: setupForm.title,
          password: setupForm.password,
        }),
      });
      setAuthToken(res.token);
      onSuccess(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر إنشاء الحساب الأولي.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-65px)] bg-[#060508] flex items-center justify-center px-6 py-12">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 rounded-2xl border border-[#6D28D9]/40 bg-[#120D1A] overflow-hidden">
        {/* Right Column: Official Identity & Whitelist Notice */}
        <div className="lg:col-span-5 bg-[#0B0810] border-b lg:border-b-0 lg:border-l border-[#2D1F45] p-8 flex flex-col justify-between gap-8">
          <div className="space-y-5">
            <img
              src={GOV_EMBLEM_SRC}
              alt="شعار منظمة الحكومة RP GRAND KSA1"
              className="h-16 w-16 object-contain bg-transparent"
            />
            <div className="space-y-2">
              <p className="text-xs font-semibold text-[#D4AF37]">بوابة الدخول الحكومي الموحد</p>
              <h1 className="font-display text-2xl font-bold text-[#E2C26D] leading-snug">
                منظومة النفاذ الوطني والحكومي
              </h1>
              <p className="text-xs text-neutral-400 leading-relaxed">
                بوابة الدخول الآمن للوزراء، موظفي الحكومة، المتدربين، والتجار المعتمدين في حكومة RP GRAND KSA1.
              </p>
            </div>

            <div className="rounded-lg border border-[#6D28D9]/40 bg-[#1A1128]/70 p-3.5 space-y-1 text-xs">
              <p className="font-semibold text-[#D4AF37]">قائد منظمة الحكومة</p>
              <p className="font-display font-bold text-neutral-100">جلالة الملك Moutaki TOPO</p>
              <p className="text-[11px] text-neutral-400">ملك الدولة — الديوان الملكي</p>
            </div>

            <div className="space-y-3 pt-4 border-t border-[#2D1F45] text-xs text-neutral-300">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <span>الدخول حصراً برقم الهوية داخل اللعبة (Game ID) وكلمة المرور المعتمدة.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <KeyRound className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <span>
                  نظام تسجيل مغلق (Whitelist): التفعيل يتم برمز الاستخدام الواحد الصادر عن وزارة التشغيل.
                </span>
              </div>
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-[#D4AF37] shrink-0 mt-0.5" />
                <span>
                  حماية الدخول: يُقفل الحساب تلقائياً عند تجاوز 3 محاولات دخول خاطئة متتالية.
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-2 text-xs font-medium text-neutral-400 hover:text-[#E2C26D] transition-colors cursor-pointer w-fit"
          >
            <ArrowRight className="h-4 w-4" />
            <span>العودة إلى البوابة العامة للمواطنين</span>
          </button>
        </div>

        {/* Left Column: Auth / Whitelist / First-Run Setup Form */}
        <div className="lg:col-span-7 p-8 sm:p-10">
          {checkingStatus ? (
            <div className="py-16 text-center text-sm text-neutral-400">جاري التحقق من جاهزية البوابة...</div>
          ) : needsSetup ? (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div className="pb-4 border-b border-[#2D1F45]">
                <p className="text-xs font-semibold text-[#D4AF37] mb-1">الإعداد التأسيسي الأول</p>
                <h2 className="font-display text-xl font-bold text-[#E2C26D]">
                  تأسيس حساب القيادة العليا للحكومة
                </h2>
                <p className="text-xs text-neutral-400 mt-1">
                  يُنشئ هذا النموذج حساب المسؤول الأعلى للنظام لأول مرة ثم يُغلق تلقائياً للأبد. يجب كتابة الاسم بالإنجليزية بصيغة FirstName LastName.
                </p>
              </div>

              {error && (
                <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                  {error}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">رقم الهوية (Game ID)</label>
                  <input
                    type="text"
                    required
                    placeholder="أدخل رقم Game ID الخاص بك"
                    value={setupForm.game_id}
                    onChange={(e) => setSetupForm({ ...setupForm, game_id: e.target.value })}
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">
                    الاسم داخل اللعبة (بالإنجليزية فقط)
                  </label>
                  <input
                    type="text"
                    required
                    dir="ltr"
                    placeholder="Nasser NasFar"
                    value={setupForm.full_name}
                    onChange={(e) => setSetupForm({ ...setupForm, full_name: e.target.value })}
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-neutral-300 mb-1">المنصب القيادي</label>
                <input
                  type="text"
                  required
                  value={setupForm.title}
                  onChange={(e) => setSetupForm({ ...setupForm, title: e.target.value })}
                  className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">كلمة المرور (6 أحرف فأكثر)</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={setupForm.password}
                    onChange={(e) => setSetupForm({ ...setupForm, password: e.target.value })}
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-neutral-300 mb-1">تأكيد كلمة المرور</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={setupForm.confirm_password}
                    onChange={(e) => setSetupForm({ ...setupForm, confirm_password: e.target.value })}
                    className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
              >
                {loading ? 'جاري التأسيس...' : 'اعتماد الحساب الأولي والدخول'}
              </button>
            </form>
          ) : (
            <div>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-lg bg-[#060508] border border-[#2D1F45] mb-6">
                <button
                  type="button"
                  onClick={() => {
                    setTab('login');
                    setError('');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    tab === 'login'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  تسجيل الدخول
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('first_entry');
                    setError('');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    tab === 'first_entry'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  أول دخول للموظف
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setTab('activate');
                    setError('');
                  }}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                    tab === 'activate'
                      ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                      : 'text-neutral-300 hover:text-neutral-100'
                  }`}
                >
                  تفعيل (Whitelist)
                </button>
              </div>

              {error && (
                <div className="mb-4 rounded-lg border border-red-500/30 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300">
                  {error}
                </div>
              )}

              {tab === 'login' ? (
                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs text-neutral-300 mb-1.5">
                      رقم الهوية داخل اللعبة (Game ID)
                    </label>
                    <input
                      type="text"
                      required
                      value={loginForm.game_id}
                      onChange={(e) => setLoginForm({ ...loginForm, game_id: e.target.value })}
                      placeholder="أدخل رقم الهوية الخاص بك"
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3.5 py-2.5 text-sm font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-neutral-300 mb-1.5">كلمة المرور</label>
                    <input
                      type="password"
                      required
                      value={loginForm.password}
                      onChange={(e) => setLoginForm({ ...loginForm, password: e.target.value })}
                      placeholder="••••••••"
                      className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3.5 py-2.5 text-sm text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 w-full py-3 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <Lock className="h-4 w-4 text-[#E2C26D]" />
                    <span>{loading ? 'جاري التحقق...' : 'دخول آمن إلى المنصة'}</span>
                  </button>
                </form>
              ) : tab === 'first_entry' ? (
                <form onSubmit={handleFirstEntry} className="space-y-4">
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    لأول دخول للموظف أو المسؤول داخل الحكومة: أدخل اسمك بالإنجليزية بصيغة{' '}
                    <span dir="ltr" className="text-[#D4AF37] font-mono">
                      FirstName LastName
                    </span>{' '}
                    ورقم <span className="font-mono">Game ID</span> الخاص بك وكلمة مرور الحساب. إذا كنت
                    معيناً مسبقاً من القيادة العليا ستدخل مباشرة لبوابتك، وإلا ستختار وزارتك للتحقق.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">
                        الاسم الكامل (بالإنجليزية فقط)
                      </label>
                      <input
                        type="text"
                        required
                        dir="ltr"
                        placeholder="FirstName LastName"
                        value={firstEntryForm.full_name}
                        onChange={(e) =>
                          setFirstEntryForm({ ...firstEntryForm, full_name: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">
                        رقم الهوية داخل اللعبة (Game ID)
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Game ID"
                        value={firstEntryForm.game_id}
                        onChange={(e) =>
                          setFirstEntryForm({ ...firstEntryForm, game_id: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">كلمة المرور (6 أحرف فأكثر)</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={firstEntryForm.password}
                        onChange={(e) =>
                          setFirstEntryForm({ ...firstEntryForm, password: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">تأكيد كلمة المرور</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={firstEntryForm.confirm_password}
                        onChange={(e) =>
                          setFirstEntryForm({ ...firstEntryForm, confirm_password: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 w-full py-3 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4 text-[#E2C26D]" />
                    <span>{loading ? 'جاري التحقق والدخول...' : 'إتمام الدخول الأول'}</span>
                  </button>
                </form>
              ) : (
                <form onSubmit={handleActivate} className="space-y-4">
                  <p className="text-xs text-neutral-400 leading-relaxed">
                    أدخل رقم الهوية المسجل لدى وزارة التشغيل ورمز التفعيل ذو الاستخدام الواحد لتعيين كلمة مرورك والدخول إلى بوابتك.
                  </p>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">رقم الهوية (Game ID)</label>
                      <input
                        type="text"
                        required
                        value={activateForm.game_id}
                        onChange={(e) =>
                          setActivateForm({ ...activateForm, game_id: e.target.value })
                        }
                        placeholder="رقم الهوية"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs font-mono text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">رمز التفعيل</label>
                      <input
                        type="text"
                        required
                        value={activateForm.activation_code}
                        onChange={(e) =>
                          setActivateForm({ ...activateForm, activation_code: e.target.value })
                        }
                        placeholder="KSA1-XXXX-XXXX"
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs font-mono uppercase text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">كلمة المرور الجديدة</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={activateForm.password}
                        onChange={(e) =>
                          setActivateForm({ ...activateForm, password: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-neutral-300 mb-1">تأكيد كلمة المرور</label>
                      <input
                        type="password"
                        required
                        minLength={6}
                        value={activateForm.confirm_password}
                        onChange={(e) =>
                          setActivateForm({ ...activateForm, confirm_password: e.target.value })
                        }
                        className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2.5 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 w-full py-3 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <UserCheck className="h-4 w-4 text-[#E2C26D]" />
                    <span>{loading ? 'جاري التفعيل...' : 'تفعيل الحساب والدخول'}</span>
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
