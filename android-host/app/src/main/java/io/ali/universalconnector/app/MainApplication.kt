package io.ali.universalconnector.app

import android.app.Application
import java.io.File
import com.facebook.react.ReactApplication
import com.facebook.react.ReactHost
import com.facebook.react.ReactNativeHost
import com.facebook.react.ReactPackage
import com.facebook.react.defaults.DefaultReactHost.getDefaultReactHost
import com.facebook.react.defaults.DefaultReactNativeHost
import com.facebook.react.shell.MainReactPackage
import com.facebook.react.soloader.OpenSourceMergedSoMapping
import com.facebook.soloader.SoLoader
import io.ali.universalconnector.androidhost.AndroidMcpServiceTrustStore
import io.ali.universalconnector.androidhost.AndroidMessengerMcpSessionHost
import io.ali.universalconnector.node24runtime.Node24RuntimePackage
import io.ali.universalconnector.reactnative.AliUniversalConnectorAndroidHostPackage

class MainApplication : Application(), ReactApplication {
    private val androidTrustStore by lazy {
        AndroidMcpServiceTrustStore(this)
    }

    private val androidSessionHost by lazy {
        AndroidMessengerMcpSessionHost(this, androidTrustStore)
    }

    override val reactNativeHost: ReactNativeHost =
        object : DefaultReactNativeHost(this) {
            override fun getPackages(): List<ReactPackage> = listOf(
                MainReactPackage(),
                AliUniversalConnectorAndroidHostPackage(androidSessionHost, androidTrustStore),
                Node24RuntimePackage()
            )

            override fun getJSMainModuleName(): String = "index"
            override fun getUseDeveloperSupport(): Boolean = BuildConfig.DEBUG
            override val isNewArchEnabled: Boolean = false
            override val isHermesEnabled: Boolean = true
        }

    override val reactHost: ReactHost
        get() = getDefaultReactHost(applicationContext, reactNativeHost)

    override fun onCreate() {
        super.onCreate()
        SoLoader.init(this, OpenSourceMergedSoMapping)
        stageNodeRuntimeEntry()
    }

    private fun stageNodeRuntimeEntry() {
        val destination = File(filesDir, "connector-entry.mjs")
        assets.open("connector-entry.mjs").use { input ->
            destination.outputStream().use { output -> input.copyTo(output) }
        }
    }
}
