'use strict';

(() => {
  function element(tag, label, className) {
    const node = document.createElement(tag);
    if (label) node.textContent = label;
    if (className) node.className = className;
    return node;
  }

  function openPanel(sprite, title) {
    sprite.companionPanel?.close();
    if (sprite.chatClose) sprite.chatClose();
    sprite.stopMove();
    sprite.stopThrow();
    const controller = new AbortController();
    const options = {signal: controller.signal};
    const panel = element('section', '', 'dsh-companion-panel');
    panel.setAttribute('role', 'region');
    panel.setAttribute('aria-label', title);
    const header = element('header');
    const dismiss = element('button', '×', 'companion-close');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', '关闭' + title);
    header.append(element('strong', title), dismiss);
    panel.append(header);
    document.body.append(panel);
    const place = () => {
      const limit = sprite.visibleClampRect() ?? {x:0, y:0, w:window.innerWidth, h:window.innerHeight};
      const hit = sprite.hit.getBoundingClientRect();
      const width = Math.max(80, Math.min(438, limit.w - 16));
      panel.style.width = width + 'px';
      panel.style.maxHeight = Math.max(60, limit.h - 16) + 'px';
      const height = panel.offsetHeight;
      const left = Math.max(limit.x + 8, Math.min(hit.left + hit.width / 2 - width / 2, limit.x + limit.w - width - 8));
      const top = Math.max(limit.y + 8, Math.min(hit.top - height - 7, limit.y + limit.h - height - 8));
      panel.style.left = left + 'px';
      panel.style.top = top + 'px';
      sprite.syncInputBusy();
    };
    const close = () => {
      if (controller.signal.aborted) return;
      controller.abort();
      panel.remove();
      sprite.companionPanel = null;
      sprite.syncInputBusy();
      if (!sprite.inputBusy()) sprite.setInteractive(false);
    };
    sprite.companionPanel = {close};
    sprite.setInteractive(true);
    dismiss.addEventListener('click', close, options);
    window.addEventListener('resize', place, options);
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
    }, options);
    return {panel, place};
  }

  function reply(sprite, text) {
    if (typeof text !== 'string' || !text.trim()) return;
    sprite.companionReply = text;
    const {panel, place} = openPanel(sprite, '大肥鱼的回复');
    const body = element('div', text, 'dsh-companion-body');
    body.tabIndex = 0;
    body.setAttribute('aria-label', '回复正文');
    panel.append(body);
    place();
  }

  async function game(sprite) {
    const bridge = window.petBridge;
    if (sprite.companionGameActive || !bridge?.openCompanionSling || !bridge.onCompanionSlingClosed) return;
    const saved = {pos:{...sprite.pos}, customPos:sprite.customPos, facing:sprite.facing};
    const video = sprite.front === 0 ? sprite.videoA : sprite.videoB;
    const resume = video && !video.paused && !video.ended;
    sprite.companionGameActive = true;
    video?.pause();
    sprite.stopMove();
    sprite.stopThrow();
    let unsubscribe;
    const restore = (restorePosition = true) => {
      if (!sprite.companionGameActive) return;
      sprite.companionGameActive = false;
      unsubscribe?.();
      sprite.ac.signal.removeEventListener('abort', cancel);
      if (!sprite.el.isConnected) return;
      if (restorePosition) {
        sprite.customPos = saved.customPos;
        sprite.facing = saved.facing;
        sprite.sendBounds(saved.pos.x,saved.pos.y);
      }
      const current = sprite.front === 0 ? sprite.videoA : sprite.videoB;
      if (current === video && resume) current.play().catch(() => sprite.playIdle());
      else if (current?.ended) sprite.handleEnded();
      sprite.syncInputBusy();
    };
    const cancel = () => restore(false);
    unsubscribe = bridge.onCompanionSlingClosed(restore);
    sprite.ac.signal.addEventListener('abort', cancel, {once:true});
    const body = sprite.hit.getBoundingClientRect();
    const x = Math.max(0, body.left);
    const y = Math.max(0, body.top);
    const w = Math.min(innerWidth, body.right) - x;
    const h = Math.min(innerHeight, body.bottom) - y;
    const opened = await bridge.openCompanionSling({x:x/innerWidth, y:y/innerHeight, w:w/innerWidth, h:h/innerHeight}).catch(() => false);
    if (!opened) {
      restore();
      if (sprite.el.isConnected) sprite.showWhisper('暂时没能打开弹弓', '', '', 3500, false);
    }
  }

  window.CompanionPet = {reply, game};
})();
