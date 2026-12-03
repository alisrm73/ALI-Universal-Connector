package io.ali.universalconnector.reactnative

import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.WritableArray
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.uimanager.ViewManager
import io.ali.universalconnector.androidhost.AndroidDiscoveryHost
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

/**
 * React Native bridge for the Android discovery host.
 *
 * This module exposes metadata discovery only. It does not launch applications,
 * bind to their services, invoke MCP tools, connect endpoints, or grant access.
 */
class AliUniversalConnectorAndroidHostModule(
    reactContext: ReactApplicationContext
) : ReactContextBaseJavaModule(reactContext) {
    private val worker: ExecutorService = Executors.newSingleThreadExecutor()
    private val discoveryHost = AndroidDiscoveryHost(reactContext.applicationContext)

    override fun getName(): String = MODULE_NAME

    @ReactMethod
    fun listInstalledApplications(promise: Promise) {
        execute(promise) {
            toWritableArray(discoveryHost.listInstalledApplications())
        }
    }

    @ReactMethod
    fun inspectIntegrationInterfaces(promise: Promise) {
        execute(promise) {
            toWritableArray(discoveryHost.inspectIntegrationInterfaces())
        }
    }

    private fun execute(promise: Promise, operation: () -> WritableArray) {
        try {
            worker.execute {
                try {
                    promise.resolve(operation())
                } catch (error: Throwable) {
                    promise.reject("ANDROID_DISCOVERY_FAILED", error.message, error)
                }
            }
        } catch (error: Throwable) {
            promise.reject("ANDROID_DISCOVERY_UNAVAILABLE", error.message, error)
        }
    }

    private fun toWritableArray(records: List<Map<String, Any?>>): WritableArray =
        Arguments.makeNativeArray(records.map { Arguments.makeNativeMap(it) })

    override fun invalidate() {
        worker.shutdownNow()
        super.invalidate()
    }

    companion object {
        const val MODULE_NAME = "AliUniversalConnectorAndroidHost"
    }
}

/** Register this package in the future host app's React Native package list. */
class AliUniversalConnectorAndroidHostPackage : ReactPackage {
    override fun createNativeModules(
        reactContext: ReactApplicationContext
    ): List<NativeModule> = listOf(AliUniversalConnectorAndroidHostModule(reactContext))

    override fun createViewManagers(
        reactContext: ReactApplicationContext
    ): List<ViewManager<*, *>> = emptyList()
}
