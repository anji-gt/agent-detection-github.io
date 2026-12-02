# Who's opening this page?

A static, GitHub Pages–ready page that detects **how** it is being opened, in four independent categories:

| Category | Examples it looks for |
|---|---|
| **AI agent / automation** | Claude in Chrome, ChatGPT agent / Atlas, Perplexity Comet, browser-use, Playwright, Puppeteer, Selenium, headless Chrome |
| **Cloud / headless browser** | Browserbase-style cloud browsers, agent sandboxes, Xvfb virtual displays, datacenter IPs |
| **In-app browser** | Instagram, Facebook, LinkedIn, TikTok, WhatsApp, X, Slack, Discord, Claude / ChatGPT desktop apps (Electron), Android/iOS WebView, WebView2, iframes / preview panes |
| **Browser extension** | Extension resources (`chrome-extension://…`), injected elements and attributes, known extensions (Grammarly, 1Password, LastPass, Dark Reader, DeepL, Plasmo-based AI sidebars), patched browser APIs, `chrome.debugger` attached |

Each category gets a score from 0 to 100: **≥ 40 = Yes**, **20–39 = Possible**, otherwise No.

## Files

- `index.html`: the page, with a headline verdict, four category tiles, a signal list, environment info, an optional network check and a behaviour test
- `agent-detect.js`: standalone detection library with no dependencies

## Publish on GitHub Pages

Settings → Pages → *Deploy from a branch* → `main` / `(root)`. The page is then served at
`https://anji-gt.github.io/agent-detection-github.io/`.

Add `?ip=1` to the URL to run the datacenter-IP check automatically (it calls `ipapi.co`).

## Using the library on another page

```html
<script src="agent-detect.js"></script>
<script>
  AgentDetect.start({
    ipLookup: false,      // true = also check for a datacenter IP via ipapi.co
    honeypot: true,       // false = skip the invisible honeypot link
    onUpdate(report) {
      // report.detected  -> e.g. ['agent', 'cloud']
      // report.possible  -> categories with weaker evidence
      // report.categories.agent|cloud|inapp|extension -> { score, status: 'yes'|'possible'|'no', signals }
      // report.verdict   -> 'human' | 'suspicious' | 'agent'  (automation only)
      if (report.detected.includes('agent')) { /* block, log, show a challenge … */ }
    }
  });
</script>
```

## Signals

| Category | Signal | Weight |
|---|---|---|
| Agent | `navigator.webdriver === true` | Strong |
| Agent | Agent/automation token in user agent or UA client hints | Strong |
| Agent | Playwright / Puppeteer / Selenium / PhantomJS globals, `cdc_` keys | Strong |
| Agent | Chrome DevTools Protocol client attached (console serialisation trick) | Strong |
| Agent | Untrusted (script-dispatched) input events | Strong |
| Agent | Input received while the tab is hidden | Strong |
| Agent | Clicked the invisible honeypot link | Strong |
| Agent | Agent control UI on the page (Claude in Chrome `#claude-agent-*`, Comet `overlay.js`, browser-use highlights) | Strong |
| Agent | Pointer jumped straight onto the click target with no movement path | Medium → Strong |
| Agent | `navigator.webdriver` tampered with (stealth plugins) | Medium |
| Agent | Opened in an AI-agent browser (Comet, Atlas, Dia, Neon …) | Medium |
| Agent | Input while window unfocused, text inserted without key presses, exact-centre clicks, robotic typing | Medium |
| Agent | Clicks without mouse movement, programmatic scrolling | Weak → Medium |
| Cloud | Cloud-browser provider in UA | Strong |
| Cloud | VPN or datacenter IP (opt-in). Only counted when the browser also has a medium-or-stronger server sign; otherwise reported as a VPN | Strong / not counted |
| Cloud | Software/virtual GPU (SwiftShader, llvmpipe, VMware …) | Medium |
| Cloud | No audio/video devices, empty `navigator.languages`, no outer window size | Medium |
| Cloud | UA claims Windows/macOS but platform or fonts say otherwise | Medium |
| Cloud | Desktop Linux, UTC time zone, no taskbar, default VM screen size, ≤ 2 cores / 2 GB | Weak |
| In-app | In-app UA token (Instagram, FBAN, LinkedInApp, Electron …) | Strong |
| In-app | Native bridge exposed (ReactNativeWebView, WebView2, WKWebView, Electron, Flutter) | Strong |
| In-app | Page embedded in an iframe / preview pane | Medium |
| Extension | `chrome-extension://` / `moz-extension://` resources in the page | Strong |
| Extension | Fingerprint of a known extension | Strong |
| Extension | Foreign custom elements or attributes injected after load | Medium |
| Extension | Built-in functions (`fetch`, `history.pushState` …) patched | Medium |
| Extension | DevTools Protocol attached in a normal desktop browser (`chrome.debugger`) | Medium |

## Limitations

- Client-side detection can be evaded by a determined, well-disguised agent. Treat scores as risk signals, not proof. For enforcement, combine with server-side checks (headers, IP reputation, rate limits).
- An open DevTools panel triggers the DevTools-Protocol checks.
- A VPN alone no longer marks a visitor as a cloud browser or agent; it is shown as "VPN or datacenter IP" in the network section. Linux desktop users still pick up weak cloud signals.
- Extensions that only add CSS, or run in an isolated world without touching the DOM, are invisible to the page.
- Agents that drive a real, headed browser with OS-level input (computer-use style) look much more like people; behaviour signals are the main way to catch them.
