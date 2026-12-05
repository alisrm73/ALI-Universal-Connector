import React from 'react';
import {
  Image,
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
};

export default function App() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor={colors.background} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brandPanel}>
          <Image source={brandImage} style={styles.brandImage} resizeMode="contain" />
          <Text style={styles.title}>ALI Universal Connector</Text>
          <Text style={styles.subtitle}>Your secure connector workspace</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Integrations</Text>
          <View style={styles.infoBadge}>
            <Text style={styles.infoBadgeText}>بانتظار إضافة اتصال</Text>
          </View>
          <Text style={styles.emptyTitle}>No integrations approved yet</Text>
          <Text style={styles.body}>
            Compatible Android integrations will appear here after inspection and your approval.
          </Text>
        </View>

        <View style={styles.securityNote}>
          <Text style={styles.securityTitle}>Permission-first security</Text>
          <Text style={styles.body}>
            Nothing connects automatically. Each integration must be inspected and explicitly approved.
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 22,
    paddingTop: 18,
    paddingBottom: 32,
  },
  brandPanel: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 24,
  },
  brandImage: {
    width: 150,
    height: 190,
    marginBottom: 12,
  },
  title: {
    color: colors.navy,
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: colors.muted,
    fontSize: 14,
    marginTop: 6,
    textAlign: 'center',
  },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionTitle: {
    color: colors.navy,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 14,
  },
  infoBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#DBEAFE',
    borderColor: colors.primary,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
    marginBottom: 16,
  },
  infoBadgeText: {
    color: '#1D4ED8',
    fontSize: 12,
    fontWeight: '700',
  },
  emptyTitle: {
    color: colors.navy,
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  body: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 21,
  },
  securityNote: {
    paddingHorizontal: 4,
    paddingTop: 22,
  },
  securityTitle: {
    color: colors.navy,
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 7,
  },
  // Semantic colors reserved for real action buttons and live status badges.
  primaryButton: {
    backgroundColor: colors.primary,
  },
  successStatus: {
    backgroundColor: '#DCFCE7',
    color: '#166534',
  },
  warningStatus: {
    backgroundColor: '#FEF3C7',
    color: '#854D0E',
  },
  dangerStatus: {
    backgroundColor: '#FEE2E2',
    color: '#991B1B',
  },
});
