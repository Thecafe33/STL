// Bộ dựng hình WebGL2: áp bộ màu 3D LUT lên ảnh, đúng không gian màu Display P3.
// Miền vào/ra của LUT: Display P3 (đường cong sRGB) – giống công cụ tạo màu trong tools/.

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // ảnh gốc: hàng đầu ở trên
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uImage;
uniform sampler3D uLut;
uniform float uLutSize;
uniform float uIntensity;   // 0..1
uniform bool uHasLut;
uniform bool uSrcSRGB;      // ảnh vào là sRGB -> đổi sang P3 trước khi tra bảng
uniform bool uOutSRGB;      // màn hình/đích chỉ hiểu sRGB -> đổi P3 -> sRGB

vec3 eotf(vec3 v) { return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }
vec3 oetf(vec3 v) { v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
vec3 srgbToP3(vec3 l) {
  return vec3(dot(vec3(0.822462, 0.177538, 0.0), l),
              dot(vec3(0.033194, 0.966806, 0.0), l),
              dot(vec3(0.017083, 0.072397, 0.910520), l));
}
vec3 p3ToSrgb(vec3 l) {
  return vec3(dot(vec3(1.224940, -0.224940, 0.0), l),
              dot(vec3(-0.042057, 1.042057, 0.0), l),
              dot(vec3(-0.019638, -0.078636, 1.098274), l));
}

void main() {
  vec3 c = texture(uImage, vUv).rgb;
  if (uSrcSRGB) c = oetf(srgbToP3(eotf(c)));
  vec3 o = c;
  if (uHasLut && uIntensity > 0.0) {
    vec3 uvw = c * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
    vec3 l = texture(uLut, uvw).rgb;
    o = mix(c, l, uIntensity);
  }
  if (uOutSRGB) o = oetf(p3ToSrgb(eotf(o)));
  outColor = vec4(o, 1.0);
}`;

export class Renderer {
  /** @param {HTMLCanvasElement|OffscreenCanvas} canvas */
  constructor(canvas, { displayP3 = false, preserve = false } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: preserve });
    if (!gl) throw new Error('Thiết bị không hỗ trợ WebGL2');
    this.gl = gl;
    this.canvas = canvas;
    // Màn hình P3: để trình duyệt hiển thị đúng giá trị P3. Không hỗ trợ -> tự đổi sang sRGB.
    this.p3Output = false;
    if (displayP3 && 'drawingBufferColorSpace' in gl) {
      try { gl.drawingBufferColorSpace = 'display-p3'; this.p3Output = gl.drawingBufferColorSpace === 'display-p3'; } catch { /* bỏ qua */ }
    }
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.prog = this.#program();
    this.#quad();
    this.imageTex = null;
    this.luts = new Map(); // id -> {tex, size}
  }

  #shader(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }

  #program() {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this.#shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, this.#shader(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {};
    for (const n of ['uImage', 'uLut', 'uLutSize', 'uIntensity', 'uHasLut', 'uSrcSRGB', 'uOutSRGB']) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  }

  #quad() {
    const gl = this.gl;
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(this.prog.p, 'aPos');
    gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    this.vao = vao;
  }

  /** Nạp ảnh (ImageBitmap đã giải mã KHÔNG chuyển màu). */
  setImage(bitmap, srcIsSRGB) {
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.imageTex = t;
    this.srcIsSRGB = srcIsSRGB;
    this.imgW = bitmap.width; this.imgH = bitmap.height;
  }

  /** Nạp LUT từ dữ liệu RGBA của ảnh dải (n*n × n): lát thứ b = Blue, x trong lát = Red, y = Green. */
  addLut(id, rgba, n) {
    const gl = this.gl;
    const data = new Uint8Array(n * n * n * 3);
    const W = n * n;
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const s = (g * W + b * n + r) * 4, d = ((b * n + g) * n + r) * 3;
      data[d] = rgba[s]; data[d + 1] = rgba[s + 1]; data[d + 2] = rgba[s + 2];
    }
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, data);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.luts.set(id, { tex: t, size: n });
  }

  /**
   * Vẽ ảnh với bộ màu.
   * @param {{lutId?:string|null, intensity?:number, outSRGB?:boolean}} o
   */
  render({ lutId = null, intensity = 1, outSRGB } = {}) {
    const gl = this.gl;
    if (!this.imageTex) return;
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.prog.p);
    gl.bindVertexArray(this.vao);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.uniform1i(this.prog.u.uImage, 0);
    const lut = lutId ? this.luts.get(lutId) : null;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lut ? lut.tex : null);
    gl.uniform1i(this.prog.u.uLut, 1);
    gl.uniform1f(this.prog.u.uLutSize, lut ? lut.size : 2);
    gl.uniform1i(this.prog.u.uHasLut, lut ? 1 : 0);
    gl.uniform1f(this.prog.u.uIntensity, intensity);
    gl.uniform1i(this.prog.u.uSrcSRGB, this.srcIsSRGB ? 1 : 0);
    gl.uniform1i(this.prog.u.uOutSRGB, (outSRGB ?? !this.p3Output) ? 1 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  resize(w, h) {
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
}
