/* A living canvas. A brush lays a picture on it; the visitor's brush carries the next one.
   Letters act as masking fluid: paint never covers them.
   The hero has a canvas of its own. The plan of the rooms and the opening wall of every room share a
   second one, which hangs itself on whichever of them is on screen. */
(function () {
  var root = document.documentElement;
  var bar = document.querySelector('.top');
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var MAX_PIXELS = 2.6e6;
  var IDLE_BEFORE_FINISH = 1100;
  var BONE = [.925, .922, .906];

  /* ---------- shaders ---------- */
  var NOISE = [
    'float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}',
    'float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);',
    ' return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}'
  ].join('\n');

  var STROKE_VS = [
    '#version 300 es',
    'in vec2 pos; in vec3 brush; in vec2 dir;',
    'out vec3 b; out vec2 d;',
    'void main(){b=brush;d=dir;gl_Position=vec4(pos*2.-1.,0,1);}'
  ].join('\n');

  /* b.x across the brush (-1..1), b.y distance travelled in brush widths, b.z dryness */
  var STROKE_FS = [
    '#version 300 es',
    'precision highp float;',
    'in vec3 b; in vec2 d; out vec4 o; uniform float seed;',
    NOISE,
    'void main(){',
    ' float fine=noise(vec2(b.x*46.+seed*7.,b.y*.35));',
    ' float hair=noise(vec2(b.x*120.+seed*13.,b.y*.9));',
    ' float clump=noise(vec2(b.x*9.+seed*3.,b.y*.18));',
    ' float bristle=clump*.4+fine*.4+hair*.2;',
    ' float rag=(noise(vec2(b.y*1.6,seed+sign(b.x)*9.))-.5)*.22+(noise(vec2(b.y*9.,seed))-.5)*.08;',
    ' float edge=1.-smoothstep(.8,.98,abs(b.x)+rag);',
    ' float start=smoothstep(0.,.16,b.y-fine*.32);',
    ' float dry=b.z*1.05-.18;',
    ' float a=smoothstep(dry-.1,dry+.14,bristle)*edge*start;',
    ' float ridge=smoothstep(.55,.86,abs(b.x))*.28;',
    ' float h=clamp(.18+bristle*.62+ridge,0.,1.);',
    ' vec2 smear=d*(fine*.7+clump*.3-.5);',
    ' o=vec4(h,smear*.5+.5,a);',
    '}'
  ].join('\n');

  var QUAD_VS = [
    '#version 300 es',
    'out vec2 uv;',
    'void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);uv=p;gl_Position=vec4(p*2.-1.,0,1);}'
  ].join('\n');

  var SURFACE = [
    '#version 300 es',
    'precision highp float;',
    'in vec2 uv; out vec4 o;',
    'uniform sampler2D paint,under,pic,name;',
    'uniform vec4 map; uniform vec2 size; uniform float smear,thread,shade; uniform vec4 safe; uniform float band; uniform vec4 face;',
    NOISE,
    /* the brush is gentle on a face: 1 inside it, 0 away from it */
    'float calm(vec2 p){vec2 t=map.xy+vec2(p.x,1.-p.y)*map.zw;',
    ' return face.z<=0.?0.:1.-smoothstep(face.z*.75,face.z*1.7,length((t-face.xy)*vec2(1.,face.w)));}',
    'float weave(vec2 px){',
    ' vec2 q=px/thread; q+=vec2(noise(q*vec2(.05,.6)),noise(q*vec2(.6,.05)))*.55;',
    ' vec2 s=abs(sin(q*3.14159)); vec2 c=floor(q);',
    ' float over=mod(c.x+c.y,2.); float slub=noise(q*vec2(.12,.9))*.3;',
    ' return mix(s.x*(.55+.45*s.y),s.y*(.55+.45*s.x),over)*(.8+slub);}',
    'float taped(vec2 px){',
    ' vec2 q=max(safe.xy-px,px-safe.zw); float bleed=(noise(px*.09)-.5)*thread*1.3;',
    ' return smoothstep(-.5,1.5,min(max(q.x,q.y),size.y-band-px.y)+bleed);}',
    /* paint catches the raised threads first, which is what makes the dry-brush edge */
    'float grip(float a,float w){return smoothstep((1.-w)*.55,(1.-w)*.55+.3,a);}',
    'vec3 picture(vec2 p){vec2 t=map.xy+vec2(p.x,1.-p.y)*map.zw;return texture(pic,t).rgb;}'
  ].join('\n');

  var DISPLAY_FS = SURFACE + '\n' + [
    'uniform vec3 ground,ink,over;',
    'float relief(vec2 p,out float cover,out float w,out float letter){',
    ' vec2 px=p*size; w=weave(px); vec4 s=texture(paint,p); float u=texture(under,p).a;',
    ' letter=texture(name,vec2(p.x,1.-p.y)).a; float free=taped(px);',
    ' cover=max(grip(s.a,w),grip(u,w))*free;',
    ' float body=cover*(1.-letter);',
    ' return s.r*body*1.5+w*mix(.2,.1,body);}',
    'void main(){',
    ' vec2 px=1./size; float c,w,l,c1,w1,l1;',
    ' float h=relief(uv,c,w,l);',
    ' float hx=relief(uv+vec2(px.x,0),c1,w1,l1); float hy=relief(uv+vec2(0,px.y),c1,w1,l1);',
    ' vec2 g=vec2(hx-h,hy-h);',
    ' float soft=calm(uv); g*=1.-.62*soft*c;',
    ' vec4 s=texture(paint,uv); vec4 u=texture(under,uv); vec2 off=(s.gb*2.-1.)*smear*(1.-.9*soft);',
    ' float fresh=grip(s.a,w); vec3 col=mix(u.rgb,picture(uv+off),fresh);',
    ' col=pow(col,vec3(.94)); col*=1.-shade*smoothstep(.15,.9,dot(col,vec3(.3,.59,.11)));',
    ' vec3 raw=ground*(.975+.035*w);',
    ' float body=c*(1.-l);',
    ' vec3 letters=mix(ink,over,smoothstep(.2,.7,c));',
    ' vec3 outc=mix(mix(raw,col,c),letters,l);',
    ' vec3 n=normalize(vec3(-g*mix(1.1,1.45,body),1.)); vec3 L=normalize(vec3(-.5,.62,.72));',
    ' float lit=dot(n,L)/L.z; float spec=pow(max(dot(reflect(-L,n),vec3(0,0,1)),0.),26.)*body;',
    ' outc*=mix(1.,lit,mix(.5,.85,body)*(1.-l*.4)); outc+=spec*.1;',
    ' o=vec4(outc,1);',
    '}'
  ].join('\n');

  /* freezes what is on the canvas so the next picture can be painted over it */
  var BAKE_FS = SURFACE + '\n' + [
    'void main(){',
    ' vec4 s=texture(paint,uv),u=texture(under,uv); vec2 off=(s.gb*2.-1.)*smear*(1.-.9*calm(uv));',
    ' float f=smoothstep(.1,.6,s.a); o=vec4(mix(u.rgb,picture(uv+off),max(f,step(u.a,.02))),max(s.a,u.a));',
    '}'
  ].join('\n');

  function easel(canvas) {
  var gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: location.hash === '#export' });
  if (!gl) return null;

  function program(vs, fs) {
    var p = gl.createProgram();
    [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].forEach(function (pair) {
      var s = gl.createShader(pair[0]);
      gl.shaderSource(s, pair[1]);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) { var name = gl.getActiveUniform(p, i).name; u[name] = gl.getUniformLocation(p, name); }
    return { id: p, u: u };
  }

  var strokeP, displayP, bakeP;
  try {
    strokeP = program(STROKE_VS, STROKE_FS);
    displayP = program(QUAD_VS, DISPLAY_FS);
    bakeP = program(QUAD_VS, BAKE_FS);
  } catch (err) {
    console.warn('Canvas painting is unavailable:', err.message);
    return null;
  }

  var halfFloat = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');

  /* ---------- textures ---------- */
  function texture(wrap) {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap || gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap || gl.CLAMP_TO_EDGE);
    return t;
  }
  function target(w, h, deep) {
    var t = texture();
    if (deep) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    var f = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return { tex: t, fbo: f };
  }
  function drop(t) { if (t) { gl.deleteTexture(t.tex); gl.deleteFramebuffer(t.fbo); } }

  var paint, under, spare, nameTex = texture(), W = 0, H = 0, ratio = 1, cssW = 0, cssH = 0;

  /* ---------- pictures ---------- */
  var wall = null, buttons = [], pictures = [], ground = BONE, ink = BONE, area = [0, 0, 1, 1], visit = 0;
  function paintColour(css) { return css.match(/[\d.]+/g).slice(0, 3).map(function (n) { return n / 255; }); }
  var current = 0;

  function load(i) {
    var p = pictures[i];
    if (p.ready) return p.ready;
    var mine = visit;
    p.ready = new Promise(function (done, fail) {
      var im = new Image();
      im.onload = function () {
        if (mine !== visit) { fail(new Error('left the wall')); return; }
        p.tex = texture();
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        p.w = im.naturalWidth; p.h = im.naturalHeight;
        done(p);
      };
      im.onerror = fail;
      im.fetchPriority = 'high'; /* ahead of the video covers further down the page */
      im.src = p.img;
    });
    return p.ready;
  }

  /* the still is painted first; the clip replaces it once it can play, so the picture "wakes up" */
  function wake(i) {
    var p = pictures[i];
    if (!p.video) return;
    if (!p.el) {
      p.el = document.createElement('video');
      p.el.muted = true; p.el.loop = true; p.el.playsInline = true; p.el.preload = 'auto';
      p.el.src = p.video;
    }
    var play = p.el.play();
    if (play && play.catch) play.catch(function () { /* autoplay refused: the still stays */ });
  }
  function rest(i) { var p = pictures[i]; if (p.el) p.el.pause(); }

  /* ---------- layout ---------- */
  var safe = [0, 0, 0, 0];
  function drawName() {
    var c = document.createElement('canvas');
    c.width = W; c.height = H;
    var x = c.getContext('2d');
    x.scale(ratio, ratio);
    x.fillStyle = '#000';
    var box = wall.getBoundingClientRect();
    wall.querySelectorAll('.word').forEach(function (el) {
      var r = el.getBoundingClientRect(), s = getComputedStyle(el);
      x.font = s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
      if ('letterSpacing' in x) x.letterSpacing = s.letterSpacing;
      x.textBaseline = 'alphabetic';
      var m = x.measureText(el.textContent);
      var asc = m.fontBoundingBoxAscent, desc = m.fontBoundingBoxDescent;
      x.globalAlpha = +(el.dataset.dim || 1);
      x.fillText(el.textContent, r.left - box.left, r.top - box.top + (r.height - (asc + desc)) / 2 + asc);
    });
    gl.bindTexture(gl.TEXTURE_2D, nameTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    var tape = wall.querySelector('.hero-copy');
    if (!tape) { safe = [-90, -90, -80, -80]; return; }
    var copy = tape.getBoundingClientRect(), pad = 26;
    /* gl y runs upward; the tape reaches the canvas edges it is close to */
    var left = copy.left - box.left, right = copy.right - box.left;
    safe = [
      (left < 90 ? -40 : left - pad) * ratio, -40 * ratio,
      (cssW - right < 90 ? cssW + 40 : right + pad) * ratio,
      (cssH - (copy.top - box.top) + pad) * ratio
    ];
  }

  function resize(fresh) {
    var r = wall.getBoundingClientRect(), w = Math.round(r.width), h = Math.round(r.height);
    if (!w || !h) return false;
    if (!fresh && w === cssW && h === cssH) { drawName(); dirty = true; return false; }
    cssW = w; cssH = h;
    ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(MAX_PIXELS / (w * h)));
    W = canvas.width = Math.round(w * ratio);
    H = canvas.height = Math.round(h * ratio);
    drop(paint); drop(under); drop(spare);
    paint = target(W, H, halfFloat); under = target(W, H); spare = target(W, H);
    drawName();
    return true;
  }

  /* the picture covers the painted part of the wall, not the bare part */
  function mapping(p) {
    var a = p.w / p.h, box = cssW * area[2] / (cssH * area[3]), zw, zh;
    if (box > a) { zw = 1; zh = a / box; } else { zh = 1; zw = box / a; }
    var portrait = cssH > cssW;
    var fx = portrait ? p.px : p.fx, fy = portrait ? p.py : p.fy;
    var kx = zw / area[2], ky = zh / area[3];
    return [(1 - zw) * fx - area[0] * kx, (1 - zh) * fy - area[1] * ky, kx, ky];
  }

  /* ---------- brush ---------- */
  var vao = gl.createVertexArray(), buf = gl.createBuffer(), STRIDE = 7 * 4;
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  [['pos', 2, 0], ['brush', 3, 8], ['dir', 2, 20]].forEach(function (a) {
    var loc = gl.getAttribLocation(strokeP.id, a[0]);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, a[1], gl.FLOAT, false, STRIDE, a[2]);
  });
  gl.bindVertexArray(null);

  function Brush(width) {
    this.w = width; this.seed = Math.random() * 100; this.run = 0; this.last = null; this.nx = 0; this.ny = 0; this.edge = null;
  }
  Brush.prototype.to = function (x, y, dry, out) {
    if (!this.last) { this.last = [x, y]; return; }
    var dx = x - this.last[0], dy = y - this.last[1], len = Math.hypot(dx, dy);
    if (len < 2) return;
    var nx = -dy / len, ny = dx / len, k = this.edge ? Math.min(1, len / (this.w * .22)) : 1;
    this.nx += (nx - this.nx) * k; this.ny += (ny - this.ny) * k;
    var m = Math.hypot(this.nx, this.ny) || 1, hw = this.w / 2, ox = this.nx / m * hw, oy = this.ny / m * hw;
    var a = this.edge || { l: [this.last[0] + ox, this.last[1] + oy], r: [this.last[0] - ox, this.last[1] - oy], v: 0, d: dry };
    this.run += len / this.w;
    var b = { l: [x + ox, y + oy], r: [x - ox, y - oy], v: this.run, d: dry }, tx = dx / len, ty = dy / len;
    function put(p, u, v, d) { out.push(p[0] / cssW, 1 - p[1] / cssH, u, v, d, tx, -ty); }
    put(a.l, -1, a.v, a.d); put(a.r, 1, a.v, a.d); put(b.l, -1, b.v, b.d);
    put(b.l, -1, b.v, b.d); put(a.r, 1, a.v, a.d); put(b.r, 1, b.v, b.d);
    this.edge = b; this.last = [x, y];
  };
  function lay(brush, verts) {
    if (!verts.length) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, paint.fbo);
    gl.viewport(0, 0, W, H);
    gl.useProgram(strokeP.id);
    gl.uniform1f(strokeP.u.seed, brush.seed);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, verts.length / 7);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
    dirty = true;
  }

  /* ---------- the painter's own strokes ---------- */
  var queue = [], clock = 0;
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function plan(pace) {
    var tall = cssH > cssW, x0 = area[0] * cssW, y0 = area[1] * cssH, w = area[2] * cssW, h = area[3] * cssH;
    var hero = wall.dataset.canvas === 'hero', strokes = [], rows = tall ? 9 : 7, i;
    var brush = h / rows * 1.55, order = [];
    for (i = 0; i < rows; i++) order.push(i);
    order.sort(function (a, b) { return (a * 3 % rows) - (b * 3 % rows); });
    order.forEach(function (row, n) {
      var y = (row + .5) / rows * h, bare = hero && !tall ? .1 + .1 * Math.abs(row / rows - .45) + rnd(-.07, .1) : rnd(-.06, area[0] ? .12 : .05);
      var left = bare * w, right = tall ? rnd(.94, 1.08) * w : rnd(.985, 1.1) * w, tilt = rnd(-.1, .05) * h, flip = n % 2;
      var a = [left, y - tilt / 2], b = [right, y + tilt / 2];
      strokes.push({ a: flip ? b : a, b: flip ? a : b, bow: rnd(-.07, .07) * h, w: brush * rnd(.9, 1.15), t: n * 210, d: rnd(620, 820), dry: .62 });
    });
    /* crossing strokes give the surface its weight and leave a few loose ends on the bare side */
    var cross = tall ? 5 : 7;
    for (i = 0; i < cross; i++) {
      var cx = (tall ? rnd(.1, .9) : (hero ? .3 : .06) + (hero ? .68 : .9) * (i + rnd(.1, .9)) / cross) * w, cy = rnd(.3, .7) * h, len = h * rnd(.3, .5);
      strokes.push({ a: [cx + len * .35, cy - len], b: [cx - len * .35, cy + len], bow: rnd(-.05, .05) * w, w: brush * rnd(.42, .7), t: 700 + i * 190, d: rnd(480, 640), dry: .8 });
    }
    strokes.forEach(function (s) {
      s.a[0] += x0; s.b[0] += x0; s.a[1] += y0; s.b[1] += y0;
      s.t *= pace; s.d *= pace; s.brush = new Brush(s.w); s.p = 0;
    });
    return strokes;
  }
  function ease(t) { return t < .5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }
  function advance(s, p) {
    var out = [], steps = Math.max(1, Math.ceil((p - s.p) * 46));
    for (var i = 1; i <= steps; i++) {
      var t = s.p + (p - s.p) * i / steps, mx = (s.a[0] + s.b[0]) / 2, my = (s.a[1] + s.b[1]) / 2 + s.bow, q = 1 - t;
      var x = q * q * s.a[0] + 2 * q * t * mx + t * t * s.b[0], y = q * q * s.a[1] + 2 * q * t * my + t * t * s.b[1];
      s.brush.to(x, y, t < .55 ? .08 : .08 + (t - .55) / .45 * s.dry, out);
    }
    s.p = p; lay(s.brush, out);
  }

  /* ---------- state ---------- */
  var dirty = true, seen = false, state = 'wait', idle = 0, hand = null, ghost = null;

  function mark() {
    buttons.forEach(function (b, i) { b.setAttribute('aria-pressed', i === current); });
  }
  function draw(p, fbo) {
    var pic = pictures[current], u = p.u;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo || null);
    gl.viewport(0, 0, W, H);
    gl.useProgram(p.id);
    [[paint.tex, 'paint'], [under.tex, 'under'], [pic.tex, 'pic'], [nameTex, 'name']].forEach(function (t, i) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t[0]);
      if (u[t[1]]) gl.uniform1i(u[t[1]], i);
    });
    gl.activeTexture(gl.TEXTURE0);
    if (u.map) gl.uniform4fv(u.map, mapping(pic));
    if (u.size) gl.uniform2f(u.size, W, H);
    if (u.smear) gl.uniform1f(u.smear, .011);
    if (u.thread) gl.uniform1f(u.thread, Math.max(4.2, 3.6 * ratio));
    if (u.safe) gl.uniform4fv(u.safe, safe);
    if (u.band) gl.uniform1f(u.band, wall.dataset.canvas === 'hero' ? bar.offsetHeight * ratio : -90);
    if (u.shade) gl.uniform1f(u.shade, pic.shade);
    if (u.face) gl.uniform4f(u.face, pic.face[0], pic.face[1], pic.face[2], pic.h / pic.w);
    if (u.ground) gl.uniform3fv(u.ground, ground);
    if (u.ink) gl.uniform3fv(u.ink, ink);
    if (u.over) gl.uniform3fv(u.over, BONE);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function begin(next) {
    if (state !== 'wait') {
      draw(bakeP, spare.fbo);
      var s = under; under = spare; spare = s;
      gl.bindFramebuffer(gl.FRAMEBUFFER, paint.fbo);
      gl.colorMask(false, false, false, true);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.colorMask(true, true, true, true);
      rest(current);
    }
    current = wanted = next; queue = []; hand = null; mark(); wake(current);
  }
  function finish(pace) { queue = plan(pace); clock = performance.now(); state = 'auto'; }
  function flat() {
    plan(1).forEach(function (s) { advance(s, 1); });
    queue = []; state = 'done'; dirty = true;
  }
  var wanted = 0;
  function show(i, pace) {
    var mine = visit;
    wanted = i;
    load(i).then(function () {
      if (mine !== visit || wanted !== i) return;
      begin(i);
      if (reduce) flat(); else finish(pace || .8);
    }).catch(function () { if (mine === visit) console.warn('Picture did not load:', pictures[i].img); });
  }
  function following() { return (current + 1) % pictures.length; }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!seen || !wall || !pictures[current] || !pictures[current].tex) return;
    if (state === 'auto') {
      var busy = false;
      queue.forEach(function (s) {
        var t = (now - clock - s.t) / s.d;
        if (t <= 0) { busy = true; return; }
        if (s.p < 1) advance(s, ease(Math.min(1, t)));
        if (s.p < 1) busy = true;
      });
      if (!busy) { state = 'done'; load(following()).catch(function () { /* the wall was left */ }); }
    }
    if (ghost) {
      ghost.t += .12;
      var out = [];
      ghost.x += ghost.vx * (1 - ghost.t); ghost.y += ghost.vy * (1 - ghost.t);
      ghost.brush.to(ghost.x, ghost.y, .2 + ghost.t * .8, out);
      lay(ghost.brush, out);
      if (ghost.t >= 1) ghost = null;
    }
    if (state === 'hand' && now - idle > IDLE_BEFORE_FINISH) finish(.8);
    var el = pictures[current].el;
    if (el && el.readyState >= 2 && !el.paused && el.currentTime !== el.shown) {
      el.shown = el.currentTime;
      gl.bindTexture(gl.TEXTURE_2D, pictures[current].tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, el);
      dirty = true;
    }
    if (dirty) { draw(displayP); dirty = false; }
  }

  /* ---------- the visitor's brush ---------- */
  function spot(e) { var r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  canvas.addEventListener('pointermove', function (e) {
    if (reduce || pictures.length < 2 || (state !== 'done' && state !== 'hand')) return;
    if (e.pointerType === 'touch' && !e.isPrimary) return;
    var p = spot(e);
    if (state === 'done') {
      if (!hand) { hand = { from: p }; return; }
      if (Math.hypot(p[0] - hand.from[0], p[1] - hand.from[1]) < 14) return;
      var from = hand.from;
      if (!pictures[following()].tex) return;
      begin(following());
      state = 'hand';
      hand = { brush: new Brush(Math.max(74, Math.min(cssW, cssH) * .17)), x: from[0], y: from[1] };
      hand.brush.to(from[0], from[1], .1, []);
    }
    if (!hand) hand = { brush: new Brush(Math.max(74, Math.min(cssW, cssH) * .17)), x: p[0], y: p[1] };
    var out = [], ox = hand.x, oy = hand.y;
    hand.x += (p[0] - hand.x) * .6; hand.y += (p[1] - hand.y) * .6;
    hand.vx = hand.x - ox; hand.vy = hand.y - oy;
    hand.brush.to(hand.x, hand.y, .1 + .32 * Math.min(1, hand.brush.run / 14), out);
    lay(hand.brush, out);
    idle = performance.now();
  });
  function lift() {
    if (hand && hand.brush && hand.vx !== undefined) ghost = { brush: hand.brush, x: hand.x, y: hand.y, vx: hand.vx, vy: hand.vy, t: 0 };
    hand = null;
  }
  canvas.addEventListener('pointerleave', lift);
  canvas.addEventListener('pointercancel', lift);
  canvas.addEventListener('pointerup', function (e) { if (e.pointerType === 'touch') lift(); });
  canvas.addEventListener('click', function () { if (state === 'done' && pictures.length > 1) show(following()); });

  canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); if (!wall) return; if (wall.dataset.canvas === 'hero') root.classList.remove('gl'); wall.classList.remove('live'); wall = null; seen = false; });

  var timer, sizes = new ResizeObserver(function () {
    clearTimeout(timer);
    timer = setTimeout(function () { if (wall && resize() && pictures[current].tex && state !== 'wait') flat(); }, 160);
  });
  document.addEventListener('langchange', function () { if (wall) { drawName(); dirty = true; } });

  /* ---------- hanging the canvas on a wall and taking it down ---------- */
  function leave() {
    if (!wall) return;
    visit++;
    pictures.forEach(function (p) { if (p.el) { p.el.pause(); p.el.removeAttribute('src'); p.el.load(); } if (p.tex) gl.deleteTexture(p.tex); });
    sizes.disconnect();
    wall.classList.remove('live');
    wall = null; pictures = []; seen = false; queue = []; hand = ghost = null; state = 'wait';
  }
  function hang(el, first) {
    leave();
    wall = el;
    buttons = Array.prototype.slice.call(el.querySelectorAll('.pot'));
    var list = buttons.length ? buttons.map(function (b) { return b.dataset; }) : JSON.parse(el.dataset.pics);
    pictures = list.map(function (d) {
      return {
        img: d.img, video: reduce ? '' : d.video, fx: +d.x, fy: +d.y, px: +d.px, py: +d.py,
        face: (d.face || '0 0 0').split(' ').map(Number), shade: +(d.shade || 0), tex: null, w: 0, h: 0, el: null, ready: null
      };
    });
    area = (el.dataset[innerHeight > innerWidth ? 'areaTall' : 'area'] || '0 0 1 1').split(' ').map(Number);
    var s = getComputedStyle(el);
    ground = paintColour(s.backgroundColor); ink = paintColour(s.color);
    current = wanted = first || 0;
    if (canvas.parentNode !== el) el.insertBefore(canvas, el.firstChild);
    var mine = visit;
    return load(current).then(function () {
      if (mine !== visit) return;
      resize(true);
      sizes.observe(el);
      begin(current);
      draw(displayP);
      el.classList.add('live');
      seen = true;
    });
  }
  requestAnimationFrame(frame);
  return {
    hang: hang, leave: leave, show: show,
    paint: function (pace) { if (state === 'wait') { if (reduce) flat(); else finish(pace || 1); } },
    look: function (on) { if (!wall) return; seen = on && wall.classList.contains('live'); if (seen) { dirty = true; wake(current); } else rest(current); },
    letters: function () { if (wall && W) { drawName(); dirty = true; } },
    busyWith: function (i) { return wanted === i; },
    is: function (el) { return wall === el; }
  };
  }

  /* a wall that shows plain pictures instead of paint */
  function still(el) {
    var list = JSON.parse(el.dataset.pics), im = new Image();
    function put(i) { im.src = list[i].img; im.style.objectPosition = list[i].x * 100 + '% ' + list[i].y * 100 + '%'; }
    im.className = 'wall-still'; im.alt = ''; im.loading = 'lazy';
    put(+(el.dataset.now || 0));
    el.insertBefore(im, el.firstChild);
    el.addEventListener('alive', function (e) { el.dataset.now = e.detail; put(e.detail); });
  }

  /* ---------- the hero ---------- */
  var hero = document.querySelector('.hero');
  var fonts = document.fonts ? document.fonts.load('100px Oranienbaum', 'Надежда Nadezhda') : Promise.resolve();
  var first = easel(hero.querySelector('.hero-canvas'));
  if (!first) {
    /* no WebGL: the same works hang as plain pictures */
    root.classList.add('nogl');
    document.querySelectorAll('[data-canvas]:not(.hero):not(.alive-stage)').forEach(still);
    return;
  }
  hero.querySelectorAll('.pot').forEach(function (b, i) { b.addEventListener('click', function () { first.show(i); }); });
  fonts.then(function () { return first.hang(hero); }).then(function () {
    root.classList.add('gl');
    first.paint(1);
    new IntersectionObserver(function (es) { first.look(es[0].isIntersecting); }).observe(hero);
  }).catch(function (err) { console.warn('Hero stays static:', err); });

  /* ---------- every other wall ---------- */
  var walls = Array.prototype.slice.call(document.querySelectorAll('[data-canvas]:not(.hero)'));
  if (reduce) {
    /* visitors who asked for less motion get plain pictures beside the prices */
    walls = walls.filter(function (w) { if (w.dataset.canvas !== 'cost') return true; still(w); return false; });
  }
  var second = null, chosen = null;
  function hangOn(el) {
    if (!second) {
      var c = document.createElement('canvas');
      c.className = 'wall-canvas'; c.setAttribute('aria-hidden', 'true');
      second = easel(c);
      if (!second) { walls = []; return; }
    }
    chosen = el; el.painted = false;
    second.hang(el, +(el.dataset.now || 0)).then(function () { step(el); }).catch(function () { /* scrolled past before it loaded */ });
  }
  /* the brush starts when the visitor can see it start */
  function step(el) {
    if (el !== chosen || el.painted || !el.classList.contains('live')) return;
    if (el.share > .3 || reduce) {
      el.painted = true;
      /* the visitor may have moved to another line while the first picture was loading */
      var now = +(el.dataset.now || 0);
      if (second.busyWith(now)) second.paint(+(el.dataset.pace || .75)); else second.show(now, .5);
    }
  }
  function choose() {
    var best = null;
    walls.forEach(function (el) { if (el.share > .01 && (!best || el.share > best.share)) best = el; });
    if (second && chosen) second.look(chosen.share > 0);
    if (!best) return;
    if (best !== chosen && (!chosen || best.share > (chosen.share || 0))) hangOn(best);
    else step(best);
  }
  var steps = [0, .02, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1];
  var eye = new IntersectionObserver(function (es) {
    es.forEach(function (e) { e.target.share = e.isIntersecting ? e.intersectionRect.height / innerHeight : 0; });
    choose();
  }, { threshold: steps });
  /* the second canvas is built after the first has had its moment */
  fonts.then(function () { setTimeout(function () { walls.forEach(function (w) { eye.observe(w); }); }, 700); });

  /* ---------- plan of the rooms: the wall is repainted with the room under the pointer ---------- */
  var plan = document.querySelector('.halls'), wait;
  Array.prototype.forEach.call(plan.querySelectorAll('a'), function (a) {
    function enter() {
      plan.querySelectorAll('.word').forEach(function (w) { w.dataset.dim = a.contains(w) ? 1 : .46; });
      if (!second || !second.is(plan)) return;
      second.letters();
      var i = +a.dataset.n;
      plan.painted = true;
      if (!second.busyWith(i)) second.show(i, .42);
    }
    a.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { clearTimeout(wait); wait = setTimeout(enter, 80); } });
    a.addEventListener('focus', enter);
  });
  function calm() {
    clearTimeout(wait);
    plan.querySelectorAll('.word').forEach(function (w) { delete w.dataset.dim; });
    if (second && second.is(plan)) second.letters();
  }
  plan.addEventListener('pointerleave', calm);
  plan.addEventListener('focusout', function (e) { if (!plan.contains(e.relatedTarget)) calm(); });

  /* ---------- paintings come alive: scrolling chooses the picture ---------- */
  document.addEventListener('alive', function (e) {
    var stage = e.target;
    stage.dataset.now = e.detail;
    if (second && second.is(stage) && stage.painted && !second.busyWith(e.detail)) second.show(e.detail, .5);
  });
})();
