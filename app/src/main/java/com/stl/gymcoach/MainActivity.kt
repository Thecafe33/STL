package com.stl.gymcoach

import android.content.Intent
import android.os.Bundle
import android.view.LayoutInflater
import android.view.View
import android.view.ViewGroup
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import androidx.recyclerview.widget.GridLayoutManager
import androidx.recyclerview.widget.RecyclerView
import com.stl.gymcoach.core.Exercise
import com.stl.gymcoach.core.Exercises
import com.stl.gymcoach.core.MuscleGroup
import com.stl.gymcoach.databinding.ActivityMainBinding
import com.stl.gymcoach.databinding.ItemExerciseBinding
import com.stl.gymcoach.databinding.ItemHeaderBinding

/** Màn hình chọn bài tập: lưới thẻ gradient, lọc theo nhóm cơ ngực / vai / lưng. */
class MainActivity : AppCompatActivity() {

    private var filter: MuscleGroup? = null
    private lateinit var adapter: HomeAdapter

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val binding = ActivityMainBinding.inflate(layoutInflater)
        setContentView(binding.root)

        adapter = HomeAdapter()
        val grid = GridLayoutManager(this, 2)
        grid.spanSizeLookup = object : GridLayoutManager.SpanSizeLookup() {
            override fun getSpanSize(position: Int) = if (position == 0) 2 else 1
        }
        binding.list.layoutManager = grid
        binding.list.adapter = adapter
    }

    private fun visibleExercises(): List<Exercise> =
        Exercises.all.filter { filter == null || it.group == filter }

    private fun open(exercise: Exercise) {
        startActivity(
            Intent(this, WorkoutActivity::class.java)
                .putExtra(WorkoutActivity.EXTRA_EXERCISE_ID, exercise.id),
        )
    }

    private inner class HomeAdapter : RecyclerView.Adapter<RecyclerView.ViewHolder>() {
        private var items = visibleExercises()

        fun refresh() {
            items = visibleExercises()
            notifyDataSetChanged()
        }

        override fun getItemCount() = items.size + 1
        override fun getItemViewType(position: Int) = if (position == 0) HEADER else ITEM

        override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): RecyclerView.ViewHolder {
            val inflater = LayoutInflater.from(parent.context)
            return if (viewType == HEADER) {
                HeaderHolder(ItemHeaderBinding.inflate(inflater, parent, false))
            } else {
                ExerciseHolder(ItemExerciseBinding.inflate(inflater, parent, false))
            }
        }

        override fun onBindViewHolder(holder: RecyclerView.ViewHolder, position: Int) {
            when (holder) {
                is HeaderHolder -> holder.bind()
                is ExerciseHolder -> holder.bind(items[position - 1], position)
            }
        }
    }

    private inner class HeaderHolder(val b: ItemHeaderBinding) : RecyclerView.ViewHolder(b.root) {
        fun bind() {
            b.filters.removeAllViews()
            val options = listOf<MuscleGroup?>(null) + MuscleGroup.entries
            for (option in options) {
                val selected = option == filter
                val chip = TextView(b.root.context).apply {
                    text = option?.label ?: getString(R.string.filter_all)
                    textSize = 14f
                    gravity = android.view.Gravity.CENTER
                    setPadding(0, dp(10), 0, dp(10))
                    setBackgroundResource(if (selected) R.drawable.bg_pill_selected else R.drawable.bg_pill_unselected)
                    setTextColor(
                        ContextCompat.getColor(context, if (selected) R.color.text_on_light else R.color.text_primary),
                    )
                    setOnClickListener {
                        filter = option
                        adapter.refresh()
                    }
                }
                b.filters.addView(chip, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
            }
        }
    }

    private inner class ExerciseHolder(val b: ItemExerciseBinding) : RecyclerView.ViewHolder(b.root) {
        fun bind(exercise: Exercise, position: Int) {
            b.card.setBackgroundResource(exercise.group.cardBackground)
            b.group.text = exercise.group.label
            // Tên tiếng Việt ở dòng chính, tên tiếng Anh trong ngoặc tách xuống dòng phụ.
            val parts = exercise.name.split(" (")
            b.name.text = parts.first()
            b.view.text = buildString {
                if (parts.size > 1) append(parts[1].removeSuffix(")")).append(" · ")
                append(exercise.cameraView.label)
            }
            b.index.text = "%02d".format(position)
            b.root.setOnClickListener { open(exercise) }
        }
    }

    private fun View.dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    companion object {
        private const val HEADER = 0
        private const val ITEM = 1
    }
}
