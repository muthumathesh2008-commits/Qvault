import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, TouchableOpacity } from 'react-native';

export type ConnectionStatus = 'Connected' | 'Connecting' | 'Disconnected';

interface TelemetryHeaderProps {
  status: ConnectionStatus;
  latency: number | null;
  batteryLevel: number;
  onToggleBattery: () => void;
}

export const TelemetryHeader: React.FC<TelemetryHeaderProps> = ({ 
  status, 
  latency,
  batteryLevel,
  onToggleBattery
}) => {
  const pulseAnim = useRef(new Animated.Value(0.4)).current;

  // Pulse animation for status indicator
  useEffect(() => {
    if (status === 'Connecting') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.0,
            duration: 800,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 0.4,
            duration: 800,
            useNativeDriver: true,
          })
        ])
      ).start();
    } else {
      pulseAnim.setValue(status === 'Connected' ? 1.0 : 0.4);
    }
  }, [status]);

  const getStatusColor = () => {
    switch (status) {
      case 'Connected':
        return '#10B981'; // Vibrant Green
      case 'Connecting':
        return '#F59E0B'; // Amber Orange
      case 'Disconnected':
        return '#EF4444'; // Cyber Red
    }
  };

  const getStatusBgColor = () => {
    switch (status) {
      case 'Connected':
        return 'rgba(16, 185, 129, 0.15)';
      case 'Connecting':
        return 'rgba(245, 158, 11, 0.15)';
      case 'Disconnected':
        return 'rgba(239, 68, 68, 0.15)';
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.leftSection}>
        <Animated.View 
          style={[
            styles.statusDot, 
            { backgroundColor: getStatusColor(), opacity: pulseAnim }
          ]} 
        />
        <View style={[styles.statusBadge, { backgroundColor: getStatusBgColor() }]}>
          <Text style={[styles.statusText, { color: getStatusColor() }]}>
            {status.toUpperCase()}
          </Text>
        </View>
      </View>
      
      <View style={styles.rightSection}>
        <View style={styles.metricGroup}>
          <Text style={styles.metricLabel}>LATENCY:</Text>
          <Text style={[styles.metricValue, { color: latency !== null && latency < 50 ? '#10B981' : '#F59E0B' }]}>
            {status === 'Connected' && latency !== null ? `${latency} ms` : '-- ms'}
          </Text>
        </View>

        <TouchableOpacity onPress={onToggleBattery} style={styles.batteryContainer}>
          <Text style={styles.metricLabel}>BATTERY:</Text>
          <Text style={[styles.metricValue, { color: batteryLevel < 20 ? '#EF4444' : '#10B981' }]}>
            {batteryLevel}% {batteryLevel < 20 ? '🪫' : '🔋'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    height: 50,
    backgroundColor: '#0F1015',
    borderBottomWidth: 1,
    borderBottomColor: '#20222D',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  leftSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.8,
    shadowRadius: 4,
    elevation: 5,
  },
  statusBadge: {
    paddingVertical: 3,
    paddingHorizontal: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.05)',
  },
  statusText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 1,
  },
  rightSection: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  metricGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 10,
  },
  batteryContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#161720',
    paddingVertical: 3,
    paddingHorizontal: 6,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#252736',
  },
  metricLabel: {
    fontSize: 9,
    color: '#848C9D',
    fontWeight: '600',
    marginRight: 5,
    letterSpacing: 0.5,
  },
  metricValue: {
    fontSize: 11,
    fontWeight: '700',
    fontFamily: 'monospace',
  },
});
