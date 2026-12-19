# Hamyar-kasra 0.10.6 architecture review

Base: 0.10.5, commit 53d0c5f0993bb0895e0f7fbecc013b456fbbb23a. Preserve prior installer and app-only archive. No Kasra production, no server or network configuration changes.

## Reproduced on TUF (public Persian Wikipedia)

The read-only UIA diagnostic on the Windows desktop identified 140 actionable controls and 95 page links in three bounded scans (666–959 ms total; native helper working set 93.3–93.5 MB). Two visible links named "چرتکه" were stable: one in the list at page-relative right (center 1576,439), one in article content (1022,744). Both cold point probes returned zero but fresh scan verified exact identity, role, scope and rectangle. History remained unique. The complete Chrome accessibility tree had additional same-name offscreen links, which are not clickable until visible. CPU samples 3–6%, RAM available 9706–9782 MB, GPU busiest engine 0–1%. These are diagnostic observations, not measurements during AI inference.

## Causes and changes

- Parse target label, role, structural context and position separately; explicit app prefixes use process identity. Browser content is the default in Chrome; explicit address bar uses browser UI.
- Record actual document/window bounds and nearest list/table ancestry, not screen halves alone. Ambiguous or unavailable targets stop rather than guessing. Keep physical point hit, active-window and identity checks.
- Exact fresh-scan recovery may verify a page control, but never invoke an uncertain native button twice. In strict typed/spoken plans, webpage button input takes the verified pointer path.
- Keep window binding across every named and key step; allow rebind only when explicitly opening an app. Recheck field identity before typing and before submission. A focused field is not interchangeable with a search button.
- Verify navigation/scroll/Enter with new page control identity/position evidence, ignoring isolated list noise; stop when the expected effect cannot be established. This checks visible change, not semantic success of every possible form.
- Typed and transcribed Persian commands use the same local parser. The parser supports known colloquial patterns; unrestricted natural language still needs the selected model. Do not send private text to a new service.
- Preserve the local model/context and existing two-thread, single-request configuration. Sample CPU/RAM while the own local model exists; stop that child if free RAM <2 GiB or two successive CPU readings >=85%; 3 GiB free needed before loading. Release own model after Stop or 90 s idle; no other processes are terminated. GPU inference and temperature are not yet measured under actual usage.
- Native server code unchanged; CI may reuse the prior exact SHA-256 verified artifact, otherwise compile. Retain all offline tests and packaged server verification.

## Validation gate

Local targeted test suite: 34 passing tests, including existing UIA compilation and identity tests, field focus stop, scrolling, direct URL and new spatial replay scenarios based on the real TUF geometry. The actual 0.10.6 packaged UI and resource behavior must still be exercised on TUF, then only the isolated Kasra test environment. No claim of live autonomous success before that test.

Reference: Microsoft UI Automation BoundingRectangleProperty documentation explains bounding rectangles can contain obscured/non-clickable points. https://learn.microsoft.com/en-us/dotnet/api/system.windows.automation.automationelement.boundingrectangleproperty
