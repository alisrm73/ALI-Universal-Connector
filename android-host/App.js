import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  DeviceEventEmitter,
  NativeModules,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View
} from "react-native";
import { createNode24ReactNativeAdapter } from "./react-native-bridge/src/main/js/ali-node24-react-native-adapter.js";
import { installAndroidHostNodeBridge } from "./react-native-bridge/src/main/js/ali-android-host-react-native.js";

export default function App() {
  const channelRef = useRef(null);
  const pendingOperationsRef = useRef(new Map());
  const [status, setStatus] = useState("stopped");
  const [applications, setApplications] = useState([]);
  const [interfaces, setInterfaces] = useState([]);
  const [error, setError] = useState("");
  const [trustBusy, setTrustBusy] = useState("");
  const [connectedIntegrations, setConnectedIntegrations] = useState([]);
  const [operationInputs, setOperationInputs] = useState({});
  const [operationResults, setOperationResults] = useState({});
  const [operationBusy, setOperationBusy] = useState("");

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
        setConnectedIntegrations(Array.isArray(payload.connectors) ? payload.connectors : []);
        setStatus("connected");
      } else if (payload?.status === "stopped") {
        setConnectedIntegrations([]);
        setStatus("ready");
      }
    };
    const onOperationResult = payload => {
      if (!payload || typeof payload.requestId !== "string") return;
      const key = pendingOperationsRef.current.get(payload.requestId);
      if (!key) return;
      pendingOperationsRef.current.delete(payload.requestId);
      setOperationBusy("");
      setOperationResults(previous => ({
        ...previous,
        [key]: payload.ok === true
          ? JSON.stringify(payload.result, null, 2)
          : "خطأ: " + String(payload.error || "فشل تنفيذ العملية.")
      }));
    };
    const onApprovalRequest = details => {
      if (!details || typeof details.requestId !== "string") return;
      const description =
        "التطبيق الموصل: " + (details.connectorName || details.connectorId || "غير معروف") +
        "\nالعملية: " + (details.operation || "غير معروفة") +
        "\nمستوى الصلاحية: " + (details.access || "غير معروف") +
        (details.resourceScope ? "\nالنطاق: " + JSON.stringify(details.resourceScope) : "") +
        "\n\nهل تسمح بتنفيذ هذه العملية؟";
      Alert.alert("طلب موافقة على عملية", description, [
        {
          text: "رفض",
          style: "cancel",
          onPress: () => channel.post("ali-runtime-approval-response", {
            requestId: details.requestId,
            approved: false
          })
        },
        {
          text: "موافقة",
          onPress: () => channel.post("ali-runtime-approval-response", {
            requestId: details.requestId,
            approved: true
          })
        }
      ]);
    };
    channel.addListener("ali-runtime-bootstrap-status", onBootstrap);
    channel.addListener("ali-runtime-status", onRuntimeStatus);
    channel.addListener("ali-runtime-approval-request", onApprovalRequest);
    channel.addListener("ali-runtime-operation-result", onOperationResult);

    return () => {
      channel.removeListener("ali-runtime-bootstrap-status", onBootstrap);
      channel.removeListener("ali-runtime-status", onRuntimeStatus);
      channel.removeListener("ali-runtime-approval-request", onApprovalRequest);
      channel.removeListener("ali-runtime-operation-result", onOperationResult);
      removeDispatcher();
      channel.close();
      channelRef.current = null;
    };
  }, []);

  const refreshDiscovery = async () => {
    const host = NativeModules.AliUniversalConnectorAndroidHost;
    const [foundApplications, foundInterfaces] = await Promise.all([
      host.listInstalledApplications(),
      host.inspectIntegrationInterfaces()
    ]);
    setApplications(Array.isArray(foundApplications) ? foundApplications : []);
    setInterfaces(Array.isArray(foundInterfaces) ? foundInterfaces : []);
  };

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

  const inspectAndApprove = async (application, integration) => {
    const key = application.packageName + ":" + integration.id;
    setTrustBusy(key);
    setError("");
    try {
      const candidate = await NativeModules.AliUniversalConnectorAndroidHost.inspectIntegrationCandidate(
        integration.id,
        application.packageName,
        integration.serviceClass
      );
      Alert.alert(
        "مراجعة موافقة الاتصال",
        "التطبيق: " + application.label +
          "\nالمعرّف: " + candidate.serverId +
          "\nالبروتوكول: " + integration.protocol +
          "\nالخدمة: " + candidate.serviceClassName +
          "\nالحزمة: " + candidate.packageName +
          "\nبصمة شهادة التوقيع SHA-256:\n" + candidate.signingCertificateSha256 +
          "\n\nالموافقة تسمح لهذا الموصل بفتح جلسة MCP مع هذه الخدمة المحددة.",
        [
          { text: "إلغاء", style: "cancel", onPress: () => setTrustBusy("") },
          {
            text: "موافقة",
            onPress: async () => {
              setTrustBusy(key);
              try {
                await NativeModules.AliUniversalConnectorAndroidHost.approveIntegration(
                  candidate.serverId,
                  candidate.packageName,
                  candidate.serviceClassName,
                  candidate.signingCertificateSha256
                );
                await refreshDiscovery();
                Alert.alert("تمت الموافقة", "تم حفظ الثقة لهذه الخدمة المحددة.");
              } catch (failure) {
                setError(String(failure?.message || failure));
              } finally {
                setTrustBusy("");
              }
            }
          }
        ]
      );
    } catch (failure) {
      setError(String(failure?.message || failure));
      setTrustBusy("");
    }
  };

  const connectIntegration = (application, integration) => {
    if (!channelRef.current || status === "connecting" || status === "connected") return;
    setError("");
    setStatus("connecting");
    setConnectedIntegrations([]);
    try {
      channelRef.current.post("ali-runtime-start", {
        servers: [{
          id: integration.id,
          name: application.label || application.packageName,
          version: application.versionName || "1.0.0",
          config: {
            serverId: integration.id,
            protocol: "mcp"
          }
        }]
      });
    } catch (failure) {
      setStatus("ready");
      setError(String(failure?.message || failure));
    }
  };

  const invokeOperation = (connector, operation) => {
    if (!channelRef.current || operationBusy) return;
    const key = connector.id + ":" + operation;
    const inputJson = operationInputs[key] || "{}";
    let parsed;
    try {
      parsed = JSON.parse(inputJson);
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new TypeError("يجب أن تكون المدخلات كائن JSON.");
      }
    } catch (failure) {
      setOperationResults(previous => ({ ...previous, [key]: "مدخلات غير صحيحة: " + failure.message }));
      return;
    }
    const requestId = Date.now().toString(36) + "-" + key;
    pendingOperationsRef.current.set(requestId, key);
    setOperationBusy(key);
    setOperationResults(previous => ({ ...previous, [key]: "جارٍ التنفيذ..." }));
    try {
      channelRef.current.post("ali-runtime-invoke", {
        requestId,
        connectorId: connector.id,
        operation,
        inputJson
      });
    } catch (failure) {
      pendingOperationsRef.current.delete(requestId);
      setOperationBusy("");
      setOperationResults(previous => ({ ...previous, [key]: "خطأ: " + String(failure?.message || failure) }));
    }
  };

  const disconnectIntegration = () => {
    if (!channelRef.current) return;
    channelRef.current.post("ali-runtime-stop", {});
  };

  const revokeIntegration = async integration => {
    setTrustBusy(integration.id);
    setError("");
    try {
      await NativeModules.AliUniversalConnectorAndroidHost.revokeIntegration(integration.id);
      await refreshDiscovery();
    } catch (failure) {
      setError(String(failure?.message || failure));
    } finally {
      setTrustBusy("");
    }
  };

  const running = status === "starting" || status === "ready" || status === "connecting" || status === "connected";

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
            {status === "connecting" && "جارٍ فتح جلسة اتصال بالتطبيق المحدد"}
            {status === "connected" && "اتصال MCP نشط"}
            {status === "error" && "حدث خطأ"}
          </Text>
          {(status === "starting" || status === "connecting") && <ActivityIndicator />}
          {status === "connected" && (
            <View style={styles.metrics}>
              {connectedIntegrations.map(item => (
                <Text key={item.id} style={styles.metric}>متصل: {item.name} ({item.id})</Text>
              ))}
              <Pressable onPress={disconnectIntegration} style={styles.trustButton}>
                <Text style={styles.trustButtonText}>قطع الاتصال</Text>
              </Pressable>
            </View>
          )}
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
                  ) : declared.map(item => {
                    const supportedMessenger = item.protocol === "android-messenger-mcp" &&
                      typeof item.serviceClass === "string" && item.serviceClass.length > 0;
                    const key = application.packageName + ":" + item.id;
                    return (
                      <View key={item.id} style={styles.interfaceRow}>
                        <Text style={styles.interfaceName}>{item.id}</Text>
                        <Text style={styles.interfaceProtocol}>{item.protocol}</Text>
                        <Text style={styles.interfaceTrust}>
                          {item.verified ? "موثّق وفق سياسة المضيف" : "غير موثّق — لا يوجد اتصال"}
                        </Text>
                        {!!item.detail && <Text style={styles.interfaceDetail}>{item.detail}</Text>}
                        {supportedMessenger && item.verified && (
                          <Pressable
                            accessibilityRole="button"
                            disabled={status === "connecting" || status === "connected"}
                            onPress={() => connectIntegration(application, item)}
                            style={styles.trustButton}
                          >
                            <Text style={styles.trustButtonText}>
                              {status === "connected" && connectedIntegrations.some(value => value.id === item.id)
                                ? "متصل"
                                : status === "connecting" ? "جارٍ الاتصال..." : "ربط التطبيق"}
                            </Text>
                          </Pressable>
                        )}
                        {supportedMessenger && (
                          <Pressable
                            accessibilityRole="button"
                            disabled={trustBusy === key || !!trustBusy || status === "connecting" || status === "connected"}
                            onPress={() => item.verified
                              ? Alert.alert(
                                  "إلغاء موافقة الاتصال",
                                  "سيتم منع هذا الموصل من فتح جلسات جديدة مع الخدمة.",
                                  [
                                    { text: "إبقاء الموافقة", style: "cancel" },
                                    { text: "إلغاء الموافقة", style: "destructive", onPress: () => revokeIntegration(item) }
                                  ]
                                )
                              : inspectAndApprove(application, item)}
                            style={styles.trustButton}
                          >
                            <Text style={styles.trustButtonText}>
                              {trustBusy === key ? "جارٍ التنفيذ..." : item.verified ? "إلغاء الموافقة" : "فحص الخدمة والموافقة"}
                            </Text>
                          </Pressable>
                        )}
                        {!supportedMessenger && (
                          <Text style={styles.noInterface}>
                            هذا البروتوكول لا يملك مسار ربط Android Messenger داخل المضيف الحالي.
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </View>
        )}

        {status === "connected" && (
          <View style={styles.applicationsSection}>
            <Text style={styles.sectionHeading}>عمليات التطبيق المتصل</Text>
            {connectedIntegrations.map(connector => (
              <View key={connector.id} style={styles.applicationCard}>
                <Text style={styles.applicationName}>{connector.name}</Text>
                <Text style={styles.packageName}>{connector.id} · الإصدار {connector.version}</Text>
                {Object.entries(connector.operations || {}).map(([operation, definition]) => {
                  const key = connector.id + ":" + operation;
                  return (
                    <View key={key} style={styles.operationRow}>
                      <Text style={styles.interfaceName}>{operation}</Text>
                      <Text style={styles.interfaceProtocol}>الصلاحية: {definition.access}</Text>
                      {!!definition.description && (
                        <Text style={styles.interfaceDetail}>{definition.description}</Text>
                      )}
                      <TextInput
                        value={operationInputs[key] ?? "{}"}
                        onChangeText={value => setOperationInputs(previous => ({ ...previous, [key]: value }))}
                        multiline
                        autoCapitalize="none"
                        autoCorrect={false}
                        placeholder="مدخلات العملية بصيغة JSON"
                        placeholderTextColor="#8297a7"
                        style={styles.operationInput}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={!!operationBusy}
                        onPress={() => invokeOperation(connector, operation)}
                        style={[styles.trustButton, !!operationBusy && styles.buttonMuted]}
                      >
                        <Text style={styles.trustButtonText}>
                          {operationBusy === key ? "جارٍ التنفيذ..." : "تنفيذ العملية"}
                        </Text>
                      </Pressable>
                      {!!operationResults[key] && (
                        <Text selectable style={styles.operationResult}>{operationResults[key]}</Text>
                      )}
                    </View>
                  );
                })}
              </View>
            ))}
          </View>
        )}

        <Text style={styles.notice}>
          لا تتم الموافقة تلقائياً. يعرض الموصل هوية الخدمة وبصمة توقيع التطبيق قبل حفظ الثقة.
        </Text>
        <Text style={styles.pending}>
تُفتح جلسة MCP بعد موافقتك على الخدمة. وكل عملية كتابة أو إدارة تطلب موافقة منفصلة قبل التنفيذ.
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
  trustButton: { backgroundColor: "#d7e2ea", borderRadius: 8, padding: 10, marginTop: 8, alignItems: "center" },
  trustButtonText: { color: "#101820", fontSize: 12, fontWeight: "700" },
  operationRow: { backgroundColor: "#263744", borderRadius: 9, padding: 10, marginTop: 8, gap: 6 },
  operationInput: { minHeight: 72, borderWidth: 1, borderColor: "#526675", borderRadius: 8, padding: 10, color: "#ffffff", textAlignVertical: "top" },
  operationResult: { color: "#d7e2ea", backgroundColor: "#17232d", borderRadius: 7, padding: 9, fontSize: 11 },
  notice: { color: "#d7e2ea", textAlign: "center", lineHeight: 22, marginTop: 24 },
  pending: { color: "#a9bac7", textAlign: "center", lineHeight: 20, marginTop: 12, fontSize: 12 }
});
