import { Toaster } from "@/components/ui/toaster"
import { QueryClientProvider } from '@tanstack/react-query'
import { queryClientInstance } from '@/lib/query-client'
import { BrowserRouter as Router, Route, Routes, Navigate } from 'react-router-dom';
import PageNotFound from './lib/PageNotFound';
import { captureReferralFromUrl, captureMerchantFromUrl } from '@/lib/referral';
import { AuthProvider, useAuth } from '@/lib/AuthContext';
import UserNotRegisteredError from '@/components/UserNotRegisteredError';
import ProtectedRoute from '@/components/ProtectedRoute';
import ScrollToTop from './components/ScrollToTop';
import HierarchicalBack from './components/HierarchicalBack';
import PageTracker from './components/PageTracker';
import { LanguageProvider } from '@/lib/i18n';
import SyncProvider from '@/components/SyncProvider';
// Auth pages
import Login from './pages/Login';
import Register from './pages/Register';
import ForgotPassword from './pages/ForgotPassword';
import ResetPassword from './pages/ResetPassword';
// Add page imports here
import Layout from '@/components/Layout';
import Home from './pages/Home';
import ActiveSession from './pages/ActiveSession';
import BePrepared from './pages/BePrepared';
import LogCatch from './pages/LogCatch';
import CatchHistory from './pages/CatchHistory';
import Sessions from './pages/Sessions';
import CatchDetails from './pages/CatchDetails';
import EditCatch from './pages/EditCatch';
import Statistics from './pages/Statistics';
import Locations from './pages/Locations';
import PersonalBest from './pages/PersonalBest';
import BaitInventory from './pages/BaitInventory';
import Profile from './pages/Profile';
import AppSettings from './pages/AppSettings';
import Advertise from './pages/Advertise';
import CustomAds from './pages/CustomAds';
import AdminUsers from './pages/AdminUsers';
import AdminTraffic from './pages/AdminTraffic';
import AdminRegistrations from './pages/AdminRegistrations';
import AdminSponsors from './pages/AdminSponsors';
import AdminEmails from './pages/AdminEmails';
import AdminSetup from './pages/AdminSetup';
import WaterBodies from './pages/WaterBodies';
import MerchantRequest from './pages/MerchantRequest';
import Competitions from './pages/Competitions';
import Leagues from './pages/Leagues';
import Messages from './pages/Messages';
import CompetitionLive from './pages/CompetitionLive';
import WaterBodyManagement from './pages/WaterBodyManagement';
import TraderVenues from './pages/TraderVenues';
import ApprovedMerchants from './pages/ApprovedMerchants';
import CommercialVenues from './pages/CommercialVenues';
import AdminRoleRequests from './pages/AdminRoleRequests';
import AdManagement from './pages/AdManagement';
import AdminAdRequests from './pages/AdminAdRequests';
import MyAdRequests from './pages/MyAdRequests';
import SectorReservations from './pages/SectorReservations';
import AdminDataExport from './pages/AdminDataExport';
import BaseItems from './pages/BaseItems';
import UserInventoryPage from './pages/UserInventoryPage';
import AdminTranslations from './pages/AdminTranslations';
import ContactUs from './pages/ContactUs';
import Terms from './pages/Terms';
import Privacy from './pages/Privacy';
import TermsGate from './components/TermsGate';
import { termsAcceptanceNeeded } from './lib/termsVersion';
import PublicLeague from '@/pages/PublicLeague';
import PhoneGate from './components/PhoneGate';
import SetPasswordGate from './components/SetPasswordGate';

// v2.68/v2.69 — capture a ?ref=<code> (peer invite) or ?merchant=<type:id>
// (printed brochure) param as early as possible (module load, before
// anything renders), so either survives a full-page redirect to Google
// sign-in and back. Actual redemption happens once the user is
// authenticated — see AuthContext.jsx.
captureReferralFromUrl();
captureMerchantFromUrl();

const AuthenticatedApp = () => {
  const { isLoadingAuth, isLoadingPublicSettings, authError, navigateToLogin, isAuthenticated, user } = useAuth();
  // v6.057 — the public page of a league (/league/<id>) is readable without signing in, like the auth pages
  // v6.075 — and the Terms (/terms): the link under the sign-in form opens it for a visitor who is not signed in, and without this
  // exception the visitor was sent back to the sign-in page (login?returnTo=.../terms) instead of reading the text
  const isAuthPage = ["/login", "/register", "/forgot-password", "/reset-password"].includes(window.location.pathname) || /^\/league\/[^/]+\/?$/.test(window.location.pathname) || /^\/(terms|privacy)\/?$/.test(window.location.pathname);

  // Show loading spinner while checking app public settings or auth
  if (isLoadingPublicSettings || isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-slate-200 border-t-slate-800 rounded-full animate-spin"></div>
      </div>
    );
  }

  // Handle authentication errors (but not on auth pages)
  if (authError && !isAuthPage) {
    if (authError.type === 'user_not_registered') {
      return <UserNotRegisteredError />;
    } else if (authError.type === 'auth_required') {
      // Redirect to login automatically
      navigateToLogin();
      return null;
    }
  }

  // v2.98 — every logged-in account (new or pre-existing, registered with a
  // password or via Google) must accept the Terms & Conditions once before
  // using anything else. Rendered in place of the whole <Routes> tree so it
  // can't be bypassed by deep-linking a specific page — see TermsGate.jsx.
  // v6.077 — also when the user accepted an older text (see lib/termsVersion.js)
  if (isAuthenticated && user && termsAcceptanceNeeded(user)) {
    return <TermsGate />;
  }

  // v3.05 — every logged-in account must have a phone number on file, not
  // just brand-new registrations (which already require it — see
  // Register.jsx/auth.ts's register action): both a Google sign-in (no
  // phone of its own) and every pre-v3.03 account (created before the phone
  // field existed) reach this gate too. `phone_migration_pending` is only
  // ever true while the v3.03-user-phone migration hasn't been applied —
  // see middleware/auth.ts/PhoneGate.jsx — so this can never lock everyone
  // (admin included) out of the app before then.
  if (isAuthenticated && user && !user.phone && !user.phone_migration_pending) {
    return <PhoneGate />;
  }

  // v7.039 — an account made with Google has no password; the Android app cannot sign in with Google, so one must be set (once, no "later" —
  // only "set it" or "sign out"). `has_password` is false only when the server says so; an older answer without it never gates.
  if (isAuthenticated && user && user.has_password === false) {
    return <SetPasswordGate />;
  }

  // Render the main app
  return (
    <Routes>
      {/* Auth routes — accessible without authentication */}
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      {/* Add your page Route elements here */}
      <Route element={<ProtectedRoute unauthenticatedElement={<Navigate to="/login" replace />} />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/active-session" element={<ActiveSession />} />
          <Route path="/be-prepared" element={<BePrepared />} />
          <Route path="/log-catch" element={<LogCatch />} />
          <Route path="/catch-history" element={<CatchHistory />} />
          <Route path="/sessions" element={<Sessions />} />
          <Route path="/catch-details" element={<CatchDetails />} />
          <Route path="/edit-catch" element={<EditCatch />} />
          <Route path="/statistics" element={<Statistics />} />
          <Route path="/locations" element={<Locations />} />
          <Route path="/personal-best" element={<PersonalBest />} />
          <Route path="/bait-inventory" element={<BaitInventory />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/app-settings" element={<AppSettings />} />
          <Route path="/advertise" element={<Advertise />} />
          <Route path="/custom-ads" element={<CustomAds />} />
          <Route path="/admin-users" element={<AdminUsers />} />
          <Route path="/admin-traffic" element={<AdminTraffic />} />
          <Route path="/admin-registrations" element={<AdminRegistrations />} />
          <Route path="/admin-sponsors" element={<AdminSponsors />} />
          <Route path="/admin-emails" element={<AdminEmails />} />
          <Route path="/admin-setup" element={<AdminSetup />} />
          <Route path="/water-bodies" element={<WaterBodies />} />
          <Route path="/commercial-venues" element={<CommercialVenues key="venues" />} />
          {/* v5.004 — the advertisers: the public list and the admin page */}
          <Route path="/advertisers" element={<CommercialVenues key="advertisers" merchantKind="advertiser" />} />
          {/* /water-body-request kept as an alias to the old bookmarked/
              linked URL — both point at the same unified type-picker form. */}
          <Route path="/water-body-request" element={<MerchantRequest />} />
          <Route path="/merchant-request" element={<MerchantRequest />} />
          <Route path="/competitions" element={<Competitions />} />
          <Route path="/leagues" element={<Leagues />} />
          <Route path="/messages" element={<Messages />} />
          <Route path="/competition-live" element={<CompetitionLive />} />
          <Route path="/water-body-management" element={<WaterBodyManagement />} />
          <Route path="/trader-venues" element={<TraderVenues key="venues" />} />
          <Route path="/trader-advertisers" element={<TraderVenues key="advertisers" merchantKind="advertiser" />} />
          <Route path="/approved-merchants" element={<ApprovedMerchants />} />
          <Route path="/admin-traders" element={<Navigate to="/water-body-management" replace />} />
          <Route path="/admin-role-requests" element={<AdminRoleRequests />} />
          <Route path="/admin-ad-slots" element={<AdManagement />} />
          <Route path="/admin-ad-requests" element={<AdminAdRequests />} />
          <Route path="/my-ad-requests" element={<MyAdRequests />} />
          <Route path="/sector-reservations" element={<SectorReservations />} />
          <Route path="/admin-data-export" element={<AdminDataExport />} />
          <Route path="/inventory/base-items" element={<BaseItems />} />
          <Route path="/inventory/my-inventory" element={<UserInventoryPage />} />
          <Route path="/admin-translations" element={<AdminTranslations />} />
          <Route path="/contact-us" element={<ContactUs />} />
        </Route>
      </Route>
      {/* Terms is reachable without being logged in too (public legal page) */}
      <Route path="/terms" element={<Terms />} />
      {/* v7.018 — the Privacy Policy, public like the Terms */}
      <Route path="/privacy" element={<Privacy />} />
      <Route path="/league/:id" element={<PublicLeague />} />
      <Route path="*" element={<PageNotFound />} />
    </Routes>
  );
};


function App() {

  return (
    <AuthProvider>
      <QueryClientProvider client={queryClientInstance}>
        <LanguageProvider>
        <SyncProvider>
        <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <ScrollToTop />
          {/* v3.121 — device/browser back follows the menu hierarchy */}
          <HierarchicalBack />
          {/* v7.017 — the names of the opened pages go to the administrator's view (terms section 20) */}
          <PageTracker />
          <AuthenticatedApp />
        </Router>
        <Toaster />
        </SyncProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </AuthProvider>
  )
}

export default App