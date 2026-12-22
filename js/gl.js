// Bộ dựng hình WebGL2 cho STL.
// Lượt 1: hình học (xoay 90°, lật, làm thẳng, cắt) + chỉnh cơ bản + bộ màu LUT  -> texture trung gian
// Lượt 2: làm nét (unsharp mask) + đổi sang sRGB nếu màn hình/đích không hiểu P3 -> màn hình
// Miền vào/ra của LUT: Display P3 (đường cong sRGB) – giống công cụ tạo màu trong tools/.

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); // (0,0) = góc trên trái
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const COMMON = `
vec3 eotf(vec3 v) { v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }
vec3 oetf(vec3 v) { v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }
`;

// Hạt phim (dùng chung cho bản Android – StlCameraPlugin.java chép y hệt): trả về nhiễu ~ độ lệch chuẩn 1.
// cell = cỡ hạt tính bằng điểm ảnh đang vẽ; < 1 nghĩa là mỗi điểm ảnh gộp nhiều hạt -> biên độ giảm theo cell.
const GRAIN = `
float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float grainN(vec2 px, float cell) {
  if (cell <= 1.0) return (hash12(px) + hash12(px + 17.31) - 1.0) * 2.45 * max(cell, 0.15);
  vec2 g = px / cell, i = floor(g), f = fract(g);
  f = f * f * (3.0 - 2.0 * f);
  float v = mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), f.x), mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), f.x), f.y);
  return (v - 0.5) * 5.2;
}
`;

// tông nền (chép y hệt trong StlCameraPlugin.java): nâng vùng sáng (đầu trắng mềm, không cháy), thêm chút tương phản S
// và độ tươi cho màu còn nhạt – đo từ ảnh máy gốc so với ảnh cảm biến thô cùng cảnh
const BASE = `
vec3 baseTone(vec3 c, float k) {
  float L = luma(c);
  float Lb = 1.0 - pow(max(1.0 - L, 0.0), 1.0 + 0.3 * k);
  Lb += (Lb * Lb * (3.0 - 2.0 * Lb) - Lb) * 0.22 * k;
  Lb = mix(Lb, L, 0.7 * smoothstep(0.62, 0.95, L));   // vùng sáng: gần như giữ nguyên, tường / túi trắng không bạc mất nét
  c *= Lb / max(L, 1e-4);
  float L2 = luma(c), ch = max(max(c.r, c.g), c.b) - min(min(c.r, c.g), c.b);
  // vùng tối không tăng độ tươi (nhiễu màu của cảm biến nằm ở đó); màu gần trung tính (trắng, xám hơi ám) cũng không – kẻo ám vàng
  return clamp(L2 + (c - L2) * (1.0 + 0.25 * k * smoothstep(0.03, 0.09, ch) * (1.0 - smoothstep(0.2, 0.6, ch)) * smoothstep(0.06, 0.25, L2)), 0.0, 1.0);
}
// phơi sáng: giảm thì nhân thẳng; tăng thì vùng giữa nhân thẳng, vai sáng nén mềm để trắng chạm 1 (không cháy mảng),
// kênh vượt 1 thì nhạt dần về trắng thay vì bị cắt (cắt kênh làm vùng sáng ngả vàng)
vec3 expo(vec3 lin, float e) {
  if (e <= 0.0) return lin * exp2(e);
  float g = exp2(e), Y = max(dot(lin, vec3(0.2290, 0.6917, 0.0793)), 1e-5), t = Y * g, k = 0.72, Y2 = t;
  if (t > k) { float a = (g - k) / (1.0 - k), x = (t - k) / (g - k); Y2 = k + (1.0 - k) * x * a / (1.0 + (a - 1.0) * x); }
  lin *= Y2 / Y;
  float m = max(max(lin.r, lin.g), lin.b);
  if (m > 1.0) lin = Y2 + (lin - Y2) * max((1.0 - Y2) / max(m - Y2, 1e-5), 0.0);
  return lin;
}`;

const FRAG1 = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 vUv;
layout(location = 0) out vec4 outColor;
layout(location = 1) out vec4 outRegion;   // (da, quần áo, tóc, chặn-viền) theo khung nhìn – cho lượt 2
layout(location = 2) out vec4 outLight;    // đèn flash ảo theo khung nhìn: R = gain/8+0.5 (stop) · G = bóng loáng ×10
uniform sampler2D uLight;   // bản đồ ánh sáng theo ảnh gốc (js/ai/light.js)
uniform bool uLightOn;
uniform sampler2D uImage;
uniform sampler3D uLut;
uniform sampler2D uMask;     // trọng số vùng theo ảnh gốc: R da · G quần áo · B tóc · A chặn-viền; nền = 1 - R - G - B
uniform sampler2D uCurves;   // 256×4: mỗi hàng 1 vùng (da, áo, tóc, nền): L, độ đậm/2, (da+0.05)*10, (db+0.05)*10
uniform bool uRegion;
// Tông da (dựa theo GPUImageSkinToneFilter – BSD, GPUImage/Brad Larson & r3mus): trọng số Gauss theo khoảng cách sắc tới sắc da,
// nhân với mặt nạ da của AI (nếu có). Thay vì chỉ đẩy hue/saturation trong HSV, ở đây kéo sắc/độ đậm/độ sáng trong OKLCh
// về tông da đã chọn – giữ chi tiết (chỉ dịch, không thay màu).
uniform float uSkinGuard;      // giữ màu da khi đổi nhiệt độ / độ đậm (0..1)
uniform float uSkinK;          // cường độ 0..1 (0 = tắt)
uniform vec4 uSkinT;           // (sắc đích rad, tỉ lệ kéo sắc, hệ số độ đậm, cộng độ sáng)
uniform bool uSkinAI;          // có mặt nạ da của AI (kênh R của uMask)
uniform int uSoftOn;           // mịn da (kết cấu): 0 tắt · 1 đoán da theo màu · 2 dùng mặt nạ da AI – ghi trọng số da vào outLight.b
uniform float uLutSize, uIntensity;
uniform bool uHasLut, uSrcSRGB;
// hình học: vùng hiển thị trong hệ toạ độ ảnh đã xoay 90°/lật (gốc ở tâm ảnh, đơn vị pixel ảnh gốc)
uniform vec2 uOrigin, uSize, uOriSize;
uniform float uTheta;
uniform int uK;
uniform bool uFlip;
uniform vec3 uBg;
uniform float uSplit; // < 0: tắt; 0..1: bên trái là ảnh gốc
// chỉnh cơ bản (đã quy đổi)
uniform float uExposure, uContrast, uHighlights, uShadows, uSaturation, uTemp;
uniform bool uToneOn;           // Icam: nén tông theo vùng (bản đồ ánh sáng của chính ảnh, js/icam.js)
uniform sampler2D uTone;        // lưới theo vùng, cùng hướng ảnh gốc: R = (log2 Y + 14) / 16 · G,B = ám màu vùng trung tính ×4 + 0.5 · A = độ đậm vùng
uniform vec4 uToneC;            // (sửa ám màu theo vùng 0..1, độ đậm (1 = giữ), ám đích u, ám đích v)
uniform vec2 uToneN;            // số ô lưới (rộng, cao)
uniform vec4 uToneK;            // (cường độ, dịch sáng chung (stop), độ nén, độ sáng chung của ảnh (log2))
uniform float uToneP;           // nâng sáng da (stop) – cần mặt nạ AI (uMask.r)
uniform float uToneM;           // 0 = Icam, 1 = Xs (chuỗi Icam bản 1.6: nén đều, sửa ám màu hết về kem)
uniform float uBase;            // tông nền: bù ảnh cảm biến thô (ảnh chụp bằng STL) cho sáng/tươi như máy gốc – 0..1
uniform float uFlash; uniform vec2 uFlashC, uFlashR;  // flash: sáng giữa khung (chủ thể), tối dần ra mép
// phông: 0 tắt, 1 vùng tròn, 2 dải ngang, 3 bản đồ độ sâu (AI). Toạ độ trong hệ F (giống uOrigin)
uniform int uFocusMode;
uniform sampler2D uDepth;   // độ sâu 0 (xa) .. 1 (gần), cùng hướng với ảnh gốc
uniform float uFocusDepth;
uniform vec2 uLensLim, uLensRamp;   // ống kính: vùng nét / dải chuyển sang mờ hẳn – (phía trước, phía sau)
uniform vec2 uDepthFB;      // ống kính: hệ số mờ phía trước (gần hơn chỗ nét), phía sau (xa hơn)
uniform bool uZone;         // xem vùng nét: xanh lá = nét, hồng = trước, xanh dương = sau
${COMMON}
vec3 srgbToP3(vec3 l) {
  return vec3(dot(vec3(0.822462, 0.177538, 0.0), l),
              dot(vec3(0.033194, 0.966806, 0.0), l),
              dot(vec3(0.017083, 0.072397, 0.910520), l));
}
float luma(vec3 c) { return dot(c, vec3(0.2290, 0.6917, 0.0793)); } // Y của Display P3
// Icam – nén tông theo vùng: độ sáng nền của vùng lấy từ lưới thô, nội suy có xét độ sáng của chính điểm ảnh
// (ô nào sáng/tối khác hẳn điểm này thì ít ảnh hưởng – không loang quầng qua mép trời / cửa sổ).
// Nền được kéo về độ sáng chung và nén lại; chi tiết (điểm ảnh so với nền) giữ nguyên -> vẫn có khối, không bẹt.
vec4 toneBase(vec2 n, float p) {
  vec2 g = n * uToneN - 0.5;
  vec2 i0 = floor(g), f = g - i0;
  float ws = 0.0; vec4 acc = vec4(0.0);
  for (int dy = -1; dy <= 2; dy++) for (int dx = -1; dx <= 2; dx++) {
    ivec2 ii = clamp(ivec2(i0) + ivec2(dx, dy), ivec2(0), ivec2(uToneN) - 1);
    vec4 t = texelFetch(uTone, ii, 0);
    float v = t.r * 16.0 - 14.0;
    vec2 d = vec2(float(dx), float(dy)) - f;
    float dv = p - v;
    float w = exp(-dot(d, d) / 1.6) * (exp(-dv * dv / 2.0) + 0.03);
    ws += w; acc += w * vec4(v, (t.gb - 0.5) * 0.25, t.a);
  }
  return acc / max(ws, 1e-6);
}
// điểm trung tính có ám (u = (R-G)/S, v = (B-G)/S) -> RGB (tổng = 1)
vec3 castRGB(vec2 c) { return vec3(1.0 + 2.0 * c.x - c.y, 1.0 - c.x - c.y, 1.0 - c.x + 2.0 * c.y) / 3.0; }
vec3 localTone(vec2 n, vec3 lin, float skin) {
  float Y = max(luma(lin), 1e-5), p = log2(Y);
  vec4 B = toneBase(n, p);
  float b = B.x;
  // màu theo vùng: kéo một phần ám màu của vùng (đo trên mảng trung tính của chính vùng đó) – vẫn giữ phần lớn màu ánh sáng
  // của cảnh (đèn vàng vẫn ấm); rồi vùng nhạt (trời âm, tường) tươi lên chút, vùng đã rực giữ nguyên
  if (uToneC.x > 0.0 || uToneC.y != 1.0) {
    vec2 cst = B.yz;
    float m = length(cst);
    if (m > 0.06) cst *= 0.06 / m;
    // đích theo độ sáng vùng: vùng sáng -> trắng hơi kem, vùng tối -> trung tính
    vec2 tgt = uToneC.zw * mix(smoothstep(-5.5, -2.5, b), 1.0, uToneM);
    vec3 g = castRGB(mix(cst, tgt, uToneC.x * uToneK.x)) / castRGB(cst);
    lin *= g / luma(g);
    float vib = uToneC.y + (mix(0.06, 0.12, uToneM) * (1.0 - smoothstep(0.15, 0.45, B.w)) - 0.06 * uToneM * smoothstep(0.5, 0.8, B.w)) * uToneK.x;
    float L = luma(lin);
    lin = max(L + (lin - L) * vib, 0.0);
  }
  // nén: vùng tối hơn độ sáng chung nâng lên đủ, vùng sáng hơn chỉ hạ một nửa (cửa sổ / trời vẫn sáng)
  float e = b - uToneK.w;
  // giãn (độ nén âm): vùng tối sâu xuống vừa phải; vùng sáng hơn độ sáng chung sáng lên bù phần hạ sáng chung,
  // trừ vùng đã rất sáng (trời, cửa sổ, kim loại loá) – không đẩy lên cháy, trời vẫn tối xuống chút
  float x = uToneK.z < 0.0
    ? clamp(-uToneK.z * e * (e > 0.0 ? 1.4 * (1.0 - smoothstep(-1.3, -0.2, b)) * (1.0 - smoothstep(0.45, 0.85, Y)) : 1.0), -1.1, 0.35)
    : -uToneK.z * e * (e > 0.0 ? mix(0.5, 1.0, uToneM) : 1.0);
  // Icam hạ sáng chung (cảnh ban ngày): điểm đã rất sáng hạ ít – trắng vẫn trắng
  float ks = uToneK.y < 0.0 && uToneM < 0.5 ? uToneK.y * (1.0 - 0.9 * smoothstep(0.2, 0.6, Y)) : uToneK.y;
  // cảnh phẳng kiểu HDR: thêm chân tông theo chính điểm ảnh (bóng nhỏ, thân cây, khe tối) – không chỉ theo vùng
  if (uToneK.z < 0.0) x += -uToneK.z * 0.5 * clamp(p - uToneK.w, -4.0, 0.0);
  float d = ks + x + uToneP * skin;
  d = clamp(d, -1.2, 1.6) * uToneK.x;
  // vùng gần như đen (nhiễu) nâng ít lại
  d *= mix(0.45, 1.0, smoothstep(-11.0, -8.5, p));
  lin *= exp2(d);
  // Icam: vùng bị hạ sáng giữ nguyên độ đậm (không xỉn đi khi tối xuống)
  if (d < 0.0 && uToneM < 0.5) { float L = luma(lin); lin = max(L + (lin - L) * exp2(-d / 3.0), 0.0); }
  // vai mềm cho vùng rất sáng: không cháy trắng sau khi nâng (không nâng thì để nguyên – vệt nắng vẫn trắng)
  float Y2 = luma(lin);
  if ((d > 0.0 || uToneM > 0.5) && Y2 > 0.9) lin *= max(0.9 + 0.1 * (1.0 - exp(-(Y2 - 0.9) / 0.1)), uToneM > 0.5 ? 0.0 : min(Y, 1.0)) / Y2;
  return lin;
}
${BASE}
const mat3 P3_LMS = mat3(0.4813273, 0.2288381, 0.0839860, 0.4620679, 0.6532344, 0.2242728, 0.0564956, 0.1179544, 0.6922209);
const mat3 LMS_P3 = mat3(3.1281110, -1.0911285, -0.0260136, -2.2570754, 2.4132671, -0.5080277, 0.1293048, -0.3221681, 1.5333166);
const mat3 LMS_LAB = mat3(0.2104543, 1.9779985, 0.0259040, 0.7936178, -2.4285922, 0.7827718, -0.0040720, 0.4505937, -0.8086758);
const mat3 LAB_LMS = mat3(1.0, 1.0, 1.0, 0.3963378, -0.1055613, -0.0894842, 0.2158038, -0.0638542, -1.2914855);
vec3 toLab(vec3 lin) { vec3 l = P3_LMS * max(lin, 0.0); return LMS_LAB * (sign(l) * pow(abs(l), vec3(1.0 / 3.0))); }
vec3 fromLab(vec3 lab) { vec3 l = LAB_LMS * lab; return LMS_P3 * (l * l * l); }
// ---- làm đẹp khuôn mặt (js/ai/face.js): toạ độ fr = vị trí trong vùng mặt 0..1 ----
uniform bool uFace;
uniform vec4 uFaceRect;          // vùng mặt (x, y, w, h) theo toạ độ 0..1 của ảnh gốc
uniform sampler2D uFaceM1;       // R da mặt · G môi · B má hồng · A quầng mắt
uniform sampler2D uFaceM2;       // R lông mày · G trong miệng · B lòng trắng mắt · A tròng mắt
uniform sampler2D uFaceM3;       // R điểm mụn/thâm (÷8) · G vùng râu
uniform sampler2D uFaceLow;      // màu da làm mờ lớn (chỉ lấy điểm da), cùng mã hoá với ảnh vào
uniform sampler2D uFaceFill;     // màu lấp chỗ mụn: nội suy từ da lành xung quanh
uniform sampler2D uFaceRef;      // màu da sạch quanh vùng râu (mờ rất lớn)
uniform float uImgAsp;           // cao / rộng của ảnh gốc (để đốm tròn)
uniform vec2 uSmallR;            // bán kính làm mờ nhỏ (toạ độ ảnh) – giữ lỗ chân lông
uniform float uSmooth, uUnder, uBrow, uTeeth, uEyes, uLipK, uLipGloss, uLipL, uBlushK, uSpotT, uBeard;
uniform vec3 uLipLab, uBlushLab; // màu son / má hồng (Oklab)
uniform int uSpotN;
uniform vec4 uSpot[48];          // đốm chạm tay: tâm (x, y), bán kính (đơn vị x), kiểu (1 = vá, 2 = giữ lại)
// ---- ánh sáng studio (js/ai/studio.js): đèn ảo chiếu theo khối 3D dựng từ độ sâu ----
uniform bool uStudio;
uniform sampler2D uGeo;          // R,G pháp tuyến x,y · B người · A độ sâu (gần = 1)
uniform sampler2D uGeo2;         // R da · G tóc · B áo
uniform vec3 uLDir;              // hướng tới đèn chính (x phải, y xuống, z về phía máy) theo ảnh gốc, đã chuẩn hoá
uniform vec4 uLK;                // khối (stop) · nâng sáng người (stop) · bóng da · viền sáng
uniform vec4 uLK2;               // bóng đổ · độ quấn sáng (đèn mềm) · tối mặt trước · tối dần ngoài vòng đèn rọi
uniform vec4 uLK3;               // tối mép khối (tạo khối) · độ dài bóng đổ (theo bề rộng ảnh) · đèn ấm/lạnh · 0
uniform vec4 uLSpot;             // vòng đèn rọi: tâm (x, y), bán kính (x, y) – toạ độ 0..1
uniform vec4 uLBg;               // nền: kiểu (1 tối, 2 trắng) · mức 0..1 · đơn sắc 0..1 · tương phản đơn sắc
uniform int uHeadN;
uniform vec4 uHead[4];           // khối đầu: tâm (x, y 0..1), bán trục (rx, ry theo bề rộng ảnh)
uniform float uHeadA[4];         // góc trục ngang của đầu (rad)
uniform float uAsp;              // cao / rộng của ảnh gốc
vec3 blurAt(vec2 p, vec2 r) {
  vec2 d = r * 0.7071;
  vec3 s = texture(uImage, p).rgb * 0.25;
  s += (texture(uImage, p + vec2(r.x, 0.0)).rgb + texture(uImage, p - vec2(r.x, 0.0)).rgb
      + texture(uImage, p + vec2(0.0, r.y)).rgb + texture(uImage, p - vec2(0.0, r.y)).rgb) * 0.125;
  s += (texture(uImage, p + d).rgb + texture(uImage, p - d).rgb
      + texture(uImage, p + vec2(d.x, -d.y)).rgb + texture(uImage, p + vec2(-d.x, d.y)).rgb) * 0.0625;
  return s;
}
vec3 smallBlur(vec2 p) { return blurAt(p, uSmallR); }
const vec3 Y3 = vec3(0.299, 0.587, 0.114);
// vá một đốm chạm tay: nội suy màu từ vòng da quanh đốm (gần hướng nào giống hướng đó), giữ hạt da
vec3 healSpot(vec2 n, vec4 s, vec3 c, out float w) {
  vec2 d = (n - s.xy) * vec2(1.0, uImgAsp);
  w = 1.0 - smoothstep(0.75, 1.3, length(d) / s.z);
  if (w <= 0.0) return c;
  vec3 acc = vec3(0.0); float ws = 0.0;
  for (int k = 0; k < 12; k++) {
    float t = float(k) * 0.5235988;
    for (int j = 0; j < 2; j++) {
      vec2 u = vec2(cos(t), sin(t)) * s.z * (j == 0 ? 1.5 : 1.9);
      vec3 ci = texture(uImage, s.xy + vec2(u.x, u.y / uImgAsp)).rgb;
      vec2 e = (d - u) / s.z;
      float wi = 1.0 / (dot(e, e) + 0.08);
      acc += ci * wi; ws += wi;
    }
  }
  vec3 bm = blurAt(n, vec2(s.z * 0.35, s.z * 0.35 / uImgAsp));
  return mix(c, clamp(acc / ws + (c - bm) * 0.45, 0.0, 1.0), w);
}
// da: vá đốm như cọ chữa lành, rồi bớt loang lổ (tần số vừa) – giữ hạt da (tần số cao) và khối sáng tối lớn
vec3 beautySkin(vec2 n, vec2 fr, vec3 c) {
  vec4 m1 = texture(uFaceM1, fr), m3 = texture(uFaceM3, fr);
  vec3 bs = smallBlur(n);
  // mụn, thâm, nốt ruồi (tự động): theo đúng hình đốm, lấp bằng màu nội suy từ da lành, giữ lại phần hạt da
  float B = uSpotT > 0.0 ? smoothstep(uSpotT, uSpotT * 1.5, m3.r * 8.0) : 0.0;
  float hw = 0.0;
  for (int i = 0; i < 48; i++) {
    if (i >= uSpotN) break;
    vec4 s = uSpot[i];
    float rho = length((n - s.xy) * vec2(1.0, uImgAsp)) / s.z;
    if (rho > 1.4) continue;
    if (s.w > 1.5) B *= smoothstep(1.0, 1.4, rho);   // chỗ chạm giữ lại
    else { float w; c = healSpot(n, s, c, w); hw = max(hw, w); }
  }
  if (B > 0.002) {
    vec3 fill = texture(uFaceFill, fr).rgb;
    c = mix(c, clamp(fill + (c - bs) * (0.45 - 0.2 * B), 0.0, 1.0), B);
    bs = mix(bs, fill, B);
  }
  if (hw > 0.0) bs = mix(bs, c, hw);
  vec3 low = texture(uFaceLow, fr).rgb;
  float k = uSmooth * m1.r;
  if (k > 0.002 || (uUnder > 0.0 && m1.a > 0.01)) {
    vec3 d = bs - low;
    float dl = dot(d, Y3);
    // chênh lớn (bóng mũi, gò má, viền hàm) là khối mặt – giữ lại; chênh nhỏ (vết thâm, đỏ, sần) thì bớt
    c = clamp(c - d * k * exp(-(dl * dl) / (0.075 * 0.075)), 0.0, 1.0);
    if (uUnder > 0.0 && m1.a > 0.01) {
      float lb = dot(bs, Y3), ll = dot(low, Y3);
      c = clamp(c + max(ll - lb, 0.0) * uUnder * m1.a * 1.2 * (low / max(ll, 1e-3)), 0.0, 1.0);
    }
  }
  // râu lún phún: thay màu nền bằng da sạch quanh đó, bớt mạnh sợi râu, giữ chút hạt da
  if (uBeard > 0.0 && m3.g > 0.01) {
    vec3 ref = texture(uFaceRef, fr).rgb;
    vec3 t = ref + (bs - low) * 0.3 + (c - bs) * 0.18;
    c = mix(c, clamp(t, 0.0, 1.0), uBeard * m3.g * 0.95);
  }
  // tròng mắt: rõ vân, sáng nhẹ
  if (uEyes > 0.0) {
    float wi = uEyes * texture(uFaceM2, fr).a;
    if (wi > 0.01) c = clamp(c + (c - bs) * 1.3 * wi + c * 0.07 * wi, 0.0, 1.0);
  }
  return c;
}
// pháp tuyến bề mặt: từ độ sâu AI, trong vùng đầu pha thêm khối elip (gò má, thái dương tròn khối)
vec3 studioN(vec2 n, vec4 g) {
  vec3 N = vec3(g.rg * 2.0 - 1.0, 0.0);
  N.z = sqrt(max(0.02, 1.0 - dot(N.xy, N.xy)));
  for (int i = 0; i < 4; i++) {
    if (i >= uHeadN) break;
    vec2 d = (n - uHead[i].xy) * vec2(1.0, uAsp);
    float ca = cos(uHeadA[i]), sa = sin(uHeadA[i]);
    vec2 r = vec2(ca * d.x + sa * d.y, -sa * d.x + ca * d.y) / uHead[i].zw;
    float r2 = dot(r, r);
    if (r2 > 1.4) continue;
    vec2 e = r * vec2(1.0, uHead[i].z / uHead[i].w);   // đầu sâu ≈ rộng
    vec3 hn = normalize(vec3(e, sqrt(max(0.0, 1.0 - min(r2, 0.98)))));
    hn.xy = vec2(ca * hn.x - sa * hn.y, sa * hn.x + ca * hn.y);
    N = normalize(mix(N, hn, (1.0 - smoothstep(0.7, 1.3, r2)) * 0.55 * g.b));
  }
  return N;
}
// đèn ảo (ánh sáng tuyến tính): khối theo hướng đèn, bóng đổ theo độ sâu, nâng sáng, viền sáng, bóng da
vec3 studioLight(vec2 n, vec3 lin) {
  vec4 g = texture(uGeo, n);
  float P = g.b;
  if (P < 0.004) return lin;
  vec4 g2 = texture(uGeo2, n);
  vec3 N = studioN(n, g);
  float wrap = uLK2.y;
  float lam = max(0.0, (dot(N, uLDir) + wrap) / (1.0 + wrap));
  float lamF = max(0.05, (uLDir.z + wrap) / (1.0 + wrap));
  float stops = clamp(log2(max(lam, 0.03) / lamF), -1.8, 0.7);
  float sh = 0.0;
  float lxy = length(uLDir.xy);
  if (uLK2.x > 0.0 && lxy > 0.02) {
    // bóng đổ: dò về phía đèn, gặp phần người nhô gần máy hơn đủ cao -> bị che (cằm trên cổ, tay trên áo)
    vec2 dir = uLDir.xy / lxy;
    float slope = uLDir.z / lxy;
    for (int s = 1; s <= 10; s++) {
      float t = uLK3.y * float(s) / 10.0;
      vec4 q = texture(uGeo, n + vec2(dir.x, dir.y / uAsp) * t);
      float need = 0.02 + t * slope * 0.35;
      sh = max(sh, clamp((q.a - g.a - need) / 0.03, 0.0, 1.0) * q.b * (1.0 - 0.45 * float(s) / 10.0));
    }
  }
  float skin = g2.r, hair = g2.g;
  float shape = 0.55 + 0.45 * clamp(skin + hair, 0.0, 1.0);   // áo phẳng hơn: nếp áo không bị tô khối quá
  float edgeK = smoothstep(0.25, 0.85, 1.0 - N.z);
  float gain = uLK.x * stops * shape + uLK.y * (0.6 + 0.4 * skin) - uLK2.x * sh - uLK2.z - uLK3.x * edgeK;
  if (uLK2.w > 0.0) gain -= uLK2.w * smoothstep(0.55, 1.5, length((n - uLSpot.xy) / uLSpot.zw));
  vec3 o = lin * exp2(gain * P);
  if (uLK3.z != 0.0) o *= mix(vec3(1.0), vec3(1.0 + 0.06 * uLK3.z, 1.0, 1.0 - 0.06 * uLK3.z), clamp(lam, 0.0, 1.0) * P);
  // viền sáng: đèn sau lưng hắt lên mép người (tóc, vai) ở phía có đèn
  if (uLK.w > 0.0 && lxy > 0.02) {
    float rim = smoothstep(0.2, 0.75, 1.0 - N.z) * max(0.0, dot(normalize(N.xy + 1e-5), uLDir.xy / lxy));
    o *= 1.0 + uLK.w * rim * P * (1.0 + hair);
    o += uLK.w * rim * P * 0.04 * vec3(1.0, 0.95, 0.88);   // tóc rất tối vẫn có viền
  }
  vec3 H = normalize(uLDir + vec3(0.0, 0.0, 1.0));
  o += uLK.z * pow(max(0.0, dot(N, H)), 28.0) * skin * P * (1.0 - sh) * vec3(1.0, 0.96, 0.92);
  return o / (1.0 + max(o - 0.9, 0.0) * 0.6);   // nén nhẹ phần rất sáng – không cháy
}
// trang điểm (miền P3, Oklab): son, má hồng, mày, răng, lòng trắng mắt
vec3 beautyMakeup(vec2 fr, vec3 c);
vec3 curveRow(float row, float L, vec3 lab) {
  vec4 t = texture(uCurves, vec2(clamp(L, 0.0, 1.0) * (255.0 / 256.0) + 0.5 / 256.0, (row + 0.5) / 4.0));
  float g = t.g * 2.0;
  return vec3(t.r, lab.y * g + t.b / 10.0 - 0.05, lab.z * g + t.a / 10.0 - 0.05);
}
vec3 beautyMakeup(vec2 fr, vec3 c) {
  vec4 m1 = texture(uFaceM1, fr), m2 = texture(uFaceM2, fr);
  bool any = (uLipK > 0.0 && m1.g > 0.01) || (uBlushK > 0.0 && m1.b > 0.01) || (uBrow > 0.0 && m2.r > 0.01)
          || (uTeeth > 0.0 && m2.g > 0.01) || (uEyes > 0.0 && m2.b > 0.01);
  if (!any) return c;
  vec3 lab = toLab(eotf(c));
  if (uLipK > 0.0 && m1.g > 0.01) {
    float w = uLipK * m1.g;
    // giữ sáng tối của môi (nếp, bóng): chỉ dời độ sáng trung bình về màu son
    float hi = smoothstep(uLipL + 0.03, uLipL + 0.18, lab.x);
    float L = lab.x + (uLipLab.x - uLipL) * w * 0.55;
    L += uLipGloss > 0.0 ? uLipGloss * w * hi * 0.10 : uLipGloss * w * hi * 0.06;
    lab = vec3(L, mix(lab.yz, uLipLab.yz, w * 0.85));
  }
  if (uBlushK > 0.0 && m1.b > 0.01) {
    float w = uBlushK * m1.b * 0.42;
    lab.yz = mix(lab.yz, uBlushLab.yz, w); lab.x -= w * 0.025;
  }
  if (uBrow > 0.0 && m2.r > 0.01) {
    float w = uBrow * m2.r;
    lab.x *= 1.0 - 0.20 * w; lab.yz *= 1.0 + 0.12 * w;
  }
  if (uTeeth > 0.0 && m2.g > 0.01) {
    // chỉ phần sáng, không hồng (răng) – không đụng lưỡi, lợi, khe tối
    float w = uTeeth * m2.g * smoothstep(0.50, 0.62, lab.x) * (1.0 - smoothstep(0.035, 0.07, lab.y));
    lab.z *= 1.0 - 0.65 * w; lab.y *= 1.0 - 0.3 * w; lab.x += 0.05 * w * (1.0 - lab.x);
  }
  if (uEyes > 0.0 && m2.b > 0.01) {
    // lòng trắng: bớt đỏ / vàng, sáng hơn (chỉ phần sáng – không đụng mi, bóng mí)
    float w = uEyes * m2.b * smoothstep(0.32, 0.52, lab.x);
    lab.yz *= 1.0 - 0.8 * w; lab.x += 0.16 * w * (1.0 - lab.x);
  }
  return oetf(clamp(fromLab(lab), 0.0, 1.0));
}

void main() {
  outRegion = vec4(0.0, 0.0, 0.0, 1.0);
  outLight = vec4(0.5, 0.0, 0.0, 1.0);
  vec2 q = uOrigin + vUv * uSize;
  float cs = cos(uTheta), sn = sin(uTheta);
  vec2 p = vec2(cs * q.x + sn * q.y, -sn * q.x + cs * q.y) + uOriSize * 0.5;
  vec2 n = p / uOriSize;
  if (n.x < 0.0 || n.y < 0.0 || n.x > 1.0 || n.y > 1.0) { outColor = vec4(uBg, 1.0); return; }
  if (uFlip) n.x = 1.0 - n.x;
  for (int i = 0; i < 3; i++) { if (i < uK) n = vec2(n.y, 1.0 - n.x); }
  vec3 c = texture(uImage, n).rgb;
  vec2 fr = vec2(-1.0);
  if (uFace && vUv.x >= uSplit) {
    fr = (n - uFaceRect.xy) / uFaceRect.zw;
    if (fr.x > 0.0 && fr.y > 0.0 && fr.x < 1.0 && fr.y < 1.0) c = beautySkin(n, fr, c); else fr = vec2(-1.0);
  }
  if (uSrcSRGB) c = oetf(srgbToP3(eotf(c)));
  if (fr.x > 0.0) c = beautyMakeup(fr, c);
  // độ mờ của điểm này (0 = nét, 1 = mờ tối đa)
  float coc = 0.0;
  float zoneD = 0.0, zoneG = 0.0, zoneIn = 0.0;
  if (uFocusMode == 3) {
    // như ống kính: trong vùng nét thì nét; ra ngoài mờ tăng dần, tới hết dải chuyển thì mờ hẳn. Mỗi phía chỉnh riêng.
    float dd = texture(uDepth, n).r - uFocusDepth, ad = abs(dd);
    bool fr = dd > 0.0;
    float lim = fr ? uLensLim.x : uLensLim.y, ramp = max(fr ? uLensRamp.x : uLensRamp.y, 1e-3);
    zoneG = clamp((ad - lim) / ramp, 0.0, 1.0); zoneD = dd;
    zoneIn = 1.0 - smoothstep(lim, lim + 0.012, ad);
    coc = zoneG * (fr ? uDepthFB.x : uDepthFB.y);
  }
  if (vUv.x < uSplit) { outColor = vec4(c, 0.0); return; }
  if (uBase > 0.0) c = baseTone(c, uBase);
  if (uToneOn) c = oetf(clamp(localTone(n, eotf(c), uToneP > 0.0 ? texture(uMask, n).r : 0.0), 0.0, 1.0));
  if (uSoftOn > 0) {
    // trọng số da (theo ảnh vào, trước khi chỉnh màu) cho mịn da ở lượt 2
    vec3 lab0 = toLab(eotf(c));
    float C0 = length(lab0.yz), d0 = mod(atan(lab0.z, lab0.y) - 0.873 + 3.14159265, 6.2831853) - 3.14159265;
    float sw = uSoftOn == 2
      ? texture(uMask, n).r * exp(-((d0 / 0.9) * (d0 / 0.9)))
      : exp(-((d0 / 0.42) * (d0 / 0.42))) * smoothstep(0.015, 0.035, C0) * (1.0 - smoothstep(0.13, 0.19, C0));
    outLight.b = sw * smoothstep(0.18, 0.32, lab0.x) * (1.0 - smoothstep(0.94, 0.99, lab0.x));
  }

  // --- chỉnh cơ bản ---
  // giữ màu da: vùng có sắc da (tính trên ảnh vào) không bị đổi nhiệt độ / độ đậm
  if (uStudio) c = oetf(clamp(studioLight(n, eotf(c)), 0.0, 1.0));
  float guard = 0.0;
  if (uSkinGuard > 0.0 && (uTemp != 0.0 || uSaturation != 0.0)) {
    vec3 lab0 = toLab(eotf(c));
    float C0 = length(lab0.yz), h0 = atan(lab0.z, lab0.y);
    float d0 = mod(h0 - 0.873 + 3.14159265, 6.2831853) - 3.14159265;
    guard = uSkinGuard * exp(-((d0 / 0.40) * (d0 / 0.40))) * smoothstep(0.015, 0.035, C0) * (1.0 - smoothstep(0.12, 0.18, C0))
          * smoothstep(0.25, 0.40, lab0.x) * (1.0 - smoothstep(0.92, 0.98, lab0.x));
  }
  float tempK = uTemp * (1.0 - guard), satK = uSaturation * (1.0 - guard);
  vec3 lin = expo(eotf(c), uExposure);
  if (uFlash != 0.0) {
    float d = length((q - uFlashC) / uFlashR);
    float inner = 1.0 - smoothstep(0.15, 0.8, d), outer = smoothstep(0.35, 1.15, d);
    lin *= exp2(uFlash * (0.55 * inner - 1.0 * outer));
    lin = lin / (1.0 + max(lin - 0.85, 0.0) * 0.5);  // nén nhẹ phần rất sáng – trắng vẫn bật như flash, không cháy
  }
  vec3 wb = vec3(1.0 + 0.10 * tempK, 1.0, 1.0 - 0.10 * tempK);
  lin *= wb / luma(wb);
  c = oetf(lin);
  float L = luma(c);
  float Ln = L;
  Ln += uHighlights * 0.28 * smoothstep(0.45, 1.0, L) * (uHighlights > 0.0 ? (1.0 - L) * 2.0 : L);
  Ln += uShadows * 0.28 * (1.0 - smoothstep(0.0, 0.55, L)) * (uShadows > 0.0 ? 1.0 : L * 2.0);
  Ln = (Ln - 0.5) * (1.0 + uContrast) + 0.5;
  c *= clamp(Ln, 0.0, 1.2) / max(L, 1e-4);
  float L2 = luma(c);
  c = clamp(L2 + (c - L2) * (1.0 + satK), 0.0, 1.0);

  // --- bộ màu ---
  if (uHasLut && uIntensity > 0.0) {
    vec3 uvw = c * ((uLutSize - 1.0) / uLutSize) + 0.5 / uLutSize;
    vec3 lc = texture(uLut, uvw).rgb;
    if (uRegion) {
      // theo vùng: đường cong sáng/đậm/màu riêng cho da, quần áo, tóc, nền – trộn bằng mặt nạ AI
      vec4 m = texture(uMask, n);
      float wn = max(0.0, 1.0 - m.r - m.g - m.b);
      vec3 lab = toLab(eotf(lc));
      vec3 o = m.r * curveRow(0.0, lab.x, lab) + m.g * curveRow(1.0, lab.x, lab) + m.b * curveRow(2.0, lab.x, lab) + wn * curveRow(3.0, lab.x, lab);
      lc = oetf(clamp(fromLab(o), 0.0, 1.0));
      outRegion = vec4(m.rgb * uIntensity, m.a);
      if (uLightOn) { vec4 lt = texture(uLight, n); outLight = vec4(mix(0.5, lt.r, uIntensity), lt.g * uIntensity, 0.0, 1.0); }
    }
    c = mix(c, lc, uIntensity);
  }

  // --- tông da ---
  if (uSkinK > 0.0) {
    vec3 lab = toLab(eotf(c));
    float C = length(lab.yz), h = atan(lab.z, lab.y);
    float d = h - 0.873;                                   // khoảng cách tới sắc da chuẩn (~50°)
    d = mod(d + 3.14159265, 6.2831853) - 3.14159265;
    float wHue = uSkinAI ? exp(-((d / 0.70) * (d / 0.70))) : exp(-((d / 0.32) * (d / 0.32)));   // có AI thì rộng, không có thì hẹp (như GPUImage)
    float w = wHue * smoothstep(0.012, 0.03, C) * smoothstep(0.22, 0.38, lab.x) * (1.0 - smoothstep(0.93, 0.99, lab.x));
    if (uSkinAI) w *= texture(uMask, n).r; else w *= 1.0 - smoothstep(0.10, 0.16, C);   // không AI: bỏ màu quá rực (cam, gỗ)
    w *= uSkinK;
    if (w > 0.001) {
      float dt = uSkinT.x - h; dt = mod(dt + 3.14159265, 6.2831853) - 3.14159265;
      float h2 = h + dt * uSkinT.y * w;
      float C2 = C * (1.0 + (uSkinT.z - 1.0) * w);
      float L2 = lab.x + uSkinT.w * w * (1.0 - lab.x);
      c = oetf(clamp(fromLab(vec3(L2, C2 * cos(h2), C2 * sin(h2))), 0.0, 1.0));
    }
  }
  if (uStudio && (uLBg.y > 0.0 || uLBg.z > 0.0)) {
    float P = texture(uGeo, n).b;
    // mép người (tóc lơ thơ) tính nửa vào nền: không còn quầng màu nền cũ quanh tóc
    float bw = (1.0 - smoothstep(0.05, 0.9, P)) * uLBg.y;
    if (uLBg.x > 1.5) c = mix(c, vec3(0.965), bw);
    else if (uLBg.x > 0.5) c = oetf(eotf(c) * pow(1.0 - 0.996 * bw, 2.4));
    if (uLBg.z > 0.0) {
      float Lm = clamp((luma(c) - 0.5) * (1.0 + uLBg.w) + 0.5, 0.0, 1.0);
      c = mix(c, vec3(Lm), uLBg.z);
    }
  }
  if (uZone && uFocusMode == 3) {
    // sọc chéo cho vùng nét, phủ màu cho vùng trước/sau – chỉ để xem, không mờ
    // nhạt: vẫn thấy rõ ảnh bên dưới; vùng mờ càng mạnh màu càng đậm
    vec3 zc = zoneD > 0.0 ? vec3(0.92, 0.36, 0.62) : vec3(0.27, 0.45, 0.95);
    float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / 16.0));
    vec3 inF = mix(c, vec3(0.30, 0.90, 0.45), 0.14 + 0.16 * stripe);
    vec3 outF = mix(c, zc, 0.12 + 0.26 * zoneG);
    c = mix(outF, inF, zoneIn);
    coc = 0.0;
  }
  outColor = vec4(c, coc);
}`;

// Lượt phông: gom mẫu theo đĩa (xoắn ốc vàng) trong ánh sáng tuyến tính.
// - mỗi mẫu chỉ được tính nếu chính nó đủ mờ để "phủ" tới điểm này -> chủ thể nét không lem ra nền
// - điểm sáng được khuếch đại -> đốm bokeh tròn, sáng rõ như ống kính
const FRAGB = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uSrc;
uniform vec2 uTexel;
uniform float uRadius;   // bán kính mờ tối đa (pixel)
uniform float uBoost;    // khuếch đại đốm sáng
${COMMON}
const int N = 96;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 s0 = textureLod(uSrc, uv, 0.0);
  float r0 = s0.a * uRadius;
  if (r0 < 0.5) { outColor = s0; return; }
  // khoảng cách giữa các mẫu ~ r0*sqrt(pi/N) -> lấy mipmap tương ứng cho mượt, không lốm đốm
  float lod = max(0.0, log2(r0 * 1.8 / sqrt(float(N))));
  float rot = hash(gl_FragCoord.xy) * 6.2831853, jit = hash(gl_FragCoord.yx + 7.31);
  vec3 acc = vec3(0.0); float wsum = 0.0;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + jit) / float(N);
    float rr = sqrt(t) * r0, a = float(i) * 2.39996323 + rot;
    vec2 off = vec2(cos(a), sin(a)) * rr * uTexel;
    vec4 sm = textureLod(uSrc, uv + off, lod);
    float cover = smoothstep(rr - 1.5, rr + 1.5, sm.a * uRadius + 1.0);
    vec3 lin = eotf(sm.rgb);
    float L = dot(lin, vec3(0.2290, 0.6917, 0.0793));
    float w = cover * (1.0 + uBoost * pow(smoothstep(0.45, 1.0, L), 2.0));
    acc += lin * w; wsum += w;
  }
  vec3 lin0 = eotf(s0.rgb);
  acc += lin0 * 0.5; wsum += 0.5;
  outColor = vec4(oetf(acc / wsum), s0.a);
}`;

const FRAG2 = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uSharpen, uSplit, uClarity, uClarityLod, uSun, uSunLod;
uniform sampler2D uRegionTex;
uniform bool uRegionDetail;
uniform vec4 uDet1, uDet2;     // hệ số khối nhỏ / khối lớn cho (da, áo, tóc, nền)
uniform vec4 uSm;              // làm mịn giữ cạnh (da, áo, tóc, nền): bớt chi tiết biên độ nhỏ – nếp áo, lỗ chân lông
uniform sampler2D uLightTex;
uniform bool uLightOn;
uniform float uDetLod1, uDetLod2;
uniform float uSoft, uSoftLod1, uSoftLod2;   // mịn da (kết cấu): trọng số da ở uLightTex.b
uniform float uDet, uDetLod;                  // Icam: bớt độ gắt của cạnh (khử kiểu làm nét mạnh của máy), giữ kết cấu nhỏ
uniform float uGlow, uGlowLod1, uGlowLod2;   // toả sáng: vùng sáng loang nhẹ như kính lọc khuếch tán
uniform float uGrain, uGrainCell, uGrainSeed; // hạt phim: cỡ hạt theo điểm ảnh màn hình
float blurL(float lod, vec2 uv) {
  vec2 o = uTexel * exp2(lod); vec3 Yw = vec3(0.2290, 0.6917, 0.0793);
  return dot(textureLod(uTex, uv, lod).rgb, Yw) * 0.4
    + (dot(textureLod(uTex, uv + vec2(o.x, 0.0), lod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(o.x, 0.0), lod).rgb, Yw)
     + dot(textureLod(uTex, uv + vec2(0.0, o.y), lod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(0.0, o.y), lod).rgb, Yw)) * 0.15;
}
uniform bool uOutSRGB;
${COMMON}
vec3 p3ToSrgb(vec3 l) {
  return vec3(dot(vec3(1.224940, -0.224940, 0.0), l),
              dot(vec3(-0.042057, 1.042057, 0.0), l),
              dot(vec3(-0.019638, -0.078636, 1.098274), l));
}
${GRAIN}
void main() {
  vec2 uv = vec2(vUv.x, 1.0 - vUv.y); // texture trung gian lưu theo chiều GL
  vec4 c4 = textureLod(uTex, uv, 0.0);
  vec3 c = c4.rgb;
  float sharpZone = 1.0 - smoothstep(0.05, 0.5, c4.a);   // vùng đã làm mờ: không làm nét lại
  if (uRegionDetail && vUv.x >= uSplit) {
    vec4 rg = textureLod(uRegionTex, uv, 0.0);
    vec4 w = vec4(rg.rgb, max(0.0, 1.0 - rg.r - rg.g - rg.b));
    float G = rg.a;
    float L = dot(c, vec3(0.2290, 0.6917, 0.0793));
    float a1 = dot(w, uDet1) * (0.4 + 0.6 * G), a2 = dot(w, uDet2) * G;
    float d1 = L - blurL(uDetLod1, uv), d2 = L - blurL(uDetLod2, uv);
    float sm = dot(w, uSm) * G;
    a1 -= sm * exp(-(d1 * d1) / (0.035 * 0.035));
    a2 -= sm * 0.7 * exp(-(d2 * d2) / (0.0525 * 0.0525));
    float Ln = clamp(L + sharpZone * (a1 * d1 + a2 * d2), 0.0, 1.0);
    c = clamp(c * (Ln / max(L, 1e-4)), 0.0, 1.0);
    // đèn flash ảo: sau làm mịn để bóng đổ không bị xoá; nhân trong ánh sáng tuyến tính
    if (uLightOn) {
      vec4 lt = textureLod(uLightTex, uv, 0.0);
      vec3 lin = eotf(c) * exp2((lt.r - 0.5) * 8.0) + lt.g / 10.0 * vec3(1.0, 0.93, 0.85);
      c = oetf(clamp(lin, 0.0, 1.0));
    }
  }
  // Icam – kết cấu: máy Android làm nét/khử nhiễu mạnh (cạnh gắt, mảng phẳng bệt). So 18 cặp chụp cùng cảnh: chi tiết
  // 1–8 điểm ảnh (ở cạnh 1100) mạnh hơn máy ảnh thường ~15–20%. Cạnh biên độ lớn bớt 20%, dao động rất nhỏ (kết cấu) thêm 20%.
  if (uDet > 0.0 && vUv.x >= uSplit) {
    float L = dot(c, vec3(0.2290, 0.6917, 0.0793)), d = L - blurL(uDetLod, uv), ad = abs(d);
    float g = 0.2 * (1.0 - smoothstep(0.003, 0.015, ad)) - 0.2 * smoothstep(0.015, 0.06, ad);
    c = clamp(c + d * g * uDet, 0.0, 1.0);
  }
  // mịn da: bớt chi tiết biên độ nhỏ (lỗ chân lông, loang lổ) trên da, giữ cạnh lớn – không làm nhoè
  if (uSoft > 0.0 && vUv.x >= uSplit) {
    float sk = textureLod(uLightTex, uv, 0.0).b * uSoft;
    if (sk > 0.002) {
      float L = dot(c, vec3(0.2290, 0.6917, 0.0793));
      float d1 = L - blurL(uSoftLod1, uv), d2 = L - blurL(uSoftLod2, uv);
      float Ln = L - sk * (0.9 * d1 * exp(-(d1 * d1) / (0.045 * 0.045)) + 0.55 * d2 * exp(-(d2 * d2) / (0.06 * 0.06)));
      c = clamp(c * (clamp(Ln, 0.0, 1.0) / max(L, 1e-4)), 0.0, 1.0);
    }
  }
  // nắng: theo độ sáng TRUNG BÌNH VÙNG (bán kính lớn) – vùng vừa (mặt đất, cỏ, hoa) sáng lên + ấm nhẹ,
  // vùng rất sáng (trời) nén xuống cho mây có khối; chi tiết bên trong vùng giữ nguyên
  if (uSun != 0.0 && vUv.x >= uSplit) {
    vec2 o = uTexel * exp2(uSunLod);
    vec3 Yw = vec3(0.2290, 0.6917, 0.0793);
    float Lb = dot(textureLod(uTex, uv, uSunLod).rgb, Yw) * 0.4
      + (dot(textureLod(uTex, uv + vec2(o.x, 0.0), uSunLod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(o.x, 0.0), uSunLod).rgb, Yw)
       + dot(textureLod(uTex, uv + vec2(0.0, o.y), uSunLod).rgb, Yw) + dot(textureLod(uTex, uv - vec2(0.0, o.y), uSunLod).rgb, Yw)) * 0.15;
    float L = dot(c, Yw);
    float land = smoothstep(0.12, 0.35, Lb) * (1.0 - smoothstep(0.55, 0.75, Lb));
    float sky = smoothstep(0.62, 0.85, Lb);
    float Ln = clamp(L * (1.0 + uSun * (0.55 * land - 0.15 * sky)), 0.0, 1.0);
    c = clamp(c * (Ln / max(L, 1e-4)) * mix(vec3(1.0), vec3(1.02, 1.0, 0.97), max(uSun, 0.0) * land), 0.0, 1.0);
  }
  // độ trong: tương phản cục bộ, so với bản làm mờ (lấy từ mipmap, 5 điểm cho mượt)
  if (uClarity != 0.0 && vUv.x >= uSplit) {
    vec2 o = uTexel * exp2(uClarityLod);
    vec3 bl = textureLod(uTex, uv, uClarityLod).rgb * 0.4
      + (textureLod(uTex, uv + vec2(o.x, 0.0), uClarityLod).rgb + textureLod(uTex, uv - vec2(o.x, 0.0), uClarityLod).rgb
       + textureLod(uTex, uv + vec2(0.0, o.y), uClarityLod).rgb + textureLod(uTex, uv - vec2(0.0, o.y), uClarityLod).rgb) * 0.15;
    vec3 Yw = vec3(0.2290, 0.6917, 0.0793);
    float L = dot(c, Yw), d = L - dot(bl, Yw);
    // giữ vùng sáng: không đẩy phần đã sáng (mây) lên cháy trắng, chỉ đào sâu phần tối quanh nó -> mây nổi khối
    float hp = (d * uClarity > 0.0) ? 1.0 - 0.75 * smoothstep(0.55, 0.95, L) : 1.0;
    float Ln = clamp(L + sharpZone * uClarity * 1.6 * d * 4.0 * L * (1.0 - L) * hp, 0.0, 1.0);
    c = clamp(c * (Ln / max(L, 1e-4)), 0.0, 1.0);
  }
  if (uSharpen > 0.0 && vUv.x >= uSplit) {
    vec3 b = c * 4.0;
    b += (textureLod(uTex, uv + vec2(uTexel.x, 0.0), 0.0).rgb + textureLod(uTex, uv - vec2(uTexel.x, 0.0), 0.0).rgb
        + textureLod(uTex, uv + vec2(0.0, uTexel.y), 0.0).rgb + textureLod(uTex, uv - vec2(0.0, uTexel.y), 0.0).rgb) * 2.0;
    b += textureLod(uTex, uv + uTexel, 0.0).rgb + textureLod(uTex, uv - uTexel, 0.0).rgb
       + textureLod(uTex, uv + vec2(uTexel.x, -uTexel.y), 0.0).rgb + textureLod(uTex, uv + vec2(-uTexel.x, uTexel.y), 0.0).rgb;
    b /= 16.0;
    float d = dot(c - b, vec3(0.2290, 0.6917, 0.0793)); // chỉ làm nét độ sáng, không sinh viền màu
    c = clamp(c + sharpZone * uSharpen * d, 0.0, 1.0);
  }
  // toả sáng: phần sáng loang ra quanh nó (2 bán kính), tương phản dịu đi một chút – tính trong ánh sáng tuyến tính
  if (uGlow > 0.0 && vUv.x >= uSplit) {
    vec3 lin = eotf(c);
    vec3 b1 = eotf(textureLod(uTex, uv, uGlowLod1).rgb), b2 = eotf(textureLod(uTex, uv, uGlowLod2).rgb);
    vec3 Yw = vec3(0.2290, 0.6917, 0.0793);
    vec3 hl = b1 * smoothstep(0.35, 0.95, dot(b1, Yw)) * 0.45 + b2 * smoothstep(0.3, 0.9, dot(b2, Yw)) * 0.55;
    lin = mix(lin, lin * 0.9 + b2 * 0.1, uGlow * 0.6) + hl * uGlow * 0.55;
    lin = lin * (1.0 + 0.35 * uGlow) / (1.0 + 0.35 * uGlow * lin);   // vai mềm: 1 vẫn là 1, không cháy
    c = oetf(clamp(lin, 0.0, 1.0));
  }
  // hạt phim: nhiễu độ sáng, rõ nhất ở vùng trung tính; ảnh nhỏ hơn cỡ hạt thì hạt mịn lại (trung bình nhiều hạt)
  if (uGrain > 0.0 && vUv.x >= uSplit) {
    float L = dot(c, vec3(0.2290, 0.6917, 0.0793));
    float g = grainN(gl_FragCoord.xy + uGrainSeed * vec2(37.0, 91.0), uGrainCell);
    float amp = uGrain * 0.06 * (0.3 + 2.8 * L * (1.0 - L));
    c = clamp(c + g * amp, 0.0, 1.0);
  }
  if (uOutSRGB) c = oetf(p3ToSrgb(eotf(c)));
  outColor = vec4(c, 1.0);
}`;

export const DEFAULT_ADJUST = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, saturation: 0, temperature: 0, clarity: 0, sun: 0, flash: 0, sharpen: 0, soft: 0, glow: 0, grain: 0, base: 0, icamT: 0, icamC: 0 };

const FACE_TEX = ['m1', 'm2', 'm3', 'low', 'fill', 'ref'];   // mặt nạ khuôn mặt (js/ai/face.js) → ô texture 6..11
const FACE_UNI = ['uFaceM1', 'uFaceM2', 'uFaceM3', 'uFaceLow', 'uFaceFill', 'uFaceRef'];
export class Renderer {
  constructor(canvas, { displayP3 = false, preserve = false } = {}) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: preserve });
    if (!gl) throw Object.assign(new Error('Thiết bị không hỗ trợ WebGL2'), { kind: 'nogl' });
    this.gl = gl;
    this.canvas = canvas;
    this.p3Output = false;
    if (displayP3 && 'drawingBufferColorSpace' in gl) {
      try { gl.drawingBufferColorSpace = 'display-p3'; this.p3Output = gl.drawingBufferColorSpace === 'display-p3'; } catch { /* bỏ qua */ }
    }
    this.maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    this.p1 = this.#program(FRAG1, ['uImage', 'uLut', 'uLutSize', 'uIntensity', 'uHasLut', 'uSrcSRGB', 'uOrigin', 'uSize', 'uOriSize', 'uTheta', 'uK', 'uFlip', 'uBg',
      'uExposure', 'uBase', 'uContrast', 'uHighlights', 'uShadows', 'uSaturation', 'uTemp', 'uSplit', 'uFlash', 'uFlashC', 'uFlashR',
      'uFocusMode', 'uDepth', 'uFocusDepth', 'uLensLim', 'uLensRamp', 'uDepthFB', 'uZone', 'uMask', 'uCurves', 'uRegion', 'uLight', 'uLightOn', 'uSkinK', 'uSkinT', 'uSkinAI', 'uSkinGuard', 'uSoftOn', 'uToneOn', 'uTone', 'uToneN', 'uToneK', 'uToneP', 'uToneC', 'uToneM',
      'uFace', 'uFaceRect', 'uFaceM1', 'uFaceM2', 'uFaceM3', 'uFaceLow', 'uFaceFill', 'uFaceRef', 'uImgAsp', 'uSmallR', 'uSmooth', 'uUnder', 'uBrow', 'uTeeth', 'uEyes',
      'uLipK', 'uLipGloss', 'uLipL', 'uBlushK', 'uLipLab', 'uBlushLab', 'uSpotT', 'uBeard', 'uSpotN', 'uSpot',
      'uStudio', 'uGeo', 'uGeo2', 'uLDir', 'uLK', 'uLK2', 'uLK3', 'uLSpot', 'uLBg', 'uHeadN', 'uHead', 'uHeadA', 'uAsp']);
    this.pb = this.#program(FRAGB, ['uSrc', 'uTexel', 'uRadius', 'uBoost']);
    this.depthTex = null;
    this.p2 = this.#program(FRAG2, ['uTex', 'uTexel', 'uSharpen', 'uOutSRGB', 'uSplit', 'uClarity', 'uClarityLod', 'uSun', 'uSunLod',
      'uRegionTex', 'uRegionDetail', 'uDet1', 'uDet2', 'uDetLod1', 'uDetLod2', 'uSm', 'uLightTex', 'uLightOn',
      'uSoft', 'uSoftLod1', 'uSoftLod2', 'uDet', 'uDetLod', 'uGlow', 'uGlowLod1', 'uGlowLod2', 'uGrain', 'uGrainCell', 'uGrainSeed']);
    this.maskTex = null; this.curves = new Map();
    this.#quad();
    this.imageTex = null;
    this.luts = new Map();
    this.fbo = null; this.fboTex = null; this.fboW = 0; this.fboH = 0;
    this.fbo2 = null; this.fboTex2 = null;
  }

  /** Trọng số vùng (RGBA8: da, áo, tóc, chặn-viền), cùng hướng ảnh gốc. null để xoá. */
  setMask(data, w, h) {
    const gl = this.gl;
    if (this.maskTex) { gl.deleteTexture(this.maskTex); this.maskTex = null; }
    if (!data) return;
    this.maskTex = gl.createTexture();
    this.#tex2d(this.maskTex, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  /** Mặt nạ làm đẹp khuôn mặt (js/ai/face.js analyze()). null để xoá. */
  setFace(face) {
    const gl = this.gl;
    for (const t of this.faceTex || []) gl.deleteTexture(t);
    this.faceTex = null; this.face = null;
    if (!face) return;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.faceTex = FACE_TEX.map((k) => face[k]).map((d) => {
      const t = gl.createTexture();
      this.#tex2d(t, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, face.mw, face.mh, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
      return t;
    });
    this.face = face;
  }

  /** Khối 3D cho ánh sáng studio (js/ai/studio.js geometry(): g1, g2 RGBA8 w×h). null để xoá. */
  setStudio(geo) {
    const gl = this.gl;
    for (const t of this.geoTex || []) gl.deleteTexture(t);
    this.geoTex = null;
    if (!geo) return;
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.geoTex = [geo.g1, geo.g2].map((d) => {
      const t = gl.createTexture();
      this.#tex2d(t, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, geo.w, geo.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d);
      return t;
    });
  }

  /** Bản đồ ánh sáng flash ảo (RGBA8, cùng hướng ảnh gốc, js/ai/light.js). null để xoá. */
  setLight(data, w, h) {
    const gl = this.gl;
    if (this.lightTex) { gl.deleteTexture(this.lightTex); this.lightTex = null; }
    if (!data) return;
    this.lightTex = gl.createTexture();
    this.#tex2d(this.lightTex, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }

  /** Đường cong vùng (ảnh 256×4 RGBA). */
  addCurves(id, rgba) {
    const gl = this.gl, t = gl.createTexture();
    this.#tex2d(t, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 256, 4, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
    this.curves.set(id, t);
  }

  /** Icam: lưới độ sáng (RGBA8, R = (log2 Y + 14) / 16, w×h ô, cùng hướng ảnh gốc – js/icam.js toneGrid). null để xoá. */
  setTone(grid) {
    const gl = this.gl;
    if (this.toneTex) { gl.deleteTexture(this.toneTex); this.toneTex = null; }
    this.toneGrid = grid || null;
    if (!grid) return;
    this.toneTex = gl.createTexture();
    this.#tex2d(this.toneTex, gl.NEAREST);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, grid.w, grid.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, grid.data);
  }

  /** Bản đồ độ sâu (Uint8 1 kênh, w×h, cùng hướng ảnh gốc). null để xoá. */
  setDepth(data, w, h) {
    const gl = this.gl;
    if (this.depthTex) { gl.deleteTexture(this.depthTex); this.depthTex = null; }
    if (!data) return;
    this.depthTex = gl.createTexture();
    this.#tex2d(this.depthTex, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  }

  #shader(type, src) {
    const gl = this.gl, s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Object.assign(new Error(gl.getShaderInfoLog(s) || 'shader'), { kind: gl.isContextLost() ? 'lost' : 'shader' });
    return s;
  }

  #program(frag, names) {
    const gl = this.gl, p = gl.createProgram();
    gl.attachShader(p, this.#shader(gl.VERTEX_SHADER, VERT));
    gl.attachShader(p, this.#shader(gl.FRAGMENT_SHADER, frag));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Object.assign(new Error(gl.getProgramInfoLog(p) || 'link'), { kind: gl.isContextLost() ? 'lost' : 'shader' });
    const u = {};
    for (const n of names) u[n] = gl.getUniformLocation(p, n);
    return { p, u };
  }

  #quad() {
    const gl = this.gl;
    this.vao = gl.createVertexArray(); gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  }

  #tex2d(t, filter) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Nạp ảnh (ImageBitmap đã giải mã KHÔNG chuyển màu). */
  setImage(bitmap, srcIsSRGB, { mipmap = false } = {}) {
    const gl = this.gl;
    if (this.imageTex) gl.deleteTexture(this.imageTex);
    this.frameW = this.frameH = 0;
    this.imageTex = gl.createTexture();
    this.#tex2d(this.imageTex, gl.LINEAR);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    this.imgW = bitmap.width; this.imgH = bitmap.height;
    if (mipmap) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    }
    this.srcIsSRGB = srcIsSRGB;
  }

  /** Nạp khung hình video / camera mới vào texture sẵn có (không tạo lại texture mỗi khung). */
  setFrame(source, srcIsSRGB = true) {
    const gl = this.gl, w = source.videoWidth || source.width, h = source.videoHeight || source.height;
    if (!this.imageTex || this.frameW !== w || this.frameH !== h) { this.setImage(source, srcIsSRGB); this.frameW = w; this.frameH = h; return; }
    gl.bindTexture(gl.TEXTURE_2D, this.imageTex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    this.srcIsSRGB = srcIsSRGB;
  }

  /** LUT từ ảnh dải (n*n × n): lát b = Blue, x trong lát = Red, y = Green. */
  addLut(id, rgba, n) {
    const gl = this.gl, W = n * n;
    const data = new Uint8Array(n * n * n * 3);
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
      const s = (g * W + b * n + r) * 4, d = ((b * n + g) * n + r) * 3;
      data[d] = rgba[s]; data[d + 1] = rgba[s + 1]; data[d + 2] = rgba[s + 2];
    }
    const old = this.luts.get(id); if (old) gl.deleteTexture(old.tex);
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, n, n, n, 0, gl.RGB, gl.UNSIGNED_BYTE, data);
    for (const p of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, p, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    this.luts.set(id, { tex: t, size: n });
  }

  #makeTarget(w, h) {
    const gl = this.gl;
    const tex = gl.createTexture();
    this.#tex2d(tex, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1 + Math.floor(Math.log2(Math.max(w, h))), gl.RGBA8, w, h);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return [fbo, tex];
  }

  #ensureFbo(w, h) {
    const gl = this.gl;
    if (this.fbo && this.fboW === w && this.fboH === h) return;
    for (const t of [this.fboTex, this.fboTex2, this.regionTex, this.lightFboTex]) if (t) gl.deleteTexture(t);
    for (const f of [this.fbo, this.fbo2]) if (f) gl.deleteFramebuffer(f);
    [this.fbo, this.fboTex] = this.#makeTarget(w, h);
    this.regionTex = gl.createTexture();
    this.#tex2d(this.regionTex, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, this.regionTex, 0);
    this.lightFboTex = gl.createTexture();
    this.#tex2d(this.lightFboTex, gl.LINEAR);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, this.lightFboTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    [this.fbo2, this.fboTex2] = this.#makeTarget(w, h);
    this.fboW = w; this.fboH = h;
  }

  /**
   * @param {object} o
   * @param {string|null} o.lutId
   * @param {number} o.intensity 0..1
   * @param {object} o.adjust giá trị -100..100 (làm nét 0..100)
   * @param {{origin:number[],size:number[],ori:number[],theta:number,k:number,flip:boolean}} o.view vùng cần vẽ
   * @param {boolean} [o.outSRGB]
   * @param {number[]} [o.bg] màu nền ngoài ảnh (P3, 0..1)
   */
  /**
   * focus (phông, ống kính AI): { mode: 'depth', amount 0..100, depth 0..1 (điểm nét), lim, ramp, front, back, zone }
   */
  /** region: { curvesId, det1: [da,áo,tóc,nền], det2: [...] } – chỉ có tác dụng khi đã setMask() */
  /** skin: { k 0..1, h (rad), hk, c, l, ai } – tông da */
  /**
   * studio (ánh sáng): { dir [x, y, z], k [4], k2 [4], k3 [4], spot [4], bg [4], heads [{cx, cy, rx, ry, a}] } – xem uniform uLK*
   */
  render({ lutId = null, intensity = 1, adjust = DEFAULT_ADJUST, view, outSRGB, bg = [0, 0, 0], split = -1, focus = null, flashArea = null, region = null, skin = null, skinGuard = 0, beauty = null, studio = null, softAI = false, seed = 0, tone = null }) {
    const gl = this.gl;
    if (!this.imageTex || !view) return;
    const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight;
    this.#ensureFbo(w, h);
    gl.bindVertexArray(this.vao);

    // lượt 1
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, w, h);
    const { p, u } = this.p1;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.imageTex); gl.uniform1i(u.uImage, 0);
    const lut = lutId ? this.luts.get(lutId) : null;
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_3D, lut ? lut.tex : null); gl.uniform1i(u.uLut, 1);
    gl.uniform1f(u.uLutSize, lut ? lut.size : 2);
    gl.uniform1i(u.uHasLut, lut ? 1 : 0);
    gl.uniform1f(u.uIntensity, intensity);
    gl.uniform1i(u.uSrcSRGB, this.srcIsSRGB ? 1 : 0);
    gl.uniform2f(u.uOrigin, view.origin[0], view.origin[1]);
    gl.uniform2f(u.uSize, view.size[0], view.size[1]);
    gl.uniform2f(u.uOriSize, view.ori[0], view.ori[1]);
    gl.uniform1f(u.uTheta, view.theta);
    gl.uniform1i(u.uK, view.k);
    gl.uniform1i(u.uFlip, view.flip ? 1 : 0);
    gl.uniform3f(u.uBg, bg[0], bg[1], bg[2]);
    gl.uniform1f(u.uExposure, adjust.exposure / 100 * 2);       // ±2 stop
    gl.uniform1f(u.uBase, (adjust.base || 0) / 100);
    gl.uniform1f(u.uContrast, adjust.contrast / 100 * 0.5);
    gl.uniform1f(u.uHighlights, adjust.highlights / 100);
    gl.uniform1f(u.uShadows, adjust.shadows / 100);
    gl.uniform1f(u.uSaturation, adjust.saturation / 100);
    gl.uniform1f(u.uTemp, adjust.temperature / 100);
    gl.uniform1f(u.uSplit, split);
    gl.uniform1f(u.uFlash, (adjust.flash || 0) / 100);
    const fc = flashArea || { cx: 0, cy: 0, w: view.size[0], h: view.size[1] };
    gl.uniform2f(u.uFlashC, fc.cx, fc.cy); gl.uniform2f(u.uFlashR, fc.w / 2, fc.h / 2);
    const useDepth = focus?.mode === 'depth' && !!this.depthTex;
    const zone = !!(useDepth && focus.zone);
    const on = useDepth && (focus.amount > 0 || zone);
    gl.uniform1i(u.uFocusMode, on ? 3 : 0);
    gl.uniform1i(u.uZone, zone ? 1 : 0);
    if (on) {
      gl.uniform1f(u.uFocusDepth, focus.depth ?? 0.5);
      const lim = focus.lim || [0.05, 0.05], ramp = focus.ramp || [0.25, 0.25];
      gl.uniform2f(u.uLensLim, lim[0], lim[1]); gl.uniform2f(u.uLensRamp, ramp[0], ramp[1]);
      gl.uniform2f(u.uDepthFB, focus.front ?? 1, focus.back ?? 1);
    }
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, useDepth ? this.depthTex : null); gl.uniform1i(u.uDepth, 2);
    const regionOn = !!(region && lut && this.maskTex && this.curves.get(region.curvesId));
    gl.uniform1i(u.uRegion, regionOn ? 1 : 0);
    const skinAI = !!(skin && skin.ai && this.maskTex);
    const soft = Math.max(0, (adjust.soft || 0) / 100), softM = soft > 0 && softAI && !!this.maskTex;
    gl.uniform1i(u.uSoftOn, soft > 0 ? (softM ? 2 : 1) : 0);
    // Icam: tone = { k 0..1, key (stop), comp, people (stop), wb 0..1, vib, cast [u, v] } – cần setTone() cho ảnh này
    const toneOn = !!(tone && this.toneTex && tone.k > 0), toneP = toneOn && tone.people > 0 && !!this.maskTex;
    gl.uniform1i(u.uToneOn, toneOn ? 1 : 0);
    if (toneOn) {
      const g = this.toneGrid;
      gl.uniform2f(u.uToneN, g.w, g.h);
      gl.uniform4f(u.uToneK, tone.k, tone.key ?? 0, tone.comp ?? 0.3, g.key);
      gl.uniform1f(u.uToneP, toneP ? tone.people : 0);
      const cs = tone.cast || [0.0069, -0.0172];
      gl.uniform4f(u.uToneC, tone.wb ?? 0, tone.vib ?? 1, cs[0], cs[1]);
      gl.uniform1f(u.uToneM, tone.mode || 0);
    } else gl.uniform1f(u.uToneP, 0);
    gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D, toneOn ? this.toneTex : null); gl.uniform1i(u.uTone, 14);
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, regionOn || skinAI || softM || toneP ? this.maskTex : null); gl.uniform1i(u.uMask, 3);
    gl.uniform1f(u.uSkinK, skin ? skin.k : 0);
    gl.uniform1f(u.uSkinGuard, skinGuard);
    gl.uniform1i(u.uSkinAI, skinAI ? 1 : 0);
    if (skin) gl.uniform4f(u.uSkinT, skin.h, skin.hk, skin.c, skin.l);
    gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, regionOn ? this.curves.get(region.curvesId) : null); gl.uniform1i(u.uCurves, 4);
    const lightOn = regionOn && !!this.lightTex && region.light !== false;
    gl.uniform1i(u.uLightOn, lightOn ? 1 : 0);
    gl.activeTexture(gl.TEXTURE5); gl.bindTexture(gl.TEXTURE_2D, lightOn ? this.lightTex : null); gl.uniform1i(u.uLight, 5);
    this.#beautyUniforms(u, beauty);
    this.#studioUniforms(u, studio);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    let srcTex = this.fboTex;
    if (on && !zone && focus.amount > 0) {   // lượt phông
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.fboTex);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo2);
      gl.useProgram(this.pb.p);
      gl.uniform1i(this.pb.u.uSrc, 0);
      gl.uniform2f(this.pb.u.uTexel, 1 / w, 1 / h);
      // bán kính tối đa = 4% cạnh ngắn của ảnh (theo nội dung, không theo khung hiển thị)
      const rF = focus.amount / 100 * 0.04 * Math.min(view.ori[0], view.ori[1]);
      gl.uniform1f(this.pb.u.uRadius, rF * w / view.size[0]);
      gl.uniform1f(this.pb.u.uBoost, 6.0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      srcTex = this.fboTex2;
    }

    // lượt 2
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    gl.useProgram(this.p2.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, srcTex); gl.uniform1i(this.p2.u.uTex, 0);
    const clarity = (adjust.clarity || 0) / 100;
    const sun = (adjust.sun || 0) / 100;
    const glow = Math.max(0, (adjust.glow || 0) / 100), grain = Math.max(0, (adjust.grain || 0) / 100);
    const det = tone && this.toneTex && tone.k > 0 && !tone.mode ? Math.min(1, tone.k) : 0;
    if (clarity !== 0 || sun !== 0 || glow > 0 || soft > 0 || det > 0) gl.generateMipmap(gl.TEXTURE_2D);
    {
      // bán kính theo cạnh của ẢNH đang thấy (không theo khung) -> xem trước và ảnh xuất trông như nhau
      const L = Math.log2, H = Math.max(w, h), S = Math.min(w, h);
      gl.uniform1f(this.p2.u.uSoft, soft);
      gl.uniform1f(this.p2.u.uDet, det);
      gl.uniform1f(this.p2.u.uDetLod, Math.max(0, L(4 / 1100 * H * 1.5)));
      gl.uniform1f(this.p2.u.uSoftLod1, Math.max(0, L(0.0035 * H * 1.5)));
      gl.uniform1f(this.p2.u.uSoftLod2, Math.max(0, L(0.011 * H * 1.5)));
      gl.uniform1f(this.p2.u.uGlow, glow);
      gl.uniform1f(this.p2.u.uGlowLod1, Math.max(0, L(0.012 * S * 1.5)));
      gl.uniform1f(this.p2.u.uGlowLod2, Math.max(0, L(0.035 * S * 1.5)));
      gl.uniform1f(this.p2.u.uGrain, grain);
      // cỡ hạt ~ 1/1100 cạnh ngắn của ảnh gốc (tối thiểu 1.2 điểm ảnh gốc), đổi sang điểm ảnh đang vẽ
      const ori = Math.min(view.ori[0], view.ori[1]), pxPer = w / view.size[0];
      gl.uniform1f(this.p2.u.uGrainCell, Math.max(1.2, ori / 1100) * pxPer);
      gl.uniform1f(this.p2.u.uGrainSeed, seed % 97);
    }
    gl.uniform1f(this.p2.u.uSun, sun);
    gl.uniform1f(this.p2.u.uSunLod, Math.max(0, Math.log2(0.08 * Math.min(w, h) * 1.5))); // ~8% cạnh ngắn
    // bán kính làm mờ ~2% cạnh ngắn -> cùng cảm giác ở ảnh xem trước và ảnh xuất
    const sigma = 0.02 * Math.min(w, h);
    gl.uniform1f(this.p2.u.uClarity, clarity);
    gl.uniform1f(this.p2.u.uClarityLod, Math.max(0, Math.log2(sigma * 1.5)));
    gl.uniform2f(this.p2.u.uTexel, 1 / w, 1 / h);
    gl.uniform1f(this.p2.u.uSharpen, adjust.sharpen / 100 * 1.6);
    gl.uniform1i(this.p2.u.uOutSRGB, (outSRGB ?? !this.p3Output) ? 1 : 0);
    gl.uniform1f(this.p2.u.uSplit, split);
    gl.uniform1i(this.p2.u.uRegionDetail, regionOn ? 1 : 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, this.regionTex); gl.uniform1i(this.p2.u.uRegionTex, 1);
    gl.uniform1i(this.p2.u.uLightOn, lightOn ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.lightFboTex); gl.uniform1i(this.p2.u.uLightTex, 2);
    if (regionOn) {
      gl.activeTexture(gl.TEXTURE0); gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform4fv(this.p2.u.uDet1, region.det1); gl.uniform4fv(this.p2.u.uDet2, region.det2);
      gl.uniform4fv(this.p2.u.uSm, region.smooth || [0, 0, 0, 0]);
      const H = Math.max(w, h);   // bán kính 0.4% và 1.2% cạnh dài
      gl.uniform1f(this.p2.u.uDetLod1, Math.max(0, Math.log2(0.004 * H * 1.5)));
      gl.uniform1f(this.p2.u.uDetLod2, Math.max(0, Math.log2(0.012 * H * 1.5)));
    }
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /**
   * beauty: { smooth, under, beard, brow, teeth, eyes (0..1), spotT (ngưỡng điểm mụn, 0 = tắt),
   *   lip: {k, lab, gloss}, blush: {k, lab}, spots: [{x, y, r, keep}] (chạm vá / chạm giữ lại) }
   */
  /** ánh sáng studio */
  #studioUniforms(u, studio) {
    const gl = this.gl, W = this.imgW || 1, H = this.imgH || 1;
    gl.uniform1f(u.uAsp, H / W);
    const on = !!(studio && this.geoTex);
    gl.uniform1i(u.uStudio, on ? 1 : 0);
    gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D, on ? this.geoTex[0] : null); gl.uniform1i(u.uGeo, 12);
    gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D, on ? this.geoTex[1] : null); gl.uniform1i(u.uGeo2, 13);
    if (!on) return;
    gl.uniform3fv(u.uLDir, studio.dir);
    gl.uniform4fv(u.uLK, studio.k); gl.uniform4fv(u.uLK2, studio.k2); gl.uniform4fv(u.uLK3, studio.k3);
    gl.uniform4fv(u.uLSpot, studio.spot); gl.uniform4fv(u.uLBg, studio.bg);
    const hs = (studio.heads || []).slice(0, 4);
    gl.uniform1i(u.uHeadN, hs.length);
    if (hs.length) {
      gl.uniform4fv(u.uHead, hs.flatMap((e) => [e.cx, e.cy, e.rx, e.ry]));
      gl.uniform1fv(u.uHeadA, hs.map((e) => e.a));
    }
  }

  #beautyUniforms(u, b) {
    const gl = this.gl, f = this.face, on = !!(b && f);
    gl.uniform1i(u.uFace, on ? 1 : 0);
    const T = this.faceTex || [];
    FACE_TEX.forEach((name, i) => {
      gl.activeTexture(gl.TEXTURE6 + i); gl.bindTexture(gl.TEXTURE_2D, on ? T[i] : null);
      gl.uniform1i(u[FACE_UNI[i]], 6 + i);
    });
    if (!on) return;
    gl.uniform4f(u.uFaceRect, f.rect.x, f.rect.y, f.rect.w, f.rect.h);
    gl.uniform1f(u.uImgAsp, f.H / f.W);
    const r = 0.0045 * f.fw;
    gl.uniform2f(u.uSmallR, r, r * f.W / f.H);
    gl.uniform1f(u.uSmooth, (b.smooth || 0) * 0.9);
    gl.uniform1f(u.uUnder, b.under || 0); gl.uniform1f(u.uBrow, b.brow || 0);
    gl.uniform1f(u.uSpotT, b.spotT || 0); gl.uniform1f(u.uBeard, b.beard || 0);
    gl.uniform1f(u.uTeeth, b.teeth || 0); gl.uniform1f(u.uEyes, b.eyes || 0);
    const lip = b.lip || { k: 0, lab: [0.6, 0.1, 0.03], gloss: 0 }, bl = b.blush || { k: 0, lab: [0.7, 0.08, 0.02] };
    gl.uniform1f(u.uLipK, lip.k); gl.uniform1f(u.uLipGloss, lip.gloss || 0); gl.uniform1f(u.uLipL, f.lipL);
    gl.uniform3f(u.uLipLab, ...lip.lab); gl.uniform1f(u.uBlushK, bl.k); gl.uniform3f(u.uBlushLab, ...bl.lab);
    const sp = (b.spots || []).slice(0, 48), A = new Float32Array(192);
    sp.forEach((s, i) => A.set([s.x, s.y, s.r, s.keep ? 2 : 1], i * 4));
    gl.uniform1i(u.uSpotN, sp.length);
    gl.uniform4fv(u.uSpot, A);
  }

  resize(w, h) {
    if (this.canvas.width !== w) this.canvas.width = w;
    if (this.canvas.height !== h) this.canvas.height = h;
  }
}
