import { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './api.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { DashboardShell } from './components/DashboardShell.tsx';
import { Header } from './components/Header.tsx';
import { HiddenAdminView } from './components/HiddenAdminView.tsx';
import { PublicPortal } from './components/PublicPortal.tsx';
import type {
  AdminAnnouncement,
  Association,
  AuthUser,
  CustomRequestType,
  Decree,
  GovRank,
  HonorMember,
  Law,
  Ministry,
} from './types.ts';

interface PublicOverviewResponse {
  decrees: Decree[];
  laws: Law[];
  ministries: Ministry[];
  ranks: GovRank[];
  honorRoll: HonorMember[];
  associations: Association[];
  adminAnnouncements: AdminAnnouncement[];
  customRequestTypes: CustomRequestType[];
  censusCount?: number;
  settings?: {
    king_advisor_unlocked: boolean;
    portal_banner_title: string;
    hero_building_image?: string;
  };
}

function checkIsAdminPath(): boolean {
  if (typeof window === 'undefined') return false;
  const clean = window.location.pathname.replace(/\/+$/, '');
  return clean === '/admin';
}

export default function App() {
  const [isAdminRoute, setIsAdminRoute] = useState<boolean>(checkIsAdminPath);
  const [view, setView] = useState<'public' | 'auth' | 'dashboard'>('public');
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);

  const [decrees, setDecrees] = useState<Decree[]>([]);
  const [laws, setLaws] = useState<Law[]>([]);
  const [ministries, setMinistries] = useState<Ministry[]>([]);
  const [ranks, setRanks] = useState<GovRank[]>([]);
  const [honorRoll, setHonorRoll] = useState<HonorMember[]>([]);
  const [associations, setAssociations] = useState<Association[]>([]);
  const [adminAnnouncements, setAdminAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [customRequestTypes, setCustomRequestTypes] = useState<CustomRequestType[]>([]);
  const [censusCount, setCensusCount] = useState(0);
  const [kingAdvisorUnlocked, setKingAdvisorUnlocked] = useState(true);
  const [portalBannerTitle, setPortalBannerTitle] = useState('');
  const [heroBuildingImage, setHeroBuildingImage] = useState('');

  const [loadingPublic, setLoadingPublic] = useState(true);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const onPopState = () => {
      setIsAdminRoute(checkIsAdminPath());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const loadPublicData = useCallback(async () => {
    try {
      const data = await apiRequest<PublicOverviewResponse>('/api/public/overview');
      setDecrees(data.decrees || []);
      setLaws(data.laws || []);
      setMinistries(data.ministries || []);
      setRanks(data.ranks || []);
      setHonorRoll(data.honorRoll || []);
      setAssociations(data.associations || []);
      setAdminAnnouncements(data.adminAnnouncements || []);
      setCustomRequestTypes(data.customRequestTypes || []);
      setCensusCount(data.censusCount || 0);
      setKingAdvisorUnlocked(
        data.settings?.king_advisor_unlocked === undefined ? true : Boolean(data.settings.king_advisor_unlocked),
      );
      setPortalBannerTitle(data.settings?.portal_banner_title || '');
      setHeroBuildingImage(data.settings?.hero_building_image || '');
      setLoadError('');
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'تعذر تحميل بيانات البوابة.');
    } finally {
      setLoadingPublic(false);
    }
  }, []);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  const handleRefreshMe = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: AuthUser }>('/api/auth/me');
      setAuthUser(res.user);
    } catch {
      setAuthToken(null);
      setAuthUser(null);
      setView('public');
    }
  }, []);

  // Automatically sync dynamic rank/ministry permission changes when logged into dashboard
  useEffect(() => {
    if (view !== 'dashboard' || !authUser || isAdminRoute) return;
    const onFocus = () => {
      handleRefreshMe();
    };
    window.addEventListener('focus', onFocus);
    const timer = window.setInterval(() => {
      handleRefreshMe();
    }, 20000);
    return () => {
      window.removeEventListener('focus', onFocus);
      window.clearInterval(timer);
    };
  }, [view, authUser, isAdminRoute, handleRefreshMe]);

  const handleNavigateSection = (sectionId: string) => {
    const el = document.getElementById(sectionId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setAuthUser(null);
    setView('public');
  };

  if (isAdminRoute) {
    return (
      <HiddenAdminView
        ministries={ministries}
        ranks={ranks}
        decrees={decrees}
        onRefreshPublic={loadPublicData}
        onExitAdmin={() => {
          window.history.pushState({}, '', '/');
          setIsAdminRoute(false);
          setAuthUser(null);
          setView('public');
        }}
      />
    );
  }

  return (
    <div dir="rtl" className="min-h-screen bg-[#060508] text-neutral-100">
      <Header
        currentView={view}
        authUser={authUser}
        onNavigateSection={handleNavigateSection}
        onOpenAuth={() => setView('auth')}
        onOpenDashboard={() => setView('dashboard')}
        onGoHome={() => setView('public')}
      />

      {view === 'auth' && (
        <AuthGate
          onSuccess={(user) => {
            setAuthUser(user);
            setView('dashboard');
          }}
          onBackHome={() => setView('public')}
        />
      )}

      {view === 'dashboard' && authUser && (
        <DashboardShell
          authUser={authUser}
          ministries={ministries}
          ranks={ranks}
          decrees={decrees}
          laws={laws}
          kingAdvisorUnlocked={kingAdvisorUnlocked}
          onRefreshPublic={loadPublicData}
          onRefreshMe={handleRefreshMe}
          onLogout={handleLogout}
          onBackPublic={() => setView('public')}
        />
      )}

      {view === 'public' && (
        <>
          {loadingPublic ? (
            <div className="mx-auto max-w-[1280px] px-6 py-24 text-center text-sm text-neutral-400">
              جاري تحميل البوابة الرقمية لحكومة RP GRAND KSA1...
            </div>
          ) : loadError ? (
            <div className="mx-auto max-w-xl px-6 py-24 text-center space-y-4">
              <p className="text-sm text-red-300">{loadError}</p>
              <button
                type="button"
                onClick={loadPublicData}
                className="px-4 py-2 text-xs font-bold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/40 rounded-lg cursor-pointer"
              >
                إعادة المحاولة
              </button>
            </div>
          ) : (
            <PublicPortal
              decrees={decrees}
              laws={laws}
              ministries={ministries}
              ranks={ranks}
              honorRoll={honorRoll}
              associations={associations}
              adminAnnouncements={adminAnnouncements}
              customRequestTypes={customRequestTypes}
              initialCensusCount={censusCount}
              authUser={authUser}
              portalBannerTitle={portalBannerTitle}
              heroBuildingImage={heroBuildingImage}
              onOpenAuth={() => setView(authUser ? 'dashboard' : 'auth')}
            />
          )}
        </>
      )}
    </div>
  );
}
