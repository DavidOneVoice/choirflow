import {
  WASI,
  File,
  OpenFile,
  PreopenDirectory,
  ConsoleStdout,
} from "@bjorn3/browser_wasi_shim";
import voiceUrl from "@echogarden/flite-wasi/flite.wasm?url";

let model;
self.onmessage = async ({ data: { text, token } }) => {
  try {
    model ??= fetch(voiceUrl)
      .then((r) => {
        if (!r.ok) throw Error();
        return r.arrayBuffer();
      })
      .then((bytes) => WebAssembly.compile(bytes));
    const module = await model;
    if (!text) return;
    const dir = new PreopenDirectory(".", new Map());
    const silent = () => ConsoleStdout.lineBuffered(() => {});
    const normalized = text
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .replace(/[^ -~]/g, " ")
      .trim();
    if (!normalized) throw Error();
    const wasi = new WASI(
      ["flite", "-voice", "slt", "-t", normalized, "-o", "cue.wav"],
      [],
      [new OpenFile(new File([])), silent(), silent(), dir],
      { debug: false },
    );
    const instance = await WebAssembly.instantiate(module, {
      wasi_snapshot_preview1: wasi.wasiImport,
    });
    if (wasi.start(instance) !== 0) throw Error();
    const bytes = dir.dir.contents.get("cue.wav").data.slice();
    self.postMessage({ token, buffer: bytes.buffer }, [bytes.buffer]);
  } catch {
    model = null;
    self.postMessage({ token, error: true });
  }
};
