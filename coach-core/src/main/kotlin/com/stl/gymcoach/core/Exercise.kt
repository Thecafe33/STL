package com.stl.gymcoach.core

enum class MuscleGroup(val label: String) {
    CHEST("Ngực"),
    SHOULDERS("Vai"),
    BACK("Lưng"),
}

/** Hướng đặt camera để nhận diện tốt nhất. */
enum class CameraView(val label: String) {
    SIDE("Quay nghiêng"),
    FRONT("Quay chính diện"),
}

/**
 * Số đo của một khung hình. [primary] là góc dùng để đếm rep,
 * [extras] là các số đo phụ dùng để nhận xét form.
 */
data class Measurement(
    val primary: Double,
    val extras: Map<String, Double> = emptyMap(),
)

/** Lỗi form. [key] dùng để chống lặp, [message] là câu nói/hiển thị cho người tập. */
data class FormIssue(val key: String, val message: String)

/** Khoảng min..max của các số đo trong một rep, cùng thời lượng rep. */
data class RepStats(
    val primaryMin: Double,
    val primaryMax: Double,
    val extrasMin: Map<String, Double>,
    val extrasMax: Map<String, Double>,
    val durationMs: Long,
)

/**
 * Định nghĩa một bài tập theo kiểu dựa trên góc khớp.
 *
 * Một rep đi từ vùng "bắt đầu" ([startThreshold]) tới vùng "đỉnh" ([peakThreshold]) rồi quay về.
 * [peakIsLower] = true nghĩa là góc nhỏ đi khi tới đỉnh (ví dụ hít đất: khuỷu gập lại).
 * Nếu người tập rời vùng bắt đầu quá [attemptThreshold] nhưng chưa tới đỉnh mà đã quay về,
 * đó là rep thiếu biên độ và sẽ nhận nhắc nhở [partialRepMessage].
 */
abstract class Exercise {
    abstract val id: String
    abstract val name: String
    abstract val group: MuscleGroup
    abstract val cameraView: CameraView
    abstract val setupHint: String

    abstract val startThreshold: Double
    abstract val peakThreshold: Double
    abstract val attemptThreshold: Double
    abstract val peakIsLower: Boolean
    abstract val partialRepMessage: String

    /** Các khớp quan trọng của bài, được tô màu nổi trên khung xương. */
    open val keyJoints: Set<Int> = setOf(
        Landmark.LEFT_SHOULDER, Landmark.RIGHT_SHOULDER,
        Landmark.LEFT_ELBOW, Landmark.RIGHT_ELBOW,
        Landmark.LEFT_WRIST, Landmark.RIGHT_WRIST,
    )

    /** Thời lượng rep tối thiểu; nhanh hơn sẽ bị nhắc chậm lại. */
    open val minRepDurationMs: Long = 1000L

    /** Trả về null nếu không thấy đủ các khớp cần thiết. */
    abstract fun measure(pose: Pose): Measurement?

    /** Người tập đã vào đúng tư thế để bắt đầu chưa; trả về câu hướng dẫn nếu chưa. */
    open fun positionHint(m: Measurement): String? = null

    /** Lỗi form tức thời trong khung hình hiện tại. */
    open fun frameIssues(m: Measurement): List<FormIssue> = emptyList()

    /** Lỗi form tính trên cả một rep vừa hoàn thành. */
    open fun repIssues(stats: RepStats): List<FormIssue> = emptyList()

    fun isInStartZone(value: Double) = if (peakIsLower) value >= startThreshold else value <= startThreshold
    fun isInPeakZone(value: Double) = if (peakIsLower) value <= peakThreshold else value >= peakThreshold
    fun isPastAttempt(value: Double) = if (peakIsLower) value <= attemptThreshold else value >= attemptThreshold
}
