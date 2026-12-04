import React, {useState} from "react";
import {AppRegistry, Button, DeviceEventEmitter, NativeModules, ScrollView, Text, View} from "react-native";

function Node24IntegrationApp() {
  const [status, setStatus] = useState("Ready. Start the Node.js 24 ↔ React Native loopback test.");
  const [running, setRunning] = useState(false);

  const runTest = async () => {
    if (running) return;
    setRunning(true);
    setStatus("Starting React Native TCP host...");
    let subscription;
    try {
      subscription = DeviceEventEmitter.addListener("ALI_NODE24_TCP_MESSAGE", async payload => {
        if (typeof payload?.json !== "string") return;
        let frame;
        try { frame = JSON.parse(payload.json); } catch { return; }
        if (frame.type !== "message") return;
        if (frame.event === "node-ready") {
          setStatus("Node.js 24 authenticated. Sending React Native response...");
          try {
            await NativeModules.AliNode24TcpBridge.sendToNode(JSON.stringify({
              type: "message",
              event: "host-event",
              message: {status: "REACT_NATIVE_CONNECTED"}
            }));
          } catch (error) {
            setStatus("React Native send failed: " + String(error?.message ?? error));
          }
        } else if (frame.event === "node-ack") {
          setStatus("React Native received Node.js acknowledgement: " + String(frame.message?.status ?? "unknown"));
        }
      });

      const server = await NativeModules.AliNode24TcpBridge.startServer();
      setStatus("Loopback host ready. Starting embedded Node.js 24...");
      const result = await NativeModules.AliNode24Runtime.startNodeRuntime(server.port, server.token);
      setStatus("Node.js 24 exit code: " + result.exitCode + "\n" + result.result);
    } catch (error) {
      setStatus("Integration failed: " + String(error?.message ?? error));
    } finally {
      if (subscription) subscription.remove();
      setRunning(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={{padding: 24}}>
      <Text style={{fontSize: 22, fontWeight: "600", marginBottom: 16}}>ALI Node.js 24 · React Native</Text>
      <Button title={running ? "Test running..." : "Run Node 24 ↔ React Native test"} disabled={running} onPress={runTest} />
      <View style={{marginTop: 20}}>
        <Text selectable style={{fontSize: 15}}>{status}</Text>
      </View>
    </ScrollView>
  );
}

AppRegistry.registerComponent("Node24IntegrationApp", () => Node24IntegrationApp);
