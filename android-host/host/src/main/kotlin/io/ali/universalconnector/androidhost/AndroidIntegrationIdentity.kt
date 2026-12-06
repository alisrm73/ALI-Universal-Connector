package io.ali.universalconnector.androidhost

import java.security.MessageDigest

/** Stable, package-scoped identifier for one declared Android integration. */
object AndroidIntegrationIdentity {
    fun serverIdFor(packageName: String, interfaceId: String): String {
        require(packageName.isNotBlank() && packageName.length <= 255)
        require(interfaceId.matches(Regex("^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$")))
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$packageName|$interfaceId".toByteArray(Charsets.UTF_8))
            .joinToString("") { "%02x".format(it) }
        return "android-$digest"
    }
}
