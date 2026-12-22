import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface PreferencesState {
  sidebarCollapsed: boolean;
  onboardingComplete: boolean;
  downloadConsentAsked: boolean;
  defaultSummaryStyle: string;
  showDetailPanels: boolean;
  setSidebarCollapsed: (collapsed: boolean) => void;
  toggleSidebar: () => void;
  completeOnboarding: () => void;
  setDownloadConsentAsked: (asked: boolean) => void;
  setDefaultSummaryStyle: (style: string) => void;
  setShowDetailPanels: (show: boolean) => void;
}

export const usePreferences = create<PreferencesState>()(
  persist(
    (set) => ({
      sidebarCollapsed: false,
      onboardingComplete: false,
      downloadConsentAsked: false,
      defaultSummaryStyle: 'executive',
      showDetailPanels: true,
      setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
      toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      completeOnboarding: () => set({ onboardingComplete: true }),
      setDownloadConsentAsked: (downloadConsentAsked) => set({ downloadConsentAsked }),
      setDefaultSummaryStyle: (defaultSummaryStyle) => set({ defaultSummaryStyle }),
      setShowDetailPanels: (showDetailPanels) => set({ showDetailPanels }),
    }),
    { name: 'localflow.preferences', version: 1 },
  ),
);
