package com.stl.gymcoach.core

/**
 * Máy trạng thái đếm rep dựa trên góc chính của bài tập.
 *
 * WAITING → AT_START (vào vùng bắt đầu) → MOVING (rời vùng bắt đầu) → AT_PEAK (tới đỉnh)
 * → quay lại vùng bắt đầu = 1 rep. Có vùng đệm giữa ngưỡng bắt đầu và ngưỡng đỉnh
 * nên rung nhẹ quanh một ngưỡng không gây đếm nhầm.
 */
class RepCounter(private val exercise: Exercise) {
    enum class Phase { WAITING, AT_START, MOVING, AT_PEAK }

    sealed interface Event {
        data object None : Event
        data class RepCompleted(val stats: RepStats) : Event
        data object PartialRep : Event
    }

    var phase: Phase = Phase.WAITING
        private set

    private var repStart = 0L
    private var pastAttempt = false
    private var primaryMin = Double.MAX_VALUE
    private var primaryMax = -Double.MAX_VALUE
    private val extrasMin = HashMap<String, Double>()
    private val extrasMax = HashMap<String, Double>()

    fun reset() {
        phase = Phase.WAITING
    }

    fun update(m: Measurement, timestampMs: Long): Event {
        val v = m.primary
        return when (phase) {
            Phase.WAITING -> {
                if (exercise.isInStartZone(v)) phase = Phase.AT_START
                Event.None
            }
            Phase.AT_START -> {
                if (!exercise.isInStartZone(v)) {
                    beginRep(timestampMs)
                    track(m)
                    phase = if (exercise.isInPeakZone(v)) Phase.AT_PEAK else Phase.MOVING
                }
                Event.None
            }
            Phase.MOVING -> {
                track(m)
                when {
                    exercise.isInPeakZone(v) -> {
                        phase = Phase.AT_PEAK
                        Event.None
                    }
                    exercise.isInStartZone(v) -> {
                        phase = Phase.AT_START
                        if (pastAttempt) Event.PartialRep else Event.None
                    }
                    else -> Event.None
                }
            }
            Phase.AT_PEAK -> {
                track(m)
                if (exercise.isInStartZone(v)) {
                    phase = Phase.AT_START
                    Event.RepCompleted(stats(timestampMs))
                } else {
                    Event.None
                }
            }
        }
    }

    private fun beginRep(timestampMs: Long) {
        repStart = timestampMs
        pastAttempt = false
        primaryMin = Double.MAX_VALUE
        primaryMax = -Double.MAX_VALUE
        extrasMin.clear()
        extrasMax.clear()
    }

    private fun track(m: Measurement) {
        if (exercise.isPastAttempt(m.primary)) pastAttempt = true
        primaryMin = minOf(primaryMin, m.primary)
        primaryMax = maxOf(primaryMax, m.primary)
        for ((k, value) in m.extras) {
            extrasMin[k] = minOf(extrasMin[k] ?: value, value)
            extrasMax[k] = maxOf(extrasMax[k] ?: value, value)
        }
    }

    private fun stats(endMs: Long) = RepStats(
        primaryMin = primaryMin,
        primaryMax = primaryMax,
        extrasMin = extrasMin.toMap(),
        extrasMax = extrasMax.toMap(),
        durationMs = endMs - repStart,
    )
}
