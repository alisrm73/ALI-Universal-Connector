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
      <View style={styles.shell}>
        <View style={styles.sideRail}>
          <View style={styles.railLogo}><Text style={styles.railLogoText}>AC</Text></View>
          <View style={styles.railLine} />
          <View style={[styles.railItem, styles.railItemActive]}><Text style={styles.railIconActive}>⌂</Text></View>
          <View style={styles.railItem}><Text style={styles.railIcon}>▦</Text></View>
          <View style={styles.railItem}><Text style={styles.railIcon}>↔</Text></View>
          <View style={styles.railItem}><Text style={styles.railIcon}>✓</Text></View>
          <View style={styles.railSpacer} />
          <View style={styles.railItem}><Text style={styles.railIcon}>⚙</Text></View>
        </View>

        <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
          <View style={styles.topBar}>
            <View style={styles.brandMark}><Text style={styles.brandMarkText}>AC</Text></View>
            <View style={styles.brandCopy}>
              <Text style={styles.brand}>ALI CONNECTOR</Text>
              <Text style={styles.subtitle}>مركز الربط والتحكم</Text>
            </View>
            <View style={styles.topBadge}><Text style={styles.topBadgeText}>24</Text></View>
          </View>

          <View style={styles.hero}>
            <View style={styles.heroAccent} />
            <Text style={styles.eyebrow}>مساحة التحكم الخاصة بك</Text>
            <Text style={styles.title}>كل أدواتك، بمكان واحد.</Text>
            <Text style={styles.heroDescription}>اكتشف التطبيقات والخدمات، وافحص الثقة، ثم اربط ما تسمح به.</Text>
            <View style={styles.heroBottom}>
              <View style={styles.statusPill}>
                <View style={[styles.statusDot, status === "connected" ? styles.dotGreen : status === "error" ? styles.dotRed : styles.dotYellow]} />
                <Text style={styles.statusPillText}>
                  {status === "connected" ? "اتصال نشط" : status === "ready" ? "المحرك جاهز" : status === "starting" || status === "connecting" ? "جارٍ العمل" : status === "error" ? "يحتاج مراجعة" : "المحرك متوقف"}
                </Text>
              </View>
              <Text style={styles.heroVersion}>NODE.JS MOBILE 24</Text>
            </View>
          </View>

          <View style={styles.sectionHeader}>
            <View>
              <Text style={styles.sectionKicker}>OVERVIEW</Text>
              <Text style={styles.sectionHeading}>نظرة عامة</Text>
            </View>
            <View style={styles.sectionMarker} />
          </View>

          <View style={styles.overviewPanel}>
            <View style={styles.overviewTop}>
              <View style={styles.overviewText}>
                <Text style={styles.cardTitle}>حالة الموصل</Text>
                <Text style={styles.cardDescription}>مراقبة المحرك والاكتشاف والاتصالات</Text>
              </View>
              <View style={styles.overviewIcon}><Text style={styles.overviewIconText}>⌁</Text></View>
            </View>
            <View style={styles.metricsRow}>
              <View style={styles.metricBlock}>
                <Text style={styles.metricNumber}>{applications.length}</Text>
                <Text style={styles.metricLabel}>تطبيقات مكتشفة</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricBlock}>
                <Text style={styles.metricNumber}>{interfaces.length}</Text>
                <Text style={styles.metricLabel}>واجهات ربط</Text>
              </View>
              <View style={styles.metricDivider} />
              <View style={styles.metricBlock}>
                <Text style={[styles.metricNumber, styles.metricGreen]}>{connectedIntegrations.length}</Text>
                <Text style={styles.metricLabel}>اتصالات نشطة</Text>
              </View>
            </View>
            {!!error && <View style={styles.errorBanner}><Text style={styles.error}>{error}</Text></View>}
            {status === "connected" && (
              <View style={styles.connectedArea}>
                {connectedIntegrations.map(item => (
                  <Text key={item.id} style={styles.connectedText}>● {item.name} ({item.id})</Text>
                ))}
                <Pressable onPress={disconnectIntegration} style={styles.dangerButton}>
                  <Text style={styles.dangerButtonText}>قطع الاتصال</Text>
                </Pressable>
              </View>
            )}
          </View>

          <Pressable
            accessibilityRole="button"
            disabled={running}
            onPress={startRuntime}
            style={({ pressed }) => [styles.primaryButton, (running || pressed) && styles.buttonMuted]}
          >
            {status === "starting" ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonIcon}>⌕</Text>}
            <Text style={styles.primaryButtonText}>{running ? "المحرك قيد التشغيل" : "ابدأ فحص التطبيقات والخدمات"}</Text>
            <Text style={styles.primaryButtonArrow}>←</Text>
          </Pressable>

          <View style={styles.quickStrip}>
            <View style={[styles.quickItem, styles.quickBlue]}>
              <Text style={styles.quickNumber}>01</Text>
              <Text style={styles.quickLabel}>اكتشاف</Text>
            </View>
            <View style={[styles.quickItem, styles.quickGreen]}>
              <Text style={styles.quickNumber}>02</Text>
              <Text style={styles.quickLabel}>ربط</Text>
            </View>
            <View style={[styles.quickItem, styles.quickYellow]}>
              <Text style={styles.quickNumber}>03</Text>
              <Text style={styles.quickLabel}>مراجعة الأمان</Text>
            </View>
          </View>

          {(status === "ready" || status === "connected") && (
            <View style={styles.applicationsSection}>
              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionKicker}>DISCOVERED APPS</Text>
                  <Text style={styles.sectionHeading}>التطبيقات على الهاتف</Text>
                </View>
                <View style={styles.countBadge}><Text style={styles.countBadgeText}>{applications.length}</Text></View>
              </View>
              {applications.length === 0 ? (
                <View style={styles.emptyPanel}>
                  <Text style={styles.emptyIcon}>▦</Text>
                  <Text style={styles.emptyTitle}>لا توجد تطبيقات ظاهرة</Text>
                  <Text style={styles.empty}>لم يعثر Android على تطبيقات ظاهرة للموصل.</Text>
                </View>
              ) : applications.map(application => {
                const declaration = interfaces.find(item => item.applicationId === application.packageName);
                const declared = Array.isArray(declaration?.interfaces) ? declaration.interfaces : [];
                return (
                  <View key={application.packageName} style={styles.applicationCard}>
                    <View style={styles.applicationAccent} />
                    <View style={styles.applicationHeader}>
                      <View style={styles.applicationGlyph}><Text style={styles.applicationGlyphText}>{(application.label || "A").slice(0, 1).toUpperCase()}</Text></View>
                      <View style={styles.applicationIdentity}>
                        <Text style={styles.applicationName}>{application.label || application.packageName}</Text>
                        <Text style={styles.packageName}>{application.packageName}</Text>
                      </View>
                      <View style={[styles.enabledBadge, application.enabled ? styles.enabledOn : styles.enabledOff]}>
                        <Text style={[styles.enabledBadgeText, application.enabled ? styles.enabledOnText : styles.enabledOffText]}>{application.enabled ? "مفعّل" : "معطّل"}</Text>
                      </View>
                    </View>
                    <Text style={styles.applicationState}>{application.launchable ? "قابل للتشغيل" : "لا يملك نشاط تشغيل معلناً"}</Text>
                    <View style={styles.interfaceDivider} />
                    <View style={styles.interfaceSectionHead}>
                      <Text style={styles.interfaceHeading}>واجهات الربط المعلنة</Text>
                      <Text style={styles.interfaceCount}>{declared.length}</Text>
                    </View>
                    {declared.length === 0 ? (
                      <Text style={styles.noInterface}>لم يعلن هذا التطبيق واجهة ربط يستطيع الموصل اكتشافها.</Text>
                    ) : declared.map(item => {
                      const supportedMessenger = item.protocol === "android-messenger-mcp" &&
                        typeof item.serviceClass === "string" && item.serviceClass.length > 0;
                      const key = application.packageName + ":" + item.id;
                      return (
                        <View key={item.id} style={styles.interfaceRow}>
                          <View style={styles.interfaceRowTop}>
                            <Text style={styles.interfaceName}>{item.id}</Text>
                            <View style={[styles.trustDot, item.verified ? styles.dotGreen : styles.dotRed]} />
                          </View>
                          <Text style={styles.interfaceProtocol}>{item.protocol}</Text>
                          <Text style={styles.interfaceTrust}>{item.verified ? "موثّق وفق سياسة المضيف" : "غير موثّق — لا يوجد اتصال"}</Text>
                          {!!item.detail && <Text style={styles.interfaceDetail}>{item.detail}</Text>}
                          {supportedMessenger && item.verified && (
                            <Pressable accessibilityRole="button" disabled={status === "connecting" || status === "connected"} onPress={() => connectIntegration(application, item)} style={styles.connectButton}>
                              <Text style={styles.connectButtonText}>{status === "connected" && connectedIntegrations.some(value => value.id === item.id) ? "متصل" : status === "connecting" ? "جارٍ الاتصال..." : "ربط التطبيق"}</Text>
                            </Pressable>
                          )}
                          {supportedMessenger && (
                            <Pressable
                              accessibilityRole="button"
                              disabled={trustBusy === key || !!trustBusy || status === "connecting" || status === "connected"}
                              onPress={() => item.verified
                                ? Alert.alert("إلغاء موافقة الاتصال", "سيتم منع هذا الموصل من فتح جلسات جديدة مع الخدمة.", [
                                    { text: "إبقاء الموافقة", style: "cancel" },
                                    { text: "إلغاء الموافقة", style: "destructive", onPress: () => revokeIntegration(item) }
                                  ])
                                : inspectAndApprove(application, item)}
                              style={styles.secondaryButton}
                            >
                              <Text style={styles.secondaryButtonText}>{trustBusy === key ? "جارٍ التنفيذ..." : item.verified ? "إلغاء الموافقة" : "فحص الخدمة والموافقة"}</Text>
                            </Pressable>
                          )}
                          {!supportedMessenger && <Text style={styles.noInterface}>هذا البروتوكول لا يملك مسار ربط Android Messenger داخل المضيف الحالي.</Text>}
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
              <View style={styles.sectionHeader}>
                <View>
                  <Text style={styles.sectionKicker}>AVAILABLE ACTIONS</Text>
                  <Text style={styles.sectionHeading}>عمليات التطبيق المتصل</Text>
                </View>
                <View style={styles.countBadge}><Text style={styles.countBadgeText}>{connectedIntegrations.length}</Text></View>
              </View>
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
                        {!!definition.description && <Text style={styles.interfaceDetail}>{definition.description}</Text>}
                        <TextInput
                          value={operationInputs[key] ?? "{}"}
                          onChangeText={value => setOperationInputs(previous => ({ ...previous, [key]: value }))}
                          multiline autoCapitalize="none" autoCorrect={false}
                          placeholder="مدخلات العملية بصيغة JSON"
                          placeholderTextColor="#8297A7"
                          style={styles.operationInput}
                        />
                        <Pressable accessibilityRole="button" disabled={!!operationBusy} onPress={() => invokeOperation(connector, operation)} style={[styles.runButton, !!operationBusy && styles.buttonMuted]}>
                          <Text style={styles.runButtonText}>{operationBusy === key ? "جارٍ التنفيذ..." : "تنفيذ العملية"}</Text>
                        </Pressable>
                        {!!operationResults[key] && <Text selectable style={styles.operationResult}>{operationResults[key]}</Text>}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          )}

          <View style={styles.securityNote}>
            <View style={styles.securityMark}><Text style={styles.securityMarkText}>✓</Text></View>
            <View style={styles.securityCopy}>
              <Text style={styles.securityTitle}>الأمان أولاً</Text>
              <Text style={styles.notice}>لا تتم الموافقة تلقائياً. يعرض الموصل هوية الخدمة وبصمة توقيع التطبيق قبل حفظ الثقة.</Text>
              <Text style={styles.pending}>تُفتح جلسة MCP بعد موافقتك. وكل عملية كتابة أو إدارة تطلب موافقة منفصلة قبل التنفيذ.</Text>
            </View>
          </View>
          <Text style={styles.footer}>ALI CONNECTOR · PRIVATE CONTROL CENTER</Text>
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: "#F3F6FB" },
  shell: { flex: 1, flexDirection: "row-reverse", backgroundColor: "#F3F6FB" },
  sideRail: { width: 58, backgroundColor: "#FFFFFF", alignItems: "center", paddingTop: 16, paddingBottom: 18, borderLeftWidth: 1, borderLeftColor: "#E5EBF3" },
  railLogo: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#EAF2FF", alignItems: "center", justifyContent: "center" },
  railLogoText: { color: "#2477D4", fontSize: 13, fontWeight: "900" },
  railLine: { width: 24, height: 1, backgroundColor: "#E7EDF5", marginTop: 18, marginBottom: 18 },
  railItem: { width: 38, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center", marginBottom: 10 },
  railItemActive: { backgroundColor: "#EAF2FF", borderRightWidth: 3, borderRightColor: "#2477D4" },
  railIcon: { color: "#8A9AAF", fontSize: 19 },
  railIconActive: { color: "#2477D4", fontSize: 20, fontWeight: "800" },
  railSpacer: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 17, paddingTop: 16, paddingBottom: 34 },
  topBar: { flexDirection: "row", alignItems: "center", marginBottom: 20 },
  brandMark: { width: 44, height: 44, borderRadius: 15, backgroundColor: "#2477D4", alignItems: "center", justifyContent: "center", marginRight: 11 },
  brandMarkText: { color: "#FFFFFF", fontSize: 15, fontWeight: "900", letterSpacing: 1 },
  brandCopy: { flex: 1 },
  brand: { color: "#1C304B", fontSize: 13, fontWeight: "900", letterSpacing: 1.7 },
  subtitle: { color: "#7A8BA1", fontSize: 12, marginTop: 3, textAlign: "right" },
  topBadge: { width: 38, height: 38, borderRadius: 13, backgroundColor: "#FFF5D9", alignItems: "center", justifyContent: "center" },
  topBadgeText: { color: "#A77B18", fontSize: 12, fontWeight: "900" },
  hero: { backgroundColor: "#EAF2FF", borderRadius: 24, padding: 20, overflow: "hidden", marginBottom: 25, borderWidth: 1, borderColor: "#DCE9FA" },
  heroAccent: { position: "absolute", right: -34, top: -40, width: 125, height: 125, borderRadius: 63, borderWidth: 20, borderColor: "#D7E7FC" },
  eyebrow: { color: "#4778B5", fontSize: 10, fontWeight: "800", letterSpacing: 1.2, textAlign: "right" },
  title: { color: "#183454", fontSize: 23, fontWeight: "900", textAlign: "right", marginTop: 12 },
  heroDescription: { color: "#647B98", fontSize: 12, lineHeight: 20, textAlign: "right", marginTop: 8, maxWidth: 280, alignSelf: "flex-end" },
  heroBottom: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginTop: 19 },
  statusPill: { backgroundColor: "#FFFFFF", borderRadius: 20, paddingHorizontal: 11, paddingVertical: 8, flexDirection: "row-reverse", alignItems: "center", gap: 7 },
  statusDot: { width: 7, height: 7, borderRadius: 4 },
  dotGreen: { backgroundColor: "#1AA27A" },
  dotRed: { backgroundColor: "#D94D4D" },
  dotYellow: { backgroundColor: "#E3B33F" },
  statusPillText: { color: "#415A78", fontSize: 11, fontWeight: "700" },
  heroVersion: { color: "#8299B6", fontSize: 9, fontWeight: "800", letterSpacing: 0.8 },
  sectionHeader: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between", marginBottom: 12 },
  sectionKicker: { color: "#9AA9BA", fontSize: 9, fontWeight: "900", letterSpacing: 1.5, textAlign: "right" },
  sectionHeading: { color: "#203650", fontSize: 18, fontWeight: "900", textAlign: "right", marginTop: 3 },
  sectionMarker: { width: 5, height: 34, borderRadius: 3, backgroundColor: "#E3B33F" },
  overviewPanel: { backgroundColor: "#FFFFFF", borderRadius: 21, padding: 17, borderWidth: 1, borderColor: "#E7EDF4", marginBottom: 13 },
  overviewTop: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  overviewText: { flex: 1, alignItems: "flex-end" },
  cardTitle: { color: "#263B54", fontSize: 15, fontWeight: "800" },
  cardDescription: { color: "#8A9AAF", fontSize: 11, marginTop: 5, textAlign: "right" },
  overviewIcon: { width: 43, height: 43, borderRadius: 15, backgroundColor: "#E9F6F1", alignItems: "center", justifyContent: "center", marginLeft: 12 },
  overviewIconText: { color: "#1AA27A", fontSize: 25, fontWeight: "700" },
  metricsRow: { flexDirection: "row-reverse", alignItems: "center", marginTop: 18, paddingTop: 14, borderTopWidth: 1, borderTopColor: "#EEF2F6" },
  metricBlock: { flex: 1, alignItems: "center" },
  metricNumber: { color: "#2477D4", fontSize: 22, fontWeight: "900" },
  metricGreen: { color: "#1AA27A" },
  metricLabel: { color: "#8A99AA", fontSize: 9, marginTop: 4, textAlign: "center" },
  metricDivider: { width: 1, height: 32, backgroundColor: "#E9EEF4" },
  errorBanner: { backgroundColor: "#FFF0EF", borderRadius: 12, padding: 10, marginTop: 12 },
  error: { color: "#C94747", fontSize: 12, lineHeight: 19, textAlign: "right" },
  connectedArea: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: "#EEF2F6", gap: 8 },
  connectedText: { color: "#168362", fontSize: 12, textAlign: "right" },
  dangerButton: { backgroundColor: "#FFF0EF", padding: 11, borderRadius: 12, alignItems: "center" },
  dangerButtonText: { color: "#C94747", fontSize: 12, fontWeight: "800" },
  primaryButton: { minHeight: 55, borderRadius: 16, backgroundColor: "#2477D4", flexDirection: "row-reverse", alignItems: "center", justifyContent: "center", paddingHorizontal: 15, marginBottom: 13, shadowColor: "#2477D4", shadowOpacity: 0.16, shadowRadius: 10, shadowOffset: { width: 0, height: 5 }, elevation: 3 },
  buttonMuted: { opacity: 0.55 },
  primaryButtonIcon: { color: "#FFFFFF", fontSize: 22, marginLeft: 9 },
  primaryButtonText: { color: "#FFFFFF", fontSize: 13, fontWeight: "800", flex: 1, textAlign: "center" },
  primaryButtonArrow: { color: "#DCEBFF", fontSize: 20, marginRight: 5 },
  quickStrip: { flexDirection: "row-reverse", gap: 8, marginBottom: 26 },
  quickItem: { flex: 1, minHeight: 67, borderRadius: 15, paddingHorizontal: 10, paddingVertical: 10, justifyContent: "space-between" },
  quickBlue: { backgroundColor: "#EAF2FF" },
  quickGreen: { backgroundColor: "#E8F6F0" },
  quickYellow: { backgroundColor: "#FFF6DF" },
  quickNumber: { color: "#8295AB", fontSize: 9, fontWeight: "900" },
  quickLabel: { color: "#334B66", fontSize: 11, fontWeight: "800", textAlign: "right" },
  applicationsSection: { marginTop: 2, gap: 12, marginBottom: 22 },
  countBadge: { minWidth: 31, height: 31, paddingHorizontal: 8, borderRadius: 11, backgroundColor: "#EAF2FF", alignItems: "center", justifyContent: "center" },
  countBadgeText: { color: "#2477D4", fontSize: 12, fontWeight: "900" },
  emptyPanel: { backgroundColor: "#FFFFFF", borderRadius: 20, borderWidth: 1, borderColor: "#E7EDF4", padding: 24, alignItems: "center" },
  emptyIcon: { color: "#E3B33F", fontSize: 28, marginBottom: 8 },
  emptyTitle: { color: "#304761", fontSize: 14, fontWeight: "800", marginBottom: 5 },
  empty: { color: "#8A99AA", fontSize: 12, lineHeight: 20, textAlign: "center" },
  applicationCard: { backgroundColor: "#FFFFFF", borderRadius: 20, padding: 15, borderWidth: 1, borderColor: "#E7EDF4", overflow: "hidden" },
  applicationAccent: { position: "absolute", right: 0, top: 0, bottom: 0, width: 4, backgroundColor: "#2477D4" },
  applicationHeader: { flexDirection: "row-reverse", alignItems: "center" },
  applicationGlyph: { width: 42, height: 42, borderRadius: 14, backgroundColor: "#EAF2FF", alignItems: "center", justifyContent: "center", marginLeft: 10 },
  applicationGlyphText: { color: "#2477D4", fontSize: 16, fontWeight: "900" },
  applicationIdentity: { flex: 1, alignItems: "flex-end" },
  applicationName: { color: "#243A54", fontSize: 15, fontWeight: "800", textAlign: "right" },
  packageName: { color: "#91A0B1", fontSize: 10, marginTop: 4, textAlign: "right" },
  enabledBadge: { paddingHorizontal: 9, paddingVertical: 6, borderRadius: 10, marginRight: 7 },
  enabledOn: { backgroundColor: "#E8F6F0" },
  enabledOff: { backgroundColor: "#FFF0EF" },
  enabledBadgeText: { fontSize: 10, fontWeight: "800" },
  enabledOnText: { color: "#168362" },
  enabledOffText: { color: "#C94747" },
  applicationState: { color: "#8494A7", fontSize: 10, textAlign: "right", marginTop: 8 },
  interfaceDivider: { height: 1, backgroundColor: "#EDF1F5", marginTop: 13, marginBottom: 10 },
  interfaceSectionHead: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  interfaceHeading: { color: "#405670", fontSize: 12, fontWeight: "800", textAlign: "right" },
  interfaceCount: { color: "#2477D4", backgroundColor: "#EAF2FF", overflow: "hidden", borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3, fontSize: 10, fontWeight: "800" },
  noInterface: { color: "#8A99AA", fontSize: 11, lineHeight: 18, textAlign: "right", marginTop: 8 },
  interfaceRow: { backgroundColor: "#F7F9FC", borderRadius: 14, padding: 12, marginTop: 9, gap: 6, borderWidth: 1, borderColor: "#EEF2F6" },
  interfaceRowTop: { flexDirection: "row-reverse", alignItems: "center", justifyContent: "space-between" },
  interfaceName: { color: "#304761", fontSize: 12, fontWeight: "800" },
  interfaceProtocol: { color: "#8293A7", fontSize: 10 },
  interfaceTrust: { color: "#B08527", fontSize: 10, textAlign: "right" },
  interfaceDetail: { color: "#8494A7", fontSize: 10, lineHeight: 17, textAlign: "right" },
  trustDot: { width: 7, height: 7, borderRadius: 4 },
  connectButton: { backgroundColor: "#E8F6F0", borderRadius: 10, padding: 10, marginTop: 5, alignItems: "center" },
  connectButtonText: { color: "#168362", fontSize: 11, fontWeight: "800" },
  secondaryButton: { backgroundColor: "#EAF2FF", borderRadius: 10, padding: 10, marginTop: 5, alignItems: "center" },
  secondaryButtonText: { color: "#246BB8", fontSize: 11, fontWeight: "800" },
  operationRow: { backgroundColor: "#F7F9FC", borderRadius: 14, padding: 12, marginTop: 9, gap: 7, borderWidth: 1, borderColor: "#EEF2F6" },
  operationInput: { minHeight: 76, borderWidth: 1, borderColor: "#DCE4ED", borderRadius: 10, padding: 10, color: "#304761", backgroundColor: "#FFFFFF", textAlignVertical: "top", textAlign: "left" },
  runButton: { backgroundColor: "#2477D4", borderRadius: 10, padding: 11, alignItems: "center" },
  runButtonText: { color: "#FFFFFF", fontSize: 11, fontWeight: "800" },
  operationResult: { color: "#405670", backgroundColor: "#EEF3F8", borderRadius: 9, padding: 10, fontSize: 10, lineHeight: 17 },
  securityNote: { backgroundColor: "#FFF7E5", borderRadius: 18, padding: 15, flexDirection: "row-reverse", alignItems: "flex-start", borderWidth: 1, borderColor: "#F5E8C4" },
  securityMark: { width: 32, height: 32, borderRadius: 11, backgroundColor: "#E3B33F", alignItems: "center", justifyContent: "center", marginLeft: 10 },
  securityMarkText: { color: "#FFFFFF", fontSize: 16, fontWeight: "900" },
  securityCopy: { flex: 1, alignItems: "flex-end" },
  securityTitle: { color: "#87651C", fontSize: 12, fontWeight: "900", textAlign: "right" },
  notice: { color: "#8A6D31", textAlign: "right", lineHeight: 19, marginTop: 6, fontSize: 10 },
  pending: { color: "#9A7B3D", textAlign: "right", lineHeight: 18, marginTop: 5, fontSize: 10 },
  footer: { color: "#B2BECC", fontSize: 8, fontWeight: "800", letterSpacing: 1.2, textAlign: "center", marginTop: 22 }
});
