// The private model that runs on this computer. Opensky brings the program,
// and downloads the model once, when someone chooses it.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PackagedServer } = require("./whisper");
const { download } = require("./download");
const { pressure, enoughMemory } = require("./resource-policy");

const program = (platform) =>
  platform === "win32" ? "llama-server.exe" : "llama-server";
const source =
  "https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct-GGUF/resolve/52d6c8ffea26cc873ac5ad116f8631268d7eb503/";
const model = {
  id: "qwen3-vl-2b",
  files: [
    {
      name: "Qwen3VL-2B-Instruct-Q4_K_M.gguf",
      size: 1107409952,
      digest:
        "089d75c52f4b7ffc56ba998ffc50aae89fcafc755f9e7208aacca281dca6c2ae",
    },
    {
      name: "mmproj-Qwen3VL-2B-Instruct-F16.gguf",
      size: 819394848,
      digest:
        "c3d5afbef5287953acd57b4043d2269456e5761a4eaccb3b71b062996970aea5",
    },
  ],
};
const total = model.files.reduce((sum, file) => sum + file.size, 0);
const needs = { memory: 8, storage: 3 };

class ModelServer extends PackagedServer {
  constructor(dir, models, options = {}) {
    const { platform = process.platform } = options;
    super(dir, { timeout: 120000, ...options, list: [program(platform)] });
    this.models = models;
  }
  available() {
    return fs.existsSync(path.join(this.dir, this.programs[0]));
  }
  // The program runs from the models folder, so the paths stay relative. It
  // can't open one with characters outside the Windows code page.
  folder() {
    return this.models;
  }
  args(port, prefix) {
    const threads = String(Math.min(2, Math.max(1, os.availableParallelism() - 2)));
    return [
      ["--host", "127.0.0.1", "--port", String(port)],
      ["--api-prefix", prefix],
      ["--model", model.files[0].name, "--mmproj", model.files[1].name],
      ["--ctx-size", "8192", "--parallel", "1"],
      ["--threads", threads, "--threads-batch", threads],
      ["--offline", "--no-webui", "--jinja"],
    ].flat();
  }
  async warm() {}
}

// One download at a time, and one answer to “where are we”.
class OnDevice {
  constructor({
    programs,
    folder,
    changed = () => {},
    request,
    memory = os.totalmem(),
    server,
  }) {
    Object.assign(this, { folder, changed, request, memory, programs });
    this.managed = !server;
    this.server = server || new ModelServer(programs, folder);
    this.phase = "idle";
    this.done = this.have();
  }
  file(name) {
    return path.join(this.folder, name);
  }
  size(name) {
    try {
      return fs.statSync(this.file(name)).size;
    } catch {
      return 0;
    }
  }
  have() {
    return model.files.reduce(
      (sum, { name }) => sum + (this.size(name) || this.size(name + ".part")),
      0,
    );
  }
  // A finished download was checked before it got its final name.
  complete() {
    return model.files.every(({ name, size }) => this.size(name) === size);
  }
  free() {
    let dir = this.folder;
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir)
      dir = path.dirname(dir);
    try {
      const stat = fs.statfsSync(dir);
      return (stat.bavail * stat.bsize) / 1e9;
    } catch {
      return 0;
    }
  }
  state() {
    const ready = this.complete();
    return {
      supported: this.server.available(),
      // Sold as 8 GB, reported as slightly less or more.
      memory: Math.round(this.memory / 2 ** 30),
      storage: this.free(),
      needs,
      have: ready || !!this.job,
      state: ready ? "ready" : this.phase === "ready" ? "idle" : this.phase,
      done: ready ? total : this.done,
      total,
    };
  }
  report(phase) {
    this.phase = phase;
    this.changed(this.state());
  }
  download() {
    if (this.job || this.complete()) return;
    const controller = (this.controller = new AbortController());
    this.phase = "getting";
    let last = 0;
    this.job = (async () => {
      let before = 0;
      for (const item of model.files) {
        await download(
          { ...item, url: source + item.name },
          this.file(item.name),
          {
            signal: controller.signal,
            request: this.request,
            progress: (done, size) => {
              this.done = before + done;
              if (done === size) return this.report("checking");
              if (Date.now() - last < 250) return;
              last = Date.now();
              this.report("getting");
            },
          },
        );
        before += item.size;
      }
    })()
      .then(
        () => "ready",
        (error) => {
          this.done = this.have();
          return error.kind === "cancelled" ? "idle" : error.kind || "failed";
        },
      )
      .then((phase) => {
        this.job = null;
        this.report(phase);
      });
    return this.job;
  }
  cancel() {
    this.controller?.abort();
  }
  // CPU and available RAM checks are local, sampled only while our server
  // exists. Stop only our child, not Chrome, a VM, or any other process.
  watchPressure() {
    if (!this.managed || this.pressureTimer) return;
    const sample = () => os.cpus().reduce((v,c) => {
      v.idle += c.times.idle; v.total += Object.values(c.times).reduce((a,b)=>a+b,0); return v;
    },{idle:0,total:0});
    let last=sample(),high=0;
    this.pressureTimer=setInterval(()=>{
      const now=sample(), elapsed=now.total-last.total;
      const cpu=elapsed>0 ? 1-(now.idle-last.idle)/elapsed : 0;
      last=now;
      const decision=pressure({free:os.freemem(),cpu,previous:high});
      high=decision.high;
      if(decision.stop){
        this.blockedUntil=Date.now()+15000;
        this.release();
      }
    },2000);
    this.pressureTimer.unref?.();
  }
  release() {
    clearInterval(this.pressureTimer); this.pressureTimer=null;
    if(!this.managed || (!this.server.child && !this.server.starting))return;
    this.server.close();
    this.server=new ModelServer(this.programs,this.folder);
  }
  async start() {
    if (!this.server.available())
      throw Error("The local model isn’t part of this version of Opensky.");
    if (this.job)
      throw Error("The local model is still downloading. Try again soon.");
    if (!this.complete())
      throw Error("The local model isn’t here yet. Download it in Settings.");
    if (Date.now()<(this.blockedUntil||0)) throw Error("مدل برای جلوگیری از فشار سیستم متوقف شد. کمی صبر کن.");
    if (!enoughMemory(os.freemem(),!!this.server.child)) {
      this.release();
      throw Error("رم آزاد کافی نیست. مدل متوقف شد.");
    }
    this.watchPressure();
    return this.server.start().catch(() => {
      if(Date.now()<(this.blockedUntil||0))throw Error("مدل برای کاهش فشار سیستم متوقف شد.");
      clearInterval(this.pressureTimer);this.pressureTimer=null;
      throw Error("The local model couldn’t start.");
    });
  }
  close() {
    this.cancel();
    clearInterval(this.pressureTimer); this.pressureTimer=null;
    this.server.close();
  }
}
module.exports = { OnDevice, ModelServer, model, program, total };
