function applySpeedControls() {
  const videos = document.querySelectorAll('video');
  if (videos.length === 0) return;

  videos.forEach((video) => {
    if (video.dataset.speedControlAttached) return;
    video.dataset.speedControlAttached = "true";

    let mouseDown = false;
    let speedTimeout = null;
    let wasPausedBeforeSpeedup = false;
    let currentSpeed = 2.0; // Default for left-click
    let originalSpeed = 1.0;
    let speedActivated = false;

    // Create popup and its elements
    const popup = document.createElement('div');
    const popupLabel = document.createElement('div');
    const btnIncrease = document.createElement('button');
    const btnDecrease = document.createElement('button');

    // Setup button text
    btnIncrease.textContent = '+';
    btnDecrease.textContent = '–';

    // Initial button visibility
    btnIncrease.style.display = 'none';
    btnDecrease.style.display = 'none';

    // Hover handlers to toggle buttons
    popup.addEventListener('mouseenter', () => {
      btnIncrease.style.display = 'inline-block';
      btnDecrease.style.display = 'inline-block';
    });

    popup.addEventListener('mouseleave', () => {
      btnIncrease.style.display = 'none';
      btnDecrease.style.display = 'none';
    });

    // Style popup container
    Object.assign(popup.style, {
      position: 'absolute',
      top: '5px',
      right: '5px',
      padding: '3px 5px',
      background: 'rgba(0, 0, 0, 0.75)',
      color: 'white',
      borderRadius: '6px',
      fontSize: '12px',
      zIndex: '999999',
      display: 'block',
      pointerEvents: 'auto',
      textAlign: 'center',
      opacity: '0.7',
      transition: 'opacity 0.2s ease',
      fontFamily: 'Arial'
    });

    // Adjust popup size based on video width
    const videoWidth = video.clientWidth;
    if (videoWidth < 500) {
      popup.style.fontSize = '12px';
      popup.style.padding = '6px 8px';
    } else if (videoWidth < 800) {
      popup.style.fontSize = '14px';
      popup.style.padding = '7px 10px';
    }

    // Style buttons
    [btnIncrease, btnDecrease].forEach((btn) => {
      Object.assign(btn.style, {
        margin: '4px',
        padding: '2px 8px',
        fontSize: '14px',
        cursor: 'pointer',
        background: '#444',
        color: 'white',
        border: 'none',
        borderRadius: '4px',
      });

      btn.onmouseover = () => (btn.style.background = '#666');
      btn.onmouseout = () => (btn.style.background = '#444');
    });

    // Speed adjustment logic
    const updatePopupText = () => {
      popupLabel.textContent = `Speed: ${currentSpeed.toFixed(1)}x`;
    };

    btnIncrease.onclick = () => {
      currentSpeed = Math.min(currentSpeed + 0.1, 16.0);
      updatePopupText();
    };

    btnDecrease.onclick = () => {
      currentSpeed = Math.max(currentSpeed - 0.1, 0.1);
      updatePopupText();
    };

    const highlightPopup = () => {
      popup.style.opacity = '1.0';
    };

    const unhighlightPopup = () => {
      popup.style.opacity = '0.5';
    };

    // Speed control logic
    const speedUp = (appliedSpeed) => {
      speedActivated = true; // Mark that speed-up actually triggered
      wasPausedBeforeSpeedup = video.paused;
      originalSpeed = video.playbackRate;
      if (wasPausedBeforeSpeedup) video.play();
      video.playbackRate = appliedSpeed;
      popupLabel.textContent = `Speed: ${video.playbackRate}x`;

      highlightPopup();
    };

  const resetSpeed = () => {
    clearTimeout(speedTimeout);
    speedTimeout = null;
    mouseDown = false;

    if (!speedActivated) return; // Short-click: do nothing, let browser handle it
    speedActivated = false;

    video.playbackRate = originalSpeed;
    if (wasPausedBeforeSpeedup) video.pause();
    updatePopupText();
    unhighlightPopup();
  };


    // Handle fullscreen placement
    const movePopupToFullscreen = () => {
      const fsElement = document.fullscreenElement;
      if (fsElement && !fsElement.contains(popup)) {
        if (popup.parentElement) popup.parentElement.removeChild(popup);
        fsElement.appendChild(popup);
        popup.style.position = 'fixed';
      } else if (!fsElement && !document.body.contains(popup)) {
        if (popup.parentElement) popup.parentElement.removeChild(popup);
        document.body.appendChild(popup);
        popup.style.position = 'absolute';
      }
    };

    // Build the popup
    popup.appendChild(popupLabel);
    popup.appendChild(btnDecrease);
    popup.appendChild(btnIncrease);
    updatePopupText();
    video.parentElement.appendChild(popup);

    // Event listeners
    window.addEventListener('mousedown', (e) => {
      let targetSpeed = null;

      if (e.button === 0) {
        // Left click: Uses the adjustable currentSpeed
        targetSpeed = currentSpeed;
      } else if (e.button === 2) {
        // Right click: Fixed at 2.5x
        targetSpeed = 2.5;
      } else if (e.button === 1) {
        // Middle click (scroll wheel): Fixed at 3.0x
        targetSpeed = 3.0;
      }

      if (targetSpeed !== null) {
        mouseDown = true;
        speedTimeout = setTimeout(() => {
          if (mouseDown) speedUp(targetSpeed);
        }, 750);
      }
    });

    window.addEventListener('mouseup', (e) => {
      if (speedActivated) {
        clickSuppressed = true; // suppress the upcoming click event
      }
      resetSpeed();
    });

    window.addEventListener('click', (e) => {
      if (clickSuppressed) {
        e.stopPropagation();
        clickSuppressed = false;
      }
    }, true); // `true` = capture phase, fires before the video gets it



    window.addEventListener('mouseup', resetSpeed);
    window.addEventListener('blur', resetSpeed);

    // Prevent the right-click menu from appearing and ruining the hold
    window.addEventListener('contextmenu', (e) => {
      if (mouseDown) {
        e.preventDefault();
      }
    });

    document.addEventListener('fullscreenchange', movePopupToFullscreen);
  });
}

// Automatically apply to new video elements
chrome.storage.sync.get(['extensionEnabled'], (result) => {
  const isEnabled = result.extensionEnabled !== false; // default to true

  if (isEnabled) {
    const observer = new MutationObserver(applySpeedControls);
    observer.observe(document, { childList: true, subtree: true });
    applySpeedControls();
  }
});