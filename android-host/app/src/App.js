import React, { useState } from 'react';
import { ActivityIndicator, Alert, Image, NativeModules, Pressable, SafeAreaView, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';

const brandImage = require('../../../assets/brand/ali-universal-connector-icon-reference.webp');
const host = NativeModules.AliUniversalConnectorAndroidHost;
const colors = { background: '#E8EDF4', surface: '#F7F9FC', primary: '#2563EB', success: '#16A34A', danger: '#DC2626', navy: '#172B4D', muted: '#66758A', border: '#D5DEE9' };
const tabs = [{ id: 'integrations', label: 'الاتصالات' }, { id: 'details', label: 'تفاصيل الاتصال' }, { id: 'tools', label: 'الأدوات والصلاحيات' }];

function Button({ title, onPress, disabled, secondary }) {
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.button, secondary ? styles.secondaryButton : styles.primaryButton, disabled && styles.disabled]}><Text style={[styles.buttonText, secondary && styles.secondaryText]}>{title}</Text></Pressable>;
}
function Heading({ title, description }) {
  return <View style={styles.heading}><Text style={styles.headingTitle}>{title}</Text><Text style={styles.body}>{description}</Text></View>;
}
function Empty({ title, description }) {
  return <View style={styles.empty}><Text style={styles.emptyTitle}>{title}</Text><Text style={styles.body}>{description}</Text></View>;
}
function Integrations({ items, selectedId, busy, error, refresh, select }) {
  return <View>
    <Heading title="الاتصالات" description="اكتشاف الخدمات التي تعلن صراحةً عن Android Messenger MCP." />
    <Button title="فحص التطبيقات المتوافقة" onPress={refresh} disabled={busy} />
    {busy ? <ActivityIndicator color={colors.primary} style={{ margin: 16 }} /> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    {!items.length && !busy ? <Empty title="لا توجد خدمة تكامل مكتشفة" description="الظهور في هذه القائمة لا يمنح التطبيق الثقة أو الصلاحية." /> : null}
    {items.map(item => <Pressable key={item.serverId} onPress={() => select(item)} style={[styles.item, selectedId === item.serverId && styles.selected]}>
      <Text style={styles.itemTitle}>{item.name}</Text>
      <Text style={styles.mono}>{item.packageName}</Text>
      <Text style={styles.body}>{item.serviceClass}</Text>
      <Text style={styles.status}>{item.verified ? 'موثوق بعد الموافقة' : 'غير موثوق'}</Text>
    </Pressable>)}
  </View>;
}
function Details({ item, candidate, approved, session, busy, error, inspect, approve, revoke, connect, disconnect }) {
  if (!item) return <View><Heading title="تفاصيل الاتصال" description="راجع هوية التطبيق والخدمة قبل منح الثقة." /><Empty title="لم يتم اختيار اتصال" description="اختر خدمة من قائمة الاتصالات أولاً." /></View>;
  return <View>
    <Heading title="تفاصيل الاتصال" description="الثقة مرتبطة بالحزمة والخدمة وبصمة شهادة التوقيع معاً." />
    <View style={styles.panel}>
      <Text style={styles.panelTitle}>{item.name}</Text>
      <Text style={styles.label}>الحزمة</Text><Text style={styles.mono}>{item.packageName}</Text>
      <Text style={styles.label}>الخدمة</Text><Text style={styles.mono}>{item.serviceClass}</Text>
      <Text style={styles.label}>معرّف التكامل</Text><Text style={styles.mono}>{item.serverId}</Text>
      {candidate ? <><Text style={styles.label}>بصمة التوقيع SHA-256</Text><Text selectable style={styles.fingerprint}>{candidate.signingCertificateSha256}</Text></> : null}
      <Text style={[styles.state, approved ? styles.success : styles.neutral]}>{approved ? 'تمت الموافقة على هوية الخدمة' : 'الخدمة غير موثوقة'}</Text>
      {session ? <Text style={styles.success}>جلسة Messenger مفتوحة</Text> : null}
    </View>
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <Button title="فحص هوية الخدمة وبصمة التوقيع" onPress={inspect} disabled={busy} />
    {candidate && !approved ? <Button title="موافقة صريحة على الثقة" onPress={approve} disabled={busy} /> : null}
    {approved && !session ? <Button title="فتح جلسة Messenger" onPress={connect} disabled={busy} /> : null}
    {session ? <Button title="إغلاق جلسة Messenger" onPress={disconnect} disabled={busy} secondary /> : null}
    {approved ? <Button title="إلغاء الثقة" onPress={revoke} disabled={busy || !!session} secondary /> : null}
    <View style={styles.panel}><Text style={styles.panelTitle}>حدود الأمان</Text><Text style={styles.body}>الفحص لا يمنح الثقة. يعاد التحقق من هوية الخدمة قبل كل ربط. لا يتم تشغيل أي أداة من هذه الشاشة.</Text></View>
  </View>;
}
function Tools({ session }) {
  return <View>
    <Heading title="الأدوات والصلاحيات" description="لا تظهر أداة قابلة للتشغيل إلا بعد اكتشافها من اتصال موثوق وربطها بسياسة الصلاحيات." />
    <Empty title="لم يتم تفعيل الأدوات" description={session ? 'جلسة Messenger مفتوحة، لكن اكتشاف الأدوات وتنفيذها غير مفعّل في هذه المرحلة.' : 'بانتظار اتصال موثوق. لن نعرض أدوات تجريبية أو نتائج وهمية.'} />
    <View style={styles.panel}><Text style={styles.panelTitle}>سياسة الصلاحيات</Text><Text style={styles.body}>قراءة: حسب السياسة المعتمدة</Text><Text style={styles.body}>كتابة: موافقة صريحة مطلوبة</Text><Text style={styles.body}>إدارة أو إجراء هدّام: موافقة مستقلة</Text></View>
  </View>;
}

export default function App() {
  const [tab, setTab] = useState('integrations');
  const [items, setItems] = useState([]);
  const [selected, setSelected] = useState(null);
  const [candidate, setCandidate] = useState(null);
  const [approved, setApproved] = useState(false);
  const [session, setSession] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const refresh = async () => {
    if (!host) { setError('جسر Android NativeModule غير متاح.'); return; }
    setLoading(true); setError('');
    try {
      const [apps, records] = await Promise.all([host.listInstalledApplications(), host.inspectIntegrationInterfaces()]);
      if (!Array.isArray(apps) || !Array.isArray(records)) throw new Error('بيانات الاكتشاف التي أعادها Android غير صالحة.');
      const byPackage = new Map(apps.map(app => [app.packageName, app]));
      const found = records.flatMap(app => (app.interfaces || [])
        .filter(entry => entry.protocol === 'android-messenger-mcp' && entry.serverId && entry.serviceClass)
        .map(entry => ({ serverId: entry.serverId, packageName: app.applicationId, name: byPackage.get(app.applicationId)?.label || app.name || app.applicationId, serviceClass: entry.serviceClass, verified: entry.verified === true })));
      setItems(found);
      if (selected) {
        const updated = found.find(entry => entry.serverId === selected.serverId) || null;
        setSelected(updated);
        if (updated) {
          const state = await host.isMcpServiceApproved(updated.serverId);
          setApproved(state?.approved === true);
        }
      }
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذّر فحص التطبيقات.'); }
    finally { setLoading(false); }
  };

  const select = async item => {
    if (session) {
      try { await host.closeSession(session.serverId, session.sessionId); }
      catch (e) { setError(e instanceof Error ? e.message : 'تعذّر إغلاق الجلسة السابقة.'); return; }
    }
    setSession(null); setSelected(item); setCandidate(null); setError(''); setTab('details');
    try {
      const state = await host.isMcpServiceApproved(item.serverId);
      setApproved(state?.approved === true);
    } catch (e) { setApproved(false); setError(e instanceof Error ? e.message : 'تعذّر قراءة حالة الثقة.'); }
  };

  const inspect = async () => {
    if (!selected) return;
    setBusy(true); setError(''); setCandidate(null);
    try {
      const value = await host.inspectMcpService(selected.serverId, selected.packageName, selected.serviceClass);
      setCandidate(value);
    } catch (e) { setError(e instanceof Error ? e.message : 'فشل فحص هوية الخدمة.'); }
    finally { setBusy(false); }
  };

  const approve = () => {
    if (!candidate) return;
    Alert.alert('تأكيد الثقة', 'ستسمح هذه الموافقة بفتح جلسات MCP مع هذه الخدمة وبصمة توقيعها المحددة فقط. هل توافق؟', [
      { text: 'إلغاء', style: 'cancel' },
      { text: 'موافقة', onPress: async () => {
        setBusy(true); setError('');
        try {
          const result = await host.approveMcpService(candidate.serverId, candidate.packageName, candidate.serviceClassName, candidate.signingCertificateSha256);
          if (result?.approved !== true) throw new Error('لم يؤكد مضيف Android حفظ الموافقة.');
          setApproved(true);
          await refresh();
        } catch (e) { setError(e instanceof Error ? e.message : 'تعذّرت الموافقة.'); }
        finally { setBusy(false); }
      } },
    ]);
  };

  const connect = async () => {
    if (!selected || !approved) return;
    setBusy(true); setError('');
    try {
      const opened = await host.openSession(selected.serverId, 'mcp');
      if (!opened || typeof opened.sessionId !== 'string') throw new Error('لم يُرجع المضيف معرّف جلسة صالحاً.');
      setSession({ serverId: selected.serverId, sessionId: opened.sessionId });
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذّر فتح جلسة Messenger.'); }
    finally { setBusy(false); }
  };

  const disconnect = async () => {
    if (!session) return;
    setBusy(true); setError('');
    try { await host.closeSession(session.serverId, session.sessionId); setSession(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذّر إغلاق جلسة Messenger.'); }
    finally { setBusy(false); }
  };

  const revoke = async () => {
    if (!selected || session) return;
    setBusy(true); setError('');
    try {
      const result = await host.revokeMcpService(selected.serverId);
      if (result?.revoked !== true) throw new Error('لم يؤكد المضيف إلغاء الثقة.');
      setApproved(false); setCandidate(null); await refresh();
    } catch (e) { setError(e instanceof Error ? e.message : 'تعذّر إلغاء الثقة.'); }
    finally { setBusy(false); }
  };

  let screen;
  if (tab === 'details') screen = <Details item={selected} candidate={candidate} approved={approved} session={session} busy={busy} error={error} inspect={inspect} approve={approve} revoke={revoke} connect={connect} disconnect={disconnect} />;
  else if (tab === 'tools') screen = <Tools session={session} />;
  else screen = <Integrations items={items} selectedId={selected?.serverId} busy={loading} error={error} refresh={refresh} select={select} />;

  return <SafeAreaView style={styles.safe}>
    <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
    <View style={styles.shell}>
      <View style={styles.header}>
        <Image source={brandImage} style={styles.logo} resizeMode="contain" />
        <View style={styles.brand}><Text style={styles.brandTitle}>ALI Universal Connector</Text><Text style={styles.brandSubtitle}>موصل التطبيقات الآمن</Text></View>
      </View>
      <ScrollView style={styles.main} contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {screen}
        <View style={styles.securityNote}><Text style={styles.panelTitle}>الأمان أولاً</Text><Text style={styles.body}>لا اتصال تلقائياً، ولا تشغيل لأداة قبل التحقق من التطبيق والصلاحيات والموافقة المطلوبة.</Text></View>
      </ScrollView>
      <View style={styles.tabs}>{tabs.map(item => <Pressable key={item.id} accessibilityRole="tab" accessibilityState={{ selected: tab === item.id }} onPress={() => setTab(item.id)} style={[styles.tab, tab === item.id && styles.activeTab]}><Text style={[styles.tabText, tab === item.id && styles.activeTabText]}>{item.label}</Text></Pressable>)}</View>
    </View>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  shell: { flex: 1 },
  header: { minHeight: 82, flexDirection: 'row-reverse', alignItems: 'center', paddingHorizontal: 20, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
  logo: { width: 52, height: 52 },
  brand: { flex: 1, alignItems: 'flex-end', marginRight: 12 },
  brandTitle: { color: colors.navy, fontSize: 17, fontWeight: '800', textAlign: 'right' },
  brandSubtitle: { color: colors.muted, fontSize: 12, marginTop: 4, textAlign: 'right' },
  main: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: 18, paddingTop: 22, paddingBottom: 24 },
  heading: { marginBottom: 18, alignItems: 'flex-end' },
  headingTitle: { color: colors.navy, fontSize: 22, fontWeight: '800', textAlign: 'right', marginBottom: 7 },
  body: { color: colors.muted, fontSize: 14, lineHeight: 22, textAlign: 'right', writingDirection: 'rtl', marginTop: 6 },
  empty: { alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18, borderWidth: 1, borderColor: colors.border, padding: 24, marginTop: 12 },
  emptyTitle: { color: colors.navy, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  panel: { backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 18, marginTop: 14 },
  panelTitle: { color: colors.navy, fontSize: 15, fontWeight: '800', textAlign: 'right', marginBottom: 8 },
  label: { color: colors.muted, fontSize: 12, textAlign: 'right', marginTop: 14 },
  mono: { color: colors.navy, fontSize: 12, textAlign: 'left', marginTop: 5 },
  fingerprint: { color: colors.navy, fontSize: 11, lineHeight: 18, textAlign: 'left', marginTop: 5 },
  state: { fontSize: 13, fontWeight: '800', textAlign: 'right', marginTop: 16 },
  success: { color: colors.success, fontSize: 13, fontWeight: '800', textAlign: 'right', marginTop: 10 },
  neutral: { color: colors.muted },
  error: { color: colors.danger, textAlign: 'right', marginTop: 12, lineHeight: 20 },
  item: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 16, marginTop: 12 },
  selected: { borderColor: colors.primary, borderWidth: 2 },
  itemTitle: { color: colors.navy, fontSize: 16, fontWeight: '800', textAlign: 'right' },
  status: { color: colors.muted, fontSize: 11, textAlign: 'right', marginTop: 8 },
  button: { borderRadius: 12, paddingHorizontal: 16, paddingVertical: 13, marginTop: 12, alignItems: 'center' },
  primaryButton: { backgroundColor: colors.primary },
  secondaryButton: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  disabled: { opacity: 0.55 },
  buttonText: { color: '#FFFFFF', fontSize: 14, fontWeight: '800' },
  secondaryText: { color: colors.navy },
  securityNote: { paddingTop: 22, paddingHorizontal: 4 },
  tabs: { minHeight: 66, flexDirection: 'row-reverse', backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 8, paddingBottom: 4 },
  tab: { flex: 1, alignItems: 'center', justifyContent: 'center', borderTopWidth: 3, borderTopColor: 'transparent', paddingHorizontal: 4 },
  activeTab: { borderTopColor: colors.primary },
  tabText: { color: colors.muted, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  activeTabText: { color: colors.primary, fontWeight: '800' },
});
