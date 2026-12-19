const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const {
  local,
  maxSteps,
  validate,
  withoutCommandPrefix,
} = require("./commands");
const { findLabel, hit } = require("./controls/map");

// Reserve these prefixes even on a typo in the arguments. Never forward a
// malformed definition or a missing workflow's inputs to the model.
const request = (text) => withoutCommandPrefix(text.trim());
const managesWorkflows = (text) =>
  /^(?:(?:save|delete)\s+workflow|list\s+workflows)\b/i.test(request(text));
const isWorkflow = (text) =>
  managesWorkflows(text) || /^run\s+workflow\b/i.test(request(text));

function json(text) {
  try {
    return JSON.parse(text);
  } catch {
    throw Error("Check the workflow JSON.");
  }
}

function compile(lines) {
  if (!Array.isArray(lines) || !lines.length || lines.length > maxSteps)
    throw Error("Expected 1–" + maxSteps + " workflow steps.");
  const fields = new Set();
  const steps = lines.map((line) => {
    if (typeof line !== "string" || line.length > 5000)
      throw Error("Expected a local command.");
    const command = line.trim();
    if (/^wait$/i.test(command)) return { action: "wait" };
    const target = /^(click|wait for|expect) (.+)$/i.exec(command);
    const step = target
      ? { action: target[1].toLowerCase(), text: target[2].trim() }
      : local(command, "auto");
    if (!step) throw Error("Unknown workflow step.");
    const field = /^\{\{([a-z][a-z0-9_]{0,31})\}\}$/i.exec(step.text || "");
    if (field && (target || step.action === "type")) {
      fields.add(field[1]);
      step.field = field[1];
    } else if (step.action === "type" || /[{}]/.test(line)) {
      throw Error("Use a separate input such as type {{query}}.");
    }
    if (!target) validate([step]);
    return step;
  });
  return { steps, fields: [...fields] };
}

function bind({ steps, fields }, argument, single) {
  const inputs = single
    ? fields.length === 1
      ? { [fields[0]]: single }
      : null
    : argument
      ? json(argument)
      : {};
  if (
    !inputs ||
    Array.isArray(inputs) ||
    typeof inputs !== "object" ||
    Object.keys(inputs).length !== fields.length ||
    fields.some(
      (k) =>
        !Object.hasOwn(inputs, k) ||
        typeof inputs[k] !== "string" ||
        !inputs[k].trim() ||
        inputs[k].length > 5000,
    )
  )
    throw Error(
      fields.length
        ? "Expected inputs · " + fields.join(", ")
        : "This workflow takes no inputs.",
    );
  // Parse commands first. Values can only fill their designated text field.
  return steps.map(({ field, ...step }) => {
    if (field) step.text = inputs[field];
    if (
      ["click", "wait for", "expect"].includes(step.action) &&
      step.text != null &&
      (!step.text.trim() || step.text.length > 96)
    )
      throw Error("Expected a control name up to 96 characters.");
    return step;
  });
}

function save(file, workflows) {
  const next = file + "." + randomUUID();
  try {
    fs.writeFileSync(next, JSON.stringify(workflows), {
      mode: 0o600,
      flag: "wx",
    });
    fs.renameSync(next, file);
  } finally {
    fs.rmSync(next, { force: true });
  }
}

// Check during a pause as well as at its boundaries. Keep the original
// deadline so checking a slower desktop doesn't extend every interval.
async function pause(ms, signal, check) {
  const until = performance.now() + ms;
  for (let left = ms; left > 0; left = until - performance.now()) {
    await delay(Math.min(left, 50), undefined, { signal });
    await check();
  }
}

// The desktop executor owns the input lock and the cursor baseline. It calls
// this resolver immediately before each step. Only concrete actions leave it.
function typingField(items, label) {
  const normalize = s => s.normalize("NFC").toLowerCase().replace(/ي/g,"ی")
    .replace(/ك/g,"ک").replace(/[\s\u200c]+/gu," ").trim()
    .replace(/^جست و ?جو/u,"جستجو").replace(/ویکی پدیا/gu,"ویکیپدیا");
  const search = /^(?:جستجو|جستجو در ویکیپدیا|جستجوی ویکیپدیا|search|search wikipedia)$/u;
  const query = normalize(label).replace(/^(?:کادر|باکس|نوار|فیلد) /u,"");
  const fields = items.filter(({ role, name }) => role === "field" &&
    (search.test(query) ? search.test(normalize(name)) : normalize(name) === query));
  return fields.length === 1 ? fields[0] : null;
}

async function replay(steps, { guard, run, plan }) {
  let selected, pageWindow;
  const { signal } = guard;
  let expectedWindow;
  function sameWindow(items) {
    if (
      expectedWindow &&
      items.some((item) => item.target.window !== expectedWindow)
    )
      throw Error("The active window changed.");
  }
  await run(steps, async (step, check, bindFocus) => {
    signal.throwIfAborted();
    if (step.action === "wait") {
      await pause(400, signal, check);
      return;
    }
    const boundField = selected && (step.action === "type" ||
      (step.action === "press" && /^enter$/i.test(step.text)));
    const next = plan && steps.slice(steps.indexOf(step) + 1).find(s => s.action !== "wait");
    const typing = next?.action === "type";
    if (boundField) {
      const field = selected;
      bindFocus(async () => {
        const at = await guard.focused();
        signal.throwIfAborted();
        if (!at?.field || at.window !== field.window || at.field.id !== field.control.id)
          throw Error("کادر انتخاب‌شده دیگر فعال نیست. ادامه متوقف شد.");
      });
      if (step.action === "press") selected = undefined;
    } else selected = undefined;
    if (pageWindow && !boundField && (step.action === "press" || step.action === "type")) {
      const owner = pageWindow;
      bindFocus(async () => {
        const at = await guard.focused();
        signal.throwIfAborted();
        if (at?.window !== owner) throw Error("پنجره کروم عوض شد. ادامه متوقف شد.");
      });
    }
    const waiting = step.action === "wait for";
    const named = step.action === "click" && step.text;
    if (waiting || step.action === "expect") {
      const until = performance.now() + 4000;
      for (;;) {
        const items = await guard.map();
        signal.throwIfAborted();
        await check();
        sameWindow(items);
        const item = findLabel(items, { label: step.text });
        if (item) {
          expectedWindow ??= item.target.window;
          const matches = await guard.access.run("matches", item.target);
          signal.throwIfAborted();
          await check();
          if (matches === true) return;
          // A navigation can replace the accessible element between lookup
          // and verification. Re-read only, never repeat an input.
          if (!waiting || performance.now() >= until)
            throw Error("The workflow target changed.");
        }
        if (!item && (!waiting || performance.now() >= until))
          throw Error("Expected one matching control in the active window.");
        await pause(150, signal, check);
      }
    }
    if (step.action === "label") return step;
    // Only re-observe an unverified target; the executor sends the actual
    // click at most once and still owns the input lock and approval checks.
    let previous;
    for (let attempt = 0; attempt < 3; attempt++) {
      const frame = await guard.read();
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      guard.saw?.(frame);
      await guard.observe(frame);
      signal.throwIfAborted();
      if (!named && !expectedWindow) return step;
      const items = await guard.observation.map;
      signal.throwIfAborted();
      sameWindow(items);
      if (expectedWindow && !items.length)
        throw Error("The active window changed.");
      if (!named) {
        expectedWindow = undefined;
        return step;
      }
      let candidates = items;
      let label = step.text;
      if (plan) {
        const page = items.filter(i => i.target.control.scope === "chrome-page");
        if (pageWindow && items.some(i => i.target.window !== pageWindow))
          throw Error("پنجره کروم عوض شد.");
        if (plan.chrome || pageWindow || items.some(i => i.target.control.scope === "chrome-ui") || page.length)
          candidates = page;
        if (/^(?:لینک|پیوند) /u.test(label)) {
          label = label.replace(/^(?:لینک|پیوند) /u,"");
          candidates = candidates.filter(i => i.role === "link");
        }
      }
      const item = typing ? typingField(candidates, label) : findLabel(candidates, { label });
      if (!item && attempt < 2) {
        await pause(300, signal, check);
        continue;
      }
      if (plan?.chrome && !candidates.length) throw Error("صفحه کروم پیدا نشد. آن را جلو بیاور.");
      if (typing && !item) throw Error("کادر متن یکتا پیدا نشد. کلیکی انجام نشد.");
      if (!item || hit(items, item.x, item.y) !== item)
        throw Error("Expected one matching control in the active window.");
      if (plan && previous && (previous.id !== item.target.control.id || previous.role !== item.role))
        throw Error("شناسه هدف تغییر کرد. کلیکی انجام نشد.");
      previous = item.target.control;
      expectedWindow ??= item.target.window;
      const matches = await guard.access.run("matches", item.target);
      signal.throwIfAborted();
      await check();
      if (matches === true) {
        expectedWindow = undefined;
        if (plan && item.target.control.scope === "chrome-page") pageWindow = item.target.window;
        if (typing) selected = item.target;
        return { action: "click", x: item.x, y: item.y };
      }
      if (attempt < 2) await pause(250, signal, check);
    }
    throw Error("The workflow target changed.");
  });
  signal.throwIfAborted();
  return guard.unverified
    ? "No visible change. Workflow paused."
    : "Workflow complete";
}

async function workflow(text, options) {
  const { directory, voice } = options;
  if (options.plan && !voice) {
    const { lines, inputs } = options.plan;
    return replay(bind(compile(lines), JSON.stringify(inputs)), options);
  }
  const line = voice
    ? request(text)
        .replace(/[.?!。]+$/u, "")
        .trimEnd()
    : request(text);
  const file = path.join(directory, "workflows.json");
  const workflows = fs.existsSync(file)
    ? json(fs.readFileSync(file, "utf8"))
    : {};
  if (!workflows || typeof workflows !== "object" || Array.isArray(workflows))
    throw Error("Check the saved workflows.");
  if (/^list\s+workflows(?:,?\s+please)?$/i.test(line))
    return Object.keys(workflows).sort().join(", ") || "No saved workflows";
  const match =
    /^(save|delete|run)\s+workflow\s+([a-z][a-z0-9 -]*?)(?: (?:with (.+)|([\[{].*)))?$/i.exec(
      line,
    );
  if (!match) throw Error("Check the workflow name and arguments.");
  const [, operation, words, single, argument] = match;
  const verb = operation.toLowerCase();
  if (voice && verb !== "run")
    throw Error("Type changes to saved workflows in the bar.");
  const name = words.trim().toLowerCase().replace(/\s+/g, "-");
  if (!/^[a-z][a-z0-9-]{0,47}$/.test(name))
    throw Error("Use a short workflow name with letters, numbers or hyphens.");
  const exists = Object.hasOwn(workflows, name);
  if (verb === "save") {
    if (exists) throw Error("This workflow already exists.");
    const lines = json(argument);
    const { fields } = compile(lines);
    workflows[name] = lines;
    save(file, workflows);
    return "Saved " + [name, ...fields].join(" · ");
  }
  if (!exists) throw Error("Workflow not found.");
  if (verb === "delete") {
    if (single || argument) throw Error("Specify only a workflow name.");
    delete workflows[name];
    save(file, workflows);
    return "Deleted " + name;
  }
  return replay(bind(compile(workflows[name]), argument, single), options);
}

module.exports = { isWorkflow, managesWorkflows, workflow };
