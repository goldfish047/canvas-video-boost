(() => {
  const modules = globalThis.__videoBoostModules || (globalThis.__videoBoostModules = {});

  modules.seek = (api) => {
    // Treat a wheel stroke as one seek, even when the browser emits many ticks.
    const WHEEL_STROKE_GAP_MS = 250;
    const HOLD_DELAY_MS = 450;
    let rightSeekPress = null;
    let leftSeekPress = null;
    let suppressContextMenu = false;
    let suppressContextMenuTimer = null;
    let suppressLeftMouseupUntil = 0;
    let leftClickSuppression = null;
    let wheelStrokeTimer = null;
    let wheelStrokeDirection = 0;
    let wheelStrokeVideo = null;

    api.resetWheelStroke = () => {
      clearTimeout(wheelStrokeTimer);
      wheelStrokeTimer = null;
      wheelStrokeDirection = 0;
      wheelStrokeVideo = null;
    };

    function suppressRightContextMenuBriefly() {
      suppressContextMenu = true;
      clearTimeout(suppressContextMenuTimer);
      suppressContextMenuTimer = setTimeout(() => {
        suppressContextMenu = false;
      }, 700);
    }

    function seekByStroke(video, direction) {
      const offset = direction > 0 ? api.forwardSeekSeconds : api.backwardSeekSeconds;
      const startingTime = video.currentTime;
      const nextTime = Math.max(0, video.currentTime + direction * offset);
      video.currentTime = Number.isFinite(video.duration)
        ? Math.min(video.duration, nextTime)
        : nextTime;
      return Math.round(Math.abs(video.currentTime - startingTime));
    }

    window.addEventListener('mousedown', (event) => {
      if (!api.enabled || (event.button !== 0 && event.button !== 2)) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      const seekButton = api.swapMouseButtons ? 0 : 2;
      if (event.button !== seekButton) return;

      const press = {
        video: api.videoAtPoint(event),
        target: event.target,
        wheelUsed: false,
        longHeld: false,
        timer: null
      };
      if (event.button === 2) rightSeekPress = press;
      else leftSeekPress = press;
      press.timer = setTimeout(() => {
        if (event.button === 2 ? rightSeekPress === press : leftSeekPress === press) {
          press.longHeld = true;
        }
      }, HOLD_DELAY_MS);
    }, true);

    window.addEventListener('wheel', (event) => {
      if (!api.enabled || !api.seekEnabled) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      if (event.deltaY === 0) return;

      const pointerVideo = api.videoAtPoint(event);
      const speedButton = api.swapMouseButtons ? 2 : 0;
      const speedVideo = api.speedPress?.button === speedButton ? api.speedPress.video : null;
      const seekPress = api.swapMouseButtons ? leftSeekPress : rightSeekPress;
      // In default mode, left+wheel seeks while the left speed hold remains
      // active. Right+wheel seeks on its own. Swapping roles mirrors this.
      const video = speedVideo || (seekPress ? pointerVideo : null);
      if (!video || !api.pointIsOverVideo(video, event)) return;
      if (speedVideo && pointerVideo && pointerVideo !== speedVideo) return;
      if (seekPress) seekPress.video = video;

      event.preventDefault();
      event.stopPropagation();
      if (seekPress) {
        seekPress.wheelUsed = true;
        // A right seek hold should not open the browser menu on release.
        if (seekPress === rightSeekPress) suppressRightContextMenuBriefly();
      }

      // One stroke is one step; a quiet gap begins the next stroke.
      const direction = Math.sign(event.deltaY);
      const sameStroke = wheelStrokeTimer !== null &&
        direction === wheelStrokeDirection && video === wheelStrokeVideo;
      if (!sameStroke) {
        const soughtSeconds = seekByStroke(video, direction);
        api.showSeekFeedback?.(video, direction, soughtSeconds);
      }
      clearTimeout(wheelStrokeTimer);
      wheelStrokeDirection = direction;
      wheelStrokeVideo = video;
      wheelStrokeTimer = setTimeout(api.resetWheelStroke, WHEEL_STROKE_GAP_MS);
    }, { capture: true, passive: false });

    function releaseSeek(event) {
      if (event.button === 2 && rightSeekPress) {
        const press = rightSeekPress;
        clearTimeout(press.timer);
        if (press.wheelUsed || press.longHeld) suppressRightContextMenuBriefly();
        if (press.wheelUsed) api.clearSeekFeedback?.(press.video);
        rightSeekPress = null;
        api.resetWheelStroke();
      }

      if (event.button === 0 && leftSeekPress) {
        const press = leftSeekPress;
        clearTimeout(press.timer);
        if (press.wheelUsed) {
          // Left+wheel is a seek gesture in swapped mode. Prevent its release
          // from becoming a site click (which could pause the video).
          event.preventDefault();
          event.stopImmediatePropagation();
          suppressLeftMouseupUntil = Date.now() + 250;
          leftClickSuppression = { target: press.target, expires: Date.now() + 600 };
          api.clearSeekFeedback?.(press.video);
        }
        leftSeekPress = null;
        api.resetWheelStroke();
      }
    }

    window.addEventListener('pointerup', releaseSeek, true);
    window.addEventListener('mouseup', (event) => {
      if (Date.now() < suppressLeftMouseupUntil && event.button === 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressLeftMouseupUntil = 0;
        return;
      }
      releaseSeek(event);
    }, true);
    window.addEventListener('click', (event) => {
      const suppression = leftClickSuppression;
      if (!suppression || Date.now() > suppression.expires) {
        leftClickSuppression = null;
        return;
      }
      const sameTarget = event.target === suppression.target ||
        event.composedPath?.().includes(suppression.target);
      if (event.button === 0 && sameTarget) {
        event.preventDefault();
        event.stopImmediatePropagation();
        leftClickSuppression = null;
      }
    }, true);

    window.addEventListener('blur', () => {
      if (rightSeekPress) clearTimeout(rightSeekPress.timer);
      if (leftSeekPress) clearTimeout(leftSeekPress.timer);
      rightSeekPress = null;
      leftSeekPress = null;
      api.resetWheelStroke();
    });
    window.addEventListener('contextmenu', (event) => {
      // Ordinary right clicks stay native; long right holds and right+wheel
      // seek gestures suppress the context menu.
      if (suppressContextMenu || rightSeekPress?.wheelUsed || rightSeekPress?.longHeld) {
        event.preventDefault();
        event.stopImmediatePropagation();
        suppressContextMenu = false;
        clearTimeout(suppressContextMenuTimer);
        suppressContextMenuTimer = null;
      }
    }, true);
  };
})();
