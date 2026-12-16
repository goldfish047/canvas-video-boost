(() => {
  const modules = globalThis.__videoBoostModules || (globalThis.__videoBoostModules = {});

  modules.speed = (api) => {
    // 450 ms leaves ordinary clicks alone and only activates an intentional hold.
    const HOLD_DELAY_MS = 450;
    const MIN_SPEED = 0.1;
    const MAX_SPEED = 16;
    // Directly setting the video element bypasses player-menu caps (such as
    // YouTube's 2x menu limit). Twitch can then overwrite the element's rate,
    // so reapply while held; use a slower interval on other sites.
    const RATE_REAPPLY_INTERVAL_MS = /(^|\.)twitch\.tv$/i.test(location.hostname) ? 10 : 50;
    let clickSuppression = null;
    let suppressXMouseupUntil = 0;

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
      // Restore around the site's own release handlers. X/Twitter briefly pauses
      // on left-button release, while other players may restore their own rate.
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
      const buttonName = ['left', 'middle', 'right'][event.button];
      const video = api.videoAtPoint(event);
      if (!video) return;
      const buttonSettings = api.getMouseButtonSettings(video)[buttonName];
      if (!buttonSettings.enabled) return;
      cancelPress();

      if (event.button === 1) event.preventDefault();
      const press = {
        video,
        rate: Math.min(buttonSettings.speed, MAX_SPEED),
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

    function finishPress(event) {
      if (event.type === 'mouseup' && Date.now() < suppressXMouseupUntil) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressXMouseupUntil = 0;
        return;
      }
      if (!api.speedPress || event.button !== api.speedPress.button) return;
      const press = api.speedPress;
      if (press.activated) {
        // Suppress only the ordinary click produced after a hold changed speed.
        if (press.button === 0) {
          clickSuppression = {
            button: 0,
            target: press.target,
            expires: Date.now() + 600
          };
        }
        if (event.type === 'pointerup' && press.button === 0 &&
            /(^|\.)(x\.com|twitter\.com)$/i.test(location.hostname)) {
          // X pauses on release; restore the original play state after its handler.
          event.preventDefault();
          event.stopImmediatePropagation();
          suppressXMouseupUntil = Date.now() + 250;
        }
      }
      cancelPress();
    }
    // Pointer events are primary; mouseup remains as a fallback for players
    // and embedded frames that do not deliver pointerup consistently.
    window.addEventListener('pointerup', finishPress, true);
    window.addEventListener('mouseup', finishPress, true);

    window.addEventListener('blur', cancelPress);
    window.addEventListener('pointercancel', (event) => {
      if (api.speedPress?.activated) event.stopImmediatePropagation();
      cancelPress();
    }, true);
    window.addEventListener('dblclick', (event) => {
      if (event.target.closest?.('[data-mouse-speed-button]')) return;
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
  };
})();
