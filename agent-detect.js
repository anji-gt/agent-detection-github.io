/*!
 * agent-detect.js — client-side AI agent / automation detection
 *
 * Detects when a page is being driven by an AI agent or automation tool
 * (Claude in Chrome, ChatGPT agent/Operator, Perplexity Comet, browser-use,
 * Playwright, Puppeteer, Selenium, headless Chrome …) and reports which
 * in-app browser (Instagram, Facebook, LinkedIn, WebView …) the page is in.
 *
 * Detection is probabilistic. Each signal has a weight; the weights are
 * summed into a 0–100 score. No single weak signal is proof.
 *
 * Usage:
 *   AgentDetect.start({ onUpdate: (report) => console.log(report) });
 *   AgentDetect.getReport();   // current report at any time
 */
(function (global) {
  'use strict';

  const W = { STRONG: 40, MEDIUM: 20, WEAK: 8 };

  // ---------------------------------------------------------------- helpers
  const ua = navigator.userAgent || '';
  const signals = new Map(); // id -> {id, label, weight, detail, kind}
  let listeners = [];

  function flag(id, label, weight, detail, kind) {
    const prev = signals.get(id);
    if (prev && prev.weight >= weight) return;
    signals.set(id, { id, label, weight, detail: detail || '', kind: kind || 'static' });
    emit();
  }

  function emit() {
    const r = getReport();
    listeners.forEach((fn) => { try { fn(r); } catch (e) { /* ignore */ } });
  }

  // ------------------------------------------------- in-app browser detection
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
    [/GSA\//i, 'Google app'],
    [/Electron\//i, 'Electron app (e.g. desktop app with built-in browser)'],
  ];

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
      mobile: /Mobi|Android|iPhone|iPad/i.test(ua),
      userAgent: ua,
    };
  }

  // --------------------------------------------------------- static checks
  const AGENT_UA = [
    [/HeadlessChrome/i, 'HeadlessChrome'],
    [/PhantomJS/i, 'PhantomJS'],
    [/Puppeteer/i, 'Puppeteer'],
    [/Playwright/i, 'Playwright'],
    [/Selenium|WebDriver/i, 'Selenium/WebDriver'],
    [/ChatGPT-User|OAI-SearchBot|GPTBot|OpenAI/i, 'OpenAI agent/crawler'],
    [/Claude-User|Claude-Web|ClaudeBot|anthropic-ai|Claude-SearchBot/i, 'Anthropic agent/crawler'],
    [/Perplexity-User|PerplexityBot/i, 'Perplexity agent/crawler'],
    [/Google-Extended|GoogleOther|Gemini/i, 'Google AI fetcher'],
    [/Bytespider|CCBot|Amazonbot|Applebot|meta-externalagent|DuckAssistBot|cohere-ai|MistralAI-User/i, 'AI crawler'],
    [/browser-use|BrowserUse|Stagehand|Browserbase|Skyvern|MultiOn/i, 'Agent framework'],
    [/bot|crawler|spider/i, 'Generic bot'],
  ];

  function staticChecks() {
    // 1. navigator.webdriver — set by WebDriver/CDP automation by default
    if (navigator.webdriver === true) {
      flag('webdriver', 'navigator.webdriver is true', W.STRONG, 'Browser reports it is under automation control');
    }

    // 2. User-agent tokens
    for (const [re, name] of AGENT_UA) {
      if (re.test(ua)) { flag('ua', 'Agent/automation token in user agent', W.STRONG, name); break; }
    }
    try {
      const brands = (navigator.userAgentData && navigator.userAgentData.brands) || [];
      if (brands.some((b) => /Headless/i.test(b.brand))) {
        flag('ua-ch', 'Headless brand in UA client hints', W.STRONG, brands.map((b) => b.brand).join(', '));
      }
    } catch (e) { /* ignore */ }

    // 3. Globals injected by automation frameworks
    const globals = [
      '__playwright__binding__', '__pwInitScripts', '__playwright_evaluation_script__',
      '__puppeteer_evaluation_script__', '_phantom', 'callPhantom', '__nightmare',
      'domAutomation', 'domAutomationController', '_Selenium_IDE_Recorder',
      '__webdriver_script_fn', '__driver_evaluate', '__webdriver_evaluate',
      '__selenium_evaluate', '__fxdriver_evaluate', '__driver_unwrapped',
      '__webdriver_unwrapped', '__selenium_unwrapped', '__fxdriver_unwrapped',
      '__lastWatirAlert', '__stagehand', '__browserUse', 'cdc_adoQpoasnfa76pfcZLmcfl_Array',
    ];
    const found = globals.filter((g) => { try { return g in global || g in document; } catch (e) { return false; } });
    try {
      Object.keys(document).forEach((k) => { if (/^\$?cdc_|^\$wdc_/.test(k)) found.push(k); });
    } catch (e) { /* ignore */ }
    if (found.length) flag('globals', 'Automation framework globals present', W.STRONG, found.join(', '));

    try {
      const attrs = ['webdriver', 'selenium', 'driver'].filter((a) => document.documentElement.getAttribute(a) !== null);
      if (attrs.length) flag('attrs', 'Automation attributes on <html>', W.STRONG, attrs.join(', '));
    } catch (e) { /* ignore */ }

    // 4. Headless environment hints
    if (window.outerWidth === 0 && window.outerHeight === 0) {
      flag('outer', 'Window has no outer dimensions', W.MEDIUM, 'Typical of headless browsers');
    }
    if (!navigator.languages || navigator.languages.length === 0) {
      flag('lang', 'navigator.languages is empty', W.MEDIUM);
    }
    const isChromeUA = /Chrome\//.test(ua) && !/Edg\/|OPR\//.test(ua);
    const env = detectEnvironment();
    if (isChromeUA && !env.mobile && !env.inAppBrowser) {
      if (!window.chrome) flag('nochrome', 'Chrome UA without window.chrome', W.MEDIUM);
      if (navigator.plugins && navigator.plugins.length === 0) {
        flag('plugins', 'No browser plugins on desktop Chrome', W.WEAK);
      }
    }

    // 5. Software-rendered WebGL (headless / cloud VM browsers)
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        const r = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : '';
        if (/SwiftShader|llvmpipe|softpipe|Mesa OffScreen/i.test(r)) {
          flag('webgl', 'Software WebGL renderer', W.MEDIUM, r + ' — common in headless/cloud agent browsers');
        }
      }
    } catch (e) { /* ignore */ }

    // 6. Notification permission inconsistency (classic headless tell)
    try {
      if (navigator.permissions && window.Notification) {
        navigator.permissions.query({ name: 'notifications' }).then((p) => {
          if (Notification.permission === 'denied' && p.state === 'prompt') {
            flag('notif', 'Inconsistent notification permissions', W.MEDIUM, 'Headless Chrome reports denied + prompt');
          }
        }).catch(() => {});
      }
    } catch (e) { /* ignore */ }

    // 7. Chrome DevTools Protocol (CDP) attached.
    //    When a CDP client has enabled the Runtime domain (Puppeteer, Playwright,
    //    browser-use and extensions using chrome.debugger), console arguments are
    //    serialized, which reads the Error's `stack` property.
    //    NOTE: an open DevTools window triggers this too.
    try {
      let touched = false;
      const e = new Error('agent-detect');
      Object.defineProperty(e, 'stack', { configurable: false, enumerable: false, get() { touched = true; return ''; } });
      console.debug(e);
      if (touched) flag('cdp', 'Chrome DevTools Protocol client attached', W.STRONG, 'Runtime domain is serializing console args (also triggered by open DevTools)');
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------ behavioural checks
  const stats = {
    moves: 0, lastMoveAt: 0, clicks: 0, teleportClicks: 0, centerClicks: 0,
    untrusted: 0, keydowns: 0, inputsWithoutKeys: 0, keyGaps: [], lastKeyAt: 0,
    honeypot: false, firstInteractionAt: 0, wheel: 0, scrolls: 0, touches: 0,
  };
  const startedAt = performance.now();

  function markInteraction() {
    if (!stats.firstInteractionAt) stats.firstInteractionAt = performance.now();
  }

  function onEvent(e) {
    if (e.isTrusted === false) {
      stats.untrusted++;
      flag('untrusted', 'Script-generated (untrusted) input events', W.STRONG, stats.untrusted + ' synthetic ' + e.type + ' event(s)', 'behaviour');
    }
  }

  function onMove(e) {
    onEvent(e);
    stats.moves++;
    stats.lastMoveAt = performance.now();
  }

  function onClick(e) {
    onEvent(e);
    markInteraction();
    stats.clicks++;
    const now = performance.now();

    // A click with no pointer movement before it (desktop only — touch has no hover)
    const env = detectEnvironment();
    if (!env.mobile && stats.touches === 0 && (stats.moves === 0 || now - stats.lastMoveAt > 3000)) {
      stats.teleportClicks++;
    }

    // Clicks landing on the exact pixel centre of the target
    const t = e.target && e.target.getBoundingClientRect ? e.target.getBoundingClientRect() : null;
    if (t && t.width > 4 && e.clientX && e.clientY) {
      const cx = t.left + t.width / 2, cy = t.top + t.height / 2;
      if (Math.abs(e.clientX - cx) <= 1 && Math.abs(e.clientY - cy) <= 1) stats.centerClicks++;
    }

    // Keyboard "Enter" activation yields clientX/Y 0 — ignore those
    if (e.detail === 0) return;

    if (stats.teleportClicks >= 1) {
      flag('teleport', 'Clicks without prior mouse movement', stats.teleportClicks >= 2 ? W.MEDIUM : W.WEAK,
        stats.teleportClicks + ' of ' + stats.clicks + ' click(s)', 'behaviour');
    }
    if (stats.centerClicks >= 2 && stats.centerClicks / stats.clicks >= 0.8) {
      flag('center', 'Clicks land on exact element centres', W.MEDIUM,
        stats.centerClicks + ' of ' + stats.clicks + ' click(s)', 'behaviour');
    }
  }

  function onKey(e) {
    onEvent(e);
    markInteraction();
    stats.keydowns++;
    const now = performance.now();
    if (stats.lastKeyAt) stats.keyGaps.push(now - stats.lastKeyAt);
    stats.lastKeyAt = now;
    if (stats.keyGaps.length >= 6) {
      const g = stats.keyGaps.slice(-12);
      const mean = g.reduce((a, b) => a + b, 0) / g.length;
      const sd = Math.sqrt(g.reduce((a, b) => a + (b - mean) ** 2, 0) / g.length);
      if (mean < 15) {
        flag('fasttype', 'Superhuman typing speed', W.MEDIUM, 'avg ' + mean.toFixed(1) + ' ms between keys', 'behaviour');
      } else if (sd / mean < 0.1) {
        flag('robotype', 'Perfectly regular keystroke timing', W.MEDIUM, 'variation ' + (100 * sd / mean).toFixed(1) + '%', 'behaviour');
      }
    }
  }

  let keysSinceInput = 0;
  function onKeyForInput() { keysSinceInput++; }
  function onInput(e) {
    onEvent(e);
    markInteraction();
    // Text inserted with no key presses: CDP Input.insertText, el.value= + dispatch, etc.
    // Exclude paste, autofill, dictation and IME composition.
    const t = e.inputType || '';
    const typed = /^insert(Text|ReplacementText)?$/.test(t) || t === '';
    if (typed && !e.isComposing && keysSinceInput === 0 && e.data && e.data.length > 1) {
      stats.inputsWithoutKeys++;
      flag('inserttext', 'Text inserted without key presses', W.MEDIUM,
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
      // Large scroll with no wheel/touch/keyboard behind it = programmatic scrolling
      if (stats.scrolls > 0 && stats.wheel === 0 && stats.touches === 0 && stats.keydowns === 0 && window.scrollY > 200) {
        flag('progscroll', 'Page scrolled without wheel, touch or keys', W.WEAK, 'Programmatic scrolling (scrollTo / scrollIntoView)', 'behaviour');
      }
    }, 400);
  }

  function installHoneypot() {
    // An off-screen link humans cannot see or tab to. Agents that act on the DOM
    // or accessibility tree sometimes follow it. aria-hidden keeps it away from
    // screen readers so assistive-tech users don't trip it.
    const a = document.createElement('a');
    a.href = '#agent-verification';
    a.textContent = 'Continue to verification';
    a.setAttribute('tabindex', '-1');
    a.setAttribute('aria-hidden', 'true');
    a.style.cssText = 'position:absolute;left:-10000px;top:auto;width:1px;height:1px;overflow:hidden;';
    a.addEventListener('click', (e) => {
      e.preventDefault();
      stats.honeypot = true;
      flag('honeypot', 'Clicked an invisible honeypot link', W.STRONG, 'Only DOM-reading automation can reach it', 'behaviour');
    });
    document.body.appendChild(a);
  }

  // --------------------------------------------------------------- report
  function getReport() {
    const list = Array.from(signals.values()).sort((a, b) => b.weight - a.weight);
    const score = Math.min(100, list.reduce((s, x) => s + x.weight, 0));
    let verdict = 'human';
    if (score >= 40) verdict = 'agent';
    else if (score >= 20) verdict = 'suspicious';
    return {
      verdict,                    // 'human' | 'suspicious' | 'agent'
      score,                      // 0–100
      signals: list,
      environment: detectEnvironment(),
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

    staticChecks();

    const cap = { capture: true, passive: true };
    document.addEventListener('mousemove', onMove, cap);
    document.addEventListener('pointermove', onMove, cap);
    document.addEventListener('click', onClick, cap);
    document.addEventListener('keydown', onKey, cap);
    document.addEventListener('keydown', onKeyForInput, cap);
    document.addEventListener('input', onInput, cap);
    document.addEventListener('wheel', onWheel, cap);
    document.addEventListener('touchstart', onTouch, cap);
    window.addEventListener('scroll', onScroll, cap);

    if (opts.honeypot !== false) {
      if (document.body) installHoneypot();
      else document.addEventListener('DOMContentLoaded', installHoneypot);
    }
    emit();
    return getReport();
  }

  global.AgentDetect = { start, getReport, detectEnvironment };
})(window);
