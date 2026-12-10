package com.stl.gymcoach

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import androidx.camera.core.ImageProxy
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.framework.image.MPImage
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.core.Delegate
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarker
import com.google.mediapipe.tasks.vision.poselandmarker.PoseLandmarkerResult
import com.stl.gymcoach.core.Point
import com.stl.gymcoach.core.Pose

/** Kết quả một khung hình: pose theo pixel của ảnh đã xoay đúng chiều, kèm kích thước ảnh. */
class PoseFrame(
    val pose: Pose?,
    val imageWidth: Int,
    val imageHeight: Int,
    val timestampMs: Long,
)

/**
 * Bọc MediaPipe Pose Landmarker ở chế độ LIVE_STREAM.
 * Nhận khung hình từ CameraX, xoay đúng chiều (và lật gương với camera trước để khớp với preview),
 * rồi trả kết quả bất đồng bộ qua [onResult] trên luồng của MediaPipe.
 */
class PoseDetector(
    context: Context,
    private val onResult: (PoseFrame) -> Unit,
    private val onError: (String) -> Unit,
) {
    private val landmarker: PoseLandmarker
    private var lastTimestamp = 0L

    /** true nếu đang chạy trên GPU (tiết kiệm pin hơn CPU), false nếu máy không hỗ trợ và phải dùng CPU. */
    val usingGpu: Boolean

    init {
        // Ưu tiên GPU: nhanh và đỡ tốn pin hơn. Máy không hỗ trợ thì quay về CPU.
        var gpu = true
        landmarker = try {
            create(context, Delegate.GPU)
        } catch (e: Exception) {
            gpu = false
            create(context, Delegate.CPU)
        }
        usingGpu = gpu
    }

    private fun create(context: Context, delegate: Delegate): PoseLandmarker {
        val options = PoseLandmarker.PoseLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetPath(MODEL_ASSET).setDelegate(delegate).build())
            .setRunningMode(RunningMode.LIVE_STREAM)
            .setNumPoses(1)
            .setMinPoseDetectionConfidence(0.5f)
            .setMinPosePresenceConfidence(0.5f)
            .setMinTrackingConfidence(0.5f)
            .setResultListener(this::handleResult)
            .setErrorListener { e -> onError(e.message ?: e.toString()) }
            .build()
        return PoseLandmarker.createFromOptions(context, options)
    }

    /** Gọi từ luồng phân tích ảnh của CameraX. Luôn đóng [image]. */
    fun detect(image: ImageProxy, mirror: Boolean) {
        val bitmap: Bitmap
        val rotation: Int
        try {
            bitmap = image.toBitmap()
            rotation = image.imageInfo.rotationDegrees
        } finally {
            image.close()
        }
        val matrix = Matrix().apply {
            postRotate(rotation.toFloat())
            if (mirror) postScale(-1f, 1f)
        }
        val upright = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)

        // MediaPipe yêu cầu timestamp tăng dần nghiêm ngặt.
        var ts = SystemClock.uptimeMillis()
        if (ts <= lastTimestamp) ts = lastTimestamp + 1
        lastTimestamp = ts

        landmarker.detectAsync(BitmapImageBuilder(upright).build(), ts)
    }

    private fun handleResult(result: PoseLandmarkerResult, input: MPImage) {
        val w = input.width
        val h = input.height
        val landmarks = result.landmarks().firstOrNull()
        val pose = landmarks?.let { list ->
            Pose(
                list.map { lm ->
                    Point(
                        x = lm.x() * w,
                        y = lm.y() * h,
                        visibility = lm.visibility().orElse(0f),
                    )
                },
                frameWidth = w.toFloat(),
                frameHeight = h.toFloat(),
            )
        }
        onResult(PoseFrame(pose, w, h, result.timestampMs()))
    }

    fun close() = landmarker.close()

    companion object {
        const val MODEL_ASSET = "pose_landmarker_full.task"
    }
}
