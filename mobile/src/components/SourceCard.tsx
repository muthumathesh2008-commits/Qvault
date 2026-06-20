import React from 'react';
import { View, Text, StyleSheet, ScrollView } from 'react-native';
import { Citation } from 'shared/types';

interface SourceCardsProps {
  citations: Citation[];
}

export const SourceCards: React.FC<SourceCardsProps> = ({ citations }) => {
  if (!citations || citations.length === 0) return null;

  return (
    <View style={styles.container}>
      <Text style={styles.header}>SOURCE CITATIONS</Text>
      <ScrollView 
        horizontal 
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {citations.map((cite, index) => (
          <View key={`${cite.filename}-${cite.pageNumber}-${index}`} style={styles.card}>
            <View style={styles.iconContainer}>
              <Text style={styles.fileIcon}>📄</Text>
            </View>
            <View style={styles.details}>
              <Text style={styles.filename} numberOfLines={1} ellipsizeMode="middle">
                {cite.filename}
              </Text>
              <Text style={styles.pageText}>
                Page <Text style={styles.pageHighlight}>{cite.pageNumber}</Text>
              </Text>
            </View>
          </View>
        ))}
      </ScrollView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    marginTop: 12,
    marginBottom: 6,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#20222D',
  },
  header: {
    fontSize: 9,
    color: '#848C9D',
    fontWeight: '700',
    letterSpacing: 1.5,
    marginBottom: 8,
    paddingLeft: 4,
  },
  scrollContent: {
    paddingVertical: 4,
    paddingHorizontal: 2,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#1E202C',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#2D3142',
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginRight: 10,
    width: 200,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  iconContainer: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderColor: 'rgba(59, 130, 246, 0.2)',
    borderWidth: 1,
  },
  fileIcon: {
    fontSize: 16,
  },
  details: {
    flex: 1,
  },
  filename: {
    fontSize: 11,
    fontWeight: '600',
    color: '#E5E7EB',
    marginBottom: 2,
  },
  pageText: {
    fontSize: 9,
    color: '#9CA3AF',
    fontWeight: '500',
  },
  pageHighlight: {
    color: '#60A5FA',
    fontWeight: '700',
  },
});
