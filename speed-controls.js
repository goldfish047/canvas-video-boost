(() => {
  const modules = globalThis.__videoBoostModules || (globalThis.__videoBoostModules = {});

  modules.speed = (api) => {
    // 450 ms leaves ordinary clicks alone and only activates an intentional hold.
    const HOLD_DELAY_MS = 450;
    const MIN_SPEED = 0.1;
    const MAX_SPEED = 16;
    // Twitch's player resets direct rate changes to 2x. DevTools showed 10x
    // briefly, then 2x; a 10 ms reapply interval kept the requested rate active.
    // Other sites use 50 ms to avoid needless work during a short hold.
    const RATE_REAPPLY_INTERVAL_MS = /(^|\.)twitch\.tv$/i.test(location.hostname) ? 10 : 50;
    let clickSuppression = null;
    let suppressAuxClickUntil = 0;
    let suppressXMouseupUntil = 0;
    let suppressRightContextMenuUntil = 0;

    function restorePlayback(press) {
      if (!press?.activated) return;
      const { video, originalRate, wasPaused } = press;
      const restore = () => {
        if (api.speedPress?.video === video) return;
        video.playbackRate = originalRate;
        if (wasPaused && !video.paused) video.pause();
        else if (!wasPaused && video.paused) video.play().catch(() => {});
        const control = api.controls.get(video);
        if (control) {
          control.speedHeld = false;
          control.actualSpeed = video.playbackRate;
          control.renderStatus?.();
          api.setPopupActive(control, control.hovered || Boolean(control.seekFeedback));
        }
      };
      restore();
      // Some players update playback after their release handlers run, so restore
      // once immediately and again after those page handlers have had a turn.
      setTimeout(restore, 0);
      setTimeout(restore, 100);
    }

    function cancelPress() {
      if (!api.speedPress) return;
      const press = api.speedPress;
      clearTimeout(press.timer);
      clearInterval(press.rateInterval);
      api.speedPress = null;
      restorePlayback(press);
      api.clearSeekFeedback?.(press.video);
      api.resetWheelStroke();
    }

    api.cancelSpeedPress = cancelPress;

    window.addEventListener('mousedown', (event) => {
      if (!api.enabled || event.button < 0 || event.button > 2) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      const speedButton = api.swapMouseButtons ? 2 : 0;
      if (event.button !== 1 && event.button !== speedButton) return;
      cancelPress();
      const video = api.videoAtPoint(event);
      if (!video) return;

      if (event.button === 1) event.preventDefault();
      const rate = event.button === 1 ? 3.0 : api.leftClickSpeeds.get(video);
      const press = {
        video,
        rate: Math.min(rate, MAX_SPEED),
        activated: false,
        timer: null,
        rateInterval: null,
        originalRate: video.playbackRate,
        wasPaused: video.paused,
        button: event.button,
        target: event.target
      };
      api.speedPress = press;
      press.timer = setTimeout(() => {
        if (api.speedPress !== press) return;
        press.activated = true;
        if (video.paused) video.play().catch(() => {});
        video.playbackRate = press.rate;
        // Keep applying the requested speed while held because Twitch (and some
        // other players) rewrite playbackRate while their own player code runs.
        press.rateInterval = setInterval(() => {
          if (api.speedPress === press && video.playbackRate !== press.rate) {
            video.playbackRate = press.rate;
          }
          const control = api.controls.get(video);
          if (api.speedPress === press && control && control.actualSpeed !== video.playbackRate) {
            control.actualSpeed = video.playbackRate;
            control.renderStatus?.();
          }
        }, RATE_REAPPLY_INTERVAL_MS);
        const control = api.controls.get(video);
        if (control) {
          control.speedHeld = true;
          control.actualSpeed = video.playbackRate;
          control.renderStatus?.();
          api.setPopupActive(control, true);
        }
      }, HOLD_DELAY_MS);
    }, true);

    document.addEventListener('selectstart', (event) => {
      // A left hold may include moving the pointer away from the player; stop
      // the browser selecting page text during that speed-control gesture.
      if (api.speedPress?.button === 0) {
        event.preventDefault();
        window.getSelection()?.removeAllRanges();
      }
    }, true);

    window.addEventListener('pointerup', (event) => {
      if (!api.speedPress?.activated || event.button !== api.speedPress.button) return;
      const press = api.speedPress;
      if (press.button === 1) suppressAuxClickUntil = Date.now() + 700;
      if (press.button === 2) suppressRightContextMenuUntil = Date.now() + 700;
      if (press.button === 0) {
        clickSuppression = {
          button: 0,
          target: press.target,
          expires: Date.now() + 600
        };
      }
      if (press.button === 0 && /(^|\.)(x\.com|twitter\.com)$/i.test(location.hostname)) {
        // X handles pointer release on the player and briefly pauses the video.
        // Swallow release for long holds, then restore the original play state.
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
      if (!api.speedPress || event.button !== api.speedPress.button) return;
      const press = api.speedPress;
      if (press.activated) {
        if (press.button === 1) suppressAuxClickUntil = Date.now() + 700;
        if (press.button === 2) suppressRightContextMenuUntil = Date.now() + 700;
        if (press.button === 0) {
          clickSuppression = {
            button: 0,
            target: press.target,
            expires: Date.now() + 600
          };
        }
      }
      cancelPress();
    }, true);

    window.addEventListener('blur', cancelPress);
    window.addEventListener('pointercancel', (event) => {
      if (api.speedPress?.activated) event.stopImmediatePropagation();
      cancelPress();
    }, true);
    window.addEventListener('dblclick', (event) => {
      if (event.target.closest?.('[data-video-speed-control="true"]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
    window.addEventListener('click', (event) => {
      const suppression = clickSuppression;
      if (!suppression || Date.now() > suppression.expires) {
        clickSuppression = null;
        return;
      }
      const sameTarget = event.target === suppression.target ||
        event.composedPath?.().includes(suppression.target);
      if (event.button === suppression.button && sameTarget) {
        event.preventDefault();
        event.stopImmediatePropagation();
        clickSuppression = null;
      }
    }, true);
    window.addEventListener('auxclick', (event) => {
      // A held middle click produces auxclick on release; suppress only that
      // follow-up so a hold does not open a link in a new tab. Short clicks remain native.
      if (event.button === 1 && Date.now() < suppressAuxClickUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressAuxClickUntil = 0;
      }
    }, true);
    window.addEventListener('contextmenu', (event) => {
      const rightSpeedHold = api.swapMouseButtons && api.speedPress?.button === 2 && api.speedPress.activated;
      if (rightSpeedHold || Date.now() < suppressRightContextMenuUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressRightContextMenuUntil = 0;
      }
    }, true);
  };
})();
