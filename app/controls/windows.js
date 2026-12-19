const { spawn } = require("node:child_process");
const { win32: path } = require("node:path");
const { cleanName, focusData } = require("./map");

// Windows PowerShell ships with the .NET Framework UI Automation client. Keep
// it out of Electron's UI thread: a single provider call can block indefinitely.
// This entire command is constant. Only a PID, window token, point and (after
// verifying the response) a fixed acknowledgement ever travel over stdin.
const script = String.raw`
$ErrorActionPreference = 'Stop'
$writer = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), [Text.UTF8Encoding]::new($false))
$writer.AutoFlush = $true
# Use the installed .NET Framework's WPF assemblies directly. A name-only
# Add-Type can spend the entire input deadline searching for a module.
$wpf = [IO.Path]::Combine([Runtime.InteropServices.RuntimeEnvironment]::GetRuntimeDirectory(), 'WPF')
$references = foreach ($lib in 'WindowsBase', 'UIAutomationTypes', 'UIAutomationClient') {
  $file = [IO.Path]::Combine($wpf, $lib + '.dll')
  [void][Reflection.Assembly]::LoadFrom($file)
  $file
}
Import-Module -Name ([IO.Path]::Combine($PSHOME, 'Modules', 'Microsoft.PowerShell.Utility', 'Microsoft.PowerShell.Utility.psd1'))
Add-Type -ReferencedAssemblies $references -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows;
using System.Windows.Automation;

public sealed class ControlInfo {
  public string id, role, name, scope, region;
  public double x, y, width, height;

  public bool Same(ControlInfo other) {
    return other != null && id == other.id && role == other.role && name == other.name &&
      x == other.x && y == other.y && width == other.width && height == other.height;
  }
}

public sealed class Place {
  public string id;
  public double x, y, width, height;

  public static Place From(Rect box) {
    return box.IsEmpty || box.Width < 1 || box.Height < 1 ? null :
      new Place { x = box.X, y = box.Y, width = box.Width, height = box.Height };
  }
}

public sealed class FocusInfo {
  public string window, app;
  public Place frame, field;
}

public sealed class ActiveWindow {
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern int GetWindowThreadProcessId(IntPtr window, out int pid);
  [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr window);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
  [DllImport("user32.dll")] static extern IntPtr GetAncestor(IntPtr window, int flags);
  [DllImport("user32.dll")] static extern IntPtr WindowFromPoint(Pixel point);
  struct Pixel { public int x, y; }

  public string window, app, documentId;
  public Place frame, document;
  public List<ControlInfo> controls = new List<ControlInfo>();
  readonly IntPtr handle;
  readonly int owner, self;
  readonly bool chrome;
  readonly AutomationElement root;
  readonly CacheRequest cache = new CacheRequest();
  readonly TreeWalker walker = TreeWalker.ControlViewWalker;
  readonly Stopwatch timer = Stopwatch.StartNew();
  int remaining = 1536;
  AutomationElement target;

  static string Identity(AutomationElement element, string prefix) {
    int[] id = element.GetRuntimeId();
    if (id == null || id.Length == 0) throw new InvalidOperationException();
    using (var sha = SHA256.Create()) {
      var bytes = Encoding.UTF8.GetBytes(prefix + ":" + String.Join(".", id));
      return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant();
    }
  }

  public ActiveWindow(int self) {
    this.self = self;
    // PER_MONITOR_AWARE_V2 keeps the native hit test in UIA physical pixels.
    if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero)
      throw new InvalidOperationException();
    handle = GetForegroundWindow();
    GetWindowThreadProcessId(handle, out owner);
    if (self <= 0 || owner == self || owner <= 0 || !Active()) throw new InvalidOperationException();
    root = AutomationElement.FromHandle(handle);
    if (root.Current.ProcessId == self || root.Current.IsPassword || root.Current.IsOffscreen)
      throw new InvalidOperationException();
    using (var app = Process.GetProcessById(owner))
    {
      this.app = app.ProcessName.ToLowerInvariant();
      chrome = String.Equals(this.app, "chrome", StringComparison.Ordinal);
      window = Identity(root, owner + ":" + app.StartTime.Ticks + ":" + handle);
      frame = Place.From(root.Current.BoundingRectangle);
    }
    cache.Add(AutomationElement.ControlTypeProperty);
    cache.Add(AutomationElement.ProcessIdProperty);
    cache.Add(AutomationElement.IsPasswordProperty);
    cache.Add(AutomationElement.IsOffscreenProperty);
    cache.Add(AutomationElement.IsEnabledProperty);
    cache.Add(AutomationElement.BoundingRectangleProperty);
  }

  public bool IsChrome() { return chrome; }

  // Chrome can return a document Group from FromPoint during a standalone
  // probe, even though its fresh Walk hit-tests the actual page link.
  // Limit recovery to one new bounded scan. Never invoke a control here.
  public void VerifyScanAt(int x, int y) {
    if (!chrome || !Active()) return;
    Walk();
    ControlInfo selected = UniqueCenter(controls, x, y);
    controls.Clear();
    if (selected != null && Active()) controls.Add(selected);
  }

  public static ControlInfo UniqueCenter(List<ControlInfo> rows, int x, int y) {
    ControlInfo found = null;
    foreach (var row in rows) {
      if (x < row.x || y < row.y || x >= row.x + row.width || y >= row.y + row.height)
        continue;
      if (found != null) return null;
      found = row;
    }
    if (found == null || found.scope != "chrome-page" ||
        Math.Floor(found.x + found.width / 2) != x ||
        Math.Floor(found.y + found.height / 2) != y) return null;
    return found;
  }

  public bool Active() {
    int pid;
    return handle != IntPtr.Zero && GetForegroundWindow() == handle &&
      GetWindowThreadProcessId(handle, out pid) != 0 && pid == owner &&
      IsWindowVisible(handle) && IsWindowEnabled(handle) && !IsIconic(handle);
  }

  // Which control gets the keys. Only an opaque ID and a place. Its name, kind
  // and text are never asked for.
  public static FocusInfo Focus(int self) {
    var view = new ActiveWindow(self);
    var info = new FocusInfo {
      window = view.window, app = view.app, frame = view.frame
    };
    try {
      var element = AutomationElement.FocusedElement;
      if (element != null && element.Current.ProcessId != self && element.Current.HasKeyboardFocus &&
          !Automation.Compare(element, view.root)) {
        var field = Place.From(element.Current.BoundingRectangle);
        if (field != null) {
          field.id = Identity(element, element.Current.IsPassword || !element.Current.IsEnabled ||
            element.Current.IsOffscreen ? view.window + ":restricted" : view.window);
          info.field = field;
        }
      }
    } catch (Exception) {
      info.field = null;
    }
    return view.Active() ? info : null;
  }

  bool Allowed(AutomationElement element) {
    var info = element.Cached;
    var type = info.ControlType;
    return info.ProcessId > 0 && info.ProcessId != self && info.IsEnabled && !info.IsPassword && !info.IsOffscreen &&
      type != ControlType.Spinner &&
      type != ControlType.Window;
  }

  static string Role(ControlType type) {
    if (type == ControlType.Edit || type == ControlType.ComboBox) return "field";
    if (type == ControlType.Button) return "button";
    if (type == ControlType.Hyperlink) return "link";
    if (type == ControlType.CheckBox) return "checkbox";
    if (type == ControlType.TabItem) return "tab";
    if (type == ControlType.RadioButton) return "radio";
    if (type == ControlType.MenuItem) return "menuitem";
    return null;
  }

  AutomationElement Hit(int x, int y) {
    var hwnd = WindowFromPoint(new Pixel { x = x, y = y });
    if (hwnd == IntPtr.Zero || GetAncestor(hwnd, 2 /* GA_ROOT */) != handle) return null;
    var element = AutomationElement.FromPoint(new Point(x, y));
    // A button's caption or icon can be the deepest element at its center.
    for (int i = 0; i < 4 && element != null; i++) {
      var type = element.Current.ControlType;
      if (type != ControlType.Text && type != ControlType.Image) return element;
      element = walker.GetParent(element);
    }
    return null;
  }

  ControlInfo Read(AutomationElement element) {
    var info = element.Cached;
    string role = Role(info.ControlType);
    var box = info.BoundingRectangle;
    if (role == null || box.IsEmpty || box.Width < 1 || box.Height < 1) return null;
    int x = checked((int)Math.Floor(box.X + box.Width / 2));
    int y = checked((int)Math.Floor(box.Y + box.Height / 2));
    var hit = Hit(x, y);
    if (hit == null || !Automation.Compare(element, hit)) return null;
    if (role == "button" && (bool)element.GetCurrentPropertyValue(AutomationElement.IsTogglePatternAvailableProperty))
      role = "switch";
    // Never cache Name across the tree or inspect text/value patterns.
    string name = element.Current.Name;
    if (String.IsNullOrWhiteSpace(name) || name.Length > 96) return null;
    return new ControlInfo {
      id = Identity(element, role == "field" ? window : info.ProcessId.ToString()), role = role, name = name,
      x = box.X, y = box.Y, width = box.Width, height = box.Height
    };
  }

  bool Done() {
    return remaining <= 0 || timer.ElapsedMilliseconds >= 1300 || controls.Count >= 224;
  }

  // Start in the visible browser document before spending the budget on
  // toolbars. Only use a document whose parent chain reaches this window.
  AutomationElement preferred;
  bool documentPass;
  bool PageBudgetUsed() {
    return documentPass && (timer.ElapsedMilliseconds >= 950 || controls.Count >= 176 || remaining <= 256);
  }
  AutomationElement BrowserDocument() {
    using (var app = Process.GetProcessById(owner)) {
      string name = app.ProcessName.ToLowerInvariant();
      if (name != "chrome" && name != "msedge") return null;
    }
    var box = root.Current.BoundingRectangle;
    if (box.IsEmpty) return null;
    int x = (int)(box.X + box.Width / 2), y = (int)(box.Y + box.Height * 0.6);
    var hwnd = WindowFromPoint(new Pixel { x = x, y = y });
    if (hwnd == IntPtr.Zero || GetAncestor(hwnd, 2) != handle) return null;
    var node = AutomationElement.FromPoint(new Point(x, y));
    AutomationElement doc = null;
    for (int i = 0; i < 32 && node != null && !Done(); i++) {
      if (Automation.Compare(node, root)) return doc;
      var cached = node.GetUpdatedCache(cache);
      if (cached.Cached.ControlType == ControlType.Document && Allowed(cached))
        doc = cached;
      if (doc != null && !Allowed(cached)) return null;
      node = walker.GetParent(node);
    }
    return null;
  }

  public void Walk() {
    try { preferred = BrowserDocument(); }
    catch (Exception) { preferred = null; }
    if (preferred != null && Active()) {
      document = Place.From(preferred.Current.BoundingRectangle);
      try { documentId = Identity(preferred, window); } catch (Exception) { documentId = null; }
      documentPass = true;
      try { Visit(preferred, 0, true); }
      catch (ElementNotAvailableException) { }
      finally { documentPass = false; }
    }
    if (Active()) Visit(root, 0, false);
  }

  // Context is the nearest structural ancestor, not a string from the page.
  static string Region(ControlType type, string inherited) {
    if (type == ControlType.Table || type == ControlType.DataGrid || type == ControlType.DataItem) return "table";
    if (type == ControlType.List || type == ControlType.ListItem) return "list";
    return inherited;
  }
  void Visit(AutomationElement parent, int depth, bool page, string region = "other") {
    if (depth >= 32 || Done() || PageBudgetUsed()) return;
    var node = walker.GetFirstChild(parent, cache);
    while (node != null && !Done()) {
      remaining--;
      if (PageBudgetUsed()) return;
      if (Allowed(node) && (documentPass || preferred == null || !Automation.Compare(node, preferred))) {
        string nextRegion = Region(node.Cached.ControlType, region);
        var row = Read(node);
        bool inside = page || node.Cached.ControlType == ControlType.Document;
        if (row != null) {
          if (chrome) row.scope = inside ? "chrome-page" : "chrome-ui";
          row.region = nextRegion;
          controls.Add(row);
        }
        if (row == null || row.role != "field") Visit(node, depth + 1, inside, nextRegion);
      }
      if (Done()) return;
      node = walker.GetNextSibling(node, cache);
    }
  }

  public void Probe(int x, int y) {
    var hit = Hit(x, y);
    if (hit == null) return;
    var node = hit.GetUpdatedCache(cache);
    var ancestor = node;
    // Walk may traverse up to 32 nodes on each side of the document.
    bool page = false;
    string region = "other";
    for (int depth = 0; depth < 64 && ancestor != null && !Done(); depth++) {
      if (ancestor.Cached.ControlType == ControlType.Document) page = true;
      if (region == "other") region = Region(ancestor.Cached.ControlType, region);
      if (!Allowed(ancestor)) return;
      ancestor = walker.GetParent(ancestor, cache);
      if (ancestor != null && Automation.Compare(ancestor, root)) {
        var row = Read(node);
        object pattern;
        if (row != null && (row.role != "button" ||
            node.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))) {
          if (chrome) row.scope = page ? "chrome-page" : "chrome-ui";
          row.region = region;
          target = node;
          controls.Add(row);
        }
        return;
      }
    }
  }

  public bool Press() {
    object pattern;
    if (target == null || controls.Count != 1 || controls[0].role != "button" ||
        !target.TryGetCurrentPattern(InvokePattern.Pattern, out pattern)) return false;
    var current = target.GetUpdatedCache(cache);
    if (!Allowed(current) || !controls[0].Same(Read(current)) ||
        !current.Current.IsEnabled || !Active()) return false;
    ((InvokePattern)pattern).Invoke();
    return true;
  }
}
'@
$line = [Console]::ReadLine()
if ($null -eq $line) { exit 0 }
$request = ConvertFrom-Json -InputObject $line
# Compiling takes a second, so this one stays and answers until stdin closes.
if ($request.follow) {
  while ($null -ne $line) {
    $request = ConvertFrom-Json -InputObject $line
    $focus = $null
    if ($request.self) { try { $focus = [ActiveWindow]::Focus($request.self) } catch {} }
    $writer.WriteLine((ConvertTo-Json -InputObject @{ id = $request.id; focus = $focus } -Depth 4 -Compress))
    $line = [Console]::ReadLine()
  }
  exit 0
}
# Starting took until here. From now on the app is being asked.
$writer.WriteLine('"ready"')
$view = [ActiveWindow]::new($request.self)
if ($request.window) {
  if ($request.window -cne $view.window) { exit 1 }
  $view.Probe($request.x, $request.y)
  if ($request.rescan -and !$request.press -and $view.controls.Count -eq 0 -and $view.IsChrome() -and $view.Active()) {
    $fresh = [ActiveWindow]::new($request.self)
    if ($fresh.window -cne $request.window -or !$fresh.IsChrome()) { exit 1 }
    $fresh.VerifyScanAt($request.x, $request.y)
    $view = $fresh
  }
} else {
  $view.Walk()
}
if (!$view.Active()) { exit 1 }
$writer.WriteLine((ConvertTo-Json -InputObject $view -Depth 4 -Compress))
if ($request.press -and [Console]::ReadLine() -ceq 'invoke') {
  $writer.WriteLine($view.Press().ToString().ToLowerInvariant())
}
`;

const roles = new Set([
  "button",
  "link",
  "field",
  "tab",
  "checkbox",
  "radio",
  "menuitem",
  "switch",
]);
const token = (value) =>
  typeof value === "string" && /^[a-f0-9]{64}$/.test(value);

function item(value) {
  if (!value) return null;
  const { id, name, role, x, y, width, height } = value;
  if (
    !token(id) ||
    !roles.has(role) ||
    !cleanName(name) ||
    ![x, y, width, height].every(
      (n) => Number.isFinite(n) && Math.abs(n) <= 1_000_000,
    ) ||
    width < 1 ||
    height < 1
  )
    return null;
  const record = { id, name, role, x, y, width, height };
  if (value.scope === "chrome-page" || value.scope === "chrome-ui")
    record.scope = value.scope;
  if (["table", "list", "other"].includes(value.region)) record.region = value.region;
  return record;
}

function safeBox(value) {
  if (!value) return null;
  const { x, y, width, height } = value;
  return [x,y,width,height].every(n => Number.isFinite(n) && Math.abs(n) <= 1_000_000) &&
    width > 0 && height > 0 ? { x,y,width,height } : null;
}
function snapshotData(value) {
  if (
    !token(value?.window) ||
    !Array.isArray(value.controls) ||
    value.controls.length > 224
  )
    return null;
  const controls = value.controls.map(item).filter(Boolean);
  if (new Set(controls.map((c) => c.id)).size !== controls.length) return null;
  const snapshot = { window: value.window, controls };
  if (typeof value.app === "string" && /^[a-z0-9._-]{1,48}$/.test(value.app)) snapshot.app = value.app;
  if (token(value.documentId)) snapshot.documentId = value.documentId;
  for (const key of ["frame","document"]) { const box = safeBox(value[key]); if (box) snapshot[key] = box; }
  return snapshot;
}

function sameTarget(reply, window, expected) {
  if (
    reply?.window !== window ||
    !Array.isArray(reply.controls) ||
    reply.controls.length !== 1
  )
    return false;
  const current = item(reply.controls[0]);
  if (!current || current.scope !== expected.scope) return false;
  // Only a page link hit at the original point can tolerate subpixel jitter.
  const link = expected.scope === "chrome-page" && expected.role === "link";
  return Object.keys(expected).every(key =>
    current[key] === expected[key] ||
    (link && ["x","y","width","height"].includes(key) &&
      Math.abs(current[key] - expected[key]) < 1));
}

function openHelper(start) {
  const { SystemRoot = "C:\\Windows", TEMP, TMP } = process.env;
  const dir = path.join(SystemRoot, "System32", "WindowsPowerShell", "v1.0");
  return start(
    path.join(dir, "powershell.exe"),
    ["-NoLogo", "-NoProfile", "-NonInteractive", "-Mta", "-Command", script],
    {
      shell: false,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
      cwd: dir,
      env: {
        SystemRoot,
        WINDIR: SystemRoot,
        TEMP,
        TMP,
        // PowerShell and the .NET compiler need their normal per-user cache
        // directories. Keep provider keys and third-party module paths out.
        USERPROFILE: process.env.USERPROFILE,
        APPDATA: process.env.APPDATA,
        LOCALAPPDATA: process.env.LOCALAPPDATA,
        ProgramData: process.env.ProgramData,
        ProgramFiles: process.env.ProgramFiles,
        ComSpec: path.join(SystemRoot, "System32", "cmd.exe"),
        PATH: [path.join(SystemRoot, "System32"), SystemRoot, dir].join(";"),
        PSModulePath: path.join(dir, "Modules"),
      },
    },
  );
}

function createAdapter(
  start = process.platform === "win32" && spawn,
  { timeout = 3200 } = {},
) {
  function run(method, options) {
    const { window, control, signal, check } = options ?? {};
    const reading = method === "snapshot",
      press = method === "press";
    const failure = reading ? null : false;
    if (!start || signal?.aborted) return Promise.resolve(failure);
    const request = { self: process.pid };
    let expected;
    if (!reading) {
      expected = item(control);
      if (!token(window) || !expected || (press && expected.role !== "button"))
        return Promise.resolve(false);
      request.window = window;
      request.x = Math.floor(expected.x + expected.width / 2);
      request.y = Math.floor(expected.y + expected.height / 2);
      request.press = press;
      // Recovery verifies a center but never performs a native invocation.
      if (!press && expected.scope === "chrome-page")
        request.rescan = true;
    }

    return new Promise((resolve) => {
      let child,
        buffer = "",
        checking = false,
        confirmed = false,
        result,
        done = false;
      const finish = (value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        clearTimeout(ready);
        signal?.removeEventListener("abort", cancel);
        if (child?.exitCode === null) child.kill();
        resolve(value);
      };
      const cancel = () => finish(failure);
      // Starting PowerShell takes about a second, and longer on a slow computer.
      // If it wasn't ready in time, that doesn't mean the control changed, so
      // the caller is told: "late" for a check, "unsent" for a press. That's
      // only said while nothing can have been pressed. Once it's ready, an app
      // that keeps it waiting is a different matter and counts as a no.
      const unknown = reading ? null : press ? "unsent" : "late";
      let ready, stuck;
      const late = () =>
        finish(confirmed || checking || stuck ? failure : unknown);
      const deadline = performance.now() + timeout;
      const timer = setTimeout(late, timeout);
      try {
        child = openHelper(start);
        signal?.addEventListener("abort", cancel, { once: true });
        child.once("error", late);
        child.stdin.once("error", cancel);
        child.stdout.once("error", cancel);
        child.once("close", (code) =>
          finish(
            code === 0 && result !== undefined && !buffer && !signal?.aborted
              ? result
              : failure,
          ),
        );
        child.stdout.setEncoding("utf8").on("data", async (chunk) => {
          if (done) return;
          buffer += chunk;
          if (checking || buffer.length > 96 * 1024 || result !== undefined)
            return cancel();
          if (!ready && /^"ready"\r?\n/.test(buffer)) {
            buffer = buffer.replace(/^"ready"\r?\n/, "");
            ready = setTimeout(() => (stuck = true), 600);
          }
          if (!buffer.includes("\n")) return;
          try {
            const reply = JSON.parse(buffer);
            buffer = "";
            if (reading) return (result = snapshotData(reply));
            if (confirmed) return (result = reply === true);
            if (signal?.aborted || !sameTarget(reply, window, expected))
              return cancel();
            if (!press) return (result = true);

            // A user may take over while PowerShell or a provider starts.
            if (check) {
              checking = true;
              if ((await check()) === false) return cancel();
              checking = false;
            }
            if (done || signal?.aborted) return cancel();
            // Too little time left to hear how the press went. Nothing was
            // pressed yet, so say that instead.
            if (performance.now() >= deadline - 400) return finish(unknown);
            confirmed = true;
            child.stdin.end("invoke\n");
          } catch {
            cancel();
          }
        });
        const line = JSON.stringify(request) + "\n";
        if (press) child.stdin.write(line);
        else child.stdin.end(line);
      } catch {
        cancel();
      }
    });
  }
  return {
    snapshot: (options) => run("snapshot", options),
    matches: (options) => run("matches", options),
    press: (options) => run("press", options),
  };
}

// One helper that stays ready between requests, because starting it takes about
// a second. It only looks when asked, and leaves after a while without work.
function createKeys(
  start = process.platform === "win32" && spawn,
  idle = 600_000,
) {
  let helper,
    count = 0,
    // How often it left without a single answer, such as where PowerShell isn't
    // allowed. Starting it again and again wouldn't help.
    failures = 0;
  function close(old = helper) {
    if (!old) return;
    if (helper === old) helper = undefined;
    clearTimeout(old.idle);
    for (const resolve of old.waiting.values()) resolve(null);
    old.waiting.clear();
    if (old.child.exitCode === null) old.child.kill();
  }
  function open() {
    if (helper) return helper;
    if (failures >= 3) throw Error("The keyboard helper doesn’t start.");
    const current = (helper = {
      child: openHelper(start),
      waiting: new Map(),
      buffer: "",
    });
    const gone = () => {
      if (helper === current && !current.ready) failures++;
      close(current);
    };
    current.gone = gone;
    const { child } = current;
    child.once("error", gone).once("close", gone);
    child.stdin.once("error", gone);
    child.stdout.once("error", gone);
    child.stdout.setEncoding("utf8").on("data", (chunk) => {
      current.buffer += chunk;
      const lines = current.buffer.split("\n");
      current.buffer = lines.pop();
      if (current.buffer.length > 4096) return gone();
      for (const line of lines)
        try {
          const { id, focus } = JSON.parse(line);
          current.ready = true;
          failures = 0;
          current.waiting.get(id)?.(focusData(focus, token));
        } catch {
          return gone();
        }
    });
    child.unref?.();
    return current;
  }
  function ask(request, signal) {
    if (!start || signal?.aborted) return Promise.resolve(null);
    return new Promise((resolve) => {
      let current;
      try {
        current = open();
      } catch {
        helper = undefined;
        return resolve(null);
      }
      const id = ++count;
      // A helper that never answers is stuck, so it goes. The first answer can
      // take several seconds on a slow computer.
      const stuck = setTimeout(
        () => current.gone(),
        current.ready ? 5000 : 30_000,
      );
      stuck.unref();
      const abort = () => resolve(null);
      current.waiting.set(id, (value) => {
        clearTimeout(stuck);
        current.waiting.delete(id);
        signal?.removeEventListener("abort", abort);
        resolve(value);
      });
      signal?.addEventListener("abort", abort, { once: true });
      clearTimeout(current.idle);
      current.idle = setTimeout(() => close(current), idle);
      current.idle.unref();
      current.child.stdin.write(
        JSON.stringify({ ...request, follow: true, id }) + "\n",
      );
    });
  }
  const warm = () => void ask({});
  return {
    // Until it's ready, the answer is unknown. Waiting would only hold up the
    // request, and by then the picture is too old for the answer.
    async focus({ signal } = {}) {
      if (helper?.ready) return ask({ self: process.pid }, signal);
      if (!helper && !signal?.aborted) warm();
      return null;
    },
    warm,
    dispose: () => close(),
  };
}

module.exports = { createAdapter, createKeys, ...createAdapter() };
