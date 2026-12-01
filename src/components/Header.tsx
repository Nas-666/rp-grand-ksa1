import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import type { AuthUser } from '../types.ts';

interface HeaderProps {
  currentView: 'public' | 'auth' | 'dashboard';
  authUser: AuthUser | null;
  onNavigateSection: (sectionId: string) => void;
  onOpenAuth: () => void;
  onOpenDashboard: () => void;
  onGoHome: () => void;
}

export const GOV_EMBLEM_SRC = '/assets/aistudio/gov_emblem_transparent.png';
export const BUILDING_SUNSET_SRC = '/assets/aistudio/212723511566_s_whatsapp_net-3A3EC83C729EDD8FD52A_a2e33e7b.jpg';
export const BUILDING_FRONT_SRC = '/assets/aistudio/212723511566_s_whatsapp_net-3A7EBD4DD5AD9DCAF8D2_576c2840.jpg';
export const BUILDING_REAR_SRC = '/assets/aistudio/212723511566_s_whatsapp_net-3A35874369533AC470CF_b1d1ac08.jpg';

export function Header({
  currentView,
  authUser,
  onNavigateSection,
  onOpenAuth,
  onOpenDashboard,
  onGoHome,
}: HeaderProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [emblemBroken, setEmblemBroken] = useState(false);

  const navItems = [
    { id: 'hero', label: 'الرئيسية' },
    { id: 'organizations', label: 'منظمات الدولة' },
    { id: 'citizen-space', label: 'فضاء المواطن' },
    { id: 'decrees', label: 'القرارات والمراسيم' },
    { id: 'ranks', label: 'الرتب والشرف' },
    { id: 'market', label: 'سوق التجار' },
    { id: 'suggestions', label: 'الشكاوى والتظلمات' },
  ];

  const handleNavClick = (id: string) => {
    setMobileOpen(false);
    if (currentView !== 'public') {
      onGoHome();
      setTimeout(() => onNavigateSection(id), 80);
    } else {
      onNavigateSection(id);
    }
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#6D28D9]/35 bg-[#060508]/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1280px] items-center justify-between gap-8 px-6 py-3.5">
        {/* Zone 1: Single-line Brand Zone with Official Government Logo */}
        <button
          type="button"
          onClick={onGoHome}
          className="flex items-center gap-3 text-right focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7C3AED] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
        >
          {!emblemBroken ? (
            <img
              src={GOV_EMBLEM_SRC}
              alt="RP GRAND KSA1"
              onError={() => setEmblemBroken(true)}
              className="h-11 w-11 object-contain bg-transparent shrink-0"
            />
          ) : (
            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#D4AF37]/50 bg-[#1A1128] text-xs font-bold text-[#D4AF37]">
              KSA1
            </div>
          )}
          <span className="font-display text-lg font-bold tracking-tight text-[#E2C26D] whitespace-nowrap shrink-0">
            حكومة RP GRAND KSA1
          </span>
        </button>

        {/* Zone 2: Concise single-line nav links */}
        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-neutral-300">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className="py-1 border-b-2 border-transparent hover:border-[#7C3AED] hover:text-[#E2C26D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary CTA in Government Purple with Gold accent */}
        <div className="flex items-center gap-3 shrink-0">
          {authUser ? (
            <button
              type="button"
              onClick={onOpenDashboard}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            >
              لوحة التحكم
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenAuth}
              className="px-4 py-2 text-xs font-semibold text-white bg-[#6D28D9] hover:bg-[#7C3AED] border border-[#D4AF37]/45 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D4AF37]"
            >
              بوابة دخول الحكومة
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="قائمة التنقل"
            className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg border border-[#2D1F45] text-neutral-200 hover:bg-[#1A1128]"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div className="lg:hidden border-t border-[#2D1F45] bg-[#0B0810] px-6 py-4 space-y-2">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              className="block w-full text-right py-2.5 text-sm font-medium text-neutral-200 hover:text-[#E2C26D] border-b border-[#2D1F45]/60 last:border-b-0"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </header>
  );
}
