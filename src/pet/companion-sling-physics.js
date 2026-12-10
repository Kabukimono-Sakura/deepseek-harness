'use strict';

(() => {
  function step(ball, dt, bounds, bounce = .83) {
    ball.vy += 550 * dt;
    ball.x += ball.vx * dt;
    ball.y += ball.vy * dt;
    const left = ball.r, right = bounds.width - ball.r;
    const top = ball.r, bottom = bounds.height - ball.r;
    if (ball.x < left) {
      ball.x = left;
      ball.vx = Math.abs(ball.vx) * bounce;
    } else if (ball.x > right) {
      ball.x = right;
      ball.vx = -Math.abs(ball.vx) * bounce;
    }
    if (ball.y < top) {
      ball.y = top;
      ball.vy = Math.abs(ball.vy) * bounce;
    } else if (ball.y > bottom) {
      ball.y = bottom;
      ball.vy = ball.vy > 25 ? -Math.abs(ball.vy) * bounce : 0;
      ball.vx *= .94;
    }
    return ball;
  }

  function randomPig(bounds, anchor, random = Math.random) {
    const pad = 50, top = 86;
    const pick = () => ({x:pad + random()*Math.max(0,bounds.width-2*pad),y:top + random()*Math.max(0,bounds.height-top-pad)});
    const distance = Math.min(260, Math.min(bounds.width,bounds.height) * .43);
    let target = pick();
    for(let i=0;i<15;i++){
      if(Math.hypot(target.x-anchor.x,target.y-anchor.y)>=distance) return target;
      target = pick();
    }
    const corners = [
      {x:pad,y:top},{x:bounds.width-pad,y:top},
      {x:pad,y:bounds.height-pad},{x:bounds.width-pad,y:bounds.height-pad},
    ];
    return corners.sort((a,b)=>Math.hypot(b.x-anchor.x,b.y-anchor.y)-Math.hypot(a.x-anchor.x,a.y-anchor.y))[0];
  }

  globalThis.CompanionSlingPhysics = {step, randomPig};
})();
