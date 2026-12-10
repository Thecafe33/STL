package com.stl.gymcoach

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.util.AttributeSet
import android.view.View
import com.stl.gymcoach.core.Landmark
import com.stl.gymcoach.core.Pose
import kotlin.math.max

/**
 * Vẽ khung xương lên trên preview camera.
 * Ảnh phân tích được co giãn kiểu FILL_CENTER giống PreviewView nên các điểm khớp trùng với người trong khung hình.
 */
class PoseOverlayView @JvmOverloads constructor(
    context: Context,
    attrs: AttributeSet? = null,
) : View(context, attrs) {

    private var frame: PoseFrame? = null
    private var highlight: Set<Int> = emptySet()

    private val density = resources.displayMetrics.density

    private val linePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(200, 255, 255, 255)
        strokeWidth = 3f * density
        strokeCap = Paint.Cap.ROUND
        style = Paint.Style.STROKE
    }
    private val glowPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = Color.argb(60, 255, 255, 255)
        strokeWidth = 10f * density
        strokeCap = Paint.Cap.ROUND
        style = Paint.Style.STROKE
    }
    private val jointPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = Color.WHITE }
    private val accentPaint = Paint(Paint.ANTI_ALIAS_FLAG)

    var accentColor: Int = Color.WHITE
        set(value) {
            field = value
            accentPaint.color = value
            invalidate()
        }

    /** Đổi màu khi có lỗi form để người tập để ý. */
    var isIssue: Boolean = false
        set(value) {
            if (field != value) {
                field = value
                invalidate()
            }
        }

    fun update(frame: PoseFrame, highlightJoints: Set<Int>) {
        this.frame = frame
        this.highlight = highlightJoints
        invalidate()
    }

    fun clear() {
        frame = null
        invalidate()
    }

    override fun onDraw(canvas: Canvas) {
        super.onDraw(canvas)
        val f = frame ?: return
        val pose = f.pose ?: return
        val scale = max(width.toFloat() / f.imageWidth, height.toFloat() / f.imageHeight)
        val dx = (width - f.imageWidth * scale) / 2f
        val dy = (height - f.imageHeight * scale) / 2f
        fun sx(i: Int) = pose[i].x * scale + dx
        fun sy(i: Int) = pose[i].y * scale + dy
        fun visible(i: Int) = pose[i].visibility >= Pose.MIN_VISIBILITY

        linePaint.color = if (isIssue) ISSUE_COLOR else Color.argb(220, 255, 255, 255)
        for ((a, b) in CONNECTIONS) {
            if (!visible(a) || !visible(b)) continue
            canvas.drawLine(sx(a), sy(a), sx(b), sy(b), glowPaint)
            canvas.drawLine(sx(a), sy(a), sx(b), sy(b), linePaint)
        }
        for (i in JOINTS) {
            if (!visible(i)) continue
            if (i in highlight) {
                canvas.drawCircle(sx(i), sy(i), 9f * density, accentPaint)
            }
            canvas.drawCircle(sx(i), sy(i), 4.5f * density, jointPaint)
        }
    }

    companion object {
        private val ISSUE_COLOR = Color.rgb(0xFF, 0x5A, 0x6E)

        private val CONNECTIONS = listOf(
            Landmark.LEFT_SHOULDER to Landmark.RIGHT_SHOULDER,
            Landmark.LEFT_SHOULDER to Landmark.LEFT_ELBOW,
            Landmark.LEFT_ELBOW to Landmark.LEFT_WRIST,
            Landmark.RIGHT_SHOULDER to Landmark.RIGHT_ELBOW,
            Landmark.RIGHT_ELBOW to Landmark.RIGHT_WRIST,
            Landmark.LEFT_SHOULDER to Landmark.LEFT_HIP,
            Landmark.RIGHT_SHOULDER to Landmark.RIGHT_HIP,
            Landmark.LEFT_HIP to Landmark.RIGHT_HIP,
            Landmark.LEFT_HIP to Landmark.LEFT_KNEE,
            Landmark.LEFT_KNEE to Landmark.LEFT_ANKLE,
            Landmark.RIGHT_HIP to Landmark.RIGHT_KNEE,
            Landmark.RIGHT_KNEE to Landmark.RIGHT_ANKLE,
        )

        private val JOINTS = listOf(
            Landmark.NOSE,
            Landmark.LEFT_SHOULDER, Landmark.RIGHT_SHOULDER,
            Landmark.LEFT_ELBOW, Landmark.RIGHT_ELBOW,
            Landmark.LEFT_WRIST, Landmark.RIGHT_WRIST,
            Landmark.LEFT_HIP, Landmark.RIGHT_HIP,
            Landmark.LEFT_KNEE, Landmark.RIGHT_KNEE,
            Landmark.LEFT_ANKLE, Landmark.RIGHT_ANKLE,
        )
    }
}
