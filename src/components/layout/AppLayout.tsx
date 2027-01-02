'use client';

import React, { useState, createContext, useContext } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from './Sidebar';
import Header from './Header';
import MobileBottomNav from './MobileBottomNav';
import GlobalKeyboardShortcuts from '@/components/common/GlobalKeyboardShortcuts';

const AppLayoutContext = createContext<boolean>(false);

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const isInside = useContext(AppLayoutContext);
  const [mobileOpen, setMobileOpen] = useState(false);
  const pathname = usePathname();

  // If on login page or already inside an AppLayout, avoid rendering outer frame/sidebar/header
  if (isInside || pathname === '/login') {
    return <>{children}</>;
  }

  return (
    <AppLayoutContext.Provider value={true}>
      <div className="app-shell-root flex h-screen bg-slate-50 text-slate-800 antialiased overflow-hidden print:block print:h-auto print:overflow-visible print:bg-white">
        {/* Sidebar */}
        <Sidebar mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} />

        {/* Main Workspace Area */}
        <div className="app-shell-main flex-1 flex flex-col min-w-0 h-screen overflow-hidden print:block print:h-auto print:overflow-visible">
          <Header onToggleMobile={() => setMobileOpen(!mobileOpen)} />
          <main className="flex-1 overflow-y-auto p-4 pb-20 sm:p-6 sm:pb-20 lg:p-8 custom-scrollbar print:p-0 print:m-0 print:overflow-visible">
            <div className="max-w-7xl mx-auto space-y-6 print:max-w-none print:space-y-0">
              {children}
            </div>
          </main>
          <div className="print:hidden">
            <MobileBottomNav />
          </div>
        </div>
        <div className="print:hidden">
          <GlobalKeyboardShortcuts />
        </div>
      </div>
    </AppLayoutContext.Provider>
  );
}
