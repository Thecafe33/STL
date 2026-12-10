package com.stl.gymcoach.core

import com.stl.gymcoach.core.Geometry.angle
import com.stl.gymcoach.core.Geometry.angleFromHorizontal
import com.stl.gymcoach.core.Geometry.angleFromVertical
import com.stl.gymcoach.core.Geometry.offsetBelowLine
import kotlin.math.abs

// ---------------------------------------------------------------- NGỰC

/**
 * Khung chung cho các biến thể hít đất, quay nghiêng.
 * Đếm theo góc khuỷu, nhận xét độ thẳng của thân (vai - hông - [useKnees] ? gối : cổ chân).
 */
abstract class PushUpBase(
    override val id: String,
    override val name: String,
    override val setupHint: String,
    /** Thân nghiêng quá góc này so với mặt sàn thì coi như chưa vào tư thế. */
    private val maxTilt: Double,
    private val positionMessage: String,
    private val useKnees: Boolean = false,
    override val partialRepMessage: String = "Xuống sâu hơn, ngực gần chạm sàn",
) : Exercise() {
    override val group = MuscleGroup.CHEST
    override val cameraView = CameraView.SIDE

    override val startThreshold = 150.0
    override val peakThreshold = 95.0
    override val attemptThreshold = 130.0
    override val peakIsLower = true

    override val keyJoints = super.keyJoints + setOf(Landmark.LEFT_HIP, Landmark.RIGHT_HIP) +
        if (useKnees) setOf(Landmark.LEFT_KNEE, Landmark.RIGHT_KNEE) else setOf(Landmark.LEFT_ANKLE, Landmark.RIGHT_ANKLE)

    override fun measure(pose: Pose): Measurement? {
        val s = pose.clearerSide()
        val endIdx = if (useKnees) s.knee else s.ankle
        if (!pose.isVisible(s.shoulder, s.elbow, s.wrist, s.hip, endIdx)) return null
        val shoulder = pose[s.shoulder]
        val hip = pose[s.hip]
        val end = pose[endIdx]
        return Measurement(
            primary = angle(shoulder, pose[s.elbow], pose[s.wrist]),
            extras = mapOf(
                BODY to angle(shoulder, hip, end),
                HIP_SAG to offsetBelowLine(hip, shoulder, end),
                TORSO_TILT to angleFromHorizontal(shoulder, end),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(TORSO_TILT) > maxTilt) positionMessage else null

    override fun frameIssues(m: Measurement): List<FormIssue> {
        if (m.extras.getValue(BODY) >= 160) return emptyList()
        return if (m.extras.getValue(HIP_SAG) > 0) {
            listOf(FormIssue("hip_sag", "Hông bị võng, siết bụng và mông"))
        } else {
            listOf(FormIssue("hip_pike", "Hông nhô cao, hạ hông cho người thẳng"))
        }
    }

    companion object {
        const val BODY = "body"          // góc vai-hông-cổ chân (hoặc gối), 180 = thẳng
        const val HIP_SAG = "hipSag"     // >0: hông võng xuống, <0: hông nhô lên
        const val TORSO_TILT = "tilt"    // độ lệch của thân so với phương ngang
    }
}

/** Hít đất thường. */
object PushUp : PushUpBase(
    id = "push_up",
    name = "Hít đất (Push-up)",
    setupHint = "Đặt điện thoại dưới sàn, cách 2–3 m, quay nghiêng để thấy cả người từ đầu tới chân.",
    maxTilt = 45.0,
    positionMessage = "Vào tư thế chống đẩy, người song song mặt sàn",
)

/** Hít đất chống gối: nhẹ hơn, cho người mới tập. */
object KneePushUp : PushUpBase(
    id = "knee_push_up",
    name = "Hít đất chống gối (Knee push-up)",
    setupHint = "Đặt điện thoại dưới sàn, cách 2 m, quay nghiêng để thấy từ đầu tới gối.",
    maxTilt = 50.0,
    positionMessage = "Chống gối và tay xuống sàn, thân thẳng từ vai tới gối",
    useKnees = true,
)

/** Hít đất tay chống ghế/bàn: thân nghiêng lên, tập phần ngực dưới, dễ hơn hít đất thường. */
object InclinePushUp : PushUpBase(
    id = "incline_push_up",
    name = "Hít đất tay chống ghế (Incline push-up)",
    setupHint = "Chống tay lên ghế hoặc bàn chắc chắn. Đặt điện thoại quay nghiêng, cách 2–3 m, thấy cả người.",
    maxTilt = 65.0,
    positionMessage = "Chống tay lên ghế, lùi chân ra sau cho người thẳng",
    partialRepMessage = "Hạ ngực xuống gần chạm ghế",
)

/** Hít đất chân gác ghế: thân nghiêng xuống, tập phần ngực trên, khó hơn hít đất thường. */
object DeclinePushUp : PushUpBase(
    id = "decline_push_up",
    name = "Hít đất chân gác ghế (Decline push-up)",
    setupHint = "Gác chân lên ghế, tay chống sàn. Đặt điện thoại quay nghiêng, cách 2–3 m, thấy cả người.",
    maxTilt = 45.0,
    positionMessage = "Gác chân lên ghế, tay chống sàn, người thẳng",
)

/** Chống đẩy xà kép nghiêng người về trước (Chest dip), quay nghiêng. */
object ChestDip : Exercise() {
    override val id = "chest_dip"
    override val name = "Chống xà kép (Chest dip)"
    override val group = MuscleGroup.CHEST
    override val cameraView = CameraView.SIDE
    override val setupHint = "Đặt điện thoại quay nghiêng với xà kép, cách 2–3 m, thấy từ đầu tới gối."

    override val startThreshold = 150.0
    override val peakThreshold = 100.0
    override val attemptThreshold = 130.0
    override val peakIsLower = true
    override val partialRepMessage = "Hạ người xuống tới khi khuỷu tay vuông góc"

    override val keyJoints = super.keyJoints + setOf(Landmark.LEFT_HIP, Landmark.RIGHT_HIP)

    const val LEAN = "lean"              // thân nghiêng so với phương thẳng đứng
    const val WRIST_BELOW = "wristBelow" // cổ tay thấp hơn vai (theo chiều dài thân)

    override fun measure(pose: Pose): Measurement? {
        val s = pose.clearerSide()
        if (!pose.isVisible(s.shoulder, s.elbow, s.wrist, s.hip)) return null
        val torso = distance(pose[s.shoulder], pose[s.hip]).coerceAtLeast(1f)
        return Measurement(
            primary = angle(pose[s.shoulder], pose[s.elbow], pose[s.wrist]),
            extras = mapOf(
                LEAN to angleFromVertical(pose[s.hip], pose[s.shoulder]),
                WRIST_BELOW to ((pose[s.wrist].y - pose[s.shoulder].y) / torso).toDouble(),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? = when {
        m.extras.getValue(LEAN) > 60 -> "Chống hai tay lên xà kép, người gần thẳng đứng"
        m.extras.getValue(WRIST_BELOW) < -0.3 -> "Chống hai tay lên xà kép để bắt đầu"
        else -> null
    }

    override fun frameIssues(m: Measurement): List<FormIssue> =
        if (m.extras.getValue(LEAN) < 10) {
            listOf(FormIssue("upright", "Nghiêng người về trước một chút để tập vào ngực"))
        } else {
            emptyList()
        }

    override fun repIssues(stats: RepStats): List<FormIssue> =
        if (stats.primaryMin < 60) listOf(FormIssue("too_deep", "Đừng hạ quá sâu, dễ đau vai")) else emptyList()
}

/** Nằm đẩy ngực tạ đơn trên ghế hoặc sàn, quay nghiêng. */
object DumbbellChestPress : Exercise() {
    override val id = "dumbbell_chest_press"
    override val name = "Nằm đẩy ngực tạ đơn (Dumbbell press)"
    override val group = MuscleGroup.CHEST
    override val cameraView = CameraView.SIDE
    override val setupHint = "Nằm ngửa trên ghế hoặc sàn. Đặt điện thoại ngang tầm ghế, quay nghiêng, cách 2 m."

    override val startThreshold = 150.0
    override val peakThreshold = 100.0
    override val attemptThreshold = 125.0
    override val peakIsLower = true
    override val partialRepMessage = "Hạ tạ xuống sâu hơn, khuỷu ngang thân"

    override val keyJoints = super.keyJoints + setOf(Landmark.LEFT_HIP, Landmark.RIGHT_HIP)

    const val TORSO_TILT = "tilt"       // thân so với phương ngang, 0 = nằm phẳng
    const val FOREARM = "forearm"       // cẳng tay lệch khỏi phương thẳng đứng

    override fun measure(pose: Pose): Measurement? {
        val s = pose.clearerSide()
        if (!pose.isVisible(s.shoulder, s.elbow, s.wrist, s.hip)) return null
        return Measurement(
            primary = angle(pose[s.shoulder], pose[s.elbow], pose[s.wrist]),
            extras = mapOf(
                TORSO_TILT to angleFromHorizontal(pose[s.hip], pose[s.shoulder]),
                FOREARM to angleFromVertical(pose[s.elbow], pose[s.wrist]),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(TORSO_TILT) > 40) "Nằm ngửa trên ghế hoặc sàn để bắt đầu" else null

    override fun frameIssues(m: Measurement): List<FormIssue> =
        if (m.primary < 140 && m.extras.getValue(FOREARM) > 30) {
            listOf(FormIssue("forearm", "Giữ cẳng tay thẳng đứng, cổ tay ngay trên khuỷu"))
        } else {
            emptyList()
        }
}

/**
 * Ép ngực đứng với dây kháng lực hoặc cáp (Standing chest fly), quay chính diện.
 * Số đo chính là khoảng cách hai cổ tay chia bề rộng vai: dang rộng ≈ 2,5, khép trước ngực ≈ 0,5.
 */
object StandingChestFly : Exercise() {
    override val id = "standing_chest_fly"
    override val name = "Ép ngực đứng dây kháng lực (Chest fly)"
    override val group = MuscleGroup.CHEST
    override val cameraView = CameraView.FRONT
    override val setupHint = "Đứng đối diện camera, cách 2–3 m, thấy rõ từ đầu tới hông và hai tay khi dang rộng."

    override val startThreshold = 2.1
    override val peakThreshold = 1.0
    override val attemptThreshold = 1.6
    override val peakIsLower = true
    override val partialRepMessage = "Khép hai tay sát vào nhau trước ngực"
    override val minRepDurationMs = 1200L
    override val primaryIsAngle = false

    const val ELBOW = "elbow"            // góc khuỷu nhỏ hơn trong hai tay
    const val WRIST_DROP = "wristDrop"   // cổ tay thấp hơn vai (theo bề rộng vai)
    const val HEIGHT_DIFF = "heightDiff" // hai cổ tay lệch cao thấp

    override fun measure(pose: Pose): Measurement? {
        val l = Side.LEFT
        val r = Side.RIGHT
        if (!pose.isVisible(l.shoulder, l.elbow, l.wrist, r.shoulder, r.elbow, r.wrist)) return null
        val width = pose.shoulderWidth().coerceAtLeast(1f)
        val shoulderY = (pose[l.shoulder].y + pose[r.shoulder].y) / 2
        val wristY = (pose[l.wrist].y + pose[r.wrist].y) / 2
        return Measurement(
            primary = (distance(pose[l.wrist], pose[r.wrist]) / width).toDouble(),
            extras = mapOf(
                ELBOW to minOf(
                    angle(pose[l.shoulder], pose[l.elbow], pose[l.wrist]),
                    angle(pose[r.shoulder], pose[r.elbow], pose[r.wrist]),
                ),
                WRIST_DROP to ((wristY - shoulderY) / width).toDouble(),
                HEIGHT_DIFF to (abs(pose[l.wrist].y - pose[r.wrist].y) / width).toDouble(),
            ),
        )
    }

    override fun positionHint(m: Measurement): String? =
        if (m.extras.getValue(WRIST_DROP) > 1.6) "Dang hai tay ngang ngực để bắt đầu" else null

    override fun frameIssues(m: Measurement): List<FormIssue> = buildList {
        if (m.extras.getValue(ELBOW) < 120) add(FormIssue("bent_elbow", "Giữ tay hơi cong cố định, đừng gập khuỷu như đẩy"))
        if (m.extras.getValue(WRIST_DROP) < -0.3) add(FormIssue("too_high", "Hạ tay xuống ngang ngực"))
        if (m.extras.getValue(HEIGHT_DIFF) > 0.5) add(FormIssue("uneven", "Hai tay đang lệch cao thấp"))
    }
}
