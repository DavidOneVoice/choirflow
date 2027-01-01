import {
  WASI,
  File,
  OpenFile,
  PreopenDirectory,
  ConsoleStdout,
} from "@bjorn3/browser_wasi_shim";
import {readFile} from "node:fs/promises";

let model;
export const config = {
  rateLimit: {windowLimit: 60, windowSize: 60, aggregateBy: ["ip"], action: "rate_limit"}
};

export default async function handler(request) {
  if(request.method !== "POST") return new Response(null,{status:405});
  if(!request.headers.get("content-type")?.startsWith("application/json") ||
     Number(request.headers.get("content-length")) > 4096) return new Response(null,{status:400});
  const body=await request.json().catch(()=>null);
  const text=body?.text;
  if(typeof text !== "string" || text.length>300 || !/[a-z0-9]/i.test(text))
    return new Response(null,{status:422});
  try {
    model ??= readFile("node_modules/@echogarden/flite-wasi/flite.wasm")
      .then(bytes=>WebAssembly.compile(bytes));
    const module=await model;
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
    return new Response(bytes,{headers:{"Content-Type":"audio/wav","Cache-Control":"private, no-store"}});
  } catch {
    model=null;
    return new Response(null,{status:503});
  }
}
