(() => {
  const VIDEO_MARKER = 'speedControlAttached';
  const HOLD_DELAY_MS = 450;
  const MIN_SPEED = 0.1;
  const MAX_SPEED = 16;
  const RATE_REAPPLY_INTERVAL_MS = /(^|\.)twitch\.tv$/i.test(location.hostname) ? 10 : 50;
  const POPUP_IDLE_OPACITY = 0.4;
  const POPUP_ACTIVE_OPACITY = 0.7;
  const SPEED_BY_MOUSE_BUTTON = {
    0: null, // Left button uses the adjustable speed shown in the popup.
    1: 3.0,  // Middle button.
    2: 2.5   // Right button.
  };
  const controls = new Map();
  const leftClickSpeeds = new WeakMap();

  let enabled = true;
  let observer;
  let pendingPress = null;
  let clickSuppression = null;
  let suppressAuxClickUntil = 0;
  let suppressXMouseupUntil = 0;
  let suppressContextMenu = false;

  function labelText(video) {
    return `Speed: ${video.playbackRate.toFixed(1)}x`;
  }

  function attachVideo(video) {
    if (!(video instanceof HTMLVideoElement) || video.dataset[VIDEO_MARKER]) return;
    const host = video.parentElement;
    if (!host) return;

    video.dataset[VIDEO_MARKER] = 'true';
    leftClickSpeeds.set(video, 2.0);
    const popup = document.createElement('div');
    const label = document.createElement('div');
    const decrease = document.createElement('button');
    const increase = document.createElement('button');
    popup.dataset.videoSpeedControl = 'true';
    popup.setAttribute('aria-label', 'Video speed controls');
    decrease.type = increase.type = 'button';
    increase.textContent = '+';
    decrease.textContent = '-';
    label.textContent = `Speed: ${leftClickSpeeds.get(video).toFixed(1)}x`;

    Object.assign(popup.style, {
      position: 'absolute', top: '5px', right: '5px', padding: '5px 7px',
      background: 'rgba(0,0,0,.75)', color: 'white', borderRadius: '6px',
      font: '12px Arial,sans-serif', zIndex: '2147483647', textAlign: 'center',
      opacity: String(POPUP_IDLE_OPACITY), pointerEvents: 'auto'
    });
    Object.assign(label.style, { whiteSpace: 'nowrap' });
    [decrease, increase].forEach((button) => Object.assign(button.style, {
      display: 'none', margin: '4px', padding: '2px 8px', fontSize: '14px',
      cursor: 'pointer', background: '#444', color: 'white', border: '0', borderRadius: '4px'
    }));
    const controlState = { popup, label, host, hovered: false };
    popup.addEventListener('mouseenter', () => {
      controlState.hovered = true;
      decrease.style.display = increase.style.display = 'inline-block';
      popup.style.opacity = String(POPUP_ACTIVE_OPACITY);
    });
    popup.addEventListener('mouseleave', () => {
      controlState.hovered = false;
      decrease.style.display = increase.style.display = 'none';
      popup.style.opacity = String(POPUP_IDLE_OPACITY);
    });
    const adjust = (delta) => {
      const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, leftClickSpeeds.get(video) + delta));
      leftClickSpeeds.set(video, speed);
      label.textContent = `Speed: ${speed.toFixed(1)}x`;
    };
    decrease.addEventListener('click', (event) => { event.stopPropagation(); adjust(-0.1); });
    increase.addEventListener('click', (event) => { event.stopPropagation(); adjust(0.1); });
    popup.append(label, decrease, increase);
    ['mousedown', 'mouseup', 'dblclick', 'pointerdown', 'pointerup'].forEach((type) => {
      popup.addEventListener(type, (event) => event.stopPropagation());
    });
    host.appendChild(popup);
    controls.set(video, controlState);
  }

  function attachIn(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches('video')) attachVideo(node);
    node.querySelectorAll('video').forEach(attachVideo);
  }

  function videoAtPoint(event) {
    const path = event.composedPath ? event.composedPath() : [];
    const direct = path.find((node) => node instanceof HTMLVideoElement);
    if (direct) return direct;
    // Canvas based players often cover the actual video element. Pick the
    // visible video under the pointer, preferring the smallest overlapping one.
    const underPointer = [...controls.keys()]
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left &&
          event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      })
      .sort((a, b) => a.clientWidth * a.clientHeight - b.clientWidth * b.clientHeight)[0] || null;
    if (underPointer) return underPointer;
    // Twitch VODs have one primary player and users often keep the cursor
    // away from it so the player's controls can fade.
    if (/(^|\.)twitch\.tv$/i.test(location.hostname)) {
      return [...controls.keys()]
        .filter((video) => {
          const rect = video.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && video.readyState > 0;
        })
        .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null;
    }
    return null;
  }

  function restorePlayback(press) {
    if (!press || !press.activated) return;
    const { video, originalRate, wasPaused } = press;
    const restore = () => {
      if (pendingPress?.video === video) return;
      video.playbackRate = originalRate;
      if (wasPaused && !video.paused) video.pause();
      else if (!wasPaused && video.paused) video.play().catch(() => {});
      const control = controls.get(video);
      if (control) {
        control.label.textContent = `Speed: ${leftClickSpeeds.get(video).toFixed(1)}x`;
        control.popup.style.opacity = String(control.hovered ? POPUP_ACTIVE_OPACITY : POPUP_IDLE_OPACITY);
      }
    };
    restore();
    // Some players change the rate in their own release handler. Reassert the
    // saved rate after those handlers have run.
    setTimeout(restore, 0);
    setTimeout(restore, 100);
  }

  function cancelPress() {
    if (!pendingPress) return;
    const press = pendingPress;
    clearTimeout(press.timer);
    clearInterval(press.rateInterval);
    pendingPress = null;
    restorePlayback(press);
  }

  window.addEventListener('mousedown', (event) => {
    if (!enabled || event.button < 0 || event.button > 2) return;
    if (event.target.closest?.('[data-video-speed-control="true"]')) return;
    cancelPress();
    const video = videoAtPoint(event);
    if (!video) return;
    // Prevent Chrome's middle-button autoscroll cursor on video surfaces.
    if (event.button === 1) event.preventDefault();
    const configuredRate = SPEED_BY_MOUSE_BUTTON[event.button];
    const rate = configuredRate === null ? leftClickSpeeds.get(video) : configuredRate;
    pendingPress = {
      video, rate: Math.min(rate, MAX_SPEED), activated: false, timer: null,
      rateInterval: null,
      originalRate: video.playbackRate, wasPaused: video.paused, button: event.button,
      target: event.target, targetPath: event.composedPath()
    };
    const press = pendingPress;
    press.timer = setTimeout(() => {
      if (pendingPress !== press) return;
      press.activated = true;
      if (press.button === 2) suppressContextMenu = true;
      if (video.paused) video.play().catch(() => {});
      video.playbackRate = press.rate;
      press.rateInterval = setInterval(() => {
        if (pendingPress === press && video.playbackRate !== press.rate) {
          video.playbackRate = press.rate;
        }
      }, RATE_REAPPLY_INTERVAL_MS);
      const control = controls.get(video);
      if (control) {
        control.label.textContent = labelText(video);
        control.popup.style.opacity = String(POPUP_ACTIVE_OPACITY);
      }
    }, HOLD_DELAY_MS);
  }, true);

  window.addEventListener('pointerup', (event) => {
    if (!pendingPress?.activated) return;
    const press = pendingPress;
    if (press.button === 1) suppressAuxClickUntil = Date.now() + 700;
    if (press.button === 0) clickSuppression = {
      button: 0, target: press.target, targetPath: press.targetPath, expires: Date.now() + 600
    };
    if (press.button === 0 && /(^|\.)(x\.com|twitter\.com)$/i.test(location.hostname)) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressXMouseupUntil = Date.now() + 250;
    }
    cancelPress();
  }, true);
  window.addEventListener('mouseup', (event) => {
    if (Date.now() < suppressXMouseupUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressXMouseupUntil = 0;
      return;
    }
    if (!pendingPress) return;
    const press = pendingPress;
    if (press.activated) {
      if (press.button === 1) suppressAuxClickUntil = Date.now() + 700;
      if (press.button === 0) clickSuppression = {
        button: 0, target: press.target, targetPath: press.targetPath, expires: Date.now() + 600
      };
    }
    cancelPress();
  }, true);
  window.addEventListener('blur', cancelPress);
  window.addEventListener('pointercancel', (event) => {
    if (pendingPress?.activated) event.stopImmediatePropagation();
    cancelPress();
  }, true);
  window.addEventListener('dblclick', (event) => {
    if (event.target.closest?.('[data-video-speed-control="true"]')) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, true);
  const suppressHeldClick = (event) => {
    const suppression = clickSuppression;
    if (!suppression || Date.now() > suppression.expires) {
      clickSuppression = null;
      return;
    }
    const eventPath = event.composedPath?.() || [];
    const sameTarget = event.target === suppression.target ||
      suppression.target?.contains?.(event.target) ||
      eventPath.includes(suppression.target) ||
      eventPath.some((node) => suppression.targetPath.includes(node));
    if (event.button === suppression.button && sameTarget) {
      event.preventDefault();
      event.stopImmediatePropagation();
      clickSuppression = null;
    }
  };
  window.addEventListener('click', suppressHeldClick, true);
  window.addEventListener('auxclick', (event) => {
    if (event.button === 1 && Date.now() < suppressAuxClickUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressAuxClickUntil = 0;
    }
  }, true);
  window.addEventListener('contextmenu', (event) => {
    if (suppressContextMenu) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressContextMenu = false;
    }
  }, true);
  document.addEventListener('fullscreenchange', () => {
    for (const [video, control] of controls) {
      const fullscreen = document.fullscreenElement;
      const parent = fullscreen?.contains(video) ? fullscreen : control.host;
      if (control.popup.parentElement !== parent) parent.appendChild(control.popup);
      control.popup.style.position = fullscreen?.contains(video) ? 'fixed' : 'absolute';
    }
  });

  chrome.storage.sync.get({ extensionEnabled: true }, (result) => {
    enabled = result.extensionEnabled !== false;
    const handleMutations = (records) => {
      for (const record of records) {
        record.addedNodes.forEach(attachIn);
        for (const node of record.removedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const removedVideos = [...(node.matches('video') ? [node] : []), ...node.querySelectorAll('video')];
          for (const video of removedVideos) {
            const control = controls.get(video);
            if (control) control.popup.remove();
            controls.delete(video);
            delete video.dataset[VIDEO_MARKER];
            if (pendingPress?.video === video) cancelPress();
          }
        }
      }
    };
    observer = new MutationObserver((records) => {
      if (enabled) handleMutations(records);
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    if (enabled) document.querySelectorAll('video').forEach(attachVideo);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.extensionEnabled) return;
    enabled = changes.extensionEnabled.newValue !== false;
    if (enabled) {
      document.querySelectorAll('video').forEach(attachVideo);
      return;
    }
    cancelPress();
    for (const [video, control] of controls) {
      control.popup.remove();
      delete video.dataset[VIDEO_MARKER];
    }
    controls.clear();
  });
})();

