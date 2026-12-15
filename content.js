(() => {
  const VIDEO_MARKER = 'speedControlAttached';
  const HOLD_DELAY_MS = 450;
  const MIN_SPEED = 0.1;
  const MAX_SPEED = 16;
  const RATE_REAPPLY_INTERVAL_MS = /(^|\.)twitch\.tv$/i.test(location.hostname) ? 10 : 50;
  const SPEED_BY_MOUSE_BUTTON = {
    0: null, // Left button uses the adjustable speed shown in the popup.
    1: 3.0   // Middle button.
    // Right button is a seek modifier and does not start a speed hold.
  };
  const DEFAULT_FORWARD_SEEK_SECONDS = 3;
  const DEFAULT_BACKWARD_SEEK_SECONDS = 5;
  const MIN_SEEK_SECONDS = 1;
  const MAX_SEEK_SECONDS = 60;
  const WHEEL_STROKE_GAP_MS = 250;
  const controls = new Map();
  const leftClickSpeeds = new WeakMap();
  let forwardSeekSeconds = DEFAULT_FORWARD_SEEK_SECONDS;
  let backwardSeekSeconds = DEFAULT_BACKWARD_SEEK_SECONDS;
  let seekEnabled = true;
  let selectedSeekDirection = null;

  let enabled = true;
  let observer;
  let pendingPress = null;
  let rightSeekPress = null;
  let clickSuppression = null;
  let suppressAuxClickUntil = 0;
  let suppressXMouseupUntil = 0;
  let suppressContextMenu = false;
  let suppressContextMenuTimer = null;
  let wheelStrokeTimer = null;
  let wheelStrokeDirection = 0;
  let wheelStrokeVideo = null;

  function labelText(video) {
    return `Speed: ${video.playbackRate.toFixed(1)}x`;
  }

  function normalizeSeekSeconds(value, fallback) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return fallback;
    return Math.min(MAX_SEEK_SECONDS, Math.max(MIN_SEEK_SECONDS, Math.round(seconds)));
  }

  function persistSeekSettings() {
    try {
      sessionStorage.setItem('videoSpeedSeekSettings', JSON.stringify({
        forwardSeekSeconds,
        backwardSeekSeconds,
        seekEnabled
      }));
    } catch (_) {}
  }

  try {
    const savedSeekSettings = JSON.parse(sessionStorage.getItem('videoSpeedSeekSettings') || 'null');
    if (savedSeekSettings) {
      forwardSeekSeconds = normalizeSeekSeconds(savedSeekSettings.forwardSeekSeconds, DEFAULT_FORWARD_SEEK_SECONDS);
      backwardSeekSeconds = normalizeSeekSeconds(savedSeekSettings.backwardSeekSeconds, DEFAULT_BACKWARD_SEEK_SECONDS);
      seekEnabled = savedSeekSettings.seekEnabled !== false;
    }
  } catch (_) {}

  function updateSeekControls(control) {
    control.backward.textContent = `${backwardSeekSeconds}s`;
    control.forward.textContent = `${forwardSeekSeconds}s`;
    control.toggle.textContent = seekEnabled ? 'Seek' : 'Seek';
    control.toggle.setAttribute('aria-pressed', String(seekEnabled));
    control.toggle.style.opacity = seekEnabled ? '1' : '.5';
    control.toggle.style.background = seekEnabled ? '#555' : '#222';
    control.backward.style.borderColor = selectedSeekDirection === 'backward' ? '#ddd' : 'transparent';
    control.forward.style.borderColor = selectedSeekDirection === 'forward' ? '#ddd' : 'transparent';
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
    const seekSection = document.createElement('div');
    const seekDirectionRow = document.createElement('div');
    const backward = document.createElement('button');
    const seekToggle = document.createElement('button');
    const forward = document.createElement('button');
    const seekDecrease = document.createElement('button');
    const seekIncrease = document.createElement('button');
    const seekAdjustRow = document.createElement('div');
    popup.dataset.videoSpeedControl = 'true';
    popup.setAttribute('aria-label', 'Video speed controls');
    decrease.type = increase.type = 'button';
    increase.textContent = '+';
    decrease.textContent = '-';
    [backward, seekToggle, forward].forEach((button) => {
      button.type = 'button';
      Object.assign(button.style, {
        margin: '2px', padding: '2px 6px', color: 'white', background: '#333',
        border: '1px solid transparent', borderRadius: '4px', fontSize: '12px', cursor: 'pointer',
        outline: 'none', boxShadow: 'none'
      });
    });
    const adjustmentButtonStyle = {
      margin: '4px', padding: '2px 8px',
      fontSize: '14px', cursor: 'pointer', background: '#444', color: 'white',
      border: 'none', borderRadius: '4px', outline: 'none', boxShadow: 'none'
    };
    [decrease, increase, seekDecrease, seekIncrease].forEach((button) => {
      button.type = 'button';
      Object.assign(button.style, adjustmentButtonStyle);
    });
    backward.setAttribute('aria-label', 'Select backward seek amount');
    forward.setAttribute('aria-label', 'Select forward seek amount');
    backward.dataset.seekValue = 'backward';
    forward.dataset.seekValue = 'forward';
    seekToggle.setAttribute('aria-label', 'Toggle seek controls');
    seekDecrease.textContent = '-';
    seekIncrease.textContent = '+';
    seekDecrease.dataset.seekAdjust = 'true';
    seekIncrease.dataset.seekAdjust = 'true';
    seekSection.style.display = 'none';
    seekDirectionRow.style.display = 'flex';
    seekDirectionRow.style.justifyContent = 'space-between';
    seekSection.append(seekDirectionRow);
    seekDirectionRow.append(backward, seekToggle, forward);
    seekAdjustRow.append(seekDecrease, seekIncrease);
    seekSection.append(seekAdjustRow);
    label.textContent = `Speed: ${leftClickSpeeds.get(video).toFixed(1)}x`;
    Object.assign(popup.style, {
      position: 'absolute', top: '5px', right: '5px', padding: '5px 7px',
      background: 'rgba(0,0,0,.75)', color: 'white', borderRadius: '6px',
      font: '12px Arial,sans-serif', zIndex: '2147483647', textAlign: 'center',
      opacity: '0.4', pointerEvents: 'auto', userSelect: 'none'
    });
    Object.assign(label.style, { whiteSpace: 'nowrap' });
    decrease.style.display = increase.style.display = 'none';
    const controlState = {
      popup, label, host, backward, forward, toggle: seekToggle, seekSection, hovered: false
    };
    updateSeekControls(controlState);
    popup.addEventListener('mouseenter', () => {
      controlState.hovered = true;
      decrease.style.display = increase.style.display = 'inline-block';
      seekSection.style.display = 'block';
      popup.style.opacity = '0.7';
    });
    popup.addEventListener('mouseleave', () => {
      controlState.hovered = false;
      decrease.style.display = increase.style.display = 'none';
      seekSection.style.display = 'none';
      popup.style.opacity = '0.4';
    });
    backward.addEventListener('click', () => {
      selectedSeekDirection = 'backward';
      controls.forEach(updateSeekControls);
      backward.blur();
    });
    forward.addEventListener('click', () => {
      selectedSeekDirection = 'forward';
      controls.forEach(updateSeekControls);
      forward.blur();
    });
    seekToggle.addEventListener('click', () => {
      seekEnabled = !seekEnabled;
      persistSeekSettings();
      controls.forEach(updateSeekControls);
    });
    const adjustSeek = (delta) => {
      if (!selectedSeekDirection) return;
      if (selectedSeekDirection === 'forward') {
        forwardSeekSeconds = normalizeSeekSeconds(forwardSeekSeconds + delta, DEFAULT_FORWARD_SEEK_SECONDS);
      } else {
        backwardSeekSeconds = normalizeSeekSeconds(backwardSeekSeconds + delta, DEFAULT_BACKWARD_SEEK_SECONDS);
      }
      persistSeekSettings();
      controls.forEach(updateSeekControls);
    };
    seekDecrease.addEventListener('click', () => adjustSeek(-1));
    seekIncrease.addEventListener('click', () => adjustSeek(1));
    const adjust = (delta) => {
      const speed = Math.min(MAX_SPEED, Math.max(MIN_SPEED, leftClickSpeeds.get(video) + delta));
      leftClickSpeeds.set(video, speed);
      label.textContent = `Speed: ${speed.toFixed(1)}x`;
    };
    decrease.addEventListener('click', () => adjust(-0.1));
    increase.addEventListener('click', () => adjust(0.1));
    popup.append(label, decrease, increase, seekSection);
    popup.addEventListener('click', (event) => {
      if (!event.target.closest?.('[data-seek-value], [data-seek-adjust]')) {
        selectedSeekDirection = null;
        controls.forEach(updateSeekControls);
      }
      event.stopPropagation();
    });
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

  function pointIsOverVideo(video, event) {
    if (event.composedPath?.().includes(video)) return true;
    const rect = video.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left &&
      event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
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
        control.popup.style.opacity = control.hovered ? '0.7' : '0.4';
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
    resetWheelStroke();
  }

  function resetWheelStroke() {
    clearTimeout(wheelStrokeTimer);
    wheelStrokeTimer = null;
    wheelStrokeDirection = 0;
    wheelStrokeVideo = null;
  }

  function seekByStroke(video, direction) {
    const offset = direction > 0 ? forwardSeekSeconds : backwardSeekSeconds;
    const nextTime = Math.max(0, video.currentTime + direction * offset);
    video.currentTime = Number.isFinite(video.duration)
      ? Math.min(video.duration, nextTime)
      : nextTime;
  }

  function suppressRightContextMenuBriefly() {
    suppressContextMenu = true;
    clearTimeout(suppressContextMenuTimer);
    suppressContextMenuTimer = setTimeout(() => {
      suppressContextMenu = false;
    }, 700);
  }

  window.addEventListener('mousedown', (event) => {
    if (!enabled || event.button < 0 || event.button > 2) return;
    if (event.target.closest?.('[data-video-speed-control="true"]')) return;
    if (event.button === 2) {
      const video = videoAtPoint(event);
      const press = { video, wheelUsed: false, longHeld: false, timer: null };
      rightSeekPress = press;
      press.timer = setTimeout(() => {
        if (rightSeekPress === press) press.longHeld = true;
      }, HOLD_DELAY_MS);
      return; // A right hold is now a seek modifier; a short right-click stays native.
    }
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
      if (video.paused) video.play().catch(() => {});
      video.playbackRate = press.rate;
      press.rateInterval = setInterval(() => {
        if (pendingPress === press && video.playbackRate !== press.rate) {
          video.playbackRate = press.rate;
        }
        const control = controls.get(video);
        if (pendingPress === press && control) {
          const actualSpeed = labelText(video);
          if (control.label.textContent !== actualSpeed) control.label.textContent = actualSpeed;
        }
      }, RATE_REAPPLY_INTERVAL_MS);
      const control = controls.get(video);
      if (control) {
        control.label.textContent = labelText(video);
        control.popup.style.opacity = '0.7';
      }
    }, HOLD_DELAY_MS);
  }, true);

  window.addEventListener('wheel', (event) => {
    if (event.target.closest?.('[data-video-speed-control="true"]')) return;
    if (!seekEnabled) return;
    if (event.deltaY === 0) return;
    const pointerVideo = videoAtPoint(event);
    const leftVideo = pendingPress?.button === 0 ? pendingPress.video : null;
    const video = leftVideo || (rightSeekPress ? pointerVideo : null);
    if (!video || !pointIsOverVideo(video, event)) return;
    if (leftVideo && pointerVideo && pointerVideo !== leftVideo) return;
    if (rightSeekPress) rightSeekPress.video = video;

    event.preventDefault();
    event.stopPropagation();
    if (rightSeekPress) {
      rightSeekPress.wheelUsed = true;
      suppressRightContextMenuBriefly();
    }

    // Down seeks forward; up seeks backward. Ignore extra wheel events in the
    // same stroke until the wheel has been quiet for the configured gap.
    const direction = Math.sign(event.deltaY);
    const sameStroke = wheelStrokeTimer !== null &&
      direction === wheelStrokeDirection && video === wheelStrokeVideo;
    if (!sameStroke) seekByStroke(video, direction);
    clearTimeout(wheelStrokeTimer);
    wheelStrokeDirection = direction;
    wheelStrokeVideo = video;
    wheelStrokeTimer = setTimeout(resetWheelStroke, WHEEL_STROKE_GAP_MS);
  }, { capture: true, passive: false });

  document.addEventListener('selectstart', (event) => {
    if (pendingPress?.button === 0) {
      event.preventDefault();
      window.getSelection()?.removeAllRanges();
    }
  }, true);

  window.addEventListener('pointerup', (event) => {
    if (event.button === 2 && rightSeekPress) {
      const press = rightSeekPress;
      clearTimeout(press.timer);
      if (press.wheelUsed || press.longHeld) suppressRightContextMenuBriefly();
      rightSeekPress = null;
      resetWheelStroke();
    }
    if (!pendingPress?.activated || event.button !== pendingPress.button) return;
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
    if (event.button === 2 && rightSeekPress) {
      const press = rightSeekPress;
      clearTimeout(press.timer);
      if (press.wheelUsed || press.longHeld) suppressRightContextMenuBriefly();
      rightSeekPress = null;
      resetWheelStroke();
    }
    if (!pendingPress || event.button !== pendingPress.button) return;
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
    if (suppressContextMenu || rightSeekPress?.wheelUsed || rightSeekPress?.longHeld) {
      event.preventDefault();
      event.stopImmediatePropagation();
      suppressContextMenu = false;
      clearTimeout(suppressContextMenuTimer);
      suppressContextMenuTimer = null;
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
    if (area !== 'sync') return;
    if (!changes.extensionEnabled) return;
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

