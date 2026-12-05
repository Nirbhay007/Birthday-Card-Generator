/**
 * The full-quality stardust renderer: raw WebGL1, one gl.POINTS draw call,
 * every particle animated in the vertex shader (the same model as motion.js
 * place()/shade(), keep them in step). The only per-frame CPU work is setting
 * a handful of uniforms. Additive-looking soft sprites over a transparent
 * canvas; the night veil behind it is a div (stage.js).
 *
 *   createGLRenderer(canvas, particles, { onLost }) → { mode: 'gl', resize(w, h, dpr), draw(u), destroy() } | null
 *
 * u = { n, w, h, dpr, time, burst, gather, ax, ay, ar, bx, by, br, sizeA, sizeB, alpha }
 * (positions and sizes in CSS px; n = how many particles to draw, a prefix).
 */

import { STRIDE } from './motion.js';

const VERT = `
attribute vec2 aHome;
attribute vec4 aRand;
attribute vec3 aColor;
uniform vec2 uView;
uniform vec3 uA;
uniform vec3 uB;
uniform vec4 uT;
uniform vec2 uS;
varying vec4 vC;
void main(){
  float ph=uT.x*1.4+aRand.x*6.2832;
  vec2 h=aHome*(1.0+0.018*sin(ph))+0.012*vec2(cos(ph*1.3),sin(ph*0.9));
  float E=1.0-exp(-3.2*uT.y);
  vec2 d=aHome+(aRand.yz-0.5)*0.9;
  d/=max(length(d),0.001);
  float q=aRand.y*13.7+aRand.z*5.3;
  float c=E*2.4*(q-floor(q)-0.3);
  d=vec2(d.x*cos(c)-d.y*sin(c),d.x*sin(c)+d.y*cos(c));
  vec2 s=h+d*(1.1+3.4*aRand.w)*E+0.45*E*vec2(sin(aHome.y*3.1+aRand.y*6.2832+uT.y*2.3),cos(aHome.x*3.1+aRand.z*6.2832+uT.y*1.9));
  vec2 sp=uA.xy+s*uA.z;
  vec2 hp=uB.xy+h*uB.z;
  float g=clamp((uT.z-aRand.x*0.4)/0.6,0.0,1.0);
  g=g*g*(3.0-2.0*g);
  vec2 dl=sp-hp;
  float arc=0.28*sin(3.14159265*g);
  vec2 p=hp+dl*(1.0-g)+vec2(-dl.y,dl.x)*arc;
  gl_Position=vec4(p.x/uView.x*2.0-1.0,1.0-p.y/uView.y*2.0,0.0,1.0);
  float lum=dot(aColor,vec3(0.299,0.587,0.114));
  float fl=E*(1.0-g);
  gl_PointSize=mix(uS.x,uS.y,g)*(0.7+0.7*lum)*(1.0-0.4*fl);
  float a=uT.w*(0.78+0.22*sin(uT.x*3.1+aRand.w*40.0))*(0.5+0.5*lum);
  vC=vec4(aColor*(1.0+0.45*fl),a);
}`;

const FRAG = `
precision mediump float;
varying vec4 vC;
void main(){
  float k=max(1.0-length(gl_PointCoord-0.5)*2.0,0.0);
  gl_FragColor=vec4(vC.rgb,vC.a*k*k*1.6);
}`;

function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        gl.deleteShader(shader);
        return null;
    }
    return shader;
}

export function createGLRenderer(canvas, particles, { onLost } = {}) {
    let gl = null;
    try {
        gl = canvas.getContext('webgl', {
            alpha: true,
            premultipliedAlpha: true,
            antialias: false,
            depth: false,
            stencil: false,
            powerPreference: 'low-power',
            failIfMajorPerformanceCaveat: true,
        });
    } catch { }
    if (!gl) return null;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    const program = vs && fs ? gl.createProgram() : null;
    if (!program) return null;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        gl.deleteProgram(program);
        return null;
    }
    gl.useProgram(program);

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, particles.data, gl.STATIC_DRAW);
    const bytes = STRIDE * 4;
    [['aHome', 2, 0], ['aRand', 4, 8], ['aColor', 3, 24]].forEach(([name, size, offset]) => {
        const at = gl.getAttribLocation(program, name);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, bytes, offset);
    });
    const uni = {};
    ['uView', 'uA', 'uB', 'uT', 'uS'].forEach((name) => { uni[name] = gl.getUniformLocation(program, name); });

    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE, gl.ONE, gl.ONE);
    gl.clearColor(0, 0, 0, 0);

    const onContextLost = (event) => {
        event.preventDefault();
        onLost?.();
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    let destroyed = false;
    return {
        mode: 'gl',
        resize(w, h, dpr) {
            canvas.width = Math.max(1, Math.round(w * dpr));
            canvas.height = Math.max(1, Math.round(h * dpr));
        },
        draw(u) {
            if (destroyed) return;
            gl.viewport(0, 0, canvas.width, canvas.height);
            gl.clear(gl.COLOR_BUFFER_BIT);
            gl.uniform2f(uni.uView, u.w, u.h);
            gl.uniform3f(uni.uA, u.ax, u.ay, u.ar);
            gl.uniform3f(uni.uB, u.bx, u.by, u.br);
            gl.uniform4f(uni.uT, u.time, u.burst, u.gather, u.alpha);
            gl.uniform2f(uni.uS, u.sizeA * u.dpr, u.sizeB * u.dpr);
            gl.drawArrays(gl.POINTS, 0, u.n);
        },
        destroy() {
            if (destroyed) return;
            destroyed = true;
            canvas.removeEventListener('webglcontextlost', onContextLost);
            try {
                gl.deleteBuffer(buffer);
                gl.deleteProgram(program);
                gl.getExtension('WEBGL_lose_context')?.loseContext();
            } catch { }
        },
    };
}
