import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock, FileCheck2, Play, Send } from 'lucide-react';
import { apiRequest } from '../api.ts';
import { type ExamInfo, type ExamQuestion, type ExamSubmission, formatDateAr } from '../types.ts';

interface TraineeExamViewProps {
  onRefreshNotifications: () => void;
}

const SUB_STATUS_LABELS: Record<ExamSubmission['status'], string> = {
  pending: 'قيد المراجعة لدى الوزير',
  approved: 'مقبول — تم التعيين',
  rejected: 'مرفوض',
};

export function TraineeExamView({ onRefreshNotifications }: TraineeExamViewProps) {
  const [exams, setExams] = useState<ExamInfo[]>([]);
  const [submissions, setSubmissions] = useState<ExamSubmission[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Active exam session state
  const [activeExam, setActiveExam] = useState<ExamInfo | null>(null);
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<number, 'A' | 'B' | 'C' | 'D'>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<ExamSubmission | null>(null);

  const submittedRef = useRef(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ exams: ExamInfo[]; mySubmissions: ExamSubmission[] }>(
        '/api/exams/available'
      );
      setExams(res.exams);
      setSubmissions(res.mySubmissions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل الاختبارات.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const submitExam = useCallback(async () => {
    if (!activeExam || submittedRef.current) return;
    submittedRef.current = true;
    setSubmitting(true);
    setError('');
    try {
      const res = await apiRequest<{ submission: ExamSubmission }>(
        `/api/exams/${activeExam.id}/submit`,
        {
          method: 'POST',
          body: JSON.stringify({ answers }),
        }
      );
      setLastResult(res.submission);
      setActiveExam(null);
      setQuestions([]);
      await loadData();
      onRefreshNotifications();
    } catch (err) {
      submittedRef.current = false;
      setError(err instanceof Error ? err.message : 'تعذر إرسال الإجابات.');
    } finally {
      setSubmitting(false);
    }
  }, [activeExam, answers, loadData, onRefreshNotifications]);

  useEffect(() => {
    if (!activeExam) return;
    if (secondsLeft <= 0) {
      submitExam();
      return;
    }
    const timer = setInterval(() => {
      setSecondsLeft((prev) => prev - 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [activeExam, secondsLeft, submitExam]);

  const startExam = async (examId: number) => {
    setError('');
    setLastResult(null);
    submittedRef.current = false;
    try {
      const res = await apiRequest<{ exam: ExamInfo; questions: ExamQuestion[] }>(
        `/api/exams/${examId}/start`
      );
      if (res.questions.length === 0) {
        setError('لم يقم الوزير بإضافة أسئلة لهذا الاختبار بعد.');
        return;
      }
      setActiveExam(res.exam);
      setQuestions(res.questions);
      setAnswers({});
      setSecondsLeft(res.exam.duration_minutes * 60);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر بدء الاختبار.');
    }
  };

  const formatTimer = (sec: number) => {
    const m = Math.floor(Math.max(0, sec) / 60);
    const s = Math.max(0, sec) % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-neutral-400">جاري تحميل منصة الاختبارات...</div>;
  }

  // Active Timed Exam Screen
  if (activeExam) {
    const answeredCount = Object.keys(answers).length;
    return (
      <div className="space-y-6">
        <div className="sticky top-0 z-20 rounded-xl border border-[#D4AF37]/45 bg-[#120D1A] p-5 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#D4AF37] font-semibold">{activeExam.ministry_name}</p>
            <h2 className="font-display text-lg font-bold text-neutral-50">{activeExam.title}</h2>
          </div>

          <div className="flex items-center gap-6">
            <div className="text-xs text-neutral-300">
              الأسئلة المجابة:{' '}
              <span className="font-mono tabular-nums font-bold text-neutral-50">
                {answeredCount} / {questions.length}
              </span>
            </div>
            <div
              className={`flex items-center gap-2 rounded-lg border px-3.5 py-2 font-mono tabular-nums text-sm font-bold ${
                secondsLeft <= 60
                  ? 'border-red-500/50 bg-red-950/40 text-red-300'
                  : 'border-[#D4AF37]/40 bg-[#060508] text-[#D4AF37]'
              }`}
            >
              <Clock className="h-4 w-4" />
              <span>{formatTimer(secondsLeft)}</span>
            </div>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="space-y-5">
          {questions.map((q, idx) => (
            <div
              key={q.id}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
            >
              <div className="flex items-start justify-between gap-4">
                <h3 className="font-display text-base font-bold text-neutral-50">
                  {idx + 1}. {q.question_text}
                </h3>
                <span className="text-xs font-mono tabular-nums text-neutral-400 shrink-0">
                  {q.points} نقطة
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(
                  [
                    ['A', q.option_a],
                    ['B', q.option_b],
                    ['C', q.option_c],
                    ['D', q.option_d],
                  ] as const
                ).map(([optKey, optText]) => {
                  const selected = answers[q.id] === optKey;
                  return (
                    <button
                      key={optKey}
                      type="button"
                      onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optKey }))}
                      className={`flex items-center gap-3 rounded-lg border p-3.5 text-right text-xs transition-colors cursor-pointer ${
                        selected
                          ? 'border-[#D4AF37] bg-[#6D28D9]/25 text-neutral-50 font-semibold'
                          : 'border-[#2D1F45] bg-[#060508] text-neutral-300 hover:border-[#6D28D9]/60'
                      }`}
                    >
                      <span
                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded font-mono text-xs font-bold ${
                          selected
                            ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/50'
                            : 'bg-[#1A1128] text-neutral-300'
                        }`}
                      >
                        {optKey}
                      </span>
                      <span>{optText}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-between gap-4 pt-2">
          <button
            type="button"
            onClick={() => {
              setActiveExam(null);
              setQuestions([]);
            }}
            className="px-4 py-2.5 text-xs font-medium text-neutral-300 border border-[#2D1F45] rounded-lg hover:bg-[#1A1128] cursor-pointer"
          >
            إلغاء والعودة
          </button>

          <button
            type="button"
            onClick={submitExam}
            disabled={submitting}
            className="inline-flex items-center gap-2 px-6 py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
          >
            <Send className="h-4 w-4" />
            <span>{submitting ? 'جاري تسليم الإجابات...' : 'إنهاء وتسليم الاختبار'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h2 className="font-display text-xl font-bold text-neutral-50">
          اختبارات القبول في الوزارات والمؤسسات
        </h2>
        <p className="text-xs text-neutral-400 mt-1">
          اختر الجهة الحكومية التي ترغب بالانتماء إليها وأدِّ الاختبار الإلكتروني الخاص بها ليُرفع
          تلقائياً إلى معالي الوزير المختص.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/30 bg-red-950/30 px-4 py-3 text-xs text-red-300">
          {error}
        </div>
      )}

      {lastResult && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/25 p-5 flex items-start gap-3">
          <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0 mt-0.5" />
          <div className="space-y-1 text-xs">
            <p className="font-bold text-emerald-300 text-sm">
              تم تسليم اختبارك وحساب النتيجة تلقائياً: {lastResult.score_percent}%
            </p>
            <p className="text-neutral-300">
              حصلت على {lastResult.earned_points} من أصل {lastResult.total_points} نقطة. ملفك الآن
              بانتظار مراجعة واعتماد الوزير.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {exams.map((ex) => {
          const alreadyPending = submissions.some(
            (s) => s.exam_id === ex.id && s.status === 'pending'
          );
          return (
            <div
              key={ex.id}
              className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 flex flex-col justify-between gap-4"
            >
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs text-neutral-400">
                  <span className="text-[#D4AF37] font-semibold">{ex.ministry_name}</span>
                  <span className="font-mono tabular-nums">
                    {ex.duration_minutes} د · {ex.question_count ?? 0} أسئلة
                  </span>
                </div>
                <h3 className="font-display text-base font-bold text-neutral-50">{ex.title}</h3>
                <p className="text-xs text-neutral-400 leading-relaxed">{ex.description}</p>
              </div>

              <div className="pt-3 border-t border-[#2D1F45] flex items-center justify-between gap-3">
                <span className="text-xs text-neutral-400 font-mono tabular-nums">
                  درجة الاجتياز: {ex.passing_score}%
                </span>
                {alreadyPending ? (
                  <span className="text-xs font-semibold text-amber-300">
                    تم التقديم — قيد المراجعة
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => startExam(ex.id)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    <span>بدء الاختبار</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Previous Submissions */}
      <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4">
        <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
          <FileCheck2 className="h-4 w-4 text-[#D4AF37]" />
          <h3 className="font-display text-base font-bold text-neutral-50">سجل اختباراتك ونتائجك</h3>
        </div>

        {submissions.length === 0 ? (
          <p className="text-xs text-neutral-400">لم تتقدم لأي اختبار وزاري حتى الآن.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-[#2D1F45] text-neutral-400">
                  <th className="py-2.5 pl-4 font-medium">الجهة / الاختبار</th>
                  <th className="py-2.5 px-4 font-medium">النتيجة</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                  <th className="py-2.5 px-4 font-medium">تاريخ التقديم</th>
                  <th className="py-2.5 pr-4 font-medium">ملاحظة الوزير</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#2D1F45]/70">
                {submissions.map((s) => (
                  <tr key={s.id} className="hover:bg-[#1A1128]/50">
                    <td className="py-3 pl-4 font-medium text-neutral-100">
                      {s.ministry_name}
                      <div className="text-[11px] text-neutral-400">{s.exam_title}</div>
                    </td>
                    <td className="py-3 px-4 font-mono tabular-nums text-[#D4AF37] font-bold">
                      {s.score_percent}% ({s.earned_points}/{s.total_points})
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          s.status === 'approved'
                            ? 'text-emerald-300 font-semibold'
                            : s.status === 'rejected'
                            ? 'text-red-300 font-semibold'
                            : 'text-amber-300 font-semibold'
                        }
                      >
                        {SUB_STATUS_LABELS[s.status]}
                      </span>
                    </td>
                    <td className="py-3 px-4 tabular-nums text-neutral-400">
                      {formatDateAr(s.submitted_at)}
                    </td>
                    <td className="py-3 pr-4 text-neutral-300">{s.reviewer_note || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
