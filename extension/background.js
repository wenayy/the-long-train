// Downloads profile pictures one at a time so X's image server isn't hammered.
let queue = [];
let busy = false;

async function pump() {
  if (busy) return;
  busy = true;
  while (queue.length) {
    const { url, filename } = queue.shift();
    try {
      await chrome.downloads.download({ url, filename, conflictAction: 'overwrite', saveAs: false });
    } catch (e) {
      console.warn('download failed', url, e);
    }
    await chrome.storage.local.set({ picsLeft: queue.length });
    await new Promise((r) => setTimeout(r, 600 + Math.random() * 600)); // slow and steady
  }
  busy = false;
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.cmd === 'pictures') {
    queue.push(...msg.items);
    chrome.storage.local.set({ picsLeft: queue.length });
    pump();
    reply({ queued: queue.length });
  } else if (msg.cmd === 'cancelPictures') {
    queue = [];
    chrome.storage.local.set({ picsLeft: 0 });
    reply({ ok: true });
  }
  return false;
});
