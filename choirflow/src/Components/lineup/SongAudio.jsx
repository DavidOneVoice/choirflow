import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { uploadAudioToCloudinary } from "../../lib/cloudinaryUpload";
import "./audio.css";

export default function SongAudio({ song, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="cf-clip"
        aria-label={"Audio for " + song.name}
        onClick={() => setOpen(true)}
      >
        {song.url ? "✓ Audio" : "+ Audio"}
      </button>
      {open &&
        createPortal(
          <Recorder
            song={song}
            close={() => setOpen(false)}
            save={(url) => {
              onChange(url);
              setOpen(false);
            }}
          />,
          document.body,
        )}
    </>
  );
}

function Recorder({ song, close, save }) {
  const dialog = useRef(null);
  const recorder = useRef(null);
  const preview = useRef(null);
  const [phase, setPhase] = useState("");
  const [clip, setClip] = useState(null);
  const [error, setError] = useState("");
  const [src, setSrc] = useState(song.url);

  useEffect(() => {
    const el = dialog.current;
    el.showModal();
    return () => {
      recorder.current?.stream.getTracks().forEach((t) => t.stop());
      el.close();
    };
  }, []);
  useEffect(() => {
    if (!clip) return;
    const url = URL.createObjectURL(clip);
    setSrc(url);
    return () => URL.revokeObjectURL(url);
  }, [clip]);

  async function record() {
    preview.current?.pause();
    setError("");
    setPhase("Opening microphone…");
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!dialog.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mic = new MediaRecorder(stream);
      recorder.current = mic;
      const chunks = [];
      mic.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      mic.onerror = () => setError("Recording interrupted. Try again.");
      mic.onstop = () => {
        clearTimeout(timer);
        stream.getTracks().forEach((t) => t.stop());
        setPhase("");
        if (!dialog.current) return;
        if (!chunks.length) return setError("No audio captured. Try again.");
        const type = mic.mimeType || chunks[0].type;
        const ext = type.includes("mp4")
          ? "m4a"
          : type.includes("ogg")
            ? "ogg"
            : "webm";
        setClip(new File(chunks, "cue." + ext, { type }));
      };
      mic.start();
      const timer = setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 30000);
      setPhase("Recording");
    } catch {
      stream?.getTracks().forEach((t) => t.stop());
      setPhase("");
      setError("Check microphone permission or choose an audio file.");
    }
  }

  async function attach() {
    setPhase("Uploading…");
    setError("");
    try {
      const result = await uploadAudioToCloudinary(clip);
      if (!result.secure_url) throw Error();
      save(result.secure_url);
    } catch {
      setError("Upload failed. Retry or cancel to keep the original.");
      setPhase("");
    }
  }

  return (
    <dialog
      className="cf-rec"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (phase !== "Uploading…") close();
      }}
    >
      <h2>{song.name || "Song audio"}</h2>
      <p>Record up to 30 seconds or choose an audio file.</p>
      {src && !phase && <audio ref={preview} controls src={src} />}
      {phase && <p role="status">{phase}</p>}
      {error && <p role="alert">{error}</p>}
      {phase === "Recording" && (
        <button onClick={() => recorder.current.stop()}>Stop recording</button>
      )}
      {!phase && (
        <>
          <button onClick={record}>Record</button>
          <input
            type="file"
            accept="audio/*"
            aria-label="Choose audio"
            onChange={(e) => {
              const file = e.target.files[0];
              if (!file) return;
              if (
                file.size > 10 * 1024 * 1024 ||
                !file.type.startsWith("audio/")
              ) {
                setError("Choose an audio file up to 10 MB.");
                setClip(null);
                setSrc(song.url);
                return;
              }
              setError("");
              setClip(file);
            }}
          />
          <p>
            Attach uploads to Cloudinary. Anyone with the clip link can listen.
            Save the lineup to keep your changes.
          </p>
          {clip && <button onClick={attach}>Attach audio</button>}
          {song.url && <button onClick={() => save("")}>Detach audio</button>}
        </>
      )}
      <button disabled={phase === "Uploading…"} onClick={close}>
        Cancel
      </button>
    </dialog>
  );
}
