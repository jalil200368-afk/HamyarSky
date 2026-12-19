const { test } = require("node:test");
const assert = require("node:assert/strict");
const { webCommand } = require("../app/web-command");
test("exact English and Persian website requests", () => {
  for (const [input, expected] of [
  [
    "سایت ویکی‌پدیا رو توی کروم باز کن",
    "https://www.wikipedia.org/"
  ],
  [
    "Open https://www.wikipedia.org in Chrome",
    "https://www.wikipedia.org"
  ],
  [
    "اینستاگرام رو باز کن",
    "https://www.instagram.com/"
  ],
  [
    "Open https://example.com/AbC?q=Hi in Chrome",
    "https://example.com/AbC?q=Hi"
  ],
  [
    "Open Chrome",
    null
  ],
  [
    "Open https://example.com in Chrome then click X",
    null
  ],
  [
    "سایت ویکی پدیا رو توی کروم باز کن بعد برو پایین",
    null
  ],
  [
    "Open https://user:pass@example.com in Chrome",
    null
  ],
  [
    "Open file:///C:/test in Chrome",
    null
  ]
]) assert.equal(webCommand(input), expected, input);
});
