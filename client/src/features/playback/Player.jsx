import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createClockSync } from './clock.js';
import {
  computeDriftMs,
  decideCorrection,
  expectedPositionMs,
  getDriftSeverity,
  isFreshPlaybackState,
} from './drift.js';
import './player.css';

const PRELOAD_WINDOW_MS = 15_000;

function formatTime(ms) {
  const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function Player({ session, socket, room, media }) {
  const audioRef = useRef(null);
  const preloadAudioRef = useRef(null);
  const clockRef = useRef(null);
  const lastVersionRef = useRef(-1);
  const preloadedTrackIdRef = useRef(null);
  const playRequestedAtRef = useRef(null);

  const [trackMeta, setTrackMeta] = useState(null);
  const [audioUrl, setAudioUrl] = useState('');
  const [needsGesture, setNeedsGesture] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [driftMs, setDriftMs] = useState(0);
  const [displayPosMs, setDisplayPosMs] = useState(0);
  const [startLatencyMs, setStartLatencyMs] = useState(null);
  const [hostTelemetry, setHostTelemetry] = useState({});
  const [errorMsg, setErrorMsg] = useState('');

  const playback = room?.playback ?? null;
  const currentItem = playback?.currentItem ?? room?.currentItem ?? null;
  const trackId = playback?.trackId ?? null;
  const nextQueueTrackId = room?.queue?.items?.[0]?.trackId ?? null;

  const myMember = useMemo(
    () => room?.members?.find((m) => m.userId === session?.user?.id) ?? null,
    [room?.members, session?.user?.id]
  );
  const roomRole = myMember?.role ?? 'LISTENER';
  const canControl = roomRole === 'HOST' || roomRole === 'DJ';

  const addedByName = useMemo(() => {
    if (!currentItem?.addedBy) return 'Unknown';
    const member = room?.members?.find((m) => m.userId === currentItem.addedBy);
    return member?.name ?? currentItem.addedBy;
  }, [currentItem?.addedBy, room?.members]);

  const driftRef=useRef(0);
  const synchronize=useRef(null);
  synchronize.current=syncAudioToServer;
  // Clock sync lifecycle
  useEffect(() => {
    if (!socket) return undefined;
    const clock = createClockSync({ socket });
    clockRef.current = clock;
    clock.start();

    const onVisibility = () => {
      clock.handleVisibilityChange(document.visibilityState);
      if (document.visibilityState === 'visible') synchronize.current();
    };
    const onReconnect = () => {
      clock.handleReconnect();
      synchronize.current();
    };

    document.addEventListener('visibilitychange', onVisibility);
    socket.on?.('connect', onReconnect);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      socket.off?.('connect', onReconnect);
      clock.stop();
      clockRef.current = null;
    };
  }, [socket]);

  // Host-only drift telemetry listener
  useEffect(() => {
    if (!socket || roomRole !== 'HOST') return undefined;
    const onDriftUpdate = ({ userId, driftMs: remoteDrift }) => {
      if (!userId || !Number.isFinite(remoteDrift)) return;
      setHostTelemetry((prev) => ({ ...prev, [userId]: remoteDrift }));
    };
    socket.on?.('drift:update', onDriftUpdate);
    return () => socket.off?.('drift:update', onDriftUpdate);
  }, [socket, roomRole]);

  // Load metadata & authorized stream URL when trackId changes
  useEffect(() => {
    let cancelled = false;
    preloadedTrackIdRef.current = null;
    if (preloadAudioRef.current) {
      preloadAudioRef.current.src = '';
    }

    if (!trackId || !media) {
      setTrackMeta(null);
      setAudioUrl('');
      setDisplayPosMs(0);
      setErrorMsg('');
      return undefined;
    }

    (async () => {
      try {
        setErrorMsg('');
        const [meta, url] = await Promise.all([
          media.track(trackId),
          media.url(trackId, { code: room?.code, preview: false }),
        ]);
        if (cancelled) return;
        setTrackMeta(meta);
        setAudioUrl(url);
      } catch (err) {
        if (!cancelled) setErrorMsg(err?.message || 'Failed to load track audio');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [trackId, room?.code, media]);

  function syncAudioToServer() {
    const audio = audioRef.current;
    if (!audio || !playback || !playback.trackId) return;
    if (!isFreshPlaybackState(playback, lastVersionRef.current)) return;
    lastVersionRef.current = playback.version;

    const serverNow = clockRef.current ? clockRef.current.getServerNow() : Date.now();
    const targetMs = expectedPositionMs(playback, serverNow);
    const targetSec = targetMs / 1000;
    setDisplayPosMs(targetMs);

    // When starting or paused, align before sound begins. During continuous
    // playback leave smaller errors to the playback-rate correction loop.
    const threshold=audio.paused ? 20 : 500;
    if (audio.readyState>=1 && Math.abs((audio.currentTime || 0) * 1000 - targetMs) > threshold) {
      try {
        audio.currentTime = targetSec;
      } catch {
        // Ignore until metadata is ready
      }
    }

    if (playback.isPlaying) {
      if (!audio.paused || audio.readyState<2) return;
      playRequestedAtRef.current = performance.now();
      audio.play().then(
        () => {
          setNeedsGesture(false);
          if (playRequestedAtRef.current !== null) {
            setStartLatencyMs(Math.round(performance.now() - playRequestedAtRef.current));
            playRequestedAtRef.current = null;
          }
        },
        () => {
          setNeedsGesture(true);
        }
      );
    } else {
      audio.pause();
      audio.playbackRate = 1;
    }
  }

  useEffect(() => {
    synchronize.current();
  }, [playback?.version, playback?.isPlaying, playback?.positionMs, audioUrl]);

  // play() may resolve before the media clock actually starts advancing.
  // Measure the initial lag once per transport change, after the buffer starts.
  useEffect(()=>{
    if (!audioUrl || !playback?.isPlaying) return;
    const audio=audioRef.current;
    let firstPosition=null;
    const measurement=setInterval(()=>{
      if(audio.paused || audio.seeking || audio.readyState<3) return;
      const actual=audio.currentTime*1000;
      if(firstPosition===null){firstPosition=actual;return;}
      if(actual<=firstPosition+30)return;
      clearInterval(measurement);
      const expected=expectedPositionMs(playback,clockRef.current?.getServerNow() ?? Date.now());
      const lag=expected-actual;
      if(Math.abs(lag)>60){
        audio.currentTime=expected/1000;
        setStartLatencyMs(Math.max(0,Math.round(lag)));
      }
    },250);
    return ()=>clearInterval(measurement);
  },[audioUrl,playback?.version,playback?.isPlaying]);

  // 1-second drift loop + 15-second preload (Q-3 P1)
  useEffect(() => {
    if (!trackId) return undefined;
    const id = setInterval(() => {
      const audio = audioRef.current;
      if (!audio || !playback) return;
      const serverNow = clockRef.current ? clockRef.current.getServerNow() : Date.now();
      const expected = expectedPositionMs(playback, serverNow);
      setDisplayPosMs(expected);

      const d = computeDriftMs(audio.currentTime, playback, serverNow);
      driftRef.current=d;
      setDriftMs(d);

      const decision = decideCorrection(d, { isPlaying: playback.isPlaying, isBuffering: audio.readyState < 3 });
      if (decision.seek) {
        try {
          audio.currentTime = expected / 1000;
          audio.playbackRate = 1;
        } catch {
          // Ignore seek before ready
        }
      } else if (decision.mode === 'RATE' || decision.mode === 'RESTORE') {
        audio.playbackRate = decision.rate;
      }

      // Preload next queue item 15s before end
      const durationMs = trackMeta?.durationMs || 0;
      const remainingMs = durationMs > 0 ? durationMs - expected : Infinity;
      if (
        playback.isPlaying &&
        remainingMs <= PRELOAD_WINDOW_MS &&
        nextQueueTrackId &&
        preloadedTrackIdRef.current !== nextQueueTrackId &&
        media
      ) {
        preloadedTrackIdRef.current = nextQueueTrackId;
        media.url(nextQueueTrackId, { code: room?.code, preview: false }).then(
          (url) => {
            if (preloadedTrackIdRef.current === nextQueueTrackId && preloadAudioRef.current) {
              preloadAudioRef.current.src = url;
              preloadAudioRef.current.load();
            }
          },
          () => {}
        );
      }
    }, 1000);

    return () => clearInterval(id);
  }, [trackId, playback, isBuffering, trackMeta?.durationMs, nextQueueTrackId, room?.code, media]);

  // 5-second drift telemetry to server
  useEffect(() => {
    if (!socket || !room?.code || !trackId) return undefined;
    const id = setInterval(() => {
      socket.emit('client:drift', { driftMs: driftRef.current });
    }, 5000);
    return () => clearInterval(id);
  }, [socket, room?.code, trackId]);

  function sendCommand(action, extra = {}) {
    if (!socket || !canControl) return;
    socket.emit('playback:command', {
      action,
      expectedVersion: playback?.version ?? 0,
      ...extra,
    });
  }

  function handleGestureStart() {
    setNeedsGesture(false);
    syncAudioToServer();
  }

  const severity = getDriftSeverity(driftMs);
  const durationMs = trackMeta?.durationMs || 0;
  const progressPct = durationMs > 0 ? Math.min(100, (displayPosMs / durationMs) * 100) : 0;

  return (
    <section className="playback-card" aria-label="Synchronized audio player">
      <audio
        ref={audioRef}
        src={audioUrl || undefined}
        preload="auto"
        onLoadedMetadata={syncAudioToServer}
        onCanPlay={syncAudioToServer}
        onWaiting={() => setIsBuffering(true)}
        onStalled={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false);
          const audio=audioRef.current;
          const target=expectedPositionMs(playback,clockRef.current?.getServerNow() ?? Date.now());
          if(audio && playback?.isPlaying && Math.abs(audio.currentTime*1000-target)>60) audio.currentTime=target/1000;
        }}
      />
      <audio ref={preloadAudioRef} preload="auto" hidden />

      {needsGesture && (
        <div className="playback-gesture-overlay" role="dialog" aria-modal="true" aria-label="Start synchronized audio">
          <button
            type="button"
            className="playback-gesture-btn"
            onClick={handleGestureStart}
            aria-label="Tap to start listening"
          >
            Tap to start listening
          </button>
        </div>
      )}

      <div className="playback-header">
        {trackMeta?.coverUrl ? (
          <img className="playback-cover" src={trackMeta.coverUrl} alt={trackMeta.title || 'Track cover'} />
        ) : (
          <div className="playback-cover playback-cover-empty" aria-hidden="true">♪</div>
        )}
        <div className="playback-meta">
          <h3 className="playback-title">{trackMeta?.title || (trackId ? 'Loading track…' : 'Player idle')}</h3>
          <p className="playback-artist">{trackMeta?.artist || 'Add a track to the queue and press Play'}</p>
          {trackMeta?.licence && <p className="playback-licence">{trackMeta.licence} · Added by {addedByName}</p>}
        </div>
        <span className={`playback-drift playback-drift-${severity}`} title="Local sync drift">
          {driftMs >= 0 ? `+${driftMs}` : driftMs} ms
        </span>
      </div>

      {errorMsg && <p className="playback-error" role="alert">{errorMsg}</p>}

      <div className="playback-progress-wrap">
        <span className="playback-time">{formatTime(displayPosMs)}</span>
        <input
          type="range"
          min={0}
          max={durationMs || 100}
          value={Math.min(displayPosMs, durationMs || 100)}
          disabled={!canControl || !trackId || !durationMs}
          onChange={(e) => sendCommand('SEEK', { positionMs: Number(e.target.value) })}
          aria-label="Seek track position"
          style={{ '--progress': `${progressPct}%` }}
        />
        <span className="playback-time">{formatTime(durationMs)}</span>
      </div>

      <div className="playback-controls">
        <button
          type="button"
          disabled={!canControl}
          onClick={() => sendCommand(playback?.isPlaying ? 'PAUSE' : 'PLAY')}
        >
          {playback?.isPlaying ? 'Pause' : 'Play'}
        </button>
        <button
          type="button"
          disabled={!canControl || !trackId}
          onClick={() => sendCommand('SKIP')}
        >
          Skip
        </button>
        {startLatencyMs !== null && (
          <span className="playback-latency">Start: {startLatencyMs} ms</span>
        )}
      </div>

      {roomRole === 'HOST' && Object.keys(hostTelemetry).length > 0 && (
        <div className="playback-telemetry">
          <strong>Room Drift (Host)</strong>
          <ul>
            {Object.entries(hostTelemetry).map(([uid, ms]) => (
              <li key={uid}>{uid}: {ms >= 0 ? `+${ms}` : ms} ms</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
