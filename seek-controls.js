(() => {
  const modules = globalThis.__videoBoostModules || (globalThis.__videoBoostModules = {});

  modules.seek = (api) => {
    // A finger stroke may produce many wheel events; coalesce them into one
    // 3s/5s seek. A pause starts the next stroke.
    const WHEEL_STROKE_GAP_MS = 250;
    const HOLD_DELAY_MS = 450;
    let rightSeekPress = null;
    let suppressContextMenu = false;
    let suppressContextMenuTimer = null;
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
      if (!api.enabled || event.button !== 2) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      const video = api.videoAtPoint(event);
      if (!video || !api.isMouseButtonEnabled(video, 'right')) return;
      const press = {
        video,
        wheelUsed: false,
        longHeld: false,
        timer: null
      };
      rightSeekPress = press;
      press.timer = setTimeout(() => {
        if (rightSeekPress === press) press.longHeld = true;
      }, HOLD_DELAY_MS);
    }, true);

    window.addEventListener('wheel', (event) => {
      if (!api.enabled || !api.seekEnabled) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      if (event.deltaY === 0) return;

      const pointerVideo = api.videoAtPoint(event);
      const leftVideo = api.speedPress?.button === 0 ? api.speedPress.video : null;
      // Left+wheel seeks during a left speed hold. Right+wheel seeks during an
      // enabled right-button hold, so it can seek and apply its configured speed.
      const video = leftVideo || (rightSeekPress ? pointerVideo : null);
      if (!video || !api.pointIsOverVideo(video, event)) return;
      if (leftVideo && pointerVideo && pointerVideo !== leftVideo) return;
      if (rightSeekPress) rightSeekPress.video = video;

      event.preventDefault();
      event.stopPropagation();
      if (rightSeekPress) {
        rightSeekPress.wheelUsed = true;
        // A right seek hold should not open the browser menu on release.
        suppressRightContextMenuBriefly();
      }

      // One stroke is one step; a quiet gap begins the next stroke.
      // Wheel down (positive deltaY) moves forward; wheel up moves backward.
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
      if (event.button !== 2 || !rightSeekPress) return;
      const press = rightSeekPress;
      clearTimeout(press.timer);
      if (press.wheelUsed || press.longHeld) suppressRightContextMenuBriefly();
      if (press.wheelUsed) api.clearSeekFeedback?.(press.video);
      rightSeekPress = null;
      api.resetWheelStroke();
    }

    window.addEventListener('pointerup', releaseSeek, true);
    window.addEventListener('mouseup', releaseSeek, true);

    window.addEventListener('blur', () => {
      if (rightSeekPress) clearTimeout(rightSeekPress.timer);
      rightSeekPress = null;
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
