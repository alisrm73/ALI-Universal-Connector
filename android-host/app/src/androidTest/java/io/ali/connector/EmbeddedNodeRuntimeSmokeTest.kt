package io.ali.connector

import android.os.SystemClock
import android.test.InstrumentationTestCase

/**
 * Runs in the target application process on an ARM64 Android emulator/device.
 * The Application starts Node 24 automatically; a connected status is accepted
 * only after Node authenticates to the native loopback bridge and reports back.
 */
class EmbeddedNodeRuntimeSmokeTest : InstrumentationTestCase() {
    fun testEmbeddedNodeRuntimeConnectsToNativeHost() {
        val deadline = SystemClock.elapsedRealtime() + 60_000L
        var status = AliConnectorApplication.runtimeStatusLabel

        while (SystemClock.elapsedRealtime() < deadline) {
            status = AliConnectorApplication.runtimeStatusLabel
            if (status == "المحرك متصل" ||
                status.startsWith("متصل •") ||
                status == "الاتصال موثوق" ||
                status == "الخدمة موثوقة"
            ) {
                return
            }
            if (status == "تعذر بدء المحرك" ||
                status == "تعذر تحديث الأدوات" ||
                status == "توقف المحرك" ||
                status == "المحرك غير متاح على هذا الجهاز"
            ) {
                fail("Embedded Node 24 runtime did not connect: $status")
            }
            SystemClock.sleep(250L)
        }

        fail("Embedded Node 24 runtime did not report a connected native bridge within 60 seconds. Last status: $status")
    }
}
