import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  DeviceEventEmitter,
  NativeModules,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { createNode24ReactNativeAdapter } from "./react-native-bridge/src/main/js/ali-node24-react-native-adapter.js";
import { installAndroidHostNodeBridge } from "./react-native-bridge/src/main/js/ali-android-host-react-native.js";

export default function App() {
  const channelRef = useRef(null);
  const [status, setStatus] = useState("stopped");
  const [applications, setApplications] = useState([]);
  const [interfaces, setInterfaces] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const channel = createNode24ReactNativeAdapter({
      nativeModule: NativeModules.AliNode24TcpBridge,
      deviceEventEmitter: DeviceEventEmitter
    });
    channelRef.current = channel;

    const removeDispatcher = installAndroidHostNodeBridge({
      nodejs: { channel },
      nativeModule: NativeModules.AliUniversalConnectorAndroidHost
    });

    const onBootstrap = payload => {
      if (payload?.status !== "ready") return;
      setApplications(Array.isArray(payload.installedApplications) ? payload.installedApplications : []);
      setInterfaces(Array.isArray(payload.declaredInterfaces) ? payload.declaredInterfaces : []);
      setStatus("ready");
      if (payload.discoveryError) setError(String(payload.discoveryError));
    };
    const onRuntimeStatus = payload => {
      if (payload?.status === "error") {
        setError(String(payload.message || "تعذر تهيئة المحرك."));
        setStatus("error");
      } else if (payload?.status === "discovered") {
        setStatus("connected");
      }
    };
    channel.addListener("ali-runtime-bootstrap-status", onBootstrap);
    channel.addListener("ali-runtime-status", onRuntimeStatus);

    return () => {
      channel.removeListener("ali-runtime-bootstrap-status", onBootstrap);
      channel.removeListener("ali-runtime-status", onRuntimeStatus);
      removeDispatcher();
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const startRuntime = async () => {
    if (status === "starting" || status === "ready" || status === "connected") return;
    setError("");
    setApplications([]);
    setInterfaces([]);
    setStatus("starting");
    try {
      const endpoint = await NativeModules.AliNode24TcpBridge.startServer();
      await NativeModules.AliNode24Runtime.prepareRuntimeAssets();
      NativeModules.AliNode24Runtime.startNodeRuntime(
        "connector-entry.mjs",
        [String(endpoint.port), endpoint.token]
      ).then(result => {
        setStatus("stopped");
        setError("انتهى محرك Node.js برمز " + (result?.exitCode ?? "غير معروف") + ".");
      }).catch(failure => {
        setStatus("error");
        setError(String(failure?.message || failure));
      });
    } catch (failure) {
      setStatus("error");
      setError(String(failure?.message || failure));
    }
  };

  const running = status === "starting" || status === "ready" || status === "connected";

  return (
    <SafeAreaView style={styles.screen}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.brand}>ALI</Text>
        <Text style={styles.title}>موصل علي الشامل</Text>
        <Text style={styles.subtitle}>مركز تشغيل وربط التطبيقات والخدمات</Text>

        <View style={styles.panel}>
          <Text style={styles.sectionTitle}>حالة المحرك</Text>
          <Text style={styles.status}>
            {status === "stopped" && "متوقف"}
            {status === "starting" && "جارٍ تشغيل Node.js Mobile 24"}
            {status === "ready" && "المحرك متصل والجسر يعمل"}
            {status === "connected" && "تم تهيئة موصل MCP"}
            {status === "error" && "حدث خطأ"}
          </Text>
          {status === "starting" && <ActivityIndicator />}
          {status === "ready" || status === "connected" ? (
            <View style={styles.metrics}>
              <Text style={styles.metric}>التطبيقات المكتشفة: {applications.length}</Text>
              <Text style={styles.metric}>التطبيقات التي أعلنت واجهات ربط: {interfaces.length}</Text>
            </View>
          ) : null}
          {!!error && <Text style={styles.error}>{error}</Text>}
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={running}
          onPress={startRuntime}
          style={({ pressed }) => [
            styles.button,
            (running || pressed) && styles.buttonMuted
          ]}
        >
          <Text style={styles.buttonText}>
            {running ? "المحرك قيد التشغيل" : "فحص التطبيقات"}
          </Text>
        </Pressable>

        {(status === "ready" || status === "connected") && (
          <View style={styles.applicationsSection}>
            <Text style={styles.sectionHeading}>التطبيقات على الهاتف</Text>
            {applications.length === 0 ? (
              <Text style={styles.empty}>لم يعثر Android على تطبيقات ظاهرة للموصل.</Text>
            ) : applications.map(application => {
              const declaration = interfaces.find(
                item => item.applicationId === application.packageName
              );
              const declared = Array.isArray(declaration?.interfaces) ? declaration.interfaces : [];
              return (
                <View key={application.packageName} style={styles.applicationCard}>
                  <Text style={styles.applicationName}>
                    {application.label || application.packageName}
                  </Text>
                  <Text style={styles.packageName}>{application.packageName}</Text>
                  <Text style={styles.applicationState}>
                    {application.enabled ? "مفعّل" : "معطّل"}
                    {application.launchable ? " · قابل للتشغيل" : ""}
                  </Text>
                  <View style={styles.interfaceDivider} />
                  <Text style={styles.interfaceHeading}>واجهات الربط المعلنة</Text>
                  {declared.length === 0 ? (
                    <Text style={styles.noInterface}>
                      لم يعلن هذا التطبيق واجهة ربط يستطيع الموصل اكتشافها.
                    </Text>
                  ) : declared.map(item => (
                    <View key={item.id} style={styles.interfaceRow}>
                      <Text style={styles.interfaceName}>{item.id}</Text>
                      <Text style={styles.interfaceProtocol}>{item.protocol}</Text>
                      <Text style={styles.interfaceTrust}>
                        {item.verified ? "موثّق وفق سياسة المضيف" : "غير موثّق — لا يوجد اتصال"}
                      </Text>
                      {!!item.detail && <Text style={styles.interfaceDetail}>{item.detail}</Text>}
                    </View>
                  ))}
                </View>
              );
            })}
          </View>
        )}

        <Text style={styles.notice}>
          ظهور التطبيق في القائمة لا يعني أن الاتصال متاح. لا يتم الاتصال إلا عبر واجهة معلنة ومدعومة وبعد الموافقة الصريحة.
        </Text>
        <Text style={styles.pending}>
          هذه القائمة تعرض الاكتشاف فقط؛ إدارة الموافقات وفتح جلسات الربط لم تُربط بالواجهة بعد.
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#101820" },
  content: { padding: 24, paddingBottom: 40 },
  brand: { color: "#d7e2ea", fontSize: 18, fontWeight: "800", letterSpacing: 5, textAlign: "center" },
  title: { color: "#ffffff", fontSize: 27, fontWeight: "700", textAlign: "center", marginTop: 10 },
  subtitle: { color: "#a9bac7", fontSize: 14, textAlign: "center", marginTop: 8, marginBottom: 32 },
  panel: { backgroundColor: "#1c2a35", borderRadius: 16, padding: 20, minHeight: 150 },
  sectionTitle: { color: "#a9bac7", fontSize: 14, fontWeight: "600" },
  status: { color: "#ffffff", fontSize: 17, fontWeight: "700", marginTop: 14 },
  metrics: { marginTop: 16, gap: 8 },
  metric: { color: "#d7e2ea", fontSize: 14 },
  error: { color: "#ff9b9b", marginTop: 12, fontSize: 13 },
  button: { backgroundColor: "#d7e2ea", borderRadius: 12, padding: 16, alignItems: "center", marginTop: 20 },
  buttonMuted: { opacity: 0.55 },
  buttonText: { color: "#101820", fontSize: 16, fontWeight: "700" },
  applicationsSection: { marginTop: 28, gap: 12 },
  sectionHeading: { color: "#ffffff", fontSize: 19, fontWeight: "700", marginBottom: 4 },
  empty: { color: "#a9bac7", fontSize: 14, lineHeight: 22 },
  applicationCard: { backgroundColor: "#1c2a35", borderRadius: 14, padding: 16, gap: 6 },
  applicationName: { color: "#ffffff", fontSize: 17, fontWeight: "700" },
  packageName: { color: "#8297a7", fontSize: 11 },
  applicationState: { color: "#c5d2dc", fontSize: 12 },
  interfaceDivider: { height: 1, backgroundColor: "#344754", marginTop: 8, marginBottom: 4 },
  interfaceHeading: { color: "#d7e2ea", fontSize: 13, fontWeight: "700" },
  noInterface: { color: "#a9bac7", fontSize: 12, lineHeight: 19 },
  interfaceRow: { backgroundColor: "#263744", borderRadius: 9, padding: 10, marginTop: 6, gap: 4 },
  interfaceName: { color: "#ffffff", fontSize: 13, fontWeight: "600" },
  interfaceProtocol: { color: "#b8cbd8", fontSize: 12 },
  interfaceTrust: { color: "#f0c77a", fontSize: 11 },
  interfaceDetail: { color: "#a9bac7", fontSize: 11, lineHeight: 17 },
  notice: { color: "#d7e2ea", textAlign: "center", lineHeight: 22, marginTop: 24 },
  pending: { color: "#a9bac7", textAlign: "center", lineHeight: 20, marginTop: 12, fontSize: 12 }
});
