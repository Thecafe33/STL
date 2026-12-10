package com.stl.gymcoach.core

/** Trạng thái hiển thị sau mỗi khung hình. */
data class CoachUpdate(
    val reps: Int,
    val goodReps: Int,
    val phase: RepCounter.Phase,
    /** Góc chính đã làm mượt, null khi không thấy người. */
    val angle: Double?,
    /** Câu hiển thị liên tục trên màn hình (hướng dẫn hoặc lỗi đang mắc). */
    val status: String?,
    /** Câu cần đọc to một lần (đã chống lặp), null nếu không có gì mới. */
    val announcement: String?,
    /** true nếu [status] là lỗi form (tô đỏ), false nếu là hướng dẫn. */
    val statusIsIssue: Boolean = false,
)

/**
 * Bộ não của huấn luyện viên: nhận pose mỗi khung hình, đếm rep và đưa ra nhận xét.
 * Thuần Kotlin, không phụ thuộc Android, để kiểm thử được trên máy tính.
 */
class WorkoutCoach(
    val exercise: Exercise,
    private val smoother: EmaSmoother = EmaSmoother(),
) {
    var reps = 0
        private set
    var goodReps = 0
        private set

    private val counter = RepCounter(exercise)

    private var lostSinceMs: Long? = null
    private var cameraIssueSince: Long? = null
    private val issueFirstSeen = HashMap<String, Long>()
    private val lastAnnounced = HashMap<String, Long>()
    private val issuesThisRep = HashSet<String>()

    fun update(pose: Pose?, timestampMs: Long): CoachUpdate {
        val cameraHint = pose?.let { exercise.cameraHint(it) }
        val raw = pose?.let { exercise.measure(it) }
        if (raw == null) return onNotVisible(timestampMs, cameraHint)
        lostSinceMs = null

        val m = smooth(raw)

        // Góc camera sai phải kéo dài một lúc mới báo, tránh báo nhầm khi người chỉ xoay nhẹ.
        if (cameraHint == null) {
            cameraIssueSince = null
        } else {
            val since = cameraIssueSince ?: timestampMs.also { cameraIssueSince = it }
            if (timestampMs - since >= CAMERA_PERSIST_MS) {
                counter.reset()
                issueFirstSeen.clear()
                return snapshot(
                    m,
                    status = cameraHint,
                    announcement = announceOnce("camera:$cameraHint", cameraHint, timestampMs, HINT_COOLDOWN_MS),
                )
            }
        }

        exercise.positionHint(m)?.let { hint ->
            counter.reset()
            issueFirstSeen.clear()
            return snapshot(m, status = hint, announcement = announceOnce("hint:$hint", hint, timestampMs, HINT_COOLDOWN_MS))
        }

        var announcement: String? = null
        when (val event = counter.update(m, timestampMs)) {
            is RepCounter.Event.RepCompleted -> {
                reps++
                val issues = exercise.repIssues(event.stats).toMutableList()
                if (event.stats.durationMs < exercise.minRepDurationMs) {
                    issues += FormIssue("tempo", "Chậm lại, kiểm soát động tác")
                }
                val clean = issues.isEmpty() && issuesThisRep.isEmpty()
                if (clean) goodReps++
                issuesThisRep.clear()
                announcement = issues.firstOrNull()
                    ?.let { "$reps. ${it.message}" }
                    ?: reps.toString()
                issues.forEach { lastAnnounced["issue:${it.key}"] = timestampMs }
            }
            RepCounter.Event.PartialRep -> {
                issuesThisRep.clear()
                announcement = announceOnce("partial", exercise.partialRepMessage, timestampMs, ISSUE_COOLDOWN_MS)
            }
            RepCounter.Event.None -> Unit
        }

        // Lỗi tức thời chỉ xét khi đang tập (đã vào vị trí bắt đầu).
        val active = if (counter.phase == RepCounter.Phase.WAITING) emptyList() else exercise.frameIssues(m)
        val activeKeys = active.map { it.key }.toSet()
        issueFirstSeen.keys.retainAll(activeKeys)
        val persistent = active.filter { issue ->
            val first = issueFirstSeen.getOrPut(issue.key) { timestampMs }
            timestampMs - first >= ISSUE_PERSIST_MS
        }
        persistent.forEach { issuesThisRep += it.key }

        val issue = persistent.firstOrNull()
        if (announcement == null && issue != null) {
            announcement = announceOnce("issue:${issue.key}", issue.message, timestampMs, ISSUE_COOLDOWN_MS)
        }

        val status = issue?.message ?: when (counter.phase) {
            RepCounter.Phase.WAITING -> "Vào tư thế bắt đầu"
            else -> null
        }
        return snapshot(m, status = status, announcement = announcement, isIssue = issue != null)
    }

    fun reset() {
        reps = 0
        goodReps = 0
        counter.reset()
        smoother.reset()
        issueFirstSeen.clear()
        issuesThisRep.clear()
        lastAnnounced.clear()
        cameraIssueSince = null
    }

    private fun onNotVisible(timestampMs: Long, cameraHint: String?): CoachUpdate {
        val since = lostSinceMs ?: timestampMs.also { lostSinceMs = it }
        if (timestampMs - since < LOST_GRACE_MS) {
            // Mất dấu chốc lát (bị che, nhoè): giữ nguyên trạng thái.
            return CoachUpdate(reps, goodReps, counter.phase, null, null, null)
        }
        counter.reset()
        smoother.reset()
        issueFirstSeen.clear()
        val msg = cameraHint ?: "Không thấy rõ người. ${exercise.setupHint}"
        val spoken = cameraHint ?: "Không thấy rõ người, hãy chỉnh lại camera"
        val announce = announceOnce("lost", spoken, timestampMs, LOST_COOLDOWN_MS)
        return CoachUpdate(reps, goodReps, counter.phase, null, msg, announce)
    }

    private fun smooth(m: Measurement): Measurement {
        val s = smoother.smooth(m.extras + (PRIMARY to m.primary))
        return Measurement(s.getValue(PRIMARY), s - PRIMARY)
    }

    private fun announceOnce(key: String, message: String, now: Long, cooldownMs: Long): String? {
        val last = lastAnnounced[key]
        if (last != null && now - last < cooldownMs) return null
        lastAnnounced[key] = now
        return message
    }

    private fun snapshot(m: Measurement, status: String?, announcement: String?, isIssue: Boolean = false) =
        CoachUpdate(reps, goodReps, counter.phase, m.primary, status, announcement, isIssue)

    companion object {
        private const val PRIMARY = "__primary"
        const val ISSUE_PERSIST_MS = 300L
        const val ISSUE_COOLDOWN_MS = 4000L
        const val HINT_COOLDOWN_MS = 8000L
        const val LOST_GRACE_MS = 1000L
        const val LOST_COOLDOWN_MS = 8000L
        const val CAMERA_PERSIST_MS = 1000L
    }
}
