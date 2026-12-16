(() => {
  const VIDEO_MARKER = 'speedControlAttached';
  const MIN_SPEED = 0.1;
  const MAX_SPEED = 16;
  const DEFAULT_MOUSE_BUTTON_SETTINGS = {
    left: { speed: 2.0, enabled: true },
    middle: { speed: 3.0, enabled: true },
    right: { speed: 1.0, enabled: true }
  };
  const MOUSE_BUTTONS = ['left', 'middle', 'right'];
  const SPEED_HOLD_INITIAL_DELAY_MS = 350;
  const SPEED_HOLD_REPEAT_MS = 80;
  const SEEK_FEEDBACK_DURATION_MS = 1500;
  const STATUS_PANEL_BASE_WIDTH = 108;
  const SPEED_STATUS_PANEL_WIDTH = 58;
  const COMBINED_SEEK_EXTRA_WIDTH = 64;
  const STATUS_PANEL_RIGHT_INSET = 40;
  // User defaults: forward 3s and backward 5s; values can be changed in the popup.
  const DEFAULT_FORWARD_SEEK_SECONDS = 3;
  const DEFAULT_BACKWARD_SEEK_SECONDS = 6;
  const MIN_SEEK_SECONDS = 1;
  const MAX_SEEK_SECONDS = 60;

  const api = {
    enabled: true,
    controls: new Map(),
    mouseButtonSettings: new WeakMap(),
    speedPress: null,
    forwardSeekSeconds: DEFAULT_FORWARD_SEEK_SECONDS,
    backwardSeekSeconds: DEFAULT_BACKWARD_SEEK_SECONDS,
    seekEnabled: true, // Seek is on by default in each tab.
    selectedAdjustment: null,
    resetWheelStroke: null,
    cancelSpeedPress: null
  };

  function getMouseButtonSettings(video) {
    let settings = api.mouseButtonSettings.get(video);
    if (!settings) {
      settings = Object.fromEntries(MOUSE_BUTTONS.map((button) => [
        button, { ...DEFAULT_MOUSE_BUTTON_SETTINGS[button] }
      ]));
      api.mouseButtonSettings.set(video, settings);
    }
    return settings;
  }

  function normalizeSeekSeconds(value, fallback) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return fallback;
    return Math.min(MAX_SEEK_SECONDS, Math.max(MIN_SEEK_SECONDS, Math.round(seconds)));
  }

  function loadSeekSettings() {
    try {
      // Keep seek values scoped to this tab. Sync storage made a change in one
      // tab unexpectedly alter the controls in another tab.
      const saved = JSON.parse(sessionStorage.getItem('videoSpeedSeekSettings') || 'null');
      if (!saved) return;
      api.forwardSeekSeconds = normalizeSeekSeconds(saved.forwardSeekSeconds, DEFAULT_FORWARD_SEEK_SECONDS);
      api.backwardSeekSeconds = normalizeSeekSeconds(saved.backwardSeekSeconds, DEFAULT_BACKWARD_SEEK_SECONDS);
      api.seekEnabled = saved.seekEnabled !== false;
    } catch (_) {}
  }

  function persistSeekSettings() {
    try {
      sessionStorage.setItem('videoSpeedSeekSettings', JSON.stringify({
        forwardSeekSeconds: api.forwardSeekSeconds,
        backwardSeekSeconds: api.backwardSeekSeconds,
        seekEnabled: api.seekEnabled
      }));
    } catch (_) {}
  }

  function updatePanelExpansion(control) {
    const expanded = control.hovered || control.speedHeld || Boolean(control.seekFeedback);
    control.popup.classList.toggle('is-hovered', control.hovered);
    control.popup.classList.toggle('is-expanded', expanded);
    control.popup.classList.toggle('is-seek-feedback', Boolean(control.seekFeedback));
    const compactStatus = expanded && !control.hovered;
    control.popup.classList.toggle('is-compact-status', compactStatus);
    const combinedStatus = control.speedHeld && Boolean(control.seekFeedback);
    const readoutWidth = control.seekReadout.getBoundingClientRect().width;
    // The compact combined row starts with the narrow speed badge and adds
    // only the readout's width. The wider hover menu keeps its own base width.
    const extraWidth = combinedStatus
      ? compactStatus
        ? Math.max(COMBINED_SEEK_EXTRA_WIDTH, Math.ceil(readoutWidth + 3))
        : Math.max(0, Math.ceil(readoutWidth - 30))
      : 0;
    let width = STATUS_PANEL_BASE_WIDTH;
    if (compactStatus && combinedStatus) width = SPEED_STATUS_PANEL_WIDTH + extraWidth;
    else if (compactStatus && control.seekFeedback) {
      width = Math.max(SPEED_STATUS_PANEL_WIDTH, Math.ceil(readoutWidth + 16));
    } else if (compactStatus && control.speedHeld) width = SPEED_STATUS_PANEL_WIDTH;
    control.popup.style.width = `${width}px`;
    let rightInset = STATUS_PANEL_RIGHT_INSET;
    if (combinedStatus) {
      rightInset += compactStatus
        ? (STATUS_PANEL_BASE_WIDTH - SPEED_STATUS_PANEL_WIDTH) / 2
        : 0;
      if (control.seekFeedback.direction > 0) rightInset -= extraWidth;
    } else if (compactStatus) {
      rightInset += (STATUS_PANEL_BASE_WIDTH - width) / 2;
    }
    control.popup.style.right = `${rightInset}px`;
    control.panel.style.width = `${width}px`;
    control.panel.style.right = '0px';
    const collapsedHeight = parseFloat(
      getComputedStyle(control.popup).getPropertyValue('--collapsed-panel-height')
    ) || 10;
    control.popup.style.height = expanded
      ? `${control.panelContent.scrollHeight}px`
      : `${collapsedHeight}px`;
    control.panel.style.height = expanded
      ? `${control.panelContent.scrollHeight}px`
      : `${collapsedHeight}px`;
  }

  function setPopupActive(control, active) {
    // Speed holds and seek feedback darken the edge tab; only hover opens the menu.
    control.popup.classList.toggle('is-active', active);
    updatePanelExpansion(control);
  }

  function renderControlStatus(control) {
    const feedback = control.seekFeedback;
    const selectedButton = control.selectedMouseButton;
    const targetSpeed = getMouseButtonSettings(control.video)[selectedButton].speed;
    const shownSpeed = control.speedHeld ? control.actualSpeed : targetSpeed;
    control.seekReadout.textContent = feedback
      ? `${feedback.direction < 0 ? '-' : '+'}${feedback.seconds} sec`
      : '';
    control.seekReadout.classList.toggle('is-visible', Boolean(feedback));
    control.seekReadout.classList.toggle('is-backward', Boolean(feedback && feedback.direction < 0));
    control.seekReadout.classList.toggle('is-forward', Boolean(feedback && feedback.direction > 0));
    control.label.classList.toggle('is-combined', Boolean(feedback && control.speedHeld));
    control.label.classList.toggle('is-speed-only', Boolean(control.speedHeld && !feedback));
    control.label.classList.toggle('is-backward', Boolean(feedback && control.speedHeld && feedback.direction < 0));
    control.label.classList.toggle('is-forward', Boolean(feedback && control.speedHeld && feedback.direction > 0));
    control.speedValue.classList.toggle('is-hidden', Boolean(feedback) && !control.speedHeld);
    control.speedValue.textContent = `${shownSpeed.toFixed(1)}x`;
    control.label.classList.toggle('is-selected', api.selectedAdjustment?.type === 'speed' &&
      api.selectedAdjustment.video === control.video);
    control.label.setAttribute('aria-pressed', String(api.selectedAdjustment?.type === 'speed' &&
      api.selectedAdjustment.video === control.video));
  }

  function showSeekLine(control, direction) {
    const line = document.createElement('span');
    line.className = `video-seek-line ${direction < 0 ? 'is-backward' : 'is-forward'}`;
    line.addEventListener('animationend', () => line.remove(), { once: true });
    control.seekLineTrack.appendChild(line);
  }

  function animateSeekArrow(readout) {
    readout.classList.remove('is-poking');
    void readout.offsetWidth;
    readout.classList.add('is-poking');
  }

  function showSeekFeedback(video, direction, seconds) {
    const control = api.controls.get(video);
    if (!control || seconds <= 0) return;
    const continues = control.seekFeedback?.direction === direction;
    control.seekFeedback = {
      direction,
      seconds: continues ? control.seekFeedback.seconds + seconds : seconds
    };
    clearTimeout(control.seekFeedbackTimer);
    renderControlStatus(control);
    setPopupActive(control, true);
    animateSeekArrow(control.seekReadout);
    showSeekLine(control, direction);
    control.seekFeedbackTimer = setTimeout(() => {
      control.seekFeedback = null;
      control.seekReadout.classList.remove('is-visible');
      renderControlStatus(control);
      setPopupActive(control, control.hovered || control.speedHeld);
    }, SEEK_FEEDBACK_DURATION_MS);
  }

  function clearSeekFeedback(video) {
    const control = api.controls.get(video);
    if (!control?.seekFeedback) return;
    clearTimeout(control.seekFeedbackTimer);
    control.seekFeedback = null;
    control.seekReadout.classList.remove('is-visible');
    renderControlStatus(control);
    setPopupActive(control, control.hovered || control.speedHeld);
  }

  function updateSeekControls(control) {
    const selection = api.selectedAdjustment;
    const buttonSettings = getMouseButtonSettings(control.video);
    renderControlStatus(control);
    control.backward.textContent = `${api.backwardSeekSeconds}s`;
    control.forward.textContent = `${api.forwardSeekSeconds}s`;
    control.toggle.textContent = 'Seek';
    control.toggle.setAttribute('aria-pressed', String(api.seekEnabled));
    control.toggle.classList.toggle('is-disabled', !api.seekEnabled);
    control.backward.classList.toggle('is-selected', selection?.type === 'seek' && selection.direction === 'backward');
    control.forward.classList.toggle('is-selected', selection?.type === 'seek' && selection.direction === 'forward');
    control.backward.setAttribute('aria-pressed', String(selection?.type === 'seek' && selection.direction === 'backward'));
    control.forward.setAttribute('aria-pressed', String(selection?.type === 'seek' && selection.direction === 'forward'));
    control.mouseButtons.forEach((buttonControl) => {
      const { button, element } = buttonControl;
      const settings = buttonSettings[button];
      const selected = control.selectedMouseButton === button;
      element.classList.toggle('is-selected', selected);
      element.classList.toggle('is-disabled', !settings.enabled);
      element.setAttribute('aria-pressed', String(selected));
      element.setAttribute('aria-label', `${button} mouse button, ${settings.speed.toFixed(1)}x, ${settings.enabled ? 'enabled' : 'disabled'}`);
      element.title = `${button[0].toUpperCase() + button.slice(1)}: ${settings.speed.toFixed(1)}x, ${settings.enabled ? 'enabled' : 'disabled'}. Click to select; double-click to toggle.`;
    });
  }

  function adjustSelectedValue(delta, sourceVideo) {
    const selection = api.selectedAdjustment;
    // Speed is the default target. Selecting a seek value temporarily routes the
    // shared +/- pair to one-second seek-setting changes instead.
    if (selection?.type !== 'seek' && api.controls.has(sourceVideo)) {
      const control = api.controls.get(sourceVideo);
      const button = selection?.type === 'speed' && selection.video === sourceVideo
        ? selection.button
        : control.selectedMouseButton;
      const buttonSettings = getMouseButtonSettings(sourceVideo)[button];
      const current = buttonSettings.speed;
      const speed = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, current + delta)) * 10) / 10;
      buttonSettings.speed = speed;
      api.controls.forEach(updateSeekControls);
      return;
    }
    if (selection?.type !== 'seek') return;
    const seekDelta = Math.sign(delta);
    if (selection.direction === 'forward') {
      api.forwardSeekSeconds = normalizeSeekSeconds(api.forwardSeekSeconds + seekDelta, DEFAULT_FORWARD_SEEK_SECONDS);
    } else {
      api.backwardSeekSeconds = normalizeSeekSeconds(api.backwardSeekSeconds + seekDelta, DEFAULT_BACKWARD_SEEK_SECONDS);
    }
    persistSeekSettings();
    api.controls.forEach(updateSeekControls);
  }

  let activeAdjustmentHold = null;
  let suppressedAdjustmentClick = null;
  function stopAdjustmentHold(event) {
    if (activeAdjustmentHold &&
        (event?.pointerId === undefined || event.pointerId === activeAdjustmentHold.pointerId)) {
      clearTimeout(activeAdjustmentHold.delayTimer);
      clearInterval(activeAdjustmentHold.repeatTimer);
      activeAdjustmentHold = null;
    }
    if (suppressedAdjustmentClick &&
        (event?.pointerId === undefined || event.pointerId === suppressedAdjustmentClick.pointerId)) {
      const suppression = suppressedAdjustmentClick;
      // Pointer adjustments happen on press; discard the browser's matching
      // release click so it cannot apply a second step.
      setTimeout(() => {
        if (suppressedAdjustmentClick === suppression) suppressedAdjustmentClick = null;
      }, 0);
    }
  }
  window.addEventListener('pointerup', stopAdjustmentHold, true);
  window.addEventListener('pointercancel', stopAdjustmentHold, true);
  window.addEventListener('blur', () => stopAdjustmentHold());

  function bindAdjustmentButton(button, delta, video) {
    button.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      stopAdjustmentHold();
      // Make the selected setting respond immediately. Seek adjustments stop
      // here; only speed adjustments start a hold-repeat timer.
      adjustSelectedValue(delta, video);
      suppressedAdjustmentClick = { button, pointerId: event.pointerId };
      if (api.selectedAdjustment?.type === 'seek') return;
      const hold = { button, pointerId: event.pointerId, delayTimer: null, repeatTimer: null };
      activeAdjustmentHold = hold;
      hold.delayTimer = setTimeout(() => {
        if (activeAdjustmentHold !== hold) return;
        adjustSelectedValue(delta, video);
        hold.repeatTimer = setInterval(() => adjustSelectedValue(delta, video), SPEED_HOLD_REPEAT_MS);
      }, SPEED_HOLD_INITIAL_DELAY_MS);
    });
    button.addEventListener('click', (event) => {
      if (event.detail !== 0 && event.button !== 0) return;
      if (event.detail !== 0 && suppressedAdjustmentClick?.button === button) {
        event.preventDefault();
        suppressedAdjustmentClick = null;
        return;
      }
      adjustSelectedValue(delta, video);
    });
  }

  function createVideoControls(video) {
    if (!(video instanceof HTMLVideoElement) || video.dataset[VIDEO_MARKER]) return;
    const host = video.parentElement;
    if (!host) return;

    video.dataset[VIDEO_MARKER] = 'true';
    getMouseButtonSettings(video);

    const popup = document.createElement('div');
    const panel = document.createElement('div');
    const seekLineTrack = document.createElement('div');
    const panelContent = document.createElement('div');
    const header = document.createElement('div');
    const label = document.createElement('button');
    const seekReadout = document.createElement('span');
    const speedValue = document.createElement('strong');
    const controlsPanel = document.createElement('div');
    const adjustmentRow = document.createElement('div');
    const speedDecrease = document.createElement('button');
    const speedIncrease = document.createElement('button');
    const speedReset = document.createElement('button');
    const seekSection = document.createElement('div');
    const seekDirectionRow = document.createElement('div');
    const backward = document.createElement('button');
    const seekToggle = document.createElement('button');
    const forward = document.createElement('button');
    const mouseButtonRow = document.createElement('div');
    const mouseButtons = MOUSE_BUTTONS.map((button) => {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'video-mouse-button';
      element.textContent = button[0].toUpperCase();
      element.dataset.mouseSpeedButton = button;
      return { button, element };
    });

    popup.className = 'video-speed-popup';
    popup.dataset.videoSpeedControl = 'true';
    popup.setAttribute('aria-label', 'Video speed controls');
    panel.className = 'video-speed-panel';
    seekLineTrack.className = 'video-seek-line-track';
    seekLineTrack.setAttribute('aria-hidden', 'true');
    panelContent.className = 'video-speed-content';
    header.className = 'video-speed-header';
    label.className = 'video-speed-label';
    label.type = 'button';
    label.dataset.adjustmentSelection = 'speed';
    label.setAttribute('aria-label', 'Select playback speed');
    seekReadout.className = 'video-seek-readout';
    speedValue.className = 'video-speed-value';
    label.append(seekReadout, speedValue);
    speedDecrease.className = speedIncrease.className = 'video-adjust-button video-speed-adjust';
    speedDecrease.type = speedIncrease.type = speedReset.type = 'button';
    speedDecrease.textContent = '-';
    speedIncrease.textContent = '+';
    speedReset.className = 'video-speed-reset';
    speedReset.textContent = String.fromCharCode(0x21bb);
    speedReset.title = 'Reset selected setting to its default';
    speedReset.setAttribute('aria-label', 'Reset selected setting to its default');
    header.append(label);

    controlsPanel.className = 'video-speed-controls';
    adjustmentRow.className = 'video-adjustment-row';
    seekSection.className = 'video-seek-section';
    seekDirectionRow.className = 'video-seek-direction-row';
    backward.className = forward.className = 'video-seek-value';
    seekToggle.className = 'video-seek-toggle';
    [backward, seekToggle, forward].forEach((button) => {
      button.type = 'button';
    });
    backward.dataset.seekValue = 'backward';
    forward.dataset.seekValue = 'forward';
    backward.setAttribute('aria-label', 'Select backward seek amount');
    forward.setAttribute('aria-label', 'Select forward seek amount');
    seekToggle.setAttribute('aria-label', 'Toggle seek controls');
    seekDirectionRow.append(backward, seekToggle, forward);
    seekSection.append(seekDirectionRow);
    mouseButtonRow.className = 'video-mouse-button-row';
    mouseButtonRow.setAttribute('aria-label', 'Mouse speed settings: click to select, double-click to enable or disable');
    mouseButtons.forEach(({ element }) => mouseButtonRow.append(element));
    adjustmentRow.append(speedDecrease, speedReset, speedIncrease);
    controlsPanel.append(adjustmentRow, seekSection, mouseButtonRow);

    const control = {
      video, popup, panel, seekLineTrack, panelContent, label, seekReadout, speedValue,
      backward, forward, toggle: seekToggle, hovered: false, speedHeld: false,
      actualSpeed: getMouseButtonSettings(video).left.speed,
      selectedMouseButton: 'left',
      mouseButtons,
      seekFeedback: null,
      seekFeedbackTimer: null
    };
    api.controls.set(video, control);
    updateSeekControls(control);
    control.renderStatus = () => renderControlStatus(control);

    let closePanelTimer = null;
    const openPanel = () => {
      clearTimeout(closePanelTimer);
      control.hovered = true;
      setPopupActive(control, true);
    };
    const schedulePanelClose = () => {
      clearTimeout(closePanelTimer);
      closePanelTimer = setTimeout(() => {
        if (popup.matches(':hover')) return;
        control.hovered = false;
        // The speed outline is a temporary menu selection; leaving the menu
        // clears it so later speed holds do not carry the outline into status.
        if (api.selectedAdjustment?.type === 'speed' && api.selectedAdjustment.video === video) {
          api.selectedAdjustment = null;
          api.controls.forEach(updateSeekControls);
        }
        const speedHeld = api.speedPress?.video === video && api.speedPress.activated;
        setPopupActive(control, speedHeld || Boolean(control.seekFeedback));
      }, 200);
    };
    popup.addEventListener('mouseenter', openPanel);
    popup.addEventListener('mouseleave', schedulePanelClose);

    const selectSpeed = (button = 'left') => {
      control.selectedMouseButton = button;
      api.selectedAdjustment = { type: 'speed', video, button };
      api.controls.forEach(updateSeekControls);
    };
    const selectSeekDirection = (direction) => {
      api.selectedAdjustment = { type: 'seek', direction };
      api.controls.forEach(updateSeekControls);
    };
    label.addEventListener('click', () => {
      selectSpeed(control.selectedMouseButton);
      label.blur();
    });
    mouseButtons.forEach(({ button, element }) => {
      element.addEventListener('click', () => selectSpeed(button));
      element.addEventListener('dblclick', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const settings = getMouseButtonSettings(video)[button];
        settings.enabled = !settings.enabled;
        api.controls.forEach(updateSeekControls);
        element.blur();
      });
    });
    // Select on press as well as click so the shared +/- buttons know the
    // intended seek value even if the site's player swallows the release click.
    backward.addEventListener('pointerdown', (event) => {
      if (event.button === 0) selectSeekDirection('backward');
    });
    backward.addEventListener('click', () => {
      // Only a deliberate click selects a value; hovering alone never highlights it.
      selectSeekDirection('backward');
      backward.blur();
    });
    forward.addEventListener('pointerdown', (event) => {
      if (event.button === 0) selectSeekDirection('forward');
    });
    forward.addEventListener('click', () => {
      selectSeekDirection('forward');
      forward.blur();
    });
    seekToggle.addEventListener('click', () => {
      api.seekEnabled = !api.seekEnabled;
      persistSeekSettings();
      api.controls.forEach(updateSeekControls);
    });
    bindAdjustmentButton(speedDecrease, -0.1, video);
    bindAdjustmentButton(speedIncrease, 0.1, video);
    speedReset.addEventListener('click', () => {
      const selection = api.selectedAdjustment;
      if (selection?.type === 'seek') {
        if (selection.direction === 'forward') {
          api.forwardSeekSeconds = DEFAULT_FORWARD_SEEK_SECONDS;
        } else {
          api.backwardSeekSeconds = DEFAULT_BACKWARD_SEEK_SECONDS;
        }
        persistSeekSettings();
      } else {
        const button = selection?.type === 'speed' && selection.video === video
          ? selection.button
          : control.selectedMouseButton;
        getMouseButtonSettings(video)[button].speed = DEFAULT_MOUSE_BUTTON_SETTINGS[button].speed;
      }
      api.controls.forEach(updateSeekControls);
      speedReset.blur();
    });

    panelContent.append(header, controlsPanel);
    panel.append(panelContent, seekLineTrack);
    popup.append(panel);
    popup.addEventListener('click', (event) => {
    // The shared +/- pair adjusts speed by default. Clicking a seek value routes
    // those same buttons to its seconds; hover alone never changes that target.
      if (!event.target.closest?.('[data-adjustment-selection], [data-seek-value], [data-mouse-speed-button], .video-adjust-button, .video-speed-reset')) {
        api.selectedAdjustment = null;
        api.controls.forEach(updateSeekControls);
      }
      event.stopPropagation();
    });
    ['mousedown', 'mouseup', 'dblclick', 'pointerdown', 'pointerup', 'pointercancel'].forEach((type) => {
      popup.addEventListener(type, (event) => event.stopPropagation());
    });
    host.appendChild(popup);
  }

  function attachVideoIn(node) {
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    if (node.matches('video')) createVideoControls(node);
    node.querySelectorAll('video').forEach(createVideoControls);
  }

  function videoAtPoint(event) {
    const path = event.composedPath ? event.composedPath() : [];
    const direct = path.find((node) => node instanceof HTMLVideoElement);
    if (direct) return direct;
    const underPointer = [...api.controls.keys()]
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left &&
          event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
      })
      .sort((a, b) => a.clientWidth * a.clientHeight - b.clientWidth * b.clientHeight)[0] || null;
    if (underPointer) return underPointer;
    // On Twitch, speed holds can happen away from the video so its controls
    // fade. Twitch VOD pages usually have one active player, so use that player
    // as the fallback; other multi-video sites still require a hovered video.
    if (/(^|\.)twitch\.tv$/i.test(location.hostname)) {
      return [...api.controls.keys()]
        .filter((video) => {
          const rect = video.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && video.readyState > 0;
        })
        .sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0] || null;
    }
    return null;
  }

  function pointIsOverVideo(video, event) {
    // Keep wheel seeking tied to the video under the pointer. This preserves
    // normal page scrolling and avoids seeking every video on multi-video pages.
    if (event.composedPath?.().includes(video)) return true;
    const rect = video.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left &&
      event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  api.videoAtPoint = videoAtPoint;
  api.pointIsOverVideo = pointIsOverVideo;
  api.getMouseButtonSettings = getMouseButtonSettings;
  api.isMouseButtonEnabled = (video, button) => getMouseButtonSettings(video)[button].enabled;
  api.setPopupActive = setPopupActive;
  api.showSeekFeedback = showSeekFeedback;
  api.clearSeekFeedback = clearSeekFeedback;
  loadSeekSettings();

  chrome.storage.sync.get({ extensionEnabled: true }, (result) => {
    api.enabled = result.extensionEnabled !== false;
    // These modules own separate gestures but share the per-frame video/control state.
    globalThis.__videoBoostModules.speed(api);
    globalThis.__videoBoostModules.seek(api);

    // Reattach controls as SPA pages replace or add their video elements.
    const observer = new MutationObserver((records) => {
      if (!api.enabled) return;
      for (const record of records) {
        record.addedNodes.forEach(attachVideoIn);
        for (const node of record.removedNodes) {
          if (node.nodeType !== Node.ELEMENT_NODE) continue;
          const videos = [...(node.matches('video') ? [node] : []), ...node.querySelectorAll('video')];
          for (const video of videos) {
            const control = api.controls.get(video);
            if (control) {
              clearTimeout(control.seekFeedbackTimer);
              control.popup.remove();
            }
            api.controls.delete(video);
            delete video.dataset[VIDEO_MARKER];
            if (api.speedPress?.video === video) api.cancelSpeedPress();
          }
        }
      }
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
    if (api.enabled) document.querySelectorAll('video').forEach(createVideoControls);
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'sync' || !changes.extensionEnabled) return;
    api.enabled = changes.extensionEnabled.newValue !== false;
    if (api.enabled) {
      document.querySelectorAll('video').forEach(createVideoControls);
      return;
    }
    api.cancelSpeedPress?.();
    for (const [video, control] of api.controls) {
      clearTimeout(control.seekFeedbackTimer);
      control.popup.remove();
      delete video.dataset[VIDEO_MARKER];
    }
    api.controls.clear();
  });
})();
