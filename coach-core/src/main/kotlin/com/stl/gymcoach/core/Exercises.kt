package com.stl.gymcoach.core

import com.stl.gymcoach.core.Geometry.angle
import com.stl.gymcoach.core.Geometry.angleFromHorizontal
import com.stl.gymcoach.core.Geometry.angleFromVertical
import com.stl.gymcoach.core.Geometry.midpoint
import com.stl.gymcoach.core.Geometry.offsetBelowLine
import kotlin.math.abs

/** Danh sách bài tập hiện có: chỉ tập trung ngực, vai, lưng. */
object Exercises {
    val all: List<Exercise> = listOf(PushUp, ShoulderPress, LateralRaise, BentOverRow, PullUp)

    fun byId(id: String): Exercise? = all.firstOrNull { it.id == id }
}

// ---------------------------------------------------------------- NGỰC

/** Hít đất, quay nghiêng. Đếm theo góc khuỷu, nhận xét độ thẳng của thân. */
object PushUp : Exercise() {
    override val id = "push_up"
    override val name = "Hít đất (Push-up)"
    override val group = MuscleGroup.CHEST
    override val cameraView = CameraView.SIDE
    override val setupHint = "Đặt điện thoại dưới sàn, cách 2–3 m, quay nghiêng để thấy cả người từ đầu tới chân."

    override val startThreshold = 150.0
    override val peakThreshold = 95.0
    override val attemptThreshold = 130.0
    override val peakIsLower = true
    override val partialRepMessage = "Xuống sâu hơn, ngực gần chạm sàn"

    override val keyJoints = super.keyJoints + setOf(
        Landmark.LEFT_HIP, Landmark.RIGHT_HIP, Landmark.LEFT_ANKLE, Landmark.RIGHT_ANKLE,
    )

    const val BODY = "body"          // góc vai-hông-cổ chân, 180 = thẳng
    const val HIP_SAG = "hipSag"     // >0: hông võng xuống, <0: hông nhô lên
    const val TORSO_TILT = "tilt"    // độ lệch của thân so với phương ngang

    override fun measure(pose: Pose): Measurement? {
        val s = pose.clearerSide()
        if (!pose.isVisible(s.shoulder, s.elbow, s.wrist, s.hip, s.ankle)) return null
        val shoulder = pose[s.shoulder]
        val hip = pose[s.hip]
        val ankle = pose[s.ankle]
        return Measurement(
            primary = angle(shoulder, pose[s.elbow], pose[s.wrist]),
            extras = mapOf(
                BODY to angle(shoulder, hip, ankle),
                HIP_SAG to offsetBelowLine(hip, shoulder, ankle),
                TORSO_TILT to angleFromHorizontal(shoulder, ankle),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(TORSO_TILT) > 45) "Vào tư thế chống đẩy, người song song mặt sàn" else null

    override fun frameIssues(m: Measurement): List<FormIssue> {
        if (m.extras.getValue(BODY) >= 160) return emptyList()
        return if (m.extras.getValue(HIP_SAG) > 0) {
            listOf(FormIssue("hip_sag", "Hông bị võng, siết bụng và mông"))
        } else {
            listOf(FormIssue("hip_pike", "Hông nhô cao, hạ hông cho người thẳng"))
        }
    }
}

// ---------------------------------------------------------------- VAI

/** Đẩy tạ đơn qua đầu, quay chính diện. Đếm theo góc khuỷu trung bình hai tay. */
object ShoulderPress : Exercise() {
    override val id = "shoulder_press"
    override val name = "Đẩy vai tạ đơn (Shoulder press)"
    override val group = MuscleGroup.SHOULDERS
    override val cameraView = CameraView.FRONT
    override val setupHint = "Đứng hoặc ngồi đối diện camera, cách 2–3 m, thấy rõ từ đầu tới hông và cả hai tay khi giơ lên."

    override val startThreshold = 100.0
    override val peakThreshold = 150.0
    override val attemptThreshold = 125.0
    override val peakIsLower = false
    override val partialRepMessage = "Đẩy thẳng tay lên hết cỡ"

    const val ELBOW_DIFF = "elbowDiff"
    const val WRIST_ABOVE = "wristAbove"   // cổ tay cao hơn vai bao nhiêu (theo bề rộng vai)
    const val SHOULDER_TILT = "shoulderTilt"
    const val MIN_ELBOW = "minElbow"

    override fun measure(pose: Pose): Measurement? {
        val l = Side.LEFT
        val r = Side.RIGHT
        if (!pose.isVisible(l.shoulder, l.elbow, l.wrist, r.shoulder, r.elbow, r.wrist)) return null
        val width = pose.shoulderWidth().coerceAtLeast(1f)
        val left = angle(pose[l.shoulder], pose[l.elbow], pose[l.wrist])
        val right = angle(pose[r.shoulder], pose[r.elbow], pose[r.wrist])
        val shoulderY = (pose[l.shoulder].y + pose[r.shoulder].y) / 2
        val wristY = (pose[l.wrist].y + pose[r.wrist].y) / 2
        return Measurement(
            primary = (left + right) / 2,
            extras = mapOf(
                ELBOW_DIFF to abs(left - right),
                WRIST_ABOVE to ((shoulderY - wristY) / width).toDouble(),
                SHOULDER_TILT to angleFromHorizontal(pose[l.shoulder], pose[r.shoulder]),
                MIN_ELBOW to minOf(left, right),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(WRIST_ABOVE) < -0.5) "Đưa tạ lên ngang vai để bắt đầu" else null

    override fun frameIssues(m: Measurement): List<FormIssue> = buildList {
        if (m.extras.getValue(ELBOW_DIFF) > 30) add(FormIssue("uneven", "Hai tay đẩy không đều nhau"))
        if (m.extras.getValue(SHOULDER_TILT) > 10) add(FormIssue("tilt", "Giữ hai vai cân bằng, đừng nghiêng người"))
    }
}

/** Nâng tạ sang ngang, quay chính diện. Đếm theo góc dang vai (hông-vai-khuỷu). */
object LateralRaise : Exercise() {
    override val id = "lateral_raise"
    override val name = "Nâng tạ sang ngang (Lateral raise)"
    override val group = MuscleGroup.SHOULDERS
    override val cameraView = CameraView.FRONT
    override val setupHint = "Đứng đối diện camera, cách 2–3 m, thấy rõ từ đầu tới hông và hai tay khi dang ra."

    override val startThreshold = 30.0
    override val peakThreshold = 70.0
    override val attemptThreshold = 50.0
    override val peakIsLower = false
    override val partialRepMessage = "Nâng tay cao hơn, tới ngang vai"
    override val minRepDurationMs = 1200L

    const val ABDUCTION_DIFF = "abdDiff"
    const val ELBOW = "elbow"           // góc khuỷu nhỏ hơn trong hai tay
    const val SWAY = "sway"             // thân lệch ngang so với hông (theo bề rộng vai)

    override fun measure(pose: Pose): Measurement? {
        val l = Side.LEFT
        val r = Side.RIGHT
        if (!pose.isVisible(l.shoulder, l.elbow, l.wrist, l.hip, r.shoulder, r.elbow, r.wrist, r.hip)) return null
        val left = angle(pose[l.hip], pose[l.shoulder], pose[l.elbow])
        val right = angle(pose[r.hip], pose[r.shoulder], pose[r.elbow])
        val width = pose.shoulderWidth().coerceAtLeast(1f)
        val midShoulder = midpoint(pose[l.shoulder], pose[r.shoulder])
        val midHip = midpoint(pose[l.hip], pose[r.hip])
        return Measurement(
            primary = (left + right) / 2,
            extras = mapOf(
                ABDUCTION_DIFF to abs(left - right),
                ELBOW to minOf(
                    angle(pose[l.shoulder], pose[l.elbow], pose[l.wrist]),
                    angle(pose[r.shoulder], pose[r.elbow], pose[r.wrist]),
                ),
                SWAY to (abs(midShoulder.x - midHip.x) / width).toDouble(),
            ),
        )
    }

    override fun frameIssues(m: Measurement): List<FormIssue> = buildList {
        if (m.primary > 105) add(FormIssue("too_high", "Đừng nâng tay cao quá vai"))
        if (m.extras.getValue(ELBOW) < 130) add(FormIssue("bent_elbow", "Duỗi tay ra, chỉ hơi cong khuỷu"))
        if (m.extras.getValue(ABDUCTION_DIFF) > 20) add(FormIssue("uneven", "Hai tay nâng không đều nhau"))
        if (m.extras.getValue(SWAY) > 0.25) add(FormIssue("sway", "Đứng vững, đừng đung đưa người lấy đà"))
    }
}

// ---------------------------------------------------------------- LƯNG

/** Gập người kéo tạ (Bent-over row), quay nghiêng. Đếm theo góc khuỷu. */
object BentOverRow : Exercise() {
    override val id = "bent_over_row"
    override val name = "Gập người kéo tạ (Bent-over row)"
    override val group = MuscleGroup.BACK
    override val cameraView = CameraView.SIDE
    override val setupHint = "Quay nghiêng với camera, cách 2–3 m, thấy cả người từ đầu tới chân."

    override val startThreshold = 140.0
    override val peakThreshold = 100.0
    override val attemptThreshold = 125.0
    override val peakIsLower = true
    override val partialRepMessage = "Kéo khuỷu tay ra sau cao hơn, siết bả vai"

    override val keyJoints = super.keyJoints + setOf(Landmark.LEFT_HIP, Landmark.RIGHT_HIP)

    const val TORSO_LEAN = "lean"   // thân nghiêng so với phương thẳng đứng, 0 = đứng thẳng

    override fun measure(pose: Pose): Measurement? {
        val s = pose.clearerSide()
        if (!pose.isVisible(s.shoulder, s.elbow, s.wrist, s.hip)) return null
        return Measurement(
            primary = angle(pose[s.shoulder], pose[s.elbow], pose[s.wrist]),
            extras = mapOf(TORSO_LEAN to angleFromVertical(pose[s.hip], pose[s.shoulder])),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(TORSO_LEAN) < 20) "Gập người về trước khoảng 45 độ để bắt đầu" else null

    override fun frameIssues(m: Measurement): List<FormIssue> =
        if (m.extras.getValue(TORSO_LEAN) < 30) {
            listOf(FormIssue("upright", "Gập người thấp hơn, lưng thẳng nghiêng khoảng 45 độ"))
        } else {
            emptyList()
        }

    override fun repIssues(stats: RepStats): List<FormIssue> {
        val swing = stats.extrasMax.getValue(TORSO_LEAN) - stats.extrasMin.getValue(TORSO_LEAN)
        return if (swing > 15) listOf(FormIssue("swing", "Giữ lưng cố định, đừng giật người để kéo")) else emptyList()
    }
}

/** Kéo xà (Pull-up), quay chính diện hoặc từ phía sau. Đếm theo góc khuỷu trung bình. */
object PullUp : Exercise() {
    override val id = "pull_up"
    override val name = "Kéo xà (Pull-up)"
    override val group = MuscleGroup.BACK
    override val cameraView = CameraView.FRONT
    override val setupHint = "Đặt camera đối diện xà, cách 3–4 m, thấy rõ hai tay trên xà và người tới hông."

    override val startThreshold = 150.0
    override val peakThreshold = 85.0
    override val attemptThreshold = 120.0
    override val peakIsLower = true
    override val partialRepMessage = "Kéo người lên cao hơn"
    override val minRepDurationMs = 1200L

    const val CHIN_OVER = "chinOver"   // >0: mũi cao hơn cổ tay (theo bề rộng vai)
    const val ELBOW_DIFF = "elbowDiff"

    override fun measure(pose: Pose): Measurement? {
        val l = Side.LEFT
        val r = Side.RIGHT
        if (!pose.isVisible(Landmark.NOSE, l.shoulder, l.elbow, l.wrist, r.shoulder, r.elbow, r.wrist)) return null
        val left = angle(pose[l.shoulder], pose[l.elbow], pose[l.wrist])
        val right = angle(pose[r.shoulder], pose[r.elbow], pose[r.wrist])
        val width = pose.shoulderWidth().coerceAtLeast(1f)
        val wristY = (pose[l.wrist].y + pose[r.wrist].y) / 2
        return Measurement(
            primary = (left + right) / 2,
            extras = mapOf(
                CHIN_OVER to ((wristY - pose[Landmark.NOSE].y) / width).toDouble(),
                ELBOW_DIFF to abs(left - right),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        // Tay buông thẳng xuống (cổ tay thấp hơn mũi nhiều) nghĩa là chưa bám xà.
        if (m.extras.getValue(CHIN_OVER) > 0.5 && m.primary > 120) "Bám xà, hai tay cao hơn đầu để bắt đầu" else null

    override fun frameIssues(m: Measurement): List<FormIssue> =
        if (m.extras.getValue(ELBOW_DIFF) > 30) listOf(FormIssue("uneven", "Kéo đều hai tay")) else emptyList()

    override fun repIssues(stats: RepStats): List<FormIssue> =
        if (stats.extrasMax.getValue(CHIN_OVER) < 0) listOf(FormIssue("chin", "Kéo cằm qua khỏi xà")) else emptyList()
}
