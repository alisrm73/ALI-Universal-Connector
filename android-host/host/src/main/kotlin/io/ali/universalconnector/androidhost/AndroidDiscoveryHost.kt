package io.ali.universalconnector.androidhost

import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.content.pm.ResolveInfo
import android.os.Build

/**
 * Maps the declared Android integration protocol to the host session protocol.
 * Other declared protocols are not trusted through the Messenger service store.
 */
internal fun trustStoreProtocolForDeclaration(protocol: String): String? =
    if (protocol == "android-messenger-mcp") "mcp" else null

/**
 * Native Android data source for the connector's existing Node.js discovery adapters.
 *
 * The host exposes methods whose returned records match the callbacks expected by
 * AndroidPackageDiscoverySource and DeclaredIntegrationInterfaceDiscoverySource.
 * It never launches applications, connects to them, or grants permissions.
 */
class AndroidDiscoveryHost(
    context: Context,
    private val trustedInterfacePolicy: (
        packageName: String,
        interfaceId: String,
        protocol: String
    ) -> Boolean = { _, _, _ -> false }
) {
    private val appContext = context.applicationContext
    private val packageManager = appContext.packageManager

    /**
     * Returns only packages visible under this library's manifest queries and
     * the host application's package-visibility policy.
     */
    fun listInstalledApplications(): List<Map<String, Any?>> {
        val inventory = visibleApplications()
        val launcherPackages = queryLauncherPackages()
        val integrationPackages = queryIntegrationServicePackages()

        return inventory.map { application ->
            val packageName = application.packageName
            val record = linkedMapOf<String, Any?>(
                "packageName" to packageName,
                "label" to application.loadLabel(packageManager).toString().ifBlank { packageName },
                "enabled" to application.enabled,
                "launchable" to (packageName in launcherPackages),
                "intentActions" to if (packageName in integrationPackages) {
                    listOf(DISCOVERY_SERVICE_ACTION)
                } else {
                    emptyList<String>()
                }
            )
            val versionName = packageInfoOrNull(packageName)?.versionName
            if (versionName != null) record["versionName"] = versionName
            record
        }
    }

    /**
     * Returns application-declared interface metadata.
     *
     * A declaration becomes verified only when trustedInterfacePolicy explicitly
     * approves that package/interface/protocol tuple. The default policy trusts
     * nothing, so app-supplied metadata cannot grant a capability by itself.
     */
    fun inspectIntegrationInterfaces(): List<Map<String, Any?>> {
        return visibleApplications().map { application ->
            val packageName = application.packageName
            val label = application.loadLabel(packageManager).toString().ifBlank { packageName }
            val interfaces = IntegrationInterfaceDeclarationParser.parse(
                packageName = packageName,
                rawMetadata = application.metaData?.getString(
                    IntegrationInterfaceDeclarationParser.METADATA_KEY
                ),
                isTrusted = trustedInterfacePolicy
            )

            val record = linkedMapOf<String, Any?>(
                "applicationId" to packageName,
                "name" to label,
                "platform" to "android",
                "interfaces" to interfaces
            )
            val versionName = packageInfoOrNull(packageName)?.versionName
            if (versionName != null) record["version"] = versionName
            record
        }
    }

    private fun visibleApplications(): List<ApplicationInfo> {
        val visiblePackageNames = queryLauncherPackages() + queryIntegrationServicePackages()
        if (visiblePackageNames.isEmpty()) return emptyList()

        return installedApplicationsWithMetadata()
            .asSequence()
            .filter { it.packageName in visiblePackageNames }
            .sortedBy { it.packageName }
            .toList()
    }

    private fun queryLauncherPackages(): Set<String> {
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        return queryActivities(intent)
            .mapNotNull { it.activityInfo?.packageName }
            .toSet()
    }

    private fun queryIntegrationServicePackages(): Set<String> {
        val intent = Intent(DISCOVERY_SERVICE_ACTION)
        return queryServices(intent)
            .mapNotNull { it.serviceInfo?.packageName }
            .toSet()
    }

    private fun installedApplicationsWithMetadata(): List<ApplicationInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.getInstalledApplications(
                PackageManager.ApplicationInfoFlags.of(PackageManager.GET_META_DATA.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            packageManager.getInstalledApplications(PackageManager.GET_META_DATA)
        }
    }

    private fun packageInfoOrNull(packageName: String): PackageInfo? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getPackageInfo(
                    packageName,
                    PackageManager.PackageInfoFlags.of(0L)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getPackageInfo(packageName, 0)
            }
        } catch (_: PackageManager.NameNotFoundException) {
            null
        }
    }

    private fun queryActivities(intent: Intent): List<ResolveInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.queryIntentActivities(
                intent,
                PackageManager.ResolveInfoFlags.of(0L)
            )
        } else {
            @Suppress("DEPRECATION")
            packageManager.queryIntentActivities(intent, 0)
        }
    }

    private fun queryServices(intent: Intent): List<ResolveInfo> {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            packageManager.queryIntentServices(
                intent,
                PackageManager.ResolveInfoFlags.of(PackageManager.GET_META_DATA.toLong())
            )
        } else {
            @Suppress("DEPRECATION")
            packageManager.queryIntentServices(intent, PackageManager.GET_META_DATA)
        }
    }

    companion object {
        const val DISCOVERY_SERVICE_ACTION =
            "io.ali.universalconnector.action.DISCOVER_INTEGRATION"
    }
}
