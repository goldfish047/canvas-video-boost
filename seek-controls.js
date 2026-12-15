(() => {
  const modules = globalThis.__videoBoostModules || (globalThis.__videoBoostModules = {});

  modules.seek = (api) => {
    // A wheel burst is one finger stroke, even if the browser reports several
    // wheel events for it. A quiet gap starts the next configured seek stroke.
    const WHEEL_STROKE_GAP_MS = 250;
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
      const nextTime = Math.max(0, video.currentTime + direction * offset);
      video.currentTime = Number.isFinite(video.duration)
        ? Math.min(video.duration, nextTime)
        : nextTime;
    }

    window.addEventListener('mousedown', (event) => {
      if (!api.enabled || event.button !== 2) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      // Short right-click remains the browser context menu; holding right makes
      // it a no-speed seek modifier when paired with wheel movement.
      const video = api.videoAtPoint(event);
      const press = { video, wheelUsed: false, longHeld: false, timer: null };
      rightSeekPress = press;
      press.timer = setTimeout(() => {
        if (rightSeekPress === press) press.longHeld = true;
      }, 450);
    }, true);

    window.addEventListener('wheel', (event) => {
      if (!api.enabled || !api.seekEnabled) return;
      if (event.target.closest?.('[data-video-speed-control="true"]')) return;
      if (event.deltaY === 0) return;
      const pointerVideo = api.videoAtPoint(event);
      // Left+wheel seeks without releasing the speed hold; right+wheel seeks
      // without any speed change. Middle+wheel is left alone for normal wheel use.
      const leftVideo = api.speedPress?.button === 0 ? api.speedPress.video : null;
      const video = leftVideo || (rightSeekPress ? pointerVideo : null);
      // Do not hijack normal scrolling unless the pointer is over the selected video.
      if (!video || !api.pointIsOverVideo(video, event)) return;
      if (leftVideo && pointerVideo && pointerVideo !== leftVideo) return;
      if (rightSeekPress) rightSeekPress.video = video;

      event.preventDefault();
      event.stopPropagation();
      if (rightSeekPress) {
        rightSeekPress.wheelUsed = true;
        // Cancel the browser context menu only after right+wheel was used.
        suppressRightContextMenuBriefly();
      }

      // One wheel stroke seeks once; a 250 ms quiet period starts the next stroke.
      const direction = Math.sign(event.deltaY);
      const sameStroke = wheelStrokeTimer !== null &&
        direction === wheelStrokeDirection && video === wheelStrokeVideo;
      if (!sameStroke) {
        seekByStroke(video, direction);
      }
      clearTimeout(wheelStrokeTimer);
      wheelStrokeDirection = direction;
      wheelStrokeVideo = video;
      wheelStrokeTimer = setTimeout(api.resetWheelStroke, WHEEL_STROKE_GAP_MS);
    }, { capture: true, passive: false });

    function releaseRightSeek(event) {
      if (event.button !== 2 || !rightSeekPress) return;
      const press = rightSeekPress;
      clearTimeout(press.timer);
      if (press.wheelUsed || press.longHeld) suppressRightContextMenuBriefly();
      rightSeekPress = null;
      api.resetWheelStroke();
    }

    window.addEventListener('pointerup', releaseRightSeek, true);
    window.addEventListener('mouseup', releaseRightSeek, true);
    window.addEventListener('blur', () => {
      if (rightSeekPress) clearTimeout(rightSeekPress.timer);
      rightSeekPress = null;
      api.resetWheelStroke();
    });
    window.addEventListener('contextmenu', (event) => {
      // A long right hold or right+wheel seek is intentional; a short right-click
      // still opens the normal menu.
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
