import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, Check, Plus, ShoppingBag, Store, Tag, X } from 'lucide-react';
import { apiRequest } from '../api.ts';
import {
  type AuthUser,
  type MarketCategory,
  type MarketNewsItem,
  type MarketProduct,
  type MarketRequest,
  type MerchantProfile,
  formatDateAr,
} from '../types.ts';
import { ExportMenu } from './ExportMenu.tsx';

interface MarketSpaceProps {
  authUser: AuthUser | null;
}

const MERCHANT_STATUS_LABELS: Record<MerchantProfile['status'], string> = {
  pending: 'قيد المراجعة',
  approved: 'معتمد وملتزم',
  warned: 'تنبيه / إنذار سعري',
  suspended: 'موقوف مؤقتاً (3 مخالفات)',
};

export function MarketSpace({ authUser }: MarketSpaceProps) {
  const [categories, setCategories] = useState<MarketCategory[]>([]);
  const [products, setProducts] = useState<MarketProduct[]>([]);
  const [merchants, setMerchants] = useState<MerchantProfile[]>([]);
  const [news, setNews] = useState<MarketNewsItem[]>([]);
  const [priceDate, setPriceDate] = useState<string>('');
  const [adminRequests, setAdminRequests] = useState<MarketRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'prices' | 'merchants' | 'requests' | 'news' | 'finance'>('prices');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState<string>('الكل');

  const [reqForm, setReqForm] = useState({
    request_kind: 'store_registration' as MarketRequest['request_kind'],
    requester_name: authUser?.full_name || '',
    requester_game_id: authUser?.game_id || '',
    store_name: '',
    product_name: '',
    proposed_price: '',
    details: '',
  });
  const [reqNotice, setReqNotice] = useState('');
  const [reqError, setReqError] = useState('');

  // Finance / Super Admin forms
  const [newCat, setNewCat] = useState({ name: '', max_margin_percent: 25 });
  const [newProd, setNewProd] = useState({
    category_id: '',
    name: '',
    supplier_buy_price: 100,
    min_sell_price: 110,
    max_sell_price: 125,
    reference_price: 118,
    current_avg_sell_price: 118,
  });
  const [newsForm, setNewsForm] = useState({
    kind: 'merchant_offer' as 'merchant_offer' | 'gov_decision',
    title: '',
    content: '',
  });

  const isFinanceAdmin =
    authUser?.role === 'supreme_admin' ||
    (authUser?.role === 'minister' && authUser?.ministry_slug === 'ministry-finance');

  const loadMarket = useCallback(async () => {
    setLoading(true);
    try {
      const pub = await apiRequest<{
        categories: MarketCategory[];
        products: MarketProduct[];
        merchants: MerchantProfile[];
        news: MarketNewsItem[];
        priceDate?: string;
      }>('/api/public/market');
      setCategories(pub.categories);
      setProducts(pub.products);
      setMerchants(pub.merchants);
      setNews(pub.news);
      setPriceDate(pub.priceDate || new Date().toISOString().slice(0, 10));

      if (isFinanceAdmin) {
        const adm = await apiRequest<{ requests: MarketRequest[] }>('/api/market/admin');
        setAdminRequests(adm.requests);
      }
    } finally {
      setLoading(false);
    }
  }, [isFinanceAdmin]);

  useEffect(() => {
    loadMarket();
  }, [loadMarket]);

  const handlePublicReq = async (e: FormEvent) => {
    e.preventDefault();
    setReqError('');
    setReqNotice('');
    try {
      await apiRequest('/api/public/market/requests', {
        method: 'POST',
        body: JSON.stringify({
          ...reqForm,
          proposed_price: Number(reqForm.proposed_price) || 0,
        }),
      });
      setReqNotice('تم إرسال طلبك / بلاغك إلى وزارة المالية ومؤسسة وسيط المملكة والحكامة الإدارية بنجاح.');
      setReqForm({
        ...reqForm,
        store_name: '',
        product_name: '',
        proposed_price: '',
        details: '',
      });
      if (isFinanceAdmin) await loadMarket();
    } catch (err) {
      setReqError(err instanceof Error ? err.message : 'تعذر إرسال الطلب.');
    }
  };

  const handleAddCategory = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/market/categories', {
      method: 'POST',
      body: JSON.stringify(newCat),
    });
    setNewCat({ name: '', max_margin_percent: 25 });
    await loadMarket();
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/market/products', {
      method: 'POST',
      body: JSON.stringify({
        ...newProd,
        category_id: Number(newProd.category_id || categories[0]?.id),
      }),
    });
    setNewProd({
      category_id: '',
      name: '',
      supplier_buy_price: 100,
      min_sell_price: 110,
      max_sell_price: 125,
      reference_price: 118,
      current_avg_sell_price: 118,
    });
    await loadMarket();
  };

  const handlePublishMarketNews = async (e: FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/market/news', {
      method: 'POST',
      body: JSON.stringify(newsForm),
    });
    setNewsForm({ kind: 'merchant_offer', title: '', content: '' });
    await loadMarket();
  };

  const filteredProducts = products.filter((p) => {
    const matchCat = catFilter === 'الكل' || p.category_name === catFilter;
    const q = search.trim().toLowerCase();
    const matchQ = !q || p.name.toLowerCase().includes(q) || p.category_name.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  const exportPricesPayload = {
    docType: 'لائحة الأسعار الرسمية — سوق التجار',
    subjectName: 'سوق-التجار',
    docNumber: `MKT-${new Date().toISOString().slice(0, 10)}`,
    title: 'الجدول اليومي المعتمد لأسعار المنتجات وسقوف هامش الربح',
    issuedBy: 'وزارة المالية والاقتصاد — حكومة RP GRAND KSA1',
    fields: categories.map((c) => ({
      label: `فئة ${c.name}`,
      value: `سقف الربح الأقصى ${c.max_margin_percent}%`,
    })),
    bodyText: products
      .map(
        (p) =>
          `${p.name} (${p.category_name}) — شراء المورد: ${p.supplier_buy_price} | الأدنى: ${p.min_sell_price} | المرجعي: ${p.reference_price} | الأقصى: ${p.max_sell_price}`
      )
      .join('\n'),
  };

  return (
    <section id="market" className="border-b border-[#2D1F45] py-16 bg-[#060508]">
      <div className="mx-auto max-w-[1280px] px-6 space-y-8">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#D4AF37] mb-1.5">
              إشراف وزارة المالية والاقتصاد · تحديث أسعار اليوم ({priceDate || new Date().toISOString().slice(0, 10)})
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-[#E2C26D]">
              سوق التجار
            </h2>
            <p className="text-sm text-neutral-400 mt-1">
              الأسعار اليومية المعتمدة من وزارة المالية والاقتصاد، سجل المتاجر المعتمدة، وبلاغات المخالفات.
            </p>
          </div>
          <ExportMenu payload={exportPricesPayload} label="تصدير لائحة الأسعار" />
        </div>

        {/* Margin Caps Overview Strip */}
        {categories.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {categories.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] px-5 py-4 flex items-center justify-between"
              >
                <div>
                  <p className="text-xs text-neutral-400">سقف هامش الربح الأقصى</p>
                  <p className="font-display text-sm font-bold text-neutral-100 mt-0.5">{c.name}</p>
                </div>
                <span className="font-mono tabular-nums text-xl font-bold text-[#D4AF37]">
                  {c.max_margin_percent}%
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#120D1A] border border-[#2D1F45] w-fit">
          <button
            type="button"
            onClick={() => setTab('prices')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'prices' ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40' : 'text-neutral-300 hover:text-neutral-100'
            }`}
          >
            لائحة الأسعار الرسمية ({products.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('merchants')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'merchants'
                ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                : 'text-neutral-300 hover:text-neutral-100'
            }`}
          >
            دليل التجار والمخالفات ({merchants.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('requests')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'requests'
                ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                : 'text-neutral-300 hover:text-neutral-100'
            }`}
          >
            تسجيل متجر / بلاغ مخالفة
          </button>
          <button
            type="button"
            onClick={() => setTab('news')}
            className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
              tab === 'news' ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40' : 'text-neutral-300 hover:text-neutral-100'
            }`}
          >
            إعلانات وأخبار السوق ({news.length})
          </button>
          {isFinanceAdmin && (
            <button
              type="button"
              onClick={() => setTab('finance')}
              className={`px-4 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                tab === 'finance'
                  ? 'bg-[#6D28D9] text-white border border-[#D4AF37]/40'
                  : 'text-neutral-300 hover:text-neutral-100'
              }`}
            >
              إدارة وزارة المالية ({adminRequests.filter((r) => r.status === 'pending').length})
            </button>
          )}
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-neutral-400">جاري تحميل بيانات السوق...</div>
        ) : tab === 'prices' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث باسم المنتج أو الفئة..."
                className="w-64 rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-xs text-neutral-100 focus:border-[#7C3AED] focus:outline-none"
              />
              <select
                value={catFilter}
                onChange={(e) => setCatFilter(e.target.value)}
                className="rounded-lg border border-[#2D1F45] bg-[#120D1A] px-3 py-2 text-xs text-neutral-100"
              >
                <option value="الكل">جميع الفئات</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            {filteredProducts.length === 0 ? (
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/70 p-10 text-center text-xs text-neutral-400">
                لا توجد منتجات مسعرة مسجلة في لائحة السوق حالياً.
              </div>
            ) : (
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-[#2D1F45] text-neutral-400">
                      <th className="py-3 px-4 font-medium">المنتج</th>
                      <th className="py-3 px-4 font-medium">الفئة (سقف الربح)</th>
                      <th className="py-3 px-4 font-medium">سعر الشراء من المورد</th>
                      <th className="py-3 px-4 font-medium">السعر الأدنى</th>
                      <th className="py-3 px-4 font-medium">السعر المرجعي</th>
                      <th className="py-3 px-4 font-medium">السعر الأقصى المسموح</th>
                      <th className="py-3 px-4 font-medium">مؤشر الالتزام</th>
                      <th className="py-3 px-4 font-medium">آخر تحديث</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D1F45]/70">
                    {filteredProducts.map((p) => {
                      const nearCap = p.current_avg_sell_price >= p.max_sell_price * 0.96;
                      const overCap = p.current_avg_sell_price > p.max_sell_price;
                      return (
                        <tr key={p.id} className="hover:bg-[#1A1128]/50">
                          <td className="py-3 px-4 font-semibold text-neutral-100">{p.name}</td>
                          <td className="py-3 px-4 text-neutral-300">
                            {p.category_name} ({p.max_margin_percent}%)
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-neutral-300">
                            {p.supplier_buy_price}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-neutral-200">
                            {p.min_sell_price}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[#D4AF37] font-bold">
                            {p.reference_price}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-neutral-100 font-semibold">
                            {p.max_sell_price}
                          </td>
                          <td className="py-3 px-4">
                            {overCap ? (
                              <span className="inline-flex items-center gap-1 text-red-300 font-semibold">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span>متجاوز للسقف</span>
                              </span>
                            ) : nearCap ? (
                              <span className="inline-flex items-center gap-1 text-amber-300 font-semibold">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span>تنبيه اقتراب من السقف</span>
                              </span>
                            ) : (
                              <span className="text-emerald-300">ضمن النطاق الآمن</span>
                            )}
                          </td>
                          <td className="py-3 px-4 tabular-nums text-neutral-400">
                            {formatDateAr(p.updated_at)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : tab === 'merchants' ? (
          merchants.length === 0 ? (
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/70 p-10 text-center text-xs text-neutral-400">
              لا توجد متاجر معتمدة مسجلة في السجل حتى الآن.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {merchants.map((m) => (
                <div
                  key={m.id}
                  className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-display text-base font-bold text-[#E2C26D]">{m.store_name}</h3>
                      <p className="text-xs text-neutral-400 mt-0.5">التاجر: {m.owner_name}</p>
                    </div>
                    <Store className="h-5 w-5 text-[#D4AF37] shrink-0" />
                  </div>
                  <p className="text-xs text-neutral-300 leading-relaxed">{m.products_summary}</p>
                  <div className="pt-3 border-t border-[#2D1F45]/80 flex items-center justify-between text-xs">
                    <span
                      className={
                        m.status === 'suspended'
                          ? 'text-red-300 font-semibold'
                          : m.status === 'warned'
                          ? 'text-amber-300 font-semibold'
                          : 'text-emerald-300 font-semibold'
                      }
                    >
                      {MERCHANT_STATUS_LABELS[m.status]}
                    </span>
                    <span className="font-mono tabular-nums text-neutral-400">
                      المخالفات: {m.violations_count}/3
                    </span>
                  </div>
                  {m.compliance_note && (
                    <p className="text-[11px] text-neutral-400">{m.compliance_note}</p>
                  )}
                </div>
              ))}
            </div>
          )
        ) : tab === 'requests' ? (
          <form
            onSubmit={handlePublicReq}
            className="max-w-2xl rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-4"
          >
            <div className="flex items-center gap-2 pb-3 border-b border-[#2D1F45]">
              <ShoppingBag className="h-4 w-4 text-[#D4AF37]" />
              <h3 className="font-display text-base font-bold text-[#E2C26D]">
                بوابة طلبات التجار وبلاغات الأسعار
              </h3>
            </div>

            {reqNotice && (
              <p className="rounded-lg border border-emerald-500/30 bg-emerald-950/30 px-3 py-2 text-xs text-emerald-300">
                {reqNotice}
              </p>
            )}
            {reqError && (
              <p className="rounded-lg border border-red-500/30 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                {reqError}
              </p>
            )}

            <div>
              <label className="block text-xs text-neutral-300 mb-1">نوع الطلب</label>
              <select
                value={reqForm.request_kind}
                onChange={(e) =>
                  setReqForm({
                    ...reqForm,
                    request_kind: e.target.value as MarketRequest['request_kind'],
                  })
                }
                className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100"
              >
                <option value="store_registration">طلب تسجيل متجر جديد (تاجر)</option>
                <option value="violation_report">الإبلاغ عن تاجر يبيع فوق السعر الرسمي (مواطن)</option>
              </select>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                required
                placeholder="الاسم داخل اللعبة (FirstName LastName)"
                value={reqForm.requester_name}
                onChange={(e) => setReqForm({ ...reqForm, requester_name: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100"
              />
              <input
                type="text"
                required
                placeholder="رقم الهوية (Game ID)"
                value={reqForm.requester_game_id}
                onChange={(e) => setReqForm({ ...reqForm, requester_game_id: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input
                type="text"
                placeholder="اسم المتجر"
                value={reqForm.store_name}
                onChange={(e) => setReqForm({ ...reqForm, store_name: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100"
              />
              <input
                type="text"
                placeholder="اسم المنتج (إن وجد)"
                value={reqForm.product_name}
                onChange={(e) => setReqForm({ ...reqForm, product_name: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100"
              />
              <input
                type="number"
                placeholder="السعر المقترح / المرصود"
                value={reqForm.proposed_price}
                onChange={(e) => setReqForm({ ...reqForm, proposed_price: e.target.value })}
                className="rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs font-mono text-neutral-100"
              />
            </div>

            <textarea
              rows={3}
              required
              placeholder="التفاصيل الكاملة..."
              value={reqForm.details}
              onChange={(e) => setReqForm({ ...reqForm, details: e.target.value })}
              className="w-full rounded-lg border border-[#2D1F45] bg-[#060508] px-3 py-2 text-xs text-neutral-100"
            />

            <button
              type="submit"
              className="px-5 py-2.5 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg cursor-pointer"
            >
              إرسال الطلب إلى وزارة المالية
            </button>
          </form>
        ) : tab === 'news' ? (
          <div className="space-y-6">
            {authUser && (authUser.role === 'merchant' || isFinanceAdmin) && (
              <form
                onSubmit={handlePublishMarketNews}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs"
              >
                <div className="flex items-center gap-2 font-bold text-[#E2C26D]">
                  <Tag className="h-4 w-4 text-[#D4AF37]" />
                  <span>نشر عرض تجاري أو خبر سوقي</span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <input
                    type="text"
                    required
                    placeholder="عنوان الإعلان"
                    value={newsForm.title}
                    onChange={(e) => setNewsForm({ ...newsForm, title: e.target.value })}
                    className="sm:col-span-2 rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                  />
                  {isFinanceAdmin && (
                    <select
                      value={newsForm.kind}
                      onChange={(e) =>
                        setNewsForm({
                          ...newsForm,
                          kind: e.target.value as 'merchant_offer' | 'gov_decision',
                        })
                      }
                      className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                    >
                      <option value="merchant_offer">عرض تاجر</option>
                      <option value="gov_decision">قرار حكومي للسوق</option>
                    </select>
                  )}
                </div>
                <textarea
                  rows={2}
                  required
                  placeholder="تفاصيل العرض أو القرار (مع احترام الأسعار الرسمية)..."
                  value={newsForm.content}
                  onChange={(e) => setNewsForm({ ...newsForm, content: e.target.value })}
                  className="w-full rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                />
                <button
                  type="submit"
                  className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded cursor-pointer"
                >
                  نشر في السوق
                </button>
              </form>
            )}

            {news.length === 0 ? (
              <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A]/70 p-10 text-center text-xs text-neutral-400">
                لا توجد إعلانات أو قرارات منشورة في السوق حالياً.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {news.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-6 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-400">
                      <span className="text-[#D4AF37] font-semibold">
                        {n.kind === 'gov_decision' ? 'قرار حكومي للسوق' : 'إعلان تاجر'}
                      </span>
                      <span className="tabular-nums">{formatDateAr(n.created_at)}</span>
                    </div>
                    <h3 className="font-display text-base font-bold text-[#E2C26D]">{n.title}</h3>
                    <p className="text-xs text-neutral-300 leading-relaxed">{n.content}</p>
                    <p className="text-[11px] text-neutral-500 pt-2">بواسطة: {n.author_name}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          /* Finance Ministry & Super Admin Market Controls */
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleAddCategory}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs"
              >
                <h3 className="font-display text-sm font-bold text-[#E2C26D]">
                  إضافة فئة منتجات وتحديد سقف الربح
                </h3>
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    required
                    placeholder="اسم الفئة"
                    value={newCat.name}
                    onChange={(e) => setNewCat({ ...newCat, name: e.target.value })}
                    className="col-span-2 rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 text-neutral-100"
                  />
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newCat.max_margin_percent}
                    onChange={(e) =>
                      setNewCat({ ...newCat, max_margin_percent: Number(e.target.value) })
                    }
                    className="rounded border border-[#2D1F45] bg-[#060508] px-3 py-2 font-mono text-neutral-100"
                  />
                </div>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>إضافة فئة</span>
                </button>
              </form>

              <form
                onSubmit={handleAddProduct}
                className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs"
              >
                <h3 className="font-display text-sm font-bold text-[#E2C26D]">
                  إضافة منتج جديد للائحة الأسعار
                </h3>
                <div className="grid grid-cols-2 gap-2">
                  <select
                    value={newProd.category_id}
                    onChange={(e) => setNewProd({ ...newProd, category_id: e.target.value })}
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-2 text-neutral-100"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    required
                    placeholder="اسم المنتج"
                    value={newProd.name}
                    onChange={(e) => setNewProd({ ...newProd, name: e.target.value })}
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2.5 py-2 text-neutral-100"
                  />
                </div>
                <div className="grid grid-cols-4 gap-2">
                  <input
                    type="number"
                    placeholder="المورد"
                    value={newProd.supplier_buy_price}
                    onChange={(e) =>
                      setNewProd({ ...newProd, supplier_buy_price: Number(e.target.value) })
                    }
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 font-mono text-neutral-100"
                  />
                  <input
                    type="number"
                    placeholder="الأدنى"
                    value={newProd.min_sell_price}
                    onChange={(e) =>
                      setNewProd({ ...newProd, min_sell_price: Number(e.target.value) })
                    }
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 font-mono text-neutral-100"
                  />
                  <input
                    type="number"
                    placeholder="المرجعي"
                    value={newProd.reference_price}
                    onChange={(e) =>
                      setNewProd({ ...newProd, reference_price: Number(e.target.value) })
                    }
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 font-mono text-neutral-100"
                  />
                  <input
                    type="number"
                    placeholder="الأقصى"
                    value={newProd.max_sell_price}
                    onChange={(e) =>
                      setNewProd({ ...newProd, max_sell_price: Number(e.target.value) })
                    }
                    className="rounded border border-[#2D1F45] bg-[#060508] px-2 py-1.5 font-mono text-neutral-100"
                  />
                </div>
                <button
                  type="submit"
                  className="px-4 py-2 font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded cursor-pointer"
                >
                  حفظ المنتج بالتسعيرة
                </button>
              </form>
            </div>

            {/* Merchant Violations Control */}
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-bold text-[#E2C26D]">
                سجل مخالفات التجار (تنبيه ← إنذار ← إيقاف مؤقت)
              </h3>
              {merchants.map((m) => (
                <div
                  key={m.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2D1F45] bg-[#060508] p-3"
                >
                  <div>
                    <span className="font-bold text-neutral-100">{m.store_name}</span> ({m.owner_name})
                    · <span className="text-[#D4AF37]">مخالفات: {m.violations_count}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/market/merchants/${m.id}/violation`, {
                          method: 'PATCH',
                          body: JSON.stringify({ action: 'add_violation' }),
                        });
                        await loadMarket();
                      }}
                      className="px-3 py-1 bg-amber-900/50 text-amber-200 rounded cursor-pointer"
                    >
                      تسجيل مخالفة
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/market/merchants/${m.id}/violation`, {
                          method: 'PATCH',
                          body: JSON.stringify({ action: 'reset' }),
                        });
                        await loadMarket();
                      }}
                      className="px-3 py-1 bg-emerald-900/50 text-emerald-200 rounded cursor-pointer"
                    >
                      تصفير / تفعيل
                    </button>
                  </div>
                </div>
              ))}
            </div>

            {/* Market Requests Queue */}
            <div className="rounded-xl border border-[#2D1F45] bg-[#120D1A] p-5 space-y-3 text-xs">
              <h3 className="font-display text-sm font-bold text-[#E2C26D]">
                طلبات تسجيل المتاجر وبلاغات المخالفات
              </h3>
              {adminRequests.map((r) => (
                <div
                  key={r.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#2D1F45] bg-[#060508] p-3"
                >
                  <div>
                    <span className="font-bold text-neutral-100">{r.requester_name}</span> ·{' '}
                    <span className="text-[#D4AF37]">{r.store_name || r.product_name}</span>
                    <p className="text-neutral-400 mt-0.5">{r.details}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {r.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/market/requests/${r.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: 'approved', finance_note: 'معتمد' }),
                            });
                            await loadMarket();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-400 text-[#060508] font-semibold rounded cursor-pointer"
                        >
                          <Check className="h-3 w-3" />
                          <span>اعتماد</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/market/requests/${r.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: 'rejected', finance_note: 'مرفوض' }),
                            });
                            await loadMarket();
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 bg-red-900/60 text-red-200 rounded cursor-pointer"
                        >
                          <X className="h-3 w-3" />
                          <span>رفض</span>
                        </button>
                      </>
                    ) : (
                      <span className="text-neutral-400">{r.status}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
