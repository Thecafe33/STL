package com.stl.gymcoach

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.Preview
import androidx.camera.core.resolutionselector.AspectRatioStrategy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import com.google.android.material.dialog.MaterialAlertDialogBuilder
import com.stl.gymcoach.core.CoachUpdate
import com.stl.gymcoach.core.Exercises
import com.stl.gymcoach.core.WorkoutCoach
import com.stl.gymcoach.databinding.ActivityWorkoutBinding
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * Màn hình tập: camera + khung xương, đếm rep và nhận xét form bằng chữ và giọng nói.
 */
class WorkoutActivity : AppCompatActivity() {

    private lateinit var binding: ActivityWorkoutBinding
    private lateinit var coach: WorkoutCoach
    private lateinit var voice: VoiceCoach
    private var detector: PoseDetector? = null
    private lateinit var analysisExecutor: ExecutorService

    private var useFrontCamera = true
    private var lastIssueState = false

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                startCamera()
            } else {
                Toast.makeText(this, R.string.camera_permission_needed, Toast.LENGTH_LONG).show()
                finish()
            }
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        binding = ActivityWorkoutBinding.inflate(layoutInflater)
        setContentView(binding.root)

        val exercise = Exercises.byId(intent.getStringExtra(EXTRA_EXERCISE_ID).orEmpty())
        if (exercise == null) {
            finish()
            return
        }
        coach = WorkoutCoach(exercise)

        binding.title.text = exercise.name
        binding.subtitle.text = "${exercise.group.label} · ${exercise.cameraView.label}"
        binding.repCard.setBackgroundResource(exercise.group.cardBackground)
        binding.overlay.accentColor = ContextCompat.getColor(this, exercise.group.accent)
        binding.feedback.text = exercise.setupHint
        binding.goodReps.text = getString(R.string.good_reps, 0)

        voice = VoiceCoach(this) {
            runOnUiThread { Toast.makeText(this, R.string.tts_missing, Toast.LENGTH_LONG).show() }
        }

        binding.btnBack.setOnClickListener { finish() }
        binding.btnFinish.setOnClickListener { showSummary() }
        binding.btnSwitch.setOnClickListener {
            useFrontCamera = !useFrontCamera
            synchronized(coach) { coach.reset() }
            binding.overlay.clear()
            render(CoachUpdate(0, 0, com.stl.gymcoach.core.RepCounter.Phase.WAITING, null, exercise.setupHint, null))
            startCamera()
        }
        binding.btnVoice.setOnClickListener {
            voice.enabled = !voice.enabled
            binding.btnVoice.setImageResource(if (voice.enabled) R.drawable.ic_volume_on else R.drawable.ic_volume_off)
        }

        analysisExecutor = Executors.newSingleThreadExecutor()
        analysisExecutor.execute {
            try {
                detector = PoseDetector(this, ::onPoseFrame) { msg ->
                    runOnUiThread { binding.feedback.text = getString(R.string.model_error, msg) }
                }
            } catch (e: Exception) {
                runOnUiThread { binding.feedback.text = getString(R.string.model_error, e.message ?: e.toString()) }
            }
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            startCamera()
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun startCamera() {
        val providerFuture = ProcessCameraProvider.getInstance(this)
        providerFuture.addListener({
            val provider = providerFuture.get()
            val ratio = ResolutionSelector.Builder()
                .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                .build()

            val preview = Preview.Builder()
                .setResolutionSelector(ratio)
                .build()
                .also { it.setSurfaceProvider(binding.preview.surfaceProvider) }

            val mirror = useFrontCamera
            val analysis = ImageAnalysis.Builder()
                .setResolutionSelector(ratio)
                .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
                .build()
                .also { a ->
                    a.setAnalyzer(analysisExecutor) { image ->
                        val d = detector
                        if (d == null) image.close() else d.detect(image, mirror)
                    }
                }

            val selector = if (useFrontCamera) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
            try {
                provider.unbindAll()
                provider.bindToLifecycle(this, selector, preview, analysis)
            } catch (e: Exception) {
                Toast.makeText(this, e.message, Toast.LENGTH_LONG).show()
            }
        }, ContextCompat.getMainExecutor(this))
    }

    /** Chạy trên luồng kết quả của MediaPipe. */
    private fun onPoseFrame(frame: PoseFrame) {
        val update = synchronized(coach) { coach.update(frame.pose, frame.timestampMs) }
        update.announcement?.let { voice.say(it) }
        runOnUiThread {
            if (isFinishing || isDestroyed) return@runOnUiThread
            binding.overlay.isIssue = update.statusIsIssue
            binding.overlay.update(frame, coach.exercise.keyJoints)
            render(update)
        }
    }

    private fun render(u: CoachUpdate) {
        binding.reps.text = u.reps.toString()
        binding.goodReps.text = getString(R.string.good_reps, u.goodReps)
        binding.angle.text = u.angle?.let { getString(R.string.angle_value, it.toInt()) } ?: ""

        val text = u.status
        if (text == null) {
            binding.feedback.alpha = 0f
        } else {
            binding.feedback.alpha = 1f
            binding.feedback.text = text
        }
        if (u.statusIsIssue != lastIssueState) {
            lastIssueState = u.statusIsIssue
            binding.feedback.setBackgroundResource(
                if (u.statusIsIssue) R.drawable.bg_glass_issue else R.drawable.bg_glass_dark,
            )
        }
    }

    private fun showSummary() {
        val (reps, good) = synchronized(coach) { coach.reps to coach.goodReps }
        voice.say("Hoàn thành $reps rep")
        MaterialAlertDialogBuilder(this)
            .setTitle(R.string.summary_title)
            .setMessage(getString(R.string.summary_body, coach.exercise.name, reps, good))
            .setPositiveButton(R.string.ok) { _, _ -> finish() }
            .show()
    }

    override fun onDestroy() {
        super.onDestroy()
        if (::voice.isInitialized) voice.shutdown()
        if (::analysisExecutor.isInitialized) {
            analysisExecutor.execute { detector?.close() }
            analysisExecutor.shutdown()
        }
    }

    companion object {
        const val EXTRA_EXERCISE_ID = "exercise_id"
    }
}
