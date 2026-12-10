package com.stl.gymcoach

import android.content.Context
import android.speech.tts.TextToSpeech
import java.util.Locale

/** Đọc nhận xét bằng giọng tiếng Việt. Nếu máy không có giọng Việt thì im lặng và báo qua [onUnavailable]. */
class VoiceCoach(context: Context, private val onUnavailable: () -> Unit) : TextToSpeech.OnInitListener {
    private val tts = TextToSpeech(context.applicationContext, this)
    private var ready = false
    var enabled = true

    override fun onInit(status: Int) {
        if (status != TextToSpeech.SUCCESS) {
            onUnavailable()
            return
        }
        val result = tts.setLanguage(Locale("vi", "VN"))
        if (result == TextToSpeech.LANG_MISSING_DATA || result == TextToSpeech.LANG_NOT_SUPPORTED) {
            onUnavailable()
            return
        }
        tts.setSpeechRate(1.1f)
        ready = true
    }

    fun say(text: String) {
        if (!ready || !enabled) return
        tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, text.hashCode().toString())
    }

    fun shutdown() {
        tts.stop()
        tts.shutdown()
    }
}
