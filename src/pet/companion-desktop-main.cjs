'use strict';
const path = require('node:path');

function register({BrowserWindow, ipcMain, screen, windows}) {
  let session = null;

  function belongsToGame(event) {
    return session && !session.layer.isDestroyed() && event.sender === session.layer.webContents &&
      event.senderFrame === event.sender.mainFrame;
  }
  function close(restorePosition = true) {
    if (session && !session.layer.isDestroyed()) {
      session.restorePosition = restorePosition;
      session.layer.destroy();
    }
  }
  screen.on('display-removed', () => close(false));
  screen.on('display-metrics-changed', () => close(false));

  ipcMain.handle('pet:companion-sling-open', async (event, box) => {
    const owner = BrowserWindow.fromWebContents(event.sender);
    if (!owner || ![...windows.values()].includes(owner) || event.senderFrame !== event.sender.mainFrame) return false;
    if (session) {
      if (session.started) session.layer.focus();
      return session.started;
    }
    if (!box || ![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w < .01 || box.h < .01 ||
        box.w > 1 || box.h > 1 || box.x < 0 || box.y < 0 || box.x + box.w > 1.001 || box.y + box.h > 1.001) return false;
    const bounds = owner.getContentBounds();
    const origin = {x:bounds.x + (box.x + box.w / 2) * bounds.width, y:bounds.y + (box.y + box.h / 2) * bounds.height};
    const area = screen.getDisplayNearestPoint({x:Math.round(origin.x), y:Math.round(origin.y)}).workArea;
    const layer = new BrowserWindow({
      ...area, show:false, frame:false, transparent:true, resizable:false, movable:false,
      skipTaskbar:true, hasShadow:false, alwaysOnTop:true, autoHideMenuBar:true,
      webPreferences:{
        preload:path.join(__dirname,'companion-desktop-preload.cjs'), sandbox:true,
        contextIsolation:true, nodeIntegration:false, backgroundThrottling:false,
      },
    });
    let ready;
    const live = new Promise(resolve => { ready = resolve; });
    const state = {layer, owner, ready, started:false, aiming:false, regions:[], ignored:true, restorePosition:true, data:null};
    session = state;
    const closeWithOwner = () => { if (session === state) close(); };
    owner.once('closed', closeWithOwner);
    layer.setAlwaysOnTop(true, 'floating');
    layer.setIgnoreMouseEvents(true, {forward:true});
    layer.webContents.setWindowOpenHandler(() => ({action:'deny'}));
    layer.webContents.on('will-navigate', event => event.preventDefault());
    layer.webContents.once('render-process-gone', closeWithOwner);
    layer.once('unresponsive', closeWithOwner);
    layer.on('blur', () => { state.aiming = false; });
    const startupTimer = setTimeout(closeWithOwner, 5000);
    const timer = setInterval(() => {
      if (layer.isDestroyed()) return;
      const cursor = screen.getCursorScreenPoint();
      const x = cursor.x - area.x, y = cursor.y - area.y;
      const ignore = !state.aiming && !state.regions.some(rect => x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h);
      if (ignore !== state.ignored) {
        state.ignored = ignore;
        if (ignore) layer.setIgnoreMouseEvents(true, {forward:true});
        else layer.setIgnoreMouseEvents(false);
      }
    }, 25);
    layer.on('closed', () => {
      clearInterval(timer);
      clearTimeout(startupTimer);
      ready(false);
      owner.removeListener('closed', closeWithOwner);
      if (session === state) session = null;
      if (!owner.isDestroyed()) {
        if (state.ownerHidden && state.restorePosition) owner.setContentBounds(bounds,false);
        owner.webContents.send('pet:companion-sling-ended', state.restorePosition);
        if (state.ownerHidden) owner.showInactive();
      }
    });
    try {
      let sprite = '';
      try {
        const image = await owner.webContents.capturePage();
        const size = image.getSize();
        if (!image.isEmpty()) {
          const x = Math.floor(box.x * size.width), y = Math.floor(box.y * size.height);
          const width = Math.max(1, Math.min(size.width - x, Math.round(box.w * size.width)));
          const height = Math.max(1, Math.min(size.height - y, Math.round(box.h * size.height)));
          sprite = image.crop({x,y,width,height}).toDataURL();
        }
      } catch {} // The renderer has a fish fallback if no pet frame is available.
      state.data = {
        anchor:{x:origin.x-area.x, y:origin.y-area.y},
        spriteSize:{width:box.w*bounds.width, height:box.h*bounds.height},
        sprite,
      };
      await layer.loadFile(path.join(__dirname,'companion-desktop-sling.html'));
      if (!await live || owner.isDestroyed() || layer.isDestroyed()) return false;
      layer.show();
      state.started = true;
      state.ownerHidden = true;
      owner.hide();
      clearTimeout(startupTimer);
      return true;
    } catch {
      if (!layer.isDestroyed()) layer.destroy();
      return false;
    }
  });

  ipcMain.handle('pet:companion-sling-data', event => belongsToGame(event) ? session.data : null);
  ipcMain.on('pet:companion-sling-input', (event, value) => {
    if (!belongsToGame(event) || !value || !Array.isArray(value.regions)) return;
    session.aiming = value.aiming === true;
    session.regions = value.regions.slice(0, 3).filter(rect => rect && [rect.x,rect.y,rect.w,rect.h].every(Number.isFinite) && rect.w > 0 && rect.h > 0);
    if (session.regions.length) session.ready(true);
  });
  ipcMain.on('pet:companion-sling-close', event => { if (belongsToGame(event)) close(); });
}

module.exports = {register};
