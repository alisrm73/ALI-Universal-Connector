import React, { useState } from 'react';
import {
  Image,
  Pressable,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';

const brandImage = require('../../../assets/brand/ali-universal-connector-icon-reference.webp');

const colors = {
  background: '#E8EDF4',
  surface: '#F7F9FC',
  primary: '#2563EB',
  success: '#16A34A',
  warning: '#EAB308',
  danger: '#DC2626',
  navy: '#172B4D',
  muted: '#66758A',
  border: '#D5DEE9',
  infoSurface: '#DBEAFE',
  infoText: '#1D4ED8',
};

const sections = [
  { id: 'integrations', label: 'الاتصالات' },
  { id: 'details', label: 'تفاصيل الاتصال' },
  { id: 'tools', label: 'الأدوات والصلاحيات' },
];

function SectionTitle({ title, description }) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={styles.sectionTitle}>{title}</Text>
      <Text style={styles.body}>{description}</Text>
    </View>
  );
}

function EmptyState({ title, description, status }) {
  return (
    <View style={styles.emptyCard}>
      {status ? (
        <View style={styles.infoBadge}>
          <Text style={styles.infoBadgeText}>{status}</Text>
        </View>
      ) : null}
      <View style={styles.emptyMark}>
        <Text style={styles.emptyMarkText}>—</Text>
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.body}>{description}</Text>
    </View>
  );
}

function IntegrationsScreen() {
  return (
    <View>
      <SectionTitle
        title="الاتصالات"
        description="اكتشاف التطبيقات التي تعلن صراحةً عن واجهة تكامل مدعومة."
      />
      <EmptyState
        status="بانتظار ربط الاكتشاف"
        title="لا توجد اتصالات معتمدة"
        description="ستظهر التطبيقات المتوافقة هنا بعد فحص بياناتها والتحقق من هويتها. الاكتشاف وحده لا ينشئ اتصالاً ولا يمنح صلاحية."
      />
    </View>
  );
}

function IntegrationDetailsScreen() {
  return (
    <View>
      <SectionTitle
        title="تفاصيل الاتصال"
        description="مراجعة هوية التطبيق والخدمة والبروتوكول قبل منح الثقة."
      />
      <EmptyState
        title="لم يتم اختيار اتصال"
        description="بعد اكتشاف تطبيق متوافق، ستظهر هنا معلومات الحزمة واسم الخدمة والبروتوكول وبصمة شهادة التوقيع، مع خيار الموافقة أو إلغاء الثقة."
      />
      <View style={styles.securityCard}>
        <Text style={styles.securityTitle}>التحقق قبل الثقة</Text>
        <Text style={styles.body}>
          لا تُحفظ الموافقة إلا بعد اختيارك الصريح، ويُعاد التحقق من هوية التطبيق قبل إنشاء جلسة الاتصال.
        </Text>
      </View>
    </View>
  );
}

function ToolsScreen() {
  return (
    <View>
      <SectionTitle
        title="الأدوات والصلاحيات"
        description="الأدوات التي يعلنها اتصال موثوق وتسمح سياسة الصلاحيات بتشغيلها."
      />
      <EmptyState
        status="لا توجد أدوات متاحة حالياً"
        title="الأدوات ستظهر بعد الاتصال"
        description="لن نعرض أدوات تجريبية أو غير موثقة. ستظهر هنا الأدوات المكتشفة فعلياً مع نوع صلاحيتها وحالة تنفيذها ونتيجتها الحقيقية."
      />
      <View style={styles.securityCard}>
        <Text style={styles.securityTitle}>سياسة الصلاحيات</Text>
        <View style={styles.permissionRow}>
          <View style={[styles.permissionDot, { backgroundColor: colors.primary }]} />
          <Text style={styles.permissionText}>قراءة: حسب المنح الصريح</Text>
        </View>
        <View style={styles.permissionRow}>
          <View style={[styles.permissionDot, { backgroundColor: colors.warning }]} />
          <Text style={styles.permissionText}>كتابة: موافقة لكل عملية</Text>
        </View>
        <View style={styles.permissionRow}>
          <View style={[styles.permissionDot, { backgroundColor: colors.danger }]} />
          <Text style={styles.permissionText}>إدارة أو إجراء هدّام: موافقة صريحة</Text>
        </View>
      </View>
    </View>
  );
}

export default function App() {
  const [activeSection, setActiveSection] = useState('integrations');

  const renderSection = () => {
    switch (activeSection) {
      case 'details':
        return <IntegrationDetailsScreen />;
      case 'tools':
        return <ToolsScreen />;
      default:
        return <IntegrationsScreen />;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
      <View style={styles.appShell}>
        <View style={styles.header}>
          <Image source={brandImage} style={styles.brandImage} resizeMode="contain" />
          <View style={styles.brandCopy}>
            <Text style={styles.brandName}>ALI Universal Connector</Text>
            <Text style={styles.brandSubtitle}>موصل التطبيقات الآمن</Text>
          </View>
        </View>

        <ScrollView
          style={styles.main}
          contentContainerStyle={styles.mainContent}
          showsVerticalScrollIndicator={false}
        >
          {renderSection()}
          <View style={styles.securityNote}>
            <Text style={styles.securityTitle}>الأمان أولاً</Text>
            <Text style={styles.body}>
              لا اتصال تلقائياً، ولا تشغيل لأداة قبل التحقق من التطبيق والصلاحيات والموافقة المطلوبة.
            </Text>
          </View>
        </ScrollView>

        <View style={styles.tabBar}>
          {sections.map((section) => {
            const selected = activeSection === section.id;
            return (
              <Pressable
                key={section.id}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
                onPress={() => setActiveSection(section.id)}
                style={[styles.tab, selected && styles.activeTab]}
              >
                <Text style={[styles.tabLabel, selected && styles.activeTabLabel]}>
                  {section.label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  appShell: {
    flex: 1,
  },
  header: {
    minHeight: 82,
    flexDirection: 'row-reverse',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  brandImage: {
    width: 52,
    height: 52,
  },
  brandCopy: {
    flex: 1,
    alignItems: 'flex-end',
    marginRight: 12,
  },
  brandName: {
    color: colors.navy,
    fontSize: 17,
    fontWeight: '800',
    textAlign: 'right',
  },
  brandSubtitle: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 4,
    textAlign: 'right',
  },
  main: {
    flex: 1,
  },
  mainContent: {
    flexGrow: 1,
    paddingHorizontal: 18,
    paddingTop: 22,
    paddingBottom: 24,
  },
  sectionHeading: {
    marginBottom: 18,
    alignItems: 'flex-end',
  },
  sectionTitle: {
    color: colors.navy,
    fontSize: 22,
    fontWeight: '800',
    textAlign: 'right',
    marginBottom: 7,
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 22,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  emptyCard: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 22,
    paddingVertical: 26,
  },
  infoBadge: {
    alignSelf: 'center',
    backgroundColor: colors.infoSurface,
    borderColor: colors.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 18,
  },
  infoBadgeText: {
    color: colors.infoText,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
  },
  emptyMark: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.background,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 14,
  },
  emptyMarkText: {
    color: colors.muted,
    fontSize: 24,
    fontWeight: '500',
  },
  emptyTitle: {
    color: colors.navy,
    fontSize: 17,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 8,
  },
  securityCard: {
    backgroundColor: colors.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 18,
    marginTop: 16,
  },
  securityTitle: {
    color: colors.navy,
    fontSize: 15,
    fontWeight: '800',
    textAlign: 'right',
    marginBottom: 8,
  },
  permissionRow: {
    flexDirection: 'row-reverse',
    alignItems: 'center',
    marginTop: 10,
  },
  permissionDot: {
    width: 9,
    height: 9,
    borderRadius: 5,
    marginLeft: 9,
  },
  permissionText: {
    color: colors.navy,
    fontSize: 13,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  securityNote: {
    paddingHorizontal: 4,
    paddingTop: 22,
  },
  tabBar: {
    minHeight: 66,
    flexDirection: 'row-reverse',
    backgroundColor: colors.surface,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingHorizontal: 8,
    paddingBottom: 4,
  },
  tab: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    borderTopWidth: 3,
    borderTopColor: 'transparent',
    paddingHorizontal: 4,
  },
  activeTab: {
    borderTopColor: colors.primary,
  },
  tabLabel: {
    color: colors.muted,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  activeTabLabel: {
    color: colors.primary,
    fontWeight: '800',
  },
});
