package com.stl.gymcoach

import androidx.annotation.ColorRes
import androidx.annotation.DrawableRes
import com.stl.gymcoach.core.MuscleGroup

/** Mỗi nhóm cơ một dải màu, theo phong cách thẻ gradient trong ảnh tham khảo. */
@get:DrawableRes
val MuscleGroup.cardBackground: Int
    get() = when (this) {
        MuscleGroup.CHEST -> R.drawable.bg_card_chest
        MuscleGroup.SHOULDERS -> R.drawable.bg_card_shoulders
        MuscleGroup.BACK -> R.drawable.bg_card_back
    }

@get:ColorRes
val MuscleGroup.accent: Int
    get() = when (this) {
        MuscleGroup.CHEST -> R.color.chest_top
        MuscleGroup.SHOULDERS -> R.color.shoulders_top
        MuscleGroup.BACK -> R.color.back_top
    }
