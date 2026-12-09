package io.github.thecafe33.stl;

import android.Manifest;
import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Matrix;
import android.graphics.SurfaceTexture;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.opengl.GLES11Ext;
import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.os.Build;
import android.util.Base64;
import android.util.Range;
import android.util.Rational;
import android.util.Size;
import android.util.SizeF;
import android.view.Surface;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebView;
import androidx.annotation.NonNull;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ExposureState;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.SurfaceOrientedMeteringPointFactory;
import androidx.camera.core.SurfaceRequest;
import androidx.camera.core.ZoomState;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.core.content.ContextCompat;
import androidx.lifecycle.LifecycleOwner;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Camera thuần Android cho STL (CameraX).
 *
 * Khung xem: vẽ bằng OpenGL ES trên một GLSurfaceView nằm SAU WebView (WebView trong suốt chỗ khung ảnh),
 * nên giao diện camera của phần web vẫn nằm trên. Màu (bộ màu + sáng + nhiệt độ + độ đậm...) do phần web "nướng"
 * Màu khung xem tính y hệt bộ vẽ của bản web (js/gl.js): chỉnh cơ bản (sáng, tông, màu, nhiệt độ, giữ màu da) chạy bằng
 * shader với vài thông số gửi xuống mỗi lần kéo – đổi ngay trong khung hình kế tiếp; bảng màu của bộ màu chỉ gửi một lần khi đổi.
 * Chụp: ImageCapture lấy ảnh đủ độ phân giải, ghi ra file tạm; phần web đọc về và xử lý giống hệt bản web.
 * Khung hình nhỏ (đo sáng tự động, AI so dáng) lấy từ ImageAnalysis khi phần web cần.
 */
@CapacitorPlugin(name = "StlCamera", permissions = { @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }) })
public class StlCameraPlugin extends Plugin {

    private ProcessCameraProvider provider;
    private Camera camera;
    private Preview preview;
    private ImageCapture capture;
    private ImageAnalysis analysis;
    private ExecutorService worker;
    private boolean front = false;

    private GLSurfaceView glView;
    private CamRenderer renderer;
    private SurfaceRequest pendingRequest;

    // khung hình nhỏ mới nhất cho phần web (đã xoay đứng)
    private final Object frameLock = new Object();
    private Bitmap latest;
    private volatile long wantFramesUntil = 0;
    private long lastFrameAt = 0;

    // ---------- mở / đóng ----------

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "camPerm");
            return;
        }
        doStart(call);
    }

    @PermissionCallback
    private void camPerm(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) doStart(call);
        else call.reject("Chưa cho phép dùng camera", "denied");
    }

    private void doStart(PluginCall call) {
        front = "user".equals(call.getString("facing", "environment"));
        getActivity()
            .runOnUiThread(() -> {
                try {
                    ensureView();
                    ListenableFuture<ProcessCameraProvider> f = ProcessCameraProvider.getInstance(getContext());
                    f.addListener(
                        () -> {
                            try {
                                provider = f.get();
                                bind();
                                call.resolve(state());
                            } catch (Exception e) {
                                call.reject("Không mở được camera: " + e.getMessage());
                            }
                        },
                        ContextCompat.getMainExecutor(getContext())
                    );
                } catch (Exception e) {
                    call.reject("Không mở được camera: " + e.getMessage());
                }
            });
    }

    private int displayRotation() {
        WebView wv = getBridge().getWebView();
        return wv.getDisplay() != null ? wv.getDisplay().getRotation() : Surface.ROTATION_0;
    }

    private void bind() {
        provider.unbindAll();
        int rot = displayRotation();
        ResolutionSelector ratio43 = new ResolutionSelector.Builder()
            .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .build();
        preview = new Preview.Builder().setResolutionSelector(ratio43).setTargetRotation(rot).build();
        capture = new ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .setJpegQuality(95)
            .setResolutionSelector(ratio43)
            .setTargetRotation(rot)
            .build();
        analysis = new ImageAnalysis.Builder()
            .setResolutionSelector(
                new ResolutionSelector.Builder()
                    .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                    .setResolutionStrategy(
                        new ResolutionStrategy(new Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER)
                    )
                    .build()
            )
            .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
            .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
            .setTargetRotation(rot)
            .build();
        if (worker == null) worker = Executors.newSingleThreadExecutor();
        analysis.setAnalyzer(worker, this::analyze);
        preview.setSurfaceProvider(ContextCompat.getMainExecutor(getContext()), this::onSurfaceRequest);
        CameraSelector sel = front ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
        try {
            camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture, analysis);
        } catch (Exception e) {
            // máy yếu không chạy được 3 luồng cùng lúc: bỏ luồng phân tích (mất đo sáng tự động / AI so dáng)
            provider.unbindAll();
            analysis = null;
            camera = provider.bindToLifecycle((LifecycleOwner) getActivity(), sel, preview, capture);
        }
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getActivity()
            .runOnUiThread(() -> {
                if (provider != null) provider.unbindAll();
                camera = null;
                preview = null;
                capture = null;
                analysis = null;
                removeView();
                synchronized (frameLock) {
                    latest = null;
                }
                call.resolve();
            });
    }

    private JSObject state() {
        JSObject r = new JSObject();
        if (camera == null) return r;
        ZoomState z = camera.getCameraInfo().getZoomState().getValue();
        if (z != null) {
            r.put("zoomMin", z.getMinZoomRatio());
            r.put("zoomMax", z.getMaxZoomRatio());
            r.put("zoom", z.getZoomRatio());
        }
        ExposureState ex = camera.getCameraInfo().getExposureState();
        if (ex.isExposureCompensationSupported()) {
            Range<Integer> rg = ex.getExposureCompensationRange();
            Rational st = ex.getExposureCompensationStep();
            double step = st.doubleValue();
            r.put("evMin", rg.getLower() * step);
            r.put("evMax", rg.getUpper() * step);
            r.put("evStep", step);
        }
        r.put("torch", camera.getCameraInfo().hasFlashUnit());
        r.put("analysis", analysis != null);
        return r;
    }

    // ---------- khung xem: GLSurfaceView sau WebView ----------

    private void ensureView() {
        if (glView != null) return;
        WebView wv = getBridge().getWebView();
        ViewGroup parent = (ViewGroup) wv.getParent();
        glView = new GLSurfaceView(getContext());
        glView.setEGLContextClientVersion(2);
        glView.setPreserveEGLContextOnPause(true);
        renderer = new CamRenderer();
        glView.setRenderer(renderer);
        glView.setRenderMode(GLSurfaceView.RENDERMODE_WHEN_DIRTY);
        parent.addView(glView, 0, new ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        wv.setBackgroundColor(Color.TRANSPARENT);
    }

    private void removeView() {
        if (glView == null) return;
        final GLSurfaceView v = glView;
        final CamRenderer r = renderer;
        v.queueEvent(r::release);
        ((ViewGroup) v.getParent()).removeView(v);
        glView = null;
        renderer = null;
        pendingRequest = null;
        getBridge().getWebView().setBackgroundColor(Color.parseColor("#0d0d0e"));
    }

    @Override
    protected void handleOnPause() {
        super.handleOnPause();
        if (glView != null) glView.onPause();
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        if (glView != null) glView.onResume();
    }

    private void onSurfaceRequest(@NonNull SurfaceRequest req) {
        req.setTransformationInfoListener(
            ContextCompat.getMainExecutor(getContext()),
            info -> {
                if (renderer != null) {
                    // rotation: cảm biến → khung đứng trên màn hình (dùng cho tỉ lệ khung + toạ độ lấy nét).
                    // Khi Surface nối thẳng camera, SurfaceTexture đã tự xoay ảnh về chiều tự nhiên của máy (và lật gương cam trước)
                    // → chỉ cần xoay thêm phần chênh giữa màn hình hiện tại và chiều tự nhiên.
                    int rot = info.getRotationDegrees();
                    boolean camT = info.hasCameraTransform();
                    int sensor = camera != null ? camera.getCameraInfo().getSensorRotationDegrees() : rot;
                    renderer.rotation = rot;
                    renderer.extra = camT ? ((rot - sensor) % 360 + 360) % 360 : rot;
                    renderer.mirror = front && !camT;
                    if (glView != null) glView.requestRender();
                }
            }
        );
        pendingRequest = req;
        fulfill();
    }

    /** Giao Surface cho CameraX khi đã có SurfaceTexture (tạo trên luồng GL). */
    private void fulfill() {
        SurfaceRequest req = pendingRequest;
        if (req == null || renderer == null || renderer.st == null) return;
        pendingRequest = null;
        Size res = req.getResolution();
        renderer.bufW = res.getWidth();
        renderer.bufH = res.getHeight();
        SurfaceTexture st = renderer.st;
        st.setDefaultBufferSize(res.getWidth(), res.getHeight());
        Surface s = new Surface(st);
        req.provideSurface(s, ContextCompat.getMainExecutor(getContext()), result -> s.release());
    }

    /** Khung ảnh (px CSS trong trang) → vùng vẽ trên GLSurfaceView. */
    @PluginMethod
    public void setRect(PluginCall call) {
        float d = getContext().getResources().getDisplayMetrics().density;
        WebView wv = getBridge().getWebView();
        final int x = Math.round(call.getFloat("x", 0f) * d) + wv.getLeft();
        final int y = Math.round(call.getFloat("y", 0f) * d) + wv.getTop();
        final int w = Math.round(call.getFloat("w", 0f) * d);
        final int h = Math.round(call.getFloat("h", 0f) * d);
        if (renderer != null) {
            renderer.rx = x;
            renderer.ry = y;
            renderer.rw = w;
            renderer.rh = h;
            glView.requestRender();
        }
        call.resolve();
    }

    /** Bảng màu của bộ màu (ảnh n*n × n, RGB 8 bit, base64) – chỉ gửi khi đổi bộ màu. Không có data = không bộ màu. */
    @PluginMethod
    public void setLook(PluginCall call) {
        if (renderer == null) {
            call.resolve();
            return;
        }
        String data = call.getString("data", null);
        int n = call.getInt("n", 0);
        final byte[] bytes = data == null ? null : Base64.decode(data, Base64.DEFAULT);
        final CamRenderer r = renderer;
        glView.queueEvent(() -> r.uploadLut(bytes, n));
        glView.requestRender();
        call.resolve();
    }

    /** Thông số chỉnh (cùng thang với bản web: -100..100) + cường độ bộ màu 0..1 + giữ màu da 0..1. */
    @PluginMethod
    public void params(PluginCall call) {
        CamRenderer r = renderer;
        if (r != null) {
            r.pExposure = call.getFloat("exposure", 0f) / 100f * 2f;
            r.pContrast = call.getFloat("contrast", 0f) / 100f * 0.5f;
            r.pHighlights = call.getFloat("highlights", 0f) / 100f;
            r.pShadows = call.getFloat("shadows", 0f) / 100f;
            r.pSaturation = call.getFloat("saturation", 0f) / 100f;
            r.pTemp = call.getFloat("temperature", 0f) / 100f;
            r.pGuard = call.getFloat("guard", 0f);
            r.pIntensity = call.getFloat("k", 0f);
            glView.requestRender();
        }
        call.resolve();
    }

    // ---------- điều khiển ----------

    @PluginMethod
    public void zoom(PluginCall call) {
        if (camera != null) camera.getCameraControl().setZoomRatio(call.getFloat("v", 1f));
        JSObject r = new JSObject();
        if (camera != null && camera.getCameraInfo().getZoomState().getValue() != null) r.put(
            "zoom",
            camera.getCameraInfo().getZoomState().getValue().getZoomRatio()
        );
        call.resolve(r);
    }

    @PluginMethod
    public void ev(PluginCall call) {
        if (camera != null) {
            ExposureState ex = camera.getCameraInfo().getExposureState();
            if (ex.isExposureCompensationSupported()) {
                double step = ex.getExposureCompensationStep().doubleValue();
                int idx = (int) Math.round(call.getDouble("v", 0.0) / step);
                Range<Integer> rg = ex.getExposureCompensationRange();
                camera.getCameraControl().setExposureCompensationIndex(Math.max(rg.getLower(), Math.min(rg.getUpper(), idx)));
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void torch(PluginCall call) {
        if (camera != null) camera.getCameraControl().enableTorch(Boolean.TRUE.equals(call.getBoolean("on", false)));
        call.resolve();
    }

    /** Lấy nét + đo sáng tại (x, y) 0..1 trong khung hình đứng (chưa lật gương). lock = giữ nguyên tới khi chạm lại. */
    @PluginMethod
    public void focus(PluginCall call) {
        if (camera == null || renderer == null) {
            call.resolve();
            return;
        }
        float x = call.getFloat("x", 0.5f), y = call.getFloat("y", 0.5f);
        boolean lock = Boolean.TRUE.equals(call.getBoolean("lock", false));
        // khung đứng → toạ độ theo hướng cảm biến
        float bx, by;
        switch (renderer.rotation) {
            case 90:
                bx = y;
                by = 1 - x;
                break;
            case 180:
                bx = 1 - x;
                by = 1 - y;
                break;
            case 270:
                bx = 1 - y;
                by = x;
                break;
            default:
                bx = x;
                by = y;
        }
        MeteringPoint p = new SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(bx, by);
        FocusMeteringAction.Builder b = new FocusMeteringAction.Builder(p, FocusMeteringAction.FLAG_AF | FocusMeteringAction.FLAG_AE);
        if (lock) b.disableAutoCancel();
        else b.setAutoCancelDuration(4, TimeUnit.SECONDS);
        camera.getCameraControl().startFocusAndMetering(b.build());
        call.resolve();
    }

    // ---------- chụp ----------

    @PluginMethod
    public void capture(PluginCall call) {
        if (capture == null) {
            call.reject("Camera chưa sẵn sàng");
            return;
        }
        File dir = new File(getContext().getCacheDir(), "cam");
        if (!dir.exists()) dir.mkdirs();
        File[] old = dir.listFiles();
        if (old != null) for (File f : old) if (System.currentTimeMillis() - f.lastModified() > 60000) f.delete();
        File out = new File(dir, "IMG_" + System.currentTimeMillis() + ".jpg");
        capture.setTargetRotation(displayRotation());
        capture.takePicture(
            new ImageCapture.OutputFileOptions.Builder(out).build(),
            ContextCompat.getMainExecutor(getContext()),
            new ImageCapture.OnImageSavedCallback() {
                @Override
                public void onImageSaved(@NonNull ImageCapture.OutputFileResults res) {
                    JSObject r = new JSObject();
                    r.put("url", getBridge().getLocalUrl() + "/_capacitor_file_" + out.getAbsolutePath());
                    call.resolve(r);
                }

                @Override
                public void onError(@NonNull ImageCaptureException e) {
                    call.reject("Chụp lỗi: " + e.getMessage());
                }
            }
        );
    }

    // ---------- khung hình nhỏ cho phần web ----------

    private long lastMeterAt = 0;

    private void analyze(@NonNull ImageProxy img) {
        try {
            long now = System.currentTimeMillis();
            if (now - lastMeterAt >= 400) {
                lastMeterAt = now;
                meter(img);
            }
            if (now > wantFramesUntil || now - lastFrameAt < 90) return;
            lastFrameAt = now;
            Bitmap b = img.toBitmap();
            int rot = img.getImageInfo().getRotationDegrees();
            float s = Math.min(1f, 480f / Math.max(b.getWidth(), b.getHeight()));
            Matrix m = new Matrix();
            m.postScale(s, s);
            m.postRotate(rot);
            Bitmap up = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getHeight(), m, true);
            synchronized (frameLock) {
                latest = up;
            }
        } catch (Exception ignored) {} finally {
            img.close();
        }
    }

    /**
     * Đo sáng cho "Sáng tự động": trung vị độ sáng (thang 0..1, cùng công thức bản web) của phần đang thấy trong khung.
     * Đọc thẳng từ bộ đệm RGBA, lấy thưa ~3000 điểm – không tạo ảnh, không gửi ảnh qua cầu nối.
     */
    private void meter(ImageProxy img) {
        CamRenderer r = renderer;
        if (r == null || r.rw <= 0 || r.rh <= 0) return;
        ImageProxy.PlaneProxy pl = img.getPlanes()[0];
        ByteBuffer buf = pl.getBuffer();
        int rs = pl.getRowStride(), ps = pl.getPixelStride(), W = img.getWidth(), H = img.getHeight();
        // tỉ lệ khung (đứng) → theo hướng bộ đệm
        boolean side = img.getImageInfo().getRotationDegrees() % 180 != 0;
        float A = side ? (float) r.rh / r.rw : (float) r.rw / r.rh, F = (float) W / H;
        int cw = W, ch = H;
        if (F > A) cw = Math.round(H * A);
        else ch = Math.round(W / A);
        int x0 = (W - cw) / 2, y0 = (H - ch) / 2, step = Math.max(1, (int) Math.sqrt((double) cw * ch / 3000));
        int[] hist = new int[256];
        int n = 0;
        for (int y = y0; y < y0 + ch; y += step) for (int x = x0; x < x0 + cw; x += step) {
            int o = y * rs + x * ps;
            int R = buf.get(o) & 255, G = buf.get(o + 1) & 255, B = buf.get(o + 2) & 255;
            hist[(R * 54 + G * 183 + B * 19) >> 8]++;
            n++;
        }
        int acc = 0, med = 0;
        for (int i = 0; i < 256; i++) {
            acc += hist[i];
            if (acc >= n / 2) {
                med = i;
                break;
            }
        }
        JSObject d = new JSObject();
        d.put("med", med / 255.0);
        notifyListeners("meter", d);
    }

    /** Khung hình mới nhất (JPEG base64, cạnh dài ≤ max). Gọi liên tục thì luồng phân tích mới chạy. */
    @PluginMethod
    public void snap(PluginCall call) {
        wantFramesUntil = System.currentTimeMillis() + 2500;
        int max = call.getInt("max", 384);
        Bitmap b;
        synchronized (frameLock) {
            b = latest;
        }
        if (b == null) {
            call.resolve(new JSObject());
            return;
        }
        float s = Math.min(1f, (float) max / Math.max(b.getWidth(), b.getHeight()));
        Bitmap o = s < 1f ? Bitmap.createScaledBitmap(b, Math.max(1, Math.round(b.getWidth() * s)), Math.max(1, Math.round(b.getHeight() * s)), true) : b;
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        o.compress(Bitmap.CompressFormat.JPEG, 85, bo);
        JSObject r = new JSObject();
        r.put("data", Base64.encodeToString(bo.toByteArray(), Base64.NO_WRAP));
        r.put("w", o.getWidth());
        r.put("h", o.getHeight());
        call.resolve(r);
    }

    // ---------- thông tin ống kính ----------

    /** Liệt kê camera mà máy cho app dùng: hướng, tiêu cự quy đổi 35mm, camera vật lý bên trong (nếu có). */
    @PluginMethod
    public void lenses(PluginCall call) {
        JSArray list = new JSArray();
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            for (String id : cm.getCameraIdList()) list.put(lensInfo(cm, id, true));
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("lenses", list);
        call.resolve(r);
    }

    private JSObject lensInfo(CameraManager cm, String id, boolean deep) throws Exception {
        CameraCharacteristics c = cm.getCameraCharacteristics(id);
        JSObject o = new JSObject();
        o.put("id", id);
        Integer facing = c.get(CameraCharacteristics.LENS_FACING);
        o.put("facing", facing == null ? "?" : facing == CameraCharacteristics.LENS_FACING_FRONT ? "trước" : facing == CameraCharacteristics.LENS_FACING_BACK ? "sau" : "ngoài");
        float[] fl = c.get(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS);
        SizeF ss = c.get(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE);
        if (fl != null && fl.length > 0 && ss != null) {
            double diag = Math.hypot(ss.getWidth(), ss.getHeight());
            o.put("mm", Math.round(fl[0] * 43.27 / diag));
        }
        Size px = c.get(CameraCharacteristics.SENSOR_INFO_PIXEL_ARRAY_SIZE);
        if (px != null) o.put("mp", Math.round(px.getWidth() * (double) px.getHeight() / 1e5) / 10.0);
        if (deep && Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            JSArray phys = new JSArray();
            for (String p : c.getPhysicalCameraIds()) {
                try {
                    phys.put(lensInfo(cm, p, false));
                } catch (Exception ignored) {}
            }
            o.put("physical", phys);
        }
        return o;
    }

    // ---------- bộ vẽ OpenGL ----------

    private class CamRenderer implements GLSurfaceView.Renderer {

        SurfaceTexture st;
        int camTex = 0, lutTex = 0, prog = 0, lutN = 0;
        volatile int rotation = 90, extra = 0, bufW = 4, bufH = 3;
        volatile int rx, ry, rw, rh;
        volatile boolean mirror;
        volatile float pExposure, pContrast, pHighlights, pShadows, pSaturation, pTemp, pGuard, pIntensity;
        int surfW, surfH;
        final float[] stm = new float[16];
        FloatBuffer quad;

        private static final String VS =
            "attribute vec2 aPos; varying vec2 vUv;\n" +
            "void main(){ vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5); gl_Position = vec4(aPos, 0.0, 1.0); }";
        // Chép đúng công thức của js/gl.js (lượt 1): sRGB → P3 · giữ màu da · phơi sáng · nhiệt độ · vùng sáng/tối · tương phản ·
        // độ đậm · trộn bộ màu theo cường độ · P3 → sRGB. Sửa bên đó thì sửa cả ở đây cho khung xem khớp ảnh chụp.
        private static final String FS =
            "#extension GL_OES_EGL_image_external : require\n" +
            "precision highp float;\n" +
            "varying vec2 vUv; uniform samplerExternalOES uCam; uniform sampler2D uLut;\n" +
            "uniform mat4 uST; uniform vec4 uCrop; uniform float uRot, uMirror, uN, uHasLut;\n" +
            "uniform float uExposure, uContrast, uHighlights, uShadows, uSaturation, uTemp, uSkinGuard, uIntensity;\n" +
            "vec3 eotf(vec3 v){ v = max(v, 0.0); return mix(v / 12.92, pow((v + 0.055) / 1.055, vec3(2.4)), step(0.04045, v)); }\n" +
            "vec3 oetf(vec3 v){ v = clamp(v, 0.0, 1.0); return mix(v * 12.92, 1.055 * pow(v, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, v)); }\n" +
            "vec3 srgbToP3(vec3 l){ return vec3(dot(vec3(0.822462, 0.177538, 0.0), l), dot(vec3(0.033194, 0.966806, 0.0), l), dot(vec3(0.017083, 0.072397, 0.910520), l)); }\n" +
            "vec3 p3ToSrgb(vec3 l){ return vec3(dot(vec3(1.224940, -0.224940, 0.0), l), dot(vec3(-0.042057, 1.042057, 0.0), l), dot(vec3(-0.019638, -0.078636, 1.098274), l)); }\n" +
            "float luma(vec3 c){ return dot(c, vec3(0.2290, 0.6917, 0.0793)); }\n" +
            "const mat3 P3_LMS = mat3(0.4813273, 0.2288381, 0.0839860, 0.4620679, 0.6532344, 0.2242728, 0.0564956, 0.1179544, 0.6922209);\n" +
            "const mat3 LMS_LAB = mat3(0.2104543, 1.9779985, 0.0259040, 0.7936178, -2.4285922, 0.7827718, -0.0040720, 0.4505937, -0.8086758);\n" +
            "vec3 toLab(vec3 lin){ vec3 l = P3_LMS * max(lin, 0.0); return LMS_LAB * (sign(l) * pow(abs(l), vec3(1.0 / 3.0))); }\n" +
            "vec3 lut(vec3 c){ float n = uN; float b = clamp(c.b, 0.0, 1.0) * (n - 1.0); float b0 = floor(b); float b1 = min(b0 + 1.0, n - 1.0);\n" +
            "  float x = clamp(c.r, 0.0, 1.0) * (n - 1.0) + 0.5; float y = (clamp(c.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;\n" +
            "  vec3 a = texture2D(uLut, vec2((b0 * n + x) / (n * n), y)).rgb; vec3 d = texture2D(uLut, vec2((b1 * n + x) / (n * n), y)).rgb;\n" +
            "  return mix(a, d, b - b0); }\n" +
            "void main(){ vec2 u = vUv; if (uMirror > 0.5) u.x = 1.0 - u.x; u = uCrop.xy + u * uCrop.zw; vec2 b;\n" +
            "  if (uRot < 45.0) b = u; else if (uRot < 135.0) b = vec2(u.y, 1.0 - u.x); else if (uRot < 225.0) b = 1.0 - u; else b = vec2(1.0 - u.y, u.x);\n" +
            "  vec2 t = (uST * vec4(b.x, 1.0 - b.y, 0.0, 1.0)).xy;\n" +
            "  vec3 c = oetf(srgbToP3(eotf(texture2D(uCam, t).rgb)));\n" +
            "  float guard = 0.0;\n" +
            "  if (uSkinGuard > 0.0 && (uTemp != 0.0 || uSaturation != 0.0)) {\n" +
            "    vec3 lab0 = toLab(eotf(c)); float C0 = length(lab0.yz), h0 = atan(lab0.z, lab0.y);\n" +
            "    float d0 = mod(h0 - 0.873 + 3.14159265, 6.2831853) - 3.14159265;\n" +
            "    guard = uSkinGuard * exp(-pow(d0 / 0.40, 2.0)) * smoothstep(0.015, 0.035, C0) * (1.0 - smoothstep(0.12, 0.18, C0))\n" +
            "          * smoothstep(0.25, 0.40, lab0.x) * (1.0 - smoothstep(0.92, 0.98, lab0.x)); }\n" +
            "  float tempK = uTemp * (1.0 - guard), satK = uSaturation * (1.0 - guard);\n" +
            "  vec3 lin = eotf(c) * exp2(uExposure);\n" +
            "  vec3 wb = vec3(1.0 + 0.10 * tempK, 1.0, 1.0 - 0.10 * tempK); lin *= wb / luma(wb);\n" +
            "  c = oetf(lin); float L = luma(c); float Ln = L;\n" +
            "  Ln += uHighlights * 0.28 * smoothstep(0.45, 1.0, L) * (uHighlights > 0.0 ? (1.0 - L) * 2.0 : L);\n" +
            "  Ln += uShadows * 0.28 * (1.0 - smoothstep(0.0, 0.55, L)) * (uShadows > 0.0 ? 1.0 : L * 2.0);\n" +
            "  Ln = (Ln - 0.5) * (1.0 + uContrast) + 0.5;\n" +
            "  c *= clamp(Ln, 0.0, 1.2) / max(L, 1e-4);\n" +
            "  float L2 = luma(c); c = clamp(L2 + (c - L2) * (1.0 + satK), 0.0, 1.0);\n" +
            "  if (uHasLut > 0.5 && uIntensity > 0.0) c = mix(c, lut(c), uIntensity);\n" +
            "  gl_FragColor = vec4(oetf(p3ToSrgb(eotf(c))), 1.0); }";

        @Override
        public void onSurfaceCreated(GL10 unused, EGLConfig config) {
            int[] t = new int[2];
            GLES20.glGenTextures(2, t, 0);
            camTex = t[0];
            lutTex = t[1];
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MIN_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_MAG_FILTER, GLES20.GL_LINEAR);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_S, GLES20.GL_CLAMP_TO_EDGE);
            GLES20.glTexParameteri(GLES20.GL_TEXTURE_2D, GLES20.GL_TEXTURE_WRAP_T, GLES20.GL_CLAMP_TO_EDGE);
            lutN = 0;
            prog = program(VS, FS);
            quad = ByteBuffer.allocateDirect(8 * 4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            quad.put(new float[] { -1, -1, 1, -1, -1, 1, 1, 1 }).position(0);
            if (st != null) st.release();
            st = new SurfaceTexture(camTex);
            st.setOnFrameAvailableListener(s -> {
                GLSurfaceView v = glView;
                if (v != null) v.requestRender();
            });
            // ngữ cảnh GL mới → SurfaceTexture mới: xin CameraX cấp lại luồng xem trước
            getActivity()
                .runOnUiThread(() -> {
                    if (pendingRequest != null) fulfill();
                    else if (preview != null) preview.setSurfaceProvider(ContextCompat.getMainExecutor(getContext()), StlCameraPlugin.this::onSurfaceRequest);
                });
        }

        @Override
        public void onSurfaceChanged(GL10 unused, int w, int h) {
            surfW = w;
            surfH = h;
        }

        @Override
        public void onDrawFrame(GL10 unused) {
            GLES20.glViewport(0, 0, surfW, surfH);
            GLES20.glClearColor(0f, 0f, 0f, 1f);
            GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT);
            if (st == null) return;
            try {
                st.updateTexImage();
            } catch (Exception e) {
                return;
            }
            if (rw <= 0 || rh <= 0) return;
            st.getTransformMatrix(stm);
            // phủ kín khung (cắt giữa) theo tỉ lệ khung hình đứng
            boolean side = rotation == 90 || rotation == 270;
            float fw = side ? bufH : bufW, fh = side ? bufW : bufH;
            float A = (float) rw / rh, F = fw / fh;
            float sx = 1f, sy = 1f;
            if (F > A) sx = A / F;
            else sy = F / A;
            GLES20.glViewport(rx, surfH - ry - rh, rw, rh);
            GLES20.glUseProgram(prog);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE0);
            GLES20.glBindTexture(GLES11Ext.GL_TEXTURE_EXTERNAL_OES, camTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uCam"), 0);
            GLES20.glActiveTexture(GLES20.GL_TEXTURE1);
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glUniform1i(GLES20.glGetUniformLocation(prog, "uLut"), 1);
            GLES20.glUniformMatrix4fv(GLES20.glGetUniformLocation(prog, "uST"), 1, false, stm, 0);
            GLES20.glUniform4f(GLES20.glGetUniformLocation(prog, "uCrop"), (1 - sx) / 2, (1 - sy) / 2, sx, sy);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uRot"), extra);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uMirror"), mirror ? 1f : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uN"), Math.max(2, lutN));
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uHasLut"), lutN > 1 ? 1f : 0f);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uExposure"), pExposure);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uContrast"), pContrast);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uHighlights"), pHighlights);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uShadows"), pShadows);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSaturation"), pSaturation);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uTemp"), pTemp);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uSkinGuard"), pGuard);
            GLES20.glUniform1f(GLES20.glGetUniformLocation(prog, "uIntensity"), pIntensity);
            int aPos = GLES20.glGetAttribLocation(prog, "aPos");
            GLES20.glEnableVertexAttribArray(aPos);
            GLES20.glVertexAttribPointer(aPos, 2, GLES20.GL_FLOAT, false, 0, quad);
            GLES20.glDrawArrays(GLES20.GL_TRIANGLE_STRIP, 0, 4);
        }

        void uploadLut(byte[] bytes, int n) {
            if (bytes == null || n < 2 || bytes.length < n * n * n * 3) {
                lutN = 0;
                return;
            }
            GLES20.glBindTexture(GLES20.GL_TEXTURE_2D, lutTex);
            GLES20.glPixelStorei(GLES20.GL_UNPACK_ALIGNMENT, 1);
            GLES20.glTexImage2D(GLES20.GL_TEXTURE_2D, 0, GLES20.GL_RGB, n * n, n, 0, GLES20.GL_RGB, GLES20.GL_UNSIGNED_BYTE, ByteBuffer.wrap(bytes));
            lutN = n;
        }

        void release() {
            if (st != null) st.release();
            st = null;
        }

        private int program(String vs, String fs) {
            int v = shader(GLES20.GL_VERTEX_SHADER, vs), f = shader(GLES20.GL_FRAGMENT_SHADER, fs);
            int p = GLES20.glCreateProgram();
            GLES20.glAttachShader(p, v);
            GLES20.glAttachShader(p, f);
            GLES20.glLinkProgram(p);
            return p;
        }

        private int shader(int type, String src) {
            int s = GLES20.glCreateShader(type);
            GLES20.glShaderSource(s, src);
            GLES20.glCompileShader(s);
            return s;
        }
    }
}
