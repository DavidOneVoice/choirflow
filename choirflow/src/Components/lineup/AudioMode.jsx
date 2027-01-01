import SkipPrevious from "@mui/icons-material/SkipPreviousRounded";
import SkipNext from "@mui/icons-material/SkipNextRounded";
import Replay from "@mui/icons-material/ReplayRounded";
import Play from "@mui/icons-material/PlayArrowRounded";
import Headphones from "@mui/icons-material/HeadphonesRounded";
import Stop from "@mui/icons-material/StopRounded";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { makeCues } from "./cues";
import "./audio.css";

export default function AudioMode({ lineup }) {
  const [open, setOpen] = useState(false);
  const cues = makeCues(lineup);
  if (!cues.length) return null;
  return (
    <>
      <button className="btn primary cf-start" onClick={() => setOpen(true)}>
        <Headphones /> Audio Mode
      </button>
      {open &&
        createPortal(
          <Stage lineup={lineup} cues={cues} close={() => setOpen(false)} />,
          document.body,
        )}
    </>
  );
}

const synth = window.speechSynthesis;
const defaults = {
  recorded: false,
  voice: "",
  rate: 1,
  key: false,
  buzz: true,
  awake: true,
};
function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key));
  } catch {
    return null;
  }
}
function write(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* optional */
  }
}
function silence(player) {
  player.token++;
  player.cancelCue?.();
  player.cancelCue=null;
  player.audio?.pause();
  player.audio = null;
  synth?.cancel();
}

// Invalidate a saved position when the order changes, without caching clip URLs.
function orderId(cues) {
  let hash = 0;
  for (const char of JSON.stringify(cues))
    hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  return hash;
}

function Stage({ lineup, cues, close }) {
  const signature = orderId(cues);
  const memory = "choirflow:position:" + lineup.id;
  const [position, setPosition] = useState(() => {
    const saved = read(memory);
    return saved?.signature === signature && cues[saved.index]
      ? saved.index
      : 0;
  });
  const [prefs, update] = useState(() => ({
    ...defaults,
    ...read("choirflow:voice"),
  }));
  const [settings, toggle] = useState(false);
  const [started, start] = useState(false);
  const [status, report] = useState("");
  const [awake, setAwake] = useState(false);
  const [voices, setVoices] = useState(() => synth?.getVoices() || []);
  const dialog = useRef(null);
  const player = useRef({ token: 0 });
  const touch = useRef(null);
  const cue = cues[position];

  useEffect(() => {
    const el = dialog.current;
    const current = player.current;
    el.showModal();
    if (!synth && window.Worker) {
      current.worker = new Worker(
        new URL("./voice.worker.js", import.meta.url),
        { type: "module" },
      );
      current.worker.postMessage({});
    }
    const refresh = () => setVoices(synth.getVoices());
    synth?.addEventListener("voiceschanged", refresh);
    return () => {
      clearTimeout(touch.current?.timer);
      silence(current);
      current.worker?.terminate();
      current.worker = null;

      synth?.removeEventListener("voiceschanged", refresh);
      el.close();
    };
  }, []);

  useEffect(() => {
    let lock,
      disposed = false;
    async function request() {
      if (!prefs.awake || document.hidden || !navigator.wakeLock) return;
      try {
        const acquired = await navigator.wakeLock.request("screen");
        if (disposed) return acquired.release();
        lock = acquired;
        setAwake(true);
        lock.addEventListener("release", () => {
          if (!disposed) setAwake(false);
        });
      } catch {
        setAwake(false);
      }
    }
    request();
    document.addEventListener("visibilitychange", request);
    return () => {
      disposed = true;
      lock?.release();
      document.removeEventListener("visibilitychange", request);
    };
  }, [prefs.awake]);

  function stop() {
    silence(player.current);
    report("");
  }

  function speak(text, token, done) {
    if (token !== player.current.token) return;
    const current = player.current;
    function builtIn() {
      if (token !== current.token) return;
      current.cancelCue?.();
      const abort = new AbortController();
      const active = () => token === current.token && !abort.signal.aborted;
      let url, timer, online = false;
      const cancel = () => {
        abort.abort();
        clearTimeout(timer);
        if(url) URL.revokeObjectURL(url);
      };
      current.cancelCue = cancel;
      function fail(message) {
        if(!active())return;
        cancel();
        current.audio?.pause();
        report(message);
      }
      function playWav(buffer) {
        if(!active())return;
        clearTimeout(timer);
        url = URL.createObjectURL(new Blob([buffer],{type:"audio/wav"}));
        const audio = new Audio(url);
        current.audio = audio;
        audio.playbackRate = Number(prefs.rate);
        const blocked = () => fail("Playback did not start. Tap Repeat to retry.");
        timer = setTimeout(blocked, 4000);
        audio.onerror = blocked;
        audio.onplaying = () => {
          if(!active())return audio.pause();
          clearTimeout(timer);
          report("");
        };
        audio.onended = () => {
          if(!active())return;
          cancel();
          done?.();
        };
        audio.play().catch(blocked);
      }
      async function serverCue() {
        if(!active() || online)return;
        online=true;
        clearTimeout(timer);
        report("Loading spoken cue…");
        const unavailable=()=>fail("Voice unavailable. Check your connection and tap Repeat.");
        timer=setTimeout(unavailable,8000);
        try {
          const response=await fetch("/.netlify/functions/spoken-cue",{
            method:"POST",headers:{"Content-Type":"application/json"},
            body:JSON.stringify({text}),signal:abort.signal
          });
          if(!response.ok || !response.headers.get("content-type")?.includes("audio/wav"))return unavailable();
          playWav(await response.arrayBuffer());
        } catch { unavailable(); }
      }
      try {
        current.worker ??= new Worker(new URL("./voice.worker.js",import.meta.url),{type:"module"});
        const worker=current.worker;
        report("Preparing voice…");
        timer=setTimeout(serverCue,3500);
        worker.onerror=()=>{
          worker.terminate();
          current.worker=null;
          serverCue();
        };
        worker.onmessage=({data})=>{
          if(!active() || online || data.token!==token)return;
          if(data.error)return serverCue();
          playWav(data.buffer);
        };
        worker.postMessage({text,token});
      } catch { serverCue(); }
    }
    if (!synth || !window.SpeechSynthesisUtterance || prefs.voice === "local")
      return builtIn();
    const message = new SpeechSynthesisUtterance(text);
    message.voice = voices.find((v) => v.voiceURI === prefs.voice) || null;
    message.rate = Number(prefs.rate);
    message.onend = () => {
      if (token === player.current.token) done?.();
    };
    message.onerror = builtIn;
    try {
      synth.speak(message);
    } catch {
      builtIn();
    }
  }

  function play(index) {
    const item = cues[index];
    if (!item) return;
    stop();
    const current = player.current;
    const token = current.token;
    start(true);
    setPosition(index);
    write(memory, { index: item.end ? 0 : index, signature });
    if (prefs.buzz) navigator.vibrate?.(25);
    function announce() {
      if (token !== current.token) return;
      if (!prefs.recorded || !item.url) return speak(item.name, token);
      const audio = new Audio(item.url);
      current.audio = audio;
      function fallback() {
        if (token !== current.token || current.audio !== audio) return;
        audio.pause();
        current.audio = null;
        report("Clip unavailable. Reading the title.");
        speak(item.name, token);
      }
      audio.onerror = fallback;
      audio.play().catch(fallback);
      setTimeout(() => {
        if (!audio.currentTime && !audio.ended) fallback();
      }, 4500);
    }
    if (!started && prefs.key && lineup.key && !item.heading && !item.end) {
      speak("Key " + lineup.key.replace("#", " sharp"), token, announce);
    } else announce();
  }

  function release(e) {
    const point = touch.current;
    clearTimeout(point?.timer);
    touch.current = null;
    if (!point || point.id !== e.pointerId) return;
    const dx = e.clientX - point.x,
      dy = e.clientY - point.y;
    if (e.timeStamp - point.time >= 550) return;
    if (Math.abs(dx) > 42 && Math.abs(dx) > Math.abs(dy) * 1.3)
      play(position + (dx < 0 ? 1 : -1));
    else if (Math.hypot(dx, dy) < 16 && e.timeStamp - point.time < 550)
      play(position);
  }

  function change(field, value) {
    stop();
    const next = { ...prefs, [field]: value };
    update(next);
    write("choirflow:voice", next);
  }

  return (
    <dialog
      ref={dialog}
      className="cf-stage"
      onCancel={(e) => {
        e.preventDefault();
        if (settings) {
          stop();
          toggle(false);
        } else close();
      }}
    >
      <header>
        <button onClick={close}>‹ Exit</button>
        <b>Audio Mode</b>
        <button
          onClick={() => {
            stop();
            toggle(!settings);
          }}
        >
          {settings ? "Done" : "Settings"}
        </button>
      </header>
      <small>
        {lineup.title} · Key {lineup.key}
      </small>
      {settings ? (
        <section className="cf-options">
          <label>
            Playback
            <select
              value={prefs.recorded ? "clips" : "speech"}
              onChange={(e) => change("recorded", e.target.value === "clips")}
            >
              <option value="speech">Speak titles</option>
              <option value="clips">My recordings first</option>
            </select>
          </label>
          <small>Missing clips and section headings use speech.</small>
          <label>
            Voice
            <select
              value={prefs.voice}
              onChange={(e) => change("voice", e.target.value)}
            >
              {synth && <option value="">Device default</option>}
              <option value="local">ChoirFlow English</option>
              {voices.map((v) => (
                <option key={v.voiceURI} value={v.voiceURI}>
                  {v.name} · {v.lang}
                </option>
              ))}
            </select>
          </label>
          <label>
            Speed · {prefs.rate}×{" "}
            <input
              type="range"
              min=".6"
              max="1.6"
              step=".1"
              value={prefs.rate}
              onChange={(e) => change("rate", e.target.value)}
            />
          </label>
          {Object.entries({
            key: "Announce key on start",
            buzz: "Vibrate on cue",
            awake: "Keep screen awake",
          }).map(([field, label]) => (
            <label key={field}>
              <input
                type="checkbox"
                checked={prefs[field]}
                onChange={(e) => change(field, e.target.checked)}
              />{" "}
              {label}
            </label>
          ))}
          <button
            onClick={() => {
              stop();
              speak("ChoirFlow audio test", player.current.token);
            }}
          >
            Test audio
          </button>
          <button
            onClick={() => {
              stop();
              setPosition(0);
              start(false);
              write(memory, null);
              toggle(false);
            }}
          >
            Reset to first song
          </button>
        </section>
      ) : (
        <>
          <div
            className="cf-pad"
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (!e.isPrimary) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              touch.current = {
                timer: setTimeout(stop, 550),
                x: e.clientX,
                y: e.clientY,
                time: e.timeStamp,
                id: e.pointerId,
              };
            }}
            onPointerCancel={() => {
              clearTimeout(touch.current?.timer);
              touch.current = null;
            }}
            onPointerUp={release}
          >
            <strong>{cue.heading ? "Next section" : cue.section}</strong>
            {cue.number && (
              <span>
                {cue.number} of {cue.count}
              </span>
            )}
            <h1>{cue.name}</h1>
            <div aria-hidden="true" className="cf-wave">
              {[
                3, 6, 11, 6, 18, 25, 12, 34, 20, 10, 24, 44, 31, 16, 26, 12, 32,
                20, 9, 14, 7, 4,
              ].map((height, i) => (
                <i key={i} style={{ height }} />
              ))}
            </div>
            {cue.heading && (
              <span>
                {cue.count} {cue.count === 1 ? "song" : "songs"}
              </span>
            )}
            <small>
              {prefs.recorded && cue.url ? "My recording" : "Spoken cue"}
            </small>
          </div>
          <footer>
            <button disabled={!position} onClick={() => play(position - 1)}>
              <SkipPrevious fontSize="large" />
              Previous
            </button>
            <button className="cf-play" onClick={() => play(position)}>
              {started ? <Replay /> : <Play />}
              {started ? "Repeat" : position ? "Resume" : "Play"}
            </button>
            <button disabled={cue.end} onClick={() => play(position + 1)}>
              <SkipNext fontSize="large" />
              Next
            </button>
          </footer>
          <small>Swipe left for next · Right for previous</small>
          <small>Tap to repeat · Hold to stop</small>
          <button className="cf-stop" onClick={stop}>
            <Stop />
            Stop audio
          </button>
        </>
      )}
      <small role="status">
        {status || (prefs.awake && awake ? "Screen awake" : "Screen may lock")}
      </small>
    </dialog>
  );
}
