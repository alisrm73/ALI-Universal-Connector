package io.ali.connector

import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URLEncoder
import java.net.URL

/**
 * Read-only search against F-Droid's public app search API.
 * Results are metadata and links only; this client never downloads or installs APKs.
 */
internal object FdroidSearchClient {
    data class AppResult(
        val name: String,
        val summary: String,
        val url: String
    )

    fun search(query: String): List<AppResult> {
        val normalized = query.trim()
        require(normalized.length in 1..100) { "أدخل كلمة بحث من 1 إلى 100 حرف." }

        val encoded = URLEncoder.encode(normalized, "UTF-8")
        val connection = (URL("https://search.f-droid.org/api/search_apps?q=$encoded")
            .openConnection() as HttpURLConnection).apply {
            requestMethod = "GET"
            connectTimeout = 10_000
            readTimeout = 12_000
            setRequestProperty("Accept", "application/json")
            setRequestProperty("User-Agent", "AliConnector/1.0")
        }

        try {
            val status = connection.responseCode
            if (status !in 200..299) {
                throw IllegalStateException("خدمة البحث أعادت رمزاً غير ناجح: $status")
            }
            val bytes = connection.inputStream.use { input ->
                val output = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(8192)
                var total = 0
                while (true) {
                    val count = input.read(buffer)
                    if (count < 0) break
                    total += count
                    require(total <= 1_048_576) { "استجابة البحث أكبر من الحد المسموح." }
                    output.write(buffer, 0, count)
                }
                output.toByteArray()
            }
            val apps = JSONObject(String(bytes, Charsets.UTF_8)).optJSONArray("apps")
                ?: return emptyList()
            return (0 until minOf(apps.length(), 20)).mapNotNull { index ->
                val item = apps.optJSONObject(index) ?: return@mapNotNull null
                val name = item.optString("name").trim()
                val summary = item.optString("summary").trim()
                val link = item.optString("url").trim()
                if (name.isBlank() || !link.startsWith("https://f-droid.org/")) {
                    null
                } else {
                    AppResult(name, summary, link)
                }
            }
        } finally {
            connection.disconnect()
        }
    }
}
