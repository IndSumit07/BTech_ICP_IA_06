import React, { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { useAppContext } from "./context.jsx";

const TABS = [
  { id: "queue", label: "Queue" },
  { id: "picker", label: "Add tracks" },
  { id: "members", label: "Members" },
  { id: "chat", label: "Chat" },
  { id: "history", label: "History" },
];

function MissingFeature({ name, owner }) {
  return (
    <div className="ps-alert" role="status">
      <strong>{name}</strong> is awaiting {owner} integration on <code>main</code>.
    </div>
  );
}

export function RoomPage({ features }) {
  const { code } = useParams();
  const {
    session,
    api,
    socket,
    socketConnected,
    room,
    roomError,
    media,
    navigate,
    onSessionChange,
    joinRoom,
    leaveRoom,
  } = useAppContext();

  const [activeTab, setActiveTab] = useState("queue");
  const [guestName,setGuestName]=useState("");
  const [guestError,setGuestError]=useState("");
  async function joinAsGuest(event){
    event.preventDefault();
    try{onSessionChange(await api("/auth/guest",{method:"POST",body:{name:guestName.trim()}}));}
    catch(err){setGuestError(err.message);}
  }
  const [copied, setCopied] = useState(false);
  const tabRefs = useRef([]);
  const pickerInputRef = useRef(null);

  useEffect(() => {
    if (!session?.token || !code) return undefined;
    joinRoom(code);
    return () => {
      leaveRoom();
    };
  }, [code, session?.token, joinRoom, leaveRoom]);

  // Room keyboard shortcuts: numbers 1-5 switch mobile tabs, '/' focuses track search
  useEffect(() => {
    function handleKeyDown(e) {
      const tag = e.target?.tagName;
      if (
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        e.target?.isContentEditable
      ) {
        return;
      }
      if (e.key === "/") {
        e.preventDefault();
        setActiveTab("picker");
        setTimeout(() => pickerInputRef.current?.focus(), 0);
      } else if (["1", "2", "3", "4", "5"].includes(e.key)) {
        const next = TABS[Number(e.key) - 1];
        if (next) setActiveTab(next.id);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  if (!session?.token) {
    const Auth = features.rooms?.Auth;
    return (
      <section className="ps-card">
        <h1>Sign in to join room {code}</h1>
        <form onSubmit={joinAsGuest}><label>Guest name <input required minLength={2} maxLength={50} value={guestName} onChange={e=>setGuestName(e.target.value)}/></label> <button>Join as guest</button></form>
        {guestError&&<p role="alert">{guestError}</p>}
        {Auth ? (
          <Auth
            session={session}
            api={api}
            socket={socket}
            room={room}
            media={media}
            navigate={navigate}
            onSessionChange={onSessionChange}
          />
        ) : (
          <button
            type="button"
            className="ps-btn-primary"
            onClick={() => navigate("/")}
          >
            Go to sign in
          </button>
        )}
      </section>
    );
  }

  const sharedProps = {
    session,
    api,
    socket,
    room,
    media,
    navigate,
    onSessionChange,
  };

  const Player = features.playback?.Player;
  const ReactionOverlay = features.community?.ReactionOverlay;
  const Queue = features.community?.Queue;
  const Chat = features.community?.Chat;
  const RoomHistory = features.community?.RoomHistory;
  const Members = features.rooms?.Members;
  const TrackPicker = features.library?.TrackPicker;

  async function copyInvite() {
    try {
      const inviteUrl = `${window.location.origin}/room/${encodeURIComponent(code)}`;
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  function handleTabKeyDown(e, idx) {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = (idx + 1) % TABS.length;
      setActiveTab(TABS[next].id);
      tabRefs.current[next]?.focus();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = (idx - 1 + TABS.length) % TABS.length;
      setActiveTab(TABS[prev].id);
      tabRefs.current[prev]?.focus();
    }
  }

  return (
    <div className="ps-room-page">
      <div className="ps-room-header">
        <div>
          <h1 className="ps-room-title">
            {room?.name || `Room ${code}`}{" "}
            <span className="ps-badge">#{code}</span>
          </h1>
          <span
            className={`ps-badge ${socketConnected ? "ps-badge--live" : "ps-badge--warn"}`}
          >
            {socketConnected ? "Live sync connected" : "Connecting live sync…"}
          </span>
        </div>
        <div className="ps-room-actions">
          <button type="button" onClick={copyInvite}>
            {copied ? "Invite copied" : "Copy invite link"}
          </button>
          <button
            type="button"
            onClick={() => {
              leaveRoom();
              navigate("/");
            }}
          >
            Leave room
          </button>
        </div>
      </div>

      {roomError && (
        <div className="ps-alert ps-alert--error" role="alert">
          {roomError}
        </div>
      )}

      {!room ? (
        <div className="ps-card" role="status">
          Joining room <strong>{code}</strong>…
        </div>
      ) : (
        <div className="ps-room-layout">
          {/* Primary player column — always first on mobile */}
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem", minWidth: 0 }}>
            <section
              className="ps-card ps-player-stage"
              aria-label="Synchronized player"
            >
              {Player ? (
                <Player {...sharedProps} />
              ) : (
                <MissingFeature name="Synchronized Player" owner="M2" />
              )}
              {ReactionOverlay && <ReactionOverlay {...sharedProps} />}
            </section>

            {/* Mobile-only tabs for Queue / Add tracks / Members / Chat / History */}
            <section className="ps-card ps-mobile-tabs-panel">
              <div className="ps-tablist" role="tablist" aria-label="Room sections">
                {TABS.map((tab, idx) => (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    id={`tab-${tab.id}`}
                    aria-selected={activeTab === tab.id}
                    aria-controls={`panel-${tab.id}`}
                    className="ps-tab"
                    onClick={() => setActiveTab(tab.id)}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div
                role="tabpanel"
                id={`panel-${activeTab}`}
                aria-labelledby={`tab-${activeTab}`}
              >
                {activeTab === "queue" &&
                  (Queue ? (
                    <Queue {...sharedProps} />
                  ) : (
                    <MissingFeature name="Queue" owner="M3" />
                  ))}
                {activeTab === "picker" &&
                  (TrackPicker ? (
                    <TrackPicker {...sharedProps} searchInputRef={pickerInputRef} />
                  ) : (
                    <MissingFeature name="TrackPicker" owner="M4" />
                  ))}
                {activeTab === "members" &&
                  (Members ? (
                    <Members {...sharedProps} />
                  ) : (
                    <MissingFeature name="Members" owner="M1" />
                  ))}
                {activeTab === "chat" &&
                  (Chat ? (
                    <Chat {...sharedProps} />
                  ) : (
                    <MissingFeature name="Chat" owner="M3" />
                  ))}
                {activeTab === "history" &&
                  (RoomHistory ? (
                    <RoomHistory {...sharedProps} />
                  ) : (
                    <MissingFeature name="Room History" owner="M3" />
                  ))}
              </div>
            </section>

            {/* Desktop Queue beside TrackPicker */}
            <div className="ps-desktop-grid">
              <div className="ps-queue-picker-split">
                <section className="ps-card">
                  {Queue ? (
                    <Queue {...sharedProps} />
                  ) : (
                    <MissingFeature name="Queue" owner="M3" />
                  )}
                </section>
                <section className="ps-card">
                  {TrackPicker ? (
                    <TrackPicker {...sharedProps} searchInputRef={pickerInputRef} />
                  ) : (
                    <MissingFeature name="TrackPicker" owner="M4" />
                  )}
                </section>
              </div>
              <section className="ps-card">
                {RoomHistory ? (
                  <RoomHistory {...sharedProps} />
                ) : (
                  <MissingFeature name="Room History" owner="M3" />
                )}
              </section>
            </div>
          </div>

          {/* Desktop side column: Members + Chat */}
          <aside className="ps-desktop-grid" aria-label="Room community">
            <section className="ps-card">
              {Members ? (
                <Members {...sharedProps} />
              ) : (
                <MissingFeature name="Members" owner="M1" />
              )}
            </section>
            <section className="ps-card">
              {Chat ? (
                <Chat {...sharedProps} />
              ) : (
                <MissingFeature name="Chat" owner="M3" />
              )}
            </section>
          </aside>
        </div>
      )}
    </div>
  );
}
