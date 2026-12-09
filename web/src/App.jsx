import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ApiError } from './lib/api';
import { AuthProvider } from './lib/auth';
import { ToastProvider } from './lib/toast';
import { I18nProvider, LanguageNotice, useLanguageSync } from './lib/i18n';
import { BrandSync } from './lib/brand';
import Login from './pages/Login';
import ChangePassword from './pages/ChangePassword';
import Setup from './pages/Setup';
import { ErrorBoundary } from './components/ErrorBoundary';

// The landing page pulls in the 3D scene, the app shell pulls in every dashboard:
// split them so a visitor only downloads what the current screen needs.
const Home = lazy(() => import('./pages/Home'));
const AppShell = lazy(() => import('./components/AppShell'));
// One live room on its own page (the mobile app's web view).
const LivePage = lazy(() => import('./pages/LivePage'));
// Public information pages (About, Pricing, FAQ, legal, school application): one small chunk.
const pub = (name) => lazy(() => import('./pages/Public').then((m) => ({ default: m[name] })));
const About = pub('AboutPage');
const Features = pub('FeaturesPage');
const Pricing = pub('PricingPage');
const Faq = pub('FaqPage');
const Contact = pub('ContactPage');
const Privacy = pub('PrivacyPage');
const Terms = pub('TermsPage');
const Apply = pub('ApplyPage');
const Register = pub('RegisterPage');
const Verify = pub('VerifyPage');
const ApplicationTrack = pub('ApplicationTrackPage');
const InviteAccept = pub('InviteAcceptPage');

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: true,
      // Never retry auth/permission/validation errors; retry transient ones twice.
      retry: (count, e) => !(e instanceof ApiError && e.status > 0 && e.status < 500) && count < 2,
    },
    mutations: { retry: false },
  },
});

function ScreenLoader() {
  return (
    <div className="auth-main" style={{ minHeight: '100dvh' }}>
      <span className="spinner" role="status" aria-label="Yuklanmoqda" />
    </div>
  );
}

/** The page's language follows the account (or, signed out, what the school offers): lib/i18n.jsx. */
function LanguageSync() {
  useLanguageSync();
  return null;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <I18nProvider>
          <AuthProvider>
            <LanguageSync />
            <LanguageNotice />
            <BrowserRouter>
              <BrandSync />
              <ErrorBoundary>
                <Suspense fallback={<ScreenLoader />}>
                  <Routes>
                    <Route path="/" element={<Home />} />
                    <Route path="/login" element={<Login />} />
                    <Route path="/setup" element={<Setup />} />
                    <Route path="/change-password" element={<ChangePassword />} />
                    <Route path="/about" element={<About />} />
                    <Route path="/features" element={<Features />} />
                    <Route path="/pricing" element={<Pricing />} />
                    <Route path="/faq" element={<Faq />} />
                    <Route path="/contact" element={<Contact />} />
                    <Route path="/privacy" element={<Privacy />} />
                    <Route path="/terms" element={<Terms />} />
                    <Route path="/apply" element={<Apply />} />
                    <Route path="/register" element={<Register />} />
                    <Route path="/verify/:code" element={<Verify />} />
                    <Route path="/ariza/:token" element={<ApplicationTrack />} />
                    <Route path="/taklif/:token" element={<InviteAccept />} />
                    <Route path="/app/*" element={<AppShell />} />
                    <Route path="/live/:kind/:id" element={<LivePage />} />
                    <Route path="*" element={<Navigate to="/" replace />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </BrowserRouter>
          </AuthProvider>
        </I18nProvider>
      </ToastProvider>
    </QueryClientProvider>
  );
}
