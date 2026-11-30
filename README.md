# AI Agent Detection

A static page (GitHub Pages ready) that detects whether it is being opened by a person or driven by an AI agent or automation tool, such as Claude in Chrome, ChatGPT agent, Perplexity Comet, browser-use, Playwright, Puppeteer, Selenium or headless Chrome. It also reports which in-app browser it is running in (Instagram, Facebook, LinkedIn, TikTok, WhatsApp, Android/iOS WebView, Electron …).

## Files

- `index.html`: demo page with a live verdict, signal list and behaviour test
- `agent-detect.js`: standalone detection library with no dependencies

## Using the library on another page

```html
<script src="agent-detect.js"></script>
<script>
  AgentDetect.start({
    onUpdate(report) {
      // report.verdict: 'human' | 'suspicious' | 'agent'
      // report.score: 0–100
      // report.signals: [{ id, label, weight, detail, kind }]
      // report.environment: { inAppBrowser, app, mobile, userAgent }
      if (report.verdict === 'agent') { /* block, log, show a challenge … */ }
    }
  });
</script>
```

Pass `{ honeypot: false }` to skip the invisible honeypot link.

## Signals

| Type | Signal | Weight |
|---|---|---|
| Static | `navigator.webdriver === true` | Strong |
| Static | Agent/automation token in user agent or UA client hints | Strong |
| Static | Playwright / Puppeteer / Selenium / PhantomJS globals, `cdc_` keys | Strong |
| Static | Chrome DevTools Protocol client attached (console serialisation trick) | Strong |
| Static | No outer window size, empty `navigator.languages`, Chrome UA without `window.chrome` | Medium |
| Static | Software WebGL renderer (SwiftShader / llvmpipe) | Medium |
| Static | Inconsistent notification permission | Medium |
| Static | No plugins on desktop Chrome | Weak |
| Behaviour | Untrusted (script-dispatched) input events | Strong |
| Behaviour | Clicked the invisible honeypot link | Strong |
| Behaviour | Text inserted without key presses (CDP `Input.insertText`) | Medium |
| Behaviour | Clicks land on exact element centres | Medium |
| Behaviour | Superhuman or perfectly regular typing rhythm | Medium |
| Behaviour | Clicks with no pointer movement first (desktop) | Weak → Medium |
| Behaviour | Scrolling with no wheel / touch / keys | Weak |

Score = sum of weights, capped at 100. **≥ 40 → agent**, **20–39 → suspicious**, otherwise human.

## Limitations

- Client-side detection can be evaded by a determined, well-disguised agent. Treat the score as a risk signal, not proof. For enforcement, combine it with server-side checks (request headers, IP reputation, rate limits).
- An open DevTools panel triggers the CDP check.
- Cloud VMs and some low-end devices use software WebGL, which adds a medium signal.
- Agents that drive a real, headed browser with OS-level mouse and keyboard input (computer-use style) look much more like humans. Behaviour signals are the main way to catch them.
