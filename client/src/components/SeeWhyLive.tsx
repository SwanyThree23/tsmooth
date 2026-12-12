import { useState, useEffect, useCallback, useMemo } from 'react';
import { useNavigate, useLocation, Navigate } from 'react-router-dom';
import { C, GLOBAL_CSS } from './seewhy/design';
import { AppCtx } from './seewhy/context';
import { setViewers, emitChat } from './seewhy/state';
import { TopNav, WatchPartyPage, PanelPage, PKBattlePage, EmbedPlayerPage, MonetizePage, DestinationsPage, AnalyticsPage, GoldenWallPage, AuraPage, VideoPostsPage, CharacterBiblePage, SchedulePage, SubscribersPage, AudioRoomPage, ClipsPage, OBSAlertsPage, LeaderboardPage, NotificationsPage, SettingsPage, GiftShopPage, DashboardPage, ChatModPage, RecordingsPage, StreamKeyPage, PaywallPage, ProfilePage, MediaLibraryPage, ScenesPage, TranscriptionPage, StreamOverlayPage, BrandKitPage } from './seewhy/pages';
import { StudioPage } from './seewhy/Studio';

const VALID_PAGES = ['dashboard','watchparty','panel','studio','pkbattle','embed','monetize','destinations','analytics','goldenwall','aura','videoposts','charbible','schedule','subscribers','audioroom','clips','obsalerts','leaderboard','notifications','settings','giftshop','chatmod','recordings','streamkey','paywall','profile','medialibrary','scenes','transcription','overlay','brandkit'];

export default function SeeWhyLive() {
  const navigate = useNavigate();
  const location = useLocation();

  // Derive active page from URL: /seewhy/panel → 'panel'
  const pathSegment = location.pathname.split('/').filter(Boolean).pop() ?? '';
  const page = VALID_PAGES.includes(pathSegment) ? pathSegment : 'dashboard';

  const setPage = useCallback((p: string) => navigate(`/seewhy/${p}`), [navigate]);

  const [isLive, setIsLive] = useState(false);
  const [totalRevenue, setTotalRevenue] = useState(4160);
  const [tipTotal, setTipTotal] = useState(234000);
  const username = 'SwanyThree';

  useEffect(() => {
    const iv = setInterval(() => setViewers(v => Math.max(1, v + Math.floor(Math.random() * 10 - 4))), 3500);
    return () => clearInterval(iv);
  }, []);

  const addTip = useCallback((cents: number, target: string) => {
    const creator = cents - Math.floor(cents * 0.10);
    setTipTotal(t => t + cents);
    setTotalRevenue(r => r + creator);
    emitChat({
      id: Date.now(), user: '💰 TIP ALERT', lang: 'en',
      content: `${username} tipped ${target} $${(cents/100).toFixed(2)}! (Creator: $${(creator/100).toFixed(2)})`,
      ts: new Date().toLocaleTimeString().slice(0,5), role: 'host', color: C.amber,
    });
  }, [username]);

  const addRevenue = useCallback((cents: number) => {
    setTotalRevenue(r => r + cents - Math.floor(cents * 0.10));
    setTipTotal(t => t + cents);
  }, []);

  const ctx = useMemo(() => ({ username, addTip, addRevenue, totalRevenue, tipTotal, navigate: setPage }), [username, addTip, addRevenue, totalRevenue, tipTotal, setPage]);

  // Redirect unknown sub-paths to watchparty
  if (pathSegment && !VALID_PAGES.includes(pathSegment)) {
    return <Navigate to="/seewhy/dashboard" replace />;
  }

  const renderPage = () => {
    switch (page) {
      case 'watchparty':   return <WatchPartyPage />;
      case 'panel':        return <PanelPage isLive={isLive} />;
      case 'pkbattle':     return <PKBattlePage />;
      case 'embed':        return <EmbedPlayerPage />;
      case 'monetize':     return <MonetizePage totalRevenue={totalRevenue} tipTotal={tipTotal} />;
      case 'destinations': return <DestinationsPage />;
      case 'analytics':    return <AnalyticsPage tipTotal={tipTotal} />;
      case 'goldenwall':   return <GoldenWallPage />;
      case 'aura':         return <AuraPage />;
      case 'videoposts':   return <VideoPostsPage />;
      case 'charbible':    return <CharacterBiblePage />;
      case 'schedule':     return <SchedulePage />;
      case 'subscribers':  return <SubscribersPage />;
      case 'audioroom':    return <AudioRoomPage />;
      case 'clips':         return <ClipsPage />;
      case 'obsalerts':     return <OBSAlertsPage />;
      case 'leaderboard':   return <LeaderboardPage />;
      case 'notifications': return <NotificationsPage />;
      case 'settings':      return <SettingsPage />;
      case 'giftshop':      return <GiftShopPage />;
      case 'dashboard':     return <DashboardPage />;
      case 'chatmod':       return <ChatModPage />;
      case 'recordings':    return <RecordingsPage />;
      case 'streamkey':     return <StreamKeyPage />;
      case 'paywall':       return <PaywallPage />;
      case 'profile':       return <ProfilePage />;
      case 'medialibrary':  return <MediaLibraryPage />;
      case 'scenes':        return <ScenesPage />;
      case 'transcription': return <TranscriptionPage />;
      case 'overlay':       return <StreamOverlayPage />;
      case 'brandkit':      return <BrandKitPage />;
      case 'studio':        return <StudioPage />;
      default:              return <DashboardPage />;
    }
  };

  return (
    <AppCtx.Provider value={ctx}>
      <style>{GLOBAL_CSS}</style>
      {/* sw-module class applies 44×44 tap-target rules from GLOBAL_CSS */}
      <div className="sw-module" style={{ minHeight:'100vh', background:C.bg0, color:C.snow, fontFamily:"'DM Sans',sans-serif", overflowY:'auto' }}>
        <TopNav page={page} setPage={setPage} isLive={isLive} setIsLive={setIsLive} />
        <main style={{ marginTop:74, padding:'20px 24px', minHeight:'calc(100vh - 74px)', paddingBottom:'calc(24px + env(safe-area-inset-bottom, 0px))' }}>
          {renderPage()}
        </main>
        {/* Live revenue ticker — includes iOS home-bar inset */}
        <div style={{ position:'fixed', bottom:'calc(16px + env(safe-area-inset-bottom, 0px))', right:16, background:`${C.emerald}18`, border:`1px solid ${C.emerald}44`, borderRadius:10, padding:'8px 14px', zIndex:300 }}>
          <div style={{ fontSize:11, color:C.dim, fontFamily:"'IBM Plex Mono'", marginBottom:2 }}>LIVE REVENUE</div>
          <div style={{ fontFamily:"'Orbitron'", fontSize:16, color:C.emerald, fontWeight:700 }}>
            ${(totalRevenue/100).toFixed(2)} <span style={{ fontSize:11, color:C.dim }}>creator</span>
          </div>
        </div>
      </div>
    </AppCtx.Provider>
  );
}
