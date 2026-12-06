package io.ali.connector

import android.app.Activity
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

class MainActivity : Activity() {
    private val blue = Color.rgb(36, 87, 214)
    private val navy = Color.rgb(23, 43, 77)
    private val muted = Color.rgb(101, 116, 139)
    private val backgroundColor = Color.rgb(247, 249, 252)
    private val border = Color.rgb(229, 234, 242)
    private lateinit var content: LinearLayout
    private var selectedTab = 0

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.statusBarColor = backgroundColor
        window.navigationBarColor = Color.WHITE
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        showScreen(0)
    }

    private fun showScreen(tab: Int) {
        selectedTab = tab
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(backgroundColor)
        }

        val scroll = ScrollView(this).apply {
            isFillViewport = true
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(dp(20), dp(18), dp(20), dp(20))
        }
        scroll.addView(content)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(bottomNavigation())
        setContentView(root)

        when (tab) {
            0 -> home()
            1 -> simplePage("التطبيقات", "ستظهر هنا التطبيقات التي يكتشفها النظام بعد تفعيل محرك الاكتشاف.")
            2 -> simplePage("التكاملات", "ستظهر هنا واجهات التكامل وحالات التحقق والموافقة.")
            else -> simplePage("الإعدادات", "إعدادات اللغة والمظهر والأمان ومعلومات التطبيق.")
        }
    }

    private fun home() {
        val header = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        val brand = TextView(this).apply {
            text = "ALI CONNECTOR\nإدارة الاتصالات"
            setTextColor(navy)
            textSize = 19f
            setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.END
        }
        header.addView(brand, LinearLayout.LayoutParams(0, -2, 1f))
        content.addView(header, marginBottom(22))

        card {
            addText("حالة النظام", 18f, navy, true)
            addText("التطبيق الأساسي قيد التجهيز", 14f, muted)
            addText("لم يتم تشغيل المحرك أو ربط الجسر بعد", 13f, muted)
        }

        val discover = Button(this).apply {
            text = "اكتشاف التطبيقات"
            textSize = 16f
            setTextColor(Color.WHITE)
            isAllCaps = false
            background = rounded(blue, 18)
            setOnClickListener {
                Toast.makeText(
                    this@MainActivity,
                    "سيُفعّل الاكتشاف بعد ربط المحرك واختباره.",
                    Toast.LENGTH_LONG
                ).show()
            }
        }
        content.addView(discover, marginBottom(16).apply { height = dp(54) })

        card {
            addText("التطبيقات", 17f, navy, true)
            addText("لم يبدأ الاكتشاف بعد", 13f, muted)
        }
        card {
            addText("التكاملات", 17f, navy, true)
            addText("لا توجد تكاملات معتمدة بعد", 13f, muted)
        }
        card {
            addText("الموافقات", 17f, navy, true)
            addText("لا توجد موافقات مسجلة", 13f, muted)
        }
        card {
            addText("آخر النشاطات", 17f, navy, true)
            addText("لا توجد نشاطات بعد", 13f, muted)
        }
    }

    private fun simplePage(title: String, description: String) {
        addText(title, 24f, navy, true, marginBottom(12))
        card {
            addText(description, 15f, muted)
        }
    }

    private fun card(block: CardBuilder.() -> Unit) {
        val builder = CardBuilder()
        builder.block()
        val card = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(dp(18), dp(16), dp(18), dp(16))
            background = rounded(Color.WHITE, 20, border)
            elevation = dp(1).toFloat()
        }
        builder.items.forEach { (text, size, color, bold) ->
            val view = TextView(this).apply {
                this.text = text
                textSize = size
                setTextColor(color)
                if (bold) setTypeface(typeface, Typeface.BOLD)
                gravity = Gravity.RIGHT
                textDirection = View.TEXT_DIRECTION_RTL
                setPadding(0, dp(3), 0, dp(3))
            }
            card.addView(view)
        }
        content.addView(card, marginBottom(14))
    }

    private inner class CardBuilder {
        val items = mutableListOf<Quad>()
        fun addText(text: String, size: Float, color: Int, bold: Boolean = false) {
            items.add(Quad(text, size, color, bold))
        }
    }

    private data class Quad(val text: String, val size: Float, val color: Int, val bold: Boolean)

    private fun addText(
        text: String,
        size: Float,
        color: Int,
        bold: Boolean = false,
        params: LinearLayout.LayoutParams = marginBottom(8)
    ) {
        val view = TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            if (bold) setTypeface(typeface, Typeface.BOLD)
            gravity = Gravity.RIGHT
            textDirection = View.TEXT_DIRECTION_RTL
        }
        content.addView(view, params)
    }

    private fun bottomNavigation(): View {
        val nav = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setBackgroundColor(Color.WHITE)
            setPadding(dp(4), dp(8), dp(4), dp(8))
        }
        val labels = listOf("الرئيسية", "التطبيقات", "التكاملات", "الإعدادات")
        labels.forEachIndexed { index, label ->
            val button = TextView(this).apply {
                text = label
                textSize = 12f
                gravity = Gravity.CENTER
                setTextColor(if (index == selectedTab) blue else muted)
                setTypeface(typeface, if (index == selectedTab) Typeface.BOLD else Typeface.NORMAL)
                setPadding(dp(2), dp(10), dp(2), dp(10))
                setOnClickListener { showScreen(index) }
            }
            nav.addView(button, LinearLayout.LayoutParams(0, -2, 1f))
        }
        return nav
    }

    private fun rounded(color: Int, radius: Int, stroke: Int? = null) =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
            if (stroke != null) setStroke(dp(1), stroke)
        }

    private fun marginBottom(value: Int) = LinearLayout.LayoutParams(-1, -2).apply {
        bottomMargin = dp(value)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()
}
