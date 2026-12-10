package com.stl.gymcoach.core

/**
 * Làm mượt theo trung bình trượt hàm mũ (EMA) cho từng giá trị đo theo tên.
 * Giảm rung của điểm khớp giữa các khung hình để bộ đếm rep không đếm nhầm.
 */
class EmaSmoother(private val alpha: Double = 0.4) {
    private val state = HashMap<String, Double>()

    init {
        require(alpha in 0.0..1.0)
    }

    fun smooth(values: Map<String, Double>): Map<String, Double> =
        values.mapValues { (key, value) ->
            val prev = state[key]
            val next = if (prev == null) value else alpha * value + (1 - alpha) * prev
            state[key] = next
            next
        }

    fun reset() = state.clear()
}
