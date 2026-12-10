package com.stl.gymcoach.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private const val ARM = 80f

private fun rad(deg: Double) = deg * PI / 180

/** Tạo pose 33 điểm, các điểm không đặt sẽ bị coi là không nhìn thấy. */
private fun pose(vararg pts: Pair<Int, Point>, width: Float = 0f, height: Float = 0f): Pose {
    val list = MutableList(Landmark.COUNT) { Point(0f, 0f, 0f) }
    pts.forEach { (i, p) -> list[i] = p }
    return Pose(list, width, height)
}

/** Khuỷu và cổ tay sao cho góc vai-khuỷu-cổ tay đúng bằng [elbowDeg]. */
private fun arm(shoulder: Point, upperDirDeg: Double, elbowDeg: Double, bendSign: Int = 1): Pair<Point, Point> {
    val ux = sin(rad(upperDirDeg)).toFloat()
    val uy = cos(rad(upperDirDeg)).toFloat()
    val elbow = Point(shoulder.x + ARM * ux, shoulder.y + ARM * uy)
    // Hướng từ khuỷu về vai là -u; xoay nó một góc elbowDeg để ra hướng cẳng tay.
    val a = rad(elbowDeg) * bendSign
    val bx = -ux; val by = -uy
    val fx = (bx * cos(a) - by * sin(a)).toFloat()
    val fy = (bx * sin(a) + by * cos(a)).toFloat()
    return elbow to Point(elbow.x + ARM * fx, elbow.y + ARM * fy)
}

private fun pushUpPose(elbowDeg: Double, hipOffset: Float = 0f, standing: Boolean = false): Pose {
    val shoulder = if (standing) Point(300f, 100f) else Point(100f, 200f)
    val hip = if (standing) Point(300f, 300f) else Point(300f, 200f + hipOffset)
    val ankle = if (standing) Point(300f, 500f) else Point(500f, 200f)
    val (elbow, wrist) = arm(shoulder, 0.0, elbowDeg)
    return pose(
        Landmark.LEFT_SHOULDER to shoulder, Landmark.LEFT_ELBOW to elbow, Landmark.LEFT_WRIST to wrist,
        Landmark.LEFT_HIP to hip, Landmark.LEFT_ANKLE to ankle,
        Landmark.RIGHT_SHOULDER to shoulder.copy(visibility = 0.1f),
    )
}

private fun lateralRaisePose(abductionDeg: Double): Pose {
    val ls = Point(300f, 200f); val rs = Point(200f, 200f)
    val (le, lw) = arm(ls, abductionDeg, 175.0)
    val (re, rw) = arm(rs, -abductionDeg, 175.0, bendSign = -1)
    return pose(
        Landmark.LEFT_SHOULDER to ls, Landmark.LEFT_ELBOW to le, Landmark.LEFT_WRIST to lw,
        Landmark.RIGHT_SHOULDER to rs, Landmark.RIGHT_ELBOW to re, Landmark.RIGHT_WRIST to rw,
        Landmark.LEFT_HIP to Point(300f, 400f), Landmark.RIGHT_HIP to Point(200f, 400f),
    )
}

private fun rowPose(elbowDeg: Double, leanDeg: Double): Pose {
    val hip = Point(300f, 300f)
    val shoulder = Point(hip.x - 200f * sin(rad(leanDeg)).toFloat(), hip.y - 200f * cos(rad(leanDeg)).toFloat())
    val (elbow, wrist) = arm(shoulder, 0.0, elbowDeg)
    return pose(
        Landmark.LEFT_SHOULDER to shoulder, Landmark.LEFT_ELBOW to elbow, Landmark.LEFT_WRIST to wrist,
        Landmark.LEFT_HIP to hip, Landmark.RIGHT_SHOULDER to shoulder.copy(visibility = 0.1f),
    )
}

private fun pullUpPose(elbowDeg: Double, chinOver: Float): Pose {
    val ls = Point(300f, 300f); val rs = Point(200f, 300f)
    // Cánh tay trên chĩa lên trên (180°), cẳng tay gập về phía trong.
    val (le, lw) = arm(ls, 180.0, elbowDeg, bendSign = -1)
    val (re, rw) = arm(rs, 180.0, elbowDeg, bendSign = 1)
    val wristY = (lw.y + rw.y) / 2
    val nose = Point(250f, wristY - chinOver * 100f)
    return pose(
        Landmark.NOSE to nose,
        Landmark.LEFT_SHOULDER to ls, Landmark.LEFT_ELBOW to le, Landmark.LEFT_WRIST to lw,
        Landmark.RIGHT_SHOULDER to rs, Landmark.RIGHT_ELBOW to re, Landmark.RIGHT_WRIST to rw,
        Landmark.LEFT_HIP to Point(290f, 500f), Landmark.RIGHT_HIP to Point(210f, 500f),
    )
}

/** Chạy một chuỗi góc nội suy tuyến tính, mỗi đoạn [frames] khung hình, 33 ms/khung. */
private class Session(val coach: WorkoutCoach) {
    var t = 0L
    val announcements = mutableListOf<String>()
    val statuses = mutableListOf<String>()

    fun hold(p: Pose, frames: Int) = repeat(frames) { feed(p) }

    fun sweep(from: Double, to: Double, frames: Int, make: (Double) -> Pose) {
        for (i in 0..frames) feed(make(from + (to - from) * i / frames))
    }

    fun feed(p: Pose?) {
        val u = coach.update(p, t)
        u.announcement?.let { announcements += it }
        u.status?.let { statuses += it }
        t += 33
    }
}

class GeometryTest {
    @Test
    fun rightAngle() {
        assertEquals(90.0, Geometry.angle(Point(0f, 1f), Point(0f, 0f), Point(1f, 0f)), 1e-6)
    }

    @Test
    fun armHelperProducesRequestedAngle() {
        for (deg in listOf(60.0, 90.0, 135.0, 170.0)) {
            val s = Point(0f, 0f)
            val (e, w) = arm(s, 30.0, deg)
            assertEquals(deg, Geometry.angle(s, e, w), 0.5)
        }
    }
}

class PushUpTest {
    private fun rep(s: Session) {
        s.sweep(170.0, 75.0, 30) { pushUpPose(it) }
        s.sweep(75.0, 170.0, 30) { pushUpPose(it) }
    }

    @Test
    fun countsFullReps() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        repeat(3) { rep(s) }
        s.hold(pushUpPose(170.0), 10)
        assertEquals(3, s.coach.reps)
        assertEquals(3, s.coach.goodReps)
        assertTrue("3" in s.announcements)
    }

    @Test
    fun shallowRepIsNotCountedAndGetsDepthCue() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        s.sweep(170.0, 115.0, 30) { pushUpPose(it) }
        s.sweep(115.0, 170.0, 30) { pushUpPose(it) }
        s.hold(pushUpPose(170.0), 10)
        assertEquals(0, s.coach.reps)
        assertTrue(PushUp.partialRepMessage in s.announcements)
    }

    @Test
    fun jitterAroundThresholdDoesNotCount() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        repeat(60) { i -> s.feed(pushUpPose(if (i % 2 == 0) 145.0 else 158.0)) }
        assertEquals(0, s.coach.reps)
    }

    @Test
    fun saggingHipsAreFlagged() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        s.hold(pushUpPose(170.0, hipOffset = 60f), 20)
        assertTrue(s.announcements.any { "võng" in it }, s.announcements.toString())
    }

    @Test
    fun piking() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        s.hold(pushUpPose(170.0, hipOffset = -60f), 20)
        assertTrue(s.announcements.any { "nhô cao" in it }, s.announcements.toString())
    }

    @Test
    fun badRepIsCountedButNotGood() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        s.sweep(170.0, 75.0, 30) { pushUpPose(it, hipOffset = 60f) }
        s.sweep(75.0, 170.0, 30) { pushUpPose(it, hipOffset = 60f) }
        assertEquals(1, s.coach.reps)
        assertEquals(0, s.coach.goodReps)
    }

    @Test
    fun standingUpDoesNotCount() {
        val s = Session(WorkoutCoach(PushUp))
        s.sweep(170.0, 75.0, 30) { pushUpPose(it, standing = true) }
        s.sweep(75.0, 170.0, 30) { pushUpPose(it, standing = true) }
        assertEquals(0, s.coach.reps)
        assertTrue(s.statuses.any { "chống đẩy" in it })
    }

    @Test
    fun fastRepGetsTempoCue() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 10)
        s.sweep(170.0, 75.0, 8) { pushUpPose(it) }
        s.sweep(75.0, 170.0, 8) { pushUpPose(it) }
        s.hold(pushUpPose(170.0), 10)
        assertEquals(1, s.coach.reps)
        assertTrue(s.announcements.any { "Chậm lại" in it }, s.announcements.toString())
    }

    @Test
    fun losingThePersonWarnsAfterGracePeriod() {
        val s = Session(WorkoutCoach(PushUp))
        s.hold(pushUpPose(170.0), 5)
        repeat(10) { s.feed(null) }
        assertTrue(s.announcements.isEmpty())
        repeat(30) { s.feed(null) }
        assertTrue(s.announcements.any { "Không thấy" in it })
    }
}

class ShoulderExercisesTest {
    @Test
    fun lateralRaiseCountsAndFlagsTooHigh() {
        val s = Session(WorkoutCoach(LateralRaise))
        s.hold(lateralRaisePose(10.0), 10)
        repeat(2) {
            s.sweep(10.0, 85.0, 30) { lateralRaisePose(it) }
            s.sweep(85.0, 10.0, 30) { lateralRaisePose(it) }
        }
        assertEquals(2, s.coach.reps)
        assertEquals(2, s.coach.goodReps)

        s.sweep(10.0, 130.0, 30) { lateralRaisePose(it) }
        s.hold(lateralRaisePose(130.0), 15)
        assertTrue(s.announcements.any { "cao quá vai" in it }, s.announcements.toString())
    }

    @Test
    fun shoulderPressMeasuresElbows() {
        val ls = Point(300f, 200f); val rs = Point(200f, 200f)
        val (le, lw) = arm(ls, 120.0, 90.0, bendSign = 1)
        val (re, rw) = arm(rs, -120.0, 90.0, bendSign = -1)
        val p = pose(
            Landmark.LEFT_SHOULDER to ls, Landmark.LEFT_ELBOW to le, Landmark.LEFT_WRIST to lw,
            Landmark.RIGHT_SHOULDER to rs, Landmark.RIGHT_ELBOW to re, Landmark.RIGHT_WRIST to rw,
        )
        val m = assertNotNull(ShoulderPress.measure(p))
        assertEquals(90.0, m.primary, 0.5)
        assertTrue(ShoulderPress.isInStartZone(m.primary))
    }
}

class BackExercisesTest {
    @Test
    fun rowCountsWhenHinged() {
        val s = Session(WorkoutCoach(BentOverRow))
        s.hold(rowPose(170.0, 50.0), 10)
        repeat(2) {
            s.sweep(170.0, 80.0, 30) { rowPose(it, 50.0) }
            s.sweep(80.0, 170.0, 30) { rowPose(it, 50.0) }
        }
        assertEquals(2, s.coach.reps)
    }

    @Test
    fun rowStandingUprightIsNotCounted() {
        val s = Session(WorkoutCoach(BentOverRow))
        s.sweep(170.0, 80.0, 30) { rowPose(it, 5.0) }
        s.sweep(80.0, 170.0, 30) { rowPose(it, 5.0) }
        assertEquals(0, s.coach.reps)
        assertTrue(s.statuses.any { "Gập người" in it })
    }

    @Test
    fun rowWithBodySwingIsFlagged() {
        val s = Session(WorkoutCoach(BentOverRow))
        s.hold(rowPose(170.0, 60.0), 10)
        s.sweep(0.0, 1.0, 30) { f -> rowPose(170.0 - 90 * f, 60.0 - 30 * f) }
        s.sweep(0.0, 1.0, 30) { f -> rowPose(80.0 + 90 * f, 30.0 + 30 * f) }
        assertEquals(1, s.coach.reps)
        assertTrue(s.announcements.any { "giật người" in it }, s.announcements.toString())
    }

    @Test
    fun pullUpNeedsChinOverBar() {
        val s = Session(WorkoutCoach(PullUp))
        s.hold(pullUpPose(175.0, -1.2f), 10)
        // Rep đủ: cằm qua xà.
        s.sweep(0.0, 1.0, 30) { f -> pullUpPose(175.0 - 105 * f, -1.2f + 1.5f * f.toFloat()) }
        s.sweep(0.0, 1.0, 30) { f -> pullUpPose(70.0 + 105 * f, 0.3f - 1.5f * f.toFloat()) }
        // Rep thiếu: góc khuỷu đủ nhưng cằm dưới xà.
        s.sweep(0.0, 1.0, 30) { f -> pullUpPose(175.0 - 105 * f, -1.2f + 0.8f * f.toFloat()) }
        s.sweep(0.0, 1.0, 30) { f -> pullUpPose(70.0 + 105 * f, -0.4f - 0.8f * f.toFloat()) }
        assertEquals(2, s.coach.reps)
        assertEquals(1, s.coach.goodReps)
        assertTrue(s.announcements.any { "cằm" in it }, s.announcements.toString())
    }
}

private fun kneePushUpPose(elbowDeg: Double): Pose {
    val shoulder = Point(100f, 200f)
    val (elbow, wrist) = arm(shoulder, 0.0, elbowDeg)
    return pose(
        Landmark.LEFT_SHOULDER to shoulder, Landmark.LEFT_ELBOW to elbow, Landmark.LEFT_WRIST to wrist,
        Landmark.LEFT_HIP to Point(300f, 200f), Landmark.LEFT_KNEE to Point(450f, 200f),
    )
}

private fun dipPose(elbowDeg: Double, leanDeg: Double = 25.0): Pose {
    val shoulder = Point(300f, 200f)
    val hip = Point(shoulder.x + 200f * sin(rad(leanDeg)).toFloat(), shoulder.y + 200f * cos(rad(leanDeg)).toFloat())
    val (elbow, wrist) = arm(shoulder, 0.0, elbowDeg)
    return pose(
        Landmark.LEFT_SHOULDER to shoulder, Landmark.LEFT_ELBOW to elbow, Landmark.LEFT_WRIST to wrist,
        Landmark.LEFT_HIP to hip,
    )
}

/** Nằm đẩy ngực nhìn nghiêng: cẳng tay luôn thẳng đứng, góc khuỷu = [elbowDeg]. */
private fun pressPose(elbowDeg: Double, lying: Boolean = true): Pose {
    val shoulder = Point(100f, 300f)
    val hip = if (lying) Point(300f, 300f) else Point(100f, 500f)
    val phi = rad(180 - elbowDeg)
    val elbow = Point(shoulder.x + ARM * sin(phi).toFloat(), shoulder.y - ARM * cos(phi).toFloat())
    val wrist = Point(elbow.x, elbow.y - ARM)
    return pose(
        Landmark.LEFT_SHOULDER to shoulder, Landmark.LEFT_ELBOW to elbow, Landmark.LEFT_WRIST to wrist,
        Landmark.LEFT_HIP to hip,
    )
}

/** Ép ngực nhìn chính diện, [spread] = khoảng cách hai cổ tay / bề rộng vai. */
private fun flyPose(spread: Double): Pose {
    val ls = Point(300f, 200f); val rs = Point(200f, 200f)
    val half = (spread * 50).toFloat()
    val lw = Point(250f + half, 250f); val rw = Point(250f - half, 250f)
    val le = Point((ls.x + lw.x) / 2, 240f); val re = Point((rs.x + rw.x) / 2, 240f)
    return pose(
        Landmark.LEFT_SHOULDER to ls, Landmark.LEFT_ELBOW to le, Landmark.LEFT_WRIST to lw,
        Landmark.RIGHT_SHOULDER to rs, Landmark.RIGHT_ELBOW to re, Landmark.RIGHT_WRIST to rw,
        Landmark.LEFT_HIP to Point(290f, 400f), Landmark.RIGHT_HIP to Point(210f, 400f),
    )
}

class MoreChestExercisesTest {
    private fun reps(coach: WorkoutCoach, from: Double, to: Double, n: Int, make: (Double) -> Pose): Session {
        val s = Session(coach)
        s.hold(make(from), 10)
        repeat(n) {
            s.sweep(from, to, 30, make)
            s.sweep(to, from, 30, make)
        }
        s.hold(make(from), 10)
        return s
    }

    @Test
    fun chestListHasSevenExercises() {
        assertEquals(7, Exercises.chest.size)
        assertTrue(Exercises.chest.all { it.group == MuscleGroup.CHEST })
        assertEquals(Exercises.all.size, Exercises.all.map { it.id }.toSet().size)
    }

    @Test
    fun kneePushUpUsesKnees() {
        val s = reps(WorkoutCoach(KneePushUp), 170.0, 80.0, 2) { kneePushUpPose(it) }
        assertEquals(2, s.coach.reps)
        assertNull(PushUp.measure(kneePushUpPose(170.0)), "hít đất thường cần thấy cổ chân")
    }

    @Test
    fun dipCountsAndWarnsWhenTooDeep() {
        val ok = reps(WorkoutCoach(ChestDip), 170.0, 85.0, 2) { dipPose(it) }
        assertEquals(2, ok.coach.reps)
        assertEquals(2, ok.coach.goodReps)

        val deep = reps(WorkoutCoach(ChestDip), 170.0, 45.0, 1) { dipPose(it) }
        assertEquals(1, deep.coach.reps)
        assertTrue(deep.announcements.any { "quá sâu" in it }, deep.announcements.toString())
    }

    @Test
    fun dumbbellPressCountsOnlyWhenLying() {
        val lying = reps(WorkoutCoach(DumbbellChestPress), 170.0, 85.0, 3) { pressPose(it) }
        assertEquals(3, lying.coach.reps)
        assertEquals(3, lying.coach.goodReps)

        val standing = reps(WorkoutCoach(DumbbellChestPress), 170.0, 85.0, 1) { pressPose(it, lying = false) }
        assertEquals(0, standing.coach.reps)
        assertTrue(standing.statuses.any { "Nằm ngửa" in it })
    }

    @Test
    fun chestFlyCountsBySpread() {
        val s = reps(WorkoutCoach(StandingChestFly), 2.6, 0.5, 2) { flyPose(it) }
        assertEquals(2, s.coach.reps)
        val partial = reps(WorkoutCoach(StandingChestFly), 2.6, 1.4, 1) { flyPose(it) }
        assertEquals(0, partial.coach.reps)
        assertTrue(StandingChestFly.partialRepMessage in partial.announcements)
    }
}

class CameraCheckTest {
    @Test
    fun pushUpFilmedFromFrontAsksToTurnSideways() {
        val s = Session(WorkoutCoach(PushUp))
        fun frontish(elbow: Double): Pose {
            val base = pushUpPose(elbow)
            val pts = base.points.toMutableList()
            pts[Landmark.RIGHT_SHOULDER] = Point(100f, 330f)
            pts[Landmark.RIGHT_HIP] = Point(300f, 330f)
            return Pose(pts)
        }
        s.hold(frontish(170.0), 40)
        s.sweep(170.0, 75.0, 30) { frontish(it) }
        s.sweep(75.0, 170.0, 30) { frontish(it) }
        assertEquals(0, s.coach.reps)
        assertTrue(s.statuses.any { "quay nghiêng" in it }, s.statuses.toString())
    }

    @Test
    fun lateralRaiseFilmedFromSideAsksToFaceCamera() {
        val s = Session(WorkoutCoach(LateralRaise))
        fun sideways(abd: Double): Pose {
            val pts = lateralRaisePose(abd).points.toMutableList()
            pts[Landmark.RIGHT_SHOULDER] = Point(290f, 200f)
            pts[Landmark.RIGHT_HIP] = Point(290f, 400f)
            return Pose(pts)
        }
        s.hold(sideways(10.0), 40)
        assertTrue(s.statuses.any { "đối diện camera" in it }, s.statuses.toString())
    }

    @Test
    fun briefCameraGlitchIsIgnored() {
        val s = Session(WorkoutCoach(LateralRaise))
        s.hold(lateralRaisePose(10.0), 10)
        val pts = lateralRaisePose(10.0).points.toMutableList()
        pts[Landmark.RIGHT_SHOULDER] = Point(290f, 200f)
        pts[Landmark.RIGHT_HIP] = Point(290f, 400f)
        s.hold(Pose(pts), 10) // ~0,33 giây
        assertTrue(s.statuses.none { "đối diện camera" in it })
    }

    @Test
    fun personCutOffAtFrameEdge() {
        val s = Session(WorkoutCoach(PushUp))
        val cut = Pose(pushUpPose(170.0).points, 505f, 600f) // cổ chân ở x=500, sát mép phải
        s.hold(cut, 40)
        assertTrue(s.statuses.any { "cắt khỏi khung" in it }, s.statuses.toString())

        val ok = Session(WorkoutCoach(PushUp))
        ok.hold(Pose(pushUpPose(170.0).points, 800f, 600f), 40)
        assertTrue(ok.statuses.none { "cắt khỏi khung" in it })
    }
}

class SmoothingTest {
    @Test
    fun emaConverges() {
        val ema = EmaSmoother(0.5)
        assertEquals(0.0, ema.smooth(mapOf("a" to 0.0)).getValue("a"))
        var v = 0.0
        repeat(20) { v = ema.smooth(mapOf("a" to 100.0)).getValue("a") }
        assertTrue(abs(v - 100.0) < 0.01)
        assertNull(EmaSmoother().smooth(emptyMap()).get("a"))
    }
}
