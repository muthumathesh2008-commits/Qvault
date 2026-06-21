import React, { useState, useRef } from 'react';
import { 
  View, 
  Text, 
  TextInput, 
  TouchableOpacity, 
  FlatList, 
  StyleSheet, 
  KeyboardAvoidingView, 
  Platform,
  ActivityIndicator
} from 'react-native';
import { Citation } from 'shared/types';
import { SourceCards } from './SourceCard';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  citations?: Citation[];
  isGenerating?: boolean;
}

interface ChatConsoleProps {
  messages: ChatMessage[];
  onSendMessage: (text: string) => void;
  onStopGeneration: () => void;
  isGenerating: boolean;
  isConnected: boolean;
  onUploadFile: () => void;
  isUploading: boolean;
}

// A high-fidelity, native-only markdown-style renderer to prevent dependency failures and maintain styling control
const MarkdownText: React.FC<{ text: string }> = ({ text }) => {
  const parseMarkdown = (raw: string) => {
    const lines = raw.split('\n');
    return lines.map((line, lineIndex) => {
      // 1. Headers
      if (line.startsWith('# ')) {
        return <Text key={lineIndex} style={styles.mdH1}>{line.slice(2)}</Text>;
      }
      if (line.startsWith('## ')) {
        return <Text key={lineIndex} style={styles.mdH2}>{line.slice(3)}</Text>;
      }
      if (line.startsWith('### ')) {
        return <Text key={lineIndex} style={styles.mdH3}>{line.slice(4)}</Text>;
      }

      // 2. Bullet points
      if (line.trim().startsWith('- ') || line.trim().startsWith('* ')) {
        const content = line.trim().slice(2);
        return (
          <View key={lineIndex} style={styles.mdBulletRow}>
            <Text style={styles.mdBullet}>•</Text>
            <Text style={styles.mdBulletText}>{renderInlineStyles(content)}</Text>
          </View>
        );
      }

      // 3. Quotes
      if (line.startsWith('> ')) {
        return (
          <View key={lineIndex} style={styles.mdQuoteContainer}>
            <Text style={styles.mdQuoteText}>{renderInlineStyles(line.slice(2))}</Text>
          </View>
        );
      }

      // Default paragraph
      return (
        <Text key={lineIndex} style={styles.mdParagraph}>
          {renderInlineStyles(line)}
        </Text>
      );
    });
  };

  const renderInlineStyles = (segment: string) => {
    // Regex parsing for simple Bold (**text**) and Inline Code (`code`)
    const parts = segment.split(/(\*\*.*?\*\*|`.*?`)/g);
    return parts.map((part, index) => {
      if (part.startsWith('**') && part.endsWith('**')) {
        return <Text key={index} style={styles.mdBold}>{part.slice(2, -2)}</Text>;
      }
      if (part.startsWith('`') && part.endsWith('`')) {
        return <Text key={index} style={styles.mdCodeInline}>{part.slice(1, -1)}</Text>;
      }
      return part;
    });
  };

  return <View style={styles.mdContainer}>{parseMarkdown(text)}</View>;
};

export const ChatConsole: React.FC<ChatConsoleProps> = ({ 
  messages, 
  onSendMessage, 
  onStopGeneration,
  isGenerating, 
  isConnected,
  onUploadFile,
  isUploading
}) => {
  const [inputVal, setInputVal] = useState('');
  const flatListRef = useRef<FlatList>(null);

  const handleSend = () => {
    if (!inputVal.trim() || isGenerating || !isConnected) return;
    onSendMessage(inputVal.trim());
    setInputVal('');
  };

  const renderItem = ({ item }: { item: ChatMessage }) => {
    const isUser = item.role === 'user';
    return (
      <View style={[styles.messageRow, isUser ? styles.userRow : styles.assistantRow]}>
        <View style={[
          styles.bubble, 
          isUser ? styles.userBubble : styles.assistantBubble,
          !isUser && item.isGenerating ? styles.generatingBubble : null
        ]}>
          {isUser ? (
            <Text style={styles.userText}>{item.content}</Text>
          ) : (
            <View>
              <MarkdownText text={item.content} />
              {item.isGenerating && (
                <View style={styles.cursorContainer}>
                  <ActivityIndicator size="small" color="#00E5FF" style={styles.tokenLoader} />
                  <Text style={styles.generatingTag}>STREAMS RUNNING</Text>
                </View>
              )}
              {item.citations && item.citations.length > 0 && (
                <SourceCards citations={item.citations} />
              )}
            </View>
          )}
        </View>
      </View>
    );
  };

  const isInputDisabled = isGenerating || !isConnected;

  return (
    <KeyboardAvoidingView 
      style={styles.keyboardContainer}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      <FlatList
        ref={flatListRef}
        data={messages}
        renderItem={renderItem}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.listContent}
        onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
        onLayout={() => flatListRef.current?.scrollToEnd({ animated: true })}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>🛡️</Text>
            <Text style={styles.emptyTitle}>SOVEREIGN VAULT SECURE DEPLOYMENT</Text>
            <Text style={styles.emptySub}>
              Connection active via P2P local bridge. Query documents securely without any cloud footprint.
            </Text>
          </View>
        }
      />

      <View style={[styles.inputContainer, isInputDisabled && styles.inputContainerDisabled]}>
        <TouchableOpacity 
          style={[
            styles.uploadBtn, 
            !isConnected || isUploading ? styles.uploadBtnDisabled : styles.uploadBtnActive
          ]}
          onPress={onUploadFile}
          disabled={!isConnected || isUploading}
        >
          {isUploading ? (
            <ActivityIndicator size="small" color="#00E5FF" />
          ) : (
            <Text style={styles.uploadBtnText}>📎</Text>
          )}
        </TouchableOpacity>
        <TextInput
          style={[styles.input, isInputDisabled && styles.inputDisabled]}
          placeholder={
            !isConnected 
              ? "DECRYPTING TUNNEL - DISCONNECTED" 
              : isUploading
              ? "UPLOADING DOCUMENT..."
              : isGenerating 
              ? "DESKTOP INFERENCE GENERATION ACTIVE..." 
              : "Search secure index or query documents..."
          }
          placeholderTextColor={!isConnected ? '#EF4444' : '#575E71'}
          value={inputVal}
          onChangeText={setInputVal}
          editable={!isInputDisabled && !isUploading}
          onSubmitEditing={handleSend}
          returnKeyType="send"
        />
        <TouchableOpacity 
          style={[
            styles.sendBtn, 
            isGenerating 
              ? styles.stopBtnActive 
              : (!inputVal.trim() || !isConnected || isUploading ? styles.sendBtnDisabled : styles.sendBtnActive)
          ]}
          onPress={isGenerating ? onStopGeneration : handleSend}
          disabled={!isGenerating && (!inputVal.trim() || !isConnected || isUploading)}
        >
          <Text style={[styles.sendBtnText, isGenerating && styles.stopBtnText]}>
            {isGenerating ? '■' : '⚡'}
          </Text>
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
};

const styles = StyleSheet.create({
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#07080B',
  },
  listContent: {
    paddingVertical: 16,
    paddingHorizontal: 12,
  },
  messageRow: {
    marginVertical: 6,
    flexDirection: 'row',
    width: '100%',
  },
  userRow: {
    justifyContent: 'flex-end',
  },
  assistantRow: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '85%',
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.2,
    shadowRadius: 2,
    elevation: 2,
  },
  userBubble: {
    backgroundColor: '#1C2E4A',
    borderWidth: 1,
    borderColor: '#2B4A70',
    borderBottomRightRadius: 2,
  },
  assistantBubble: {
    backgroundColor: '#11121A',
    borderWidth: 1,
    borderColor: '#20222F',
    borderBottomLeftRadius: 2,
  },
  generatingBubble: {
    borderColor: '#00B4D8',
    borderWidth: 1,
  },
  userText: {
    color: '#F3F4F6',
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'System',
  },
  cursorContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    backgroundColor: 'rgba(0, 229, 255, 0.08)',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
    alignSelf: 'flex-start',
  },
  tokenLoader: {
    marginRight: 6,
  },
  generatingTag: {
    fontSize: 8,
    color: '#00E5FF',
    fontWeight: '700',
    letterSpacing: 1,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 80,
    paddingHorizontal: 24,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#E5E7EB',
    letterSpacing: 1.5,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySub: {
    fontSize: 11,
    color: '#848C9D',
    textAlign: 'center',
    lineHeight: 18,
  },
  inputContainer: {
    flexDirection: 'row',
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#0F1015',
    borderTopWidth: 1,
    borderTopColor: '#1E202C',
    alignItems: 'center',
  },
  inputContainerDisabled: {
    backgroundColor: '#0A0A0C',
  },
  input: {
    flex: 1,
    height: 40,
    backgroundColor: '#161720',
    borderRadius: 8,
    paddingHorizontal: 12,
    color: '#F3F4F6',
    fontSize: 13,
    borderWidth: 1,
    borderColor: '#252736',
  },
  inputDisabled: {
    backgroundColor: '#0D0E12',
    color: '#575E71',
    borderColor: '#191A24',
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    marginLeft: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnActive: {
    backgroundColor: '#00E5FF',
  },
  sendBtnDisabled: {
    backgroundColor: '#1E202B',
  },
  sendBtnText: {
    color: '#07080B',
    fontSize: 16,
    fontWeight: '700',
  },
  stopBtnActive: {
    backgroundColor: '#FF4D4D',
  },
  stopBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  uploadBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    marginRight: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadBtnActive: {
    backgroundColor: '#1E202C',
    borderWidth: 1,
    borderColor: '#252736',
  },
  uploadBtnDisabled: {
    backgroundColor: '#0A0A0C',
    borderWidth: 1,
    borderColor: '#191A24',
  },
  uploadBtnText: {
    color: '#848C9D',
    fontSize: 16,
  },
  // ----------------------------------------------------
  // Markdown Styling
  // ----------------------------------------------------
  mdContainer: {
    flexDirection: 'column',
  },
  mdParagraph: {
    color: '#E5E7EB',
    fontSize: 14,
    lineHeight: 21,
    marginVertical: 4,
  },
  mdBold: {
    fontWeight: '700',
    color: '#FFFFFF',
  },
  mdCodeInline: {
    fontFamily: 'monospace',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    color: '#FF79C6',
    paddingHorizontal: 4,
    borderRadius: 3,
    fontSize: 12,
  },
  mdH1: {
    fontSize: 18,
    fontWeight: '700',
    color: '#00E5FF',
    marginVertical: 8,
  },
  mdH2: {
    fontSize: 16,
    fontWeight: '700',
    color: '#00E5FF',
    marginVertical: 6,
  },
  mdH3: {
    fontSize: 14,
    fontWeight: '700',
    color: '#E5E7EB',
    marginVertical: 4,
  },
  mdBulletRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginVertical: 3,
  },
  mdBullet: {
    color: '#00E5FF',
    fontSize: 14,
    marginRight: 6,
    lineHeight: 18,
  },
  mdBulletText: {
    flex: 1,
    color: '#E5E7EB',
    fontSize: 14,
    lineHeight: 20,
  },
  mdQuoteContainer: {
    borderLeftWidth: 3,
    borderLeftColor: '#00E5FF',
    paddingLeft: 10,
    marginVertical: 6,
    backgroundColor: 'rgba(0, 229, 255, 0.03)',
    paddingVertical: 4,
    borderRadius: 2,
  },
  mdQuoteText: {
    color: '#9CA3AF',
    fontStyle: 'italic',
    fontSize: 13,
  },
});
