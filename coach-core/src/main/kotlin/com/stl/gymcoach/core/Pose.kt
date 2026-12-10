package com.stl.gymcoach.core

import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.atan2
import kotlin.math.hypot
import kotlin.math.sqrt

/**
 * Một điểm khớp, toạ độ theo pixel của ảnh (y hướng xuống dưới như trên màn hình).
 * Dùng pixel thay vì toạ độ chuẩn hoá 0..1 để góc không bị méo theo tỉ lệ khung hình.
 */
data class Point(val x: Float, val y: Float, val visibility: Float = 1f)

/** Chỉ số 33 điểm khớp của MediaPipe Pose Landmarker. */
object Landmark {
    const val NOSE = 0
    const val LEFT_SHOULDER = 11
    const val RIGHT_SHOULDER = 12
    const val LEFT_ELBOW = 13
    const val RIGHT_ELBOW = 14
    const val LEFT_WRIST = 15
    const val RIGHT_WRIST = 16
    const val LEFT_HIP = 23
    const val RIGHT_HIP = 24
    const val LEFT_KNEE = 25
    const val RIGHT_KNEE = 26
    const val LEFT_ANKLE = 27
    const val RIGHT_ANKLE = 28
    const val COUNT = 33
}

/** Các điểm của một bên cơ thể, dùng cho bài quay nghiêng (chỉ thấy rõ một bên). */
data class Side(
    val shoulder: Int,
    val elbow: Int,
    val wrist: Int,
    val hip: Int,
    val knee: Int,
    val ankle: Int,
) {
    companion object {
        val LEFT = Side(
            Landmark.LEFT_SHOULDER, Landmark.LEFT_ELBOW, Landmark.LEFT_WRIST,
            Landmark.LEFT_HIP, Landmark.LEFT_KNEE, Landmark.LEFT_ANKLE,
        )
        val RIGHT = Side(
            Landmark.RIGHT_SHOULDER, Landmark.RIGHT_ELBOW, Landmark.RIGHT_WRIST,
            Landmark.RIGHT_HIP, Landmark.RIGHT_KNEE, Landmark.RIGHT_ANKLE,
        )
    }
}

/**
 * Một pose 33 điểm. [frameWidth]/[frameHeight] là kích thước ảnh (pixel), 0 nếu không biết;
 * dùng để phát hiện người bị cắt khỏi khung hình.
 */
class Pose(
    val points: List<Point>,
    val frameWidth: Float = 0f,
    val frameHeight: Float = 0f,
) {
    init {
        require(points.size >= Landmark.COUNT) { "Pose cần ${Landmark.COUNT} điểm, nhận ${points.size}" }
    }

    operator fun get(index: Int): Point = points[index]

    fun isVisible(vararg indices: Int, minVisibility: Float = MIN_VISIBILITY): Boolean =
        indices.all { points[it].visibility >= minVisibility }

    /** Chọn bên (trái/phải) nhìn rõ hơn, dùng cho bài quay nghiêng với camera. */
    fun clearerSide(): Side {
        fun score(s: Side) = listOf(s.shoulder, s.elbow, s.wrist, s.hip).sumOf { points[it].visibility.toDouble() }
        return if (score(Side.LEFT) >= score(Side.RIGHT)) Side.LEFT else Side.RIGHT
    }

    /** Điểm [index] nằm sát hoặc ra ngoài mép ảnh. */
    fun isNearEdge(index: Int, margin: Float = 0.02f): Boolean {
        if (frameWidth <= 0f || frameHeight <= 0f) return false
        val p = points[index]
        return p.x < frameWidth * margin || p.x > frameWidth * (1 - margin) ||
            p.y < frameHeight * margin || p.y > frameHeight * (1 - margin)
    }

    /**
     * Bề rộng vai chia chiều dài thân (giữa vai tới giữa hông).
     * Nhìn chính diện ≈ 0,6–0,9; quay nghiêng ≈ 0–0,3. Null nếu không thấy vai và hông.
     */
    fun shoulderToTorsoRatio(): Double? {
        if (!isVisible(Landmark.LEFT_SHOULDER, Landmark.RIGHT_SHOULDER, Landmark.LEFT_HIP, Landmark.RIGHT_HIP)) return null
        val midShoulder = Geometry.midpoint(this[Landmark.LEFT_SHOULDER], this[Landmark.RIGHT_SHOULDER])
        val midHip = Geometry.midpoint(this[Landmark.LEFT_HIP], this[Landmark.RIGHT_HIP])
        val torso = distance(midShoulder, midHip)
        if (torso < 1f) return null
        return (shoulderWidth() / torso).toDouble()
    }

    fun shoulderWidth(): Float = distance(this[Landmark.LEFT_SHOULDER], this[Landmark.RIGHT_SHOULDER])

    companion object {
        const val MIN_VISIBILITY = 0.5f
    }
}

object Geometry {
    /** Góc tại điểm [b] tạo bởi a-b-c, đơn vị độ (0..180). */
    fun angle(a: Point, b: Point, c: Point): Double {
        val v1x = (a.x - b.x).toDouble()
        val v1y = (a.y - b.y).toDouble()
        val v2x = (c.x - b.x).toDouble()
        val v2y = (c.y - b.y).toDouble()
        val n1 = sqrt(v1x * v1x + v1y * v1y)
        val n2 = sqrt(v2x * v2x + v2y * v2y)
        if (n1 < 1e-6 || n2 < 1e-6) return 0.0
        val cos = ((v1x * v2x + v1y * v2y) / (n1 * n2)).coerceIn(-1.0, 1.0)
        return Math.toDegrees(acos(cos))
    }

    /** Góc lệch của đoạn from→to so với phương thẳng đứng, đơn vị độ (0 = thẳng đứng, 90 = nằm ngang). */
    fun angleFromVertical(from: Point, to: Point): Double {
        val dx = abs(to.x - from.x).toDouble()
        val dy = abs(to.y - from.y).toDouble()
        return Math.toDegrees(atan2(dx, dy))
    }

    /** Góc lệch của đoạn so với phương nằm ngang, đơn vị độ (0 = nằm ngang). */
    fun angleFromHorizontal(from: Point, to: Point): Double = 90.0 - angleFromVertical(from, to)

    /**
     * Khoảng cách có dấu từ [p] tới đường thẳng a→b, chuẩn hoá theo độ dài a→b.
     * Dương khi [p] nằm thấp hơn đường thẳng trên màn hình (y lớn hơn), với điều kiện đường gần nằm ngang.
     */
    fun offsetBelowLine(p: Point, a: Point, b: Point): Double {
        val len = distance(a, b).toDouble()
        if (len < 1e-6) return 0.0
        val cross = ((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)).toDouble() / len
        // Nếu đường đi từ phải sang trái, dấu của tích có hướng bị đảo.
        return if (b.x >= a.x) cross / len else -cross / len
    }

    fun midpoint(a: Point, b: Point): Point =
        Point((a.x + b.x) / 2f, (a.y + b.y) / 2f, minOf(a.visibility, b.visibility))
}

fun distance(a: Point, b: Point): Float = hypot(a.x - b.x, a.y - b.y)
