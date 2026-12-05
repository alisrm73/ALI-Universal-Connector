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

export default function App() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="dark-content" backgroundColor="#F4F7FC" />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={styles.brandPanel}>
          <Image source={brandImage} style={styles.brandImage} resizeMode="contain" />
          <Text style={styles.title}>ALI Universal Connector</Text>
          <Text style={styles.subtitle}>Your secure connector workspace</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Integrations</Text>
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
    backgroundColor: '#F4F7FC',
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
    color: '#12345A',
    fontSize: 22,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    color: '#66758A',
    fontSize: 14,
    marginTop: 6,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  sectionTitle: {
    color: '#12345A',
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 18,
  },
  emptyTitle: {
    color: '#24364B',
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  body: {
    color: '#66758A',
    fontSize: 14,
    lineHeight: 21,
  },
  securityNote: {
    paddingHorizontal: 4,
    paddingTop: 22,
  },
  securityTitle: {
    color: '#12345A',
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 7,
  },
});
