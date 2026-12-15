(() => {
  const VIDEO_MARKER = 'speedControlAttached';
  const MIN_SPEED = 0.1;
  const MAX_SPEED = 16;
  const DEFAULT_LEFT_CLICK_SPEED = 2.0;
  const SPEED_HOLD_INITIAL_DELAY_MS = 350;
  const SPEED_HOLD_REPEAT_MS = 80;
  const SEEK_FEEDBACK_DURATION_MS = 1500;
  const SEEK_FEEDBACK_FADE_MS = 180;
  const STATUS_PANEL_BASE_WIDTH = 108;
  const SPEED_STATUS_PANEL_WIDTH = 58;
  const COMBINED_SEEK_EXTRA_WIDTH = 64;
  const STATUS_PANEL_RIGHT_INSET = 40;
  // User defaults: forward 3s and backward 5s; values can be changed in the popup.
  const DEFAULT_FORWARD_SEEK_SECONDS = 3;
  const DEFAULT_BACKWARD_SEEK_SECONDS = 5;
  const MIN_SEEK_SECONDS = 1;
  const MAX_SEEK_SECONDS = 60;

  const api = {
    enabled: true,
    controls: new Map(),
    leftClickSpeeds: new WeakMap(),
    speedPress: null,
    forwardSeekSeconds: DEFAULT_FORWARD_SEEK_SECONDS,
    backwardSeekSeconds: DEFAULT_BACKWARD_SEEK_SECONDS,
    seekEnabled: true, // Seek is on by default in each tab.
    swapMouseButtons: false,
    selectedAdjustment: null,
    resetWheelStroke: null,
    cancelSpeedPress: null
  };

  function normalizeSeekSeconds(value, fallback) {
    const seconds = Number(value);
    if (!Number.isFinite(seconds)) return fallback;
    return Math.min(MAX_SEEK_SECONDS, Math.max(MIN_SEEK_SECONDS, Math.round(seconds)));
  }

  function loadSeekSettings() {
    try {
      // sessionStorage keeps seek settings in this tab instead of letting one tab
      // unexpectedly change the values in another tab via chrome.storage.sync.
      const saved = JSON.parse(sessionStorage.getItem('videoSpeedSeekSettings') || 'null');
      api.swapMouseButtons = sessionStorage.getItem('videoSpeedMouseSwap') === 'true';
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
    const compactStatus = expanded && !control.hovered;
    control.popup.classList.toggle('is-compact-status', compactStatus);
    const combinedStatus = control.speedHeld && Boolean(control.seekFeedback);
    control.popup.classList.toggle('is-combined-status', combinedStatus);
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
    const targetSpeed = api.leftClickSpeeds.get(control.video) ?? DEFAULT_LEFT_CLICK_SPEED;
    const shownSpeed = control.speedHeld ? control.actualSpeed : targetSpeed;
    control.seekReadout.textContent = feedback
      ? `${feedback.direction < 0 ? '-' : '+'}${feedback.seconds} sec`
      : '';
    control.seekReadout.classList.toggle('is-visible', Boolean(feedback));
    control.seekReadout.classList.toggle('is-backward', Boolean(feedback && feedback.direction < 0));
    control.seekReadout.classList.toggle('is-forward', Boolean(feedback && feedback.direction > 0));
    control.seekReadout.classList.toggle('is-combined', Boolean(feedback && control.speedHeld));
    control.label.classList.toggle('is-combined', Boolean(feedback && control.speedHeld));
    control.label.classList.toggle('is-speed-only', Boolean(control.speedHeld && !feedback));
    control.label.classList.toggle('is-backward', Boolean(feedback && control.speedHeld && feedback.direction < 0));
    control.label.classList.toggle('is-forward', Boolean(feedback && control.speedHeld && feedback.direction > 0));
    control.speedValue.classList.toggle('is-hidden', Boolean(feedback) && !control.speedHeld);
    control.speedValue.textContent = `${shownSpeed.toFixed(1)}x`;
    control.swapButton.classList.toggle('is-swapped', api.swapMouseButtons);
    control.swapButton.setAttribute('aria-pressed', String(api.swapMouseButtons));
    control.swapButton.title = api.swapMouseButtons
      ? 'Right hold speeds up; left hold plus scroll seeks'
      : 'Left hold speeds up; right hold plus scroll seeks';
    control.label.classList.toggle('is-selected', api.selectedAdjustment?.type === 'speed' &&
      api.selectedAdjustment.video === control.video);
    control.label.setAttribute('aria-pressed', String(api.selectedAdjustment?.type === 'speed' &&
      api.selectedAdjustment.video === control.video));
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
    control.seekReadout.classList.remove('is-fading');
    renderControlStatus(control);
    setPopupActive(control, true);
    control.seekFeedbackTimer = setTimeout(() => {
      control.seekReadout.classList.add('is-fading');
      control.seekFeedbackTimer = setTimeout(() => {
        control.seekFeedback = null;
        control.seekReadout.classList.remove('is-visible', 'is-fading');
        renderControlStatus(control);
        setPopupActive(control, control.hovered || control.speedHeld);
      }, SEEK_FEEDBACK_FADE_MS);
    }, SEEK_FEEDBACK_DURATION_MS - SEEK_FEEDBACK_FADE_MS);
  }

  function clearSeekFeedback(video) {
    const control = api.controls.get(video);
    if (!control?.seekFeedback) return;
    clearTimeout(control.seekFeedbackTimer);
    control.seekFeedback = null;
    control.seekReadout.classList.remove('is-visible', 'is-fading', 'is-pulsing');
    renderControlStatus(control);
    setPopupActive(control, control.hovered || control.speedHeld);
  }

  function updateSeekControls(control) {
    const selection = api.selectedAdjustment;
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
  }

  function pulseSelectedSeekValue(video) {
    const selection = api.selectedAdjustment;
    if (selection?.type !== 'seek') return;
    const control = api.controls.get(video);
    if (!control) return;
    const button = selection.direction === 'forward' ? control.forward : control.backward;
    button.classList.remove('is-adjusting');
    void button.offsetWidth;
    button.classList.add('is-adjusting');
  }

  function adjustSelectedValue(delta, sourceVideo) {
    const selection = api.selectedAdjustment;
    // Speed is the default target. Selecting a seek value temporarily routes the
    // shared +/- pair to one-second seek-setting changes instead.
    if (selection?.type !== 'seek' && api.controls.has(sourceVideo)) {
      const current = api.leftClickSpeeds.get(sourceVideo) ?? DEFAULT_LEFT_CLICK_SPEED;
      const speed = Math.round(Math.min(MAX_SPEED, Math.max(MIN_SPEED, current + delta)) * 10) / 10;
      api.leftClickSpeeds.set(sourceVideo, speed);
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
    pulseSelectedSeekValue(sourceVideo);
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
    api.leftClickSpeeds.set(video, DEFAULT_LEFT_CLICK_SPEED);

    const popup = document.createElement('div');
    const panel = document.createElement('div');
    const panelContent = document.createElement('div');
    const header = document.createElement('div');
    const label = document.createElement('button');
    const seekReadout = document.createElement('span');
    const speedValue = document.createElement('strong');
    const swapButton = document.createElement('button');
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

    popup.className = 'video-speed-popup';
    popup.dataset.videoSpeedControl = 'true';
    popup.setAttribute('aria-label', 'Video speed controls');
    panel.className = 'video-speed-panel';
    panelContent.className = 'video-speed-content';
    header.className = 'video-speed-header';
    label.className = 'video-speed-label';
    label.type = 'button';
    label.dataset.adjustmentSelection = 'speed';
    label.setAttribute('aria-label', 'Select playback speed');
    seekReadout.className = 'video-seek-readout';
    speedValue.className = 'video-speed-value';
    label.append(seekReadout, speedValue);
    swapButton.className = 'video-button-swap';
    swapButton.type = 'button';
    swapButton.textContent = String.fromCharCode(0x21c4);
    swapButton.setAttribute('aria-label', 'Swap left and right hold actions');
    swapButton.title = 'Left hold speeds up; right hold plus scroll seeks';
    speedDecrease.className = speedIncrease.className = 'video-adjust-button video-speed-adjust';
    speedDecrease.type = speedIncrease.type = speedReset.type = 'button';
    speedDecrease.textContent = '-';
    speedIncrease.textContent = '+';
    speedReset.className = 'video-speed-reset';
    speedReset.textContent = String.fromCharCode(0x21bb);
    speedReset.title = 'Reset selected setting to its default';
    speedReset.setAttribute('aria-label', 'Reset selected setting to its default');
    header.append(label, swapButton);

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
    adjustmentRow.append(speedDecrease, speedReset, speedIncrease);
    controlsPanel.append(adjustmentRow, seekSection);

    const control = {
      video, popup, panel, panelContent, label, seekReadout, speedValue, swapButton,
      host, backward, forward, toggle: seekToggle, hovered: false, speedHeld: false,
      actualSpeed: DEFAULT_LEFT_CLICK_SPEED, seekFeedback: null, seekFeedbackTimer: null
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
        if (panel.matches(':hover')) return;
        control.hovered = false;
        // The speed outline is a temporary menu selection; leaving the menu
        // clears it so later speed holds do not carry the outline into status.
        if (api.selectedAdjustment?.type === 'speed' && api.selectedAdjustment.video === video) {
          api.selectedAdjustment = null;
          api.controls.forEach(updateSeekControls);
        }
        const speedHeld = api.speedPress?.video === video && api.speedPress.activated;
        setPopupActive(control, speedHeld || Boolean(control.seekFeedback));
      }, 100);
    };
    panel.addEventListener('mouseenter', openPanel);
    panel.addEventListener('mouseleave', schedulePanelClose);

    const selectSpeed = () => {
      api.selectedAdjustment = { type: 'speed', video };
      api.controls.forEach(updateSeekControls);
    };
    const selectSeekDirection = (direction) => {
      api.selectedAdjustment = { type: 'seek', direction };
      api.controls.forEach(updateSeekControls);
    };
    label.addEventListener('click', () => {
      selectSpeed();
      label.blur();
    });
    swapButton.addEventListener('click', () => {
      api.swapMouseButtons = !api.swapMouseButtons;
      try {
        sessionStorage.setItem('videoSpeedMouseSwap', String(api.swapMouseButtons));
      } catch (_) {}
      api.cancelSpeedPress?.();
      api.controls.forEach(updateSeekControls);
      swapButton.blur();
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
        api.leftClickSpeeds.set(video, DEFAULT_LEFT_CLICK_SPEED);
      }
      api.controls.forEach(updateSeekControls);
      if (selection?.type === 'seek') pulseSelectedSeekValue(video);
      speedReset.blur();
    });

    panelContent.append(header, controlsPanel);
    panel.append(panelContent);
    popup.append(panel);
    popup.addEventListener('click', (event) => {
      // Selection stays visible while using the shared +/- pair; other popup clicks clear it.
      if (!event.target.closest?.('[data-adjustment-selection], [data-seek-value], .video-adjust-button, .video-speed-reset, .video-button-swap')) {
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
    // Twitch users asked to keep the pointer away so player controls fade; its
    // single main VOD remains the target anywhere else on the page.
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
    // Seeking is stricter than Twitch speed-up: wheel input off-video should
    // still scroll the page, and multi-video pages must seek only the hovered video.
    if (event.composedPath?.().includes(video)) return true;
    const rect = video.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && event.clientX >= rect.left &&
      event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
  }

  api.videoAtPoint = videoAtPoint;
  api.pointIsOverVideo = pointIsOverVideo;
  api.setPopupActive = setPopupActive;
  api.showSeekFeedback = showSeekFeedback;
  api.clearSeekFeedback = clearSeekFeedback;
  loadSeekSettings();

  chrome.storage.sync.get({ extensionEnabled: true }, (result) => {
    api.enabled = result.extensionEnabled !== false;
    // Load the behavior modules before video discovery; they share this per-frame API/state.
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
