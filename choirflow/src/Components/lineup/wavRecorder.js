// For embedded browsers that expose microphone streams but lack MediaRecorder.
export function wavRecorder(stream) {
  const ctx = new AudioContext();
  const source = ctx.createMediaStreamSource(stream);
  const node = ctx.createScriptProcessor(4096, 1, 1);
  const parts = [];
  const recorder = {
    stream,
    state: "inactive",
    mimeType: "audio/wav",
    start() {
      recorder.state = "recording";
      node.onaudioprocess = (e) =>
        parts.push(e.inputBuffer.getChannelData(0).slice());
      source.connect(node);
      node.connect(ctx.destination);
      ctx.resume().catch(() => recorder.stop());
    },
    stop() {
      if (recorder.state !== "recording") return;
      recorder.state = "inactive";
      node.onaudioprocess = null;
      node.disconnect();
      source.disconnect();
      ctx.close();
      const size = parts.reduce((n, p) => n + p.length * 2, 0);
      if (size) {
        const data = new DataView(new ArrayBuffer(44 + size));
        const label = (i, s) =>
          [...s].forEach((c, k) => data.setUint8(i + k, c.charCodeAt(0)));
        const word = (i, n) => data.setUint16(i, n, true);
        const long = (i, n) => data.setUint32(i, n, true);
        label(0, "RIFF");
        long(4, 36 + size);
        label(8, "WAVEfmt ");
        long(16, 16);
        word(20, 1);
        word(22, 1);
        long(24, ctx.sampleRate);
        long(28, ctx.sampleRate * 2);
        word(32, 2);
        word(34, 16);
        label(36, "data");
        long(40, size);
        let i = 44;
        for (const chunk of parts)
          for (const value of chunk) {
            data.setInt16(i, Math.max(-1, Math.min(1, value)) * 32767, true);
            i += 2;
          }
        recorder.ondataavailable({
          data: new Blob([data], { type: recorder.mimeType }),
        });
      }
      recorder.onstop();
    },
  };
  return recorder;
}
