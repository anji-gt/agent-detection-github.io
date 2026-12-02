/*!
 * agent-detect.js — client-side detection of how a page is being opened
 *
 * Reports four independent categories:
 *   agent      AI agent / automation driving the page (Claude in Chrome,
 *              ChatGPT agent/Atlas, Perplexity Comet, browser-use, Playwright,
 *              Puppeteer, Selenium, headless Chrome …)
 *   cloud      Cloud / headless / virtual-machine browser (Browserbase,
 *              agent sandboxes, Xvfb, datacenter IPs …)
 *   inapp      In-app browser / WebView (Instagram, Facebook, LinkedIn,
 *              TikTok, WhatsApp, Electron desktop apps, WebView2 …)
 *   extension  Browser extensions acting on the page (injected elements,
 *              extension resources, patched browser APIs, chrome.debugger)
 *
 * Detection is probabilistic. Each signal has a weight; weights are summed per
 * category into a 0–100 score: ≥40 = yes, 20–39 = possible, otherwise no.
 *
 * Usage:
 *   AgentDetect.start({ onUpdate: (report) => console.log(report) });
 *   AgentDetect.start({ ipLookup: true });  // also check for a datacenter IP (calls ipapi.co)
 *   AgentDetect.getReport();
 */
(function (global) {
  'use strict';

  const W = { STRONG: 40, MEDIUM: 20, WEAK: 8 };
  const CATS = {
    agent: 'AI agent / automation',
    cloud: 'Cloud / headless browser',
    inapp: 'In-app browser',
    extension: 'Browser extension',
  };

  // ---------------------------------------------------------------- helpers
  const ua = navigator.userAgent || '';
  const signals = new Map(); // "cat:id" -> {id, cat, label, weight, detail, kind}
  const listeners = [];
  const own = new WeakSet(); // DOM nodes this script created
  let network = null;
  let pending = false;

  function flag(cat, id, label, weight, detail, kind) {
    const key = cat + ':' + id;
    const prev = signals.get(key);
    if (prev && prev.weight > weight) return;
    if (prev && prev.weight === weight && prev.detail === (detail || '')) return;
    signals.set(key, { id, cat, label, weight, detail: detail || '', kind: kind || 'static' });
    schedule();
  }

  function schedule() {
    if (pending) return;
    pending = true;
    Promise.resolve().then(() => { pending = false; emit(); });
  }

  function emit() {
    const r = getReport();
    listeners.forEach((fn) => { try { fn(r); } catch (e) { /* ignore */ } });
  }

  function safe(fn) { try { return fn(); } catch (e) { return undefined; } }

  // ------------------------------------------------------------ environment
  const IN_APP = [
    [/Instagram/i, 'Instagram'],
    [/FBAN|FBAV|FB_IAB|FBIOS|FB4A/i, 'Facebook'],
    [/Messenger|MessengerForiOS|Orca-Android/i, 'Messenger'],
    [/LinkedInApp/i, 'LinkedIn'],
    [/Twitter|TwitterAndroid/i, 'X / Twitter'],
    [/Snapchat/i, 'Snapchat'],
    [/musical_ly|BytedanceWebview|TikTok|trill/i, 'TikTok'],
    [/Line\//i, 'LINE'],
    [/WhatsApp/i, 'WhatsApp'],
    [/MicroMessenger/i, 'WeChat'],
    [/Pinterest/i, 'Pinterest'],
    [/Telegram/i, 'Telegram'],
    [/Discord/i, 'Discord'],
    [/Slack/i, 'Slack'],
    [/GSA\//i, 'Google app'],
    [/\bClaude\/\d/i, 'Claude desktop app'],
    [/\bChatGPT\/\d/i, 'ChatGPT desktop app'],
    [/Electron\//i, 'Electron app (desktop app with a built-in browser)'],
  ];

  function detectOS() {
    const p = safe(() => navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    if (/Android/i.test(ua)) return 'Android';
    if (/iPhone|iPad|iPod/i.test(ua) || (/Mac/.test(p) && navigator.maxTouchPoints > 1)) return 'iOS / iPadOS';
    if (/CrOS/.test(ua)) return 'ChromeOS';
    if (/Win/i.test(p) || /Windows/.test(ua)) return 'Windows';
    if (/Mac/i.test(p) || /Mac OS X/.test(ua)) return 'macOS';
    if (/Linux/i.test(p) || /Linux/.test(ua)) return 'Linux';
    return p || 'Unknown';
  }

  function detectEnvironment() {
    let app = null;
    for (const [re, name] of IN_APP) if (re.test(ua)) { app = name; break; }
    const isAndroidWebView = /Android/.test(ua) && /\bwv\b/.test(ua);
    const isIOS = /iPhone|iPad|iPod/.test(ua);
    const isIOSWebView = isIOS && /AppleWebKit/.test(ua) && !/Safari\//.test(ua);
    if (!app && isAndroidWebView) app = 'Android WebView';
    if (!app && isIOSWebView) app = 'iOS WebView';
    return {
      inAppBrowser: !!app,
      app,
      os: detectOS(),
      mobile: /Mobi|Android|iPhone|iPad/i.test(ua),
      timeZone: safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone) || '',
      screen: screen.width + '×' + screen.height + ' @' + (window.devicePixelRatio || 1) + 'x',
      languages: (navigator.languages || []).join(', '),
      userAgent: ua,
    };
  }

  // ------------------------------------------------------- 1. AI agent checks
  const AGENT_UA = [
    [/HeadlessChrome/i, 'HeadlessChrome'],
    [/PhantomJS/i, 'PhantomJS'],
    [/Puppeteer/i, 'Puppeteer'],
    [/Playwright/i, 'Playwright'],
    [/Selenium|WebDriver/i, 'Selenium/WebDriver'],
    [/ChatGPT-User|OAI-SearchBot|GPTBot/i, 'OpenAI agent/crawler'],
    [/Claude-User|Claude-Web|ClaudeBot|anthropic-ai|Claude-SearchBot/i, 'Anthropic agent/crawler'],
    [/Perplexity-User|PerplexityBot/i, 'Perplexity agent/crawler'],
    [/Google-Extended|GoogleOther/i, 'Google AI fetcher'],
    [/Bytespider|CCBot|Amazonbot|Applebot|meta-externalagent|DuckAssistBot|cohere-ai|MistralAI-User/i, 'AI crawler'],
    [/browser-use|BrowserUse|Stagehand|Skyvern|MultiOn/i, 'Agent framework'],
    [/bot|crawler|spider/i, 'Generic bot'],
  ];
  const AI_BROWSERS = [
    [/Comet\//i, 'Perplexity Comet'],
    [/ChatGPT-Atlas|\bAtlas\/\d/i, 'ChatGPT Atlas'],
    [/\bDia\/\d/i, 'Dia'],
    [/Neon\/\d|OPRNeon/i, 'Opera Neon'],
    [/Genspark/i, 'Genspark'],
  ];

  function agentChecks(env) {
    // navigator.webdriver — set by WebDriver/CDP automation by default
    if (navigator.webdriver === true) {
      flag('agent', 'webdriver', 'navigator.webdriver is true', W.STRONG, 'Browser reports it is under automation control');
    }
    // Stealth plugins hide webdriver by redefining it — which itself is detectable
    safe(() => {
      const own = Object.getOwnPropertyDescriptor(navigator, 'webdriver');
      const proto = Object.getOwnPropertyDescriptor(Navigator.prototype, 'webdriver');
      const getter = (own && own.get) || (proto && proto.get);
      if (own || (getter && !/\[native code\]/.test(Function.prototype.toString.call(getter)))) {
        flag('agent', 'stealth', 'navigator.webdriver has been tampered with', W.MEDIUM, 'Stealth automation hides the webdriver flag');
      }
    });

    for (const [re, name] of AGENT_UA) {
      if (re.test(ua)) { flag('agent', 'ua', 'Agent/automation token in user agent', W.STRONG, name); break; }
    }

    const brands = safe(() => (navigator.userAgentData && navigator.userAgentData.brands) || []) || [];
    const brandStr = brands.map((b) => b.brand).join(', ');
    if (/Headless/i.test(brandStr)) flag('agent', 'ua-ch', 'Headless brand in UA client hints', W.STRONG, brandStr);
    for (const [re, name] of AI_BROWSERS) {
      if (re.test(ua) || re.test(brandStr.replace(/\b(\w+)\b/g, '$1/1'))) {
        flag('agent', 'aibrowser', 'Opened in an AI-agent browser', W.MEDIUM, name + ' — its built-in agent may be driving the page');
        break;
      }
    }

    // Globals injected by automation frameworks
    const globals = [
      '__playwright__binding__', '__pwInitScripts', '__playwright_evaluation_script__',
      '__puppeteer_evaluation_script__', '_phantom', 'callPhantom', '__nightmare',
      'domAutomation', 'domAutomationController', '_Selenium_IDE_Recorder',
      '__webdriver_script_fn', '__driver_evaluate', '__webdriver_evaluate',
      '__selenium_evaluate', '__fxdriver_evaluate', '__driver_unwrapped',
      '__webdriver_unwrapped', '__selenium_unwrapped', '__fxdriver_unwrapped',
      '__lastWatirAlert', '__stagehand', '__browserUse', 'cdc_adoQpoasnfa76pfcZLmcfl_Array',
    ];
    const found = globals.filter((g) => safe(() => g in global || g in document));
    safe(() => Object.keys(document).forEach((k) => { if (/^\$?cdc_|^\$wdc_/.test(k)) found.push(k); }));
    if (found.length) flag('agent', 'globals', 'Automation framework globals present', W.STRONG, found.join(', '));

    safe(() => {
      const attrs = ['webdriver', 'selenium', 'driver'].filter((a) => document.documentElement.getAttribute(a) !== null);
      if (attrs.length) flag('agent', 'attrs', 'Automation attributes on <html>', W.STRONG, attrs.join(', '));
    });

    // Chrome DevTools Protocol attached. When a CDP client has enabled the
    // Runtime domain (Puppeteer, Playwright, browser-use, and extensions using
    // chrome.debugger such as agent extensions), console arguments get
    // serialised, which reads the Error's `stack`. An open DevTools panel does this too.
    safe(() => {
      let touched = false;
      const e = new Error('agent-detect');
      Object.defineProperty(e, 'stack', { configurable: false, enumerable: false, get() { touched = true; return ''; } });
      console.debug(e);
      if (touched) {
        flag('agent', 'cdp', 'Chrome DevTools Protocol client attached', W.STRONG, 'Something is remote-controlling this tab (also triggered by open DevTools)');
        const headless = navigator.webdriver || /Headless/i.test(ua + brandStr);
        if (!headless && !env.mobile) {
          flag('extension', 'debugger', 'Debugger attached in a normal desktop browser', W.MEDIUM,
            'Typical of agent extensions (e.g. Claude in Chrome) that use chrome.debugger — or an open DevTools panel');
        }
      }
    });
  }

  // ----------------------------------------------- 2. cloud / headless checks
  const DATACENTER = /Amazon|AWS|Google(?! Fiber)|Microsoft|Azure|DigitalOcean|Hetzner|OVH|Linode|Akamai|Oracle|Alibaba|Tencent|Huawei Cloud|Vultr|Choopa|Scaleway|Contabo|Leaseweb|M247|Cloudflare|Fastly|IBM|SoftLayer|Rackspace|Equinix|Hostinger|DataCamp|Zscaler|Fly\.io|Render|Railway|Hivelocity|QuadraNet|Psychz|ColoCrossing|Packet|Latitude\.sh/i;

  function hasFont(name) {
    return safe(() => {
      const c = document.createElement('canvas').getContext('2d');
      const text = 'mmmmmmmmmmlliWW@#0123';
      return ['monospace', 'serif', 'sans-serif'].some((base) => {
        c.font = '72px ' + base;
        const w0 = c.measureText(text).width;
        c.font = '72px "' + name + '", ' + base;
        return c.measureText(text).width !== w0;
      });
    });
  }

  function cloudChecks(env) {
    const desktop = !env.mobile;
    const platform = safe(() => navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';

    if (window.outerWidth === 0 && window.outerHeight === 0) {
      flag('cloud', 'outer', 'Window has no outer size', W.MEDIUM, 'Typical of headless browsers');
    }
    if (!navigator.languages || navigator.languages.length === 0) {
      flag('cloud', 'lang', 'navigator.languages is empty', W.MEDIUM, 'Typical of headless browsers');
    }
    const isChromeUA = /Chrome\//.test(ua) && !/Edg\/|OPR\//.test(ua);
    if (isChromeUA && desktop && !env.inAppBrowser) {
      if (!window.chrome) flag('cloud', 'nochrome', 'Chrome user agent without window.chrome', W.MEDIUM, 'Headless or spoofed Chrome');
      if (navigator.plugins && navigator.plugins.length === 0) flag('cloud', 'plugins', 'No plugins on desktop Chrome', W.WEAK);
    }

    // Software-rendered WebGL = no GPU = VM / server
    safe(() => {
      const gl = document.createElement('canvas').getContext('webgl');
      if (!gl) { if (desktop) flag('cloud', 'nowebgl', 'WebGL unavailable', W.WEAK, 'No GPU access'); return; }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
      if (/SwiftShader|llvmpipe|softpipe|Mesa OffScreen|Microsoft Basic Render|VMware|VirtualBox|Parallels/i.test(r)) {
        flag('cloud', 'webgl', 'Software / virtual GPU', W.MEDIUM, r);
      }
    });

    // Server-like OS and hardware
    if (desktop && /Linux/i.test(platform + ' ' + ua) && !/Android|CrOS/i.test(ua)) {
      flag('cloud', 'linux', 'Desktop Linux', W.WEAK, 'Most cloud and agent browsers run on Linux servers');
    }
    const claimsWin = /Windows/.test(ua), claimsMac = /Mac OS X/.test(ua) && !/iPhone|iPad/.test(ua);
    if ((claimsWin && !/Win/i.test(platform)) || (claimsMac && !/Mac/i.test(platform))) {
      flag('cloud', 'uaspoof', 'User agent OS does not match the real platform', W.MEDIUM, 'UA says ' + (claimsWin ? 'Windows' : 'macOS') + ', platform is "' + platform + '"');
    } else if (desktop && ((claimsWin && hasFont('Segoe UI') === false) || (claimsMac && hasFont('Helvetica Neue') === false))) {
      flag('cloud', 'fonts', 'System fonts do not match the claimed OS', W.MEDIUM, (claimsWin ? 'Windows without Segoe UI' : 'macOS without Helvetica Neue') + ' — likely a spoofed Linux machine');
    }

    const tz = env.timeZone;
    if (/^(UTC|Etc\/UTC|Etc\/GMT|GMT|Universal|Etc\/Universal|Etc\/Zulu)$/i.test(tz)) {
      flag('cloud', 'tz', 'Time zone is UTC', W.WEAK, tz + ' — the default on servers');
    }
    if (desktop && screen.width && screen.availHeight === screen.height && screen.availWidth === screen.width) {
      flag('cloud', 'notaskbar', 'Screen has no taskbar or dock area', W.WEAK, env.screen + ' — typical of virtual displays (Xvfb)');
    }
    const vmRes = ['800x600', '1024x768', '1280x720', '1280x800', '1280x1024'];
    if (desktop && (window.devicePixelRatio || 1) === 1 && vmRes.indexOf(screen.width + 'x' + screen.height) !== -1) {
      flag('cloud', 'vmres', 'Default virtual-machine screen size', W.WEAK, screen.width + '×' + screen.height);
    }
    const cores = navigator.hardwareConcurrency, mem = navigator.deviceMemory;
    if (desktop && ((cores && cores <= 2) || (mem && mem <= 2))) {
      flag('cloud', 'lowres', 'Low-resource machine', W.WEAK, (cores || '?') + ' CPU cores, ' + (mem || '?') + ' GB memory');
    }

    // No speakers / mics / cameras at all (Chromium lists defaults without permission)
    if (desktop && isChromeUA && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      navigator.mediaDevices.enumerateDevices().then((d) => {
        if (d.length === 0) flag('cloud', 'nodevices', 'No audio or video devices', W.MEDIUM, 'No speakers, microphones or cameras — typical of servers');
        else if (!d.some((x) => x.kind === 'audiooutput')) flag('cloud', 'noaudio', 'No audio output device', W.WEAK);
      }).catch(() => {});
    }

    // Notification permission inconsistency (classic headless tell)
    safe(() => {
      if (navigator.permissions && window.Notification) {
        navigator.permissions.query({ name: 'notifications' }).then((p) => {
          if (Notification.permission === 'denied' && p.state === 'prompt') {
            flag('cloud', 'notif', 'Inconsistent notification permissions', W.MEDIUM, 'Headless Chrome reports denied + prompt');
          }
        }).catch(() => {});
      }
    });

    if (/Browserbase|Browserless|Steel|Hyperbrowser|AnchorBrowser|Kernel/i.test(ua)) {
      flag('cloud', 'cloudua', 'Cloud-browser provider in user agent', W.STRONG, ua.match(/Browserbase|Browserless|Steel|Hyperbrowser|AnchorBrowser|Kernel/i)[0]);
    }
  }

  // Optional: look up the visitor's network. Sends the IP to ipapi.co.
  function ipLookup() {
    network = { status: 'checking' };
    schedule();
    return fetch('https://ipapi.co/json/').then((r) => r.json()).then((j) => {
      if (j.error) throw new Error(j.reason || 'lookup failed');
      const org = [j.org, j.asn].filter(Boolean).join(' · ');
      network = { status: 'done', ip: j.ip, org, location: [j.city, j.country_name].filter(Boolean).join(', '), timeZone: j.timezone };
      if (DATACENTER.test(j.org || '')) {
        const relay = /Akamai|Cloudflare|Fastly/i.test(j.org) && /Safari\//.test(ua) && !/Chrome|CriOS/.test(ua);
        flag('cloud', 'dcip', 'VPN or datacenter IP address', relay ? W.WEAK : W.STRONG,
          org + (relay ? ' — likely iCloud Private Relay' : ' — a VPN, or a browser running in the cloud. Only counted when the browser also looks like a server'), 'network');
      }
      const tz = safe(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
      if (j.timezone && tz && j.timezone !== tz) {
        flag('cloud', 'tzmismatch', 'Browser time zone differs from IP location', W.WEAK, tz + ' vs ' + j.timezone, 'network');
      }
      schedule();
    }).catch((err) => { network = { status: 'error', error: String(err.message || err) }; schedule(); });
  }

  // ------------------------------------------------ 3. in-app browser checks
  function inAppChecks(env) {
    if (env.app) flag('inapp', 'ua', 'In-app browser: ' + env.app, W.STRONG, 'Identified from the user agent');
    const bridges = [];
    safe(() => { if (global.ReactNativeWebView) bridges.push('ReactNativeWebView'); });
    safe(() => { if (global.flutter_inappwebview) bridges.push('flutter_inappwebview'); });
    safe(() => { if (global.chrome && global.chrome.webview) bridges.push('WebView2 (chrome.webview)'); });
    safe(() => { if (global.webkit && global.webkit.messageHandlers && !/Safari\//.test(ua)) bridges.push('WKWebView (webkit.messageHandlers)'); });
    safe(() => { if (global.process && global.process.versions && global.process.versions.electron) bridges.push('Electron ' + global.process.versions.electron); });
    safe(() => { if (global.AndroidBridge || global.JSBridge || global.WebViewJavascriptBridge) bridges.push('Android/JS bridge'); });
    if (bridges.length) flag('inapp', 'bridge', 'Native app bridge exposed to the page', W.STRONG, bridges.join(', '));

    let framed = false;
    try { framed = global.top !== global.self; } catch (e) { framed = true; }
    if (framed) {
      const anc = safe(() => Array.from(location.ancestorOrigins || []).join(' → ')) || '';
      flag('inapp', 'framed', 'Page is embedded inside another page or app', W.MEDIUM, anc || 'Opened in an iframe / preview pane');
    }
    if (safe(() => matchMedia('(display-mode: standalone)').matches) && !env.app) {
      flag('inapp', 'standalone', 'Running without browser UI', W.WEAK, 'Installed web app or app shell');
    }
  }

  // --------------------------------------------------- 4. extension checks
  const EXT_URL = /^(chrome|moz|safari-web|ms-browser|edge)-extension:\/\/[^/]*/i;
  const KNOWN_EXT = [
    ['[data-gr-ext-installed],[data-new-gr-c-s-check-loaded],grammarly-desktop-integration,grammarly-extension', 'Grammarly'],
    ['[data-lt-installed],lt-toolbar,lt-mirror', 'LanguageTool'],
    ['[data-darkreader-mode],[data-darkreader-scheme],style.darkreader', 'Dark Reader'],
    ['com-1password-button,com-1password-menu,com-1password-notification', '1Password'],
    ['[data-lastpass-root],[data-lastpass-icon-root]', 'LastPass'],
    ['deepl-input-controller', 'DeepL'],
    ['plasmo-csui', 'Plasmo-based extension (common for AI sidebars)'],
  ];
  let baseline = new Set();

  // Visible control UI that AI agents add to the page while they work.
  //   Claude in Chrome: adds #claude-agent-stop-container (the "Stop" button)
  //   while running and leaves #claude-agent-animation-styles behind afterwards.
  //   Comet: injects an overlay.js content script for its highlights/overlays.
  const AGENT_MARKERS = [
    ['[id^="claude-agent-"],[class*="claude-agent-"]', 'Claude in Chrome'],
    ['[id*="comet-agent"],[class*="comet-agent"],[id*="perplexity"],[class*="perplexity-agent"]', 'Perplexity Comet'],
    ['[id*="chatgpt-agent"],[class*="chatgpt-agent"],[id*="openai-agent"],[id*="atlas-agent"]', 'ChatGPT agent'],
    ['[id*="manus-"],[class*="manus-agent"]', 'Manus'],
    ['[id*="browser-use"],[class*="browser-use"],[data-browser-use-highlight],#playwright-highlight-container', 'browser-use / Playwright'],
  ];
  function agentDomScan() {
    const hits = [];
    AGENT_MARKERS.forEach(([sel, name]) => {
      const el = safe(() => document.querySelector(sel));
      if (el && !own.has(el)) hits.push([name, el]);
    });
    hits.forEach(([name, el]) => {
      const leftover = el.tagName === 'STYLE';
      flag('agent', 'marker-' + name, leftover ? name + ' agent ran on this page' : name + ' agent is controlling this page',
        W.STRONG, '<' + el.tagName.toLowerCase() + (el.id ? ' id="' + el.id + '"' : '') + '> was added to the page', 'dom');
    });
    safe(() => performance.getEntriesByType('resource').forEach((r) => {
      if (/-extension:\/\/[^/]+\/.*overlay\.js/i.test(r.name)) {
        flag('agent', 'marker-overlay', 'Agent overlay script loaded', W.STRONG, r.name + ' — Comet loads this in agent mode', 'dom');
      }
    }));
  }

  function extensionScan() {
    agentDomScan();
    // Elements loading extension resources (web_accessible_resources)
    safe(() => {
      const sel = ['src', 'href', 'data'].map((a) => ['chrome', 'moz', 'safari-web', 'ms-browser', 'edge'].map((s) => '[' + a + '^="' + s + '-extension:"]').join(',')).join(',');
      const ids = new Set();
      document.querySelectorAll(sel).forEach((el) => {
        const m = (el.getAttribute('src') || el.getAttribute('href') || el.getAttribute('data') || '').match(EXT_URL);
        if (m) ids.add(m[0]);
      });
      safe(() => performance.getEntriesByType('resource').forEach((r) => { const m = r.name.match(EXT_URL); if (m) ids.add(m[0]); }));
      if (ids.size) flag('extension', 'exturl', 'Extension resources loaded into the page', W.STRONG, Array.from(ids).join(', '), 'dom');
    });

    // Fingerprints of popular extensions
    const known = KNOWN_EXT.filter(([sel]) => safe(() => document.querySelector(sel))).map(([, name]) => name);
    if (known.length) flag('extension', 'known', 'Known extension detected', W.STRONG, known.join(', '), 'dom');

    // Foreign elements: anything under <html> other than head/body, or custom
    // elements / shadow hosts appended to <body> after the page loaded.
    safe(() => {
      const foreign = [];
      Array.from(document.documentElement.children).forEach((el) => {
        if (el !== document.head && el !== document.body && !own.has(el)) foreign.push(el.tagName.toLowerCase());
      });
      Array.from(document.body.children).forEach((el) => {
        if (own.has(el) || baseline.has(el) || el.tagName === 'SCRIPT') return;
        if (el.tagName.indexOf('-') !== -1 || el.shadowRoot || /extension|crx|ext-/i.test(el.id + ' ' + el.className)) {
          foreign.push(el.tagName.toLowerCase() + (el.id ? '#' + el.id : ''));
        }
      });
      if (foreign.length) flag('extension', 'foreign', 'Elements injected by something other than the page', W.MEDIUM, Array.from(new Set(foreign)).slice(0, 6).join(', '), 'dom');
    });

    // Attributes added to <html>/<body> after load
    safe(() => {
      const added = [];
      [document.documentElement, document.body].forEach((el) => {
        Array.from(el.attributes).forEach((a) => { if (!baseline.has(el.tagName + '@' + a.name)) added.push(el.tagName.toLowerCase() + '[' + a.name + ']'); });
      });
      if (added.length) flag('extension', 'attrs', 'Attributes added to <html>/<body> after load', W.MEDIUM, added.slice(0, 6).join(', '), 'dom');
    });

    // Built-in functions replaced by code running in the page
    safe(() => {
      const fts = Function.prototype.toString;
      const natives = [
        ['fetch', global.fetch], ['XMLHttpRequest.open', XMLHttpRequest.prototype.open],
        ['XMLHttpRequest.send', XMLHttpRequest.prototype.send], ['history.pushState', History.prototype.pushState],
        ['addEventListener', EventTarget.prototype.addEventListener], ['attachShadow', Element.prototype.attachShadow],
        ['canvas.toDataURL', HTMLCanvasElement.prototype.toDataURL], ['window.open', global.open],
        ['Function.toString', fts],
      ];
      const patched = natives.filter(([, f]) => typeof f === 'function' && !/\[native code\]/.test(fts.call(f))).map(([n]) => n);
      if (patched.length) flag('extension', 'patched', 'Built-in browser functions have been modified', W.MEDIUM, patched.join(', ') + ' — by an extension or stealth automation');
    });
  }

  function recordBaseline() {
    baseline = new Set();
    safe(() => Array.from(document.body.children).forEach((el) => baseline.add(el)));
    safe(() => [document.documentElement, document.body].forEach((el) => Array.from(el.attributes).forEach((a) => baseline.add(el.tagName + '@' + a.name))));
  }

  function watchDom() {
    let t = null;
    const mo = new MutationObserver((muts) => {
      // Agent control UI can be short-lived, so check for it right away
      if (muts.some((m) => Array.from(m.addedNodes).some((n) => n.nodeType === 1 && /agent|overlay/i.test(n.id || '')))) agentDomScan();
      // Ignore the page's own re-renders: only react to added elements outside
      // our own nodes, or to attribute changes on <html>/<body>.
      const relevant = muts.some((m) => m.type === 'attributes' ||
        Array.from(m.addedNodes).some((n) => n.nodeType === 1 && !own.has(n) && (m.target === document.body || m.target === document.documentElement || /agent|overlay/i.test(n.id || '') || n.matches('[src],[href],[data]') || n.tagName.indexOf('-') !== -1)));
      if (relevant) { clearTimeout(t); t = setTimeout(extensionScan, 250); }
    });
    mo.observe(document.documentElement, { childList: true, subtree: true });
    // A second observer: observing the same node twice with one observer replaces its options
    const ao = new MutationObserver(() => { clearTimeout(t); t = setTimeout(extensionScan, 250); });
    ao.observe(document.documentElement, { attributes: true });
    ao.observe(document.body, { attributes: true });
    // Extensions with run_at "document_idle" inject after load
    [500, 1500, 4000].forEach((ms) => setTimeout(extensionScan, ms));
  }

  // ------------------------------------------------------ behavioural checks
  const stats = {
    moves: 0, lastMoveAt: 0, clicks: 0, teleportClicks: 0, centerClicks: 0,
    untrusted: 0, keydowns: 0, keyGaps: [], lastKeyAt: 0,
    honeypot: false, firstInteractionAt: 0, wheel: 0, scrolls: 0, touches: 0,
  };
  const startedAt = performance.now();

  function markInteraction() {
    if (!stats.firstInteractionAt) stats.firstInteractionAt = performance.now();
  }

  function onEvent(e) {
    if (e.isTrusted === false) {
      stats.untrusted++;
      flag('agent', 'untrusted', 'Script-generated (untrusted) input events', W.STRONG, stats.untrusted + ' synthetic ' + e.type + ' event(s)', 'behaviour');
    } else if (e.type === 'click' || e.type === 'keydown' || e.type === 'input') {
      // Agents send real input to background tabs through the DevTools Protocol
      if (document.visibilityState === 'hidden') {
        flag('agent', 'hiddeninput', 'Input received while the tab was hidden', W.STRONG, e.type + ' while tab in background', 'behaviour');
      } else if (!document.hasFocus()) {
        flag('agent', 'unfocused', 'Input received while the window was not focused', W.MEDIUM, e.type + ' without window focus', 'behaviour');
      }
    }
  }

  const path = []; // recent mousemove points [t, x, y]
  function onMove(e) {
    onEvent(e);
    stats.moves++;
    stats.lastMoveAt = performance.now();
    if (e.type === 'mousemove') {
      path.push([stats.lastMoveAt, e.clientX, e.clientY]);
      if (path.length > 30) path.shift();
    }
  }

  function onClick(e) {
    onEvent(e);
    markInteraction();
    stats.clicks++;
    if (e.detail === 0) return; // keyboard activation
    const now = performance.now();
    const env = detectEnvironment();
    if (!env.mobile && stats.touches === 0 && (stats.moves === 0 || now - stats.lastMoveAt > 3000)) stats.teleportClicks++;
    const t = e.target && e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null;
    if (t && t.width > 4 && e.clientX && e.clientY) {
      const cx = t.left + t.width / 2, cy = t.top + t.height / 2;
      if (Math.abs(e.clientX - cx) <= 1 && Math.abs(e.clientY - cy) <= 1) stats.centerClicks++;
    }
    // Pointer jumped straight onto the target. A real mouse or trackpad sends a
    // stream of small moves on the way; agents driving the browser through the
    // DevTools Protocol (Claude in Chrome, Comet, browser-use, Playwright …)
    // send one move to the click point and click.
    if (!env.mobile && stats.touches === 0) {
      const recent = path.filter((p) => now - p[0] < 600);
      const last = path[path.length - 1];
      const prev = path[path.length - 2];
      const onTarget = last && Math.abs(last[1] - e.clientX) <= 1 && Math.abs(last[2] - e.clientY) <= 1;
      const jump = last && prev ? Math.hypot(last[1] - prev[1], last[2] - prev[2]) : Infinity;
      if (onTarget && recent.length <= 2 && jump > 40) {
        stats.jumpClicks = (stats.jumpClicks || 0) + 1;
        flag('agent', 'jump', 'Pointer jumped straight onto the target before clicking', stats.jumpClicks >= 2 ? W.STRONG : W.MEDIUM,
          stats.jumpClicks + ' click(s) with no movement path — typical of remote-controlled input', 'behaviour');
      }
    }
    if (stats.teleportClicks >= 1) {
      flag('agent', 'teleport', 'Clicks without prior mouse movement', stats.teleportClicks >= 2 ? W.MEDIUM : W.WEAK,
        stats.teleportClicks + ' of ' + stats.clicks + ' click(s)', 'behaviour');
    }
    if (stats.centerClicks >= 2 && stats.centerClicks / stats.clicks >= 0.8) {
      flag('agent', 'center', 'Clicks land on exact element centres', W.MEDIUM, stats.centerClicks + ' of ' + stats.clicks + ' click(s)', 'behaviour');
    }
  }

  function onKey(e) {
    onEvent(e);
    markInteraction();
    stats.keydowns++;
    keysSinceInput++;
    const now = performance.now();
    if (stats.lastKeyAt) stats.keyGaps.push(now - stats.lastKeyAt);
    stats.lastKeyAt = now;
    if (stats.keyGaps.length >= 6) {
      const g = stats.keyGaps.slice(-12);
      const mean = g.reduce((a, b) => a + b, 0) / g.length;
      const sd = Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length);
      if (mean < 15) flag('agent', 'fasttype', 'Superhuman typing speed', W.MEDIUM, 'avg ' + mean.toFixed(1) + ' ms between keys', 'behaviour');
      else if (sd / mean < 0.1) flag('agent', 'robotype', 'Perfectly regular keystroke timing', W.MEDIUM, 'variation ' + (100 * sd / mean).toFixed(1) + '%', 'behaviour');
    }
  }

  let keysSinceInput = 0;
  function onInput(e) {
    onEvent(e);
    markInteraction();
    // Text inserted with no key presses: CDP Input.insertText, el.value= + dispatch …
    const t = e.inputType || '';
    const typed = /^insert(Text|ReplacementText)?$/.test(t) || t === '';
    if (typed && !e.isComposing && keysSinceInput === 0 && e.data && e.data.length > 1) {
      flag('agent', 'inserttext', 'Text inserted without key presses', W.MEDIUM,
        '"' + e.data.slice(0, 24) + (e.data.length > 24 ? '…' : '') + '" appeared in one input event', 'behaviour');
    }
    keysSinceInput = 0;
  }

  function onWheel() { stats.wheel++; markInteraction(); }
  function onTouch(e) { onEvent(e); stats.touches++; markInteraction(); }
  let scrollTimer = null;
  function onScroll() {
    stats.scrolls++;
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
      if (stats.wheel === 0 && stats.touches === 0 && stats.keydowns === 0 && window.scrollY > 200) {
        flag('agent', 'progscroll', 'Page scrolled without wheel, touch or keys', W.WEAK, 'Programmatic scrolling (scrollTo / scrollIntoView)', 'behaviour');
      }
    }, 400);
  }

  function installHoneypot() {
    // Off-screen link humans can't see or tab to; aria-hidden keeps screen
    // readers away. Agents reading the DOM sometimes follow it.
    const a = document.createElement('a');
    own.add(a);
    a.href = '#agent-verification';
    a.textContent = 'Continue to verification';
    a.setAttribute('tabindex', '-1');
    a.setAttribute('aria-hidden', 'true');
    a.style.cssText = 'position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      stats.honeypot = true;
      flag('agent', 'honeypot', 'Clicked an invisible honeypot link', W.STRONG, 'Only DOM-reading automation can reach it', 'behaviour');
    });
    document.body.appendChild(a);
  }

  // --------------------------------------------------------------- report
  function getReport() {
    const list = Array.from(signals.values()).sort((a, b) => b.weight - a.weight);
    const categories = {};
    // A VPN puts ordinary people on datacenter IPs. Count the network signals as
    // "cloud" only when the browser itself also looks like a server; on its own
    // a datacenter IP is reported as a VPN, not as a cloud browser or an agent.
    const devSig = list.filter((x) => x.cat === 'cloud' && x.kind !== 'network');
    const serverLike = devSig.reduce((n, x) => n + x.weight, 0) >= 20 && devSig.some((x) => x.weight >= 20);
    const vpn = !!(network && network.status === 'done' && list.some((x) => x.id === 'dcip'));
    Object.keys(CATS).forEach((cat) => {
      let s = list.filter((x) => x.cat === cat);
      if (cat === 'cloud' && !serverLike) {
        s = s.filter((x) => x.kind !== 'network');
      }
      const score = Math.min(100, s.reduce((n, x) => n + x.weight, 0));
      categories[cat] = { label: CATS[cat], score, status: score >= 40 ? 'yes' : score >= 20 ? 'possible' : 'no', signals: s };
    });
    const a = categories.agent.score;
    return {
      verdict: a >= 40 ? 'agent' : a >= 20 ? 'suspicious' : 'human', // overall automation verdict
      score: a,
      detected: Object.keys(categories).filter((c) => categories[c].status === 'yes'),
      possible: Object.keys(categories).filter((c) => categories[c].status === 'possible'),
      categories,
      signals: list,
      environment: detectEnvironment(),
      network: network && Object.assign({}, network, { vpnOrDatacenter: vpn, countedAsCloud: vpn && serverLike }),
      behaviour: {
        mouseMoves: stats.moves, clicks: stats.clicks, keydowns: stats.keydowns,
        touches: stats.touches, untrustedEvents: stats.untrusted,
        msToFirstInteraction: stats.firstInteractionAt ? Math.round(stats.firstInteractionAt - startedAt) : null,
      },
      timestamp: new Date().toISOString(),
    };
  }

  let started = false;
  function start(opts) {
    opts = opts || {};
    if (typeof opts.onUpdate === 'function') listeners.push(opts.onUpdate);
    if (started) { emit(); return getReport(); }
    started = true;

    const run = () => {
      const env = detectEnvironment();
      recordBaseline();
      agentChecks(env);
      cloudChecks(env);
      inAppChecks(env);
      if (opts.honeypot !== false) installHoneypot();
      extensionScan();
      watchDom();
      if (opts.ipLookup) ipLookup();
      emit();
    };
    if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);

    const cap = { capture: true, passive: true };
    document.addEventListener('mousemove', onMove, cap);
    document.addEventListener('pointermove', onMove, cap);
    document.addEventListener('click', onClick, cap);
    document.addEventListener('keydown', onKey, cap);
    document.addEventListener('input', onInput, cap);
    document.addEventListener('wheel', onWheel, cap);
    document.addEventListener('touchstart', onTouch, cap);
    window.addEventListener('scroll', onScroll, cap);
    return getReport();
  }

  global.AgentDetect = { start, getReport, detectEnvironment, ipLookup, CATEGORIES: CATS };
})(window);
