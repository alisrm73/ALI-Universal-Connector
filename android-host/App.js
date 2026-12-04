import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  DeviceEventEmitter,
  NativeModules,
  Pressable,
  SafeAreaView,
  StyleSheet,
  Text,
  View
} from "react-native";
import { createNode24ReactNativeAdapter } from "./react-native-bridge/src/main/js/ali-node24-react-native-adapter.js";
import { installAndroidHostNodeBridge } from "./react-native-bridge/src/main/js/ali-android-host-react-native.js";

export default function App() {
  const channelRef = useRef(null);
  const [status, setStatus] = useState("stopped");
  const [counts, setCounts] = useState(null);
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
      setCounts({
        applications: Number(payload.installedApplications) || 0,
        interfaces: Number(payload.declaredInterfaces) || 0
      });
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
    setCounts(null);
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
      <View style={styles.content}>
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
          {counts && (
            <View style={styles.metrics}>
              <Text style={styles.metric}>التطبيقات المكتشفة: {counts.applications}</Text>
              <Text style={styles.metric}>واجهات التكامل المعلنة: {counts.interfaces}</Text>
            </View>
          )}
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
            {running ? "المحرك قيد التشغيل" : "تشغيل المحرك"}
          </Text>
        </Pressable>

        <Text style={styles.notice}>
          الاتصالات لا تبدأ تلقائياً. مخزن الثقة يعمل بالرفض الافتراضي، ولا تُفتح جلسات MCP دون موافقة صريحة.
        </Text>
        <Text style={styles.pending}>
          شاشة فحص التكاملات والموافقة وإدارة الإلغاء لم تُربط بواجهة التطبيق بعد.
        </Text>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#101820" },
  content: { flex: 1, justifyContent: "center", padding: 24 },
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
  notice: { color: "#d7e2ea", textAlign: "center", lineHeight: 22, marginTop: 24 },
  pending: { color: "#a9bac7", textAlign: "center", lineHeight: 20, marginTop: 12, fontSize: 12 }
});
