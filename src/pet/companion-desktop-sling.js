'use strict';

(async () => {
  const data = await window.desktopSling.data();
  if (!data) { window.desktopSling.close(); return; }
  const canvas = document.getElementById('desktop');
  const hud = document.getElementById('controls');
  const tip = document.getElementById('tip');
  const ctx = canvas.getContext('2d');
  const bounds = {width: innerWidth, height: innerHeight};
  const scale = devicePixelRatio;
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  ctx.scale(scale, scale);
  const {step, randomPig} = CompanionSlingPhysics;
  const anchor = data.anchor;
  const {width:petWidth, height:petHeight} = data.spriteSize;
  const gripX = Math.max(18, petWidth/2), gripY = Math.max(18, petHeight/2);
  const flightRadius = Math.min(Math.max(petWidth,petHeight)/2, Math.min(bounds.width,bounds.height)/4);
  const roundDuration = 8500;
  const sprite = new Image();
  if (data.sprite) {
    sprite.src = data.sprite;
    await sprite.decode().catch(() => {});
  }
  let pig, ball, launchTime, hitTime, pull = {x:0,y:0}, pointer = null, last = 0;

  function input() {
    const box = hud.getBoundingClientRect();
    const regions = [{x:box.left,y:box.top,w:box.width,h:box.height}];
    if (!ball) regions.push({x:anchor.x-gripX,y:anchor.y-gripY,w:gripX*2,h:gripY*2});
    window.desktopSling.input(pointer !== null, regions);
  }

  function reset() {
    release();
    pig = {...randomPig(bounds, anchor), vx:0, vy:0, r:31, angle:0};
    pull = {x:0,y:0};
    ball = null;
    hitTime = 0;
    tip.textContent = '拖住大肥鱼，松手发射';
    input();
  }

  function release() {
    const id = pointer;
    pointer = null;
    if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    canvas.classList.remove('is-aiming');
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || ball || pointer !== null ||
        Math.abs(event.clientX-anchor.x)>gripX || Math.abs(event.clientY-anchor.y)>gripY) return;
    pointer = event.pointerId;
    canvas.setPointerCapture(pointer);
    canvas.classList.add('is-aiming');
    input();
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    const x = event.clientX-anchor.x, y = event.clientY-anchor.y;
    const factor = Math.min(1, 135/Math.max(1,Math.hypot(x,y)));
    pull = {x:x*factor,y:y*factor};
  });
  canvas.addEventListener('pointerup', event => {
    if (event.pointerId !== pointer) return;
    release();
    if (Math.hypot(pull.x,pull.y) >= 10) {
      ball = projectile();
      launchTime = performance.now();
      tip.textContent = '飞出去啦！';
    } else pull = {x:0,y:0};
    input();
  });
  function cancelPointer() {
    release();
    pull = {x:0,y:0};
    input();
  }
  for (const type of ['pointercancel','lostpointercapture']) {
    canvas.addEventListener(type, event => { if (event.pointerId === pointer) cancelPointer(); });
  }
  window.addEventListener('blur', () => { if (pointer !== null) cancelPointer(); });
  document.getElementById('again').addEventListener('click', reset);
  document.getElementById('exit').addEventListener('click', () => window.desktopSling.close());
  document.addEventListener('keydown', event => { if(event.key==='Escape') window.desktopSling.close(); });
  new ResizeObserver(input).observe(hud);

  function projectile() {
    return {x:anchor.x+pull.x,y:anchor.y+pull.y,vx:-12*pull.x,vy:-12*pull.y,r:flightRadius};
  }

  function drawSling(point) {
    const direction = Math.hypot(pull.x,pull.y) >= 10 ? Math.atan2(-pull.y,-pull.x) : 0;
    ctx.save();
    ctx.translate(anchor.x, anchor.y);
    ctx.rotate(direction*.38);
    const fork = [[-27,-13],[-23,11],[0,38],[0,61]];
    const prong = [[25,-19],[19,11],[0,38]];
    for (const branch of [fork,prong]) {
      line(branch, '#775271', 15);
      line(branch, '#db9e91', 9);
    }
    if (!ball) {
      const dx=point.x-anchor.x, dy=point.y-anchor.y;
      const angle=direction*.38, cos=Math.cos(angle), sin=Math.sin(angle);
      line([[-27,-13],[dx*cos+dy*sin,dy*cos-dx*sin],[25,-19]], '#aa78aa', 5);
    }
    ctx.restore();
  }

  function paintPet(point, angle) {
    ctx.save();
    ctx.translate(point.x,point.y);
    ctx.rotate(angle);
    if (sprite.naturalWidth && sprite.naturalHeight) {
      ctx.drawImage(sprite,-petWidth/2,-petHeight/2,petWidth,petHeight);
    } else {
      ctx.scale(petWidth/46,petHeight/28);
      oval(-17,0,12,9,'#b19bdc','#655482');
      oval(1,0,21,14,'#c6b5f5','#655482');
      oval(10,-3,3,3,'#493c66');
    }
    ctx.restore();
  }

  function oval(x,y,w,h,color,stroke,angle=0) {
    ctx.beginPath();
    ctx.ellipse(x,y,w,h,angle,0,Math.PI*2);
    ctx.fillStyle=color;
    ctx.fill();
    if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=2.5;ctx.stroke();}
  }

  function line(points,color,width) {
    ctx.beginPath();
    ctx.moveTo(...points[0]);
    for (const point of points.slice(1)) ctx.lineTo(...point);
    ctx.lineWidth=width;
    ctx.lineCap='round';
    ctx.lineJoin='round';
    ctx.strokeStyle=color;
    ctx.stroke();
  }

  function drawPig(now) {
    ctx.save();
    ctx.translate(pig.x,pig.y);
    ctx.rotate(pig.angle);
    const ink='#79516e';
    const skin=ctx.createLinearGradient(0,-30,4,33);
    skin.addColorStop(0,'#ffe1bc'); skin.addColorStop(1,'#f8a6a0');
    oval(-16,23,8,8,'#d890a8',ink); oval(15,23,8,8,'#d890a8',ink);
    oval(0,0,33,28,skin,ink);
    oval(-22,-22,11,15,'#ffcca9',ink,-.52); oval(23,-22,10,13,'#ffcca9',ink,.66);
    oval(-23,-21,5,8,'#ef9ea8',null,-.60); oval(23,-21,4,7,'#ef9ea8',null,.7);
    oval(-23,6,5,3,'#ee8ba0'); oval(22,6,5,3,'#ee8ba0');
    oval(0,10,13,9,'#ec8da2','#b96989',-.10);
    oval(-4,10,2,3,'#89546f',null,-.25); oval(4,9,2,3,'#89546f',null,-.25);
    for (const x of [-14,14]) {
      if (hitTime) {
        line([[x-3,-11],[x+3,-5]],ink,2); line([[x-3,-5],[x+3,-11]],ink,2);
      } else {
        oval(x,-8,3,4,'#4f3754'); oval(x-1,-9,.8,.8,'#fff5e5');
      }
    }
    if (!hitTime) {
      ctx.font='bold 24px sans-serif';
      ctx.fillStyle='#92739f';
      ctx.fillText('?',34,-25+Math.sin(now/360)*3);
    }
    ctx.restore();
  }

  function draw(now) {
    ctx.clearRect(0,0,bounds.width,bounds.height);
    const dt = Math.min(.064,(now-(last||now))/1000);
    last = now;
    if (ball) {
      const elapsed = now - launchTime;
      if (hitTime ? now - hitTime >= 2300 : elapsed >= roundDuration) {
        window.desktopSling.close();
        return;
      }
      const slices = Math.max(1, Math.ceil(dt*160));
      for (let i=0; i<slices; i++) {
        step(ball,dt/slices,bounds);
        if (!hitTime && Math.hypot(ball.x-pig.x,ball.y-pig.y) < ball.r+pig.r) {
          hitTime = now;
          pig.vx = ball.vx*.72;
          pig.vy = Math.min(-245, ball.vy*.48 - 120);
          ball.vx *= .64;
          tip.textContent = '撞飞小猪啦！';
        }
        if (hitTime && now - hitTime < 2300) step(pig,dt/slices,bounds,.62);
      }
      if (hitTime) pig.angle += dt*(pig.vx>0?3.8:-3.8);
      if (elapsed > roundDuration - 1200 && !hitTime) tip.textContent = '差一点，大肥鱼要回去啦';
    } else if (pointer !== null && Math.hypot(pull.x,pull.y)>10) {
      const track = projectile();
      for(let i=0;i<95;i++){
        step(track,1/120,bounds);
        if(i%7===0) oval(track.x,track.y,3,3,i<42?'#c995d4':'#c995d498');
      }
    }
    const point = ball || {x:anchor.x+pull.x,y:anchor.y+pull.y};
    drawSling(point);
    if (!hitTime || now-hitTime<2300) drawPig(now);
    paintPet(point,ball ? Math.atan2(ball.vy,ball.vx)*.3 : 0);
    requestAnimationFrame(draw);
  }

  reset();
  requestAnimationFrame(draw);
})().catch(() => window.desktopSling.close());
