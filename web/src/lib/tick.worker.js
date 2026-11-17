// A steady clock for drawing the recording's frames. Timers of a page in a background tab are slowed to
// once a second (a teacher sharing another window puts this page in the background); a worker's are not.
let timer = null;
self.onmessage = (e) => {
  clearInterval(timer);
  timer = null;
  const fps = e.data?.fps;
  if (fps > 0) timer = setInterval(() => self.postMessage(0), Math.round(1000 / fps));
};
