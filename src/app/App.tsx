import { Component, Suspense, lazy, useEffect, useState, type ErrorInfo, type ReactNode } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AppShell } from './layouts/AppShell';
import { ThemeProvider } from './providers/ThemeProvider';
import { useThemeController } from './providers/theme-controller';
import { ToastProvider } from '@/components/feedback/ToastProvider';
import { PageSkeleton } from '@/components/feedback/PageSkeleton';
import { RouteError } from '@/components/feedback/RouteError';
import { LandingPage } from '@/features/marketing/LandingPage';

// Route-level code splitting keeps PDF parsing and the AI runtime out of the
// first paint. Each module only downloads when its screen is opened.
const DashboardPage = lazy(() => import('@/features/dashboard/DashboardPage'));
const DocumentsPage = lazy(() => import('@/features/documents/DocumentsPage'));
const DocumentWorkspacePage = lazy(() => import('@/features/documents/DocumentWorkspacePage'));
const ModelsPage = lazy(() => import('@/features/models/ModelsPage'));
const PerformancePage = lazy(() => import('@/features/performance/PerformancePage'));
const PrivacyPage = lazy(() => import('@/features/privacy/PrivacyPage'));
const SettingsPage = lazy(() => import('@/features/settings/SettingsPage'));
const WritingStudioPage = lazy(() => import('@/features/writing/WritingStudioPage'));
const DocumentChatPage = lazy(() => import('@/features/chat/DocumentChatPage'));
const ComparePage = lazy(() => import('@/features/compare/ComparePage'));
const MeetingsPage = lazy(() => import('@/features/meetings/MeetingsPage'));
const TemplatesPage = lazy(() => import('@/features/templates/TemplatesPage'));
const RedactionPage = lazy(() => import('@/features/redaction/RedactionPage'));
const JobsPage = lazy(() => import('@/features/jobs/JobsPage'));

interface BoundaryProps {
  children: ReactNode;
}

interface BoundaryState {
  error: Error | null;
}

class RouteBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    // A console line is enough here; there is no telemetry by design.
    console.error('Route render failed', error, info.componentStack);
  }

  render(): ReactNode {
    if (this.state.error) {
      return (
        <div className="p-6">
          <RouteError error={this.state.error} reset={() => this.setState({ error: null })} />
        </div>
      );
    }
    return this.props.children;
  }
}

/** Remembers that the device saw the studio once, for onboarding hints. */
function useFirstVisit(): boolean {
  const [firstVisit] = useState(() => localStorage.getItem('localflow.visited') === null);

  useEffect(() => {
    localStorage.setItem('localflow.visited', '1');
  }, []);

  return firstVisit;
}

function AppRoutes() {
  useFirstVisit();

  return (
    <Routes>
      <Route path="/" element={<LandingPage />} />
      <Route path="/app" element={<AppShell />}>
        <Route
          index
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <DashboardPage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="documents"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <DocumentsPage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="documents/:documentId"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <DocumentWorkspacePage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="models"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <ModelsPage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="performance"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <PerformancePage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="privacy"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <PrivacyPage />
              </Suspense>
            </RouteBoundary>
          }
        />
        <Route
          path="settings"
          element={
            <RouteBoundary>
              <Suspense fallback={<PageSkeleton />}>
                <SettingsPage />
              </Suspense>
            </RouteBoundary>
          }
        />
        {[
          { slug: 'chat', element: <DocumentChatPage /> },
          { slug: 'writing', element: <WritingStudioPage /> },
          { slug: 'compare', element: <ComparePage /> },
          { slug: 'meetings', element: <MeetingsPage /> },
          { slug: 'templates', element: <TemplatesPage /> },
          { slug: 'jobs', element: <JobsPage /> },
          { slug: 'redaction', element: <RedactionPage /> },
        ].map(({ slug, element }) => (
          <Route
            key={slug}
            path={slug}
            element={
              <RouteBoundary>
                <Suspense fallback={<PageSkeleton />}>{element}</Suspense>
              </RouteBoundary>
            }
          />
        ))}
        <Route path="*" element={<Navigate to="/app" replace />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export function App() {
  const theme = useThemeController();

  return (
    <ThemeProvider value={theme}>
      <ToastProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <AppRoutes />
        </BrowserRouter>
      </ToastProvider>
    </ThemeProvider>
  );
}
