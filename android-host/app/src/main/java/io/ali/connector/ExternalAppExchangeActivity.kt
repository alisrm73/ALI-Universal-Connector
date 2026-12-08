package io.ali.connector

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.os.Bundle
import android.view.Gravity
import android.view.View
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * Minimal, explicit Android Sharesheet bridge.
 *
 * It accepts text explicitly shared by another app and can send the reviewed
 * text to another app. It does not inspect another app's private data or
 * execute actions inside the sending/receiving app.
 */
class ExternalAppExchangeActivity : Activity() {
    private var sharedText: String = ""

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        sharedText = readSharedText(intent)
        render()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        sharedText = readSharedText(intent)
        render()
    }

    private fun readSharedText(source: Intent): String {
        if (source.action != Intent.ACTION_SEND ||
            source.type != "text/plain"
        ) return ""
        val value = source.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString().orEmpty()
        return value.take(MAX_SHARED_CHARS)
    }

    private fun render() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(24, 28, 24, 24)
            setBackgroundColor(0xFFF7F9FC.toInt())
        }
        root.addView(TextView(this).apply {
            text = "تبادل المحتوى مع التطبيقات"
            textSize = 21f
            setTextColor(0xFF172B4D.toInt())
            gravity = Gravity.RIGHT
        })
        root.addView(TextView(this).apply {
            text = if (sharedText.isBlank()) {
                "لم يصل نص من تطبيق آخر. افتح مشاركة النص من التطبيق الخارجي واختر Ali Connector."
            } else {
                "استلمنا نصاً من تطبيق خارجي. راجعه قبل مشاركته إلى تطبيق آخر."
            }
            textSize = 13f
            setTextColor(0xFF65748B.toInt())
            gravity = Gravity.RIGHT
            setPadding(0, 12, 0, 16)
        })
        val scroll = ScrollView(this)
        scroll.addView(TextView(this).apply {
            text = sharedText.ifBlank { "لا يوجد محتوى مستلم." }
            textSize = 14f
            setTextColor(0xFF172B4D.toInt())
            gravity = Gravity.TOP or Gravity.RIGHT
            textDirection = View.TEXT_DIRECTION_RTL
            setTextIsSelectable(true)
            setPadding(14, 14, 14, 14)
            setBackgroundColor(android.graphics.Color.WHITE)
        })
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(Button(this).apply {
            text = "مشاركة النص إلى تطبيق آخر"
            isEnabled = sharedText.isNotBlank()
            setOnClickListener { shareToOtherApp() }
        }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = 16 })
        root.addView(Button(this).apply {
            text = "نسخ النص"
            isEnabled = sharedText.isNotBlank()
            setOnClickListener { copyText() }
        }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = 8 })
        root.addView(Button(this).apply {
            text = "إغلاق"
            setOnClickListener { finish() }
        }, LinearLayout.LayoutParams(-1, -2).apply { topMargin = 8 })
        setContentView(root)
    }

    private fun shareToOtherApp() {
        if (sharedText.isBlank()) return
        val outgoing = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_TEXT, sharedText)
        }
        startActivity(Intent.createChooser(outgoing, "مشاركة النص"))
    }

    private fun copyText() {
        if (sharedText.isBlank()) return
        val clipboard = getSystemService(CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText("Ali Connector", sharedText))
        Toast.makeText(this, "تم نسخ النص", Toast.LENGTH_SHORT).show()
    }

    companion object {
        private const val MAX_SHARED_CHARS = 64 * 1024
    }
}
