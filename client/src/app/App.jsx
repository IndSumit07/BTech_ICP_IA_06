import React from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { AppProvider, useAppContext } from "./context.jsx";
import { loadFeatures } from "./featureRegistry.js";
import { RoomPage } from "./RoomPage.jsx";

function BrandMark() {
  return (
    <svg
      width="28"
      height="28"
      viewBox="0 0 64 64"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="64" height="64" rx="16" fill="#121824" stroke="#2b3850" strokeWidth="2" />
      <circle cx="32" cy="32" r="22" fill="none" stroke="#1ed760" strokeWidth="4" />
      <path
        d="M18 32h6l4-11 6 22 5-15 4 4h5"
        fill="none"
        stroke="#f0f6fc"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function FeatureMissing({ name, owner }) {
  return (
    <section className="ps-card">
      <h1>{name}</h1>
      <p className="ps-alert">
        Waiting for {owner} to publish this module to <code>main</code>.
      </p>
    </section>
  );
}

function AuthGate({ title, features, sharedProps }) {
  const Auth = features.rooms?.Auth;
  return (
    <section className="ps-card">
      <h1>{title}</h1>
      <p>Sign in with your PulseSync account to continue.</p>
      {Auth ? (
        <Auth {...sharedProps} />
      ) : (
        <p className="ps-alert">
          Authentication UI is provided by M1 (<code>features/rooms</code>).
        </p>
      )}
    </section>
  );
}

export function AppRoutes({ features }) {
  const location = useLocation();
  const {
    session,
    api,
    socket,
    socketConnected,
    room,
    media,
    navigate,
    onSessionChange,
  } = useAppContext();

  const sharedProps = {
    session,
    api,
    socket,
    room,
    media,
    navigate,
    onSessionChange,
  };

  const Home = features.rooms?.Home;
  const Auth = features.rooms?.Auth;
  const AdminModeration = features.rooms?.AdminModeration;
  const Profile = features.community?.Profile;
  const Library = features.library?.Library;
  const Admin = features.library?.Admin;

  async function handleSignOut() {
    try {
      if (session?.token) {
        await api("/auth/logout", { method: "POST" });
      }
    } catch {
      // Clear local session regardless of server logout failure
    } finally {
      onSessionChange(null);
      navigate("/");
    }
  }

  return (
    <div className="ps-shell">
      <header className="ps-header">
        <div className="ps-header-inner">
          <NavLink className="ps-brand" to="/">
            <BrandMark />
            <span>PulseSync</span>
          </NavLink>

          <nav className="ps-nav" aria-label="Primary navigation">
            <NavLink
              to="/"
              end
              className="ps-nav-link"
              aria-current={location.pathname === "/" ? "page" : undefined}
            >
              Rooms
            </NavLink>
            <NavLink
              to="/library"
              className="ps-nav-link"
              aria-current={
                location.pathname === "/library" ? "page" : undefined
              }
            >
              Library
            </NavLink>
            <NavLink
              to="/me"
              className="ps-nav-link"
              aria-current={location.pathname === "/me" ? "page" : undefined}
            >
              Profile
            </NavLink>
            {session?.user?.role === "ADMIN" && (
              <NavLink
                to="/admin"
                className="ps-nav-link"
                aria-current={
                  location.pathname === "/admin" ? "page" : undefined
                }
              >
                Admin
              </NavLink>
            )}
          </nav>

          <div className="ps-user-bar">
            {session?.user ? (
              <>
                <span
                  className={`ps-badge ${socketConnected ? "ps-badge--live" : ""}`}
                >
                  {session.user.name} · {session.user.role}
                </span>
                <button type="button" onClick={handleSignOut}>
                  Sign out
                </button>
              </>
            ) : (
              null
            )}
          </div>
        </div>
      </header>

      <main className="ps-main" id="main-content">
        <Routes>
          <Route
            path="/"
            element={
              session?.token ? (
                Home ? (
                  <Home {...sharedProps} />
                ) : (
                  <FeatureMissing name="Rooms Home" owner="M1" />
                )
              ) : Auth ? (
                <section className="ps-entry">
                  <div className="ps-entry-art">
                    <div className="ps-record" aria-hidden="true"><span/></div>
                    <div className="ps-entry-caption"><h1>Listen together.</h1><p>One shared queue. Everyone in sync.</p></div>
                  </div>
                  <Auth {...sharedProps} />
                </section>
              ) : (
                <FeatureMissing name="Sign in & Rooms" owner="M1" />
              )
            }
          />
          <Route
            path="/room/:code"
            element={<RoomPage features={features} />}
          />
          <Route
            path="/library"
            element={
              Library ? (
                <Library {...sharedProps} />
              ) : (
                <FeatureMissing name="Licensed Music Library" owner="M4" />
              )
            }
          />
          <Route
            path="/me"
            element={
              !session?.token ? (
                <AuthGate
                  title="Your Listening Profile"
                  features={features}
                  sharedProps={sharedProps}
                />
              ) : Profile ? (
                <Profile {...sharedProps} />
              ) : (
                <FeatureMissing name="Listening Profile" owner="M3" />
              )
            }
          />
          <Route
            path="/admin"
            element={
              !session?.token ? (
                <AuthGate
                  title="Admin Console"
                  features={features}
                  sharedProps={sharedProps}
                />
              ) : session.user?.role !== "ADMIN" ? (
                <section className="ps-card" role="alert">
                  <h1>Admin access required</h1>
                  <p>
                    Only platform administrators may access library uploads and
                    moderation tools.
                  </p>
                </section>
              ) : Admin ? (
                <Admin {...sharedProps} AdminModeration={AdminModeration} />
              ) : (
                <FeatureMissing name="Admin Console" owner="M4" />
              )
            }
          />
          <Route
            path="*"
            element={
              <section className="ps-card">
                <h1>Page not found</h1>
                <p>The requested view does not exist.</p>
                <button
                  type="button"
                  className="ps-btn-primary"
                  onClick={() => navigate("/")}
                >
                  Back to Rooms
                </button>
              </section>
            }
          />
        </Routes>
      </main>
    </div>
  );
}

export function App({
  featureOverrides,
  initialSession,
  initialRoom,
  socketFactory,
  fetchImpl,
} = {}) {
  const features = loadFeatures(featureOverrides);
  return (
    <AppProvider
      initialSession={initialSession}
      initialRoom={initialRoom}
      socketFactory={socketFactory}
      fetchImpl={fetchImpl}
    >
      <AppRoutes features={features} />
    </AppProvider>
  );
}

export default App;
