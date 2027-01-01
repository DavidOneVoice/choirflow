import { wavRecorder } from "./wavRecorder";
import Mic from "@mui/icons-material/MicRounded";
import Upload from "@mui/icons-material/FileUploadOutlined";
import Stop from "@mui/icons-material/StopRounded";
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
        <Mic fontSize="small" />
        {song.url ? "Edit audio" : "Add audio"}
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
      if (recorder.current?.state === "recording") recorder.current.stop();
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

  const [seconds, setSeconds] = useState(0);
  const fileInput = useRef(null);
  useEffect(() => {
    if (phase !== "Recording") return;
    const interval = setInterval(() => setSeconds((n) => n + 1), 1000);
    return () => clearInterval(interval);
  }, [phase]);

  async function record() {
    setSeconds(0);
    preview.current?.pause();
    setError("");
    setPhase("Opening microphone…");
    let stream;
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        setPhase("");
        return setError(
          "This app cannot open the microphone. Upload a saved voice note.",
        );
      }
      const request = () =>
        navigator.mediaDevices.getUserMedia({ audio: true });
      try {
        stream = await request();
      } catch (error) {
        if (error.name !== "NotAllowedError") throw error;
        setPhase("Allow microphone access in Android…");
        // The wrapper denies WebView's first request before asking Android.
        for (let i = 0; i < 40 && dialog.current; i++) {
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (!dialog.current) return;
          const permission = await navigator.permissions
            ?.query({ name: "microphone" })
            .catch(() => null);
          if (
            permission?.state === "granted" ||
            (i >= 4 && document.hasFocus())
          )
            break;
        }
        if (!dialog.current) return;
        stream = await request();
      }
      if (!dialog.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
      ].find((type) => window.MediaRecorder?.isTypeSupported?.(type));
      let mic;
      try {
        mic = new MediaRecorder(stream, mimeType ? { mimeType } : {});
      } catch {
        mic = wavRecorder(stream);
      }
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
        const ext = type.includes("wav")
          ? "wav"
          : type.includes("mp4")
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
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      setPhase("");
      setError(
        error.name === "NotAllowedError"
          ? "Open Android Settings → Apps → ChoirFlow → Permissions → Microphone. Allow while using the app, then tap Record again."
          : error.name === "NotReadableError"
            ? "Microphone busy. Close other recording apps and try again."
            : "Could not start recording (" +
              error.name +
              "). You can still upload a voice note.",
      );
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
      <strong>SONG AUDIO</strong>
      <h2>{song.name || "Song audio"}</h2>
      <p>Record up to 30 seconds or upload a clip.</p>
      {src && !phase && <audio ref={preview} controls src={src} />}
      {phase && (
        <p className="cf-progress" role="status">
          {phase}
          {phase === "Recording" &&
            " · 0:" + String(seconds).padStart(2, "0") + " / 0:30"}
        </p>
      )}
      {error && <p role="alert">{error}</p>}
      {phase === "Recording" && (
        <button className="cf-end" onClick={() => recorder.current.stop()}>
          <Stop />
          Stop recording
        </button>
      )}
      {!phase && (
        <>
          <div className="cf-actions">
            <button className="cf-main" onClick={record}>
              <Mic />
              Record
            </button>
            <button onClick={() => fileInput.current.click()}>
              <Upload />
              Upload
            </button>
          </div>
          <input
            ref={fileInput}
            hidden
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
            {clip && (
              <b>
                {clip.name}
                <br />
              </b>
            )}
            Anyone with the uploaded clip link can listen. Save your lineup
            after attaching.
          </p>
          {clip && (
            <button className="cf-main" onClick={attach}>
              Attach audio
            </button>
          )}
          {song.url && <button onClick={() => save("")}>Detach audio</button>}
        </>
      )}
      <button
        className="cf-cancel"
        disabled={phase === "Uploading…"}
        onClick={close}
      >
        Cancel
      </button>
    </dialog>
  );
}
