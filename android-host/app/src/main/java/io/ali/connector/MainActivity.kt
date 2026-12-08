package io.ali.connector

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.app.AlertDialog
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.text.Editable
import android.text.InputFilter
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.widget.EditText
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject
import io.ali.universalconnector.androidhost.AndroidDiscoveryHost
import io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore
import io.ali.universalconnector.androidhost.AndroidHttpApiConfigStore
import io.ali.universalconnector.androidhost.AndroidMcpHttpConfigStore
import io.ali.universalconnector.androidhost.AndroidKeystoreCredentialProvider
import io.ali.universalconnector.androidhost.trustStoreProtocolForDeclaration
import java.security.MessageDigest
import java.util.concurrent.Executors

class MainActivity : Activity() {
    private val blue = Color.rgb(36, 87, 214)
    private val navy = Color.rgb(23, 43, 77)
    private val muted = Color.rgb(101, 116, 139)
    private val teal = Color.rgb(19, 168, 138)
    private val amber = Color.rgb(242, 181, 68)
    private val red = Color.rgb(217, 67, 67)
    private val page = Color.rgb(247, 249, 252)
    private val border = Color.rgb(229, 234, 242)
    private var selectedTab = 0
    private lateinit var content: LinearLayout
    private val trustStore by lazy { AndroidMcpServiceTrustStore(applicationContext) }
    private val httpApiConfigStore by lazy { AndroidHttpApiConfigStore(applicationContext) }
    private val mcpHttpConfigStore by lazy { AndroidMcpHttpConfigStore(applicationContext) }
    private val httpApiCredentialProvider by lazy { AndroidKeystoreCredentialProvider(applicationContext) }
    private val operationPermissionStore by lazy {
        io.ali.universalconnector.androidhost.AndroidOperationPermissionStore(applicationContext)
    }
    private var activeApprovalDialog: AlertDialog? = null
    private var activeApprovalRequestId: String? = null
    private var activeApprovalTimeout: Runnable? = null
    private var isActivityResumed = false
    private val discoveryHost by lazy {
        AndroidDiscoveryHost(applicationContext) { packageName, interfaceId, protocol ->
            val hostProtocol = trustStoreProtocolForDeclaration(protocol)
            hostProtocol != null &&
                trustStore.resolve(interfaceId, hostProtocol)?.packageName == packageName
        }
    }
    private val discoveryExecutor = Executors.newSingleThreadExecutor()
    private val toolExecutionExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var discoveredApplications: List<Map<String, Any?>> = emptyList()
    private var declaredIntegrations: List<Map<String, Any?>> = emptyList()
    private var discoveryError: String? = null
    private var isDiscovering = false
    private var appSearchQuery = ""
    private var fdroidSearchQuery = ""
    private var fdroidResults: List<FdroidSearchClient.AppResult> = emptyList()
    private var fdroidSearchError: String? = null
    private var isFdroidSearching = false
    private var fdroidResultsView: LinearLayout? = null
    private var fdroidSearchButton: TextView? = null
    private var appResults: LinearLayout? = null
    private var integrationResults: LinearLayout? = null
    private var systemStatusText: TextView? = null
    private var systemStatusDot: View? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        AliConnectorApplication.statusListener = { value ->
            mainHandler.post {
                val color = if (value.contains("متصل") || value.contains("موثوق")) teal else amber
                systemStatusText?.apply {
                    text = value
                    setTextColor(color)
                }
                systemStatusDot?.background = rounded(color, 4)
            }
        }
        AliConnectorApplication.toolCatalogListener = {
            mainHandler.post {
                if (!isFinishing && !isDestroyed && selectedTab == 4) showScreen(4)
            }
        }
        AliConnectorApplication.activityListener = {
            mainHandler.post {
                if (!isFinishing && !isDestroyed && selectedTab == 0) showScreen(0)
            }
        }
        AliConnectorApplication.approvalListener = { request ->
            mainHandler.post {
                if (request == null) {
                    activeApprovalTimeout?.let(mainHandler::removeCallbacks)
                    activeApprovalTimeout = null
                    activeApprovalDialog?.dismiss()
                    activeApprovalDialog = null
                    activeApprovalRequestId = null
                } else {
                    showOperationApprovalDialog(request)
                }
            }
        }
        window.statusBarColor = page
        window.navigationBarColor = Color.WHITE
        window.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
        showSplash()
    }

    override fun onResume() {
        super.onResume()
        isActivityResumed = true
        AliConnectorApplication.pendingOperationApproval?.let(::showOperationApprovalDialog)
    }

    override fun onPause() {
        isActivityResumed = false
        super.onPause()
    }

    override fun onDestroy() {
        AliConnectorApplication.statusListener = null
        AliConnectorApplication.toolCatalogListener = null
        AliConnectorApplication.activityListener = null
        AliConnectorApplication.approvalListener = null
        activeApprovalTimeout?.let(mainHandler::removeCallbacks)
        activeApprovalTimeout = null
        activeApprovalDialog?.dismiss()
        activeApprovalDialog = null
        discoveryExecutor.shutdownNow()
        toolExecutionExecutor.shutdownNow()
        super.onDestroy()
    }

    private fun showSplash() {
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setBackgroundColor(page)
        }
        val brand = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(-1, 0, 1f)
        }
        brand.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_launcher_foreground)
            contentDescription = "ALI CONNECTOR"
            scaleType = ImageView.ScaleType.FIT_CENTER
        }, LinearLayout.LayoutParams(dp(190), dp(150)))
        brand.addView(label("ALI CONNECTOR", 26f, navy, true, Gravity.CENTER).apply {
            letterSpacing = 0.02f
            setPadding(0, dp(18), 0, 0)
        })
        brand.addView(label("Connect • Control • Secure", 15f, muted, false, Gravity.CENTER).apply {
            setPadding(0, dp(24), 0, 0)
        })
        root.addView(brand)
        val footer = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(dp(24), 0, dp(24), dp(132))
        }
        val track = LinearLayout(this).apply {
            background = rounded(border, 8)
            clipToOutline = true
        }
        track.addView(View(this).apply { setBackgroundColor(blue) },
            LinearLayout.LayoutParams(dp(112), dp(6)))
        track.addView(View(this), LinearLayout.LayoutParams(0, dp(6), 1f))
        footer.addView(track, LinearLayout.LayoutParams(dp(190), dp(6)))
        footer.addView(label("جاري التحميل...", 14f, blue, true, Gravity.CENTER).apply {
            setPadding(0, dp(18), 0, 0)
        })
        root.addView(footer)
        root.addView(RibbonView(), LinearLayout.LayoutParams(-1, dp(92)))
        setContentView(root)
        Handler(Looper.getMainLooper()).postDelayed({ showScreen(selectedTab) }, 850)
    }

    private fun showScreen(tab: Int) {
        selectedTab = tab
        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            setBackgroundColor(page)
        }
        val scroll = ScrollView(this).apply {
            isFillViewport = false
            overScrollMode = View.OVER_SCROLL_NEVER
        }
        content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            setPadding(dp(20), dp(28), dp(20), dp(24))
        }
        scroll.addView(content)
        root.addView(scroll, LinearLayout.LayoutParams(-1, 0, 1f))
        root.addView(bottomNavigation())
        setContentView(root)

        when (tab) {
            0 -> home()
            1 -> applications()
            2 -> integrations()
            3 -> settings()
            else -> approvals()
        }
    }

    private fun header() {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
        }
        row.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_launcher_foreground)
            contentDescription = "ALI CONNECTOR"
            scaleType = ImageView.ScaleType.FIT_CENTER
        }, LinearLayout.LayoutParams(dp(52), dp(46)))
        val names = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), 0, 0, 0)
        }
        names.addView(label("Ali Connector", 18f, navy, true, Gravity.START))
        names.addView(label("إدارة الاتصالات", 11f, muted, false, Gravity.START).apply {
            setPadding(0, dp(3), 0, 0)
        })
        row.addView(names, LinearLayout.LayoutParams(0, dp(52), 1f))
        row.addView(IconView("settings", navy), LinearLayout.LayoutParams(dp(24), dp(24)))
        row.setOnClickListener { showScreen(3) }
        content.addView(row, marginBottom(22))
    }


    private fun recordActivitySafely(kind: String, connectorId: String, operation: String) {
        try {
            (application as AliConnectorApplication).activityLogStore.record(kind, connectorId, operation)
            AliConnectorApplication.activityListener?.invoke()
        } catch (_: Exception) {
            // Activity history must not change the result of a security action.
        }
    }

    private fun home() {
        header()
        val status = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            setPadding(dp(16), 0, dp(16), 0)
            background = rounded(Color.WHITE, 18, border)
        }
        val pill = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            background = rounded(Color.rgb(232, 248, 244), 20)
            setPadding(dp(10), dp(7), dp(10), dp(7))
        }
        val runtimeLabel = AliConnectorApplication.runtimeStatusLabel
        val runtimeColor = if (runtimeLabel.contains("متصل") || runtimeLabel.contains("موثوق")) teal else amber
        val runtimeDot = dot(runtimeColor)
        systemStatusDot = runtimeDot
        pill.addView(runtimeDot, LinearLayout.LayoutParams(dp(8), dp(8)))
        val runtimeText = label(runtimeLabel, 11f, runtimeColor, true, Gravity.CENTER).apply {
            setPadding(dp(6), 0, 0, 0)
        }
        systemStatusText = runtimeText
        pill.addView(runtimeText)
        status.addView(pill)
        val spacer = View(this)
        status.addView(spacer, LinearLayout.LayoutParams(0, 1, 1f))
        status.addView(dot(runtimeColor), LinearLayout.LayoutParams(dp(8), dp(8)))
        status.addView(label("حالة النظام", 14f, navy, true, Gravity.END).apply {
            setPadding(dp(8), 0, 0, 0)
        })
        content.addView(status, LinearLayout.LayoutParams(-1, dp(50)).apply { bottomMargin = dp(20) })

        addText("مرحباً بك", 26f, navy, true, marginBottom(4))
        addText("كل أدوات الربط والإدارة في مكان واحد.", 12f, muted, false, marginBottom(18))

        val discover = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            background = rounded(blue, 16)
            setPadding(dp(12), 0, dp(12), 0)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                showScreen(1)
                performDiscovery()
            }
        }
        discover.addView(IconView("search", Color.WHITE), LinearLayout.LayoutParams(dp(22), dp(22)))
        discover.addView(label("اكتشاف التطبيقات", 16f, Color.WHITE, true, Gravity.CENTER).apply {
            setPadding(dp(10), 0, 0, 0)
        })
        content.addView(discover, LinearLayout.LayoutParams(-1, dp(58)).apply { bottomMargin = dp(12) })

        featureRow("التطبيقات", "عرض التطبيقات المكتشفة", blue, "grid", 1)
        featureRow("التكاملات", "إدارة الاتصالات", teal, "plug", 2)
        featureRow("الموافقات", "التحكم بصلاحيات كل عملية", amber, "shield", 4)
        val activity = cardContainer(76)
        val activityHeader = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
        }
        activityHeader.addView(label("آخر النشاطات", 14f, navy, true, Gravity.END))
        activityHeader.addView(IconView("clock", blue), LinearLayout.LayoutParams(dp(20), dp(20)).apply {
            leftMargin = dp(4)
        })
        activity.addView(activityHeader)
        val recentEvents = (application as AliConnectorApplication).activityLogStore.list(5)
        if (recentEvents.isEmpty()) {
            activity.addView(label("لا توجد نشاطات بعد.", 11f, muted, false, Gravity.END).apply {
                setPadding(0, dp(12), 0, 0)
            })
        } else {
            recentEvents.forEachIndexed { index, event ->
                val row = LinearLayout(this).apply {
                    orientation = LinearLayout.VERTICAL
                    layoutDirection = View.LAYOUT_DIRECTION_RTL
                    setPadding(0, dp(10), 0, dp(7))
                }
                val headline = when (event.kind) {
                    "permission_granted" -> "تم منح صلاحية"
                    "permission_revoked" -> "تم إلغاء صلاحية"
                    "approval_approved" -> "تمت الموافقة على التنفيذ"
                    "approval_denied" -> "تم رفض التنفيذ أو انتهت المهلة"
                    "operation_succeeded" -> "نجح تنفيذ العملية"
                    "operation_failed" -> "فشل تنفيذ العملية"
                    "trust_approved" -> "تم اعتماد هوية التكامل"
                    "trust_revoked" -> "تم إلغاء الثقة بالتكامل"
                    else -> "نشاط"
                }
                val detail = listOf(event.connectorId, event.operation)
                    .filter { it.isNotBlank() }.joinToString(" • ")
                val outcomeColor = when (event.kind) {
                    "operation_succeeded", "permission_granted", "approval_approved", "trust_approved" -> teal
                    "operation_failed", "approval_denied", "permission_revoked", "trust_revoked" -> red
                    else -> muted
                }
                row.addView(label(headline, 12f, navy, true, Gravity.END))
                row.addView(label(detail, 10f, muted, false, Gravity.END).apply {
                    setPadding(0, dp(3), 0, 0)
                })
                row.addView(label(
                    android.text.format.DateFormat.getTimeFormat(this).format(java.util.Date(event.timestamp)),
                    10f, outcomeColor, false, Gravity.START
                ).apply { setPadding(0, dp(3), 0, 0) })
                activity.addView(row)
                if (index < recentEvents.lastIndex) {
                    activity.addView(View(this).apply { setBackgroundColor(border) },
                        LinearLayout.LayoutParams(-1, dp(1)))
                }
            }
        }
        content.addView(activity, marginBottom(14))
    }

    private fun applications() {
        header()
        pageHeading("التطبيقات", "التطبيقات التي يسمح Android بعرضها لهذا التطبيق.")
        appSearchQuery = ""
        val searchBox = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            background = rounded(Color.WHITE, 15, border)
            setPadding(dp(15), 0, dp(15), 0)
        }
        val search = EditText(this).apply {
            hint = "ابحث عن تطبيق..."
            textSize = 13f
            setTextColor(navy)
            setHintTextColor(muted)
            background = null
            isSingleLine = true
            gravity = Gravity.RIGHT or Gravity.CENTER_VERTICAL
            textDirection = View.TEXT_DIRECTION_RTL
            setPadding(0, 0, 0, 0)
        }
        searchBox.addView(search, LinearLayout.LayoutParams(0, dp(48), 1f))
        searchBox.addView(IconView("search", blue), LinearLayout.LayoutParams(dp(22), dp(22)))
        content.addView(searchBox, marginBottom(14))
        infoCard("اكتشاف آمن", "عرض المعلومات لا يمنح أي صلاحيات ولا يشغّل التطبيقات.", amber, "shield")
        addText("البحث عبر الإنترنت", 16f, navy, true, marginBottom(8))
        addText("بحث خارجي في دليل F-Droid المجاني. النتائج معلومات وروابط فقط.", 11f, muted, false, marginBottom(10))
        val onlineSearch = EditText(this).apply {
            hint = "ابحث عن تطبيق خارج الهاتف..."
            textSize = 13f
            setTextColor(navy)
            setHintTextColor(muted)
            background = rounded(Color.WHITE, 15, border)
            isSingleLine = true
            gravity = Gravity.RIGHT or Gravity.CENTER_VERTICAL
            textDirection = View.TEXT_DIRECTION_RTL
            setPadding(dp(14), 0, dp(14), 0)
        }
        onlineSearch.setText(fdroidSearchQuery)
        onlineSearch.filters = arrayOf(InputFilter.LengthFilter(100))
        onlineSearch.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                fdroidSearchQuery = s?.toString().orEmpty()
            }
            override fun afterTextChanged(s: Editable?) {}
        })
        content.addView(onlineSearch, LinearLayout.LayoutParams(-1, dp(50)).apply { bottomMargin = dp(8) })
        val searchButton = actionButton(
            if (isFdroidSearching) "جارٍ البحث..." else "بحث على الإنترنت"
        ) {
            searchFdroidApps(onlineSearch.text?.toString().orEmpty())
        } as TextView
        fdroidSearchButton = searchButton
        searchButton.isEnabled = !isFdroidSearching
        searchButton.alpha = if (isFdroidSearching) 0.6f else 1f
        content.addView(searchButton, marginBottom(10))
        fdroidResultsView = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        content.addView(fdroidResultsView)
        renderFdroidResults()
        addText("التطبيقات الموجودة على الهاتف", 16f, navy, true, marginBottom(8))
        content.addView(actionButton("بدء فحص التطبيقات") { performDiscovery() }, marginBottom(14))
        appResults = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        content.addView(appResults)
        renderApplications()
        search.addTextChangedListener(object : TextWatcher {
            override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
            override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {
                appSearchQuery = s?.toString().orEmpty()
                renderApplications()
            }
            override fun afterTextChanged(s: Editable?) {}
        })
    }

    private fun integrations() {
        header()
        pageHeading("التكاملات", "الواجهات التي أعلنت عنها التطبيقات الظاهرة.")
        infoCard("حالة التكاملات", "الإعلان لا يثبت الثقة ولا يسمح بالاتصال تلقائياً.", amber, "shield")
        addText("واجهات HTTPS المعتمدة يدوياً", 15f, navy, true, marginBottom(6))
        addText("أضف تعريف API الرسمي بعد مراجعته. يدعم الاتصال العام أو Bearer Token اختياري محفوظاً في Android Keystore. لا ندعم Headers مخصصة.", 11f, muted, false, marginBottom(10))
        content.addView(actionButton("إضافة واجهة HTTPS") { showHttpApiApprovalDialog() }, marginBottom(10))
        renderApprovedHttpApis()
        addText("خوادم MCP عبر HTTPS", 15f, navy, true, marginBottom(6))
        addText("يمكن الاتصال بالخوادم العامة أو إعداد Bearer Token اختيارياً بعد اعتماد الخادم؛ يُحفظ الرمز في Android Keystore ويُرسل فقط إلى عنوان HTTPS المعتمد. لا ندعم OAuth أو Headers مخصصة.", 11f, muted, false, marginBottom(10))
        content.addView(actionButton("إضافة خادم MCP") { showMcpHttpApprovalDialog() }, marginBottom(10))
        renderApprovedMcpHttpServers()
        content.addView(actionButton("فحص التكاملات") { performDiscovery() }, marginBottom(14))
        integrationResults = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        content.addView(integrationResults)
        renderIntegrations()
    }

    private fun renderApprovedMcpHttpServers() {
        val profiles = try {
            mcpHttpConfigStore.list()
        } catch (_: Exception) {
            emptyList()
        }
        if (profiles.isEmpty()) {
            content.addView(label("لا توجد خوادم MCP معتمدة.", 11f, muted, false, Gravity.RIGHT),
                marginBottom(12))
            return
        }
        profiles.forEach { profile ->
            content.addView(
                resultCard(profile.name, profile.host, "خادم معتمد — اضغط لإلغاء الاعتماد", teal) {
                    AlertDialog.Builder(this)
                        .setTitle("إلغاء اعتماد " + profile.name)
                        .setMessage("سيُوقف التطبيق استخدام هذا الخادم وتُزال أدواته من المحرك.")
                        .setNegativeButton("إبقاء", null)
                        .setPositiveButton("إلغاء الاعتماد") { _, _ ->
                            try {
                                if (profile.hasBearerAuth) {
                                    httpApiCredentialProvider.delete(
                                        "mcp-http:" + profile.id, "user:default", profile.id
                                    )
                                }
                                mcpHttpConfigStore.revoke(profile.id)
                                recordActivitySafely("trust_revoked", profile.id, "mcp_streamable_http")
                                showScreen(2)
                            } catch (failure: Exception) {
                                android.widget.Toast.makeText(this,
                                    failure.message ?: "تعذر إلغاء اعتماد خادم MCP.",
                                    android.widget.Toast.LENGTH_LONG).show()
                            }
                        }
                        .show()
                },
                marginBottom(8)
            )
            content.addView(
                actionButton(if (profile.hasBearerAuth) "تغيير رمز دخول MCP" else "إعداد رمز دخول آمن") {
                    showMcpBearerCredentialDialog(profile)
                },
                marginBottom(6)
            )
            if (profile.hasBearerAuth) {
                content.addView(
                    actionButton("إزالة رمز الدخول") {
                        AlertDialog.Builder(this)
                            .setTitle("إزالة رمز دخول MCP")
                            .setMessage("سيُحذف الرمز من Android Keystore ويعود الخادم للاتصال دون مصادقة.")
                            .setNegativeButton("إبقاء", null)
                            .setPositiveButton("إزالة") { _, _ ->
                                try {
                                    httpApiCredentialProvider.delete(
                                        "mcp-http:" + profile.id, "user:default", profile.id
                                    )
                                    mcpHttpConfigStore.clearBearerAuth(profile.id)
                                    showScreen(2)
                                } catch (failure: Exception) {
                                    android.widget.Toast.makeText(this,
                                        failure.message ?: "تعذر إزالة رمز الدخول.",
                                        android.widget.Toast.LENGTH_LONG).show()
                                }
                            }
                            .show()
                    },
                    marginBottom(10)
                )
            }
        }
    }

    private fun showMcpBearerCredentialDialog(profile: AndroidMcpHttpConfigStore.Profile) {
        val secretInput = EditText(this).apply {
            hint = "رمز الدخول"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            textDirection = View.TEXT_DIRECTION_LTR
            gravity = Gravity.LEFT or Gravity.CENTER_VERTICAL
            isSingleLine = true
            setPadding(dp(12), dp(10), dp(12), dp(10))
            filters = arrayOf(InputFilter.LengthFilter(8192))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(label("سيُحفظ الرمز داخل Android Keystore، ولن يدخل تعريف MCP أو السجلات أو النسخ الاحتياطية. يُرسل فقط إلى عنوان HTTPS المعتمد.", 12f, muted, false, Gravity.RIGHT))
            addView(secretInput, LinearLayout.LayoutParams(-1, dp(52)).apply { topMargin = dp(12) })
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("إعداد Bearer Token — " + profile.name)
            .setView(panel)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("حفظ آمن", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val secret = secretInput.text.toString().toByteArray(Charsets.UTF_8)
                if (secret.isEmpty()) {
                    android.widget.Toast.makeText(this, "أدخل رمز الدخول أولاً.", android.widget.Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val reference = "mcp-http:" + profile.id
                var stored = false
                try {
                    httpApiCredentialProvider.store(reference, "user:default", profile.id, secret)
                    stored = true
                    mcpHttpConfigStore.setBearerAuth(profile.id)
                    recordActivitySafely("trust_approved", profile.id, "mcp_bearer_auth")
                    dialog.dismiss()
                    showScreen(2)
                } catch (failure: Exception) {
                    if (stored) {
                        try {
                            httpApiCredentialProvider.delete(reference, "user:default", profile.id)
                        } catch (_: Exception) {
                            // Preserve the original failure; do not expose credential material.
                        }
                    }
                    android.widget.Toast.makeText(this,
                        failure.message ?: "تعذر حفظ رمز الدخول.",
                        android.widget.Toast.LENGTH_LONG).show()
                } finally {
                    secret.fill(0)
                }
            }
        }
        dialog.show()
    }

    private fun showMcpHttpApprovalDialog() {
        val definition = EditText(this).apply {
            hint = """{
  "id": "docs.mcp",
  "name": "Documentation MCP",
  "version": "1.0.0",
  "config": { "url": "https://mcp.example.com/mcp" }
}"""
            textDirection = View.TEXT_DIRECTION_LTR
            gravity = Gravity.TOP or Gravity.START
            minLines = 6
            maxLines = 10
            setTextSize(11f)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            filters = arrayOf(InputFilter.LengthFilter(64 * 1024))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(label("أدخل عنوان MCP الرسمي بعد مراجعته. يجب أن يكون HTTPS وعلى المنفذ القياسي. هذا القالب توضيحي فقط. يمكن إعداد Bearer Token اختيارياً بعد اعتماد الخادم، ويُحفظ في Android Keystore.", 12f, muted, false, Gravity.RIGHT))
            addView(definition, LinearLayout.LayoutParams(-1, dp(210)).apply { topMargin = dp(10) })
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("اعتماد خادم MCP عبر HTTPS")
            .setView(panel)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("مراجعة واعتماد", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                try {
                    val profile = mcpHttpConfigStore.approve(definition.text.toString())
                    recordActivitySafely("trust_approved", profile.id, "mcp_streamable_http")
                    dialog.dismiss()
                    android.widget.Toast.makeText(this,
                        "تم اعتماد " + profile.name + ". سيحاول المحرك الاتصال واكتشاف الأدوات.",
                        android.widget.Toast.LENGTH_LONG).show()
                    showScreen(2)
                } catch (failure: Exception) {
                    android.widget.Toast.makeText(this,
                        failure.message ?: "تعريف خادم MCP غير صالح.",
                        android.widget.Toast.LENGTH_LONG).show()
                }
            }
        }
        dialog.show()
    }

    private fun renderApprovedHttpApis() {
        val profiles = try {
            httpApiConfigStore.list()
        } catch (_: Exception) {
            emptyList()
        }
        if (profiles.isEmpty()) {
            content.addView(label("لا توجد واجهات HTTPS معتمدة.", 11f, muted, false, Gravity.RIGHT),
                marginBottom(12))
            return
        }
        profiles.forEach { profile ->
            content.addView(
                resultCard(profile.name, profile.host, "تعريف معتمد — اضغط لإلغاء الاعتماد", teal) {
                    AlertDialog.Builder(this)
                        .setTitle("إلغاء اعتماد " + profile.name)
                        .setMessage("سيُوقف التطبيق استخدام هذا التعريف ويُسحب من المحرك.")
                        .setNegativeButton("إبقاء", null)
                        .setPositiveButton("إلغاء الاعتماد") { _, _ ->
                            try {
                                if (profile.hasBearerAuth) {
                                    httpApiCredentialProvider.delete(
                                        "http-api:" + profile.id, "user:default", profile.id
                                    )
                                }
                                httpApiConfigStore.revoke(profile.id)
                                recordActivitySafely("trust_revoked", profile.id, "https_api")
                                showScreen(2)
                            } catch (failure: Exception) {
                                android.widget.Toast.makeText(this,
                                    failure.message ?: "تعذر إلغاء الاعتماد.",
                                    android.widget.Toast.LENGTH_LONG).show()
                            }
                        }
                        .show()
                },
                marginBottom(8)
            )
            content.addView(
                actionButton(if (profile.hasBearerAuth) "تغيير رمز الدخول" else "إعداد رمز دخول آمن") {
                    showBearerCredentialDialog(profile)
                },
                marginBottom(6)
            )
            if (profile.hasBearerAuth) {
                content.addView(
                    actionButton("إزالة رمز الدخول") {
                        AlertDialog.Builder(this)
                            .setTitle("إزالة رمز الدخول")
                            .setMessage("سيُحذف الرمز من Android Keystore ويعود الاتصال دون مصادقة.")
                            .setNegativeButton("إبقاء", null)
                            .setPositiveButton("إزالة") { _, _ ->
                                try {
                                    httpApiCredentialProvider.delete(
                                        "http-api:" + profile.id, "user:default", profile.id
                                    )
                                    httpApiConfigStore.clearBearerAuth(profile.id)
                                    showScreen(2)
                                } catch (failure: Exception) {
                                    android.widget.Toast.makeText(this,
                                        failure.message ?: "تعذر إزالة رمز الدخول.",
                                        android.widget.Toast.LENGTH_LONG).show()
                                }
                            }
                            .show()
                    },
                    marginBottom(10)
                )
            }
        }
    }

    private fun showBearerCredentialDialog(profile: AndroidHttpApiConfigStore.Profile) {
        val secretInput = EditText(this).apply {
            hint = "رمز الدخول"
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            textDirection = View.TEXT_DIRECTION_LTR
            gravity = Gravity.LEFT or Gravity.CENTER_VERTICAL
            isSingleLine = true
            setPadding(dp(12), dp(10), dp(12), dp(10))
            filters = arrayOf(InputFilter.LengthFilter(8192))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(label("سيُحفظ الرمز مشفراً داخل Android Keystore. لن يدخل تعريف API أو السجلات أو النسخ الاحتياطية.", 12f, muted, false, Gravity.RIGHT))
            addView(secretInput, LinearLayout.LayoutParams(-1, dp(52)).apply { topMargin = dp(12) })
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("إعداد Bearer Token — " + profile.name)
            .setView(panel)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("حفظ آمن", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val secret = secretInput.text.toString().toByteArray(Charsets.UTF_8)
                if (secret.isEmpty()) {
                    android.widget.Toast.makeText(this, "أدخل رمز الدخول أولاً.", android.widget.Toast.LENGTH_SHORT).show()
                    return@setOnClickListener
                }
                val reference = "http-api:" + profile.id
                var stored = false
                try {
                    httpApiCredentialProvider.store(reference, "user:default", profile.id, secret)
                    stored = true
                    httpApiConfigStore.setBearerAuth(profile.id)
                    recordActivitySafely("trust_approved", profile.id, "https_bearer_auth")
                    dialog.dismiss()
                    showScreen(2)
                } catch (failure: Exception) {
                    if (stored) {
                        try {
                            httpApiCredentialProvider.delete(reference, "user:default", profile.id)
                        } catch (_: Exception) {
                            // Keep the original error; the credential remains inaccessible unless its profile is enabled.
                        }
                    }
                    android.widget.Toast.makeText(this,
                        failure.message ?: "تعذر حفظ رمز الدخول.",
                        android.widget.Toast.LENGTH_LONG).show()
                } finally {
                    secret.fill(0)
                }
            }
        }
        dialog.show()
    }

    private fun showHttpApiApprovalDialog() {
        val definition = EditText(this).apply {
            hint = """{
  "id": "example.api",
  "name": "Example API",
  "version": "1.0.0",
  "config": { "baseUrl": "https://api.example.com" },
  "operations": [
    {
      "name": "read_status",
      "method": "GET",
      "path": "/status",
      "inputSchema": {
        "type": "object",
        "properties": {},
        "additionalProperties": false
      }
    }
  ]
}"""
            textDirection = View.TEXT_DIRECTION_LTR
            gravity = Gravity.TOP or Gravity.START
            minLines = 10
            maxLines = 16
            setTextSize(11f)
            setPadding(dp(12), dp(10), dp(12), dp(10))
            filters = arrayOf(InputFilter.LengthFilter(64 * 1024))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            addView(label("الصق تعريف API من وثائقه الرسمية بعد التأكد من العنوان والعمليات. المثال الظاهر مجرد قالب ولا يمثل خدمة حقيقية.", 12f, muted, false, Gravity.RIGHT))
            addView(definition, LinearLayout.LayoutParams(-1, dp(260)).apply { topMargin = dp(10) })
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("اعتماد واجهة HTTPS")
            .setView(panel)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("مراجعة واعتماد", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                try {
                    val profile = httpApiConfigStore.approve(definition.text.toString())
                    recordActivitySafely("trust_approved", profile.id, "https_api")
                    dialog.dismiss()
                    android.widget.Toast.makeText(this,
                        "تم اعتماد تعريف " + profile.name + ". سيحاول المحرك اكتشاف عملياته.",
                        android.widget.Toast.LENGTH_LONG).show()
                    showScreen(2)
                } catch (failure: Exception) {
                    android.widget.Toast.makeText(this,
                        failure.message ?: "تعريف API غير صالح.",
                        android.widget.Toast.LENGTH_LONG).show()
                }
            }
        }
        dialog.show()
    }


    private fun approvals() {
        header()
        pageHeading("الموافقات والصلاحيات", "امنح كل عملية على حدة. عمليات الكتابة والإدارة تحتاج موافقة منفصلة عند كل تنفيذ.")
        val catalog = AliConnectorApplication.runtimeToolCatalog
        if (catalog.isEmpty()) {
            content.addView(
                emptyState("shield", amber, "لا توجد عمليات متاحة حالياً",
                    "يجب أن يتصل المحرك بتكامل موثوق ويكتشف أدواته قبل منح أي صلاحية."),
                marginTop(16)
            )
            return
        }
        var operationCount = 0
        catalog.forEach { connector ->
            val connectorId = connector["connectorId"] as? String ?: return@forEach
            val connectorName = connector["name"] as? String ?: connectorId
            addText(connectorName, 15f, navy, true, marginBottom(8))
            val operations = connector["operations"] as? List<*> ?: emptyList<Any>()
            operations.forEach operationLoop@{ rawOperation ->
                val operation = rawOperation as? Map<*, *> ?: return@operationLoop
                val operationId = operation["id"] as? String ?: return@operationLoop
                val access = operation["access"] as? String ?: "read"
                val granted = operationPermissionStore.has("user:default", connectorId, operationId)
                val accessLabel = when (access) {
                    "admin" -> "إدارة"
                    "write" -> "كتابة"
                    else -> "قراءة"
                }
                val explanation = if (access == "read") "$connectorName • $accessLabel"
                    else "$connectorName • $accessLabel • يتطلب موافقة منفصلة لكل تنفيذ"
                val state = if (granted) {
                    if (access == "read") "الصلاحية مفعّلة — اضغط لإلغائها"
                    else "الصلاحية مفعّلة — الموافقة مطلوبة عند كل تنفيذ"
                } else "الصلاحية متوقفة — اضغط لمنحها"
                content.addView(
                    resultCard(operationId, explanation, state, if (granted) teal else muted) {
                        try {
                            if (granted) {
                                operationPermissionStore.revoke("user:default", connectorId, operationId)
                                recordActivitySafely("permission_revoked", connectorId, operationId)
                            } else {
                                operationPermissionStore.grant("user:default", connectorId, operationId)
                                recordActivitySafely("permission_granted", connectorId, operationId)
                            }
                            showScreen(4)
                        } catch (failure: Exception) {
                            android.widget.Toast.makeText(this, failure.message ?: "تعذر تحديث الصلاحية.",
                                android.widget.Toast.LENGTH_LONG).show()
                        }
                    },
                    marginBottom(9)
                )
                content.addView(
                    actionButton("تنفيذ الأداة") {
                        if (!granted) {
                            android.widget.Toast.makeText(
                                this,
                                "امنح صلاحية هذه العملية أولاً.",
                                android.widget.Toast.LENGTH_SHORT
                            ).show()
                        } else {
                            showToolInputDialog(
                                connectorId,
                                connectorName,
                                operationId,
                                operation["description"] as? String ?: "",
                                operation["inputSchema"] as? Map<*, *> ?: emptyMap<String, Any?>()
                            )
                        }
                    },
                    marginBottom(12)
                )
                operationCount++
            }
        }
        if (operationCount == 0) {
            content.addView(emptyState("shield", amber, "لا توجد عمليات معلنة",
                "لم يعلن التكامل الموثوق عن أي عمليات."), marginTop(12))
        }
    }


    private fun showToolInputDialog(
        connectorId: String,
        connectorName: String,
        operationId: String,
        description: String,
        inputSchema: Map<*, *>
    ) {
        val input = EditText(this).apply {
            hint = "{ }"
            setText("{}")
            textDirection = View.TEXT_DIRECTION_LTR
            gravity = Gravity.TOP or Gravity.START
            minLines = 4
            maxLines = 10
            setPadding(dp(12), dp(10), dp(12), dp(10))
            filters = arrayOf(InputFilter.LengthFilter(64 * 1024))
        }
        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(8), dp(20), 0)
            if (description.isNotBlank()) {
                addView(label(description, 12f, muted, false, Gravity.RIGHT))
            }
            addView(label("مخطط المدخلات", 11f, navy, true, Gravity.RIGHT).apply {
                setPadding(0, dp(10), 0, dp(5))
            })
            addView(label(JSONObject(inputSchema.entries.associate { it.key.toString() to it.value }).toString(2),
                10f, muted, false, Gravity.LEFT).apply {
                textDirection = View.TEXT_DIRECTION_LTR
                setPadding(0, 0, 0, dp(8))
            })
            addView(label("أدخل معاملات الأداة بصيغة JSON", 12f, navy, true, Gravity.RIGHT).apply {
                setPadding(0, dp(8), 0, dp(5))
            })
            addView(input, LinearLayout.LayoutParams(-1, dp(132)))
        }
        val dialog = AlertDialog.Builder(this)
            .setTitle("تنفيذ $operationId")
            .setView(panel)
            .setNegativeButton("إلغاء", null)
            .setPositiveButton("إرسال للتنفيذ", null)
            .create()
        dialog.setOnShowListener {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener {
                val arguments = try {
                    jsonObjectToMap(JSONObject(input.text.toString()))
                } catch (_: Exception) {
                    android.widget.Toast.makeText(
                        this, "صيغة JSON غير صحيحة. راجع المدخلات.", android.widget.Toast.LENGTH_LONG
                    ).show()
                    return@setOnClickListener
                }
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).isEnabled = false
                dialog.getButton(AlertDialog.BUTTON_POSITIVE).text = "جارٍ التنفيذ..."
                toolExecutionExecutor.execute {
                    try {
                        val result = (application as AliConnectorApplication).executeTool(
                            connectorId, operationId, "user:default", arguments
                        )
                        mainHandler.post {
                            if (isFinishing || isDestroyed) return@post
                            dialog.dismiss()
                            val rendered = when (result) {
                                is Map<*, *> -> JSONObject(result.entries.associate { it.key.toString() to it.value }).toString(2)
                                is List<*> -> JSONArray(result).toString(2)
                                null -> "null"
                                else -> result.toString()
                            }
                            AlertDialog.Builder(this)
                                .setTitle("نتيجة $operationId")
                                .setMessage(rendered.take(12000))
                                .setPositiveButton("حسناً", null)
                                .show()
                        }
                    } catch (failure: Exception) {
                        mainHandler.post {
                            if (isFinishing || isDestroyed) return@post
                            dialog.dismiss()
                            AlertDialog.Builder(this)
                                .setTitle("تعذر تنفيذ الأداة")
                                .setMessage(failure.message ?: "حدث خطأ أثناء التنفيذ.")
                                .setPositiveButton("حسناً", null)
                                .show()
                        }
                    }
                }
            }
        }
        dialog.show()
    }

    private fun jsonObjectToMap(json: JSONObject): Map<String, Any?> {
        val result = linkedMapOf<String, Any?>()
        val keys = json.keys()
        while (keys.hasNext()) {
            val key = keys.next()
            result[key] = jsonValueToNative(json.get(key))
        }
        return result
    }

    private fun jsonValueToNative(value: Any?): Any? = when (value) {
        JSONObject.NULL -> null
        is JSONObject -> jsonObjectToMap(value)
        is JSONArray -> (0 until value.length()).map { jsonValueToNative(value.get(it)) }
        else -> value
    }

    private fun showOperationApprovalDialog(approval: Map<String, Any?>) {
        if (!isActivityResumed || isFinishing || isDestroyed) return
        val requestId = approval["requestId"] as? String ?: return
        if (activeApprovalRequestId == requestId && activeApprovalDialog?.isShowing == true) return
        activeApprovalDialog?.dismiss()
        activeApprovalRequestId = requestId
        val expiresAt = (approval["expiresAt"] as? Number)?.toLong()
            ?: (System.currentTimeMillis() + 60_000L)
        val remainingMs = expiresAt - System.currentTimeMillis()
        if (remainingMs <= 0L) {
            resolveApprovalRequest(requestId, false)
            return
        }
        activeApprovalTimeout?.let(mainHandler::removeCallbacks)
        activeApprovalTimeout = Runnable { resolveApprovalRequest(requestId, false) }
        mainHandler.postDelayed(activeApprovalTimeout!!, remainingMs)
        val connectorName = approval["connectorName"] as? String ?: "تكامل غير معروف"
        val operation = approval["operation"] as? String ?: "عملية غير معروفة"
        val access = when (approval["access"]) {
            "admin" -> "إدارة"
            "read" -> "قراءة"
            else -> "كتابة"
        }
        val scope = approval["resourceScope"]?.let { "\nنطاق المورد: $it" }.orEmpty()
        val message = "$connectorName\nالعملية: $operation\nنوع العملية: $access$scope\n\nهذه موافقة لمرة واحدة فقط. لن تُمنح صلاحيات إضافية."
        val dialog = AlertDialog.Builder(this)
            .setTitle("طلب موافقة على تنفيذ عملية")
            .setMessage(message)
            .setPositiveButton("موافقة لمرة واحدة") { _, _ ->
                resolveApprovalRequest(requestId, true)
            }
            .setNegativeButton("رفض") { _, _ ->
                resolveApprovalRequest(requestId, false)
            }
            .setOnCancelListener {
                resolveApprovalRequest(requestId, false)
            }
            .create()
        activeApprovalDialog = dialog
        dialog.show()
    }


    private fun resolveApprovalRequest(requestId: String, approved: Boolean) {
        activeApprovalTimeout?.let(mainHandler::removeCallbacks)
        activeApprovalTimeout = null
        AliConnectorApplication.resolveOperationApproval(requestId, approved)
    }

    private fun settings() {
        header()
        pageHeading("الإعدادات", "إعدادات التطبيق والأمان.")
        settingRow("اللغة", "العربية • RTL", "grid", blue) {
            showSettingInfo("اللغة", "اللغة الحالية: العربية\nاتجاه العرض: من اليمين إلى اليسار\nلا توجد لغة إضافية مفعّلة حالياً.")
        }
        settingRow("المظهر", "فاتح", "clock", blue) {
            showSettingInfo("المظهر", "المظهر الحالي: فاتح. هذا هو النمط المعتمد حالياً، ولم يتم تفعيل مظهر آخر.")
        }
        settingRow("الأمان", "التخزين الآمن والصلاحيات", "shield", amber) {
            showSecuritySettings()
        }
        settingRow("حول التطبيق", "الإصدار ومعلومات الترخيص", "settings", navy) {
            showAboutApplication()
        }
    }

    private fun showSettingInfo(title: String, message: String) {
        AlertDialog.Builder(this)
            .setTitle(title)
            .setMessage(message)
            .setPositiveButton("حسناً", null)
            .show()
    }

    private fun showSecuritySettings() {
        val grantedOperations = operationPermissionStore.list().size
        val recordedEvents = (application as AliConnectorApplication).activityLogStore.list().size
        val message = listOf(
            "حالة المحرك: ${AliConnectorApplication.runtimeStatusLabel}",
            "صلاحيات العمليات الممنوحة حالياً: $grantedOperations",
            "سجل الأحداث المحفوظة: $recordedEvents من 50",
            "",
            "الحماية تعمل بالرفض الافتراضي: لا تُنفّذ العملية دون صلاحية صريحة.",
            "عمليات الكتابة والإدارة تحتاج موافقة منفصلة عند كل تنفيذ.",
            "سجل النشاطات يحتفظ ببيانات وصفية محدودة ولا يحفظ كلمات المرور أو محتوى الطلبات."
        ).joinToString("\n")
        showSettingInfo("الأمان", message)
    }

    @Suppress("DEPRECATION")
    private fun showAboutApplication() {
        val version = try {
            packageManager.getPackageInfo(packageName, 0).versionName ?: "غير متاح"
        } catch (_: Exception) {
            "غير متاح"
        }
        val message = listOf(
            "Ali Connector",
            "الإصدار: $version",
            "معرّف التطبيق: $packageName",
            "إصدار Android: ${Build.VERSION.SDK_INT}",
            "",
            "معلومات الترخيص: لا يوجد حالياً ملف LICENSE مستقل في جذر المستودع؛ لذلك لا نعرض ترخيصاً غير موثّق."
        ).joinToString("\n")
        showSettingInfo("حول التطبيق", message)
    }

    private fun searchFdroidApps(rawQuery: String) {
        val query = rawQuery.trim()
        if (query.isEmpty()) {
            android.widget.Toast.makeText(this, "اكتب اسم التطبيق أو كلمة للبحث.", android.widget.Toast.LENGTH_SHORT).show()
            return
        }
        if (isFdroidSearching) return
        fdroidSearchQuery = query
        fdroidSearchError = null
        fdroidResults = emptyList()
        isFdroidSearching = true
        updateFdroidSearchButton()
        renderFdroidResults()
        discoveryExecutor.execute {
            try {
                val results = FdroidSearchClient.search(query)
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    fdroidResults = results
                    fdroidSearchError = null
                    isFdroidSearching = false
                    updateFdroidSearchButton()
                    renderFdroidResults()
                }
            } catch (_: Exception) {
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    fdroidResults = emptyList()
                    fdroidSearchError = "تعذر الاتصال بخدمة البحث. تحقق من الإنترنت وحاول مجدداً."
                    isFdroidSearching = false
                    updateFdroidSearchButton()
                    renderFdroidResults()
                }
            }
        }
    }

    private fun updateFdroidSearchButton() {
        fdroidSearchButton?.apply {
            isEnabled = !isFdroidSearching
            text = if (isFdroidSearching) "جارٍ البحث..." else "بحث على الإنترنت"
            alpha = if (isFdroidSearching) 0.6f else 1f
        }
    }

    private fun renderFdroidResults() {
        val target = fdroidResultsView ?: return
        target.removeAllViews()
        if (isFdroidSearching) {
            target.addView(label("جارٍ البحث عبر الإنترنت...", 12f, blue, true, Gravity.CENTER).apply {
                setPadding(0, dp(14), 0, dp(14))
            })
            return
        }
        if (fdroidSearchError != null) {
            target.addView(label(fdroidSearchError!!, 11f, red, false, Gravity.RIGHT).apply {
                setPadding(0, dp(8), 0, dp(12))
            })
            return
        }
        if (fdroidSearchQuery.isNotBlank() && fdroidResults.isEmpty()) {
            target.addView(label("لا توجد نتائج لهذا البحث.", 11f, muted, false, Gravity.CENTER).apply {
                setPadding(0, dp(12), 0, dp(12))
            })
            return
        }
        fdroidResults.forEach { app ->
            target.addView(
                resultCard(
                    app.name,
                    app.summary.ifBlank { "لا يوجد وصف متاح." },
                    "عرض صفحة التطبيق على F-Droid",
                    blue
                ) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(app.url)))
                    } catch (_: Throwable) {
                        android.widget.Toast.makeText(this, "تعذر فتح صفحة التطبيق.", android.widget.Toast.LENGTH_SHORT).show()
                    }
                },
                marginBottom(8)
            )
        }
    }

    private fun performDiscovery() {
        if (isDiscovering) return
        isDiscovering = true
        discoveryError = null
        renderApplications()
        renderIntegrations()
        discoveryExecutor.execute {
            try {
                val applications = discoveryHost.listInstalledApplications()
                val interfaces = discoveryHost.inspectIntegrationInterfaces()
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    discoveredApplications = applications
                    declaredIntegrations = interfaces
                    discoveryError = null
                    isDiscovering = false
                    renderApplications()
                    renderIntegrations()
                    android.widget.Toast.makeText(
                        this,
                        "اكتمل الفحص: ${applications.size} تطبيق ظاهر.",
                        android.widget.Toast.LENGTH_SHORT
                    ).show()
                }
            } catch (_: Throwable) {
                mainHandler.post {
                    if (isFinishing || isDestroyed) return@post
                    discoveryError = "تعذر إكمال فحص التطبيقات والتكاملات."
                    isDiscovering = false
                    renderApplications()
                    renderIntegrations()
                    android.widget.Toast.makeText(
                        this,
                        "تعذر إكمال الفحص. حاول مرة أخرى.",
                        android.widget.Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
    }

    private fun renderApplications() {
        val target = appResults ?: return
        target.removeAllViews()
        if (isDiscovering) {
            target.addView(label("جارٍ فحص التطبيقات...", 13f, blue, true, Gravity.CENTER).apply {
                setPadding(0, dp(20), 0, dp(20))
            })
            return
        }
        val query = appSearchQuery.trim().lowercase()
        val matches = discoveredApplications.filter { app ->
            val name = app["label"] as? String ?: ""
            val packageName = app["packageName"] as? String ?: ""
            query.isEmpty() || name.lowercase().contains(query) || packageName.lowercase().contains(query)
        }
        if (matches.isEmpty()) {
            val title = when {
                discoveryError != null -> "تعذر اكتشاف التطبيقات"
                discoveredApplications.isEmpty() -> "لم يبدأ فحص التطبيقات بعد"
                else -> "لا توجد نتائج مطابقة"
            }
            val subtitle = discoveryError
                ?: if (discoveredApplications.isEmpty()) {
                    "اضغط على زر الفحص لعرض التطبيقات التي يسمح Android باكتشافها."
                } else {
                    "جرّب كلمة بحث أخرى."
                }
            target.addView(emptyState("grid", blue, title, subtitle), marginTop(16))
            return
        }
        val interfacesByPackage = declaredIntegrations.associateBy {
            it["applicationId"] as? String ?: ""
        }
        matches.forEach { app ->
            val packageName = app["packageName"] as? String ?: return@forEach
            val name = app["label"] as? String ?: packageName
            val version = app["versionName"] as? String
            val enabled = app["enabled"] as? Boolean ?: false
            val interfaceCount = (interfacesByPackage[packageName]?.get("interfaces") as? List<*>)?.size ?: 0
            val details = listOfNotNull(
                packageName,
                version?.let { "الإصدار $it" },
                if (enabled) "التطبيق مفعّل" else "التطبيق معطّل",
                if (interfaceCount > 0) "واجهات معلنة: $interfaceCount" else "لا توجد واجهات معلنة"
            ).joinToString(" • ")
            target.addView(
                resultCard(
                    name,
                    details,
                    if (interfaceCount > 0) "توجد واجهة معلنة — اضغط لعرض التفاصيل" else "معلومات اكتشاف فقط — اضغط لمعرفة حالة الربط",
                    if (interfaceCount > 0) teal else muted
                ) {
                    showApplicationDetails(app)
                },
                marginBottom(10)
            )
        }
    }

    private fun showApplicationDetails(application: Map<String, Any?>) {
        val packageName = application["packageName"] as? String ?: return
        val name = application["label"] as? String ?: packageName
        val version = application["versionName"] as? String ?: "غير متاح"
        val enabled = application["enabled"] as? Boolean ?: false
        val launchable = application["launchable"] as? Boolean ?: false
        val interfaces = (declaredIntegrations.firstOrNull {
            it["applicationId"] == packageName
        }?.get("interfaces") as? List<*>)?.mapNotNull { it as? Map<*, *> }.orEmpty()

        val message = buildString {
            append("اسم التطبيق: ").append(name)
            append("\\nمعرّف الحزمة: ").append(packageName)
            append("\\nالإصدار: ").append(version)
            append("\\nالحالة: ").append(if (enabled) "مفعّل على الهاتف" else "معطّل")
            append("\\nإمكانية الفتح: ").append(if (launchable) "لديه واجهة تشغيل" else "لم تُكتشف واجهة تشغيل")
            append("\\n\\nحالة الربط: ")
            if (interfaces.isEmpty()) {
                append("لم تُكتشف واجهة تكامل معلنة لهذا التطبيق.")
                append("\\nهذا يعني أن اسم التطبيق ومعلوماته ظاهرة فقط، وليس أنه متصل.")
                append("\\nيلزم وجود API رسمي أو خدمة تكامل يدعمها التطبيق حتى نتمكن من ربطه مباشرة.")
                append("\\nإذا كان التطبيق يدعم المشاركة، يمكن استخدام المشاركة اليدوية كمسار محدود.")
            } else {
                append("تم العثور على ").append(interfaces.size).append(" واجهة معلنة:")
                interfaces.forEachIndexed { index, declaration ->
                    val id = declaration["id"]?.toString() ?: "بلا معرّف"
                    val protocol = declaration["protocol"]?.toString() ?: "غير معروف"
                    val verified = declaration["verified"] as? Boolean ?: false
                    val detail = declaration["detail"]?.toString()
                    append("\\n\\n").append(index + 1).append(") ").append(id)
                    append("\\nالبروتوكول: ").append(protocol)
                    append("\\nالتحقق: ").append(if (verified) "هوية موثوقة" else "غير موثقة بعد")
                    if (!detail.isNullOrBlank()) append("\\nالتفاصيل: ").append(detail)
                }
                append("\\n\\nملاحظة: إعلان الواجهة أو توثيق هويتها لا يعني اكتمال الاتصال؛ يجب اختبار عملية فعلية مصرح بها.")
            }
        }

        val dialog = AlertDialog.Builder(this)
            .setTitle(name)
            .setMessage(message)
            .setNegativeButton("إغلاق", null)

        if (interfaces.isNotEmpty()) {
            dialog.setPositiveButton("عرض التكاملات") { _, _ -> showScreen(2) }
        }
        dialog.show()
    }

    private fun renderIntegrations() {
        val target = integrationResults ?: return
        target.removeAllViews()
        if (isDiscovering) {
            target.addView(label("جارٍ فحص واجهات التكامل...", 13f, blue, true, Gravity.CENTER).apply {
                setPadding(0, dp(20), 0, dp(20))
            })
            return
        }
        val entries = declaredIntegrations.flatMap { application ->
            val interfaces = application["interfaces"] as? List<*> ?: emptyList<Any>()
            interfaces.mapNotNull { item ->
                val declaration = item as? Map<*, *> ?: return@mapNotNull null
                application to declaration
            }
        }
        if (entries.isEmpty()) {
            val title = if (discoveryError != null) "تعذر فحص التكاملات" else "لا توجد واجهات معلنة"
            val subtitle = discoveryError
                ?: "لم تعلن التطبيقات الظاهرة عن واجهات تكامل مدعومة. هذا لا يعني منح أي صلاحية."
            target.addView(emptyState("plug", blue, title, subtitle), marginTop(16))
            return
        }
        entries.forEach { (application, declaration) ->
            val appName = application["name"] as? String
                ?: application["applicationId"] as? String
                ?: "تطبيق غير معروف"
            val packageName = application["applicationId"] as? String ?: ""
            val interfaceId = declaration["id"] as? String ?: "واجهة بلا معرّف"
            val protocol = declaration["protocol"] as? String ?: "بروتوكول غير معروف"
            val detail = declaration["detail"] as? String
            val verified = declaration["verified"] as? Boolean ?: false
            val serviceClass = declaration["serviceClass"] as? String
            val subtitle = listOfNotNull(
                packageName,
                "المعرّف: $interfaceId",
                "البروتوكول: $protocol",
                detail
            ).joinToString(" • ")
            val trustAction: (() -> Unit)? =
                if (protocol == "android-messenger-mcp" && !serviceClass.isNullOrBlank()) {
                    { manageMcpTrust(packageName, interfaceId, serviceClass) }
                } else {
                    null
                }
            target.addView(
                resultCard(
                    appName,
                    subtitle,
                    if (verified) "موثوق — اضغط لإدارة الثقة" else if (trustAction != null) {
                        "غير موثوق — اضغط لمراجعة الهوية"
                    } else {
                        "غير معتمد — لا يوجد اتصال"
                    },
                    if (verified) teal else amber,
                    trustAction
                ),
                marginBottom(10)
            )
        }
    }

    private fun manageMcpTrust(packageName: String, serverId: String, serviceClass: String) {
        val candidate = try {
            trustStore.inspectCandidate(serverId, "mcp", packageName, serviceClass)
        } catch (failure: Throwable) {
            android.widget.Toast.makeText(
                this,
                failure.message ?: "تعذر التحقق من هوية الخدمة.",
                android.widget.Toast.LENGTH_LONG
            ).show()
            return
        }
        val approved = trustStore.resolve(serverId, "mcp")?.packageName == packageName
        val message = buildString {
            append("الحزمة: ").append(packageName)
            append("\nالخدمة: ").append(serviceClass)
            append("\n\nبصمة شهادة التوقيع SHA-256:")
            append("\n").append(candidate.signingCertificateSha256)
            append("\n\n").append(
                if (approved) {
                    "إلغاء الثقة سيمنع طلبات MCP الجديدة فوراً."
                } else {
                    "الموافقة تثق بهذه الخدمة وبصمة توقيعها فقط. لا تمنح هذه الخطوة صلاحيات تشغيل الأدوات."
                }
            )
        }
        AlertDialog.Builder(this)
            .setTitle(if (approved) "إدارة الثقة" else "مراجعة هوية الخدمة")
            .setMessage(message)
            .setNegativeButton("إغلاق", null)
            .setPositiveButton(if (approved) "إلغاء الثقة" else "الموافقة على الثقة") { _, _ ->
                try {
                    operationPermissionStore.revokeConnector(androidConnectorId(packageName, serverId))
                    if (approved) {
                        trustStore.revoke(serverId, "mcp")
                        recordActivitySafely("trust_revoked", serverId, "mcp")
                    } else {
                        trustStore.approve(candidate)
                        recordActivitySafely("trust_approved", serverId, "mcp")
                    }
                    performDiscovery()
                    android.widget.Toast.makeText(
                        this,
                        if (approved) "تم إلغاء الثقة." else "تم حفظ الموافقة على هوية الخدمة.",
                        android.widget.Toast.LENGTH_SHORT
                    ).show()
                } catch (failure: Throwable) {
                    android.widget.Toast.makeText(
                        this,
                        failure.message ?: "تعذر حفظ تغيير الثقة.",
                        android.widget.Toast.LENGTH_LONG
                    ).show()
                }
            }
            .show()
    }


    private fun androidConnectorId(packageName: String, interfaceId: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$packageName|$interfaceId".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
            .take(32)
        return "android.$digest"
    }

    private fun actionButton(title: String, onClick: () -> Unit): View =
        TextView(this).apply {
            text = title
            textSize = 14f
            setTextColor(Color.WHITE)
            typeface = Typeface.DEFAULT_BOLD
            gravity = Gravity.CENTER
            textDirection = View.TEXT_DIRECTION_RTL
            background = rounded(blue, 14)
            isClickable = true
            isFocusable = true
            setPadding(dp(12), dp(14), dp(12), dp(14))
            setOnClickListener { onClick() }
        }

    private fun resultCard(
        title: String,
        subtitle: String,
        status: String,
        statusColor: Int,
        onClick: (() -> Unit)? = null
    ): View =
        LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            background = rounded(Color.WHITE, 17, border)
            setPadding(dp(15), dp(14), dp(15), dp(14))
            if (onClick != null) {
                isClickable = true
                isFocusable = true
                setOnClickListener { onClick() }
            }
            addView(label(title, 14f, navy, true, Gravity.RIGHT))
            addView(label(subtitle, 10.5f, muted, false, Gravity.RIGHT).apply {
                setPadding(0, dp(7), 0, 0)
            })
            addView(label(status, 11f, statusColor, true, Gravity.RIGHT).apply {
                setPadding(0, dp(8), 0, 0)
            })
        }

    private fun pageHeading(title: String, subtitle: String) {
        addText(title, 24f, navy, true, marginBottom(4))
        addText(subtitle, 12f, muted, false, marginBottom(20))
    }

    private fun featureRow(title: String, subtitle: String, color: Int, icon: String, destination: Int) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            background = rounded(Color.WHITE, 18, border)
            setPadding(dp(16), 0, dp(14), 0)
            isClickable = true
            isFocusable = true
            setOnClickListener {
                if (destination >= 0) {
                    showScreen(destination)
                } else {
                    android.widget.Toast.makeText(
                        this@MainActivity,
                        "لا توجد طلبات موافقة حالياً.",
                        android.widget.Toast.LENGTH_SHORT
                    ).show()
                }
            }
        }
        row.addView(IconView("chevron", muted), LinearLayout.LayoutParams(dp(18), dp(18)))
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL or Gravity.RIGHT
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(dp(12), 0, dp(12), 0)
        }
        text.addView(label(title, 15f, navy, true, Gravity.RIGHT))
        text.addView(label(subtitle, 11f, muted, false, Gravity.RIGHT).apply {
            setPadding(0, dp(7), 0, 0)
        })
        row.addView(text, LinearLayout.LayoutParams(0, -1, 1f))
        row.addView(View(this).apply { background = rounded(color, 15) },
            LinearLayout.LayoutParams(dp(48), dp(48)))
        content.addView(row, LinearLayout.LayoutParams(-1, dp(70)).apply { bottomMargin = dp(12) })
    }

    private fun infoCard(title: String, subtitle: String, color: Int, icon: String) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            background = rounded(Color.WHITE, 18, border)
            setPadding(dp(16), dp(10), dp(16), dp(10))
        }
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL or Gravity.RIGHT
            layoutDirection = View.LAYOUT_DIRECTION_RTL
        }
        text.addView(label(title, 14f, navy, true, Gravity.RIGHT))
        text.addView(label(subtitle, 11f, muted, false, Gravity.RIGHT).apply {
            setPadding(0, dp(7), 0, 0)
        })
        row.addView(text, LinearLayout.LayoutParams(0, -1, 1f))
        row.addView(IconView(icon, color), LinearLayout.LayoutParams(dp(28), dp(28)))
        content.addView(row, LinearLayout.LayoutParams(-1, dp(76)).apply { bottomMargin = dp(16) })
    }

    private fun emptyState(icon: String, tileColor: Int, title: String, subtitle: String): View {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL
            background = rounded(Color.WHITE, 22, border)
            setPadding(dp(18), dp(36), dp(18), dp(24))
        }
        val tile = LinearLayout(this).apply {
            gravity = Gravity.CENTER
            background = rounded(tileColor, 18)
        }
        tile.addView(IconView(icon, if (icon == "plug") teal else Color.WHITE),
            LinearLayout.LayoutParams(dp(30), dp(30)))
        box.addView(tile, LinearLayout.LayoutParams(dp(64), dp(64)))
        box.addView(label(title, 16f, navy, true, Gravity.CENTER).apply {
            setPadding(0, dp(18), 0, 0)
        })
        box.addView(label(subtitle, 11f, muted, false, Gravity.CENTER).apply {
            setPadding(0, dp(18), 0, 0)
        })
        return box
    }

    private fun settingRow(title: String, subtitle: String, icon: String, color: Int, onClick: () -> Unit) {
        val row = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            background = rounded(Color.WHITE, 17, border)
            setPadding(dp(16), 0, dp(16), 0)
            isClickable = true
            isFocusable = true
            setOnClickListener { onClick() }
        }
        row.addView(IconView("chevron", muted), LinearLayout.LayoutParams(dp(18), dp(18)))
        val text = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_VERTICAL or Gravity.RIGHT
            layoutDirection = View.LAYOUT_DIRECTION_RTL
            setPadding(dp(16), 0, dp(12), 0)
        }
        text.addView(label(title, 14f, navy, true, Gravity.RIGHT))
        text.addView(label(subtitle, 11f, muted, false, Gravity.RIGHT).apply {
            setPadding(0, dp(7), 0, 0)
        })
        row.addView(text, LinearLayout.LayoutParams(0, -1, 1f))
        row.addView(IconView(icon, color), LinearLayout.LayoutParams(dp(24), dp(24)))
        content.addView(row, LinearLayout.LayoutParams(-1, dp(66)).apply { bottomMargin = dp(12) })
    }

    private fun bottomNavigation(): View {
        val nav = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            layoutDirection = View.LAYOUT_DIRECTION_LTR
            background = rounded(Color.WHITE, 20, border)
            setPadding(dp(4), dp(8), dp(4), dp(8))
        }
        val items = listOf(
            Triple("الرئيسية", "home", 0),
            Triple("التطبيقات", "grid", 1),
            Triple("التكاملات", "plug", 2),
            Triple("الإعدادات", "settings", 3)
        )
        items.forEach { (name, icon, index) ->
            val item = LinearLayout(this).apply {
                orientation = LinearLayout.VERTICAL
                gravity = Gravity.CENTER
                isClickable = true
                isFocusable = true
                setOnClickListener { showScreen(index) }
            }
            item.addView(IconView(icon, if (selectedTab == index) blue else muted),
                LinearLayout.LayoutParams(dp(22), dp(22)))
            item.addView(label(name, 10f, if (selectedTab == index) blue else muted,
                selectedTab == index, Gravity.CENTER).apply { setPadding(0, dp(5), 0, 0) })
            item.addView(View(this).apply {
                background = rounded(if (selectedTab == index) blue else Color.TRANSPARENT, 4)
            }, LinearLayout.LayoutParams(dp(24), dp(3)).apply { topMargin = dp(5) })
            nav.addView(item, LinearLayout.LayoutParams(0, dp(54), 1f))
        }
        return nav
    }

    private fun cardContainer(height: Int): LinearLayout = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        layoutDirection = View.LAYOUT_DIRECTION_RTL
        setPadding(dp(16), dp(12), dp(16), dp(12))
        background = rounded(Color.WHITE, 20, border)
        elevation = dp(1).toFloat()
        minimumHeight = dp(height)
    }

    private fun label(text: String, size: Float, color: Int, bold: Boolean, gravityValue: Int) =
        TextView(this).apply {
            this.text = text
            textSize = size
            setTextColor(color)
            gravity = gravityValue
            textDirection = View.TEXT_DIRECTION_RTL
            if (bold) setTypeface(typeface, Typeface.BOLD)
            includeFontPadding = true
        }

    private fun addText(text: String, size: Float, color: Int, bold: Boolean,
                        params: LinearLayout.LayoutParams) {
        content.addView(label(text, size, color, bold, Gravity.RIGHT), params)
    }

    private fun dot(color: Int) = View(this).apply { background = rounded(color, 20) }

    private fun rounded(color: Int, radius: Int, stroke: Int? = null) =
        GradientDrawable().apply {
            setColor(color)
            cornerRadius = dp(radius).toFloat()
            if (stroke != null) setStroke(dp(1), stroke)
        }

    private fun marginBottom(value: Int) = LinearLayout.LayoutParams(-1, -2).apply {
        bottomMargin = dp(value)
    }

    private fun marginTop(value: Int) = LinearLayout.LayoutParams(-1, -2).apply {
        topMargin = dp(value)
    }

    private fun dp(value: Int): Int = (value * resources.displayMetrics.density).toInt()

    private inner class IconView(private val kind: String, private val tint: Int) : View(this) {
        private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = tint
            style = Paint.Style.STROKE
            strokeWidth = dp(2).toFloat()
            strokeCap = Paint.Cap.ROUND
            strokeJoin = Paint.Join.ROUND
        }
        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            val s = minOf(width, height).toFloat()
            val ox = (width - s) / 2f
            val oy = (height - s) / 2f
            canvas.save()
            canvas.translate(ox, oy)
            canvas.scale(s / 24f, s / 24f)
            when (kind) {
                "home" -> {
                    val p = Path().apply { moveTo(3f, 10f); lineTo(12f, 3f); lineTo(21f, 10f); lineTo(19f, 10f); lineTo(19f, 21f); lineTo(5f, 21f); lineTo(5f, 10f); close() }
                    canvas.drawPath(p, paint)
                    canvas.drawRect(9f, 13f, 15f, 21f, paint)
                }
                "grid" -> {
                    for (x in listOf(3f, 13f)) for (y in listOf(3f, 13f))
                        canvas.drawRoundRect(x, y, x + 8f, y + 8f, 1.5f, 1.5f, paint)
                }
                "plug" -> {
                    canvas.drawLine(8f, 4f, 8f, 10f, paint); canvas.drawLine(16f, 4f, 16f, 10f, paint)
                    canvas.drawLine(8f, 8f, 16f, 8f, paint); canvas.drawLine(12f, 8f, 12f, 19f, paint)
                    canvas.drawArc(6f, 7f, 18f, 17f, 0f, 180f, false, paint)
                }
                "settings" -> {
                    canvas.drawCircle(12f, 12f, 7f, paint)
                    canvas.drawCircle(12f, 12f, 2.5f, paint)
                    for (a in 0..7) {
                        val angle = Math.toRadians((a * 45).toDouble())
                        val x1 = 12f + (8f * kotlin.math.cos(angle)).toFloat()
                        val y1 = 12f + (8f * kotlin.math.sin(angle)).toFloat()
                        val x2 = 12f + (10f * kotlin.math.cos(angle)).toFloat()
                        val y2 = 12f + (10f * kotlin.math.sin(angle)).toFloat()
                        canvas.drawLine(x1, y1, x2, y2, paint)
                    }
                }
                "search" -> {
                    canvas.drawCircle(10f, 10f, 6f, paint)
                    canvas.drawLine(14.5f, 14.5f, 21f, 21f, paint)
                }
                "shield" -> {
                    val p = Path().apply { moveTo(12f, 2f); lineTo(21f, 6f); lineTo(20f, 16f); lineTo(12f, 22f); lineTo(4f, 16f); lineTo(3f, 6f); close() }
                    canvas.drawPath(p, paint)
                    canvas.drawLine(8f, 12f, 11f, 15f, paint)
                    canvas.drawLine(11f, 15f, 16f, 9f, paint)
                }
                "clock" -> {
                    canvas.drawCircle(12f, 12f, 9f, paint)
                    canvas.drawLine(12f, 6f, 12f, 12f, paint)
                    canvas.drawLine(12f, 12f, 16f, 14f, paint)
                }
                "chevron" -> {
                    canvas.drawLine(9f, 5f, 15f, 12f, paint)
                    canvas.drawLine(15f, 12f, 9f, 19f, paint)
                }
            }
            canvas.restore()
        }
    }

    private inner class RibbonView : View(this) {
        private val bluePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = blue }
        private val amberPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = amber }
        private val redPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = red }
        override fun onDraw(canvas: Canvas) {
            super.onDraw(canvas)
            fun ribbon(paint: Paint, top: Float) {
                val path = Path().apply {
                    moveTo(0f, height * top)
                    cubicTo(width * .32f, height * (top - .22f), width * .65f, height * (top - .04f), width.toFloat(), height * (top - .82f))
                    lineTo(width.toFloat(), height.toFloat())
                    lineTo(0f, height.toFloat())
                    close()
                }
                canvas.drawPath(path, paint)
            }
            ribbon(bluePaint, .70f)
            ribbon(amberPaint, .82f)
            ribbon(redPaint, .94f)
        }
    }
}
