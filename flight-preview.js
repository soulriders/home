(() => {
  const launch = document.getElementById('flight-launch');
  const dialog = document.getElementById('flight-preview');
  const back = dialog.querySelector('button');
  const video = document.querySelector('#S01_HERO video');
  let frame;
  let resumeVideo;
  let entry;

  function openPreview() {
    entry = history.state.flightPreview;
    resumeVideo = !video.paused;
    video.pause();
    dialog.showModal();
    frame = document.createElement('iframe');
    frame.title = dialog.querySelector('strong').textContent;
    frame.allowFullscreen = true;
    frame.src = '/sim/index.html?lang=' + document.documentElement.lang;
    dialog.append(frame);
  }

  function closePreview(returnToHome) {
    frame.remove();
    frame = null;
    dialog.close();
    if (!returnToHome) return;
    history.scrollRestoration = entry.restoration;
    launch.focus({ preventScroll: true });
    requestAnimationFrame(() => {
      if (dialog.open) return;
      window.scrollTo({ top: entry.scrollTop, behavior: 'instant' });
    });
    if (resumeVideo) video.play().catch(() => {});
  }

  function requestClose() {
    if (dialog.open && history.state?.flightPreview) history.back();
  }

  launch.addEventListener('click', () => {
    const flightPreview = { scrollTop: window.scrollY, restoration: history.scrollRestoration };
    history.scrollRestoration = 'manual';
    history.pushState({ ...history.state, flightPreview }, '');
    openPreview();
  });
  back.addEventListener('click', requestClose);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    requestClose();
  });
  window.addEventListener('message', (event) => {
    if (frame && event.source === frame.contentWindow && event.origin === location.origin &&
        event.data?.type === 'rcv-sim-close') requestClose();
  });

  window.addEventListener('popstate', (event) => {
    if (!dialog.open && !event.state?.flightPreview) return;
    if (event.state?.flightPreview && !dialog.open) openPreview();
    else if (!event.state?.flightPreview) closePreview(launch.closest('main').classList.contains('is-active'));
  });

  if (history.state?.flightPreview) openPreview();
})();
